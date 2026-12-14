import { describe, expect, it } from 'vitest';
import { ACTS } from '../data/acts';
import { emptySetEffects, SET_SLOTS, rollItem } from '../data/gear';
import { DAILY_QUESTS, dailyCounterKey, dailyQuestById } from '../data/quests';
import { TUNE } from '../data/skillTuning';
import type { HeroClass, SkillId, Stats } from '../data/types';
import { Battle, HERO_X, STEP, type HeroInput, type RaidAlly, type RunDef } from './combat';
import {
  BRACE_ADDS_S,
  BRACE_HIT_MUL,
  BRACE_SPIKE_S,
  CLEAN_BONUS,
  CLEAN_FULL_BONUS,
  CLEAN_WINDOW_S,
  FOCUS_DURATION_S,
  cleanCastMul,
  spikeAtkMul,
  stackIsFull,
  stackPipLabel,
} from './engagement';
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
    startEnergy: 0,
    walkTime: STEP,
  };
}

function ally(): RaidAlly {
  return {
    id: 'ai',
    name: 'Ally',
    heroClass: 'Mage',
    isPlayer: false,
    isAi: true,
    x: 0.08,
    hp: 5000,
    maxHp: 5000,
    atk: 0,
    defense: 50,
    haste: 0,
    swingT: 30,
    swingAnim: 0,
    hitFlash: 0,
    deathT: 0,
    dead: false,
    damageDealt: 0,
  };
}

function reachBoss(seed = 1, speed = 1, raid = false): Battle {
  const b = new Battle(bossRun(), heroInput(), mulberry32(seed), raid ? { raidAllies: [ally()] } : {});
  b.setSimSpeed(speed);
  let guard = 0;
  while (b.state !== 'fight' && guard < 30) {
    b.update(STEP);
    guard += 1;
  }
  expect(b.state).toBe('fight');
  return b;
}

function bossOf(b: Battle) {
  const boss = b.enemies.find((e) => e.def.role === 'boss');
  expect(boss).toBeTruthy();
  return boss!;
}

/** One whirlwind. Boss defense is a wall so the hit is 1 and the threshold is exact. */
function poke(b: Battle, hp: number) {
  const boss = bossOf(b);
  boss.maxHp = 1000;
  boss.hp = hp;
  boss.defense = 1e9;
  boss.x = HERO_X + 0.05;
  boss.atkT = 30;
  b.hero.energy = b.hero.maxEnergy;
  b.hero.hp = b.hero.maxHp;
  b.drain();
  expect(b.forceCastPrimary()).toBe(true);
  return boss;
}

function adds(b: Battle): number {
  return b.enemies.filter((e) => e.def.role !== 'boss').length;
}

function stepWall(b: Battle, seconds: number, speed: number): void {
  let wall = 0;
  const slice = STEP / speed;
  while (wall + 1e-9 < seconds) {
    b.update(STEP);
    wall += slice;
  }
}

function shouts(b: Battle): string[] {
  return b
    .drain()
    .filter((e): e is { t: 'shout'; text: string } => e.t === 'shout')
    .map((e) => e.text);
}

function geared(seed: number): Game {
  const rng = mulberry32(seed);
  const game = new Game(memoryStorage(), rng);
  game.pickClass('Warrior');
  game.save.level = 12;
  game.save.settings.speed = 2;
  for (const slot of SET_SLOTS) {
    game.save.gear[slot] = rollItem(rng, {
      gearLevel: 8,
      rarity: 'legendary',
      slot,
      setId: 'ember-raider',
    });
  }
  return game;
}

function fightUntilCleared(game: Game): void {
  let guard = 0;
  while (game.save.stagesCleared < 1 && guard < 20_000) {
    game.tick(0.25);
    guard += 1;
  }
  expect(game.save.stagesCleared).toBeGreaterThanOrEqual(1);
}

describe('clean cast window and damage', () => {
  it('uses 10% normally and 20% on a full builder', () => {
    expect(cleanCastMul(false)).toBeCloseTo(1 + CLEAN_BONUS);
    expect(cleanCastMul(true)).toBeCloseTo(1 + CLEAN_FULL_BONUS);
    expect(stackIsFull({ playstyle: 'bladestorm', primary: 'whirlwind', cleave: 5, burn: 0, hunt: 0, ley: 0, combo: 0 })).toBe(true);
    expect(stackIsFull({ playstyle: 'bladestorm', primary: 'whirlwind', cleave: 4, burn: 0, hunt: 0, ley: 0, combo: 0 })).toBe(false);
    expect(stackIsFull({ playstyle: 'inferno', primary: 'combustion', cleave: 0, burn: 2, hunt: 0, ley: 0, combo: 0 })).toBe(true);
    expect(stackIsFull({ playstyle: 'inferno', primary: 'combustion', cleave: 0, burn: 1, hunt: 0, ley: 0, combo: 0 })).toBe(false);
    expect(stackIsFull({ playstyle: 'wildhunt', primary: 'spring', cleave: 0, burn: 0, hunt: TUNE.springRated, ley: 0, combo: 0 })).toBe(true);
    expect(stackIsFull({ playstyle: 'leyline', primary: 'singularity', cleave: 0, burn: 0, hunt: 0, ley: TUNE.singChargeNeed, combo: 0 })).toBe(true);
    expect(stackIsFull({ playstyle: 'leyline', primary: 'arc-burst', cleave: 0, burn: 0, hunt: 0, ley: TUNE.arcRatedLey, combo: 0 })).toBe(true);
    expect(stackIsFull({ playstyle: 'vendetta', primary: 'eviscerate', cleave: 0, burn: 0, hunt: 0, ley: 0, combo: TUNE.evisRated })).toBe(true);
    expect(stackIsFull({ playstyle: 'vendetta', primary: 'coup', cleave: 0, burn: 0, hunt: 0, ley: 0, combo: TUNE.coupStunNeed })).toBe(true);
    expect(stackIsFull({ playstyle: 'ironclad', primary: 'shield-bash', cleave: 5, burn: 5, hunt: 3, ley: 4, combo: 5 })).toBe(false);
    expect(stackPipLabel({ playstyle: 'bladestorm', primary: 'bladestorm', cleave: 5, burn: 0, hunt: 0, ley: 0, combo: 0 })).toBe('Cleave 5');
  });

  it('opens a 1.2s wall window and keeps it at 2x', () => {
    for (const speed of [1, 2]) {
      const b = reachBoss(speed + 3, speed);
      const boss = bossOf(b);
      boss.x = HERO_X + 0.05;
      b.hero.energy = b.hero.maxEnergy;
      b.update(STEP);
      const opened = b.cleanSecondsLeft;
      expect(opened).toBeGreaterThan(1);
      expect(opened).toBeLessThanOrEqual(CLEAN_WINDOW_S);
      let wall = CLEAN_WINDOW_S - opened;
      while (b.cleanSecondsLeft > 0) {
        b.update(STEP);
        wall += STEP / speed;
      }
      expect(wall).toBeGreaterThanOrEqual(CLEAN_WINDOW_S - 0.02);
      expect(wall).toBeLessThan(CLEAN_WINDOW_S + STEP / speed + 0.02);
    }
  });

  it('excludes overkill from heroDamageDealt while hit events keep the roll', () => {
    const b = reachBoss(17);
    const boss = bossOf(b);
    boss.x = HERO_X + 0.05;
    boss.defense = 0;
    boss.hp = 5;
    b.hero.energy = b.hero.maxEnergy;
    b.setHandsOff(true);
    b.drain();
    const before = b.heroDamageDealt;
    expect(b.forceCastPrimary()).toBe(true);
    const hits = b.drain().filter((e) => e.t === 'hit');
    expect(hits.length).toBeGreaterThan(0);
    const rolled = hits.reduce((n, e) => n + (e.t === 'hit' ? e.dmg : 0), 0);
    expect(rolled).toBeGreaterThan(5);
    expect(b.heroDamageDealt - before).toBe(5);
  });

  it('pays +10% on a clean tap and +20% at Cleave 5', () => {
    function hit(seed: number, cleave: number, clean: boolean): number {
      const b = reachBoss(seed);
      bossOf(b).x = HERO_X + 0.05;
      b.buffs.cleaveStacks = cleave;
      b.hero.energy = b.hero.maxEnergy;
      b.update(STEP);
      if (!clean) b.setHandsOff(true);
      expect(b.cleanSecondsLeft > 0).toBe(clean);
      expect(b.forceCastPrimary()).toBe(true);
      const hits = b.drain().filter((e) => e.t === 'hit');
      expect(hits.length).toBeGreaterThan(0);
      return hits.reduce((n, e) => n + (e.t === 'hit' ? e.dmg : 0), 0);
    }
    const plain = hit(11, 0, false);
    const clean = hit(11, 0, true);
    const fullPlain = hit(11, 5, false);
    const full = hit(11, 5, true);
    expect(clean / plain).toBeCloseTo(1 + CLEAN_BONUS, 1);
    expect(full / fullPlain).toBeCloseTo(1 + CLEAN_FULL_BONUS, 1);
    expect(full).toBeGreaterThan(clean);
  });

  it('lets a missed pulse cast at today\'s damage', () => {
    const b = reachBoss(9);
    const boss = bossOf(b);
    boss.x = HERO_X + 0.05;
    boss.defense = 0;
    b.hero.energy = b.hero.maxEnergy;
    b.update(STEP);
    expect(b.cleanSecondsLeft).toBeGreaterThan(0);
    b.drain();
    stepWall(b, CLEAN_WINDOW_S + 0.4, 1);
    const skills = b.drain().filter((e) => e.t === 'skill');
    expect(skills.length).toBeGreaterThan(0);
    expect(skills.every((e) => e.t === 'skill' && !e.clean)).toBe(true);
  });
});

describe('brace windup', () => {
  it('waits 1.4s of wall time, then plays today\'s adds on a miss', () => {
    for (const speed of [1, 2]) {
      const b = reachBoss(20 + speed, speed);
      poke(b, 501);
      expect(b.bracing).toBe(true);
      expect(b.braceKind).toBe('adds');
      expect(b.braceSecondsLeft).toBeGreaterThan(BRACE_ADDS_S - 0.05);
      expect(adds(b)).toBe(0);
      stepWall(b, BRACE_ADDS_S - 0.08, speed);
      expect(b.bracing).toBe(true);
      expect(adds(b)).toBe(0);
      stepWall(b, 0.2, speed);
      expect(b.bracing).toBe(false);
      expect(adds(b)).toBe(2);
      expect(shouts(b)).toContain('Reinforcements!');
      expect(bossOf(b).phaseHitMul).toBe(1);
    }
  });

  it('softens the opening hit and spawns one fewer add on a tap', () => {
    const missed = reachBoss(30);
    poke(missed, 501);
    stepWall(missed, BRACE_ADDS_S + 0.15, 1);
    expect(adds(missed)).toBe(2);

    const b = reachBoss(31);
    const boss = poke(b, 501);
    const atk = boss.atk;
    expect(b.tryBrace()).toBe(true);
    expect(b.bracing).toBe(false);
    expect(adds(b)).toBe(1);
    expect(boss.phaseHitMul).toBe(BRACE_HIT_MUL);
    expect(shouts(b)).toContain('Braced.');
    expect(boss.atk).toBe(atk);
  });

  it('deals 40% less on the next hit when the phase hit is softened', () => {
    function swing(seed: number, mul: number): number {
      const b = reachBoss(seed);
      const boss = bossOf(b);
      boss.x = HERO_X + 0.05;
      boss.atk = 8000;
      boss.atkT = 0;
      boss.phaseHitMul = mul;
      const before = b.hero.hp;
      b.update(STEP);
      return before - b.hero.hp;
    }
    const full = swing(70, 1);
    const soft = swing(70, BRACE_HIT_MUL);
    expect(full).toBeGreaterThan(10);
    expect(soft / full).toBeCloseTo(BRACE_HIT_MUL, 1);
  });

  it('resolves a hands-off miss on the same frame, including raid adds', () => {
    const live = reachBoss(40, 1, true);
    const liveBoss = bossOf(live);
    liveBoss.raidPhase75 = true;
    poke(live, 501);
    expect(live.bracing).toBe(true);
    expect(adds(live)).toBe(0);

    const quiet = reachBoss(41, 1, true);
    const quietBoss = bossOf(quiet);
    quietBoss.raidPhase75 = true;
    quiet.setHandsOff(true);
    poke(quiet, 501);
    expect(quiet.bracing).toBe(false);
    expect(adds(quiet)).toBe(3);
    expect(shouts(quiet)).toContain('Reinforcements!');
  });

  it('uses a shorter window on raid spikes and softens the attack bonus', () => {
    const miss = reachBoss(50, 1, true);
    const missBoss = poke(miss, 751);
    const base = missBoss.atk;
    expect(miss.braceKind).toBe('spike');
    expect(miss.braceSecondsLeft).toBeLessThanOrEqual(BRACE_SPIKE_S);
    expect(miss.braceSecondsLeft).toBeGreaterThan(BRACE_SPIKE_S - 0.05);
    stepWall(miss, BRACE_SPIKE_S + 0.12, 1);
    expect(miss.bracing).toBe(false);
    expect(missBoss.atk).toBeCloseTo(base * 1.12, 4);
    expect(shouts(miss)).toContain('The Hungering stirs…');

    const tapped = reachBoss(51, 1, true);
    const boss = poke(tapped, 751);
    const atk = boss.atk;
    expect(tapped.tryBrace()).toBe(true);
    expect(boss.atk).toBeCloseTo(atk * spikeAtkMul(1.12, true), 4);
    expect(shouts(tapped)).toContain('Braced.');
    expect(spikeAtkMul(1.12, true)).toBeLessThan(1.12);
    expect(spikeAtkMul(1.18, false)).toBeCloseTo(1.18);
  });

  it('drops one add on a braced 25% spike and keeps the full spike on a miss', () => {
    const miss = reachBoss(60, 1, true);
    const missBoss = bossOf(miss);
    missBoss.raidPhase75 = true;
    missBoss.phaseDone = true;
    const base = poke(miss, 251).atk;
    stepWall(miss, BRACE_SPIKE_S + 0.12, 1);
    expect(adds(miss)).toBe(2);
    expect(missBoss.atk).toBeCloseTo(base * 1.18, 4);

    const tapped = reachBoss(61, 1, true);
    const boss = bossOf(tapped);
    boss.raidPhase75 = true;
    boss.phaseDone = true;
    poke(tapped, 251);
    expect(tapped.tryBrace()).toBe(true);
    expect(adds(tapped)).toBe(1);
    expect(shouts(tapped)).toContain('Braced.');
  });
});

describe('push, repeat, and the offline chain', () => {
  it('waits at camp with the next stage selected until Push', () => {
    const game = geared(3);
    expect(game.save.settings.repeatStage).toBe(false);
    const kinds: string[] = [];
    game.on((e) => {
      if (e.t === 'result') kinds.push(e.result.kind);
    });
    game.startBattle();
    fightUntilCleared(game);
    expect(kinds).toContain('stageClear');
    expect(game.mode).toBe('camp');
    expect(game.battle).toBeNull();
    expect(game.save.currentStage).toBe(1);
    for (let i = 0; i < 12; i++) game.tick(0.25);
    expect(game.save.stagesCleared).toBe(1);
    expect(game.battle).toBeNull();
    game.startBattle();
    expect(game.mode).toBe('stage');
    expect(game.save.currentStage).toBe(1);
  });

  it('Repeat chains the stage that just cleared', () => {
    const game = geared(4);
    game.save.settings.repeatStage = true;
    game.startBattle();
    fightUntilCleared(game);
    expect(game.mode).toBe('stage');
    expect(game.battle).toBeTruthy();
    expect(game.save.currentStage).toBe(0);
    expect(game.save.stagesCleared).toBe(1);
  });

  it('drops an act clear at camp even when Repeat is on', () => {
    const game = geared(5);
    game.save.settings.repeatStage = true;
    game.save.stagesCleared = 4;
    game.save.currentStage = 4;
    game.startBattle();
    let guard = 0;
    while (game.save.stagesCleared < 5 && guard < 20_000) {
      game.tick(0.25);
      guard += 1;
    }
    expect(game.save.stagesCleared).toBe(5);
    expect(game.mode).toBe('camp');
    expect(game.battle).toBeNull();
  });

  it('keeps chaining stages offline when Repeat is on', () => {
    const game = geared(7);
    game.save.settings.repeatStage = true;
    game.save.settings.speed = 2;
    game.startBattle();
    const before = game.save.stagesCleared;
    const summary = applyOfflineProgress(game, 3 * 60 * 1000);
    expect(summary).not.toBeNull();
    expect(summary!.stagesCleared).toBeGreaterThan(1);
    expect(game.save.stagesCleared).toBe(before + summary!.stagesCleared);
    expect(game.save.currentStage).toBeGreaterThan(0);
  });
});

describe('clean and brace dailies', () => {
  it('sits in the pool and pays crystals and dust, never keys', () => {
    const clean = dailyQuestById('daily-clean-3');
    const brace = dailyQuestById('daily-brace-2');
    expect(clean?.text).toBe('Daily: Land 3 clean casts.');
    expect(brace?.text).toBe('Daily: Brace 2 bosses.');
    expect(clean?.goal).toBe(3);
    expect(brace?.goal).toBe(2);
    expect(clean?.reward.crystals).toBeGreaterThan(0);
    expect(clean?.reward.dust).toBeGreaterThan(0);
    expect(brace?.reward.crystals).toBeGreaterThan(0);
    expect(brace?.reward.dust).toBeGreaterThan(0);
    expect(clean?.reward.keys ?? 0).toBe(0);
    expect(brace?.reward.keys ?? 0).toBe(0);
    expect(dailyCounterKey('daily-clean-3')).toBe('cleanCasts');
    expect(dailyCounterKey('daily-brace-2')).toBe('braces');
    expect(DAILY_QUESTS).toHaveLength(7);
    for (const q of DAILY_QUESTS) expect(q.text).not.toContain('—');
  });

  it('claims both from their counters without granting keys', () => {
    const game = new Game(memoryStorage(), mulberry32(4));
    game.pickClass('Warrior');
    game.save.daily.questIds = ['daily-clean-3', 'daily-brace-2', 'daily-stage-3'];
    game.save.daily.claimedIds = [];
    game.save.daily.cleanCasts = 3;
    game.save.daily.braces = 2;
    const crystals = game.save.crystals;
    const dust = game.save.dust;
    const keys = game.save.keys;
    expect(game.dailyReady()).toBe(true);
    expect(game.claimDaily('daily-clean-3')).toBe(true);
    expect(game.claimDaily('daily-brace-2')).toBe(true);
    expect(game.save.crystals).toBe(crystals + 240);
    expect(game.save.dust).toBe(dust + 40);
    expect(game.save.keys).toBe(keys);
  });

  it('counts a clean cast and a brace tap', () => {
    const game = new Game(memoryStorage(), mulberry32(8));
    game.pickClass('Warrior' as HeroClass);
    game.save.level = 20;
    game.save.loadout = ['cleave', 'whirlwind'];
    game.save.primary = 'whirlwind';
    game.save.nodeProgress = 5;
    game.startBattle();
    let guard = 0;
    while (game.battle && game.battle.state !== 'fight' && guard < 80) {
      game.tick(0.1);
      guard += 1;
    }
    expect(game.battle?.state).toBe('fight');
    const b = game.battle!;
    const boss = b.enemies.find((e) => e.def.role === 'boss');
    expect(boss).toBeTruthy();
    boss!.maxHp = 1000;
    boss!.hp = 501;
    boss!.defense = 1e9;
    boss!.x = HERO_X + 0.05;
    b.hero.energy = b.hero.maxEnergy;
    b.update(STEP);
    expect(b.cleanSecondsLeft).toBeGreaterThan(0);
    expect(game.forceCast()).toBe(true);
    expect(b.bracing).toBe(true);
    expect(game.brace()).toBe(true);
    game.tick(STEP);
    expect(game.save.daily.cleanCasts).toBe(1);
    expect(game.save.daily.braces).toBe(1);
  });
});

function trashRun(): RunDef {
  const act = ACTS[0]!;
  return {
    kind: 'stage',
    title: 'Trash',
    bg: act.bg,
    actId: 1,
    nodes: [{ type: 'trash', tier: 1, recLevel: 1 }],
    trash: [...act.trash],
    elite: act.elite,
    boss: act.boss,
    startNode: 0,
    startEnergy: 1,
    walkTime: STEP,
  };
}

function reachTrash(seed = 2): Battle {
  const b = new Battle(trashRun(), heroInput(), mulberry32(seed));
  let guard = 0;
  while (b.state !== 'fight' && guard < 40) {
    b.update(STEP);
    guard += 1;
  }
  expect(b.state).toBe('fight');
  expect(b.alive.length).toBeGreaterThanOrEqual(2);
  for (const e of b.alive) {
    e.x = HERO_X + 0.08 + e.id * 0.02;
    e.atkT = 30;
  }
  return b;
}

describe('focus target tap', () => {
  it('rejects out-of-reach tags and prefers a tapped foe in reach', () => {
    const b = new Battle(
      trashRun(),
      heroInput('shield-bash', ['cleave', 'shield-bash']),
      mulberry32(2),
    );
    let guard = 0;
    while (b.state !== 'fight' && guard < 40) {
      b.update(STEP);
      guard += 1;
    }
    expect(b.alive.length).toBeGreaterThanOrEqual(2);
    for (const e of b.alive) {
      e.x = HERO_X + 0.08 + e.id * 0.02;
      e.atkT = 30;
      e.defense = 1e9;
    }
    const sorted = [...b.alive].sort((a, c) => a.x - c.x);
    const near = sorted[0]!;
    const pick = sorted[sorted.length - 1]!;
    pick.x = HERO_X + b.reach + 0.2;
    expect(b.setFocusTarget(pick.id)).toBe(false);
    expect(b.focusEnemyId).toBeNull();

    pick.x = HERO_X + 0.12;
    near.x = HERO_X + 0.05;
    expect(b.setFocusTarget(pick.id)).toBe(true);
    expect(b.focusEnemyId).toBe(pick.id);

    b.hero.energy = b.hero.maxEnergy;
    b.drain();
    expect(b.forceCastPrimary()).toBe(true);
    const hits = b.drain().filter((e) => e.t === 'hit');
    expect(hits.some((h) => h.t === 'hit' && h.enemyId === pick.id)).toBe(true);
  });

  it('expires after FOCUS_DURATION_S and clears on death', () => {
    const b = reachTrash(5);
    for (const e of b.alive) {
      e.maxHp = 1e9;
      e.hp = 1e9;
      e.defense = 1e9;
      e.atkT = 30;
      e.x = HERO_X + 0.08;
    }
    b.hero.energy = 0;
    const target = b.alive[0]!;
    expect(b.setFocusTarget(target.id)).toBe(true);
    let sim = 0;
    while (sim + 1e-9 < FOCUS_DURATION_S - 0.2) {
      for (const e of b.alive) e.atkT = 30;
      b.hero.energy = 0;
      b.update(STEP);
      sim += STEP;
    }
    expect(b.focusEnemyId).toBe(target.id);
    while (b.focusEnemyId != null && sim < FOCUS_DURATION_S + 1) {
      for (const e of b.alive) e.atkT = 30;
      b.hero.energy = 0;
      b.update(STEP);
      sim += STEP;
    }
    expect(b.focusEnemyId).toBeNull();

    const again = b.alive[0]!;
    again.x = HERO_X + 0.05;
    expect(b.setFocusTarget(again.id)).toBe(true);
    again.hp = 0;
    again.dead = true;
    b.update(STEP);
    expect(b.focusEnemyId).toBeNull();
  });

  it('falls back to nearest when focus walks out of reach', () => {
    const b = new Battle(
      trashRun(),
      heroInput('shield-bash', ['cleave', 'shield-bash']),
      mulberry32(7),
    );
    let guard = 0;
    while (b.state !== 'fight' && guard < 40) {
      b.update(STEP);
      guard += 1;
    }
    for (const e of b.alive) {
      e.atkT = 30;
      e.defense = 1e9;
    }
    const sorted = [...b.alive].sort((a, c) => a.x - c.x);
    const near = sorted[0]!;
    const pick = sorted[1]!;
    near.x = HERO_X + 0.05;
    pick.x = HERO_X + 0.1;
    expect(b.setFocusTarget(pick.id)).toBe(true);
    pick.x = HERO_X + b.reach + 0.15;
    b.hero.energy = b.hero.maxEnergy;
    b.drain();
    expect(b.forceCastPrimary()).toBe(true);
    const hits = b.drain().filter((e) => e.t === 'hit');
    expect(hits[0] && hits[0].t === 'hit' && hits[0].enemyId).toBe(near.id);
    expect(b.focusEnemyId).toBe(pick.id);
  });
});
