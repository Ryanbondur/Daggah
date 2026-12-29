import {
  CLAN_DUNGEON_RAID_2_DEF,
  CLAN_DUNGEON_RAID_3_DEF,
  CLAN_DUNGEON_RAID_DEF,
  type DungeonDef,
} from '../data/acts';
import { SET_SLOTS, type Gear } from '../data/gear';
import type { Item, SetId } from '../data/types';
import type { Rng } from './rng';

/** Calendar-day cap. Same `dayKey` clock as clan tokens. One raid of any unlocked tier. */
export const CLAN_DUNGEON_RAID_DAY_CAP = 1;

/** Same key cost as Nightscar Apex. */
export const CLAN_DUNGEON_RAID_KEY_COST = 4;

/** Unlock: Act 10 cleared (`stagesCleared >= 50`), same as weekly Clan Raid. */
export const CLAN_DUNGEON_RAID_STAGE_FLOOR = 50;

/** Inclusive keep floor on a 1–100 roll. 51–100 keep; 1–50 lose. */
export const CLAN_DUNGEON_KEEP_MIN = 51;

/** Raid 3 clear gate: equipped Legendary Voidscar Vestments pieces. */
export const RAID3_LEGENDARY_GATE = 2;

export const RAID1_SET_ID: SetId = 'nightscar-regalia';
export const RAID2_SET_ID: SetId = 'voidscar-vestments';
export const RAID3_SET_ID: SetId = 'eclipse-regalia';

export type ClanDungeonRaidTier = 1 | 2 | 3;

export const CLAN_DUNGEON_RAID_TIERS: readonly ClanDungeonRaidTier[] = [1, 2, 3];

export const CLAN_DUNGEON_RAID_DUNGEON: DungeonDef = CLAN_DUNGEON_RAID_DEF;
export const CLAN_DUNGEON_RAID_2_DUNGEON: DungeonDef = CLAN_DUNGEON_RAID_2_DEF;
export const CLAN_DUNGEON_RAID_3_DUNGEON: DungeonDef = CLAN_DUNGEON_RAID_3_DEF;

export interface ClanDungeonRaidTierDef {
  tier: ClanDungeonRaidTier;
  dungeon: DungeonDef;
  setId: SetId;
  enemyHpMul: number;
  enemyAtkMul: number;
  bossHpMul: number;
  bossAtkMul: number;
  allySwingMul: number;
}

/**
 * Party of 4 vs Nightscar floors. Mild HP bump so four allies do not melt
 * Apex-tuned packs; Epic kits still clear, Legendary is faster.
 */
export const CLAN_DUNGEON_ENEMY_HP_MUL = 1.9;
export const CLAN_DUNGEON_ENEMY_ATK_MUL = 1.12;
export const CLAN_DUNGEON_BOSS_HP_MUL = 1.35;
export const CLAN_DUNGEON_BOSS_ATK_MUL = 1.2;
export const CLAN_DUNGEON_ALLY_SWING_MUL = 0.78;

/** Raid 2: harder than raid 1; full Epic Nightscar still clears. */
export const CLAN_DUNGEON_2_ENEMY_HP_MUL = 2.25;
export const CLAN_DUNGEON_2_ENEMY_ATK_MUL = 1.18;
export const CLAN_DUNGEON_2_BOSS_HP_MUL = 1.48;
export const CLAN_DUNGEON_2_BOSS_ATK_MUL = 1.28;

/** Raid 3: hardest. Epic Voidscar alone is not the clear kit. */
export const CLAN_DUNGEON_3_ENEMY_HP_MUL = 3.15;
export const CLAN_DUNGEON_3_ENEMY_ATK_MUL = 1.32;
export const CLAN_DUNGEON_3_BOSS_HP_MUL = 1.72;
export const CLAN_DUNGEON_3_BOSS_ATK_MUL = 1.42;

export const CLAN_DUNGEON_RAID_TIER_DEFS: Record<ClanDungeonRaidTier, ClanDungeonRaidTierDef> = {
  1: {
    tier: 1,
    dungeon: CLAN_DUNGEON_RAID_DUNGEON,
    setId: RAID1_SET_ID,
    enemyHpMul: CLAN_DUNGEON_ENEMY_HP_MUL,
    enemyAtkMul: CLAN_DUNGEON_ENEMY_ATK_MUL,
    bossHpMul: CLAN_DUNGEON_BOSS_HP_MUL,
    bossAtkMul: CLAN_DUNGEON_BOSS_ATK_MUL,
    allySwingMul: CLAN_DUNGEON_ALLY_SWING_MUL,
  },
  2: {
    tier: 2,
    dungeon: CLAN_DUNGEON_RAID_2_DUNGEON,
    setId: RAID2_SET_ID,
    enemyHpMul: CLAN_DUNGEON_2_ENEMY_HP_MUL,
    enemyAtkMul: CLAN_DUNGEON_2_ENEMY_ATK_MUL,
    bossHpMul: CLAN_DUNGEON_2_BOSS_HP_MUL,
    bossAtkMul: CLAN_DUNGEON_2_BOSS_ATK_MUL,
    allySwingMul: CLAN_DUNGEON_ALLY_SWING_MUL,
  },
  3: {
    tier: 3,
    dungeon: CLAN_DUNGEON_RAID_3_DUNGEON,
    setId: RAID3_SET_ID,
    enemyHpMul: CLAN_DUNGEON_3_ENEMY_HP_MUL,
    enemyAtkMul: CLAN_DUNGEON_3_ENEMY_ATK_MUL,
    bossHpMul: CLAN_DUNGEON_3_BOSS_HP_MUL,
    bossAtkMul: CLAN_DUNGEON_3_BOSS_ATK_MUL,
    allySwingMul: CLAN_DUNGEON_ALLY_SWING_MUL,
  },
};

export function clanDungeonRaidTierDef(tier: ClanDungeonRaidTier): ClanDungeonRaidTierDef {
  return CLAN_DUNGEON_RAID_TIER_DEFS[tier];
}

export function clanDungeonRaidTierOf(d: Pick<DungeonDef, 'id'>): ClanDungeonRaidTier | null {
  if (d.id === CLAN_DUNGEON_RAID_DEF.id) return 1;
  if (d.id === CLAN_DUNGEON_RAID_2_DEF.id) return 2;
  if (d.id === CLAN_DUNGEON_RAID_3_DEF.id) return 3;
  return null;
}

export function isClanDungeonRaidDungeon(d: Pick<DungeonDef, 'id'>): boolean {
  return clanDungeonRaidTierOf(d) != null;
}

export function parseClanDungeonRaidTier(raw: unknown): ClanDungeonRaidTier {
  const n = Number(raw);
  if (n === 2 || n === 3) return n;
  return 1;
}

/** Equipped Legendary pieces of a set (capes never count). */
export function equippedLegendarySetPieces(gear: Gear, setId: SetId): number {
  let n = 0;
  for (const slot of SET_SLOTS) {
    const it = gear[slot];
    if (it?.setId === setId && it.rarity === 'legendary') n += 1;
  }
  return n;
}

export function raid3LegendaryGateMet(gear: Gear): boolean {
  return equippedLegendarySetPieces(gear, RAID2_SET_ID) >= RAID3_LEGENDARY_GATE;
}

/** Integer 1–100 inclusive. */
export function rollKeepDie(rng: Rng): number {
  return 1 + Math.floor(rng.next() * 100);
}

export function keepOnDie(roll: number): boolean {
  return roll >= CLAN_DUNGEON_KEEP_MIN;
}

export interface ClanDungeonLootRoll {
  item: Item;
  roll: number;
  kept: boolean;
}

/** Roll the keep die for each item. Lost items are destroyed (caller drops them). */
export function applyClanDungeonKeepRolls(rng: Rng, loot: readonly Item[]): ClanDungeonLootRoll[] {
  return loot.map((item) => {
    const roll = rollKeepDie(rng);
    return { item, roll, kept: keepOnDie(roll) };
  });
}

export function keptClanDungeonLoot(rolls: readonly ClanDungeonLootRoll[]): Item[] {
  return rolls.filter((r) => r.kept).map((r) => r.item);
}
