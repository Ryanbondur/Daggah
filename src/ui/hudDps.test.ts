import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createHudDpsTracker, formatHudDps, HUD_DPS_WINDOW_S } from './hudDps';

const css = readFileSync(resolve(import.meta.dirname, '../style.css'), 'utf8');

describe('formatHudDps', () => {
  it('keeps one decimal place', () => {
    expect(formatHudDps(23.14)).toBe('23.1');
    expect(formatHudDps(12.65)).toBe('12.7');
    expect(formatHudDps(0)).toBe('0.0');
    expect(formatHudDps(-4)).toBe('0.0');
  });
});

describe('createHudDpsTracker', () => {
  it('reports smoothed DPS over a short rolling window', () => {
    const meter = createHudDpsTracker({ windowSec: 4, smooth: 1 });
    meter.sample(0, 0, true);
    meter.sample(1, 40, true);
    meter.sample(2, 80, true);
    const mid = meter.sample(3, 120, true);
    expect(mid.live).toBe(true);
    expect(mid.value).toBeCloseTo(40, 5);
    expect(mid.text).toBe('40.0');
    expect(meter.sample(0, 0, true).live).toBe(false);
  });

  it('drops damage older than the window', () => {
    const meter = createHudDpsTracker({ windowSec: HUD_DPS_WINDOW_S, smooth: 1 });
    meter.sample(0, 0, true);
    meter.sample(1, 100, true);
    // After the first burst, steady 10 dmg/s inside a later window.
    meter.sample(5, 100, true);
    meter.sample(6, 110, true);
    meter.sample(7, 120, true);
    const late = meter.sample(8, 130, true);
    expect(late.value).toBeCloseTo(7.5, 5);
    expect(late.text).toBe('7.5');
  });

  it('dims to a calm 0.0 placeholder when leaving combat', () => {
    const meter = createHudDpsTracker({ smooth: 1 });
    meter.sample(0, 0, true);
    meter.sample(2, 80, true);
    expect(meter.sample(2, 80, true).value).toBeGreaterThan(0);
    const last = meter.sample(3, 80, false);
    expect(last.live).toBe(false);
    expect(last.text).toBe('0.0');
    expect(last.value).toBe(0);
  });

  it('reset clears the rolling samples', () => {
    const meter = createHudDpsTracker({ smooth: 1 });
    meter.sample(0, 0, true);
    meter.sample(2, 100, true);
    meter.reset();
    const next = meter.sample(0, 0, true);
    expect(next.value).toBe(0);
    expect(next.text).toBe('0.0');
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
    expect(css).toMatch(/\.hud-dps\s*\{[^}]*top:\s*calc\(max\(44px,\s*9\.2cqw\)\s*\+\s*var\(--quest-dps-gap\)\)/s);
  });

  it('parks the landscape quest stack under the avatar, not on the Camp row', () => {
    expect(css).toMatch(
      /#frame\.landscape-phone\s+\.quest-stack\s*\{[^}]*top:\s*max\(calc\(0\.4cqh\s*\+\s*min\(9cqw,\s*16cqh\)\s*\+\s*1\.4cqh\),\s*52px\)/s,
    );
    expect(css).toMatch(/#frame\.landscape-phone\s+\.quest-stack\s*\{[^}]*bottom:\s*auto/s);
    expect(css).toMatch(/#frame\.landscape-phone\s+\.hud-dps\s*\{[^}]*top:\s*calc\(max\(40px/s);
  });
});
