import { describe, expect, it } from 'vitest';
import { getDungeon } from '../data/acts';
import { baseDropWeights, dropWeightsFor } from '../data/gear';
import {
  CLAN_DUNGEON_KEEP_MIN,
  CLAN_DUNGEON_RAID_DAY_CAP,
  CLAN_DUNGEON_RAID_DUNGEON,
  CLAN_DUNGEON_RAID_KEY_COST,
  applyClanDungeonKeepRolls,
  isClanDungeonRaidDungeon,
  keepOnDie,
  rollKeepDie,
} from './clanDungeonRaid';
import { Game } from './game';
import { mulberry32 } from './rng';
import type { Item } from '../data/types';

async function raidReadyGame(seed = 7): Promise<Game> {
  const game = new Game(undefined, mulberry32(seed));
  game.save.classPicked = true;
  game.save.level = 20;
  game.save.stagesCleared = 50;
  game.save.keys = 8;
  game.save.crystals = 500;
  expect(await game.createClan('Dungeon Raid Test')).toBeNull();
  return game;
}

function dummyItem(id: string): Item {
  return {
    id,
    name: id,
    slot: 'ring',
    rarity: 'rare',
    gearLevel: 20,
    stats: { atk: 1 },
    icon: 'a',
  };
}

describe('clanDungeonRaid helpers', () => {
  it('resolves the clan dungeon raid def', () => {
    expect(isClanDungeonRaidDungeon(CLAN_DUNGEON_RAID_DUNGEON)).toBe(true);
    expect(getDungeon('clan-dungeon-raid').floors).toBe(10);
    expect(getDungeon('clan-dungeon-raid').sets).toContain('nightscar-regalia');
  });

  it('rolls 1–100 and keeps 51+', () => {
    expect(keepOnDie(50)).toBe(false);
    expect(keepOnDie(51)).toBe(true);
    expect(CLAN_DUNGEON_KEEP_MIN).toBe(51);
    const rng = mulberry32(99);
    for (let i = 0; i < 200; i++) {
      const n = rollKeepDie(rng);
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(100);
    }
  });

  it('destroys lost items and keeps 51+', () => {
    const rng = mulberry32(3);
    const loot = [dummyItem('a'), dummyItem('b'), dummyItem('c'), dummyItem('d')];
    const rolls = applyClanDungeonKeepRolls(rng, loot);
    expect(rolls).toHaveLength(4);
    for (const row of rolls) {
      expect(row.kept).toBe(row.roll >= 51);
    }
  });

  it('uses the pre-nerf Ascended tables before the keep die', () => {
    expect(baseDropWeights('clan-dungeon-boss').legendary).toBeCloseTo(10.73, 5);
    expect(baseDropWeights('ascended-boss').legendary).toBeCloseTo(10.73 * 0.45, 5);
    expect(dropWeightsFor('nightscar-floor', 0).epic).toBeCloseTo(12.7, 5);
    expect(dropWeightsFor('nightscar-floor', 0).legendary).toBeCloseTo(0.33 * 0.45, 5);
  });
});

describe('Clan Dungeon Raid flow', () => {
  it('requires clan + Act 10 clear', async () => {
    const game = new Game(undefined, mulberry32(3));
    game.save.classPicked = true;
    game.save.crystals = 500;
    game.save.keys = 8;
    expect(game.startClanDungeonRaid()).toMatch(/clan/i);
    expect(await game.createClan('Early')).toBeNull();
    game.save.stagesCleared = 20;
    expect(game.startClanDungeonRaid()).toMatch(/Nightscar|Act 10/i);
  });

  it('starts a 10-floor party run and spends 4 keys', async () => {
    const game = await raidReadyGame();
    expect(game.clanDungeonRaidsLeft()).toBe(CLAN_DUNGEON_RAID_DAY_CAP);
    expect(game.startClanDungeonRaid()).toBeNull();
    expect(game.mode).toBe('dungeon');
    expect(game.battle?.run.nodes).toHaveLength(10);
    expect(game.battle?.raidAllies).toHaveLength(4);
    expect(game.battle?.raidAllies.filter((a) => a.isPlayer)).toHaveLength(1);
    expect(game.save.keys).toBe(8 - CLAN_DUNGEON_RAID_KEY_COST);
    expect(game.clanDungeonRaidsLeft()).toBe(0);
  });

  it('blocks a second raid the same day', async () => {
    const game = await raidReadyGame();
    expect(game.startClanDungeonRaid()).toBeNull();
    game.retreat();
    game.save.keys = 8;
    expect(game.startClanDungeonRaid()).toMatch(/today|1\/day/i);
  });

  it('does not spend weekly Clan Raid attempts or Clan chest caps', async () => {
    const game = await raidReadyGame();
    const weekly = game.clanRaidAttemptsLeft();
    const chests = game.save.clanChestsToday;
    expect(game.startClanDungeonRaid()).toBeNull();
    expect(game.clanRaidAttemptsLeft()).toBe(weekly);
    expect(game.save.clanChestsToday).toBe(chests);
  });

  it('rolls keep dice on clear and never Sweep', async () => {
    const game = await raidReadyGame(11);
    expect(game.sweepDungeon('clan-dungeon-raid')).toBe(false);
    expect(game.startClanDungeonRaid()).toBeNull();
    let resultLoot: unknown = null;
    let rolls: { roll: number; kept: boolean }[] | undefined;
    game.on((e) => {
      if (e.t === 'result' && e.result.kind === 'dungeon') {
        resultLoot = e.result.loot;
        rolls = e.result.lootRolls;
      }
    });
    for (let i = 0; i < 20000 && game.mode === 'dungeon'; i++) {
      const b = game.battle;
      if (b) {
        for (const e of b.enemies) {
          e.hp = 0;
          e.dead = true;
        }
      }
      game.tick(0.05);
    }
    expect(game.mode).toBe('camp');
    expect(rolls?.length).toBe(11);
    expect(rolls?.every((r) => r.roll >= 1 && r.roll <= 100)).toBe(true);
    const kept = rolls?.filter((r) => r.kept).length ?? -1;
    expect((resultLoot as unknown[]).length).toBe(kept);
  });
});
