/**
 * Client fetch for live clan season leaderboard (DG-120).
 *
 * Prefers Postgres `GET /api/daggah-clan-board`. Intentional fallback: local
 * stub rivals (deterministic) when the API is unreachable, empty, or guests
 * play without cloud — not a leftover localStorage board registry.
 *
 * When live Postgres only has a few human clans, the UI hybrid-merges living
 * AI dens from the local season world so the board stays competitive (top 100).
 */
import type { ClanLeaderboardEntry } from './clan';
import { buildClanLeaderboard, CLAN_BOARD_TOP_N, clanSeasonScore, countedSeasonWins } from './clan';

export const CLAN_BOARD_PATH = '/api/daggah-clan-board';

export type ClanBoardSource = 'live' | 'local' | 'loading';

export type ClanBoardFetchResult =
  | { ok: true; source: 'live'; seasonId: number; entries: ClanLeaderboardEntry[] }
  | { ok: false; reason: string; status: number };

type LiveEntry = {
  rank?: number;
  name?: string;
  code?: string;
  score?: number;
  wins?: number;
  losses?: number;
  tokens?: number;
  members?: number;
  humans?: number;
  isPlayer?: boolean;
};

function asEntry(raw: LiveEntry, playerCode: string | null): ClanLeaderboardEntry | null {
  if (typeof raw.name !== 'string' || !raw.name.trim()) return null;
  const wins = typeof raw.wins === 'number' ? Math.max(0, Math.floor(raw.wins)) : 0;
  const losses = typeof raw.losses === 'number' ? Math.max(0, Math.floor(raw.losses)) : 0;
  const tokens = typeof raw.tokens === 'number' ? Math.max(0, Math.floor(raw.tokens)) : 0;
  const members = typeof raw.members === 'number' ? Math.max(0, Math.floor(raw.members)) : 0;
  const humans = typeof raw.humans === 'number' ? Math.max(0, Math.floor(raw.humans)) : 0;
  const code = typeof raw.code === 'string' ? raw.code.trim().toUpperCase() : '';
  const score =
    typeof raw.score === 'number' && Number.isFinite(raw.score)
      ? Math.max(0, Math.floor(raw.score))
      : clanSeasonScore(wins, losses, tokens, members, humans);
  return {
    rank: 0,
    name: raw.name.trim().slice(0, 32),
    score,
    wins,
    members,
    humans,
    isPlayer: Boolean(raw.isPlayer) || (playerCode !== null && code === playerCode),
    code: code || undefined,
    losses,
    tokens,
  };
}

/**
 * Ensure the local player's clan appears on a live board even before their
 * cloud push lands, then re-rank.
 */
export function mergePlayerOntoBoard(
  entries: ClanLeaderboardEntry[],
  player: {
    name: string;
    code?: string;
    wins: number;
    losses: number;
    tokens: number;
    members: number;
    /** When set, season score uses this win count. Displayed wins stay the full record. */
    scoreWins?: number;
    humans?: number;
  } | null,
): ClanLeaderboardEntry[] {
  const next = entries.map((e) => ({ ...e, isPlayer: false }));
  if (!player) {
    next.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    return next.map((e, i) => ({ ...e, rank: i + 1 }));
  }
  const code = player.code?.trim().toUpperCase() || '';
  const humans = player.humans ?? 0;
  const score = clanSeasonScore(
    countedSeasonWins(player.wins, player.scoreWins),
    player.losses,
    player.tokens,
    player.members,
    humans,
  );
  const existingIdx = next.findIndex(
    (e) => (code && e.code === code) || (!code && e.name === player.name),
  );
  const mine: ClanLeaderboardEntry = {
    rank: 0,
    name: player.name,
    score,
    wins: player.wins,
    members: player.members,
    humans,
    isPlayer: true,
    code: code || undefined,
    losses: player.losses,
    tokens: player.tokens,
  };
  if (existingIdx >= 0) {
    const prev = next[existingIdx]!;
    const wins = Math.max(prev.wins, mine.wins);
    const members = Math.max(prev.members, mine.members);
    const tokens = Math.max(prev.tokens ?? 0, mine.tokens ?? 0);
    const losses = Math.max(prev.losses ?? 0, mine.losses ?? 0);
    const mergedHumans = Math.max(prev.humans ?? 0, humans);
    // Capped score wins must not be replaced by an uncapped live win total.
    const scoredWins = countedSeasonWins(wins, player.scoreWins);
    const rescored = clanSeasonScore(scoredWins, losses, tokens, members, mergedHumans);
    const scored = player.scoreWins == null ? Math.max(prev.score, rescored) : rescored;
    next[existingIdx] = {
      ...mine,
      score: scored,
      wins,
      members,
      humans: mergedHumans,
      tokens,
      losses,
    };
  } else {
    next.push(mine);
  }
  next.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return next.map((e, i) => ({ ...e, isPlayer: e.isPlayer === true, rank: i + 1 }));
}

/**
 * Fill a sparse live (Postgres) board with local living-AI dens so season
 * standings stay dense and scrollable. Live humans / player keep priority on
 * code+name collisions; AI rows keep their season W/L / score from the local sim.
 */
export function mergeLiveWithLivingAi(
  liveBoard: ClanLeaderboardEntry[],
  livingBoard: ClanLeaderboardEntry[],
): ClanLeaderboardEntry[] {
  const codes = new Set<string>();
  const names = new Set<string>();
  for (const e of liveBoard) {
    const code = e.code?.trim().toUpperCase();
    if (code) codes.add(code);
    names.add(e.name.trim().toLowerCase());
  }
  const extras = livingBoard.filter((e) => {
    if (e.isPlayer) return false;
    const code = e.code?.trim().toUpperCase();
    if (code && codes.has(code)) return false;
    if (names.has(e.name.trim().toLowerCase())) return false;
    return true;
  });
  const next = [
    ...liveBoard.map((e) => ({ ...e, isPlayer: e.isPlayer === true })),
    ...extras.map((e) => ({ ...e, isPlayer: false })),
  ];
  next.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return next.slice(0, CLAN_BOARD_TOP_N).map((e, i) => ({ ...e, rank: i + 1 }));
}

/** Local stub board (deterministic rivals) — used when API is down or empty. */
export function localClanBoard(
  seasonId: number,
  player: {
    name: string;
    wins: number;
    losses: number;
    tokens: number;
    members: number;
    humans?: number;
  } | null,
): ClanLeaderboardEntry[] {
  return buildClanLeaderboard(seasonId, player);
}

export async function fetchLiveClanBoard(
  seasonId: number,
  playerCode: string | null = null,
): Promise<ClanBoardFetchResult> {
  try {
    const url = new URL(CLAN_BOARD_PATH, typeof location !== 'undefined' ? location.origin : 'http://localhost');
    url.searchParams.set('seasonId', String(seasonId));
    url.searchParams.set('limit', String(CLAN_BOARD_TOP_N));
    if (playerCode) url.searchParams.set('code', playerCode);
    const res = await fetch(`${url.pathname}${url.search}`, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    });
    if (!res.ok) {
      let error = `http_${res.status}`;
      try {
        const body = (await res.json()) as { error?: string };
        if (typeof body.error === 'string' && body.error.trim()) error = body.error.trim();
      } catch {
        /* keep http_N */
      }
      return { ok: false, reason: error, status: res.status };
    }
    const body = (await res.json()) as {
      seasonId?: number;
      source?: string;
      entries?: LiveEntry[];
    };
    if (!Array.isArray(body.entries)) return { ok: false, reason: 'bad payload', status: res.status };
    const entries = body.entries
      .map((e) => asEntry(e, playerCode))
      .filter((e): e is ClanLeaderboardEntry => e !== null);
    return {
      ok: true,
      source: 'live',
      seasonId: typeof body.seasonId === 'number' ? body.seasonId : seasonId,
      entries,
    };
  } catch {
    return { ok: false, reason: 'unreachable', status: 0 };
  }
}
