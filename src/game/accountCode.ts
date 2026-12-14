/** Player-generated secret for public-app cloud sync (no Cursor identity). */
export const ACCOUNT_CODE_PREFIX = 'DGAC';
export const ACCOUNT_CODE_STORAGE_KEY = 'daggah.accountCode';
export const ACCOUNT_CODE_HEADER = 'x-daggah-account-code';
/** Server-issued secret that proves this browser owns the guest code. */
export const GUEST_SECRET_STORAGE_KEY = 'daggah.guestSecret';
export const GUEST_SECRET_HEADER = 'x-daggah-guest-secret';
/** Set after this browser stored a secret for a legacy (code-only) guest. */
export const GUEST_BIND_HEADER = 'x-daggah-bind-guest-secret';

const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function checksum32(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function randomBody(byteLen = 24): string {
  const bytes = new Uint8Array(byteLen);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLen; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += B64URL[bytes[i]! % 64]!;
  return out;
}

export function generateAccountCode(): string {
  const body = randomBody(24);
  return `${ACCOUNT_CODE_PREFIX}.${body}.${checksum32(body)}`;
}

export function normalizeAccountCode(raw: string): string | null {
  const trimmed = raw.trim().replace(/\s+/g, '');
  if (!trimmed) return null;
  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts[0] !== ACCOUNT_CODE_PREFIX) return null;
  const [, body, sum] = parts;
  if (!body || !sum || body.length < 16 || body.length > 128) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(body)) return null;
  if (checksum32(body) !== sum) return null;
  return `${ACCOUNT_CODE_PREFIX}.${body}.${sum}`;
}

export function readStoredAccountCode(storage?: Storage | null): string | null {
  if (!storage) return null;
  try {
    return normalizeAccountCode(storage.getItem(ACCOUNT_CODE_STORAGE_KEY) ?? '');
  } catch {
    return null;
  }
}

export function writeStoredAccountCode(storage: Storage | undefined, code: string): string | null {
  const normalized = normalizeAccountCode(code);
  if (!normalized || !storage) return null;
  try {
    storage.setItem(ACCOUNT_CODE_STORAGE_KEY, normalized);
    return normalized;
  } catch {
    return null;
  }
}

export function clearStoredAccountCode(storage: Storage | undefined): void {
  if (!storage) return;
  try {
    storage.removeItem(ACCOUNT_CODE_STORAGE_KEY);
    storage.removeItem(GUEST_SECRET_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export function readStoredGuestSecret(storage?: Storage | null): string | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(GUEST_SECRET_STORAGE_KEY)?.trim() ?? '';
    if (raw.length < 32 || raw.length > 128 || !/^[A-Za-z0-9_-]+$/.test(raw)) return null;
    return raw;
  } catch {
    return null;
  }
}

export function writeStoredGuestSecret(storage: Storage | undefined, secret: string): string | null {
  const trimmed = secret.trim();
  if (!storage || trimmed.length < 32 || trimmed.length > 128 || !/^[A-Za-z0-9_-]+$/.test(trimmed)) {
    return null;
  }
  try {
    storage.setItem(GUEST_SECRET_STORAGE_KEY, trimmed);
    return trimmed;
  } catch {
    return null;
  }
}

/** 32 random bytes as base64url (~43 chars). Used when upgrading a legacy guest code. */
export function mintGuestSecret(): string {
  const bytes = new Uint8Array(32);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  const b64 =
    typeof btoa === 'function'
      ? btoa(bin)
      : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * A legacy code is `DGAC.body.sum`. A server-issued link is that code, `~`,
 * and the secret. The secret is not part of the account-code checksum.
 */
export function parseAccountLink(raw: string): { code: string; secret: string | null } | null {
  const trimmed = raw.trim();
  const tilde = trimmed.indexOf('~');
  const codePart = tilde === -1 ? trimmed : trimmed.slice(0, tilde);
  const secretPart = tilde === -1 ? '' : trimmed.slice(tilde + 1).trim();
  const code = normalizeAccountCode(codePart);
  if (!code) return null;
  if (!secretPart) return { code, secret: null };
  if (secretPart.length < 32 || secretPart.length > 128 || !/^[A-Za-z0-9_-]+$/.test(secretPart)) {
    return null;
  }
  return { code, secret: secretPart };
}

export type Storage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};
