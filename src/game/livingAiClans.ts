/**
 * Living AI clans — seeded world rivals that fight 4v4s and show on local boards.
 * Client-local persistence (save.livingAiClans); live Postgres board stays human-driven.
 */
import { HERO_CLASSES, type HeroClass } from '../data/types';
import {
  CLAN_MAX_SIZE,
  CLAN_MIN_SIZE,
  TOKEN_DAY_CAP,
  TOKEN_LOSS,
  TOKEN_WIN,
  applyTokenCap,
  buildAiMember,
  clanSeasonScore,
  pickQueueRoster,
  pickStrongestForClass,
  type ClanLeaderboardEntry,
  type ClanMember,
} from './clan';
import { teamCpSum } from './clanBrackets';
import { simulatePvp } from './pvp';
import type { Rng } from './rng';

export const LIVING_AI_CLAN_COUNT = 8;
/** Wall-clock gap between off-screen AI-vs-AI match batches. */
export const LIVING_AI_SIM_INTERVAL_MS = 45_000;
/** Matches to resolve per refresh (keeps boards moving without huge sims). */
export const LIVING_AI_MATCHES_PER_TICK = 3;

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
] as const;

export interface LivingAiClan {
  id: string;
  name: string;
  code: string;
  members: ClanMember[];
  wins: number;
  losses: number;
  tokens: number;
  /** Last time this clan fought (player or AI-vs-AI). */
  lastMatchAt: number;
}

export interface LivingAiWorld {
  seasonId: number;
  clans: LivingAiClan[];
  /** Last batch sim wall time. */
  simAt: number;
}

function makeCode(rng: Rng): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += alphabet[Math.floor(rng.next() * alphabet.length)]!;
  return s;
}

/** Build a full AI hall (up to 25) with one of each class guaranteed. */
export function buildLivingAiClanRoster(
  rng: Rng,
  playerLevel: number,
  powerBias = 0,
): ClanMember[] {
  const members: ClanMember[] = [];
  const size =
    CLAN_MIN_SIZE + Math.floor(rng.next() * (CLAN_MAX_SIZE - CLAN_MIN_SIZE + 1));
  for (const cls of HERO_CLASSES) {
    const lvl = Math.max(1, Math.min(20, playerLevel + powerBias + Math.floor(rng.next() * 4) - 1));
    const tier = lvl >= 16 ? 'endgame' : 'scaled';
    const m = buildAiMember(rng, cls, lvl, members.length === 0 ? 'leader' : 'member', tier);
    members.push(m);
  }
  while (members.length < size) {
    const counts = HERO_CLASSES.map(
      (c) => [c, members.filter((m) => m.heroClass === c).length] as const,
    );
    counts.sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
    const cls = counts[0]![0];
    const lvl = Math.max(1, Math.min(20, playerLevel + powerBias + Math.floor(rng.next() * 5) - 2));
    const tier = lvl >= 16 ? 'endgame' : 'scaled';
    members.push(buildAiMember(rng, cls, lvl, 'member', tier));
  }
  return members;
}

export function seedLivingAiClans(
  rng: Rng,
  seasonId: number,
  playerLevel: number,
  now = Date.now(),
): LivingAiWorld {
  const names = [...LIVING_AI_CLAN_NAMES];
  // Shuffle lightly with rng.
  for (let i = names.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [names[i], names[j]] = [names[j]!, names[i]!];
  }
  const clans: LivingAiClan[] = [];
  for (let i = 0; i < LIVING_AI_CLAN_COUNT; i++) {
    const powerBias = Math.floor(i / 2) - 1;
    const members = buildLivingAiClanRoster(rng, Math.max(3, playerLevel), powerBias);
    const seedWins = 1 + Math.floor(rng.next() * 6);
    const seedLosses = 1 + Math.floor(rng.next() * 5);
    const seedTokens = 20 + Math.floor(rng.next() * 80);
    clans.push({
      id: `ai_clan_${seasonId}_${i}_${Math.floor(rng.next() * 1e6).toString(36)}`,
      name: names[i] ?? `AI Clan ${i + 1}`,
      code: makeCode(rng),
      members,
      wins: seedWins,
      losses: seedLosses,
      tokens: seedTokens,
      lastMatchAt: now - Math.floor(rng.next() * 86_400_000),
    });
  }
  return { seasonId, clans, simAt: now };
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
    loadout: Array.isArray(m.loadout) ? (m.loadout.filter((x) => typeof x === 'string') as ClanMember['loadout']) : [],
    primary: typeof m.primary === 'string' ? (m.primary as ClanMember['primary']) : null,
    gear: m.gear,
  };
}

export function sanitizeLivingAiWorld(
  raw: unknown,
  seasonId: number,
  playerLevel: number,
  rng: Rng,
  now = Date.now(),
): LivingAiWorld {
  if (!raw || typeof raw !== 'object') {
    return seedLivingAiClans(rng, seasonId, playerLevel, now);
  }
  const w = raw as Partial<LivingAiWorld>;
  const sid = typeof w.seasonId === 'number' && w.seasonId >= 1 ? Math.floor(w.seasonId) : seasonId;
  if (sid !== seasonId || !Array.isArray(w.clans) || w.clans.length < 2) {
    return seedLivingAiClans(rng, seasonId, playerLevel, now);
  }
  const clans: LivingAiClan[] = [];
  for (const c of w.clans) {
    if (!c || typeof c !== 'object') continue;
    const members = Array.isArray(c.members)
      ? c.members.map(sanitizeMember).filter((m): m is ClanMember => !!m)
      : [];
    if (members.length < CLAN_MIN_SIZE) continue;
    // Ensure class coverage for queue picks.
    for (const cls of HERO_CLASSES) {
      if (!members.some((m) => m.heroClass === cls)) {
        members.push(buildAiMember(rng, cls, playerLevel, 'member', 'scaled'));
      }
    }
    clans.push({
      id: typeof c.id === 'string' ? c.id : `ai_clan_${clans.length}`,
      name: typeof c.name === 'string' ? c.name.slice(0, 32) : `AI Clan ${clans.length + 1}`,
      code:
        typeof c.code === 'string'
          ? c.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || makeCode(rng)
          : makeCode(rng),
      members: members.slice(0, CLAN_MAX_SIZE),
      wins: typeof c.wins === 'number' ? Math.max(0, Math.floor(c.wins)) : 0,
      losses: typeof c.losses === 'number' ? Math.max(0, Math.floor(c.losses)) : 0,
      tokens: typeof c.tokens === 'number' ? Math.max(0, Math.floor(c.tokens)) : 0,
      lastMatchAt: typeof c.lastMatchAt === 'number' ? c.lastMatchAt : now,
    });
  }
  if (clans.length < 2) return seedLivingAiClans(rng, seasonId, playerLevel, now);
  return {
    seasonId,
    clans,
    simAt: typeof w.simAt === 'number' ? w.simAt : 0,
  };
}

/** Best one-of-each-class lineup from a living AI clan (no human player seat). */
export function pickLivingAiFightRoster(clan: LivingAiClan): ClanMember[] | null {
  const team: ClanMember[] = [];
  for (const cls of HERO_CLASSES) {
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
    score: clanSeasonScore(c.wins, c.losses, c.tokens, c.members.length),
    wins: c.wins,
    members: c.members.length,
    isPlayer: false,
    code: c.code,
    losses: c.losses,
    tokens: c.tokens,
  }));
}

/**
 * Build local season board from living AI clans (+ optional player).
 * Replaces the old deterministic stub rivals when a world exists.
 */
export function buildLivingClanLeaderboard(
  world: LivingAiWorld,
  player: { name: string; wins: number; losses: number; tokens: number; members: number; code?: string } | null,
): ClanLeaderboardEntry[] {
  const rivals = livingAiClansToBoardEntries(world.clans);
  if (player) {
    rivals.push({
      rank: 0,
      name: player.name,
      score: clanSeasonScore(player.wins, player.losses, player.tokens, player.members),
      wins: player.wins,
      members: player.members,
      isPlayer: true,
      code: player.code,
      losses: player.losses,
      tokens: player.tokens,
    });
  }
  rivals.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return rivals.map((e, i) => ({ ...e, rank: i + 1 }));
}

function awardAiTokens(clan: LivingAiClan, won: boolean): void {
  const gain = won ? TOKEN_WIN : TOKEN_LOSS;
  // Soft day-cap style clamp so tokens don't explode from idle ticks.
  const { awarded } = applyTokenCap(Math.min(clan.tokens, TOKEN_DAY_CAP), gain);
  clan.tokens += awarded > 0 ? awarded : Math.max(1, Math.floor(gain / 2));
  if (won) clan.wins += 1;
  else clan.losses += 1;
}

/**
 * Resolve AI-vs-AI 4v4s so boards / halls show ongoing activity.
 * Idempotent within {@link LIVING_AI_SIM_INTERVAL_MS}.
 */
export function simulateLivingAiClanActivity(
  world: LivingAiWorld,
  rng: Rng,
  now = Date.now(),
  opts?: { force?: boolean; matches?: number },
): LivingAiWorld {
  if (!opts?.force && now - world.simAt < LIVING_AI_SIM_INTERVAL_MS) return world;
  const matches = Math.max(1, opts?.matches ?? LIVING_AI_MATCHES_PER_TICK);
  const clans = world.clans.map((c) => ({
    ...c,
    members: c.members.map((m) => ({ ...m })),
  }));
  for (let n = 0; n < matches && clans.length >= 2; n++) {
    const i = Math.floor(rng.next() * clans.length);
    let j = Math.floor(rng.next() * clans.length);
    if (j === i) j = (j + 1) % clans.length;
    const a = clans[i]!;
    const b = clans[j]!;
    const rosterA = pickLivingAiFightRoster(a);
    const rosterB = pickLivingAiFightRoster(b);
    if (!rosterA || !rosterB) continue;
    // Both sides are AI; playerGear is unused when no isPlayer seat.
    const gearA = rosterA[0]?.gear ?? {};
    const result = simulatePvp(rosterA, rosterB, gearA, rosterA[0]?.level ?? 10, rng, {
      bracket: 'veteran',
      challengeUp: false,
      teamCp: teamCpSum(rosterA),
      matchBandLabel: 'Living AI',
    });
    awardAiTokens(a, result.won);
    awardAiTokens(b, !result.won);
    a.lastMatchAt = now;
    b.lastMatchAt = now;
  }
  return { seasonId: world.seasonId, clans, simAt: now };
}

/** Prefer a living AI clan near the player's team CP for practice / fallback rivals. */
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
      return { clan, roster, dist: Math.abs(cp - allyTeamCp) };
    })
    .filter((x): x is { clan: LivingAiClan; roster: ClanMember[]; dist: number } => !!x)
    .sort((a, b) => a.dist - b.dist);
  if (!scored.length) return null;
  // Weighted toward closest, with a little RNG so the same rival isn't always next.
  const top = scored.slice(0, Math.min(4, scored.length));
  const pick = top[Math.floor(rng.next() * top.length)]!;
  return { clan: pick.clan, roster: pick.roster.map((m) => ({ ...m, isPlayer: false, isAi: true })) };
}

/** Record a player-vs-living-AI outcome onto that clan. */
export function applyPlayerResultToLivingClan(
  world: LivingAiWorld,
  clanId: string,
  playerWon: boolean,
  now = Date.now(),
): LivingAiWorld {
  const clans = world.clans.map((c) => {
    if (c.id !== clanId) return c;
    const next = { ...c, members: c.members.map((m) => ({ ...m })), lastMatchAt: now };
    awardAiTokens(next, !playerWon);
    return next;
  });
  return { ...world, clans };
}

/** Expose pickQueueRoster for tests that assert AI halls can form a 4v4. */
export function livingClanCanQueue(clan: LivingAiClan): boolean {
  // Living clans have no isPlayer seat — synthesize a temporary player marker on the strongest of one class.
  const leader = pickStrongestForClass(clan.members, clan.members[0]!.heroClass, { excludePlayer: false });
  if (!leader) return false;
  const withPlayer = clan.members.map((m) =>
    m.id === leader.id ? { ...m, isPlayer: true, isAi: false } : m,
  );
  return !!pickQueueRoster(withPlayer, leader.heroClass);
}
