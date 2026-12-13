/**
 * Postgres-backed 4v4 matchmaking queue + formed matches.
 */
import {
  isValidBracket,
  matchBandLabelForPair,
  ticketsCompatible,
  type MatchTicketSnap,
} from '../../src/game/matchmaking';
import type { ClanBracketId } from '../../src/game/clanBrackets';
import { randomBytes, randomUUID } from './webCrypto';
import { sql } from './db';

export type QueueRow = {
  id: string;
  user_id: string;
  clan_code: string;
  clan_name: string;
  team_cp: number;
  avg_cp: number;
  bracket: string;
  challenge_up: boolean;
  at_top: boolean;
  roster_json: string;
  season_id: number;
  created_at: string | Date;
};

export type MatchRow = {
  id: string;
  seed: number;
  bracket: string;
  band_label: string;
  team_a_user_id: string;
  team_b_user_id: string;
  team_a_clan_code: string;
  team_b_clan_code: string;
  team_a_clan_name: string;
  team_b_clan_name: string;
  team_a_roster: string;
  team_b_roster: string;
  team_a_team_cp: number;
  team_b_team_cp: number;
  status: string;
  created_at: string | Date;
};

export type EnqueueInput = {
  userId: string;
  clanCode: string;
  clanName: string;
  teamCp: number;
  avgCp: number;
  bracket: ClanBracketId;
  challengeUp: boolean;
  atTop: boolean;
  rosterJson: string;
  seasonId: number;
};

export type FormedMatch = {
  id: string;
  seed: number;
  bracket: ClanBracketId;
  bandLabel: string;
  youAreTeamA: boolean;
  allyClanCode: string;
  allyClanName: string;
  allyTeamCp: number;
  allyRosterJson: string;
  enemyClanCode: string;
  enemyClanName: string;
  enemyTeamCp: number;
  enemyRosterJson: string;
  createdAt: string | Date;
};

function asTime(v: string | Date): number {
  return v instanceof Date ? v.getTime() : new Date(v).getTime();
}

function waitSeconds(createdAt: string | Date, nowMs: number): number {
  return Math.max(0, (nowMs - asTime(createdAt)) / 1000);
}

function seedFromBytes(): number {
  const bytes = randomBytes(4);
  // Postgres integer is signed 32-bit. A full uint32 overflows the column.
  const raw =
    ((bytes[0]! << 24) | (bytes[1]! << 16) | (bytes[2]! << 8) | bytes[3]!) & 0x7fffffff;
  return raw || 1;
}

function rowToSnap(
  row: {
    user_id: string;
    clan_code: string;
    avg_cp: number;
    team_cp: number;
    bracket: string;
    at_top: boolean;
    created_at: string | Date;
  },
  nowMs: number,
): MatchTicketSnap {
  return {
    userId: row.user_id,
    clanCode: row.clan_code,
    avgCp: Number(row.avg_cp) || 0,
    teamCp: Number(row.team_cp) || 0,
    bracket: row.bracket as ClanBracketId,
    atTop: !!row.at_top,
    waitS: waitSeconds(row.created_at, nowMs),
  };
}

export async function removeQueueTicket(userId: string): Promise<void> {
  await sql(`delete from match_queue where user_id = $1`, [userId]);
}

export async function getQueueTicket(userId: string): Promise<QueueRow | null> {
  const rows = await sql<QueueRow>(
    `select id, user_id, clan_code, clan_name, team_cp, avg_cp, bracket,
            challenge_up, at_top, roster_json, season_id, created_at
     from match_queue where user_id = $1 limit 1`,
    [userId],
  );
  return rows[0] ?? null;
}

export async function upsertQueueTicket(input: EnqueueInput): Promise<QueueRow> {
  const id = `mq_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
  // ON CONFLICT keeps the original id and created_at so wait-time band
  // widening continues across polls. One round trip instead of read-write-read.
  const rows = await sql<QueueRow>(
    `insert into match_queue
       (id, user_id, clan_code, clan_name, team_cp, avg_cp, bracket,
        challenge_up, at_top, roster_json, season_id, created_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, now())
     on conflict (user_id) do update set
       clan_code = excluded.clan_code,
       clan_name = excluded.clan_name,
       team_cp = excluded.team_cp,
       avg_cp = excluded.avg_cp,
       bracket = excluded.bracket,
       challenge_up = excluded.challenge_up,
       at_top = excluded.at_top,
       roster_json = excluded.roster_json,
       season_id = excluded.season_id
     returning id, user_id, clan_code, clan_name, team_cp, avg_cp, bracket,
               challenge_up, at_top, roster_json, season_id, created_at`,
    [
      id,
      input.userId,
      input.clanCode,
      input.clanName,
      input.teamCp,
      input.avgCp,
      input.bracket,
      input.challengeUp,
      input.atTop,
      input.rosterJson,
      input.seasonId,
    ],
  );
  const row = rows[0];
  if (!row) throw new Error('queue_upsert_failed');
  return row;
}

async function insertMatch(
  a: QueueRow,
  b: QueueRow,
  nowMs: number,
): Promise<MatchRow> {
  const snapA = rowToSnap(a, nowMs);
  const snapB = rowToSnap(b, nowMs);
  const id = `m_${randomUUID().replace(/-/g, '').slice(0, 18)}`;
  const seed = seedFromBytes();
  const bandLabel = matchBandLabelForPair(snapA, snapB);
  const bracket = a.bracket;
  const rows = await sql<MatchRow>(
    `with inserted as (
       insert into matches
         (id, seed, bracket, band_label,
          team_a_user_id, team_b_user_id,
          team_a_clan_code, team_b_clan_code,
          team_a_clan_name, team_b_clan_name,
          team_a_roster, team_b_roster,
          team_a_team_cp, team_b_team_cp,
          status, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'ready', now())
       returning ${MATCH_COLUMNS}
     ),
     removed as (
       delete from match_queue where user_id = any($15::text[])
       returning id
     )
     select inserted.*, (select count(*) from removed) as removed_n from inserted`,
    [
      id,
      seed,
      bracket,
      bandLabel,
      a.user_id,
      b.user_id,
      a.clan_code,
      b.clan_code,
      a.clan_name,
      b.clan_name,
      a.roster_json,
      b.roster_json,
      a.team_cp,
      b.team_cp,
      [a.user_id, b.user_id],
    ],
  );
  const row = rows[0];
  if (!row) throw new Error('match_insert_failed');
  return row;
}

const MATCH_COLUMNS = `id, seed, bracket, band_label,
         team_a_user_id, team_b_user_id,
         team_a_clan_code, team_b_clan_code,
         team_a_clan_name, team_b_clan_name,
         team_a_roster, team_b_roster,
         team_a_team_cp, team_b_team_cp,
         status, created_at`;

/** Peer scan columns. roster_json stays off this list — it is loaded only for the peer that pairs. */
type QueuePeer = Omit<QueueRow, 'roster_json'>;

export type PollSnapshot = {
  ready: MatchRow | null;
  ticket: QueueRow | null;
  peers: QueuePeer[];
};

export type FormMatchResult = {
  match: MatchRow | null;
  ticket: QueueRow | null;
};

function asJson<T>(value: unknown): T | null {
  if (value == null) return null;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return null;
    }
  }
  if (typeof value === 'object') return value as T;
  return null;
}

function asJsonArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  const parsed = asJson<unknown>(value);
  return Array.isArray(parsed) ? (parsed as T[]) : [];
}

const MINE_AND_PEERS = `mine as (
       select id, user_id, clan_code, clan_name, team_cp, avg_cp, bracket,
              challenge_up, at_top, roster_json, season_id, created_at
       from match_queue
       where user_id = $1
       limit 1
     ),
     peers as (
       select q.id, q.user_id, q.clan_code, q.clan_name, q.team_cp, q.avg_cp, q.bracket,
              q.challenge_up, q.at_top, q.season_id, q.created_at
       from match_queue q
       where q.bracket = (select bracket from mine)
         and q.user_id <> (select user_id from mine)
         and q.clan_code <> (select clan_code from mine)
       order by q.created_at asc
       limit 40
     )`;

const PEERS_JSON = `coalesce(
         (select json_agg(peers_json order by peers_created)
          from (
            select row_to_json(peers) as peers_json, created_at as peers_created
            from peers
          ) ordered_peers),
         '[]'::json
       )`;

type QueueSideRow = { mine: unknown; peers: unknown; ready?: unknown };

function queueSideFrom(row: QueueSideRow | undefined): { ticket: QueueRow | null; peers: QueuePeer[] } {
  return {
    ticket: asJson<QueueRow>(row?.mine),
    peers: asJsonArray<QueuePeer>(row?.peers),
  };
}

async function loadQueueSide(userId: string): Promise<{ ticket: QueueRow | null; peers: QueuePeer[] }> {
  const rows = await sql<QueueSideRow>(
    `with ${MINE_AND_PEERS}
     select
       (select row_to_json(mine) from mine) as mine,
       ${PEERS_JSON} as peers`,
    [userId],
  );
  return queueSideFrom(rows[0]);
}

/**
 * One round trip for a queue poll: the newest ready match (two partial indexes
 * via UNION ALL), the caller's ticket, and up to 40 peers without their rosters.
 */
export async function readPollSnapshot(userId: string): Promise<PollSnapshot> {
  const rows = await sql<QueueSideRow>(
    `with ready_side as (
       (
         select ${MATCH_COLUMNS}
         from matches
         where status = 'ready' and team_a_user_id = $1
         order by created_at desc
         limit 1
       )
       union all
       (
         select ${MATCH_COLUMNS}
         from matches
         where status = 'ready' and team_b_user_id = $1
         order by created_at desc
         limit 1
       )
     ),
     best_ready as (
       select * from ready_side order by created_at desc limit 1
     ),
     ${MINE_AND_PEERS}
     select
       (select row_to_json(best_ready) from best_ready) as ready,
       (select row_to_json(mine) from mine) as mine,
       ${PEERS_JSON} as peers`,
    [userId],
  );
  const row = rows[0];
  const side = queueSideFrom(row);
  return { ready: asJson<MatchRow>(row?.ready), ticket: side.ticket, peers: side.peers };
}

async function rosterForQueueUser(userId: string): Promise<string | null> {
  const rows = await sql<{ roster_json: string }>(
    `select roster_json from match_queue where user_id = $1`,
    [userId],
  );
  const roster = rows[0]?.roster_json;
  return typeof roster === 'string' ? roster : null;
}

/** Try to pair `userId`'s ticket with the oldest compatible peer in-band. */
export async function tryFormMatch(
  userId: string,
  preloaded?: PollSnapshot,
): Promise<FormMatchResult> {
  const loaded = preloaded ?? (await loadQueueSide(userId));
  const ticket = loaded.ticket;
  // An invalid bracket still leaves the ticket queued; only pairing is skipped.
  if (!ticket || !isValidBracket(ticket.bracket)) return { match: null, ticket };
  const nowMs = Date.now();
  const mySnap = rowToSnap(ticket, nowMs);
  for (const peer of loaded.peers) {
    if (!ticketsCompatible(mySnap, rowToSnap(peer, nowMs))) continue;
    const roster = await rosterForQueueUser(peer.user_id);
    if (roster === null) continue;
    const match = await insertMatch(ticket, { ...peer, roster_json: roster }, nowMs);
    return { match, ticket: null };
  }
  return { match: null, ticket };
}

export async function findReadyMatchForUser(userId: string): Promise<MatchRow | null> {
  const rows = await sql<MatchRow>(
    `select ${MATCH_COLUMNS}
     from (
       (
         select ${MATCH_COLUMNS}
         from matches
         where status = 'ready' and team_a_user_id = $1
         order by created_at desc
         limit 1
       )
       union all
       (
         select ${MATCH_COLUMNS}
         from matches
         where status = 'ready' and team_b_user_id = $1
         order by created_at desc
         limit 1
       )
     ) ready
     order by created_at desc
     limit 1`,
    [userId],
  );
  return rows[0] ?? null;
}

export async function getMatch(matchId: string): Promise<MatchRow | null> {
  const rows = await sql<MatchRow>(`select * from matches where id = $1 limit 1`, [matchId]);
  return rows[0] ?? null;
}

export function matchForUser(row: MatchRow, userId: string): FormedMatch | null {
  const isA = row.team_a_user_id === userId;
  const isB = row.team_b_user_id === userId;
  if (!isA && !isB) return null;
  if (!isValidBracket(row.bracket)) return null;
  return {
    id: row.id,
    seed: Number(row.seed) >>> 0,
    bracket: row.bracket,
    bandLabel: row.band_label,
    youAreTeamA: isA,
    allyClanCode: isA ? row.team_a_clan_code : row.team_b_clan_code,
    allyClanName: isA ? row.team_a_clan_name : row.team_b_clan_name,
    allyTeamCp: isA ? Number(row.team_a_team_cp) : Number(row.team_b_team_cp),
    allyRosterJson: isA ? row.team_a_roster : row.team_b_roster,
    enemyClanCode: isA ? row.team_b_clan_code : row.team_a_clan_code,
    enemyClanName: isA ? row.team_b_clan_name : row.team_a_clan_name,
    enemyTeamCp: isA ? Number(row.team_b_team_cp) : Number(row.team_a_team_cp),
    enemyRosterJson: isA ? row.team_b_roster : row.team_a_roster,
    createdAt: row.created_at,
  };
}

export type MatchReportRow = {
  match_id: string;
  user_id: string;
  won: boolean;
  season_id: number;
  clan_code: string | null;
  clan_name: string | null;
  tokens: number;
  members: number;
  humans: number;
  created_at: string | Date;
};

export async function listMatchReports(matchId: string): Promise<MatchReportRow[]> {
  return sql<MatchReportRow>(
    `select match_id, user_id, won, season_id, clan_code, clan_name, tokens, members, humans, created_at
     from match_reports where match_id = $1 order by created_at asc`,
    [matchId],
  );
}

export async function recordMatchReport(input: {
  matchId: string;
  userId: string;
  won: boolean;
  seasonId: number;
  clanCode: string | null;
  clanName: string | null;
  tokens: number;
  members: number;
  humans?: number;
}): Promise<{ firstReport: boolean; reportCount: number }> {
  const existing = await sql<{ user_id: string }>(
    `select user_id from match_reports where match_id = $1 and user_id = $2`,
    [input.matchId, input.userId],
  );
  if (existing[0]) {
    const count = await sql<{ n: number }>(
      `select count(*)::int as n from match_reports where match_id = $1`,
      [input.matchId],
    );
    return { firstReport: false, reportCount: count[0]?.n ?? 0 };
  }
  await sql(
    `insert into match_reports
       (match_id, user_id, won, season_id, clan_code, clan_name, tokens, members, humans, created_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9, now())
     on conflict (match_id, user_id) do nothing`,
    [
      input.matchId,
      input.userId,
      input.won,
      input.seasonId,
      input.clanCode,
      input.clanName,
      input.tokens,
      input.members,
      Math.max(0, Math.min(25, Math.floor(Number(input.humans) || 0))),
    ],
  );
  const count = await sql<{ n: number }>(
    `select count(*)::int as n from match_reports where match_id = $1`,
    [input.matchId],
  );
  const reportCount = count[0]?.n ?? 0;
  if (reportCount >= 2) {
    await sql(`update matches set status = 'reported' where id = $1`, [input.matchId]);
  }
  return { firstReport: true, reportCount };
}

/** Drop stale queue rows older than `maxAgeMs` (default 2 min). */
export async function pruneStaleQueue(maxAgeMs = 120_000): Promise<number> {
  const rows = await sql<{ id: string }>(
    `delete from match_queue
     where created_at < now() - ($1::int * interval '1 millisecond')
     returning id`,
    [Math.floor(maxAgeMs)],
  );
  return rows.length;
}
