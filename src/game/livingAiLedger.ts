/**
 * Compact living-AI record.
 *
 * The full world (28 halls × 25 geared members) is about 2 MB and cannot fit
 * the 256 KB cloud cap. Disk and cloud keep this ledger. {@link restoreLivingAiWorld}
 * rebuilds the halls. Worlds minted after this change replay their seed, so the
 * same fighters come back. Older blobs keep clan identity, codes, and played
 * fight totals, and rebuild members from a stable per-clan seed.
 */
import {
  LIVING_AI_ACTIVITY_CAP,
  LIVING_AI_CLAN_COUNT,
  LIVING_AI_CLAN_NAMES,
  applySeasonSimStats,
  createLivingAiClan,
  livingAiPowerBias,
  livingClanFightCp,
  seedLivingAiClans,
  type LivingAiActivity,
  type LivingAiClan,
  type LivingAiWorld,
} from './livingAiClans';
import { mulberry32 } from './rng';

export interface LivingAiClanStamp {
  id: string;
  name: string;
  code: string;
  playedWins: number;
  playedLosses: number;
  playedTokens: number;
  lastMatchAt: number;
  index: number;
}

export interface LivingAiLedger {
  version: 1;
  /** True when this ledger was folded out of a pre-seed blob. */
  legacy: boolean;
  seed: number;
  seasonId: number;
  /** Player level passed to the original roster build. Frozen so reloads match. */
  seedLevel: number;
  seededAt: number;
  seedDay: number;
  simAt: number;
  statsDay: number;
  /** Seed-clan ids the player claimed (or otherwise removed). */
  removedIds: string[];
  /** Ids that the original seed or blob produced, in order. */
  originalIds: string[];
  clans: LivingAiClanStamp[];
  activity: LivingAiActivity[];
}

const ID_CAP = 40;
const ID_LEN = 64;

function mixSeed(...parts: Array<string | number>): number {
  let h = 2166136261;
  const s = parts.join('|');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) || 1;
}

function nonNeg(n: unknown): number {
  return typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

function cleanIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const id of raw) {
    if (typeof id !== 'string' || !id) continue;
    out.push(id.slice(0, ID_LEN));
    if (out.length >= ID_CAP) break;
  }
  return out;
}

function slimActivity(raw: unknown): LivingAiActivity[] {
  if (!Array.isArray(raw)) return [];
  const out: LivingAiActivity[] = [];
  for (const row of raw) {
    if (!row || typeof row !== 'object') continue;
    const a = row as Partial<LivingAiActivity>;
    if (typeof a.winnerName !== 'string' || typeof a.loserName !== 'string') continue;
    const kind =
      a.kind === 'vs-player' || a.kind === 'ai-vs-ai' || a.kind === 'season-sim' ? a.kind : 'season-sim';
    out.push({
      id: typeof a.id === 'string' && a.id ? a.id.slice(0, ID_LEN) : `act_${out.length}`,
      at: typeof a.at === 'number' && Number.isFinite(a.at) ? a.at : 0,
      seasonDay: typeof a.seasonDay === 'number' ? Math.max(1, Math.floor(a.seasonDay)) : 1,
      winnerName: a.winnerName.slice(0, 32),
      loserName: a.loserName.slice(0, 32),
      simulated: a.simulated !== false && kind !== 'vs-player',
      kind,
    });
    if (out.length >= LIVING_AI_ACTIVITY_CAP) break;
  }
  return out;
}

function stampFromUnknown(raw: unknown, index: number): LivingAiClanStamp | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  if (typeof c.id !== 'string' || !c.id || typeof c.name !== 'string' || !c.name) return null;
  return {
    id: c.id.slice(0, ID_LEN),
    name: c.name.slice(0, 32),
    code: typeof c.code === 'string' ? c.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) : '',
    playedWins: nonNeg(c.playedWins),
    playedLosses: nonNeg(c.playedLosses),
    playedTokens: nonNeg(c.playedTokens),
    lastMatchAt: typeof c.lastMatchAt === 'number' && Number.isFinite(c.lastMatchAt) ? c.lastMatchAt : 0,
    index: nonNeg(c.index) || index,
  };
}

function stampClans(clans: LivingAiClan[]): LivingAiClanStamp[] {
  const out: LivingAiClanStamp[] = [];
  for (let i = 0; i < clans.length && out.length < ID_CAP; i++) {
    const c = clans[i];
    if (!c?.id) continue;
    out.push({
      id: c.id.slice(0, ID_LEN),
      name: (c.name || 'AI Clan').slice(0, 32),
      code: (c.code || '').slice(0, 12),
      playedWins: nonNeg(c.playedWins),
      playedLosses: nonNeg(c.playedLosses),
      playedTokens: nonNeg(c.playedTokens),
      lastMatchAt: typeof c.lastMatchAt === 'number' && Number.isFinite(c.lastMatchAt) ? c.lastMatchAt : 0,
      index: i,
    });
  }
  return out;
}

function cloneLedger(ledger: LivingAiLedger): LivingAiLedger {
  return {
    ...ledger,
    removedIds: [...ledger.removedIds],
    originalIds: [...ledger.originalIds],
    clans: ledger.clans.map((c) => ({ ...c })),
    activity: ledger.activity.map((a) => ({ ...a })),
  };
}

/** Accept a stored ledger, or null when it cannot rebuild a world. */
export function normalizeLivingAiLedger(raw: unknown): LivingAiLedger | null {
  if (!raw || typeof raw !== 'object') return null;
  const w = raw as Partial<LivingAiLedger>;
  const seed = nonNeg(w.seed);
  const seasonId = nonNeg(w.seasonId);
  if (!seed || !seasonId || !Array.isArray(w.clans)) return null;
  const clans: LivingAiClanStamp[] = [];
  for (let i = 0; i < w.clans.length && clans.length < ID_CAP; i++) {
    const stamp = stampFromUnknown(w.clans[i], i);
    if (stamp) clans.push(stamp);
  }
  if (!clans.length) return null;
  const originalIds = cleanIds(w.originalIds);
  return {
    version: 1,
    legacy: !!w.legacy,
    seed,
    seasonId,
    seedLevel: Math.max(1, Math.min(20, nonNeg(w.seedLevel) || 1)),
    seededAt: typeof w.seededAt === 'number' && Number.isFinite(w.seededAt) ? w.seededAt : 0,
    seedDay: Math.max(1, nonNeg(w.seedDay) || 1),
    simAt: typeof w.simAt === 'number' && Number.isFinite(w.simAt) ? w.simAt : 0,
    statsDay: nonNeg(w.statsDay),
    removedIds: cleanIds(w.removedIds),
    originalIds: originalIds.length ? originalIds : clans.map((c) => c.id),
    clans,
    activity: slimActivity(w.activity),
  };
}

/**
 * Fold a pre-seed `livingAiWorld` blob into a ledger.
 * Members are dropped. Identity, codes, and played fight totals stay.
 */
export function ledgerFromLegacyWorld(
  raw: unknown,
  opts: { createdAt: number; level: number },
): LivingAiLedger | null {
  if (!raw || typeof raw !== 'object') return null;
  const w = raw as Partial<LivingAiWorld> & { clans?: unknown };
  if (!Array.isArray(w.clans) || !w.clans.length) return null;
  const clans: LivingAiClanStamp[] = [];
  for (let i = 0; i < w.clans.length && clans.length < ID_CAP; i++) {
    const stamp = stampFromUnknown(w.clans[i], i);
    if (stamp) clans.push(stamp);
  }
  if (!clans.length) return null;
  const seasonId = nonNeg(w.seasonId) || 1;
  const ids = clans.map((c) => c.id).join(',');
  return {
    version: 1,
    legacy: true,
    seed: mixSeed(opts.createdAt || 0, seasonId, ids),
    seasonId,
    seedLevel: Math.max(1, Math.min(20, Math.floor(opts.level) || 1)),
    seededAt: typeof w.simAt === 'number' && Number.isFinite(w.simAt) ? w.simAt : opts.createdAt || 0,
    seedDay: Math.max(1, nonNeg(w.statsDay) || 1),
    simAt: typeof w.simAt === 'number' && Number.isFinite(w.simAt) ? w.simAt : 0,
    statsDay: nonNeg(w.statsDay),
    removedIds: [],
    originalIds: clans.map((c) => c.id),
    clans,
    activity: slimActivity(w.activity),
  };
}

/** Ledger for a world just minted from `seed`. */
export function ledgerForNewWorld(
  seed: number,
  world: LivingAiWorld,
  opts: { seedLevel: number; seededAt: number; seedDay: number },
): LivingAiLedger {
  const clans = stampClans(world.clans);
  return {
    version: 1,
    legacy: false,
    seed: seed >>> 0 || 1,
    seasonId: world.seasonId,
    seedLevel: Math.max(1, Math.min(20, Math.floor(opts.seedLevel) || 1)),
    seededAt: opts.seededAt,
    seedDay: Math.max(1, Math.floor(opts.seedDay) || 1),
    simAt: world.simAt,
    statsDay: world.statsDay,
    removedIds: [],
    originalIds: clans.map((c) => c.id),
    clans,
    activity: slimActivity(world.activity),
  };
}

/**
 * Refresh stamps from the live world without rebuilding members.
 * Ids that disappeared are recorded in `removedIds` so a reload does not resurrect them.
 */
export function projectLedger(world: LivingAiWorld | null, prev: LivingAiLedger | null): LivingAiLedger | null {
  if (!world) return prev ? cloneLedger(prev) : null;
  if (!prev || prev.seasonId !== world.seasonId) {
    return ledgerFromLegacyWorld(world, {
      createdAt: world.simAt || Date.now(),
      level: world.clans[0]?.members[0]?.level || 1,
    });
  }
  const live = new Set(world.clans.map((c) => c.id));
  const removed = new Set(prev.removedIds);
  for (const id of prev.originalIds) if (!live.has(id)) removed.add(id);
  for (const stamp of prev.clans) if (!live.has(stamp.id)) removed.add(stamp.id);
  return {
    ...prev,
    simAt: typeof world.simAt === 'number' && Number.isFinite(world.simAt) ? world.simAt : prev.simAt,
    statsDay: nonNeg(world.statsDay),
    removedIds: [...removed].slice(0, ID_CAP),
    clans: stampClans(world.clans),
    activity: slimActivity(world.activity),
  };
}

function overlayStamps(world: LivingAiWorld, ledger: LivingAiLedger): LivingAiWorld {
  const byId = new Map(ledger.clans.map((s) => [s.id, s]));
  return {
    ...world,
    clans: world.clans.map((c) => {
      const s = byId.get(c.id);
      if (!s) return c;
      return {
        ...c,
        name: s.name || c.name,
        code: s.code || c.code,
        playedWins: s.playedWins,
        playedLosses: s.playedLosses,
        playedTokens: s.playedTokens,
        lastMatchAt: s.lastMatchAt || c.lastMatchAt,
      };
    }),
  };
}

function unusedName(used: Set<string>, rng: { next(): number }, index: number): string {
  const free = LIVING_AI_CLAN_NAMES.filter((n) => !used.has(n));
  if (free.length) {
    const name = free[Math.floor(rng.next() * free.length)]!;
    used.add(name);
    return name;
  }
  const name = `AI Clan ${index + 1}`;
  used.add(name);
  return name;
}

function rosterSeedForFill(ledger: LivingAiLedger, index: number): number {
  const removed = [...ledger.removedIds].sort().join(',');
  return mixSeed(ledger.seed, 'fill', removed, index);
}

/** Top the pool back up to {@link LIVING_AI_CLAN_COUNT} with a seed that survives reload. */
export function ensureLivingAiRoster(
  world: LivingAiWorld,
  ledger: LivingAiLedger,
  now = Date.now(),
): LivingAiWorld {
  if (world.clans.length >= LIVING_AI_CLAN_COUNT) return world;
  const clans = world.clans.map((c) => ({ ...c, members: c.members.map((m) => ({ ...m })) }));
  const used = new Set(clans.map((c) => c.name));
  let guard = 0;
  while (clans.length < LIVING_AI_CLAN_COUNT && guard < 8) {
    guard += 1;
    const index = clans.length;
    const rosterSeed = rosterSeedForFill(ledger, index);
    const name = unusedName(used, mulberry32(mixSeed(rosterSeed, 'name')), index);
    clans.push(
      createLivingAiClan(
        mulberry32(rosterSeed),
        ledger.seasonId,
        Math.max(3, ledger.seedLevel),
        index,
        name,
        now,
        livingAiPowerBias(index),
      ),
    );
  }
  return { ...world, clans };
}

function buildLegacyClan(ledger: LivingAiLedger, stamp: LivingAiClanStamp): LivingAiClan {
  const clan = createLivingAiClan(
    mulberry32(mixSeed(ledger.seed, 'legacy', stamp.id)),
    ledger.seasonId,
    Math.max(3, ledger.seedLevel),
    stamp.index,
    stamp.name,
    stamp.lastMatchAt || ledger.seededAt,
    livingAiPowerBias(stamp.index),
  );
  clan.id = stamp.id;
  clan.name = stamp.name;
  clan.code = stamp.code || clan.code;
  clan.playedWins = stamp.playedWins;
  clan.playedLosses = stamp.playedLosses;
  clan.playedTokens = stamp.playedTokens;
  clan.lastMatchAt = stamp.lastMatchAt || clan.lastMatchAt;
  clan.fightCp = livingClanFightCp(clan);
  return clan;
}

function baseClans(ledger: LivingAiLedger): LivingAiClan[] {
  const removed = new Set(ledger.removedIds);
  if (ledger.legacy) {
    const byId = new Map(ledger.clans.map((s) => [s.id, s]));
    const clans: LivingAiClan[] = [];
    for (const id of ledger.originalIds) {
      if (removed.has(id)) continue;
      const stamp = byId.get(id);
      if (!stamp) continue;
      clans.push(buildLegacyClan(ledger, stamp));
    }
    return clans;
  }
  const seeded = seedLivingAiClans(
    mulberry32(ledger.seed),
    ledger.seasonId,
    ledger.seedLevel,
    ledger.seededAt,
    ledger.seedDay,
  );
  return seeded.clans.filter((c) => !removed.has(c.id));
}

/** Rebuild a living-AI world from its ledger. Same ledger → same halls. */
export function restoreLivingAiWorld(
  ledger: LivingAiLedger,
  seasonDay: number,
  now = Date.now(),
): LivingAiWorld {
  let world: LivingAiWorld = {
    seasonId: ledger.seasonId,
    clans: baseClans(ledger),
    simAt: ledger.simAt,
    statsDay: ledger.statsDay,
    activity: ledger.activity.map((a) => ({ ...a })),
  };
  world = overlayStamps(world, ledger);
  world = ensureLivingAiRoster(world, ledger, now);
  world = overlayStamps(world, ledger);
  world.simAt = ledger.simAt;
  world.statsDay = ledger.statsDay;
  world.activity = ledger.activity.map((a) => ({ ...a }));
  return applySeasonSimStats(world, Math.max(1, Math.floor(seasonDay) || 1), now);
}
