/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { STAT_HINT, STAT_LABEL } from '../data/types';
import { Game } from '../game/game';
import type { Storage } from '../game/state';
import type { UIContext } from './context';
import { showHero } from './modals';
import { renderCamp } from './panes';
import { CLASS_PLAYSTYLES } from '../data/skills';

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

function ctx(game: Game, modalRoot: HTMLElement): UIContext {
  return {
    game,
    campPane: 'gear',
    adventureDiff: 'normal',
    adventureFocusAct: null,
    skillStyle: CLASS_PLAYSTYLES[game.save.heroClass][0],
    skillBarFocus: null,
    openModal: (html: string) => {
      modalRoot.innerHTML = `<div class="dim"><div class="modal">${html}</div></div>`;
      return modalRoot.querySelector('.modal') as HTMLElement;
    },
    closeModal: () => {
      modalRoot.replaceChildren();
    },
  } as UIContext;
}

describe('Hero stats button and full sheet', () => {
  it('opens Hero from the portrait and keeps Combat Power on the Gear pane', () => {
    const ui = readFileSync(resolve(import.meta.dirname, './index.ts'), 'utf8');
    expect(ui).toMatch(/type="button" class="avatar" data-action="hero"/);
    const html = renderCamp(ctx(new Game(memoryStorage()), document.createElement('div')));
    expect(html).toContain('gear-combat-readout');
    expect(html).toContain('>Combat Power</span>');
  });

  it('opens a full stats sheet with every clear MMO label and tippable rows', () => {
    document.body.innerHTML = '';
    const root = document.createElement('div');
    document.body.appendChild(root);
    const game = new Game(memoryStorage());
    showHero(ctx(game, root));
    const sheet = root.querySelector('.hero-sheet, .sheet');
    expect(sheet).toBeTruthy();
    const html = sheet!.innerHTML;
    expect(html).toContain('hero-stat-list');
    expect(html).toContain('Combat Power');
    expect(html).toContain(STAT_LABEL.atk);
    expect(html).toContain(STAT_LABEL.def);
    expect(html).toContain(STAT_LABEL.hp);
    expect(html).toContain(STAT_LABEL.energyRegen);
    expect(html).toContain(STAT_LABEL.critRate);
    expect(html).toContain(STAT_LABEL.critDmg);
    expect(html).toContain(STAT_LABEL.haste);
    expect(html).toContain(STAT_LABEL.skillPower);
    expect(html).toContain('Cooldown');
    expect(html).toContain('Set Bonus');
    expect(html).toContain('data-action="stat-tip"');
    expect(html).toContain(STAT_HINT.atk);
    expect(html).toContain(STAT_HINT.critRate);
    const tipRows = root.querySelectorAll('.hero-stat-row[data-action="stat-tip"]');
    expect(tipRows.length).toBeGreaterThanOrEqual(10);
  });

  it('shows a one-line tip when a full-sheet stat row is tapped', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
    const root = document.createElement('div');
    document.body.appendChild(root);
    const game = new Game(memoryStorage());
    showHero(ctx(game, root));
    const row = root.querySelector('.hero-stat-row[data-action="stat-tip"]') as HTMLElement;
    expect(row).toBeTruthy();
    row.click();
    const tip = root.querySelector('.hero-stat-tip');
    expect(tip?.textContent).toBeTruthy();
    expect(tip!.textContent!.length).toBeGreaterThan(8);
    vi.advanceTimersByTime(2300);
    expect(root.querySelector('.hero-stat-tip')).toBeNull();
    vi.useRealTimers();
  });
});
