/**
 * Cross-device clan hall API.
 * POST /api/daggah-clan  { action: 'create'|'join'|'sync'|'publish'|'record-fight'|'leave', ... }
 * GET  /api/daggah-clan?code=ABC123  → public hall snapshot (roster + code)
 *
 * Auth required for create/join/publish/record-fight/leave/sync. Local/dev falls
 * back to client localStorage when this API returns database_unavailable.
 */
import {
  admitRealMember,
  canPublishHall,
  hallSnapshot,
  humanIdForUser,
  readClanSeasonRecord,
  sanitizeClanCode,
  sanitizeClanName,
  sanitizeMemberName,
  type ClanData,
  type ClanPlayerSnapshot,
  type ClanRole,
} from '../../src/game/clanAdmit';
import { BRACKET_TOKEN_WIN } from '../../src/game/clanBrackets';
import { HERO_CLASSES, type HeroClass, type SkillId } from '../../src/data/types';
import { extractSessionToken, resolveSessionToken, clientIp } from './auth';
import { assertCsrf } from './csrf';
import { isDatabaseUnavailable, isUndefinedTable } from './db';
import { hitRateLimit } from './rateLimit';
import { readJsonBody } from './readBody';
import { TEN_MINUTES_MS, envLimit, guardIpAndGlobal } from './traffic';
import { clearOwnerSeasonClanBinding } from './clanBoard';
import {
  clearSeat,
  getHallByCode,
  getSeat,
  leaveHallForUser,
  setSeat,
  syncSeatsFromClan,
  upsertHall,
} from './clanHallStore';
import { randomBytes } from './webCrypto';

const CLAN_BODY_MAX_BYTES = 120_000;
const NO_STORE = { 'cache-control': 'private, no-store' } as const;

/**
 * Founding a clan gets its own budget so join/leave retries and hall browsing
 * cannot false-positive block Create (live “Help” 429).
 */
const CLAN_CREATE_LIMIT = 40;
const CLAN_CREATE_WINDOW_MS = 10 * 60 * 1000;
/** Join / leave — separate from create + sync. */
const CLAN_MUTATE_LIMIT = 40;
const CLAN_MUTATE_WINDOW_MS = 10 * 60 * 1000;
/** Sync / publish — high budget; clan hall UI may refresh often while browsing. */
const CLAN_SYNC_LIMIT = 240;
const CLAN_SYNC_WINDOW_MS = 10 * 60 * 1000;
/** Incremental AI/live hall fights (not the public season board). */
const CLAN_FIGHT_LIMIT = 80;
const CLAN_FIGHT_WINDOW_MS = 10 * 60 * 1000;
/** Public GET by invite code. */
const CLAN_GET_LIMIT = 120;
const CLAN_GET_WINDOW_MS = 10 * 60 * 1000;
/** Cap tokens credited per record-fight (Nightscar win). */
const RECORD_FIGHT_TOKEN_CAP = BRACKET_TOKEN_WIN.nightscar;

const INVITE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function mintInviteCode(): string {
  const bytes = randomBytes(6);
  let s = '';
  for (let i = 0; i < 6; i++) s += INVITE_CODE_ALPHABET[bytes[i]! % INVITE_CODE_ALPHABET.length]!;
  return s;
}

function json(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return Response.json(data, { status, headers: { ...NO_STORE, ...extraHeaders } });
}

function limited(retryAfterSec: number): Response {
  return json({ error: 'rate_limited', retryAfterSec }, 429, {
    'retry-after': String(retryAfterSec),
  });
}

function internalError(error: unknown, where: string): Response {
  console.error(`${where} failed`, error instanceof Error ? error.message : 'unknown');
  if (isDatabaseUnavailable(error)) {
    return json(
      {
        error: 'database_unavailable',
        hint: 'Clan hall cloud is temporarily unavailable. Local halls still work on this device.',
      },
      503,
    );
  }
  if (isUndefinedTable(error)) {
    return json(
      {
        error: 'schema_missing',
        hint: 'Clan hall tables are not ready yet. Try again in a moment.',
      },
      503,
    );
  }
  return json(
    {
      error: 'internal',
      hint: 'Clan hall request failed. Try again, or continue with a local hall.',
    },
    500,
  );
}

async function requireUser(request: Request) {
  const token = extractSessionToken(request);
  if (!token) return { error: json({ error: 'unauthorized' }, 401) as Response };
  const user = await resolveSessionToken(token);
  if (!user) return { error: json({ error: 'unauthorized' }, 401) as Response };
  return { token, user };
}

function isHeroClass(value: unknown): value is HeroClass {
  return typeof value === 'string' && (HERO_CLASSES as readonly string[]).includes(value);
}

function parsePlayerSnapshot(
  obj: Record<string, unknown>,
  userId: string,
  username: string,
): ClanPlayerSnapshot | string {
  if (!isHeroClass(obj.heroClass)) return 'Invalid hero class.';
  const level = Number(obj.level);
  const cp = Number(obj.cp);
  if (!Number.isFinite(level) || level < 1 || level > 99) return 'Invalid level.';
  if (!Number.isFinite(cp) || cp < 0 || cp > 1_000_000) return 'Invalid CP.';
  const loadoutRaw = Array.isArray(obj.loadout) ? obj.loadout : [];
  const loadout = loadoutRaw
    .filter((id): id is string => typeof id === 'string')
    .map((id) => id.slice(0, 48) as SkillId)
    .slice(0, 4);
  const primary =
    typeof obj.primary === 'string' && obj.primary.trim()
      ? (obj.primary.slice(0, 48) as SkillId)
      : null;
  const rawMemberName =
    typeof obj.memberName === 'string'
      ? obj.memberName
      : typeof obj.displayName === 'string'
        ? obj.displayName
        : '';
  const nameOverride = rawMemberName.trim() ? sanitizeMemberName(rawMemberName) : username;
  return {
    heroClass: obj.heroClass,
    level: Math.floor(level),
    cp: Math.floor(cp),
    loadout,
    primary,
    humanId: humanIdForUser(userId),
    name: sanitizeMemberName(nameOverride || username),
  };
}

function parseClanPayload(raw: unknown): ClanData | string {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'Invalid clan payload.';
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.slice(0, 48) : '';
  const name = sanitizeClanName(typeof obj.name === 'string' ? obj.name : '');
  const code = sanitizeClanCode(typeof obj.code === 'string' ? obj.code : '');
  if (!id || !code) return 'Invalid clan id/code.';
  if (!Array.isArray(obj.members)) return 'Invalid members.';
  if (obj.members.length > 40) return 'Too many members.';
  const members = obj.members.map((m) => {
    if (!m || typeof m !== 'object') return null;
    const row = m as Record<string, unknown>;
    if (!isHeroClass(row.heroClass)) return null;
    const role = (['leader', 'officer', 'member'] as const).includes(row.role as ClanRole)
      ? (row.role as ClanRole)
      : 'member';
    const loadoutRaw = Array.isArray(row.loadout) ? row.loadout : [];
    return {
      id: typeof row.id === 'string' ? row.id.slice(0, 48) : '',
      name: sanitizeMemberName(typeof row.name === 'string' ? row.name : 'Unknown'),
      heroClass: row.heroClass,
      role,
      isPlayer: false,
      isAi: row.isAi !== false && row.isPlayer !== true,
      level: Math.max(1, Math.min(99, Math.floor(Number(row.level) || 1))),
      cp: Math.max(0, Math.min(1_000_000, Math.floor(Number(row.cp) || 0))),
      loadout: loadoutRaw
        .filter((id): id is string => typeof id === 'string')
        .map((id) => id.slice(0, 48) as SkillId)
        .slice(0, 4),
      primary:
        typeof row.primary === 'string' && row.primary.trim()
          ? (row.primary.slice(0, 48) as SkillId)
          : null,
      gear: row.gear && typeof row.gear === 'object' ? row.gear : undefined,
    };
  });
  if (members.some((m) => !m || !m.id)) return 'Invalid member row.';
  const asStat = (n: unknown) => {
    const v = typeof n === 'number' ? n : Number(n);
    return Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
  };
  return hallSnapshot({
    id,
    name,
    code,
    wins: asStat(obj.wins),
    losses: asStat(obj.losses),
    tokens: asStat(obj.tokens),
    members: members as ClanData['members'],
  });
}

function hallResponse(clan: ClanData, extra: Record<string, unknown> = {}) {
  return json({ clan: hallSnapshot(clan), ...extra });
}

/**
 * Publish may refresh AI fillers / loadouts, but roles are authorized server-side.
 * - Regular members: roles always taken from the stored hall (no self-promotion).
 * - Officers: may set member↔officer only; cannot create/demote leaders or escalate self.
 * - Leaders: may apply published roles, but the hall must keep at least one leader.
 */
export function mergePublishRoles(
  stored: ClanData,
  published: ClanData,
  publisherId: string,
): ClanData | string {
  const publisher = stored.members.find((m) => m.id === publisherId && m.isAi === false);
  if (!publisher) return 'Publisher is not a real member of this hall.';
  const canEditRoles = publisher.role === 'leader' || publisher.role === 'officer';
  const storedById = new Map(stored.members.map((m) => [m.id, m]));

  const members = published.members.map((m) => {
    const prev = storedById.get(m.id);
    if (!canEditRoles) {
      return { ...m, role: (prev?.role ?? 'member') as ClanRole };
    }
    let role = m.role as ClanRole;
    if (publisher.role === 'officer') {
      if (prev?.role === 'leader') role = 'leader';
      else if (role === 'leader') role = (prev?.role ?? 'member') as ClanRole;
      if (m.id === publisherId) role = 'officer';
      if (role !== 'leader' && role !== 'officer' && role !== 'member') role = 'member';
    }
    return { ...m, role };
  });

  if (!members.some((m) => m.role === 'leader')) {
    const priorLeader = stored.members.find((m) => m.role === 'leader');
    const restore =
      (priorLeader && members.find((m) => m.id === priorLeader.id)) ||
      members.find((m) => m.isAi === false) ||
      members[0];
    if (restore) restore.role = 'leader';
  }

  // Hall W/L/tokens move only through record-fight (and verified live board writes).
  // Publish must not accept client absolutes.
  const record = readClanSeasonRecord(stored);
  return hallSnapshot({
    ...published,
    id: stored.id || published.id,
    code: stored.code,
    wins: record.wins,
    losses: record.losses,
    tokens: record.tokens,
    members,
  });
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      ...NO_STORE,
      allow: 'GET, POST, OPTIONS',
    },
  });
}

/** Public lookup by invite code (no auth) — roster snapshot for join UI. */
export async function GET(request: Request): Promise<Response> {
  try {
    const hit = await hitRateLimit(
      `clan:get:${clientIp(request)}`,
      CLAN_GET_LIMIT,
      CLAN_GET_WINDOW_MS,
    );
    if (!hit.ok) return limited(hit.retryAfterSec);
    const globalHit = await hitRateLimit(
      'clan:get:global',
      envLimit('DAGGAH_CLAN_GET_GLOBAL_LIMIT', 20_000),
      TEN_MINUTES_MS,
    );
    if (!globalHit.ok) return limited(globalHit.retryAfterSec);
    const url = new URL(request.url);
    const code = sanitizeClanCode(url.searchParams.get('code') ?? '');
    if (!code) return json({ error: 'missing_code' }, 400);
    const hall = await getHallByCode(code);
    if (!hall) return json({ error: 'not_found' }, 404);
    return hallResponse(hall.clan, { updatedAt: hall.updatedAt });
  } catch (error) {
    return internalError(error, 'GET /api/daggah-clan');
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const csrf = assertCsrf(request);
    if (csrf) return csrf;
    const pre = await guardIpAndGlobal(
      request,
      'clan:post',
      envLimit('DAGGAH_CLAN_POST_IP_LIMIT', 2_000),
      envLimit('DAGGAH_CLAN_POST_GLOBAL_LIMIT', 20_000),
      TEN_MINUTES_MS,
    );
    if (!pre.ok) return limited(pre.retryAfterSec);

    let body: unknown;
    try {
      body = await readJsonBody(request, CLAN_BODY_MAX_BYTES);
    } catch (error) {
      if (error instanceof Error && error.message === 'too_large') {
        return json({ error: 'payload_too_large' }, 413);
      }
      return json({ error: 'invalid_json' }, 400);
    }

    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      return json({ error: 'invalid_body' }, 400);
    }
    const obj = body as Record<string, unknown>;
    const action = typeof obj.action === 'string' ? obj.action : '';

    const auth = await requireUser(request);
    if ('error' in auth && auth.error) return auth.error;
    const { user } = auth as { user: { id: string; username: string } };
    const humanId = humanIdForUser(user.id);

    // Four POST budgets: create alone, join/leave, sync/publish, and record-fight.
    // Sync chatter and join/leave retries must never burn the create allowance.
    if (action === 'create') {
      const hit = await hitRateLimit(
        `clan:create:${user.id}`,
        CLAN_CREATE_LIMIT,
        CLAN_CREATE_WINDOW_MS,
      );
      if (!hit.ok) return limited(hit.retryAfterSec);
    } else if (action === 'join' || action === 'leave') {
      const hit = await hitRateLimit(
        `clan:mutate:${user.id}`,
        CLAN_MUTATE_LIMIT,
        CLAN_MUTATE_WINDOW_MS,
      );
      if (!hit.ok) return limited(hit.retryAfterSec);
    } else if (action === 'sync' || action === 'publish') {
      const hit = await hitRateLimit(
        `clan:sync:${user.id}`,
        CLAN_SYNC_LIMIT,
        CLAN_SYNC_WINDOW_MS,
      );
      if (!hit.ok) return limited(hit.retryAfterSec);
    } else if (action === 'record-fight') {
      const hit = await hitRateLimit(
        `clan:fight:${user.id}`,
        CLAN_FIGHT_LIMIT,
        CLAN_FIGHT_WINDOW_MS,
      );
      if (!hit.ok) return limited(hit.retryAfterSec);
    } else {
      return json({ error: 'unknown_action' }, 400);
    }

    if (action === 'create') {
      const existing = await getSeat(user.id);
      if (existing) {
        const cur = await getHallByCode(existing.clanCode);
        if (cur) return hallResponse(cur.clan, { alreadyMember: true });
        await clearSeat(user.id);
      }
      const name = sanitizeClanName(typeof obj.name === 'string' ? obj.name : '');
      const player = parsePlayerSnapshot(obj, user.id, user.username);
      if (typeof player === 'string') return json({ error: 'invalid_player', hint: player }, 400);
      const clanId =
        typeof obj.clanId === 'string' && obj.clanId.trim()
          ? obj.clanId.slice(0, 48)
          : `clan_${user.id.slice(0, 8)}`;
      // Client-supplied codes stay allowed for living-AI dens claims (board codes).
      // Human create usually sends a local code too; collisions are rejected.
      // Empty/missing codes are minted with crypto (not Math.random).
      let code =
        typeof obj.code === 'string' && sanitizeClanCode(obj.code)
          ? sanitizeClanCode(obj.code)
          : '';
      if (!code) {
        for (let attempt = 0; attempt < 8 && !code; attempt++) {
          const s = mintInviteCode();
          const clash = await getHallByCode(s);
          if (!clash) code = s;
        }
      }
      if (!code) return json({ error: 'code_exhausted' }, 503);
      const clash = await getHallByCode(code);
      if (clash) return json({ error: 'code_taken' }, 409);
      const clan: ClanData = hallSnapshot({
        id: clanId,
        name,
        code,
        wins: 0,
        losses: 0,
        tokens: 0,
        members: [
          {
            id: humanId,
            name: player.name,
            heroClass: player.heroClass,
            role: 'leader',
            isPlayer: false,
            isAi: false,
            level: player.level,
            cp: player.cp,
            loadout: player.loadout,
            primary: player.primary,
          },
        ],
      });
      const saved = await upsertHall(clan);
      await setSeat(user.id, saved.code, humanId);
      return hallResponse(saved, { created: true });
    }

    if (action === 'join') {
      const existing = await getSeat(user.id);
      if (existing) {
        const cur = await getHallByCode(existing.clanCode);
        if (cur) return hallResponse(cur.clan, { alreadyMember: true });
        await clearSeat(user.id);
      }
      const code = sanitizeClanCode(typeof obj.code === 'string' ? obj.code : '');
      if (!code) return json({ error: 'missing_code' }, 400);
      const hall = await getHallByCode(code);
      if (!hall) return json({ error: 'not_found', hint: 'No clan with that code.' }, 404);
      const player = parsePlayerSnapshot(obj, user.id, user.username);
      if (typeof player === 'string') return json({ error: 'invalid_player', hint: player }, 400);
      const result = admitRealMember(hall.clan, player);
      if (!result.ok) return json({ error: 'clan_full', hint: result.error }, 409);
      const saved = await upsertHall(result.clan);
      await setSeat(user.id, saved.code, humanId);
      await syncSeatsFromClan(saved);
      return hallResponse(saved, {
        joined: true,
        replacedAi: result.replacedAi
          ? { id: result.replacedAi.id, name: result.replacedAi.name, cp: result.replacedAi.cp }
          : null,
      });
    }

    if (action === 'sync') {
      const seat = await getSeat(user.id);
      const code =
        sanitizeClanCode(typeof obj.code === 'string' ? obj.code : '') || seat?.clanCode || '';
      if (!code) return json({ error: 'not_in_clan' }, 404);
      const hall = await getHallByCode(code);
      if (!hall) {
        if (seat) await clearSeat(user.id);
        return json({ error: 'not_found' }, 404);
      }
      const inRoster = hall.clan.members.some((m) => m.id === humanId);
      if (!inRoster && seat?.clanCode !== code) {
        return json({ error: 'forbidden' }, 403);
      }
      // Refresh this user's snapshot when provided.
      if (obj.heroClass !== undefined) {
        const player = parsePlayerSnapshot(obj, user.id, user.username);
        if (typeof player !== 'string') {
          const admitted = admitRealMember(hall.clan, player);
          if (admitted.ok) {
            const saved = await upsertHall(admitted.clan);
            await setSeat(user.id, saved.code, humanId);
            await syncSeatsFromClan(saved);
            return hallResponse(saved);
          }
        }
      }
      return hallResponse(hall.clan);
    }

    if (action === 'publish') {
      const seat = await getSeat(user.id);
      if (!seat) return json({ error: 'not_in_clan' }, 404);
      const parsed = parseClanPayload(obj.clan);
      if (typeof parsed === 'string') return json({ error: 'invalid_clan', hint: parsed }, 400);
      if (sanitizeClanCode(parsed.code) !== seat.clanCode) {
        return json({ error: 'code_mismatch' }, 403);
      }
      const current = await getHallByCode(seat.clanCode);
      if (!current) return json({ error: 'not_found' }, 404);
      const publisher = current.clan.members.find((m) => m.id === humanId && m.isAi === false);
      if (!publisher) {
        return json({ error: 'forbidden', hint: 'Publisher is not a real member of this hall.' }, 403);
      }

      // Regular members cannot rewrite the shared roster. Their own snapshot
      // refreshes. Hall W/L/tokens stay on the stored hall (use record-fight).
      if (!canPublishHall(publisher.role)) {
        const record = readClanSeasonRecord(current.clan);
        const self = parsed.members.find((m) => m.id === humanId);
        const members = current.clan.members.map((m) => {
          if (!self || m.id !== humanId) return m;
          return {
            ...m,
            name: self.name,
            heroClass: self.heroClass,
            level: self.level,
            cp: self.cp,
            loadout: self.loadout,
            primary: self.primary,
            gear: self.gear,
            isAi: false,
            isPlayer: false,
            role: m.role,
          };
        });
        const saved = await upsertHall({
          ...current.clan,
          wins: record.wins,
          losses: record.losses,
          tokens: record.tokens,
          members,
        });
        await setSeat(user.id, saved.code, humanId);
        await syncSeatsFromClan(saved);
        return hallResponse(saved, { published: true, rosterLocked: true });
      }

      if (!parsed.members.some((m) => m.id === humanId && m.isAi === false)) {
        return json({ error: 'missing_self' }, 403);
      }
      // Preserve every other real member from the stored hall (merge-friendly).
      const otherReals = current.clan.members.filter(
        (m) => m.isAi === false && m.id !== humanId,
      );
      const publishedIds = new Set(parsed.members.map((m) => m.id));
      for (const real of otherReals) {
        if (!publishedIds.has(real.id)) {
          // Publisher dropped another real — reject (must use leave).
          return json({ error: 'cannot_drop_reals' }, 409);
        }
      }
      const merged = mergePublishRoles(current.clan, parsed, humanId);
      if (typeof merged === 'string') {
        return json({ error: 'forbidden', hint: merged }, 403);
      }
      const saved = await upsertHall(merged);
      await setSeat(user.id, saved.code, humanId);
      await syncSeatsFromClan(saved);
      return hallResponse(saved, { published: true });
    }

    if (action === 'record-fight') {
      const seat = await getSeat(user.id);
      if (!seat) return json({ error: 'not_in_clan' }, 404);
      const hall = await getHallByCode(seat.clanCode);
      if (!hall) return json({ error: 'not_found' }, 404);
      const member = hall.clan.members.find((m) => m.id === humanId && m.isAi === false);
      if (!member) {
        return json({ error: 'forbidden', hint: 'Not a real member of this hall.' }, 403);
      }
      const won = obj.won === true;
      const tokenDelta = Math.max(
        0,
        Math.min(RECORD_FIGHT_TOKEN_CAP, Math.floor(Number(obj.tokenDelta) || 0)),
      );
      const prev = readClanSeasonRecord(hall.clan);
      const saved = await upsertHall({
        ...hall.clan,
        wins: prev.wins + (won ? 1 : 0),
        losses: prev.losses + (won ? 0 : 1),
        tokens: prev.tokens + tokenDelta,
      });
      return hallResponse(saved, {
        recorded: true,
        won,
        tokenDelta,
      });
    }

    // action === 'leave' (create/join/sync/publish/record-fight handled above; unknown rejected earlier)
    const left = await leaveHallForUser(user.id);
    // Drop this owner's season_stats clan binding only — never wipe clan_results.
    await clearOwnerSeasonClanBinding(user.id).catch(() => {
      /* board tables optional in older envs */
    });
    return json({ left: true, clan: left ? hallSnapshot(left) : null });
  } catch (error) {
    return internalError(error, 'POST /api/daggah-clan');
  }
}
