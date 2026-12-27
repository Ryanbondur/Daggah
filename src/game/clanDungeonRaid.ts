import { CLAN_DUNGEON_RAID_DEF, type DungeonDef } from '../data/acts';
import type { Item } from '../data/types';
import type { Rng } from './rng';

/** Calendar-day cap. Same `dayKey` clock as clan tokens. */
export const CLAN_DUNGEON_RAID_DAY_CAP = 1;

/** Same key cost as Nightscar Apex. */
export const CLAN_DUNGEON_RAID_KEY_COST = 4;

/** Unlock: Act 10 cleared (`stagesCleared >= 50`), same as weekly Clan Raid. */
export const CLAN_DUNGEON_RAID_STAGE_FLOOR = 50;

/** Inclusive keep floor on a 1–100 roll. 51–100 keep; 1–50 lose. */
export const CLAN_DUNGEON_KEEP_MIN = 51;

export const CLAN_DUNGEON_RAID_DUNGEON: DungeonDef = CLAN_DUNGEON_RAID_DEF;

/**
 * Party of 4 vs Nightscar floors. Mild HP bump so four allies do not melt
 * Apex-tuned packs; Epic kits still clear, Legendary is faster.
 */
export const CLAN_DUNGEON_ENEMY_HP_MUL = 1.9;
export const CLAN_DUNGEON_ENEMY_ATK_MUL = 1.12;
export const CLAN_DUNGEON_BOSS_HP_MUL = 1.35;
export const CLAN_DUNGEON_BOSS_ATK_MUL = 1.2;
export const CLAN_DUNGEON_ALLY_SWING_MUL = 0.78;

export function isClanDungeonRaidDungeon(d: Pick<DungeonDef, 'id'>): boolean {
  return d.id === CLAN_DUNGEON_RAID_DEF.id;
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
