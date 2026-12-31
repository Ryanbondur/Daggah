// Server-issued guest identities. The account code is the save key; a separate
// high-entropy secret is stored only as a hash and required on later requests.
// A save with no credential row cannot be read or written with the code alone.
import { isUniqueViolation } from './auth';
import { sql } from './db';
import { formatAccountCode, hashAccountCode } from './owner';
import { bytesToBase64Url, randomBytes, sha256Hex, timingSafeEqual } from './webCrypto';

export const GUEST_SECRET_HEADER = 'x-daggah-guest-secret';
/** Client sets this to 1 after it has stored a secret for a legacy (code-only) guest. */
export const GUEST_BIND_HEADER = 'x-daggah-bind-guest-secret';

const CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** 32 alphabet chars × 6 bits. 256 is divisible by 64, so modulo is unbiased. */
const CODE_BODY_LEN = 32;
const SECRET_BYTES = 32;
const MIN_SECRET_LEN = 32;
const MAX_SECRET_LEN = 128;

export type GuestGate = 'ok' | 'legacy' | 'deny';

function randomCodeBody(): string {
  const bytes = randomBytes(CODE_BODY_LEN);
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += CODE_ALPHABET[bytes[i]! % 64]!;
  return out;
}

function timingSafeEqualText(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const left = enc.encode(a);
  const right = enc.encode(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/** Header secret, or '' when missing / oversized / not the expected charset. */
export function readGuestSecret(request: Request): string {
  const raw = request.headers.get(GUEST_SECRET_HEADER)?.trim() ?? '';
  if (raw.length < MIN_SECRET_LEN || raw.length > MAX_SECRET_LEN) return '';
  if (!/^[A-Za-z0-9_-]+$/.test(raw)) return '';
  return raw;
}

export async function countGuestCredentials(): Promise<number> {
  const rows = await sql<{ n: number | string }>(`select count(*) as n from guest_credentials`);
  return Number(rows[0]?.n ?? 0);
}

/** Drop issued identities that never saved and have been idle for a day. */
export async function reclaimAbandonedGuestCredentials(): Promise<void> {
  await sql(
    `delete from guest_credentials g
     where g.created_at < now() - interval '1 day'
       and not exists (select 1 from saves s where s.owner_key = g.owner_key)`,
  );
}

export async function issueGuestCredential(): Promise<{
  accountCode: string;
  guestSecret: string;
  ownerKey: string;
}> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const accountCode = formatAccountCode(randomCodeBody());
    const guestSecret = bytesToBase64Url(randomBytes(SECRET_BYTES));
    const ownerKey = `ac:${await hashAccountCode(accountCode)}`;
    const secretHash = await sha256Hex(guestSecret);
    try {
      await sql(
        `insert into guest_credentials (owner_key, secret_hash, created_at)
         values ($1, $2, now())`,
        [ownerKey, secretHash],
      );
      return { accountCode, guestSecret, ownerKey };
    } catch (error) {
      if (!isUniqueViolation(error) || attempt === 1) throw error;
    }
  }
  throw new Error('issueGuestCredential failed');
}

/**
 * Guest saves require a matching secret. A save with no credential row is a
 * legacy guest: the account code alone is not enough. The client may bind a
 * secret once; after that the same secret check applies.
 */
export async function authorizeGuest(ownerKey: string, secret: string): Promise<GuestGate> {
  const rows = await sql<{ secret_hash: string }>(
    `select secret_hash from guest_credentials where owner_key = $1 limit 1`,
    [ownerKey],
  );
  const row = rows[0];
  if (row) {
    if (!secret) return 'deny';
    const actual = await sha256Hex(secret);
    if (!timingSafeEqualText(actual, row.secret_hash)) return 'deny';
    return 'ok';
  }
  const saves = await sql<{ owner_key: string }>(
    `select owner_key from saves where owner_key = $1 limit 1`,
    [ownerKey],
  );
  return saves[0] ? 'legacy' : 'deny';
}

export function wantsGuestBind(request: Request): boolean {
  const raw = request.headers.get(GUEST_BIND_HEADER)?.trim().toLowerCase() ?? '';
  return raw === '1' || raw === 'true' || raw === 'yes';
}

/**
 * Attach a secret to a legacy guest that already has a save and no credential.
 * The client must have stored the secret first (bind header + secret). First
 * successful bind wins; later devices need the `code~secret` link.
 */
export async function bindLegacyGuestSecret(
  ownerKey: string,
  secret: string,
): Promise<'bound' | 'exists' | 'no_save' | 'bad_secret'> {
  if (!secret || secret.length < MIN_SECRET_LEN || secret.length > MAX_SECRET_LEN) {
    return 'bad_secret';
  }
  if (!/^[A-Za-z0-9_-]+$/.test(secret)) return 'bad_secret';
  const existing = await sql<{ owner_key: string }>(
    `select owner_key from guest_credentials where owner_key = $1 limit 1`,
    [ownerKey],
  );
  if (existing[0]) return 'exists';
  const saves = await sql<{ owner_key: string }>(
    `select owner_key from saves where owner_key = $1 limit 1`,
    [ownerKey],
  );
  if (!saves[0]) return 'no_save';
  const secretHash = await sha256Hex(secret);
  try {
    await sql(
      `insert into guest_credentials (owner_key, secret_hash, created_at)
       values ($1, $2, now())`,
      [ownerKey, secretHash],
    );
    return 'bound';
  } catch (error) {
    if (isUniqueViolation(error)) return 'exists';
    throw error;
  }
}
