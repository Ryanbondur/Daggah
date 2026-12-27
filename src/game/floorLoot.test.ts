import { describe, expect, it } from 'vitest';
import { ACTS } from '../data/acts';
import { rollItem, starterGear } from '../data/gear';
import type { Item } from '../data/types';
import { pickBestFloorDrop } from './floorLoot';
import { Game } from './game';
import { mulberry32 } from './rng';
import type { Storage } from './state';

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

function piece(opts: {
  id: string;
  rarity: Item['rarity'];
  slot: Item['slot'];
  gearLevel?: number;
  stats?: Item['stats'];
}): Item {
  const base = rollItem(mulberry32(opts.id.length + 3), {
    gearLevel: opts.gearLevel ?? 4,
    rarity: opts.rarity,
    slot: opts.slot,
    heroClass: 'Warrior',
  });
  return {
    ...base,
    id: opts.id,
    rarity: opts.rarity,
    stats: opts.stats ?? base.stats,
  };
}

describe('pickBestFloorDrop', () => {
  const gear = starterGear('Warrior');
  const ctx = { level: 10, gear, heroClass: 'Warrior' as const };

  it('returns null for an empty lot', () => {
    expect(pickBestFloorDrop([], ctx)).toBeNull();
  });

  it('prefers an upgrade over a higher-rarity non-upgrade', () => {
    const upgrade = piece({
      id: 'up',
      rarity: 'rare',
      slot: 'chest',
      stats: { atk: 0, def: 80, hp: 400, critRate: 0, critDmg: 0, skillPower: 0, haste: 0, energyRegen: 0 },
    });
    const shinyJunk = piece({
      id: 'junk',
      rarity: 'legendary',
      slot: 'ring',
      stats: { atk: 0, def: 0, hp: 1, critRate: 0, critDmg: 0, skillPower: 0, haste: 0, energyRegen: 0 },
    });
    expect(pickBestFloorDrop([shinyJunk, upgrade], ctx)?.id).toBe('up');
  });

  it('breaks upgrade ties by rarity, then item power', () => {
    const rare = piece({
      id: 'rare',
      rarity: 'rare',
      slot: 'helmet',
      stats: { atk: 0, def: 40, hp: 200, critRate: 0, critDmg: 0, skillPower: 0, haste: 0, energyRegen: 0 },
    });
    const epicWeak = piece({
      id: 'epic-weak',
      rarity: 'epic',
      slot: 'gloves',
      stats: { atk: 0, def: 20, hp: 90, critRate: 0, critDmg: 0, skillPower: 0, haste: 0, energyRegen: 0 },
    });
    const epicStrong = piece({
      id: 'epic-strong',
      rarity: 'epic',
      slot: 'boots',
      stats: { atk: 0, def: 55, hp: 260, critRate: 0, critDmg: 0, skillPower: 0, haste: 0, energyRegen: 0 },
    });
    expect(pickBestFloorDrop([rare, epicWeak], ctx)?.id).toBe('epic-weak');
    expect(pickBestFloorDrop([epicWeak, epicStrong], ctx)?.id).toBe('epic-strong');
  });
});

describe('Game floor drop presentation', () => {
  function gearedWarrior(seed = 21): Game {
    const rng = mulberry32(seed);
    const game = new Game(memoryStorage(), rng);
    game.pickClass('Warrior');
    game.save.level = 10;
    game.save.settings.speed = 2;
    game.save.settings.autoSalvageRarityMax = null;
    game.save.settings.autoSalvageWorse = false;
    game.devUnlockThroughAct(1);
    return game;
  }

  it('shows the best dungeon floor drop and clears it when the run ends or the player leaves', () => {
    const game = gearedWarrior();
    const dungeon = ACTS[0]!.dungeon!;
    expect(game.startDungeon(dungeon.id)).toBe(true);
    expect(game.floorDrop).toBeNull();

    let sawDrop = false;
    for (let i = 0; i < 4000; i++) {
      game.tick(0.25);
      if (game.floorDrop) {
        sawDrop = true;
        break;
      }
      if (!game.battle) break;
    }
    expect(sawDrop).toBe(true);
    expect(game.floorDrop).not.toBeNull();
    const shown = game.floorDrop!;
    expect(game.mode).toBe('dungeon');

    game.retreat();
    expect(game.floorDrop).toBeNull();
    expect(game.mode).toBe('camp');
    expect(shown.id).toBeTruthy();
  });

  it('clears the dungeon floor drop when the run finishes', () => {
    const game = gearedWarrior(33);
    const dungeon = ACTS[0]!.dungeon!;
    expect(game.startDungeon(dungeon.id)).toBe(true);
    for (let i = 0; i < 8000 && game.battle; i++) game.tick(0.25);
    expect(game.battle).toBeNull();
    expect(game.mode).toBe('camp');
    expect(game.floorDrop).toBeNull();
  });

  it('shows a stage drop on the floor while the fight is live and hides it after resolve or run end', () => {
    const game = gearedWarrior(44);
    game.save.settings.repeatStage = true;
    game.startBattle();
    let drop: Item | null = null;
    for (let i = 0; i < 8000; i++) {
      game.tick(0.25);
      if (game.floorDrop) {
        drop = game.floorDrop;
        break;
      }
    }
    expect(drop).not.toBeNull();
    expect(game.mode).toBe('stage');
    expect(game.save.pending.some((i) => i.id === drop!.id)).toBe(true);
    game.salvage(drop!);
    expect(game.save.pending.some((i) => i.id === drop!.id)).toBe(false);
    expect(game.floorDrop?.id === drop!.id).toBe(false);
  });

  it('bags a clicked dungeon floor drop without queuing the compare popup', () => {
    const game = gearedWarrior(21);
    const dungeon = ACTS[0]!.dungeon!;
    expect(game.startDungeon(dungeon.id)).toBe(true);

    let drop: Item | null = null;
    for (let i = 0; i < 4000; i++) {
      game.tick(0.25);
      if (game.floorDrop) {
        drop = game.floorDrop;
        break;
      }
      if (!game.battle) break;
    }
    expect(drop).not.toBeNull();
    expect(game.save.pending.some((i) => i.id === drop!.id)).toBe(false);

    expect(game.pickupFloorDrop()).toBe(true);
    expect(game.save.bag.some((i) => i.id === drop!.id)).toBe(true);
    expect(game.save.pending.some((i) => i.id === drop!.id)).toBe(false);
    expect(game.floorDrop?.id === drop!.id).toBe(false);

    let resultLoot: Item[] | null = null;
    game.on((e) => {
      if (e.t === 'result' && e.result.kind === 'dungeon') resultLoot = e.result.loot;
    });
    for (let i = 0; i < 8000 && game.battle; i++) game.tick(0.25);
    expect(game.battle).toBeNull();
    expect(resultLoot).not.toBeNull();
    expect(resultLoot!.some((i) => i.id === drop!.id)).toBe(false);
    expect(game.save.bag.some((i) => i.id === drop!.id)).toBe(true);
    expect(game.save.pending.some((i) => i.id === drop!.id)).toBe(false);
  });

  it('bags a clicked stage floor drop and leaves it out of pending', () => {
    const game = gearedWarrior(44);
    game.save.settings.repeatStage = true;
    game.startBattle();
    let drop: Item | null = null;
    for (let i = 0; i < 8000; i++) {
      game.tick(0.25);
      if (game.floorDrop) {
        drop = game.floorDrop;
        break;
      }
    }
    expect(drop).not.toBeNull();
    expect(game.save.pending.some((i) => i.id === drop!.id)).toBe(true);
    expect(game.pickupFloorDrop()).toBe(true);
    expect(game.save.bag.some((i) => i.id === drop!.id)).toBe(true);
    expect(game.save.pending.some((i) => i.id === drop!.id)).toBe(false);
    expect(game.floorDrop?.id === drop!.id).toBe(false);
  });
});
