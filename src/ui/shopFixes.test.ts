/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import { CLAN_VENDOR, Game } from '../game/game';
import { mulberry32 } from '../game/rng';
import type { Storage } from '../game/state';
import type { UIContext } from './context';
import { showClanArmorer, showDungeonKeyBuy } from './modals';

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
    openModal: (html: string) => {
      modalRoot.innerHTML = `<div class="dim">${html}</div>`;
      return modalRoot.querySelector('.dim') as HTMLElement;
    },
    closeModal: () => {
      modalRoot.replaceChildren();
    },
    ensureStage: async () => undefined,
    setTab: () => undefined,
    render: () => undefined,
  } as unknown as UIContext;
}

describe('clan armorer catalog', () => {
  it('lists every Clanforged piece and keeps Nightscar legendaries locked', () => {
    const game = new Game(memoryStorage(), mulberry32(3));
    game.pickClass('Warrior');
    game.save.clanTokens = 200;
    game.save.clanNightscarUnlocked = false;
    const root = document.createElement('div');
    document.body.append(root);
    showClanArmorer(ctx(game, root));
    const rows = [...root.querySelectorAll('.vendor-row')];
    expect(rows).toHaveLength(CLAN_VENDOR.length);
    expect(rows.map((row) => row.textContent)).toEqual(
      expect.arrayContaining(CLAN_VENDOR.map((offer) => expect.stringContaining(offer.label))),
    );
    const locked = rows.filter((row) => row.classList.contains('locked'));
    expect(locked).toHaveLength(CLAN_VENDOR.filter((offer) => offer.nightscarOnly).length);
    expect(root.textContent).toContain('0/1');
  });
});

describe('dungeon key quantity slider', () => {
  it('moves quantity from the slider and updates the crystal cost', () => {
    const game = new Game(memoryStorage(), mulberry32(9));
    game.pickClass('Warrior');
    game.save.keys = 0;
    game.save.crystals = 500;
    game.save.crystalKeysBoughtToday = 0;
    const root = document.createElement('div');
    document.body.append(root);
    showDungeonKeyBuy(ctx(game, root), { dungeonId: 'hollow-crypt', intent: 'enter' });
    const slider = root.querySelector('.key-buy-slider') as HTMLInputElement;
    expect(slider).toBeTruthy();
    expect(slider.disabled).toBe(false);
    slider.value = '3';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    expect(root.querySelector('.key-buy-qty')?.textContent).toBe('3');
    expect(root.querySelector('.key-buy-cost')?.textContent).toContain('150');
    const confirm = root.querySelector('[data-action="confirm"]') as HTMLButtonElement;
    expect(confirm.disabled).toBe(false);
    confirm.click();
    expect(game.save.keys).toBe(3);
    expect(game.save.crystals).toBe(350);
    expect(game.save.crystalKeysBoughtToday).toBe(3);
  });
});
