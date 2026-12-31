/**
 * Cloud save API for the Cursor publish host (web Request handlers).
 * GET/PUT /api/daggah-save
 * POST /api/daggah-save  → issue a guest code + secret
 *
 * Auth: username session (primary), else Cursor identity, else account code.
 * Guest codes require x-daggah-guest-secret. A save with no credential row
 * cannot be read or written with the account code alone.
 */
import { maxAccountCodeSaves, reclaimIdleGuestSaves } from './capacity';
import { assertCsrf } from './csrf';
import { isDatabaseUnavailable, isUndefinedTable, sql, withTransaction } from './db';
import {
  authorizeGuest,
  bindLegacyGuestSecret,
  countGuestCredentials,
  issueGuestCredential,
  readGuestSecret,
  reclaimAbandonedGuestCredentials,
  wantsGuestBind,
} from './guestAuth';
import { resolveOwner, type OwnerRef } from './owner';
import { hitRateLimit } from './rateLimit';
import { readJsonBody } from './readBody';
import { ONE_HOUR_MS, TEN_MINUTES_MS, envLimit, guardIpAndGlobal } from './traffic';
import {
  MAX_GUEST_SAVE_BYTES,
  getSave,
  parseStoredPayload,
  sanitizeSavePayload,
  toIso,
} from './saves';
import { dayKey } from '../../src/game/raidDuel';
import {
  clampSuspiciousGoldGain,
  mergeRaidDuelAuthoritativeSave,
} from '../../src/game/raidDuelSaveMerge';
import { ackRaidWalletGold, lockRaidWallet } from './raidDuelGold';

const SAVE_BODY_MAX_BYTES = 300_000;
const ISSUE_BODY_MAX_BYTES = 4_000;
/** Same 10-minute window as other authenticated API budgets. Reads and writes use separate keys. */
const SAVE_WINDOW_MS = TEN_MINUTES_MS;
const SAVE_WRITE_LIMIT = 60;
const SAVE_READ_LIMIT = 60;
/** Per-IP read ceiling in front of auth. Above one owner's budget, below N owners. */
const SAVE_READ_IP_LIMIT = 120;
const SAVE_READ_GLOBAL_LIMIT = 20_000;
/** Writes: stop unauthenticated floods before resolveOwner. Above the per-owner cap. */
const SAVE_WRITE_IP_LIMIT = 180;
const SAVE_WRITE_GLOBAL_LIMIT = 20_000;

function rateLimited(retryAfterSec: number): Response {
  return Response.json(
    { error: 'rate_limited', retryAfterSec },
    {
      status: 429,
      headers: { 'cache-control': 'private, no-store', 'retry-after': String(retryAfterSec) },
    },
  );
}

const NO_STORE = { 'cache-control': 'private, no-store' } as const;

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: NO_STORE });
}

function guestDenied(): Response {
  return json(
    {
      error: 'unauthorized',
      reason: 'guest_auth',
      hint: 'This guest code needs its sync secret. Use the full copy string, or create a new code.',
    },
    401,
  );
}

async function authorizeResolved(
  request: Request,
  owner: OwnerRef,
): Promise<Response | null | { bound: true }> {
  if (owner.kind !== 'account') return null;
  const secret = readGuestSecret(request);
  const gate = await authorizeGuest(owner.ownerKey, secret);
  if (gate === 'deny') return guestDenied();
  if (gate === 'legacy') {
    // Code-only access is closed. Bind once if the client stored a secret.
    if (!wantsGuestBind(request) || !secret) return guestDenied();
    const bound = await bindLegacyGuestSecret(owner.ownerKey, secret);
    if (bound === 'bad_secret') return guestDenied();
    if (bound === 'no_save') return guestDenied();
    // exists: another device already bound — require that secret (deny this one).
    if (bound === 'exists') {
      const again = await authorizeGuest(owner.ownerKey, secret);
      if (again !== 'ok') return guestDenied();
      return null;
    }
    return { bound: true };
  }
  return null;
}

async function guardSave(request: Request, kind: 'get' | 'put'): Promise<Response | null> {
  const guard = await guardIpAndGlobal(
    request,
    kind === 'get' ? 'save:get' : 'save:put',
    envLimit(
      kind === 'get' ? 'DAGGAH_SAVE_READ_IP_LIMIT' : 'DAGGAH_SAVE_WRITE_IP_LIMIT',
      kind === 'get' ? SAVE_READ_IP_LIMIT : SAVE_WRITE_IP_LIMIT,
    ),
    envLimit(
      kind === 'get' ? 'DAGGAH_SAVE_READ_GLOBAL_LIMIT' : 'DAGGAH_SAVE_WRITE_GLOBAL_LIMIT',
      kind === 'get' ? SAVE_READ_GLOBAL_LIMIT : SAVE_WRITE_GLOBAL_LIMIT,
    ),
    SAVE_WINDOW_MS,
  );
  return guard.ok ? null : rateLimited(guard.retryAfterSec);
}

function internalError(error: unknown, where: string): Response {
  console.error(`${where} failed`, error instanceof Error ? error.message : 'unknown');
  if (isDatabaseUnavailable(error)) {
    return json(
      {
        error: 'database_unavailable',
        hint: 'Cloud sync is temporarily unavailable. Progress stays on this device.',
      },
      503,
    );
  }
  if (isUndefinedTable(error)) {
    return json(
      {
        error: 'schema_missing',
        hint: 'Cloud save tables are not ready yet. Try again in a moment.',
      },
      503,
    );
  }
  return json(
    {
      error: 'internal',
      hint: 'Cloud sync failed. Progress stays on this device.',
    },
    500,
  );
}

export async function GET(request: Request): Promise<Response> {
  try {
    const guarded = await guardSave(request, 'get');
    if (guarded) return guarded;

    const owner = await resolveOwner(request);
    if (owner instanceof Response) return owner;
    const guestGate = await authorizeResolved(request, owner);
    if (guestGate instanceof Response) return guestGate;

    const readHit = await hitRateLimit(`save:get:${owner.ownerKey}`, SAVE_READ_LIMIT, SAVE_WINDOW_MS);
    if (!readHit.ok) return rateLimited(readHit.retryAfterSec);

    const row = await getSave(owner.ownerKey);
    if (!row) return json({ error: 'not_found' }, 404);

    const save = parseStoredPayload(row.payload);
    if (!save) return json({ error: 'corrupt_cloud_save' }, 500);

    return json({
      save,
      updatedAt: toIso(row.updated_at),
      schemaVersion: row.schema_version,
      ownerKind: owner.kind,
      ...(guestGate && guestGate.bound ? { guestSecretBound: true } : {}),
    });
  } catch (error) {
    return internalError(error, 'GET /api/daggah-save');
  }
}

export async function PUT(request: Request): Promise<Response> {
  try {
    const csrf = assertCsrf(request);
    if (csrf) return csrf;
    const guarded = await guardSave(request, 'put');
    if (guarded) return guarded;

    const owner = await resolveOwner(request);
    if (owner instanceof Response) return owner;
    const guestGate = await authorizeResolved(request, owner);
    if (guestGate instanceof Response) return guestGate;

    const writeHit = await hitRateLimit(`save:put:${owner.ownerKey}`, SAVE_WRITE_LIMIT, SAVE_WINDOW_MS);
    if (!writeHit.ok) return rateLimited(writeHit.retryAfterSec);

    let body: unknown;
    try {
      body = await readJsonBody(request, SAVE_BODY_MAX_BYTES);
    } catch (error) {
      if (error instanceof Error && error.message === 'too_large') {
        return json({ error: 'payload_too_large' }, 413);
      }
      return json({ error: 'invalid_json' }, 400);
    }

    const sanitized = sanitizeSavePayload(
      body,
      owner.kind === 'account' ? MAX_GUEST_SAVE_BYTES : undefined,
    );
    if (!sanitized.ok) return json({ error: sanitized.error }, 400);

    const url = new URL(request.url);
    const force = url.searchParams.get('force') === '1';
    const existing = await getSave(owner.ownerKey);

    if (!existing && owner.kind === 'account') {
      // New guest rows are only created for identities POST already issued
      // (that path owns the per-IP / global creation budget). This cap still
      // stops the save table itself from growing without bound.
      await reclaimIdleGuestSaves();
      const cap = maxAccountCodeSaves();
      // save_counters.guest_ac mirrors `count(*) where owner_key like 'ac:%'`.
      const rows = await sql<{ n: number | string }>(
        `select n from save_counters where key = 'guest_ac'`,
      );
      if (Number(rows[0]?.n ?? 0) >= cap) {
        return json({ error: 'guest_saves_full', hint: 'Guest cloud saves are full. Log in to sync.' }, 503);
      }
    }

    const incoming = parseStoredPayload(sanitized.payload) as Record<string, unknown> | null;
    if (!incoming) return json({ error: 'invalid_json' }, 400);

    // Merge-safe PUT: even force=1 cannot overwrite escrowed/paid gold or day caps
    // when raid_duel_wallet.gold_seq is ahead of the client blob.
    const merged = await withTransaction(async (q) => {
      const rows = await q<{ payload: string; schema_version: number; updated_at: string | Date }>(
        `select payload, schema_version, updated_at from saves where owner_key = $1 for update`,
        [owner.ownerKey],
      );
      const locked = rows[0] ?? null;
      const cloudSave = locked
        ? (parseStoredPayload(locked.payload) as Record<string, unknown> | null)
        : null;

      if (locked && !force) {
        const cloudSavedAt =
          cloudSave && typeof cloudSave.savedAt === 'number' ? cloudSave.savedAt : 0;
        if (cloudSavedAt > sanitized.savedAt) {
          return {
            conflict: true as const,
            save: cloudSave,
            updatedAt: locked.updated_at,
            schemaVersion: locked.schema_version,
          };
        }
      }

      const wallet = await lockRaidWallet(q, owner.ownerKey);
      const today = dayKey();
      const userId = owner.ownerKey.startsWith('user:') ? owner.ownerKey.slice('user:'.length) : null;
      let openEscrow = false;
      if (userId) {
        // Hold gold until the match ledger is marked settled, even if status
        // already flipped to void before the refund finished.
        const held = await q<{ match_id: string }>(
          `select l.match_id from raid_duel_ledger l
           where l.user_id = $1 and l.kind = 'escrow'
             and not exists (
               select 1 from raid_duel_ledger s
               where s.match_id = l.match_id and s.kind = 'settle_marker'
             )
           limit 1`,
          [userId],
        );
        openEscrow = !!held[0];
      }
      const { save: mergedSave, mergedGold, ackGold } = mergeRaidDuelAuthoritativeSave(
        incoming,
        cloudSave,
        wallet,
        today,
        { openEscrow },
      );
      const holdGold = openEscrow || wallet.pendingGoldAck;
      if (cloudSave && typeof cloudSave.gold === 'number' && !holdGold) {
        mergedSave.gold = clampSuspiciousGoldGain(
          typeof mergedSave.gold === 'number' ? mergedSave.gold : 0,
          cloudSave.gold as number,
        );
      } else if (holdGold && cloudSave && typeof cloudSave.gold === 'number') {
        mergedSave.gold = cloudSave.gold as number;
      }
      if (ackGold) await ackRaidWalletGold(q, owner.ownerKey);
      // Client cannot invent a higher raidGoldSeq than the wallet.
      mergedSave.raidGoldSeq = wallet.goldSeq;
      const payload = JSON.stringify(mergedSave);
      if (locked) {
        await q(
          `update saves set payload = $2, schema_version = $3, updated_at = now()
           where owner_key = $1`,
          [owner.ownerKey, payload, sanitized.schemaVersion],
        );
      } else {
        await q(
          `insert into saves (owner_key, payload, schema_version, updated_at)
           values ($1, $2, $3, now())`,
          [owner.ownerKey, payload, sanitized.schemaVersion],
        );
      }
      return {
        conflict: false as const,
        mergedGold,
        gold: mergedSave.gold,
        raidGoldSeq: wallet.goldSeq,
      };
    });

    if (merged.conflict) {
      return json(
        {
          conflict: true,
          save: merged.save,
          updatedAt: toIso(merged.updatedAt),
          schemaVersion: merged.schemaVersion,
          ownerKind: owner.kind,
        },
        409,
      );
    }

    // Season leaderboard W/L/tokens come only from verified live match reports —
    // never from client save payloads (prevents forged public board scores).

    if (guestGate && guestGate.bound) {
      return json(
        {
          ok: true,
          guestSecretBound: true,
          mergedGold: merged.mergedGold,
          gold: merged.gold,
          raidGoldSeq: merged.raidGoldSeq,
        },
        200,
      );
    }
    if (merged.mergedGold) {
      return json(
        { ok: true, mergedGold: true, gold: merged.gold, raidGoldSeq: merged.raidGoldSeq },
        200,
      );
    }
    return new Response(null, { status: 204, headers: NO_STORE });
  } catch (error) {
    return internalError(error, 'PUT /api/daggah-save');
  }
}

/**
 * Issue a guest identity. The code is the save key; the secret is returned
 * once and stored only as a hash. Rate-limited per IP and globally before
 * any insert, and capped at the same ceiling as guest save rows.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const csrf = assertCsrf(request);
    if (csrf) return csrf;
    const ipLimit = envLimit('DAGGAH_GUEST_ISSUE_IP_LIMIT', 3);
    const globalLimit = envLimit('DAGGAH_GUEST_ISSUE_GLOBAL_LIMIT', 600);
    const guard = await guardIpAndGlobal(
      request,
      'save:new-account',
      ipLimit,
      globalLimit,
      ONE_HOUR_MS,
    );
    if (!guard.ok) return rateLimited(guard.retryAfterSec);

    try {
      await readJsonBody(request, ISSUE_BODY_MAX_BYTES);
    } catch (error) {
      if (error instanceof Error && error.message === 'too_large') {
        return json({ error: 'payload_too_large' }, 413);
      }
      return json({ error: 'invalid_json' }, 400);
    }

    const cap = maxAccountCodeSaves();
    let used = await countGuestCredentials();
    if (used >= cap) {
      await reclaimAbandonedGuestCredentials();
      used = await countGuestCredentials();
    }
    if (used >= cap) {
      return json(
        { error: 'guest_saves_full', hint: 'Guest cloud saves are full. Log in to sync.' },
        503,
      );
    }

    const issued = await issueGuestCredential();
    return json({
      ok: true,
      accountCode: issued.accountCode,
      guestSecret: issued.guestSecret,
    });
  } catch (error) {
    return internalError(error, 'POST /api/daggah-save');
  }
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      ...NO_STORE,
      allow: 'GET, PUT, POST, OPTIONS',
    },
  });
}
