/**
 * Live 4v4 matchmaking API.
 * POST /api/daggah-match  { action: 'enqueue'|'poll'|'cancel'|'report'|'claim-clan-chest', ... }
 *
 * Auth required. Falls back to database_unavailable (503) when Postgres is down —
 * clients keep the labeled AI practice path.
 */
import { HERO_CLASSES, PVP_LANE_ORDER, type HeroClass, type SkillId } from '../../src/data/types';
import { isValidBracket, LIVE_QUEUE_FALLBACK_S } from '../../src/game/matchmaking';
import { humanIdForUser, sanitizeClanCode, sanitizeClanName, sanitizeMemberName } from '../../src/game/clanAdmit';
import { getHallByCode } from './clanHallStore';
import { bracketTokenReward, type ClanBracketId } from '../../src/game/clanBrackets';
import { applyVerifiedMatchOutcome } from './clanBoard';
import { extractSessionToken, resolveSessionToken, clientIp, ownerKeyForUser } from './auth';
import { assertCsrf } from './csrf';
import { isDatabaseUnavailable, isUndefinedTable, sql } from './db';
import { hitRateLimit } from './rateLimit';
import { readJsonBody } from './readBody';
import { claimClanChestForOwner } from './clanChestClaim';
import { getSave, parseStoredPayload } from './saves';
import { TEN_MINUTES_MS, envLimit, guardIpAndGlobal } from './traffic';
import {
  findReadyMatchForUser,
  getMatch,
  listMatchReports,
  matchForUser,
  pruneStaleQueue,
  readPollSnapshot,
  recordMatchReport,
  removeQueueTicket,
  tryFormMatch,
  upsertQueueTicket,
  type FormedMatch,
} from './matchStore';

const BODY_MAX_BYTES = 180_000;
const NO_STORE = { 'cache-control': 'private, no-store' } as const;
/** In front of session lookup. High enough for ~1/s queue polls from one network. */
const MATCH_IP_LIMIT = 1_200;
const MATCH_GLOBAL_LIMIT = 20_000;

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
        hint: 'Matchmaking is temporarily unavailable. Queue vs AI still works.',
      },
      503,
    );
  }
  if (isUndefinedTable(error)) {
    return json(
      {
        error: 'schema_missing',
        hint: 'Matchmaking tables are not ready yet. Try Queue vs AI.',
      },
      503,
    );
  }
  return json(
    {
      error: 'internal',
      hint: 'Matchmaking request failed. Try Queue vs AI.',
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

type QueueRosterMember = {
  id: string;
  name: string;
  heroClass: HeroClass;
  role: 'leader' | 'officer' | 'member';
  isPlayer: boolean;
  isAi: boolean;
  level: number;
  cp: number;
  loadout: SkillId[];
  primary: SkillId | null;
  gear?: unknown;
};

type KnownFighter = { cp: number; level: number; gear?: unknown };

function parseRoster(raw: unknown): QueueRosterMember[] | { error: string } {
  if (!Array.isArray(raw) || raw.length !== 4) {
    return { error: 'Roster must be exactly 4 fighters (one of each class).' };
  }
  const seen = new Set<string>();
  const members: QueueRosterMember[] = [];
  for (const row of raw) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      return { error: 'Invalid roster member.' };
    }
    const m = row as Record<string, unknown>;
    if (!isHeroClass(m.heroClass)) return { error: 'Invalid hero class.' };
    if (seen.has(m.heroClass)) return { error: 'Duplicate class in roster.' };
    seen.add(m.heroClass);
    const id = typeof m.id === 'string' ? m.id.slice(0, 48) : '';
    if (!id) return { error: 'Missing member id.' };
    const level = Math.max(1, Math.min(99, Math.floor(Number(m.level) || 1)));
    const cp = Math.max(0, Math.min(1_000_000, Math.floor(Number(m.cp) || 0)));
    const loadoutRaw = Array.isArray(m.loadout) ? m.loadout : [];
    const loadout = loadoutRaw
      .filter((x): x is string => typeof x === 'string')
      .map((x) => x.slice(0, 48) as SkillId)
      .slice(0, 4);
    const primary =
      typeof m.primary === 'string' && m.primary.trim()
        ? (m.primary.slice(0, 48) as SkillId)
        : null;
    members.push({
      id,
      name: sanitizeMemberName(typeof m.name === 'string' ? m.name : 'Unknown'),
      heroClass: m.heroClass,
      role:
        m.role === 'leader' || m.role === 'officer' || m.role === 'member' ? m.role : 'member',
      isPlayer: m.isPlayer === true,
      isAi: m.isPlayer === true ? false : m.isAi !== false,
      level,
      cp,
      loadout,
      primary,
      gear: m.gear && typeof m.gear === 'object' ? m.gear : undefined,
    });
  }
  for (const cls of HERO_CLASSES) {
    if (!seen.has(cls)) return { error: `Missing ${cls} in roster.` };
  }
  // Stable front→back class order for deterministic sims (Warrior tank first).
  members.sort(
    (a, b) => PVP_LANE_ORDER.indexOf(a.heroClass) - PVP_LANE_ORDER.indexOf(b.heroClass),
  );
  return members;
}

function collectKnownFighters(
  save: unknown,
  hallMembers: Array<{ id: string; cp?: number; level?: number; gear?: unknown }> | undefined,
): Map<string, KnownFighter> {
  const known = new Map<string, KnownFighter>();
  const take = (id: unknown, cp: unknown, level: unknown, gear: unknown) => {
    if (typeof id !== 'string' || !id) return;
    const key = id.slice(0, 48);
    known.set(key, {
      cp: Math.max(0, Math.min(1_000_000, Math.floor(Number(cp) || 0))),
      level: Math.max(1, Math.min(99, Math.floor(Number(level) || 1))),
      gear: gear && typeof gear === 'object' ? gear : undefined,
    });
  };
  for (const m of hallMembers ?? []) take(m.id, m.cp, m.level, m.gear);
  if (save && typeof save === 'object' && !Array.isArray(save)) {
    const clan = (save as { clan?: unknown }).clan;
    if (clan && typeof clan === 'object' && !Array.isArray(clan)) {
      const members = Array.isArray((clan as { members?: unknown }).members)
        ? ((clan as { members: unknown[] }).members)
        : [];
      for (const row of members) {
        if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
        const m = row as Record<string, unknown>;
        take(m.id, m.cp, m.level, m.gear);
      }
    }
  }
  return known;
}

/**
 * Prefer CP / level / gear from the account save (just pushed) and the cloud hall.
 * teamCp / avgCp are recomputed so a client cannot inflate matchmaking bands.
 */
export function authorizeEnqueueRoster(
  members: QueueRosterMember[],
  save: unknown,
  hallMembers?: Array<{ id: string; cp?: number; level?: number; gear?: unknown }>,
): { members: QueueRosterMember[]; teamCp: number; avgCp: number } {
  const known = collectKnownFighters(save, hallMembers);
  const out = members.map((m) => {
    const hit = known.get(m.id);
    if (!hit) return m;
    return {
      ...m,
      cp: hit.cp,
      level: hit.level,
      gear: hit.gear !== undefined ? hit.gear : m.gear,
    };
  });
  const teamCp = Math.max(
    0,
    Math.min(
      4_000_000,
      out.reduce((sum, m) => sum + m.cp, 0),
    ),
  );
  const avgCp = Math.max(1, Math.min(1_000_000, Math.round(teamCp / Math.max(1, out.length))));
  return { members: out, teamCp, avgCp };
}

function publicMatch(m: FormedMatch) {
  let allyRoster: unknown = [];
  let enemyRoster: unknown = [];
  try {
    allyRoster = JSON.parse(m.allyRosterJson);
  } catch {
    allyRoster = [];
  }
  try {
    enemyRoster = JSON.parse(m.enemyRosterJson);
  } catch {
    enemyRoster = [];
  }
  return {
    matchId: m.id,
    seed: m.seed,
    bracket: m.bracket,
    bandLabel: m.bandLabel,
    ally: {
      clanCode: m.allyClanCode,
      clanName: m.allyClanName,
      teamCp: m.allyTeamCp,
      roster: allyRoster,
    },
    enemy: {
      clanCode: m.enemyClanCode,
      clanName: m.enemyClanName,
      teamCp: m.enemyTeamCp,
      roster: enemyRoster,
    },
    live: true,
  };
}

const ROSTER_COUNT_CAP = 25;

/** Members include AI fillers. Humans are real seats only (`isPlayer` or `isAi === false`). */
export function countsFromRoster(roster: unknown): { members: number; humans: number } {
  const list = Array.isArray(roster) ? roster : [];
  const capped = list.slice(0, ROSTER_COUNT_CAP);
  let humans = 0;
  for (const row of capped) {
    if (!row || typeof row !== 'object') continue;
    const m = row as { isAi?: unknown; isPlayer?: unknown };
    if (m.isPlayer === true || m.isAi === false) humans += 1;
  }
  return { members: capped.length, humans: Math.min(ROSTER_COUNT_CAP, humans) };
}

/**
 * Season-board roster size comes from the server roster.
 * Client `members` / `humans` that disagree are discarded (not stored).
 */
export function resolveReportRosterCounts(
  serverRoster: unknown,
  client: { members?: unknown; humans?: unknown },
): { members: number; humans: number; rejectedClient: boolean } {
  const derived = countsFromRoster(serverRoster);
  const membersSent = client.members !== undefined && client.members !== null && client.members !== '';
  const humansSent = client.humans !== undefined && client.humans !== null && client.humans !== '';
  const membersNum = Number(client.members);
  const humansNum = Number(client.humans);
  const membersBad =
    membersSent && (!Number.isFinite(membersNum) || Math.floor(membersNum) !== derived.members);
  const humansBad =
    humansSent && (!Number.isFinite(humansNum) || Math.floor(humansNum) !== derived.humans);
  return { ...derived, rejectedClient: membersBad || humansBad };
}

async function rosterCountsForReport(
  userId: string,
  clanCode: string,
  fightRosterJson: string,
  client: { members?: unknown; humans?: unknown },
): Promise<{ members: number; humans: number; rejectedClient: boolean }> {
  let serverRoster: unknown = [];
  if (clanCode) {
    const hall = await getHallByCode(clanCode);
    const humanId = humanIdForUser(userId);
    if (hall?.clan.members.some((m) => m.id === humanId && m.isAi === false)) {
      serverRoster = hall.clan.members;
      return resolveReportRosterCounts(serverRoster, client);
    }
  }
  try {
    serverRoster = JSON.parse(fightRosterJson);
  } catch {
    serverRoster = [];
  }
  return resolveReportRosterCounts(serverRoster, client);
}

/**
 * Clan membership and display name come from the account's stored save.
 * A caller-supplied code or name that disagrees is rejected.
 */
export function clanIdentityFromSave(save: unknown): { clanCode: string; clanName: string } | null {
  if (!save || typeof save !== 'object' || Array.isArray(save)) return null;
  const clan = (save as { clan?: unknown }).clan;
  if (!clan || typeof clan !== 'object' || Array.isArray(clan)) return null;
  const c = clan as { code?: unknown; name?: unknown };
  const clanCode = sanitizeClanCode(typeof c.code === 'string' ? c.code : '');
  const clanName = sanitizeClanName(typeof c.name === 'string' ? c.name : '');
  if (clanCode.length < 4 || clanName.length < 2) return null;
  return { clanCode, clanName };
}

/** Omitted client fields are filled from the save. Present fields must match. */
export function clientClanMatches(
  stored: { clanCode: string; clanName: string },
  sentCode: unknown,
  sentName: unknown,
): boolean {
  if (sentCode !== undefined && sentCode !== null && sentCode !== '') {
    const code = sanitizeClanCode(typeof sentCode === 'string' ? sentCode : '');
    if (code !== stored.clanCode) return false;
  }
  if (sentName !== undefined && sentName !== null && sentName !== '') {
    const name = sanitizeClanName(typeof sentName === 'string' ? sentName : '');
    if (name !== stored.clanName) return false;
  }
  return true;
}

/** The human seat's display name must be the authenticated username. */
export function rosterPlayerNameOk(roster: unknown, username: string): boolean {
  if (!Array.isArray(roster)) return false;
  const expected = sanitizeMemberName(username);
  const players = roster.filter(
    (row) => row && typeof row === 'object' && (row as { isPlayer?: unknown }).isPlayer === true,
  );
  if (players.length !== 1) return false;
  const raw = (players[0] as { name?: unknown }).name;
  const name = sanitizeMemberName(typeof raw === 'string' ? raw : '');
  return name === expected;
}

function waitFromTicket(createdAt: string | Date): number {
  const t = createdAt instanceof Date ? createdAt.getTime() : new Date(createdAt).getTime();
  return Math.max(0, (Date.now() - t) / 1000);
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      ...NO_STORE,
      allow: 'POST, OPTIONS',
    },
  });
}

export async function POST(request: Request): Promise<Response> {
  try {
    const csrf = assertCsrf(request);
    if (csrf) return csrf;
    const pre = await guardIpAndGlobal(
      request,
      'match:post',
      envLimit('DAGGAH_MATCH_IP_LIMIT', MATCH_IP_LIMIT),
      envLimit('DAGGAH_MATCH_GLOBAL_LIMIT', MATCH_GLOBAL_LIMIT),
      TEN_MINUTES_MS,
    );
    if (!pre.ok) return limited(pre.retryAfterSec);

    let body: unknown;
    try {
      body = await readJsonBody(request, BODY_MAX_BYTES);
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

    const rate = await hitRateLimit(`match:post:${user.id}`, 90, 10 * 60 * 1000);
    if (!rate.ok) return limited(rate.retryAfterSec);
    // Soft prune occasionally so abandoned tickets don't clog the pool.
    if (Math.random() < 0.08) {
      void pruneStaleQueue().catch(() => undefined);
    }

    if (action === 'cancel') {
      await removeQueueTicket(user.id);
      return json({ ok: true, status: 'cancelled' });
    }

    if (action === 'claim-clan-chest') {
      const matchId = typeof obj.matchId === 'string' ? obj.matchId.slice(0, 48) : '';
      let matchSeed: number | null = null;
      if (matchId) {
        const match = await getMatch(matchId);
        if (!match) return json({ error: 'not_found', hint: 'Match not found.' }, 404);
        if (match.team_a_user_id !== user.id && match.team_b_user_id !== user.id) {
          return json({ error: 'forbidden' }, 403);
        }
        const reports = await listMatchReports(matchId);
        const mine = reports.find((r) => r.user_id === user.id);
        if (!mine || !mine.won) {
          return json(
            {
              error: 'not_eligible',
              hint: 'Report a win for this match before claiming the Clan chest.',
            },
            400,
          );
        }
        matchSeed = Number(match.seed);
        if (!Number.isFinite(matchSeed)) matchSeed = null;
      }
      const claimed = await claimClanChestForOwner({
        ownerKey: ownerKeyForUser(user.id),
        userId: user.id,
        matchId: matchId || null,
        matchSeed,
      });
      if (!claimed.ok) {
        return json(
          { error: claimed.error, hint: claimed.hint },
          claimed.status,
        );
      }
      return json({
        ok: true,
        status: 'clan-chest',
        item: claimed.item,
        capeDropped: claimed.capeDropped,
        clanChestsToday: claimed.clanChestsToday,
        clanCapePity: claimed.clanCapePity,
        clanChestDayKey: claimed.clanChestDayKey,
      });
    }

    if (action === 'poll' || action === 'enqueue') {
      // A poll reads the ready match, the ticket, and peer headers in one query.
      // Enqueue still checks for a ready match before it writes a ticket.
      const snap = action === 'poll' ? await readPollSnapshot(user.id) : null;
      const ready = snap ? snap.ready : await findReadyMatchForUser(user.id);
      if (ready) {
        const view = matchForUser(ready, user.id);
        if (view) {
          await removeQueueTicket(user.id);
          return json({ ok: true, status: 'matched', match: publicMatch(view) });
        }
      }

      if (action === 'enqueue') {
        const row = await getSave(ownerKeyForUser(user.id));
        const savePayload = row ? parseStoredPayload(row.payload) : null;
        const stored = savePayload ? clanIdentityFromSave(savePayload) : null;
        if (!stored) {
          return json(
            { error: 'missing_clan', hint: 'Sync your clan save, then queue again.' },
            400,
          );
        }
        if (!clientClanMatches(stored, obj.clanCode, obj.clanName)) {
          return json(
            { error: 'clan_mismatch', hint: 'Clan does not match your cloud save.' },
            403,
          );
        }
        if (!rosterPlayerNameOk(obj.roster, user.username)) {
          return json(
            { error: 'name_mismatch', hint: 'Fighter name must match your account.' },
            403,
          );
        }
        const clanCode = stored.clanCode;
        const clanName = stored.clanName;
        if (!isValidBracket(obj.bracket)) return json({ error: 'invalid_bracket' }, 400);
        const rosterParsed = parseRoster(obj.roster);
        if (!Array.isArray(rosterParsed)) {
          return json({ error: 'invalid_roster', hint: rosterParsed.error }, 400);
        }
        const hall = await getHallByCode(clanCode);
        const authorized = authorizeEnqueueRoster(
          rosterParsed,
          savePayload,
          hall?.clan.members,
        );
        const seasonId = Math.max(1, Math.floor(Number(obj.seasonId) || 1));
        await upsertQueueTicket({
          userId: user.id,
          clanCode,
          clanName,
          teamCp: authorized.teamCp,
          avgCp: authorized.avgCp,
          bracket: obj.bracket,
          challengeUp: obj.challengeUp === true,
          atTop: obj.atTop === true || obj.bracket === 'nightscar',
          rosterJson: JSON.stringify(authorized.members),
          seasonId,
        });
      }

      const formed = await tryFormMatch(user.id, snap ?? undefined);
      if (formed.match) {
        const view = matchForUser(formed.match, user.id);
        if (view) return json({ ok: true, status: 'matched', match: publicMatch(view) });
      }

      const ticket = formed.ticket;
      if (!ticket) {
        if (action === 'poll') {
          return json({ ok: true, status: 'idle', fallbackAfterS: LIVE_QUEUE_FALLBACK_S });
        }
        return json({ error: 'not_queued' }, 404);
      }
      const waitS = waitFromTicket(ticket.created_at);
      return json({
        ok: true,
        status: 'queued',
        ticketId: ticket.id,
        waitS: Math.round(waitS * 10) / 10,
        bracket: ticket.bracket,
        fallbackAfterS: LIVE_QUEUE_FALLBACK_S,
        peersNeeded: true,
      });
    }

    if (action === 'report') {
      const matchId = typeof obj.matchId === 'string' ? obj.matchId.slice(0, 48) : '';
      if (!matchId) return json({ error: 'missing_match' }, 400);
      const match = await getMatch(matchId);
      if (!match) return json({ error: 'not_found' }, 404);
      if (match.team_a_user_id !== user.id && match.team_b_user_id !== user.id) {
        return json({ error: 'forbidden' }, 403);
      }
      // Already settled — accept idempotent re-reports without rewriting the board.
      if (match.status === 'reported' || match.status === 'season_applied') {
        return json({ ok: true, reported: false, matchId, board: match.status });
      }

      const won = obj.won === true;
      const seasonId = Math.max(1, Math.floor(Number(obj.seasonId) || 1));
      const isA = match.team_a_user_id === user.id;
      // Clan identity comes from the formed match, not the client payload.
      const clanCode = sanitizeClanCode(isA ? match.team_a_clan_code : match.team_b_clan_code);
      const clanName = sanitizeClanName(isA ? match.team_a_clan_name : match.team_b_clan_name);
      // Roster size is the stored hall (AI fillers included) or, with no hall,
      // the fight roster already saved on the match. Client counts are not stored.
      const rosterCounts = await rosterCountsForReport(
        user.id,
        clanCode,
        isA ? match.team_a_roster : match.team_b_roster,
        { members: obj.members, humans: obj.humans },
      );
      const members = rosterCounts.members;
      const humans = rosterCounts.humans;

      const { firstReport, reportCount } = await recordMatchReport({
        matchId,
        userId: user.id,
        won,
        seasonId,
        clanCode: clanCode || null,
        clanName: clanName || null,
        tokens: 0,
        members,
        humans,
      });

      // Season board updates only after both sides report complementary outcomes.
      let boardApplied = false;
      if (firstReport && reportCount >= 2) {
        const reports = await listMatchReports(matchId);
        const agree =
          reports.length === 2 &&
          Boolean(reports[0]?.won) !== Boolean(reports[1]?.won);
        if (agree) {
          const claimed = await sql<{ id: string }>(
            `update matches set status = 'season_applied'
             where id = $1 and status = 'reported'
             returning id`,
            [matchId],
          );
          if (claimed[0]) {
            const bracket = isValidBracket(match.bracket)
              ? (match.bracket as ClanBracketId)
              : 'veteran';
            for (const row of reports) {
              if (!row.clan_code) continue;
              const tokenDelta = bracketTokenReward(bracket, Boolean(row.won));
              await applyVerifiedMatchOutcome({
                ownerKey: row.user_id,
                seasonId: Math.max(1, Math.floor(Number(row.season_id) || seasonId)),
                clanCode: row.clan_code,
                clanName: row.clan_name,
                won: Boolean(row.won),
                tokenDelta,
                members: Math.max(0, Math.min(25, Math.floor(Number(row.members) || 0))),
                humans: Math.max(0, Math.min(25, Math.floor(Number(row.humans) || 0))),
              }).catch((err) => {
                console.error(
                  'verified match season apply failed',
                  err instanceof Error ? err.message : err,
                );
              });
            }
            boardApplied = true;
          }
        }
      }

      return json({
        ok: true,
        reported: firstReport,
        matchId,
        boardApplied,
        awaitingPeer: firstReport && reportCount < 2,
      });
    }

    // Touch rate limit key with IP for anonymous probes.
    void clientIp(request);
    return json({ error: 'unknown_action' }, 400);
  } catch (error) {
    return internalError(error, 'POST /api/daggah-match');
  }
}
