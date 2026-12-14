import { describe, expect, it } from 'vitest';
import { HERO_X, STEP } from './combat';
import { Game, MAX_LIVES } from './game';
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

function freshGame(seed = 7): Game {
  const game = new Game(memoryStorage(), mulberry32(seed));
  game.pickClass('Warrior');
  return game;
}

describe('Energy starts full when leaving camp into battle', () => {
  it('first launch / first stage starts at full Energy', () => {
    const game = freshGame(1);
    expect(game.save.currentStage).toBe(0);
    expect(game.save.nodeProgress).toBe(0);
    game.startBattle();
    expect(game.mode).toBe('stage');
    expect(game.battle!.hero.energy).toBe(game.battle!.hero.maxEnergy);
  });

  it('leaving camp again (mid-stage nodeProgress) still starts full', () => {
    const game = freshGame(2);
    game.save.nodeProgress = 3;
    game.startBattle();
    expect(game.battle!.hero.energy).toBe(game.battle!.hero.maxEnergy);
  });

  it('new stage after clear starts at full Energy', () => {
    const game = freshGame(3);
    game.save.currentStage = 1;
    game.save.nodeProgress = 0;
    game.startBattle();
    expect(game.battle!.hero.energy).toBe(game.battle!.hero.maxEnergy);
  });

  it('after death/retry (life spend revive) Energy is full', () => {
    const game = freshGame(4);
    game.save.level = 5;
    game.save.nodeProgress = 5;
    game.startBattle();
    let guard = 0;
    while (game.battle && game.battle.state !== 'fight' && guard < 80) {
      game.tick(0.1);
      guard += 1;
    }
    expect(game.battle?.state).toBe('fight');
    game.battle!.hero.energy = Math.floor(game.battle!.hero.maxEnergy * 0.2);
    const boss = game.battle!.enemies.find((e) => e.def.role === 'boss')!;
    boss.x = HERO_X + 0.05;
    boss.atk = 50_000;
    boss.atkT = 0;
    game.tick(STEP);
    expect(game.lives).toBe(MAX_LIVES - 1);
    expect(game.battle?.state).toBe('walk');
    expect(game.battle!.hero.energy).toBe(game.battle!.hero.maxEnergy);
  });

  it('after character reset + re-pick, battle starts at full Energy', () => {
    const game = freshGame(5);
    game.save.level = 12;
    game.save.gold = 500;
    game.resetCharacterLocal();
    expect(game.mode).toBe('camp');
    expect(game.battle).toBeNull();
    game.pickClass('Rogue');
    game.startBattle();
    expect(game.battle!.hero.energy).toBe(game.battle!.hero.maxEnergy);
  });

  it('dungeons still start at full Energy', () => {
    const game = freshGame(6);
    game.devUnlockThroughAct(10);
    game.save.keys = 8;
    expect(game.startDungeon('nightscar-apex')).toBe(true);
    expect(game.battle!.hero.energy).toBe(game.battle!.hero.maxEnergy);
  });

  it('buildStageRun uses startEnergy 1', () => {
    const game = freshGame(8);
    expect(game.buildStageRun(0, 0).startEnergy).toBe(1);
  });
});
