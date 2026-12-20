import {
  authHeaders as sessionAuthHeaders,
  readAuthSession,
  type Storage as AuthStorage,
} from './authSession';
import {
  ACCOUNT_CODE_HEADER,
  GUEST_BIND_HEADER,
  GUEST_SECRET_HEADER,
  GUEST_SECRET_STORAGE_KEY,
  clearStoredAccountCode,
  mintGuestSecret,
  normalizeAccountCode,
  parseAccountLink,
  readStoredAccountCode,
  readStoredGuestSecret,
  writeStoredAccountCode,
  writeStoredGuestSecret,
  type Storage as AccountStorage,
} from './accountCode';
import { csrfHeaders } from './csrf';
import { alignSaveToGlobalSeason } from './seasonReset';
import type { SaveData, Storage } from './state';
import { loadSaveFromRaw, toPersistedSave, writeSave } from './state';

/**
 * Cloud sync via GET/PUT /api/daggah-save.
 * Auth: username session (primary); Cursor identity (private/team); else account code.
 *
 * Intentional local fallbacks (not stubs to migrate away):
 * - `daggah.save` localStorage = fast cache + offline play
 * - DAG1 Export/Import = origin-portable backup
 * Cloud is best-effort; guest/DB-down play keeps working on device.
 */
export const CLOUD_SAVE_PATH = '/api/daggah-save';

export type CloudSyncResult =
  | { status: 'skipped'; reason: string }
  | { status: 'pulled'; save: SaveData; updatedAt?: string }
  | { status: 'pushed' }
  | { status: 'unchanged' }
  | {
      status: 'conflict';
      local: SaveData;
      cloud: SaveData;
      cloudUpdatedAt?: string;
    };

export type CloudLinkStatus = {
  linked: boolean;
  /** Username when logged in; null otherwise. */
  username: string | null;
  accountCode: string | null;
  lastResult: CloudSyncResult | null;
  lastError: string | null;
};

let lastResult: CloudSyncResult | null = null;
let lastError: string | null = null;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSave: SaveData | null = null;
let pendingStorage: Storage | undefined;

function cloudDisabled(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem('daggah.cloudSync') === '0';
  } catch {
    return false;
  }
}

function asAuthStorage(storage?: Storage): AuthStorage | undefined {
  return storage as AuthStorage | undefined;
}

/**
 * When a guest has a code and no session, ensure a secret is stored locally first,
 * then ask the server to bind it (legacy codes only; already-issued secrets no-op).
 */
function prepareLegacyGuestBind(storage?: Storage): boolean {
  const store = storage as AccountStorage | undefined;
  if (!readStoredAccountCode(store)) return false;
  if (readAuthSession(asAuthStorage(storage))) return false;
  if (!readStoredGuestSecret(store)) {
    const minted = mintGuestSecret();
    if (!writeStoredGuestSecret(store, minted)) return false;
  }
  return !!readStoredGuestSecret(store);
}

function authHeaders(storage?: Storage, opts?: { bindLegacy?: boolean }): HeadersInit {
  const headers: Record<string, string> = {
    accept: 'application/json',
    ...sessionAuthHeaders(asAuthStorage(storage)),
  };
  const store = storage as AccountStorage | undefined;
  const code = readStoredAccountCode(store);
  if (code) headers[ACCOUNT_CODE_HEADER] = code;
  const secret = readStoredGuestSecret(store);
  if (secret) headers[GUEST_SECRET_HEADER] = secret;
  if (opts?.bindLegacy && secret) headers[GUEST_BIND_HEADER] = '1';
  return headers;
}

function isLinked(storage?: Storage): boolean {
  if (readAuthSession(asAuthStorage(storage))) return true;
  return !!readStoredAccountCode(storage as AccountStorage | undefined);
}

export function getCloudLinkStatus(storage?: Storage): CloudLinkStatus {
  const session = readAuthSession(asAuthStorage(storage));
  return {
    linked: isLinked(storage),
    username: session?.username ?? null,
    accountCode: readStoredAccountCode(storage as AccountStorage | undefined),
    lastResult,
    lastError,
  };
}

/**
 * Return the stored guest code. New codes are issued by {@link ensureGuestLink};
 * this no longer mints a client-chosen code the server would reject.
 */
export function ensureAccountCode(storage?: Storage): string | null {
  return readStoredAccountCode(storage as AccountStorage | undefined);
}

export type GuestLinkResult = { ok: true; link: string } | { ok: false; error: string };

/**
 * Stored code + secret, a legacy code that already syncs, or a new server-issued pair.
 * The returned link is what the player copies: `DGAC…` or `DGAC…~secret`.
 * Legacy codes mint a local secret, store it, then bind it on the next cloud call.
 */
export async function ensureGuestLink(storage?: Storage): Promise<GuestLinkResult> {
  const store = storage as AccountStorage | undefined;
  const existing = readStoredAccountCode(store);
  let secret = readStoredGuestSecret(store);
  if (existing && secret) return { ok: true, link: `${existing}~${secret}` };
  if (existing) {
    prepareLegacyGuestBind(storage);
    secret = readStoredGuestSecret(store);
    if (secret) {
      // Best-effort bind so the copy string includes the secret once the server accepts it.
      try {
        await fetch(CLOUD_SAVE_PATH, {
          method: 'GET',
          credentials: 'same-origin',
          headers: authHeaders(storage, { bindLegacy: true }),
        });
      } catch {
        /* offline: local secret still stored; bind retries on later sync */
      }
      return { ok: true, link: `${existing}~${secret}` };
    }
    return { ok: true, link: existing };
  }
  if (!storage) return { ok: false, error: 'no_storage' };
  try {
    const res = await fetch(CLOUD_SAVE_PATH, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        ...csrfHeaders(),
      },
      body: '{}',
    });
    let data: Record<string, unknown> = {};
    try {
      data = (await res.json()) as Record<string, unknown>;
    } catch {
      data = {};
    }
    if (!res.ok) {
      const error = typeof data.error === 'string' ? data.error : `http_${res.status}`;
      return { ok: false, error };
    }
    const code = normalizeAccountCode(typeof data.accountCode === 'string' ? data.accountCode : '');
    const guestSecret = typeof data.guestSecret === 'string' ? data.guestSecret.trim() : '';
    if (!code || !writeStoredAccountCode(store, code) || !writeStoredGuestSecret(store, guestSecret)) {
      return { ok: false, error: 'invalid_response' };
    }
    return { ok: true, link: `${code}~${guestSecret}` };
  } catch {
    return { ok: false, error: 'unreachable' };
  }
}

export function linkAccountCode(storage: Storage | undefined, raw: string): string | null {
  if (!storage) return null;
  const parsed = parseAccountLink(raw);
  if (!parsed) return null;
  const store = storage as AccountStorage;
  const code = writeStoredAccountCode(store, parsed.code);
  if (!code) return null;
  if (parsed.secret) {
    writeStoredGuestSecret(store, parsed.secret);
    return `${code}~${parsed.secret}`;
  }
  try {
    store.removeItem(GUEST_SECRET_STORAGE_KEY);
  } catch {
    /* ignore */
  }
  return code;
}

export function unlinkAccountCode(storage?: Storage): void {
  clearStoredAccountCode(storage as AccountStorage | undefined);
}

export async function pullCloudSave(
  storage?: Storage,
  now = Date.now(),
): Promise<CloudSyncResult> {
  if (cloudDisabled()) return { status: 'skipped', reason: 'cloud sync off' };
  try {
    const bindLegacy = prepareLegacyGuestBind(storage);
    const res = await fetch(CLOUD_SAVE_PATH, {
      method: 'GET',
      credentials: 'same-origin',
      headers: authHeaders(storage, { bindLegacy }),
    });
    if (res.status === 404) return { status: 'skipped', reason: 'no cloud save' };
    if (res.status === 401 || res.status === 403) {
      return { status: 'skipped', reason: `http ${res.status}` };
    }
    if (!res.ok) return { status: 'skipped', reason: `http ${res.status}` };
    const body = (await res.json()) as { save?: unknown; updatedAt?: string };
    if (!body?.save) return { status: 'skipped', reason: 'empty cloud save' };
    const save = loadSaveFromRaw(JSON.stringify(body.save), now);
    if (!save) return { status: 'skipped', reason: 'invalid cloud save' };
    const result: CloudSyncResult = { status: 'pulled', save, updatedAt: body.updatedAt };
    lastResult = result;
    lastError = null;
    return result;
  } catch {
    lastError = 'unreachable';
    return { status: 'skipped', reason: 'unreachable' };
  }
}

export async function pushCloudSave(
  save: SaveData,
  storage?: Storage,
  opts: { force?: boolean } = {},
): Promise<CloudSyncResult> {
  if (cloudDisabled()) return { status: 'skipped', reason: 'cloud sync off' };
  const linked = isLinked(storage);
  // Guests with no session and no account code only ever 401. Identity-only
  // hosts still GET on boot; automatic and explicit PUTs wait until we know
  // a link (session or account code). Guest-secret headers stay in authHeaders.
  if (!linked) return { status: 'skipped', reason: 'not linked' };
  try {
    const bindLegacy = prepareLegacyGuestBind(storage);
    const url = opts.force ? `${CLOUD_SAVE_PATH}?force=1` : CLOUD_SAVE_PATH;
    const res = await fetch(url, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: {
        ...authHeaders(storage, { bindLegacy }),
        ...csrfHeaders(),
        'content-type': 'application/json',
      },
      body: JSON.stringify(toPersistedSave(save)),
    });
    if (res.status === 204 || res.status === 200) {
      if (res.status === 200) {
        const body = (await res.json().catch(() => null)) as {
          gold?: unknown;
          raidGoldSeq?: unknown;
        } | null;
        if (body && typeof body.gold === 'number' && Number.isFinite(body.gold)) {
          save.gold = Math.max(0, Math.floor(body.gold));
        }
        if (body && typeof body.raidGoldSeq === 'number' && Number.isFinite(body.raidGoldSeq)) {
          save.raidGoldSeq = Math.max(0, Math.floor(body.raidGoldSeq));
        }
      }
      const result: CloudSyncResult = { status: 'pushed' };
      lastResult = result;
      lastError = null;
      return result;
    }
    if (res.status === 409) {
      const body = (await res.json()) as { save?: unknown; updatedAt?: string };
      const cloud = body?.save ? loadSaveFromRaw(JSON.stringify(body.save)) : null;
      if (cloud) {
        const result: CloudSyncResult = {
          status: 'conflict',
          local: save,
          cloud,
          cloudUpdatedAt: body.updatedAt,
        };
        lastResult = result;
        return result;
      }
    }
    if (res.status === 404 || res.status === 401 || res.status === 403) {
      if (!linked && (res.status === 401 || res.status === 403)) {
        return { status: 'skipped', reason: 'not linked' };
      }
      return { status: 'skipped', reason: `http ${res.status}` };
    }
    lastError = `http ${res.status}`;
    return { status: 'skipped', reason: `http ${res.status}` };
  } catch {
    lastError = 'unreachable';
    return { status: 'skipped', reason: 'unreachable' };
  }
}

/**
 * Prefer the newer of local vs cloud by `savedAt`.
 * Returns conflict when timestamps differ and caller may want to ask.
 */
export async function syncCloudSave(
  storage: Storage | undefined,
  local: SaveData,
  now = Date.now(),
  opts: { askOnConflict?: boolean } = {},
): Promise<{ save: SaveData; result: CloudSyncResult }> {
  const linked = isLinked(storage);
  // Always try pull when linked; also try when unlinked (identity may be present).
  const pulled = await pullCloudSave(storage, now);
  if (pulled.status !== 'pulled') {
    if (pulled.status === 'skipped' && pulled.reason === 'no cloud save') {
      const push = await pushCloudSave(local, storage);
      return { save: local, result: push.status === 'pushed' ? push : pulled };
    }
    if (!linked && pulled.status === 'skipped') {
      return { save: local, result: pulled };
    }
    const push = await pushCloudSave(local, storage);
    return { save: local, result: push.status === 'pushed' ? push : pulled };
  }

  const localAligned = alignSaveToGlobalSeason(local, now);
  const cloudAligned = alignSaveToGlobalSeason(pulled.save, now);
  // A cloud payload from a previous season must not replace progress already
  // earned in the current global season (that would wipe twice).
  if (cloudAligned.rolled && !localAligned.rolled) {
    writeSave(storage, localAligned.save, now);
    const push = await pushCloudSave(localAligned.save, storage, { force: true });
    return { save: localAligned.save, result: push.status === 'pushed' ? push : { status: 'unchanged' } };
  }
  if (localAligned.rolled && !cloudAligned.rolled) {
    writeSave(storage, cloudAligned.save, now);
    const result: CloudSyncResult = {
      status: 'pulled',
      save: cloudAligned.save,
      updatedAt: pulled.updatedAt,
    };
    lastResult = result;
    return { save: cloudAligned.save, result };
  }

  const cloud = cloudAligned.save;
  const localSave = localAligned.save;
  const localAt = localSave.savedAt ?? 0;
  const cloudAt = cloud.savedAt ?? 0;

  if (opts.askOnConflict && localAt !== cloudAt && localAt > 0 && cloudAt > 0) {
    const result: CloudSyncResult = {
      status: 'conflict',
      local: localSave,
      cloud,
      cloudUpdatedAt: pulled.updatedAt,
    };
    lastResult = result;
    return { save: localSave, result };
  }

  const preferCloud = cloudAt > localAt;
  if (preferCloud) {
    writeSave(storage, cloud, now);
    const result: CloudSyncResult = { status: 'pulled', save: cloud, updatedAt: pulled.updatedAt };
    lastResult = result;
    return { save: cloud, result };
  }
  const push = await pushCloudSave(localSave, storage);
  return {
    save: localSave,
    result: push.status === 'pushed' ? push : { status: 'unchanged' },
  };
}

/** Debounced auto-push after a real local write. Skipped when the client knows it is unlinked. */
export function scheduleCloudPush(storage: Storage | undefined, save: SaveData, delayMs = 2500): void {
  if (cloudDisabled() || !isLinked(storage)) {
    if (pushTimer) {
      clearTimeout(pushTimer);
      pushTimer = null;
    }
    pendingSave = null;
    pendingStorage = undefined;
    return;
  }
  pendingSave = save;
  pendingStorage = storage;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    const next = pendingSave;
    const store = pendingStorage;
    pendingSave = null;
    if (!next) return;
    void pushCloudSave(next, store).then((result) => {
      if (result.status === 'conflict') {
        // Auto path: newer already compared server-side; force only if local is newer.
        const cloudAt = result.cloud.savedAt ?? 0;
        const localAt = next.savedAt ?? 0;
        if (localAt >= cloudAt) {
          void pushCloudSave(next, store, { force: true });
        }
      }
    });
  }, delayMs);
}

/**
 * Immediately push the pending (or provided) save with force.
 * Used after local/season reset so a later boot pull cannot revive wiped acts.
 */
export function flushCloudPush(
  storage: Storage | undefined,
  save: SaveData,
): void {
  if (cloudDisabled() || !isLinked(storage)) {
    if (pushTimer) {
      clearTimeout(pushTimer);
      pushTimer = null;
    }
    pendingSave = null;
    pendingStorage = undefined;
    return;
  }
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }
  pendingSave = null;
  pendingStorage = undefined;
  void pushCloudSave(save, storage, { force: true });
}

export function applyCloudSave(
  storage: Storage | undefined,
  save: SaveData,
  now = Date.now(),
): SaveData {
  writeSave(storage, save, now);
  return save;
}
