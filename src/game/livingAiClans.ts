/**
 * Living AI clans — seeded world rivals that fight 4v4s and show on local boards.
 *
 * Season W/L = CP-driven simulated curve (slow early, ramps with season day + luck)
 *            + actual played results (player fights / resolved AI-vs-AI batches).
 * Client-local persistence (save.livingAiWorld); live Postgres stays human-driven.
 * The season board UI hybrid-merges these dens onto sparse live standings.
 */
import { SKILL_BY_ID, migrateSkillBar, migrateSkillId } from '../data/skills';
import { HERO_CLASSES, PVP_LANE_ORDER, type HeroClass, type SkillId } from '../data/types';
import {
  CLAN_MAX_SIZE,
  CLAN_MIN_SIZE,
  SEASON_DAYS,
  TOKEN_LOSS,
  TOKEN_WIN,
  admitRealMember,
  buildAiMember,
  clanSeasonScore,
  countedSeasonWins,
  pickQueueRoster,
  pickStrongestForClass,
  sanitizeClanCode,
  type ClanData,
  type ClanLeaderboardEntry,
  type ClanMember,
  type ClanPlayerSnapshot,
} from './clan';
import { teamCpSum } from './clanBrackets';
import { simulatePvp } from './pvp';
import type { Rng } from './rng';
import { mulberry32 } from './rng';

/** Target pool size for local season rivals (24–32 band). */
export const LIVING_AI_CLAN_COUNT = 28;
/** Wall-clock gap between off-screen AI-vs-AI match batches. */
export const LIVING_AI_SIM_INTERVAL_MS = 45_000;
/** Matches to resolve per refresh (keeps boards moving without huge sims). */
export const LIVING_AI_MATCHES_PER_TICK = 6;
/** Cap recent activity rows kept on the world. */
export const LIVING_AI_ACTIVITY_CAP = 20;

export const LIVING_AI_CLAN_NAMES = [
  'Ashen Pact',
  'Rime Circle',
  'Nightscar Legion',
  'Quillmark Guild',
  'Bone Choir',
  'Spire Hawks',
  'Mire Fang',
  'Void Lark Cohort',
  'Cinder Foxes',
  'Echo Step',
  'Saltvein Order',
  'Thornwake',
  'Gilded Maw',
  'Pale Banner',
  'Iron Orchid',
  'Duskcoil',
  'Shard Lanterns',
  'Redroot Compact',
  'Hollow Choir',
  'Stormglass Pack',
  'Glasspine Company',
  'Wyrd Ember',
  'Cobalt Howl',
  'Sable Quill',
  'Frostmark Syndicate',
  'Briar Crown',
  'Sunken Ledger',
  'Copper Vulture',
  'Moonlit Pike',
  'Ashwake Sentinels',
  'Verdant Coil',
  'Obsidian Reed',
] as const;

/** Soft ladder bands used for seeding + reports (not persisted). */
export type LivingAiStrengthBand = 'weak' | 'mid' | 'strong';

/** One board/hall activity row — simulated season matches vs real played fights. */
export interface LivingAiActivity {
  id: string;
  at: number;
  seasonDay: number;
  winnerName: string;
  loserName: string;
  /** false = player (or resolved) fight; true = CP-curve / off-screen sim. */
  simulated: boolean;
  /** Short label for UI chips. */
  kind: 'season-sim' | 'ai-vs-ai' | 'vs-player';
}

export interface LivingAiClan {
  id: string;
  name: string;
  code: string;
  members: ClanMember[];
  /**
   * Display totals = season-sim curve + played* fields.
   * Recomputed by {@link applySeasonSimStats}.
   */
  wins: number;
  losses: number;
  tokens: number;
  /** Actual results from player fights (and optional resolved AI-vs-AI). */
  playedWins: number;
  playedLosses: number;
  playedTokens: number;
  /** Strongest-4 team CP snapshot used for season curve ranking. */
  fightCp: number;
  /** Last time this clan fought (player or AI-vs-AI). */
  lastMatchAt: number;
}

export interface LivingAiWorld {
  seasonId: number;
  clans: LivingAiClan[];
  /** Last batch sim wall time. */
  simAt: number;
  /** Season day the CP curve was last applied. */
  statsDay: number;
  /** Recent match blurbs for halls / board. */
  activity: LivingAiActivity[];
}

function makeCode(rng: Rng): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += alphabet[Math.floor(rng.next() * alphabet.length)]!;
  return s;
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Strongest one-of-each-class team CP for season ranking. */
export function livingClanFightCp(clan: Pick<LivingAiClan, 'members'>): number {
  const roster = pickLivingAiFightRoster(clan as LivingAiClan);
  return roster ? teamCpSum(roster) : clan.members.reduce((s, m) => s + m.cp, 0);
}

/**
 * Expected match volume by season day — slow early, then ramps.
 * Day 1 ≈ 1–2, mid-season ≈ 1/day cumulative growth, day 30 ≈ ~40–50.
 */
export function expectedSimMatchesByDay(seasonDay: number): number {
  const d = Math.max(1, Math.min(SEASON_DAYS, Math.floor(seasonDay)));
  // Quadratic-ish ramp: early days stay quiet, late season is busier.
  const early = Math.min(d, 5);
  const mid = Math.max(0, Math.min(d, 20) - 5);
  const late = Math.max(0, d - 20);
  return Math.round(early * 0.6 + mid * 1.35 + late * 2.1);
}

/**
 * Win probability from relative fight CP (0..1 among peers) + luck.
 * Stronger CP → better expected W/L; luck keeps mid-pack interesting.
 */
export function winChanceFromCpRank(rank01: number, luck: number): number {
  // rank01: 0 = weakest, 1 = strongest.
  const base = 0.28 + rank01 * 0.44; // ~28% … ~72%
  const swung = base + (luck - 0.5) * 0.18; // ±9% luck
  return Math.max(0.12, Math.min(0.88, swung));
}

export interface SeasonSimRecord {
  wins: number;
  losses: number;
  tokens: number;
}

/**
 * Deterministic CP-seeded season record for one clan through `seasonDay`.
 * Luck is stable per clan+season (not re-rolled each open).
 */
export function computeSeasonSimRecord(
  clanId: string,
  fightCp: number,
  peerFightCps: number[],
  seasonDay: number,
): SeasonSimRecord {
  const matches = expectedSimMatchesByDay(seasonDay);
  if (matches <= 0) return { wins: 0, losses: 0, tokens: 0 };

  const sorted = [...peerFightCps].sort((a, b) => a - b);
  let rank01 = 0.5;
  if (sorted.length > 1) {
    const lo = sorted[0]!;
    const hi = sorted[sorted.length - 1]!;
    rank01 = hi <= lo ? 0.5 : (fightCp - lo) / (hi - lo);
  }
  const luckRng = mulberry32(hashStr(`${clanId}|luck`) || 1);
  const luck = luckRng.next();
  const pWin = winChanceFromCpRank(rank01, luck);

  // Deterministic match outcomes via clan-scoped RNG (season curve, not wall-clock).
  const matchRng = mulberry32(hashStr(`${clanId}|matches|${seasonDay}`) || 1);
  let wins = 0;
  let losses = 0;
  for (let i = 0; i < matches; i++) {
    if (matchRng.next() < pWin) wins += 1;
    else losses += 1;
  }
  const tokens = wins * TOKEN_WIN + losses * TOKEN_LOSS;
  return { wins, losses, tokens };
}

/** Merge season-sim curve with played results into display totals. */
export function mergeClanRecord(
  sim: SeasonSimRecord,
  played: { wins: number; losses: number; tokens: number },
): SeasonSimRecord {
  return {
    wins: sim.wins + played.wins,
    losses: sim.losses + played.losses,
    tokens: sim.tokens + played.tokens,
  };
}

function pushActivity(world: LivingAiWorld, row: LivingAiActivity): void {
  world.activity = [row, ...world.activity].slice(0, LIVING_AI_ACTIVITY_CAP);
}

/** Apply CP-driven season curve for the current day; keep played* intact. */
export function applySeasonSimStats(
  world: LivingAiWorld,
  seasonDay: number,
  now = Date.now(),
): LivingAiWorld {
  const day = Math.max(1, Math.min(SEASON_DAYS, Math.floor(seasonDay)));
  const clans = world.clans.map((c) => {
    const fightCp = c.fightCp > 0 ? c.fightCp : livingClanFightCp(c);
    return { ...c, members: c.members.map((m) => ({ ...m })), fightCp };
  });
  const peers = clans.map((c) => c.fightCp);
  const prevDay = world.statsDay || 0;

  for (const c of clans) {
    const sim = computeSeasonSimRecord(c.id, c.fightCp, peers, day);
    const merged = mergeClanRecord(sim, {
      wins: c.playedWins,
      losses: c.playedLosses,
      tokens: c.playedTokens,
    });
    c.wins = merged.wins;
    c.losses = merged.losses;
    c.tokens = merged.tokens;
  }

  const next: LivingAiWorld = {
    seasonId: world.seasonId,
    clans,
    simAt: world.simAt,
    statsDay: day,
    activity: [...(world.activity ?? [])],
  };

  // When the season day advances, append a few distinguishable season-sim blurbs.
  if (day > prevDay && clans.length >= 2) {
    const blurbRng = mulberry32(hashStr(`activity|${world.seasonId}|${day}`) || 1);
    const n = Math.min(3, Math.max(1, day - prevDay));
    for (let i = 0; i < n; i++) {
      const a = clans[Math.floor(blurbRng.next() * clans.length)]!;
      let b = clans[Math.floor(blurbRng.next() * clans.length)]!;
      if (b.id === a.id) b = clans[(clans.indexOf(a) + 1) % clans.length]!;
      const aWins = a.fightCp === b.fightCp ? blurbRng.next() > 0.5 : a.fightCp > b.fightCp;
      // Slight luck upset chance so mid-pack can steal headlines.
      const upset = blurbRng.next() < 0.18;
      const winner = aWins !== upset ? a : b;
      const loser = winner.id === a.id ? b : a;
      pushActivity(next, {
        id: `sim_${world.seasonId}_${day}_${i}_${winner.code}`,
        at: now - i * 60_000,
        seasonDay: day,
        winnerName: winner.name,
        loserName: loser.name,
        simulated: true,
        kind: 'season-sim',
      });
    }
  }

  return next;
}

/**
 * Build a full AI hall (25) with one of each class guaranteed.
 * Living rivals always seed at {@link CLAN_MAX_SIZE} so 4v4 depth matches filled player halls.
 * Core seats jitter around clan bias; bench spreads wider so halls aren't one flat GS.
 */
export function buildLivingAiClanRoster(
  rng: Rng,
  playerLevel: number,
  powerBias = 0,
  targetSize = CLAN_MAX_SIZE,
): ClanMember[] {
  const members: ClanMember[] = [];
  const size = Math.max(CLAN_MIN_SIZE, Math.min(CLAN_MAX_SIZE, Math.floor(targetSize)));
  const clampLvl = (raw: number) => Math.max(1, Math.min(20, raw));
  const tierFor = (lvl: number) =>
    lvl >= 16 || (powerBias >= 4 && rng.next() > 0.4) ? 'endgame' : 'scaled';

  for (const cls of HERO_CLASSES) {
    // Core 4: moderate jitter so strongest-per-class fight CP still tracks clan band.
    const jitter = Math.floor(rng.next() * 5) - 2; // −2 … +2
    const lvl = clampLvl(playerLevel + powerBias + jitter);
    const m = buildAiMember(rng, cls, lvl, members.length === 0 ? 'leader' : 'member', tierFor(lvl));
    members.push(m);
  }
  while (members.length < size) {
    const counts = HERO_CLASSES.map(
      (c) => [c, members.filter((m) => m.heroClass === c).length] as const,
    );
    counts.sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
    const cls = counts[0]![0];
    // Bench skew: more underperformers than stars so hall CP varies; 4v4 still picks strongest.
    const roll = rng.next();
    const jitter =
      roll < 0.55
        ? Math.floor(rng.next() * 4) - 4 // −4 … −1 weaker bench
        : roll < 0.85
          ? Math.floor(rng.next() * 3) - 1 // −1 … +1 mid
          : Math.floor(rng.next() * 3) + 1; // +1 … +3 occasional star
    const lvl = clampLvl(playerLevel + powerBias + jitter);
    members.push(buildAiMember(rng, cls, lvl, 'member', tierFor(lvl)));
  }
  return members;
}

/** Soft tertile band for a ladder index (weak / mid / strong). */
export function livingAiStrengthBand(
  index: number,
  count = LIVING_AI_CLAN_COUNT,
): LivingAiStrengthBand {
  const n = Math.max(1, count);
  const t = Math.max(0, Math.min(n - 1, index)) / Math.max(1, n - 1);
  if (t < 1 / 3) return 'weak';
  if (t < 2 / 3) return 'mid';
  return 'strong';
}

/** Spread CP bias across the pool so boards + queues see weak/mid/strong bands. */
export function livingAiPowerBias(index: number, count = LIVING_AI_CLAN_COUNT): number {
  const n = Math.max(1, count);
  // −5 … +6 across a 28-clan ladder (wider than the old 16-clan −3…+4).
  return Math.round((index / Math.max(1, n - 1)) * 11) - 5;
}

function pickUnusedClanName(used: Set<string>, rng: Rng, fallbackIndex: number): string {
  const free = LIVING_AI_CLAN_NAMES.filter((n) => !used.has(n));
  if (free.length) {
    const name = free[Math.floor(rng.next() * free.length)]!;
    used.add(name);
    return name;
  }
  const name = `AI Clan ${fallbackIndex + 1}`;
  used.add(name);
  return name;
}

/** Create one living AI rival (full 25 roster, fight-ready). */
export function createLivingAiClan(
  rng: Rng,
  seasonId: number,
  playerLevel: number,
  index: number,
  name: string,
  now = Date.now(),
  powerBias = livingAiPowerBias(index),
): LivingAiClan {
  const members = buildLivingAiClanRoster(rng, Math.max(3, playerLevel), powerBias);
  const draft: LivingAiClan = {
    id: `ai_clan_${seasonId}_${index}_${Math.floor(rng.next() * 1e6).toString(36)}`,
    name: name.slice(0, 32),
    code: makeCode(rng),
    members,
    wins: 0,
    losses: 0,
    tokens: 0,
    playedWins: 0,
    playedLosses: 0,
    playedTokens: 0,
    fightCp: 0,
    lastMatchAt: now - Math.floor(rng.next() * 86_400_000),
  };
  draft.fightCp = livingClanFightCp(draft);
  return draft;
}

/** Pad an existing AI roster up to a full hall without dropping current members. */
export function topUpLivingAiRoster(
  members: ClanMember[],
  rng: Rng,
  playerLevel: number,
  powerBias = 0,
): ClanMember[] {
  const next = members.map((m) => ({ ...m }));
  for (const cls of HERO_CLASSES) {
    if (!next.some((m) => m.heroClass === cls)) {
      next.push(buildAiMember(rng, cls, Math.max(3, playerLevel), 'member', 'scaled'));
    }
  }
  while (next.length < CLAN_MAX_SIZE) {
    const counts = HERO_CLASSES.map(
      (c) => [c, next.filter((m) => m.heroClass === c).length] as const,
    );
    counts.sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
    const cls = counts[0]![0];
    const lvl = Math.max(1, Math.min(20, playerLevel + powerBias + Math.floor(rng.next() * 5) - 2));
    const tier = lvl >= 16 ? 'endgame' : 'scaled';
    next.push(buildAiMember(rng, cls, lvl, 'member', tier));
  }
  return next.slice(0, CLAN_MAX_SIZE);
}

export function seedLivingAiClans(
  rng: Rng,
  seasonId: number,
  playerLevel: number,
  now = Date.now(),
  seasonDayNum = 1,
): LivingAiWorld {
  const names = [...LIVING_AI_CLAN_NAMES];
  for (let i = names.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [names[i], names[j]] = [names[j]!, names[i]!];
  }
  const clans: LivingAiClan[] = [];
  for (let i = 0; i < LIVING_AI_CLAN_COUNT; i++) {
    clans.push(
      createLivingAiClan(
        rng,
        seasonId,
        playerLevel,
        i,
        names[i] ?? `AI Clan ${i + 1}`,
        now,
        livingAiPowerBias(i),
      ),
    );
  }
  const world: LivingAiWorld = {
    seasonId,
    clans,
    simAt: now,
    statsDay: 0,
    activity: [],
  };
  return applySeasonSimStats(world, seasonDayNum, now);
}

function sanitizeMember(raw: unknown): ClanMember | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Partial<ClanMember>;
  if (typeof m.id !== 'string' || typeof m.name !== 'string') return null;
  if (!HERO_CLASSES.includes(m.heroClass as HeroClass)) return null;
  return {
    id: m.id,
    name: m.name.slice(0, 32),
    heroClass: m.heroClass as HeroClass,
    role: m.role === 'leader' || m.role === 'officer' ? m.role : 'member',
    isPlayer: false,
    isAi: true,
    level: typeof m.level === 'number' ? Math.max(1, Math.min(20, Math.floor(m.level))) : 1,
    cp: typeof m.cp === 'number' ? Math.max(0, Math.floor(m.cp)) : 0,
    loadout: migrateSkillBar(
      Array.isArray(m.loadout)
        ? (m.loadout as unknown[]).filter((x): x is string => typeof x === 'string')
        : [],
    ).filter((id) => !!SKILL_BY_ID[id]),
    primary:
      typeof m.primary === 'string' && SKILL_BY_ID[migrateSkillId(m.primary) as SkillId]
        ? (migrateSkillId(m.primary) as ClanMember['primary'])
        : null,
    gear: m.gear,
  };
}

function sanitizeActivity(raw: unknown): LivingAiActivity | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Partial<LivingAiActivity>;
  if (typeof a.winnerName !== 'string' || typeof a.loserName !== 'string') return null;
  const kind =
    a.kind === 'vs-player' || a.kind === 'ai-vs-ai' || a.kind === 'season-sim' ? a.kind : 'season-sim';
  return {
    id: typeof a.id === 'string' ? a.id : `act_${Math.floor(Math.random() * 1e9)}`,
    at: typeof a.at === 'number' ? a.at : Date.now(),
    seasonDay: typeof a.seasonDay === 'number' ? Math.max(1, Math.floor(a.seasonDay)) : 1,
    winnerName: a.winnerName.slice(0, 32),
    loserName: a.loserName.slice(0, 32),
    simulated: a.simulated !== false && kind !== 'vs-player',
    kind,
  };
}

export function sanitizeLivingAiWorld(
  raw: unknown,
  seasonId: number,
  playerLevel: number,
  rng: Rng,
  now = Date.now(),
  seasonDayNum = 1,
): LivingAiWorld {
  if (!raw || typeof raw !== 'object') {
    return seedLivingAiClans(rng, seasonId, playerLevel, now, seasonDayNum);
  }
  const w = raw as Partial<LivingAiWorld>;
  const sid = typeof w.seasonId === 'number' && w.seasonId >= 1 ? Math.floor(w.seasonId) : seasonId;
  if (sid !== seasonId || !Array.isArray(w.clans) || w.clans.length < 2) {
    return seedLivingAiClans(rng, seasonId, playerLevel, now, seasonDayNum);
  }
  const clans: LivingAiClan[] = [];
  const usedNames = new Set<string>();
  for (const c of w.clans) {
    if (!c || typeof c !== 'object') continue;
    let members = Array.isArray(c.members)
      ? c.members.map(sanitizeMember).filter((m): m is ClanMember => !!m)
      : [];
    if (members.length < CLAN_MIN_SIZE) continue;
    const bias = livingAiPowerBias(clans.length);
    members = topUpLivingAiRoster(members, rng, playerLevel, bias);
    const draft: LivingAiClan = {
      id: typeof c.id === 'string' ? c.id : `ai_clan_${clans.length}`,
      name: typeof c.name === 'string' ? c.name.slice(0, 32) : `AI Clan ${clans.length + 1}`,
      code:
        typeof c.code === 'string'
          ? c.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || makeCode(rng)
          : makeCode(rng),
      members,
      wins: typeof c.wins === 'number' ? Math.max(0, Math.floor(c.wins)) : 0,
      losses: typeof c.losses === 'number' ? Math.max(0, Math.floor(c.losses)) : 0,
      tokens: typeof c.tokens === 'number' ? Math.max(0, Math.floor(c.tokens)) : 0,
      playedWins: typeof c.playedWins === 'number' ? Math.max(0, Math.floor(c.playedWins)) : 0,
      playedLosses: typeof c.playedLosses === 'number' ? Math.max(0, Math.floor(c.playedLosses)) : 0,
      playedTokens: typeof c.playedTokens === 'number' ? Math.max(0, Math.floor(c.playedTokens)) : 0,
      fightCp: typeof c.fightCp === 'number' ? Math.max(0, Math.floor(c.fightCp)) : 0,
      lastMatchAt: typeof c.lastMatchAt === 'number' ? c.lastMatchAt : now,
    };
    draft.fightCp = livingClanFightCp(draft);
    // Legacy saves without played* — treat prior wins as season-sim baseline (no double count).
    if (!('playedWins' in c) && draft.wins > 0) {
      draft.playedWins = 0;
      draft.playedLosses = 0;
      draft.playedTokens = 0;
    }
    usedNames.add(draft.name);
    clans.push(draft);
  }
  if (clans.length < 2) return seedLivingAiClans(rng, seasonId, playerLevel, now, seasonDayNum);
  // Expand older 8-clan worlds toward the current pool without wiping played* / names.
  while (clans.length < LIVING_AI_CLAN_COUNT) {
    const i = clans.length;
    const name = pickUnusedClanName(usedNames, rng, i);
    clans.push(createLivingAiClan(rng, seasonId, playerLevel, i, name, now, livingAiPowerBias(i)));
  }
  const world: LivingAiWorld = {
    seasonId,
    clans,
    simAt: typeof w.simAt === 'number' ? w.simAt : 0,
    statsDay: typeof w.statsDay === 'number' ? w.statsDay : 0,
    activity: Array.isArray(w.activity)
      ? w.activity.map(sanitizeActivity).filter((a): a is LivingAiActivity => !!a).slice(0, LIVING_AI_ACTIVITY_CAP)
      : [],
  };
  return applySeasonSimStats(world, seasonDayNum, now);
}

/** Best one-of-each-class lineup from a living AI clan (no human player seat). */
export function pickLivingAiFightRoster(clan: LivingAiClan | { members: ClanMember[] }): ClanMember[] | null {
  const team: ClanMember[] = [];
  for (const cls of PVP_LANE_ORDER) {
    const pick = pickStrongestForClass(clan.members, cls, { excludePlayer: false });
    if (!pick) return null;
    team.push(pick);
  }
  return team;
}

export function livingAiClansToBoardEntries(clans: LivingAiClan[]): ClanLeaderboardEntry[] {
  return clans.map((c) => ({
    rank: 0,
    name: c.name,
    score: clanSeasonScore(c.wins, c.losses, c.tokens, c.members.length, 0),
    wins: c.wins,
    members: c.members.length,
    humans: 0,
    isPlayer: false,
    code: c.code,
    losses: c.losses,
    tokens: c.tokens,
  }));
}

/** Lookup a living AI clan by invite code or exact name (case-insensitive). */
export function findLivingAiClan(
  world: LivingAiWorld | null | undefined,
  opts: { code?: string | null; name?: string | null },
): LivingAiClan | null {
  if (!world?.clans?.length) return null;
  const code = sanitizeClanCode(opts.code ?? '') || (opts.code ?? '').trim().toUpperCase();
  const name = (opts.name ?? '').trim().toLowerCase();
  if (code) {
    const byCode = world.clans.find((c) => sanitizeClanCode(c.code) === code || c.code.toUpperCase() === code);
    if (byCode) return byCode;
  }
  if (name) {
    const byName = world.clans.find((c) => c.name.toLowerCase() === name);
    if (byName) return byName;
  }
  return null;
}

/** Convert a living dens into a joinable ClanData hall (all members marked AI). */
export function livingAiClanToHall(clan: LivingAiClan): ClanData {
  const code = sanitizeClanCode(clan.code) || clan.code.trim().toUpperCase().slice(0, 8);
  return {
    id: clan.id,
    name: clan.name.slice(0, 24) || 'Nameless Clan',
    code,
    wins: clan.wins,
    losses: clan.losses,
    tokens: clan.tokens,
    members: clan.members.map((m) => ({
      ...m,
      isPlayer: false,
      isAi: true,
    })),
  };
}

export type ClaimLivingAiResult =
  | { ok: true; world: LivingAiWorld; clan: ClanData; replacedAi: ClanMember | null }
  | { ok: false; error: string };

/**
 * Materialize a living AI dens into a player-joinable hall.
 *
 * Replacement rule (via {@link admitRealMember}):
 * 1. Prefer weakest AI of the joiner's class
 * 2. Else weakest AI of any class with 2+ seats
 * 3. Else weakest AI overall (lowest CP → level → id)
 *
 * The claimant becomes leader (first human). Dens is removed from the living
 * world so the board binds only to the new hall (no sticky AI rival duplicate).
 */
export function claimLivingAiClanByCode(
  world: LivingAiWorld,
  code: string,
  player: ClanPlayerSnapshot,
): ClaimLivingAiResult {
  const clean = sanitizeClanCode(code);
  if (!clean) return { ok: false, error: 'Enter a clan code.' };
  const dens = findLivingAiClan(world, { code: clean });
  if (!dens) return { ok: false, error: 'No living AI dens with that code.' };

  const hall = livingAiClanToHall(dens);
  const result = admitRealMember(hall, player);
  if (!result.ok) return { ok: false, error: result.error };

  const humanId = player.humanId;
  const hasHumanLeader = result.clan.members.some((m) => !m.isAi && m.role === 'leader');
  const clan: ClanData = hasHumanLeader
    ? result.clan
    : {
        ...result.clan,
        members: result.clan.members.map((m) => {
          if (m.id === humanId) return { ...m, role: 'leader' as const, isPlayer: true, isAi: false };
          if (m.role === 'leader' && m.isAi) return { ...m, role: 'member' as const };
          return m;
        }),
      };

  return {
    ok: true,
    world: { ...world, clans: world.clans.filter((c) => c.id !== dens.id) },
    clan,
    replacedAi: result.replacedAi,
  };
}

/**
 * Build local season board from living AI clans (+ optional player).
 * Replaces the old deterministic stub rivals when a world exists.
 */
export function buildLivingClanLeaderboard(
  world: LivingAiWorld,
  player: {
    name: string;
    wins: number;
    losses: number;
    tokens: number;
    members: number;
    humans?: number;
    code?: string;
    scoreWins?: number;
  } | null,
): ClanLeaderboardEntry[] {
  const rivals = livingAiClansToBoardEntries(world.clans);
  if (player) {
    const humans = player.humans ?? 0;
    rivals.push({
      rank: 0,
      name: player.name,
      score: clanSeasonScore(
        countedSeasonWins(player.wins, player.scoreWins),
        player.losses,
        player.tokens,
        player.members,
        humans,
      ),
      wins: player.wins,
      members: player.members,
      humans,
      isPlayer: true,
      code: player.code,
      losses: player.losses,
      tokens: player.tokens,
    });
  }
  rivals.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return rivals.map((e, i) => ({ ...e, rank: i + 1 }));
}

function awardPlayed(clan: LivingAiClan, won: boolean): void {
  if (won) {
    clan.playedWins += 1;
    clan.playedTokens += TOKEN_WIN;
  } else {
    clan.playedLosses += 1;
    clan.playedTokens += TOKEN_LOSS;
  }
}

/**
 * Resolve a few AI-vs-AI 4v4s (actual sim results) and merge onto played*.
 * Also refreshes the CP season curve. Throttled by {@link LIVING_AI_SIM_INTERVAL_MS}.
 */
export function simulateLivingAiClanActivity(
  world: LivingAiWorld,
  rng: Rng,
  now = Date.now(),
  opts?: { force?: boolean; matches?: number; seasonDay?: number },
): LivingAiWorld {
  const day = opts?.seasonDay ?? (world.statsDay || 1);
  let next = applySeasonSimStats(world, day, now);
  if (!opts?.force && now - next.simAt < LIVING_AI_SIM_INTERVAL_MS) return next;

  const matches = Math.max(1, opts?.matches ?? LIVING_AI_MATCHES_PER_TICK);
  const clans = next.clans.map((c) => ({
    ...c,
    members: c.members.map((m) => ({ ...m })),
  }));
  next = { ...next, clans, activity: [...next.activity] };

  for (let n = 0; n < matches && clans.length >= 2; n++) {
    const i = Math.floor(rng.next() * clans.length);
    let j = Math.floor(rng.next() * clans.length);
    if (j === i) j = (j + 1) % clans.length;
    const a = clans[i]!;
    const b = clans[j]!;
    const rosterA = pickLivingAiFightRoster(a);
    const rosterB = pickLivingAiFightRoster(b);
    if (!rosterA || !rosterB) continue;
    const gearA = rosterA[0]?.gear ?? {};
    const result = simulatePvp(rosterA, rosterB, gearA, rosterA[0]?.level ?? 10, rng, {
      bracket: 'veteran',
      challengeUp: false,
      teamCp: teamCpSum(rosterA),
      matchBandLabel: 'Living AI',
    });
    awardPlayed(a, result.won);
    awardPlayed(b, !result.won);
    a.lastMatchAt = now;
    b.lastMatchAt = now;
    const winner = result.won ? a : b;
    const loser = result.won ? b : a;
    pushActivity(next, {
      id: `aivsai_${now}_${n}_${winner.code}`,
      at: now,
      seasonDay: day,
      winnerName: winner.name,
      loserName: loser.name,
      simulated: true,
      kind: 'ai-vs-ai',
    });
  }

  // Re-merge display totals after played* changes.
  next.simAt = now;
  return applySeasonSimStats(next, day, now);
}

/**
 * Prefer a living AI clan near the player's team CP for practice / fallback rivals.
 * Soft CP band expands until a few candidates exist, then random among up to 8 so
 * sessions see different clan faces without stomping / sandbagging.
 */
export function pickLivingAiOpponent(
  world: LivingAiWorld,
  allyTeamCp: number,
  rng: Rng,
): { clan: LivingAiClan; roster: ClanMember[] } | null {
  if (!world.clans.length) return null;
  const scored = world.clans
    .map((clan) => {
      const roster = pickLivingAiFightRoster(clan);
      if (!roster) return null;
      const cp = teamCpSum(roster);
      return { clan, roster, dist: Math.abs(cp - allyTeamCp), cp };
    })
    .filter((x): x is { clan: LivingAiClan; roster: ClanMember[]; dist: number; cp: number } => !!x)
    .sort((a, b) => a.dist - b.dist);
  if (!scored.length) return null;

  const target = Math.max(1, allyTeamCp);
  let bandPct = 0.18;
  let pool = scored.filter((x) => x.dist <= target * bandPct);
  while (pool.length < 3 && bandPct < 0.55) {
    bandPct += 0.1;
    pool = scored.filter((x) => x.dist <= target * bandPct);
  }
  if (!pool.length) pool = scored.slice(0, Math.min(8, scored.length));
  else pool = pool.slice(0, Math.min(8, pool.length));

  const pick = pool[Math.floor(rng.next() * pool.length)]!;
  return { clan: pick.clan, roster: pick.roster.map((m) => ({ ...m, isPlayer: false, isAi: true })) };
}

/** Record a player-vs-living-AI outcome onto that clan (played*) and activity. */
export function applyPlayerResultToLivingClan(
  world: LivingAiWorld,
  clanId: string,
  playerWon: boolean,
  opts?: { playerClanName?: string; seasonDay?: number; now?: number },
): LivingAiWorld {
  const now = opts?.now ?? Date.now();
  const day = opts?.seasonDay ?? (world.statsDay || 1);
  const playerName = opts?.playerClanName?.trim() || 'Your clan';
  const clans = world.clans.map((c) => {
    if (c.id !== clanId) return c;
    const next = {
      ...c,
      members: c.members.map((m) => ({ ...m })),
      lastMatchAt: now,
    };
    awardPlayed(next, !playerWon);
    return next;
  });
  const hit = clans.find((c) => c.id === clanId);
  const next: LivingAiWorld = {
    ...world,
    clans,
    activity: [...(world.activity ?? [])],
  };
  if (hit) {
    pushActivity(next, {
      id: `vsplayer_${now}_${hit.code}`,
      at: now,
      seasonDay: day,
      winnerName: playerWon ? playerName : hit.name,
      loserName: playerWon ? hit.name : playerName,
      simulated: false,
      kind: 'vs-player',
    });
  }
  return applySeasonSimStats(next, day, now);
}

/** Expose pickQueueRoster for tests that assert AI halls can form a 4v4. */
export function livingClanCanQueue(clan: LivingAiClan): boolean {
  const leader = pickStrongestForClass(clan.members, clan.members[0]!.heroClass, {
    excludePlayer: false,
  });
  if (!leader) return false;
  const withPlayer = clan.members.map((m) =>
    m.id === leader.id ? { ...m, isPlayer: true, isAi: false } : m,
  );
  return !!pickQueueRoster(withPlayer, leader.heroClass);
}

/** Activity lines for board/hall UI. */
export function formatLivingAiActivity(row: LivingAiActivity): {
  text: string;
  chip: string;
  simulated: boolean;
} {
  const chip = row.kind === 'vs-player' ? 'Played' : row.kind === 'ai-vs-ai' ? 'AI' : 'Sim';
  return {
    text: `${row.winnerName} beat ${row.loserName}`,
    chip,
    simulated: row.simulated,
  };
}
