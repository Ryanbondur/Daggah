/**
 * Clan 4v4 scored-win chest — real loot (not cosmetic).
 * See docs/clan-4v4-chest-design.md. Rolls are intended to run server-side;
 * this module is the shared pure table used by the API and unit tests.
 */
import { CLAN_BIS_CAPE_BY_CLASS } from '../data/capes';
import {
  DROP_SET_IDS,
  RARITIES,
  SETS,
  SET_SLOTS,
  SUBSTAT_POOL,
  filterSetsForClass,
  rollCape,
  rollItem,
  substatValue,
} from '../data/gear';
import type { HeroClass, Item, RarityId, SetId } from '../data/types';
import { SEASON_WIN_DAY_CAP } from './clan';
import type { Rng } from './rng';

/** BiS cape chance before pity (1 in 60). */
export const CLAN_CHEST_CAPE_RATE = 1 / 60;

/** Soft pity: after this many dry chests, the next guarantees the BiS cape. */
export const CLAN_CHEST_CAPE_PITY = 90;

/** Bonus substat chance on Rare/Epic set pieces. */
export const CLAN_CHEST_BONUS_SUBSTAT_RATE = 0.35;

/** Daily chest cap (shares scored-win budget). */
export const CLAN_CHEST_DAY_CAP = SEASON_WIN_DAY_CAP;

/** Delay after Clan Victory appears before auto-claim + reel start. */
export const CLAN_CHEST_AUTOROLL_MS = 2000;

/** Set-piece rarity weights — Legendary hard-excluded (DG-96 guard). */
export const CLAN_CHEST_SET_WEIGHTS: Record<Exclude<RarityId, 'legendary'>, number> = {
  common: 42,
  rare: 33,
  epic: 25,
};

const SET_RARITY_ORDER: Array<Exclude<RarityId, 'legendary'>> = ['common', 'rare', 'epic'];

export interface ClanChestCounters {
  clanChestsToday: number;
  clanChestDayKey: string;
  clanCapePity: number;
  clanScoreWinsToday: number;
  clanScoreWinsDayKey: string;
}

export interface ClanChestRollInput {
  heroClass: HeroClass;
  level: number;
  /** Act unlocked for set pool (1–10). */
  actUnlocked: number;
  /** Nightscar Apex unlocked → Regalia pool. */
  nightscarUnlocked: boolean;
  pity: number;
  /** Force cape (soft pity). */
  forceCape?: boolean;
}

export interface ClanChestRollResult {
  item: Item;
  /** True when the BiS cape dropped (resets pity). */
  capeDropped: boolean;
  nextPity: number;
}

/** Highest class-legal drop set at or below actUnlocked; Regalia when Apex unlocked. */
export function clanChestSetId(
  heroClass: HeroClass,
  actUnlocked: number,
  nightscarUnlocked: boolean,
): SetId {
  if (nightscarUnlocked || actUnlocked >= 10) return 'nightscar-regalia';
  const act = Math.max(1, Math.min(10, Math.floor(actUnlocked)));
  const pool = filterSetsForClass(DROP_SET_IDS, heroClass).filter((id) => SETS[id].act <= act);
  if (!pool.length) return 'ember-raider';
  let best = pool[0]!;
  for (const id of pool) {
    if (SETS[id].act > SETS[best].act) best = id;
  }
  return best;
}

export function rollClanChestSetRarity(rng: Rng): Exclude<RarityId, 'legendary'> {
  const total = SET_RARITY_ORDER.reduce((s, r) => s + CLAN_CHEST_SET_WEIGHTS[r], 0);
  let roll = rng.next() * total;
  for (const r of SET_RARITY_ORDER) {
    roll -= CLAN_CHEST_SET_WEIGHTS[r];
    if (roll < 0) return r;
  }
  return 'common';
}

/**
 * Rare/Epic set pieces: 35% chance of +1 substat from SUBSTAT_POOL (no duplicates).
 * Capes and Commons are untouched. Marks warforged when applied.
 */
export function maybeApplyClanChestBonusSubstat(rng: Rng, item: Item): Item {
  if (item.capeId || item.slot === 'cape') return item;
  if (item.rarity !== 'rare' && item.rarity !== 'epic') return item;
  if (rng.next() >= CLAN_CHEST_BONUS_SUBSTAT_RATE) return item;
  const baseSubs = RARITIES[item.rarity].substats;
  const present = SUBSTAT_POOL.filter((k) => item.stats[k] !== undefined);
  if (present.length >= baseSubs + 1) return item;
  const pool = SUBSTAT_POOL.filter((k) => item.stats[k] === undefined);
  if (!pool.length) return item;
  const key = rng.pick(pool);
  const mult = RARITIES[item.rarity].mult;
  return {
    ...item,
    warforged: true,
    stats: { ...item.stats, [key]: substatValue(key, item.gearLevel, mult) },
  };
}

/** Pure chest roll. Caller owns daily-cap / score-win gates. */
export function rollClanChest(rng: Rng, input: ClanChestRollInput): ClanChestRollResult {
  const pity = Math.max(0, Math.floor(input.pity));
  const forceCape = input.forceCape === true || pity >= CLAN_CHEST_CAPE_PITY;
  const wantCape = forceCape || rng.next() < CLAN_CHEST_CAPE_RATE;
  const gl = Math.max(1, Math.min(99, Math.floor(input.level)));

  if (wantCape) {
    const capeId = CLAN_BIS_CAPE_BY_CLASS[input.heroClass];
    const cape = rollCape(rng, {
      gearLevel: gl,
      rarity: 'legendary',
      heroClass: input.heroClass,
      actId: 99,
      capeId,
    });
    if (cape) {
      return { item: cape, capeDropped: true, nextPity: 0 };
    }
  }

  const setId = clanChestSetId(input.heroClass, input.actUnlocked, input.nightscarUnlocked);
  const rarity = rollClanChestSetRarity(rng);
  const slot = rng.pick(SET_SLOTS);
  let item = rollItem(rng, {
    gearLevel: gl,
    rarity,
    slot,
    setId,
    heroClass: input.heroClass,
  });
  item = maybeApplyClanChestBonusSubstat(rng, item);
  return {
    item,
    capeDropped: false,
    nextPity: Math.min(CLAN_CHEST_CAPE_PITY, pity + 1),
  };
}

/**
 * Scored-win gate: same calendar day, chests today below score wins and day cap.
 * Call after refreshing day keys.
 */
export function canClaimClanChest(counters: ClanChestCounters, today: string): boolean {
  if (counters.clanChestDayKey !== today) {
    // Fresh day — eligible if there is at least one scored win today.
    return counters.clanScoreWinsDayKey === today && counters.clanScoreWinsToday > 0;
  }
  if (counters.clanScoreWinsDayKey !== today) return false;
  if (counters.clanChestsToday >= CLAN_CHEST_DAY_CAP) return false;
  return counters.clanChestsToday < counters.clanScoreWinsToday;
}

export function refreshClanChestDay<T extends ClanChestCounters>(counters: T, today: string): T {
  if (counters.clanChestDayKey === today) return counters;
  return { ...counters, clanChestDayKey: today, clanChestsToday: 0 };
}
