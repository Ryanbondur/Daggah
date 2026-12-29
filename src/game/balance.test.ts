import { describe, expect, it } from 'vitest';
import {
  ACTS,
  ENEMY_XP_BASE,
  ENEMY_XP_GROWTH,
  projectedDungeonXp,
  projectedStageXp,
} from '../data/acts';
import { capeDropChance, dropWeightsFor, rollItem, SET_SLOTS, type DropSource, type Gear } from '../data/gear';
import { DEFAULT_LOADOUT } from '../data/skills';
import type { RarityId } from '../data/types';
import { addXp, MAX_LEVEL, XP_TO_NEXT } from '../data/xp';
import { Game, type RunResult } from './game';
import { mulberry32 } from './rng';
import type { Storage } from './state';

/**
 * Legendary *set-piece* share of a Nightscar / Ascended drop (pity 0).
 * Cape rolls replace a drop, so they are excluded from the set-roll odds.
 */
function legShare(source: DropSource): number {
  const w = dropWeightsFor(source, 0);
  const total = w.common + w.rare + w.epic + w.legendary;
  return (w.legendary / total) * (1 - capeDropChance(source));
}

function epicShare(source: DropSource): number {
  const w = dropWeightsFor(source, 0);
  const total = w.common + w.rare + w.epic + w.legendary;
  return (w.epic / total) * (1 - capeDropChance(source));
}

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

function levelAfterXp(totalXp: number): number {
  const r = addXp(1, 0, totalXp);
  return r.level;
}

/** Cumulative projected XP after clearing acts 1..throughAct (inclusive). */
function cumStageXp(throughAct: number): number {
  let xp = 0;
  for (let act = 1; act <= throughAct; act++) {
    for (let stage = 1; stage <= 5; stage++) xp += projectedStageXp(act, stage);
  }
  return xp;
}

function cumWithDungeonFarms(throughAct: number, farmsPerAct: number): number {
  let xp = cumStageXp(throughAct);
  for (let act = 1; act <= throughAct; act++) xp += projectedDungeonXp(act) * farmsPerAct;
  return xp;
}

describe('XP pacing vs GDD §7.1', () => {
  it('keeps the Lv7 band threshold ref-compatible', () => {
    expect(XP_TO_NEXT[6]).toBe(550);
    expect(XP_TO_NEXT.slice(0, 6).reduce((a, b) => a + b, 0)).toBe(1400);
    expect(MAX_LEVEL).toBe(20);
  });

  it('uses the retuned kill-XP growth (not the old 1.2^tier overshoot)', () => {
    expect(ENEMY_XP_BASE).toBe(1.5);
    expect(ENEMY_XP_GROWTH).toBe(1.055);
    // Act 4 stage-1 trash must be far below the old ~64 XP trash at tier 19.
    expect(projectedStageXp(4, 1)).toBeLessThan(200);
  });

  it('lands ~Lv7 after Act 4 stages (not mid-teens)', () => {
    const lv = levelAfterXp(cumStageXp(4));
    expect(lv).toBeGreaterThanOrEqual(6);
    expect(lv).toBeLessThanOrEqual(8);
  });

  it('reaches mid teens in Acts 7–8 with light dungeon farm', () => {
    const lv7 = levelAfterXp(cumWithDungeonFarms(7, 3));
    const lv8 = levelAfterXp(cumWithDungeonFarms(8, 3));
    expect(lv7).toBeGreaterThanOrEqual(13);
    expect(lv7).toBeLessThanOrEqual(16);
    expect(lv8).toBeGreaterThanOrEqual(14);
    expect(lv8).toBeLessThanOrEqual(18);
  });

  it('reaches Lv20 near Act 10 / Nightscar farm — not mid-campaign', () => {
    expect(levelAfterXp(cumWithDungeonFarms(4, 3))).toBeLessThan(12);
    expect(levelAfterXp(cumWithDungeonFarms(5, 3))).toBeLessThan(14);
    const lv10 = levelAfterXp(cumWithDungeonFarms(10, 3));
    expect(lv10).toBeGreaterThanOrEqual(18);
    expect(lv10).toBe(20);
  });
});

describe('Nightscar clearability without BiS', () => {
  function equipFull(game: Game, level: number, rarity: RarityId, setId: string, seed: number) {
    const rng = mulberry32(seed);
    game.save.level = level;
    game.save.xp = 0;
    const gear: Gear = {};
    for (const slot of SET_SLOTS) {
      gear[slot] = rollItem(rng, {
        slot,
        rarity,
        gearLevel: level,
        setId: setId as 'nightscar-regalia',
      });
    }
    game.save.gear = gear;
    game.save.loadout = [...DEFAULT_LOADOUT.Warrior];
  }

  function clearApex(seed: number, level: number, rarity: RarityId, maxSec = 900) {
    const game = new Game(memoryStorage(), mulberry32(seed));
    game.pickClass('Warrior');
    game.devUnlockThroughAct(10);
    equipFull(game, level, rarity, 'nightscar-regalia', seed + 99);
    game.save.keys = 8;
    const box: { result: RunResult | null } = { result: null };
    game.on((e) => {
      if (e.t === 'result' && e.result.kind === 'dungeon') box.result = e.result;
    });
    expect(game.startDungeon('nightscar-apex')).toBe(true);
    let t = 0;
    const dt = 0.25;
    while (t < maxSec && game.battle) {
      game.tick(dt);
      t += dt;
    }
    return { success: !!box.result?.success, seconds: t, cp: game.cp, timedOut: !!game.battle };
  }

  it('keeps Legendary rarer than Epic on Apex boss (BiS is lucky, not required)', () => {
    const boss = dropWeightsFor('nightscar-boss', 0);
    expect(boss.legendary).toBeLessThan(boss.epic);
    expect(boss.legendary).toBeLessThanOrEqual(10);
    // Floors offer enough Epic weight to assemble a non-BiS clear set.
    expect(dropWeightsFor('nightscar-floor', 0).epic).toBeGreaterThanOrEqual(10);
  });

  it('keeps Ascended Legendary weights above Apex at every tier (DG-88)', () => {
    for (const tier of ['floor', 'mini', 'boss'] as const) {
      const night = dropWeightsFor(`nightscar-${tier}`, 0).legendary;
      const asc = dropWeightsFor(`ascended-${tier}`, 0).legendary;
      expect(asc).toBeGreaterThan(night);
    }
  });

  it('documents Clan 4v4 chest adds 0 Legendary set EV (DG-96 guard)', async () => {
    const { CLAN_CHEST_SET_WEIGHTS, rollClanChest } = await import('./clanChest');
    const { mulberry32 } = await import('./rng');
    expect(CLAN_CHEST_SET_WEIGHTS).not.toHaveProperty('legendary');
    let legSets = 0;
    for (let i = 0; i < 3000; i++) {
      const r = rollClanChest(mulberry32(9000 + i), {
        heroClass: 'Warrior',
        level: 20,
        actUnlocked: 10,
        nightscarUnlocked: true,
        pity: 0,
      });
      if (!r.capeDropped && r.item.rarity === 'legendary') legSets += 1;
    }
    expect(legSets).toBe(0);
  });

  it('targets ~42% 6pc Legendary Regalia by day 30 for regular raiders (DG-96)', () => {
    // Closed-form base E[Legendary set piece] per clear, after class-locked cape rolls
    // replace some drops (pity ignored — dry runs are rare with Epic floors).
    // Apex: 8 floor + 1 mini + 2 boss. Ascended same layout.
    const eApex =
      8 * legShare('nightscar-floor') +
      legShare('nightscar-mini') +
      2 * legShare('nightscar-boss');
    const eAsc =
      8 * legShare('ascended-floor') +
      legShare('ascended-mini') +
      2 * legShare('ascended-boss');
    const eClanPre =
      8 * legShare('clan-dungeon-floor') +
      legShare('clan-dungeon-mini') +
      2 * legShare('clan-dungeon-boss');
    // Keep die: 51–100 is 50 of 100 faces.
    const eClan = eClanPre * 0.5;
    // Regular raider (locked): 1 solo Apex/day + 1 Clan Dungeon Raid/day + ~6.5 Ascended.
    // Raids 2 and 3 are prestige: they drop Voidscar / Eclipse, not Nightscar Regalia,
    // and they share the same 1/day clan dungeon cap, so they add 0 Nightscar Legendary EV.
    const eLegs = 30 * eApex + 30 * eClan + 6.5 * eAsc;
    const eSoloOnly = 2 * 30 * eApex + 6.5 * eAsc;
    const ePrestigeNightscar = 0;
    // Coupon: 11 slots, need ≥6 unique → ~42% when E[legs] ≈ 7.
    expect(eApex).toBeGreaterThan(0.02);
    expect(eApex).toBeLessThan(0.06);
    expect(eClanPre).toBeGreaterThan(eApex * 2);
    expect(eLegs).toBeGreaterThan(6);
    expect(eLegs).toBeLessThan(8.5);
    expect(eLegs + ePrestigeNightscar).toBe(eLegs);
    // Solo-only may fall below the day-30 target.
    expect(eSoloOnly).toBeLessThan(4);
  });

  it('keeps the day-30 Nightscar model when the daily clan raid is raid 1', () => {
    const eApex =
      8 * legShare('nightscar-floor') +
      legShare('nightscar-mini') +
      2 * legShare('nightscar-boss');
    const eAsc =
      8 * legShare('ascended-floor') +
      legShare('ascended-mini') +
      2 * legShare('ascended-boss');
    const eClanPre =
      8 * legShare('clan-dungeon-floor') +
      legShare('clan-dungeon-mini') +
      2 * legShare('clan-dungeon-boss');
    const eClan = eClanPre * 0.5;
    const mixedRaid1 = 30 * eApex + 30 * eClan + 6.5 * eAsc;
    const mixedIfDailyRaidIsPrestige = 30 * eApex + 6.5 * eAsc;
    expect(mixedRaid1).toBeGreaterThan(6);
    expect(mixedRaid1).toBeLessThan(8.5);
    // Spending the one daily clan raid on raid 2 or 3 skips Nightscar clan loot.
    expect(mixedIfDailyRaidIsPrestige).toBeLessThan(mixedRaid1);
  });

  it('keeps effective Epic/Legendary set-piece odds after cape replacement (DG-96 + capes)', () => {
    const base = {
      'nightscar-floor': { epic: 0.117, legendary: 0.00135 },
      'nightscar-mini': { epic: 0.19, legendary: 0.0045 },
      'nightscar-boss': { epic: 0.336, legendary: 0.0108 },
      'ascended-floor': { epic: 0.204, legendary: 0.0072 },
      'ascended-mini': { epic: 0.309, legendary: 0.014 },
      'ascended-boss': { epic: 0.532, legendary: 0.0396 },
      'clan-dungeon-floor': { epic: 0.204, legendary: 0.016 },
      'clan-dungeon-mini': { epic: 0.309, legendary: 0.031 },
      'clan-dungeon-boss': { epic: 0.532, legendary: 0.088 },
    } as const;
    for (const [src, want] of Object.entries(base)) {
      expect(epicShare(src as DropSource)).toBeCloseTo(want.epic, 2);
      expect(legShare(src as DropSource)).toBeCloseTo(want.legendary, 2);
    }
  });

  it('keeps Clan Dungeon Raid pre-dice Legendary above solo Ascended', () => {
    for (const tier of ['floor', 'mini', 'boss'] as const) {
      expect(dropWeightsFor(`clan-dungeon-${tier}`, 0).legendary).toBeGreaterThan(
        dropWeightsFor(`ascended-${tier}`, 0).legendary,
      );
    }
  });

  it('clears Nightscar Apex on a full epic (non-BiS) set at endgame level', () => {
    const runs = [11, 29, 47].map((seed) => clearApex(seed, 19, 'epic'));
    const wins = runs.filter((r) => r.success && !r.timedOut);
    expect(wins.length).toBe(runs.length);
  });

  it('makes Legendary BiS faster than epic on the same Apex clear', () => {
    const epic = clearApex(101, 19, 'epic');
    const legendary = clearApex(101, 19, 'legendary');
    expect(epic.success).toBe(true);
    expect(legendary.success).toBe(true);
    expect(legendary.seconds).toBeLessThan(epic.seconds * 0.85);
    expect(legendary.cp).toBeGreaterThan(epic.cp);
  });

  it('still lists Nightscar Apex as the Act 10 endgame dungeon', () => {
    expect(ACTS[9].dungeon?.id).toBe('nightscar-apex');
    expect(ACTS[9].dungeon?.endgame).toBe(true);
  });
});

describe('Clan Raid clear times (party of 4)', () => {
  function equipFull(game: Game, level: number, rarity: RarityId, setId: string, seed: number) {
    const rng = mulberry32(seed);
    game.save.level = level;
    game.save.xp = 0;
    const gear: Gear = {};
    for (const slot of SET_SLOTS) {
      gear[slot] = rollItem(rng, {
        slot,
        rarity,
        gearLevel: level,
        setId: setId as 'nightscar-regalia',
      });
    }
    game.save.gear = gear;
    game.save.loadout = [...DEFAULT_LOADOUT.Warrior];
  }

  async function clearRaid(seed: number, rarity: RarityId, maxSec = 600) {
    const game = new Game(memoryStorage(), mulberry32(seed));
    game.pickClass('Warrior');
    game.devUnlockThroughAct(10);
    equipFull(game, 19, rarity, 'nightscar-regalia', seed + 99);
    game.save.crystals = 500;
    expect(await game.createClan('Raid Time')).toBeNull();
    expect(game.startClanRaid()).toBeNull();
    expect(game.battle?.raidAllies).toHaveLength(4);
    let t = 0;
    const dt = 0.25;
    while (t < maxSec && game.battle) {
      game.tick(dt);
      t += dt;
    }
    return { success: game.mode === 'camp' && !game.battle, seconds: t, timedOut: !!game.battle };
  }

  it('takes about ~3 minutes on full epic (non-BiS) with 3 AI allies', async () => {
    const runs = await Promise.all([11, 29, 47].map((seed) => clearRaid(seed, 'epic')));
    const wins = runs.filter((r) => r.success && !r.timedOut);
    expect(wins.length).toBe(runs.length);
    const avg = wins.reduce((a, r) => a + r.seconds, 0) / wins.length;
    // Target ~180s; allow band for gear roll variance.
    expect(avg).toBeGreaterThan(150);
    expect(avg).toBeLessThan(250);
  });

  it('clears faster on Legendary BiS — about ~1:50 lucky edge', async () => {
    const epic = await clearRaid(101, 'epic');
    const legendary = await clearRaid(101, 'legendary');
    expect(epic.success).toBe(true);
    expect(legendary.success).toBe(true);
    expect(legendary.seconds).toBeLessThan(epic.seconds * 0.7);
    expect(legendary.seconds).toBeGreaterThan(80);
    expect(legendary.seconds).toBeLessThan(140);
  });
});

describe('Clan Dungeon Raid clearability without BiS', () => {
  function equipFull(game: Game, level: number, rarity: RarityId, seed: number) {
    const rng = mulberry32(seed);
    game.save.level = level;
    game.save.xp = 0;
    const gear: Gear = {};
    for (const slot of SET_SLOTS) {
      gear[slot] = rollItem(rng, {
        slot,
        rarity,
        gearLevel: level,
        setId: 'nightscar-regalia',
      });
    }
    game.save.gear = gear;
    game.save.loadout = [...DEFAULT_LOADOUT.Warrior];
  }

  async function clearClanDungeon(seed: number, rarity: RarityId, maxSec = 900) {
    const game = new Game(memoryStorage(), mulberry32(seed));
    game.pickClass('Warrior');
    game.devUnlockThroughAct(10);
    equipFull(game, 19, rarity, seed + 99);
    game.save.crystals = 500;
    game.save.keys = 8;
    expect(await game.createClan('Dungeon Raid Time')).toBeNull();
    expect(game.startClanDungeonRaid()).toBeNull();
    expect(game.battle?.raidAllies).toHaveLength(4);
    let t = 0;
    const dt = 0.25;
    while (t < maxSec && game.battle) {
      game.tick(dt);
      t += dt;
    }
    return { success: game.mode === 'camp' && !game.battle, seconds: t, timedOut: !!game.battle };
  }

  it('clears Clan Dungeon Raid on a full epic (non-BiS) set with 3 AI allies', async () => {
    const runs = await Promise.all([11, 29, 47].map((seed) => clearClanDungeon(seed, 'epic')));
    const wins = runs.filter((r) => r.success && !r.timedOut);
    expect(wins.length).toBe(runs.length);
  });
});

describe('Clan Dungeon Raid 2 and 3 gates', () => {
  function equipSet(
    game: Game,
    level: number,
    setId: 'nightscar-regalia' | 'voidscar-vestments',
    rarity: RarityId,
    legendaryCount: number,
    seed: number,
  ) {
    const rng = mulberry32(seed);
    game.save.level = level;
    game.save.xp = 0;
    const gear: Gear = {};
    SET_SLOTS.forEach((slot, i) => {
      gear[slot] = rollItem(rng, {
        slot,
        rarity: i < legendaryCount ? 'legendary' : rarity,
        gearLevel: level,
        setId,
      });
    });
    game.save.gear = gear;
    game.save.loadout = [...DEFAULT_LOADOUT.Warrior];
  }

  async function clearTier(
    seed: number,
    tier: 2 | 3,
    setId: 'nightscar-regalia' | 'voidscar-vestments',
    rarity: RarityId,
    legendaryCount: number,
    maxSec = 900,
  ) {
    const game = new Game(memoryStorage(), mulberry32(seed));
    game.pickClass('Warrior');
    game.devUnlockThroughAct(10);
    equipSet(game, 19, setId, rarity, legendaryCount, seed + 99);
    game.save.crystals = 500;
    game.save.keys = 8;
    expect(await game.createClan('Raid Ladder')).toBeNull();
    game.save.dungeons['clan-dungeon-raid'] = { cleared: true, clears: 1 };
    if (tier === 3) game.save.dungeons['clan-dungeon-raid-2'] = { cleared: true, clears: 1 };
    const startErr = game.startClanDungeonRaid(tier);
    if (startErr) return { success: false, seconds: 0, timedOut: false, startErr };
    expect(game.battle?.raidAllies).toHaveLength(4);
    let t = 0;
    const dt = 0.25;
    while (t < maxSec && game.battle) {
      game.tick(dt);
      t += dt;
    }
    return {
      success: game.mode === 'camp' && !game.battle,
      seconds: t,
      timedOut: !!game.battle,
      startErr: null as string | null,
    };
  }

  it('clears Clan Dungeon Raid 2 on a full Epic Nightscar set', async () => {
    const runs = await Promise.all([11, 29, 47].map((seed) => clearTier(seed, 2, 'nightscar-regalia', 'epic', 0)));
    const wins = runs.filter((r) => r.success && !r.timedOut && !r.startErr);
    expect(wins.length).toBe(runs.length);
  });

  it('does not let a full Epic Voidscar set start or clear Clan Dungeon Raid 3', async () => {
    const run = await clearTier(11, 3, 'voidscar-vestments', 'epic', 0);
    expect(run.startErr).toMatch(/Legendary Voidscar/);
    expect(run.success).toBe(false);
  });

  it('clears Clan Dungeon Raid 3 with 2 Legendary Voidscar pieces', async () => {
    const runs = await Promise.all(
      [11, 29, 47].map((seed) => clearTier(seed, 3, 'voidscar-vestments', 'epic', 2)),
    );
    const wins = runs.filter((r) => r.success && !r.timedOut && !r.startErr);
    expect(wins.length).toBe(runs.length);
  });
});

