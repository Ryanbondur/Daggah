import { describe, expect, it } from 'vitest';
import { getDungeon } from '../data/acts';
import { SET_SLOTS, rollItem } from '../data/gear';
import { maxEnergy } from '../data/xp';
import { hudEnergyValues } from '../ui/hudEnergy';
import { Game } from './game';
import { applyOfflineProgress } from './offline';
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

function gearedWarrior(seed = 42): Game {
  const rng = mulberry32(seed);
  const game = new Game(memoryStorage(), rng);
  game.pickClass('Warrior');
  game.save.level = 20;
  game.save.settings.speed = 2;
  for (const slot of SET_SLOTS) {
    game.save.gear[slot] = rollItem(rng, {
      gearLevel: 20,
      rarity: 'legendary',
      slot,
      setId: 'nightscar-regalia',
    });
  }
  return game;
}

/** Camp HUD Energy after a run ends (no battle) — must be full. */
function campHudEnergy(game: Game) {
  expect(game.mode).toBe('camp');
  expect(game.battle).toBeNull();
  return hudEnergyValues({ level: game.save.level });
}

describe('camp Energy refill on return', () => {
  it('adventure → retreat to camp tops Energy to max in the HUD', () => {
    const game = gearedWarrior(3);
    game.startBattle();
    expect(game.mode).toBe('stage');
    // Stage startEnergy is still 50% (GDD); camp display is separate.
    expect(game.battle!.hero.energy).toBeCloseTo(game.battle!.hero.maxEnergy * 0.5, 5);

    game.retreat();
    const hud = campHudEnergy(game);
    expect(hud.energy).toBe(maxEnergy(20));
    expect(hud.maxEnergy).toBe(700);
    expect(hud.energy).toBe(hud.maxEnergy);
  });

  it('Nightscar Apex clear → camp tops Energy to max in the HUD', () => {
    const game = gearedWarrior(11);
    game.devUnlockThroughAct(10);
    game.save.keys = 8;
    expect(game.startDungeon('nightscar-apex')).toBe(true);
    expect(game.mode).toBe('dungeon');
    // Dungeons start at full Energy in-run; returning to camp must stay full in the HUD.
    expect(game.battle!.hero.energy).toBe(game.battle!.hero.maxEnergy);

    const summary = applyOfflineProgress(game, 30 * 60 * 1000);
    expect(summary).not.toBeNull();
    expect(summary!.dungeonEnded).toBe(true);
    expect(game.dungeonCleared(getDungeon('nightscar-apex')!)).toBe(true);

    const hud = campHudEnergy(game);
    expect(hud.energy).toBe(hud.maxEnergy);
    expect(hud.energy).toBe(maxEnergy(game.save.level));
  });

  it('Nightscar Apex retreat → camp also tops Energy to max', () => {
    const game = gearedWarrior(19);
    game.devUnlockThroughAct(10);
    game.save.keys = 8;
    expect(game.startDungeon('nightscar-apex')).toBe(true);
    // Spend some Energy so a half-HUD bug would be visible if battle leaked.
    game.battle!.hero.energy = game.battle!.hero.maxEnergy * 0.2;
    game.retreat();
    const hud = campHudEnergy(game);
    expect(hud.energy).toBe(hud.maxEnergy);
  });
});
