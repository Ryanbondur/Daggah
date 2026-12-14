import { describe, expect, it } from 'vitest';
import { ACTS } from '../data/acts';
import { emptySetEffects } from '../data/gear';
import type { SkillId, Stats } from '../data/types';
import { Battle, HERO_X, STEP, type HeroInput, type RunDef } from './combat';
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

describe('auto life spend on fall', () => {
  it('revives immediately when a life is left', () => {
    const game = new Game(memoryStorage(), mulberry32(3));
    const toasts: string[] = [];
    game.on((e) => {
      if (e.t === 'toast') toasts.push(e.text);
    });
    const b = reachFight(game);
    const boss = b.enemies.find((e) => e.def.role === 'boss')!;
    boss.x = HERO_X + 0.05;
    boss.atk = 50_000;
    boss.atkT = 0;
    game.tick(STEP);
    expect(game.lives).toBe(MAX_LIVES - 1);
    expect(game.battle?.state).toBe('walk');
    expect(game.battle?.hero.hp).toBe(game.battle!.hero.maxHp);
    expect(game.battle?.hero.energy).toBe(game.battle!.hero.maxEnergy);
    expect(toasts.some((t) => t.startsWith('Life spent'))).toBe(true);
  });

  it('returns to camp when lives run out', () => {
    const game = new Game(memoryStorage(), mulberry32(4));
    reachFight(game);
    game.lives = 1;
    const b = game.battle!;
    const boss = b.enemies.find((e) => e.def.role === 'boss')!;
    boss.x = HERO_X + 0.05;
    boss.atk = 50_000;
    boss.atkT = 0;
    game.tick(STEP);
    expect(game.lives).toBe(0);
    expect(game.mode).toBe('camp');
    expect(game.battle).toBeNull();
  });

  it('quiet offline catch-up spends the life without toast spam', () => {
    const game = new Game(memoryStorage(), mulberry32(5));
    const toasts: string[] = [];
    game.on((e) => {
      if (e.t === 'toast') toasts.push(e.text);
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
    expect(toasts).toEqual([]);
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
      throw new Error('offline catch-up left a fall unresolved');
    }
  });
});
