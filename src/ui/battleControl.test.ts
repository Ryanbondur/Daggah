/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  battleControlKind,
  bindBattleControl,
} from './battleControl';

describe('index wires stable AUTO binding', () => {
  it('delegates battle control via bindBattleControl (not per-tick rebuild)', () => {
    const src = readFileSync(resolve(import.meta.dirname, './index.ts'), 'utf8');
    expect(src).toContain('bindBattleControl');
    expect(src).toContain('activateBattleControl');
    // Toggle must not force a full pane rebuild mid-tap.
    expect(src).toMatch(/case 'toggle-auto':\s*game\.toggleAutoCast\(\)/);
  });
});

describe('battleControlKind', () => {
  it('toggles AUTO during a live fight', () => {
    expect(
      battleControlKind({ mode: 'battle', bracing: false, canSkipPvp: false }),
    ).toBe('toggle-auto');
  });

  it('does not toggle AUTO while the early-stage lock is on', () => {
    expect(
      battleControlKind({ mode: 'battle', bracing: false, canSkipPvp: false, autoLocked: true }),
    ).toBe('auto-locked');
  });

  it('braces when the brace window is open', () => {
    expect(
      battleControlKind({ mode: 'battle', bracing: true, canSkipPvp: false }),
    ).toBe('brace');
  });

  it('starts a fight when idle', () => {
    expect(
      battleControlKind({ mode: 'idle', bracing: false, canSkipPvp: false }),
    ).toBe('start');
  });
});

describe('bindBattleControl', () => {
  function setup() {
    const host = document.createElement('div');
    const btn = document.createElement('button');
    btn.id = 'battle-btn';
    btn.dataset.action = 'battle';
    host.appendChild(btn);
    document.body.appendChild(host);
    const activate = vi.fn();
    const bound = bindBattleControl({
      host,
      isBattleTarget: (t) => !!(t as HTMLElement | null)?.closest?.('[data-action="battle"]'),
      activate,
    });
    return { host, btn, activate, bound };
  }

  it('activates on pointerup after pointerdown on the stable button', () => {
    const { host, btn, activate, bound } = setup();
    btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'touch' }));
    // Simulate a mid-gesture HUD class patch (must not drop the tap).
    btn.classList.toggle('auto-on', false);
    btn.classList.toggle('auto-off', true);
    btn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerType: 'touch' }));
    expect(activate).toHaveBeenCalledTimes(1);

    // Synthetic click must not double-toggle.
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(activate).toHaveBeenCalledTimes(1);
    bound.disconnect();
    host.remove();
  });

  it('still activates every repeated tap', () => {
    const { host, btn, activate, bound } = setup();
    for (let i = 0; i < 5; i++) {
      btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }));
      btn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerType: 'mouse' }));
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }
    expect(activate).toHaveBeenCalledTimes(5);
    bound.disconnect();
    host.remove();
  });

  it('ignores pointerup that did not start on the battle control', () => {
    const { host, btn, activate, bound } = setup();
    host.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'touch' }));
    btn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerType: 'touch' }));
    expect(activate).not.toHaveBeenCalled();
    bound.disconnect();
    host.remove();
  });

  it('falls back to click when pointerup never armed the control', () => {
    const { host, btn, activate, bound } = setup();
    // Pure click path (no prior pointerdown on battle) — keyboard / legacy.
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(activate).toHaveBeenCalledTimes(1);
    bound.disconnect();
    host.remove();
  });
});
