/**
 * Season-end ceremony: bank marks and titles, snapshot the board, keep a hall of fame.
 * Queue vs AI and clan fights vs AI still write season wins. This module does not touch that.
 */
import { SEASON_MILESTONES, type SeasonProgressInput } from '../data/season';
import { HERO_CLASSES, type HeroClass } from '../data/types';
import { clanSeasonScore, type ClanLeaderboardEntry } from './clan';

export const HALL_OF_FAME_CAP = 36;
const MARK_CAP = 1_000_000;

export interface SeasonBoardSnap {
  rank: number;
  name: string;
  code: string;
  wins: number;
  losses: number;
  tokens: number;
  members: number;
  score: number;
  isPlayer: boolean;
  /** Living dens and other bots. The hall of fame labels these. */
  isAi: boolean;
}

export interface SeasonPersonalRecap {
  level: number;
  heroClass: HeroClass;
  loginDays: number;
  stagesCleared: number;
  clanWins: number;
  clanLosses: number;
  dungeonClears: number;
  /** Season Marks earned this season (claimed or banked at the end). */
  marksEarned: number;
  /** Lifetime Season Marks after this season was banked. */
  marksTotal: number;
  /** Title names earned this season. */
  titlesEarned: string[];
}

export interface SeasonClanRecap {
  name: string;
  code: string;
  rank: number | null;
  wins: number;
  losses: number;
  tokens: number;
  members: number;
  score: number;
  crest: boolean;
}

export interface SeasonArchive {
  seasonId: number;
  endedAt: number;
  top3: SeasonBoardSnap[];
  personal: SeasonPersonalRecap;
  clan: SeasonClanRecap | null;
}

export interface SeasonLegacy {
  /** Lifetime Season Marks. Survive season reset. */
  marks: number;
  /** Milestone ids whose titles survive season reset. */
  titles: string[];
  /** Newest first. */
  hallOfFame: SeasonArchive[];
  /** Set when a season ends. Cleared when the ceremony is dismissed. */
  pending: SeasonArchive | null;
}

export function defaultSeasonLegacy(): SeasonLegacy {
  return { marks: 0, titles: [], hallOfFame: [], pending: null };
}

export function milestoneTitleName(id: string): string | null {
  const def = SEASON_MILESTONES.find((m) => m.id === id);
  return def?.title ?? null;
}

export function milestoneTitleNames(ids: readonly string[]): string[] {
  const names: string[] = [];
  for (const id of ids) {
    const name = milestoneTitleName(id);
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

function asInt(n: unknown, max = MARK_CAP): number {
  const v = typeof n === 'number' ? n : Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(max, Math.floor(v)));
}

function asName(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v.replace(/\s+/g, ' ').trim().slice(0, 32);
}

function asCode(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
}

function asHeroClass(v: unknown): HeroClass {
  return typeof v === 'string' && (HERO_CLASSES as readonly string[]).includes(v) ? (v as HeroClass) : 'Warrior';
}

function knownTitleId(id: unknown): id is string {
  return typeof id === 'string' && SEASON_MILESTONES.some((m) => m.id === id && !!m.title);
}

function sanitizeSnap(raw: unknown): SeasonBoardSnap | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Partial<SeasonBoardSnap>;
  const rank = asInt(o.rank, 3);
  const name = asName(o.name);
  if (rank < 1 || rank > 3 || !name) return null;
  return {
    rank,
    name,
    code: asCode(o.code),
    wins: asInt(o.wins),
    losses: asInt(o.losses),
    tokens: asInt(o.tokens),
    members: asInt(o.members, 64),
    score: asInt(o.score),
    isPlayer: !!o.isPlayer,
    isAi: o.isPlayer ? false : o.isAi !== false,
  };
}

function sanitizePersonal(raw: unknown, marksTotal: number): SeasonPersonalRecap {
  const o = raw && typeof raw === 'object' ? (raw as Partial<SeasonPersonalRecap>) : {};
  const titles = Array.isArray(o.titlesEarned)
    ? o.titlesEarned.filter((t): t is string => typeof t === 'string' && !!t.trim()).map((t) => t.trim().slice(0, 24)).slice(0, 8)
    : [];
  return {
    level: asInt(o.level, 20) || 1,
    heroClass: asHeroClass(o.heroClass),
    loginDays: asInt(o.loginDays, 400),
    stagesCleared: asInt(o.stagesCleared, 500),
    clanWins: asInt(o.clanWins),
    clanLosses: asInt(o.clanLosses),
    dungeonClears: asInt(o.dungeonClears),
    marksEarned: asInt(o.marksEarned),
    marksTotal: asInt(o.marksTotal ?? marksTotal),
    titlesEarned: titles,
  };
}

function sanitizeClanRecap(raw: unknown): SeasonClanRecap | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Partial<SeasonClanRecap>;
  const name = asName(o.name);
  if (!name) return null;
  const rank = asInt(o.rank, 1000);
  return {
    name,
    code: asCode(o.code),
    rank: rank >= 1 ? rank : null,
    wins: asInt(o.wins),
    losses: asInt(o.losses),
    tokens: asInt(o.tokens),
    members: asInt(o.members, 64),
    score: asInt(o.score),
    crest: !!o.crest,
  };
}

function sanitizeArchive(raw: unknown): SeasonArchive | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Partial<SeasonArchive>;
  const seasonId = asInt(o.seasonId, 10_000);
  if (seasonId < 1) return null;
  const top3 = Array.isArray(o.top3)
    ? o.top3.map(sanitizeSnap).filter((r): r is SeasonBoardSnap => !!r).slice(0, 3)
    : [];
  const personal = sanitizePersonal(o.personal, 0);
  return {
    seasonId,
    endedAt: asInt(o.endedAt, Number.MAX_SAFE_INTEGER),
    top3,
    personal,
    clan: sanitizeClanRecap(o.clan),
  };
}

function backfillFromClaimed(claimedIds: readonly string[]): SeasonLegacy {
  const base = defaultSeasonLegacy();
  let marks = 0;
  const titles: string[] = [];
  for (const id of claimedIds) {
    const def = SEASON_MILESTONES.find((m) => m.id === id);
    if (!def) continue;
    marks += def.reward.seasonMarks ?? 0;
    if (def.title && !titles.includes(def.id)) titles.push(def.id);
  }
  return { ...base, marks: asInt(marks), titles };
}

/** Restore legacy from a save blob. A missing block backfills marks and titles from this season's claims. */
export function sanitizeSeasonLegacy(raw: unknown, claimedIds: readonly string[] = []): SeasonLegacy {
  if (!raw || typeof raw !== 'object') return backfillFromClaimed(claimedIds);
  const o = raw as Partial<SeasonLegacy>;
  const titles = Array.isArray(o.titles) ? [...new Set(o.titles.filter(knownTitleId))] : [];
  const hallOfFame = Array.isArray(o.hallOfFame)
    ? o.hallOfFame.map(sanitizeArchive).filter((a): a is SeasonArchive => !!a).slice(0, HALL_OF_FAME_CAP)
    : [];
  const pending = sanitizeArchive(o.pending);
  return {
    marks: asInt(o.marks),
    titles,
    hallOfFame,
    pending,
  };
}

export function seasonProgressFromSave(save: {
  stagesCleared?: number;
  clanWins?: number;
  seasonLoginDays?: readonly string[];
  dungeons?: Record<string, { clears?: number } | undefined>;
}): SeasonProgressInput {
  const dungeonClears = Object.values(save.dungeons ?? {}).reduce((n, d) => n + (d?.clears ?? 0), 0);
  return {
    seasonDay: 1,
    stagesCleared: save.stagesCleared ?? 0,
    clanWins: save.clanWins ?? 0,
    dungeonClears,
    loginDays: save.seasonLoginDays?.length ?? 0,
  };
}

/**
 * Add Season Marks and titles for milestones finished but not yet claimed.
 * Already-claimed rewards stay as they were stored at claim time.
 * `marksEarned` / `titlesEarned` describe this season for the recap.
 */
export function bankSeasonMilestones(
  legacy: SeasonLegacy,
  input: SeasonProgressInput,
  claimed: readonly string[],
): { legacy: SeasonLegacy; marksEarned: number; titlesEarned: string[] } {
  const claimedSet = new Set(claimed);
  let marks = legacy.marks;
  const titles = [...legacy.titles];
  let marksEarned = 0;
  const titlesEarned: string[] = [];
  for (const def of SEASON_MILESTONES) {
    const already = claimedSet.has(def.id);
    if (!already && def.progress(input) < def.goal) continue;
    const rewardMarks = def.reward.seasonMarks ?? 0;
    if (!already && rewardMarks > 0) marks += rewardMarks;
    if (rewardMarks > 0 && (already || def.progress(input) >= def.goal)) marksEarned += rewardMarks;
    if (def.title) {
      if (!titles.includes(def.id)) titles.push(def.id);
      if (!titlesEarned.includes(def.title)) titlesEarned.push(def.title);
    }
  }
  return {
    legacy: { ...legacy, marks: asInt(marks), titles },
    marksEarned,
    titlesEarned,
  };
}

/** Top 3 of the board that existed at rollover. Non-player rows are living AI dens. */
export function snapshotTop3(board: readonly ClanLeaderboardEntry[]): SeasonBoardSnap[] {
  return board
    .filter((row) => row.rank >= 1 && row.rank <= 3)
    .slice(0, 3)
    .map((row) => ({
      rank: row.rank,
      name: asName(row.name) || 'Clan',
      code: asCode(row.code),
      wins: asInt(row.wins),
      losses: asInt(row.losses),
      tokens: asInt(row.tokens),
      members: asInt(row.members, 64),
      score: asInt(row.score),
      isPlayer: !!row.isPlayer,
      isAi: !row.isPlayer,
    }));
}

export function buildSeasonArchive(opts: {
  seasonId: number;
  endedAt: number;
  board: readonly ClanLeaderboardEntry[];
  personal: Omit<SeasonPersonalRecap, 'marksEarned' | 'marksTotal' | 'titlesEarned'> & {
    marksEarned: number;
    marksTotal: number;
    titlesEarned: string[];
  };
  clan: {
    name: string;
    code: string;
    wins: number;
    losses: number;
    tokens: number;
    members: number;
  } | null;
}): SeasonArchive {
  const top3 = snapshotTop3(opts.board);
  const mine = opts.board.find((row) => row.isPlayer);
  const code = asCode(opts.clan?.code);
  const crest = !!opts.clan && top3.some((row) => row.isPlayer || (code && row.code === code));
  const clan = opts.clan
    ? sanitizeClanRecap({
        name: opts.clan.name,
        code: opts.clan.code,
        rank: mine?.rank ?? null,
        wins: opts.clan.wins,
        losses: opts.clan.losses,
        tokens: opts.clan.tokens,
        members: opts.clan.members,
        score: mine?.score ?? clanSeasonScore(opts.clan.wins, opts.clan.losses, opts.clan.tokens, opts.clan.members),
        crest,
      })
    : null;
  return {
    seasonId: asInt(opts.seasonId, 10_000) || 1,
    endedAt: asInt(opts.endedAt, Number.MAX_SAFE_INTEGER),
    top3,
    personal: sanitizePersonal(opts.personal, opts.personal.marksTotal),
    clan,
  };
}

export function pushHallOfFame(legacy: SeasonLegacy, archive: SeasonArchive): SeasonLegacy {
  return {
    ...legacy,
    hallOfFame: [archive, ...legacy.hallOfFame].slice(0, HALL_OF_FAME_CAP),
    pending: archive,
  };
}
