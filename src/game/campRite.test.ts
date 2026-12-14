import { describe, expect, it } from 'vitest';
import { ACTS } from '../data/acts';
import { maxEnergy } from '../data/xp';
import {
  RITE_BANNER_HASTE,
  RITE_BASE_ENERGY,
  RITE_WHETSTONE_ENERGY,
  normalizeCampRite,
  riteStartEnergy,
} from './campRite';
import { Game } from './game';
import { mulberry32 } from './rng';
import type { Storage } from './state';
import { defaultSave, loadSaveFromRaw } from './state';

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

describe('camp rite', () => {
  it('defaults Salve (today\'s Energy) and maps start Energy', () => {
    expect(normalizeCampRite(undefined)).toBe('salve');
    expect(riteStartEnergy('whetstone')).toBe(RITE_WHETSTONE_ENERGY);
    expect(riteStartEnergy('banner')).toBe(RITE_BASE_ENERGY);
    expect(riteStartEnergy('salve')).toBe(RITE_BASE_ENERGY);
  });

  it('starts a stage at 75% Energy with Whetstone', () => {
    const game = new Game(memoryStorage(), mulberry32(1));
    game.pickClass('Warrior');
    game.save.campRite = 'whetstone';
    game.startStage();
    const b = game.battle!;
    expect(b.run.startEnergy).toBe(RITE_WHETSTONE_ENERGY);
    expect(b.hero.energy).toBeCloseTo(maxEnergy(game.save.level) * RITE_WHETSTONE_ENERGY);
    expect(b.activeStageRite).toBe('whetstone');
  });

  it('applies Banner haste for the stage and keeps it after revive', () => {
    const game = new Game(memoryStorage(), mulberry32(2));
    game.pickClass('Warrior');
    game.setCampRite('banner');
    game.startStage();
    const b = game.battle!;
    expect(b.buffs.hasteBonus).toBeCloseTo(RITE_BANNER_HASTE);
    expect(b.run.startEnergy).toBe(RITE_BASE_ENERGY);
    b.revive();
    expect(b.buffs.hasteBonus).toBeCloseTo(RITE_BANNER_HASTE);
    expect(b.hero.hp).toBe(b.hero.maxHp);
  });

  it('Salve revive stays at full HP and dungeons ignore the rite', () => {
    const game = new Game(memoryStorage(), mulberry32(3));
    game.pickClass('Warrior');
    game.setCampRite('salve');
    game.startStage();
    const stage = game.battle!;
    expect(stage.activeStageRite).toBe('salve');
    stage.hero.hp = 1;
    stage.revive();
    expect(stage.hero.hp).toBe(stage.hero.maxHp);

    const dungeon = ACTS[0]!.dungeon!;
    const run = game.buildDungeonRun(dungeon);
    expect(run.startEnergy).toBe(1);
    expect(run.kind).toBe('dungeon');
  });

  it('migrates missing campRite on load', () => {
    const base = defaultSave();
    const raw = { ...base } as Record<string, unknown>;
    delete raw.campRite;
    const loaded = loadSaveFromRaw(JSON.stringify(raw));
    expect(loaded?.campRite).toBe('salve');
  });
});
