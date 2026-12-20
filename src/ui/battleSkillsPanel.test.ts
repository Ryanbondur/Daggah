/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLASS_PLAYSTYLES } from '../data/skills';
import { Game } from '../game/game';
import type { Storage } from '../game/state';
import { AUTO_CAST_UNLOCK_CLEARS, autoCastUnlocked } from '../game/state';
import type { UIContext } from './context';
import { renderCamp } from './panes';
import {
  battleSkillsHtml,
  patchBattleSkillsControls,
  patchBattleSkillsPanel,
  renderBattleSkillsPanel,
} from './battleSkillsPanel';

const css = readFileSync(resolve(import.meta.dirname, '../style.css'), 'utf8');

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

function ctx(game: Game): UIContext {
  return {
    game,
    campPane: 'gear',
    adventureDiff: 'normal',
    adventureFocusAct: null,
    skillStyle: CLASS_PLAYSTYLES[game.save.heroClass][0],
    skillBarFocus: null,
  } as UIContext;
}

function readyGame(): Game {
  const game = new Game(memoryStorage());
  game.save.classPicked = true;
  game.save.heroClass = 'Warrior';
  game.save.level = 3;
  game.save.loadout = ['cleave', 'whirlwind'];
  game.save.primary = 'whirlwind';
  return game;
}

describe('AUTO unlock cutoff', () => {
  it('has no earlier data unlock, so Act 1 clear is the gate', () => {
    expect(AUTO_CAST_UNLOCK_CLEARS).toBe(5);
    expect(autoCastUnlocked(0)).toBe(false);
    expect(autoCastUnlocked(4)).toBe(false);
    expect(autoCastUnlocked(5)).toBe(true);
  });
});

describe('battle skills panel', () => {
  it('replaces the gear grid while in a fight and restores it after retreat', () => {
    const game = readyGame();
    const idle = renderCamp(ctx(game));
    expect(idle).toContain('gear-grid');
    expect(idle).not.toContain('Skills in use');

    game.startStage();
    const fight = renderCamp(ctx(game));
    expect(fight).toContain('Skills in use');
    expect(fight).toContain('id="battle-skills"');
    expect(fight).toContain('data-action="cast-skill"');
    expect(fight).toContain('data-id="whirlwind"');
    expect(fight).not.toContain('gear-grid');
    expect(fight).toContain('battle-skills-controls');
    expect(fight).toContain('data-action="toggle-auto"');
    expect(fight).toContain('data-action="speed"');

    game.retreat();
    const back = renderCamp(ctx(game));
    expect(back).toContain('gear-grid');
    expect(back).not.toContain('Skills in use');
  });

  it('keeps empty and gated slots locked', () => {
    const html = battleSkillsHtml(['cleave', 'whirlwind'], null, 'whirlwind', false, 1);
    expect(html).toContain('cast-skill empty locked');
    expect(html).toContain('Locked skill slot 3');
    expect(html).toContain('Locked skill slot 4');
    // Whirlwind unlocks at Lv.3, so it stays locked at Lv.1.
    expect(html).not.toContain('data-id="whirlwind"');
    expect(html).toContain('Cleave');
  });

  it('disables the AUTO control on the fight pane through Act 1', () => {
    const game = readyGame();
    game.startStage();
    const html = renderBattleSkillsPanel(ctx(game));
    expect(html).toContain('battle-auto');
    expect(html).toContain('locked');
    expect(html).toContain('AUTO locked');
    expect(html).toMatch(/battle-auto[^>]*disabled/);
    expect(html).toContain('auto-lock');
    expect(html).toContain('<svg');
    expect(html).not.toMatch(/battle-auto[^"]*off/);
  });

  it('keeps the AUTO padlock after a HUD patch', () => {
    const pane = document.createElement('div');
    pane.innerHTML =
      '<button type="button" class="battle-auto off" data-action="toggle-auto">AUTO</button>';
    patchBattleSkillsControls(pane, {
      speed: 1,
      speedLocked: false,
      autoOn: false,
      autoLocked: true,
    });
    const autoBtn = pane.querySelector('.battle-auto');
    expect(autoBtn).toBeInstanceOf(HTMLButtonElement);
    expect((autoBtn as HTMLButtonElement).disabled).toBe(true);
    expect(autoBtn?.querySelector('svg')).not.toBeNull();
    expect(autoBtn?.querySelector('.auto-lock')).not.toBeNull();
    expect(autoBtn?.classList.contains('off')).toBe(false);
    expect(autoBtn?.textContent).toContain('AUTO');
  });

  it('patches cooldown in place without replacing skill buttons', () => {
    const game = readyGame();
    game.save.level = 10;
    game.startStage();
    const battle = game.battle!;
    const root = document.createElement('div');
    root.dataset.structure = '';
    patchBattleSkillsPanel(root, ['cleave', 'whirlwind'], battle, 'whirlwind', false, 10);
    const buttons = [...root.querySelectorAll('.cast-skill')];
    const imgs = [...root.querySelectorAll('img')];
    patchBattleSkillsPanel(root, ['cleave', 'whirlwind'], battle, 'whirlwind', false, 10);
    expect([...root.querySelectorAll('.cast-skill')]).toEqual(buttons);
    expect([...root.querySelectorAll('img')]).toEqual(imgs);
  });
});

describe('battle skills panel CSS', () => {
  it('keeps portrait skill hits large and pads clear of the battle orb', () => {
    expect(css).toMatch(/\.battle-skills\s+\.cast-skill\s*\{[^}]*min-width:\s*56px/s);
    expect(css).toMatch(/\.pane-inner\.battle-skills-pane\s*\{[^}]*padding-bottom:\s*max\(52px/s);
  });

  it('keeps landscape skill hits at the touch floor', () => {
    expect(css).toMatch(
      /#frame\.landscape-phone\s+\.battle-skills\s+\.cast-skill\s*\{[^}]*min-width:\s*var\(--ls-touch\)/s,
    );
  });

  it('does not punch a landscape AUTO well into the pane skill row', () => {
    expect(css).toMatch(
      /#frame\.landscape-phone\s+\.battle-skills\s+\.cast-skill:nth-child\(2\)\s*\{[^}]*margin-right:\s*0/s,
    );
  });

  it('makes locked AUTO grey with a large padlock on the pane and nav', () => {
    expect(css).toMatch(/\.battle-auto\.locked\s*\{[^}]*background:\s*#2a2826/s);
    expect(css).toMatch(/\.battle-auto\.locked\s+\.auto-lock\s*\{[^}]*width:\s*max\(22px,\s*1\.7em\)/s);
    expect(css).toMatch(/\.battle-btn\.auto-locked\s+\.auto-lock\s*\{[^}]*display:\s*grid/s);
    expect(css).toMatch(/\.battle-btn\.fighting\.auto-locked\s+\.frame-img\s*\{[^}]*grayscale\(1\)/s);
  });
});
