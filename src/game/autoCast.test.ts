import { describe, expect, it } from 'vitest';
import { ACTS } from '../data/acts';
import { emptySetEffects } from '../data/gear';
import type { SkillId, Stats } from '../data/types';
import { Battle, HERO_X, STEP, type HeroInput, type RunDef } from './combat';
import { CLEAN_WINDOW_S } from './engagement';
import { Game } from './game';
import { mulberry32 } from './rng';
import { SAVE_KEY, defaultSave, loadSave, type Storage } from './state';

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

const stats = (atk = 400): Stats => ({
  atk,
  def: 80,
  hp: 500000,
  critRate: 0,
  critDmg: 0,
  skillPower: 0,
  haste: 0,
  energyRegen: 0,
});

function heroInput(primary: SkillId = 'whirlwind', loadout: SkillId[] = ['cleave', 'whirlwind']): HeroInput {
  return {
    level: 20,
    heroClass: 'Warrior',
    stats: stats(),
    effects: emptySetEffects(),
    loadout,
    primary,
  };
}

function bossRun(): RunDef {
  const act = ACTS[0]!;
  return {
    kind: 'stage',
    title: 'Test',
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

function reachFight(seed: number, auto: boolean): Battle {
  const b = new Battle(bossRun(), heroInput(), mulberry32(seed));
  b.setAutoCast(auto);
  let guard = 0;
  while (b.state !== 'fight' && guard < 40) {
    b.update(STEP);
    guard += 1;
  }
  expect(b.state).toBe('fight');
  const boss = b.alive[0]!;
  boss.x = HERO_X + 0.05;
  b.hero.energy = b.hero.maxEnergy;
  return b;
}

describe('autoCast setting', () => {
  it('defaults ON for new and migrated saves', () => {
    expect(defaultSave().settings.autoCast).toBe(true);
    const store = memoryStorage();
    const raw = defaultSave();
    const settings = { ...raw.settings } as Record<string, unknown>;
    delete settings.autoCast;
    store.setItem(SAVE_KEY, JSON.stringify({ ...raw, settings }));
    expect(loadSave(store).settings.autoCast).toBe(true);
  });

  it('persists OFF across load', () => {
    const store = memoryStorage();
    const raw = defaultSave();
    raw.settings.autoCast = false;
    store.setItem(SAVE_KEY, JSON.stringify(raw));
    expect(loadSave(store).settings.autoCast).toBe(false);
  });

  it('toggles on Game and syncs into the live battle after Act 1', () => {
    const game = new Game(memoryStorage());
    game.save.classPicked = true;
    game.save.heroClass = 'Warrior';
    game.save.loadout = ['cleave', 'whirlwind'];
    game.save.primary = 'whirlwind';
    game.save.stagesCleared = 5;
    expect(game.autoCast).toBe(true);
    game.startStage();
    expect(game.battle?.autoCastOn).toBe(true);
    game.toggleAutoCast();
    expect(game.autoCast).toBe(false);
    expect(game.battle?.autoCastOn).toBe(false);
  });

  it('keeps AUTO off and ignores the toggle through Act 1', () => {
    const game = new Game(memoryStorage());
    game.save.classPicked = true;
    game.save.heroClass = 'Warrior';
    game.save.loadout = ['cleave', 'whirlwind'];
    game.save.primary = 'whirlwind';
    expect(game.save.settings.autoCast).toBe(true);
    expect(game.autoCastUnlocked).toBe(false);
    expect(game.autoCast).toBe(false);
    game.startStage();
    expect(game.battle?.autoCastOn).toBe(false);
    game.toggleAutoCast();
    expect(game.save.settings.autoCast).toBe(true);
    expect(game.autoCast).toBe(false);
    expect(game.battle?.autoCastOn).toBe(false);
    game.save.stagesCleared = 5;
    expect(game.autoCastUnlocked).toBe(true);
    expect(game.autoCast).toBe(true);
  });
});

describe('manual cast and clean window', () => {
  it('does not auto-cast skills when AUTO is off', () => {
    const b = reachFight(7, false);
    b.drain();
    for (let i = 0; i < 50; i++) b.update(STEP);
    expect(b.drain().filter((e) => e.t === 'skill')).toHaveLength(0);
  });

  it('casts a tapped primary during the clean window', () => {
    const b = reachFight(11, false);
    b.update(STEP);
    expect(b.cleanSecondsLeft).toBeGreaterThan(0);
    expect(b.forceCastSkill('whirlwind')).toBe(true);
    expect(b.cleanSecondsLeft).toBe(0);
    const events = b.drain();
    expect(events.some((e) => e.t === 'skill' && e.clean)).toBe(true);
  });

  it('keeps auto skill AI when AUTO is on', () => {
    const b = reachFight(19, true);
    // Quiet path: no clean hold, AI may cast.
    b.setHandsOff(true);
    b.setHandsOff(false);
    b.setAutoCast(true);
    b.hero.energy = b.hero.maxEnergy;
    b.drain();
    for (let i = 0; i < 100; i++) b.update(STEP);
    expect(b.drain().some((e) => e.t === 'skill')).toBe(true);
  });

  it('still auto-casts during quiet/offline catch-up even if AUTO is off', () => {
    const b = reachFight(23, false);
    b.setHandsOff(true);
    b.hero.energy = b.hero.maxEnergy;
    b.drain();
    for (let i = 0; i < 100; i++) b.update(STEP);
    expect(b.drain().some((e) => e.t === 'skill')).toBe(true);
  });

  it('opens the same 1.2s clean window with AUTO off', () => {
    const b = reachFight(31, false);
    b.update(STEP);
    expect(b.cleanSecondsLeft).toBeGreaterThan(1);
    expect(b.cleanSecondsLeft).toBeLessThanOrEqual(CLEAN_WINDOW_S);
  });
});
