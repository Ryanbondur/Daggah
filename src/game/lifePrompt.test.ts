import { describe, expect, it } from 'vitest';
import { ACTS } from '../data/acts';
import { emptySetEffects } from '../data/gear';
import type { SkillId, Stats } from '../data/types';
import { Battle, HERO_X, STEP, type HeroInput, type RunDef } from './combat';
import { LIFE_PROMPT_S } from './engagement';
import { Game, MAX_LIVES } from './game';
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

const stats = (): Stats => ({
  atk: 10,
  def: 5,
  hp: 200,
  critRate: 0,
  critDmg: 0,
  skillPower: 0,
  haste: 0,
  energyRegen: 0,
});

function heroInput(): HeroInput {
  return {
    level: 1,
    heroClass: 'Warrior',
    stats: stats(),
    effects: emptySetEffects(),
    loadout: ['cleave', 'whirlwind'] as SkillId[],
    primary: 'whirlwind',
  };
}

function bossRun(): RunDef {
  const act = ACTS[0]!;
  return {
    kind: 'stage',
    title: 'Fall',
    bg: act.bg,
    actId: 1,
    nodes: [{ type: 'boss', tier: 1, recLevel: 1 }],
    trash: [...act.trash],
    elite: act.elite,
    boss: act.boss,
    startNode: 0,
    startEnergy: 1,
    walkTime: STEP,
  };
}

function reachFight(game: Game): Battle {
  game.pickClass('Warrior');
  game.save.level = 5;
  // Skip to the boss node so one hit can force a fall.
  game.save.nodeProgress = 5;
  game.startBattle();
  let guard = 0;
  while (game.battle && game.battle.state !== 'fight' && guard < 80) {
    game.tick(0.1);
    guard += 1;
  }
  expect(game.battle?.state).toBe('fight');
  expect(game.battle!.enemies.some((e) => e.def.role === 'boss')).toBe(true);
  return game.battle!;
}

describe('life prompt on fall', () => {
  it('exports a 3s wall prompt window', () => {
    expect(LIFE_PROMPT_S).toBe(3);
  });

  it('emits lifePrompt and waits for spendLife before revive', () => {
    const game = new Game(memoryStorage(), mulberry32(3));
    const prompts: number[] = [];
    game.on((e) => {
      if (e.t === 'lifePrompt') prompts.push(e.livesLeft);
    });
    const b = reachFight(game);
    const boss = b.enemies.find((e) => e.def.role === 'boss')!;
    boss.x = HERO_X + 0.05;
    boss.atk = 50_000;
    boss.atkT = 0;
    game.tick(STEP);
    expect(prompts).toEqual([MAX_LIVES - 1]);
    expect(game.lives).toBe(MAX_LIVES - 1);
    expect(game.battle?.state).toBe('defeat');
    expect(game.spendLife()).toBe(true);
    expect(game.battle?.state).toBe('walk');
    expect(game.battle?.hero.hp).toBe(game.battle!.hero.maxHp);
  });

  it('auto-spends after LIFE_PROMPT_S when the game is not paused', () => {
    const game = new Game(memoryStorage(), mulberry32(8));
    const b = reachFight(game);
    const boss = b.enemies.find((e) => e.def.role === 'boss')!;
    boss.x = HERO_X + 0.05;
    boss.atk = 50_000;
    boss.atkT = 0;
    game.tick(STEP);
    expect(game.battle?.state).toBe('defeat');
    let wall = 0;
    while (game.battle?.state === 'defeat' && wall < LIFE_PROMPT_S + 1) {
      game.tick(0.25);
      wall += 0.25;
    }
    expect(wall).toBeGreaterThanOrEqual(LIFE_PROMPT_S);
    expect(game.battle?.state).toBe('walk');
  });

  it('retreatFromFall returns to camp with progress kept', () => {
    const game = new Game(memoryStorage(), mulberry32(4));
    reachFight(game);
    const b = game.battle!;
    const boss = b.enemies.find((e) => e.def.role === 'boss')!;
    boss.x = HERO_X + 0.05;
    boss.atk = 50_000;
    boss.atkT = 0;
    game.tick(STEP);
    expect(game.lives).toBe(MAX_LIVES - 1);
    expect(game.retreatFromFall()).toBe(true);
    expect(game.mode).toBe('camp');
    expect(game.battle).toBeNull();
    expect(game.lives).toBe(MAX_LIVES - 1);
  });

  it('quiet offline catch-up spends the life immediately', () => {
    const game = new Game(memoryStorage(), mulberry32(5));
    const prompts: number[] = [];
    game.on((e) => {
      if (e.t === 'lifePrompt') prompts.push(e.livesLeft);
    });
    const b = new Battle(bossRun(), heroInput(), mulberry32(5));
    game.battle = b;
    game.mode = 'stage';
    game.lives = MAX_LIVES;
    let guard = 0;
    while (b.state !== 'fight' && guard < 40) {
      b.update(STEP);
      guard += 1;
    }
    const boss = b.enemies.find((e) => e.def.role === 'boss')!;
    boss.x = HERO_X + 0.05;
    boss.atk = 50_000;
    boss.atkT = 0;
    boss.hp = 1e9;
    boss.maxHp = 1e9;
    b.hero.hp = 1;
    game.beginQuiet();
    game.stepSim(STEP);
    game.endQuiet();
    expect(prompts).toEqual([]);
    expect(game.lives).toBe(MAX_LIVES - 1);
    expect(game.battle?.state).toBe('walk');
  });

  it('applyOfflineProgress does not stall on a fall', () => {
    const game = new Game(memoryStorage(), mulberry32(6));
    game.pickClass('Warrior');
    game.save.level = 8;
    game.save.settings.speed = 2;
    game.startBattle();
    const before = game.lives;
    applyOfflineProgress(game, 8_000);
    expect(game.lives).toBeLessThanOrEqual(before);
    if (game.mode === 'stage' && game.battle?.state === 'defeat') {
      throw new Error('offline catch-up left a fall prompt open');
    }
  });
});
