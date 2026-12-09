/**
 * Clan season leaderboard — read/write helpers for season_stats + clan_results.
 * Score formula matches client clanSeasonScore
 * (wins×100 + tokens + members×8 + humans×40 − losses×12).
 */
import { sql } from './db';

export interface ClanBoardRow {
  season_id: number;
  clan_code: string;
  clan_name: string | null;
  wins: number;
  losses: number;
  tokens: number;
  members: number;
  humans: number;
  updated_at: string | Date;
}

export interface ClanBoardEntry {
  rank: number;
  name: string;
  code: string;
  score: number;
  wins: number;
  losses: number;
  tokens: number;
  members: number;
  humans: number;
  isPlayer: boolean;
}

export interface SeasonReport {
  seasonId: number;
  clanCode: string | null;
  clanName: string | null;
  wins: number;
  losses: number;
  tokens: number;
  members: number;
  /** Current human seats. Omitted reports write 0. */
  humans?: number;
}

/** Same formula as src/game/clan.ts clanSeasonScore — keep in sync. */
export const CLAN_SCORE_PER_HUMAN = 40;

export function clanSeasonScore(
  wins: number,
  losses: number,
  tokens: number,
  members: number,
  humans = 0,
): number {
  const people = Math.max(0, Math.floor(humans));
  return Math.max(0, wins * 100 + tokens + members * 8 + people * CLAN_SCORE_PER_HUMAN - losses * 12);
}

function countHumans(members: unknown[]): number {
  let n = 0;
  for (const m of members) {
    if (!m || typeof m !== 'object') continue;
    const row = m as { isAi?: unknown; isPlayer?: unknown };
    if (row.isPlayer === true || row.isAi === false) n += 1;
  }
  return n;
}

function asInt(n: unknown, fallback = 0): number {
  const v = typeof n === 'number' ? n : Number(n);
  return Number.isFinite(v) ? Math.max(0, Math.floor(v)) : fallback;
}

function cleanCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  return code.length >= 4 ? code : null;
}

function cleanName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.trim().slice(0, 32);
  return name.length >= 2 ? name : null;
}

/**
 * Pull season/clan fields from a sanitized save object (bare SaveData shape).
 * Returns null when there is no clan to publish.
 */
export function extractSeasonReport(save: Record<string, unknown>): SeasonReport | null {
  const season = save.season;
  let seasonId = 1;
  if (season && typeof season === 'object' && !Array.isArray(season)) {
    const sid = (season as { seasonId?: unknown }).seasonId;
    if (typeof sid === 'number' && Number.isFinite(sid) && sid >= 1) {
      seasonId = Math.floor(sid);
    }
  }

  const clan = save.clan;
  if (!clan || typeof clan !== 'object' || Array.isArray(clan)) {
    return {
      seasonId,
      clanCode: null,
      clanName: null,
      wins: asInt(save.clanWins),
      losses: asInt(save.clanLosses),
      tokens: asInt(save.clanTokens),
      members: 0,
      humans: 0,
    };
  }

  const c = clan as Record<string, unknown>;
  const roster = Array.isArray(c.members) ? c.members : [];
  const members = roster.length;
  return {
    seasonId,
    clanCode: cleanCode(c.code),
    clanName: cleanName(c.name),
    wins: asInt(save.clanWins),
    losses: asInt(save.clanLosses),
    tokens: asInt(save.clanTokens),
    members: Math.min(64, Math.max(0, members)),
    humans: Math.min(25, countHumans(roster)),
  };
}

/**
 * Test/seed helper: write an absolute season snapshot.
 * Production board writes must use applyVerifiedMatchOutcome (incremental, match-tied).
 */
export async function upsertSeasonReport(ownerKey: string, report: SeasonReport): Promise<void> {
  await sql(
    `insert into season_stats
       (season_id, owner_key, clan_code, clan_name, wins, losses, tokens, members, humans, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())
     on conflict (season_id, owner_key) do update set
       clan_code = excluded.clan_code,
       clan_name = excluded.clan_name,
       wins = excluded.wins,
       losses = excluded.losses,
       tokens = excluded.tokens,
       members = excluded.members,
       humans = excluded.humans,
       updated_at = now()`,
    [
      report.seasonId,
      ownerKey,
      report.clanCode,
      report.clanName,
      report.wins,
      report.losses,
      report.tokens,
      report.members,
      Math.max(0, Math.min(25, Math.floor(report.humans ?? 0))),
    ],
  );

  if (!report.clanCode) return;

  await sql(
    `insert into clan_results
       (season_id, clan_code, clan_name, wins, losses, tokens, members, humans, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, now())
     on conflict (season_id, clan_code) do update set
       clan_name = coalesce(nullif(excluded.clan_name, ''), clan_results.clan_name),
       wins = greatest(clan_results.wins, excluded.wins),
       losses = greatest(clan_results.losses, excluded.losses),
       tokens = greatest(clan_results.tokens, excluded.tokens),
       members = greatest(clan_results.members, excluded.members),
       humans = excluded.humans,
       updated_at = now()`,
    [
      report.seasonId,
      report.clanCode,
      report.clanName,
      report.wins,
      report.losses,
      report.tokens,
      report.members,
      Math.max(0, Math.min(25, Math.floor(report.humans ?? 0))),
    ],
  );
}

/** Max tokens credited per verified live match (nightscar win + small buffer). */
export const VERIFIED_MATCH_TOKEN_CAP = 30;

/**
 * Increment season board from a verified live match report.
 * Wins/losses move by ±1; tokens by a capped server award — never client absolutes.
 */
export async function applyVerifiedMatchOutcome(input: {
  ownerKey: string;
  seasonId: number;
  clanCode: string;
  clanName: string | null;
  won: boolean;
  tokenDelta: number;
  members: number;
  humans?: number;
}): Promise<void> {
  const seasonId = Math.max(1, Math.min(9999, Math.floor(input.seasonId) || 1));
  const winInc = input.won ? 1 : 0;
  const lossInc = input.won ? 0 : 1;
  const tokenDelta = Math.max(
    0,
    Math.min(VERIFIED_MATCH_TOKEN_CAP, Math.floor(Number(input.tokenDelta) || 0)),
  );
  const members = Math.max(0, Math.min(25, Math.floor(Number(input.members) || 0)));
  const humans = Math.max(0, Math.min(25, Math.floor(Number(input.humans) || 0)));
  const clanCode = cleanCode(input.clanCode);
  if (!clanCode) return;
  const clanName = cleanName(input.clanName);

  // If the owner switched clans, rebind season_stats to the new code without
  // carrying the previous clan's personal W/L under the new banner.
  const prior = await sql<{ clan_code: string | null }>(
    `select clan_code from season_stats where season_id = $1 and owner_key = $2 limit 1`,
    [seasonId, input.ownerKey],
  );
  const priorCode = cleanCode(prior[0]?.clan_code ?? null);
  const switched = priorCode !== null && priorCode !== clanCode;

  if (switched) {
    await sql(
      `update season_stats set
         clan_code = $3,
         clan_name = $4,
         wins = $5,
         losses = $6,
         tokens = $7,
         members = $8,
         humans = $9,
         updated_at = now()
       where season_id = $1 and owner_key = $2`,
      [seasonId, input.ownerKey, clanCode, clanName, winInc, lossInc, tokenDelta, members, humans],
    );
  } else {
    await sql(
      `insert into season_stats
         (season_id, owner_key, clan_code, clan_name, wins, losses, tokens, members, humans, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())
       on conflict (season_id, owner_key) do update set
         clan_code = excluded.clan_code,
         clan_name = coalesce(nullif(excluded.clan_name, ''), season_stats.clan_name),
         wins = season_stats.wins + excluded.wins,
         losses = season_stats.losses + excluded.losses,
         tokens = season_stats.tokens + excluded.tokens,
         members = greatest(season_stats.members, excluded.members),
         humans = excluded.humans,
         updated_at = now()`,
      [seasonId, input.ownerKey, clanCode, clanName, winInc, lossInc, tokenDelta, members, humans],
    );
  }

  await sql(
    `insert into clan_results
       (season_id, clan_code, clan_name, wins, losses, tokens, members, humans, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, now())
     on conflict (season_id, clan_code) do update set
       clan_name = coalesce(nullif(excluded.clan_name, ''), clan_results.clan_name),
       wins = clan_results.wins + excluded.wins,
       losses = clan_results.losses + excluded.losses,
       tokens = clan_results.tokens + excluded.tokens,
       members = greatest(clan_results.members, excluded.members),
       humans = excluded.humans,
       updated_at = now()`,
    [seasonId, clanCode, clanName, winInc, lossInc, tokenDelta, members, humans],
  );
}

/**
 * Clear the owner's season_stats clan binding after leave.
 * Does not touch clan_results (other members keep the historical board).
 */
export async function clearOwnerSeasonClanBinding(ownerKey: string): Promise<void> {
  await sql(
    `update season_stats
     set clan_code = null, clan_name = null, members = 0, humans = 0, updated_at = now()
     where owner_key = $1 and clan_code is not null`,
    [ownerKey],
  );
}

export async function listClanResults(seasonId: number, limit = 100): Promise<ClanBoardRow[]> {
  const cap = Math.min(100, Math.max(1, Math.floor(limit)));
  return sql<ClanBoardRow>(
    `select season_id, clan_code, clan_name, wins, losses, tokens, members, humans, updated_at
     from clan_results
     where season_id = $1
     order by (wins * 100 + tokens + members * 8 + humans * ${CLAN_SCORE_PER_HUMAN} - losses * 12) desc,
              clan_name asc nulls last,
              clan_code asc
     limit $2`,
    [seasonId, cap],
  );
}

export function rankClanRows(
  rows: ClanBoardRow[],
  playerCode: string | null = null,
): ClanBoardEntry[] {
  const entries: ClanBoardEntry[] = rows.map((row) => {
    const wins = asInt(row.wins);
    const losses = asInt(row.losses);
    const tokens = asInt(row.tokens);
    const members = asInt(row.members);
    const humans = asInt(row.humans);
    const code = String(row.clan_code ?? '');
    return {
      rank: 0,
      name: (row.clan_name && String(row.clan_name).trim()) || `Clan ${code.slice(0, 4)}`,
      code,
      score: clanSeasonScore(wins, losses, tokens, members, humans),
      wins,
      losses,
      tokens,
      members,
      humans,
      isPlayer: playerCode !== null && code === playerCode,
    };
  });
  entries.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return entries.map((e, i) => ({ ...e, rank: i + 1 }));
}
