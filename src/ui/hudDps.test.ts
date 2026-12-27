import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createHudDpsTracker, formatHudDps, HUD_DPS_HOLD_S } from './hudDps';
import { ACTS } from '../data/acts';
import { emptySetEffects } from '../data/gear';
import type { Stats } from '../data/types';
import { Battle, STEP, type HeroInput, type RunDef } from '../game/combat';
import { mulberry32 } from '../game/rng';

const css = readFileSync(resolve(import.meta.dirname, '../style.css'), 'utf8');

describe('formatHudDps', () => {
  it('keeps one decimal place', () => {
    expect(formatHudDps(23.14)).toBe('23.1');
    expect(formatHudDps(12.65)).toBe('12.7');
    expect(formatHudDps(0)).toBe('0.0');
    expect(formatHudDps(-4)).toBe('0.0');
  });
});

describe('createHudDpsTracker run average', () => {
  it('reports average DPS as total damage / elapsed run fight time', () => {
    const meter = createHudDpsTracker({ holdSec: 1, smooth: 1 });
    meter.sample(0, 0, true, 1);
    meter.sample(0.5, 20, true, 1);
    // Still in the hold window.
    expect(meter.sample(0.9, 40, true, 1).text).toBe('0.0');
    expect(meter.sample(0.9, 40, true, 1).live).toBe(false);

    const afterHold = meter.sample(2, 80, true, 1);
    expect(afterHold.live).toBe(true);
    expect(afterHold.value).toBeCloseTo(40, 5); // 80 / 2
    expect(afterHold.text).toBe('40.0');

    const later = meter.sample(4, 120, true, 1);
    expect(later.value).toBeCloseTo(30, 5); // 120 / 4
    expect(later.text).toBe('30.0');
  });

  it('keeps the average when the same run continues across waves', () => {
    const meter = createHudDpsTracker({ holdSec: 1, smooth: 1 });
    meter.sample(0, 0, true, 1);
    meter.sample(2, 100, true, 1);
    expect(meter.sample(2, 100, true, 1).value).toBeCloseTo(50, 5);

    // Wave walk: fight clock paused, damage held — readout stays put.
    const held = meter.sample(2, 100, true, 1);
    expect(held.value).toBeCloseTo(50, 5);
    expect(held.text).toBe('50.0');

    // Next wave adds damage and fight time on the same run id.
    const nextWave = meter.sample(4, 160, true, 1);
    expect(nextWave.value).toBeCloseTo(40, 5); // 160 / 4
    expect(nextWave.live).toBe(true);
  });

  it('resets to 0.0 when the run id changes', () => {
    const meter = createHudDpsTracker({ holdSec: 1, smooth: 1 });
    meter.sample(0, 0, true, 1);
    meter.sample(2, 100, true, 1);
    expect(meter.sample(2, 100, true, 1).value).toBeCloseTo(50, 5);

    const next = meter.sample(0.2, 0, true, 2);
    expect(next.value).toBe(0);
    expect(next.text).toBe('0.0');
    expect(next.live).toBe(false);

    // New run still holds through the first second.
    expect(meter.sample(0.8, 40, true, 2).text).toBe('0.0');
    const settled = meter.sample(2, 60, true, 2);
    expect(settled.value).toBeCloseTo(30, 5);
  });

  it('dims to 0.0 when leaving the run', () => {
    const meter = createHudDpsTracker({ smooth: 1, holdSec: 0.5 });
    meter.sample(0, 0, true, 1);
    meter.sample(2, 80, true, 1);
    expect(meter.sample(2, 80, true, 1).value).toBeGreaterThan(0);
    const last = meter.sample(3, 80, false);
    expect(last.live).toBe(false);
    expect(last.text).toBe('0.0');
    expect(last.value).toBe(0);
  });

  it('reset clears the average', () => {
    const meter = createHudDpsTracker({ smooth: 1, holdSec: 0 });
    meter.sample(0, 0, true, 1);
    meter.sample(2, 100, true, 1);
    meter.reset();
    const next = meter.sample(0, 0, true, 1);
    expect(next.value).toBe(0);
    expect(next.text).toBe('0.0');
  });

  it('uses the default hold of one second', () => {
    expect(HUD_DPS_HOLD_S).toBe(1);
  });
});

describe('Battle encounter DPS scope', () => {
  const stats = (): Stats => ({
    atk: 400,
    def: 80,
    hp: 500000,
    critRate: 0,
    critDmg: 0,
    skillPower: 0,
    haste: 0,
    energyRegen: 0,
  });

  function hero(): HeroInput {
    return {
      level: 20,
      heroClass: 'Warrior',
      stats: stats(),
      effects: emptySetEffects(),
      loadout: ['cleave', 'whirlwind'],
      primary: 'whirlwind',
    };
  }

  function twoFightRun(): RunDef {
    const act = ACTS[0]!;
    return {
      kind: 'stage',
      title: 'Test',
      bg: act.bg,
      actId: 1,
      nodes: [
        { type: 'trash', tier: 1, recLevel: 1 },
        { type: 'trash', tier: 1, recLevel: 1 },
      ],
      trash: [...act.trash],
      elite: act.elite,
      boss: act.boss,
      startNode: 0,
      startEnergy: 1,
      walkTime: STEP,
    };
  }

  it('bumps encounter id and isolates damage per fight node', () => {
    const b = new Battle(twoFightRun(), hero(), mulberry32(42));
    expect(b.encounterId).toBe(0);
    let guard = 0;
    while (b.state !== 'fight' && guard < 40) {
      b.update(STEP);
      guard += 1;
    }
    expect(b.state).toBe('fight');
    expect(b.encounterId).toBe(1);
    const firstId = b.encounterId;
    const base = b.heroDamageDealt;

    // Deal some time in the first pack.
    for (let i = 0; i < 20; i++) b.update(STEP);
    const dmgInFirst = b.encounterDamage;
    expect(b.encounterElapsed).toBeGreaterThan(0);
    expect(dmgInFirst).toBe(b.heroDamageDealt - base);

    // Clear the pack and walk into the next fight.
    guard = 0;
    while (b.encounterId === firstId && guard < 5000) {
      b.update(STEP);
      guard += 1;
    }
    expect(b.encounterId).toBeGreaterThan(firstId);
    expect(b.encounterDamage).toBe(0);
    expect(b.encounterElapsed).toBeGreaterThanOrEqual(0);
  });

  it('keeps run damage and fight time across waves and pauses on walk', () => {
    const run = twoFightRun();
    run.walkTime = 1;
    const b = new Battle(run, hero(), mulberry32(42));
    let guard = 0;
    while (b.state !== 'fight' && guard < 40) {
      b.update(STEP);
      guard += 1;
    }
    expect(b.state).toBe('fight');

    guard = 0;
    while (b.heroDamageDealt <= 0 && b.state === 'fight' && guard < 400) {
      b.update(STEP);
      guard += 1;
    }
    expect(b.heroDamageDealt).toBeGreaterThan(0);
    expect(b.runFightElapsed).toBeGreaterThan(0);

    guard = 0;
    while (b.state === 'fight' && guard < 5000) {
      b.update(STEP);
      guard += 1;
    }
    expect(b.state).toBe('walk');
    const dmgAfterWave = b.heroDamageDealt;
    const elapsedAfterWave = b.runFightElapsed;
    expect(dmgAfterWave).toBeGreaterThan(0);
    expect(elapsedAfterWave).toBeGreaterThan(0);

    b.update(STEP);
    expect(b.state).toBe('walk');
    expect(b.heroDamageDealt).toBe(dmgAfterWave);
    expect(b.runFightElapsed).toBe(elapsedAfterWave);

    guard = 0;
    while (b.state !== 'fight' && guard < 40) {
      b.update(STEP);
      guard += 1;
    }
    expect(b.state).toBe('fight');
    expect(b.encounterId).toBe(2);
    expect(b.heroDamageDealt).toBeGreaterThanOrEqual(dmgAfterWave);
    expect(b.runFightElapsed).toBeGreaterThanOrEqual(elapsedAfterWave);

    guard = 0;
    while (b.heroDamageDealt <= dmgAfterWave && b.state === 'fight' && guard < 400) {
      b.update(STEP);
      guard += 1;
    }
    expect(b.heroDamageDealt).toBeGreaterThan(dmgAfterWave);
    expect(b.runFightElapsed).toBeGreaterThan(elapsedAfterWave);
  });
});

describe('hud-dps CSS', () => {
  it('keeps the readout non-interactive under the quest stack', () => {
    expect(css).toMatch(/\.quest-stack\s*\{[^}]*pointer-events:\s*none/s);
    expect(css).toMatch(/\.hud-dps\s*\{[^}]*pointer-events:\s*none/s);
    expect(css).toMatch(/\.quest-fab\s*\{[^}]*pointer-events:\s*auto/s);
  });

  it('keeps a readable gap under the quest FAB in portrait', () => {
    expect(css).toMatch(/\.quest-stack\s*\{[^}]*--quest-dps-gap:\s*max\(7px,\s*1\.2cqw\)/s);
    expect(css).toMatch(
      /\.hud-dps\s*\{[^}]*top:\s*calc\(var\(--quest-fab-size\)\s*\+\s*var\(--quest-dps-gap\)\)/s,
    );
  });

  it('parks the landscape quest stack under the avatar, not on the Camp row', () => {
    expect(css).toMatch(
      /#frame\.landscape-phone\s+\.quest-stack\s*\{[^}]*top:\s*max\(calc\(0\.4cqh\s*\+\s*min\(9cqw,\s*16cqh\)\s*\+\s*1\.4cqh\),\s*52px\)/s,
    );
    expect(css).toMatch(/#frame\.landscape-phone\s+\.quest-stack\s*\{[^}]*bottom:\s*auto/s);
    expect(css).toMatch(
      /#frame\.landscape-phone\s+\.hud-dps\s*\{[^}]*top:\s*calc\(var\(--quest-fab-size\)\s*\+\s*var\(--quest-dps-gap\)\)/s,
    );
  });

  it('clusters camp chest beside the quest FAB in the same stack', () => {
    const ui = readFileSync(resolve(import.meta.dirname, 'index.ts'), 'utf8');
    expect(ui).toMatch(
      /id="quest-stack"[\s\S]*?id="quest-fab"[\s\S]*?id="camp-chest-fab"[\s\S]*?id="hud-dps"/,
    );
    expect(css).toMatch(
      /\.camp-chest-fab\s*\{[^}]*left:\s*calc\(var\(--quest-fab-size\)\s*\+\s*var\(--quest-fab-gap\)\)/s,
    );
    expect(css).not.toMatch(/\.camp-chest-fab\s*\{[^}]*right:\s*max\(0\.6cqw/s);
    expect(css).not.toMatch(
      /#frame\.landscape-phone\s+\.camp-chest-fab\s*\{[^}]*right:\s*calc\(100%\s*-\s*var\(--ls-stage-pct\)/s,
    );
  });
});
