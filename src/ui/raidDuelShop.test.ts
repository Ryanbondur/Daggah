import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { raidDuelOpponentLabel } from '../game/raidDuelClient';
import { Game } from '../game/game';
import { SHOP_CLAN_CHEST_DAY_CAP, SHOP_CLAN_CHEST_PRICE } from '../game/shop';
import { renderAdventure, renderCamp } from './panes';
import type { UIContext } from './context';

function ctx(game: Game): UIContext {
  return {
    game,
    tab: 'camp',
    campPane: 'shop',
    clanPane: 'hall',
    clanHallSection: 'overview',
    clanHallEnter: false,
    adventureDiff: 'normal',
    adventureFocusAct: null,
    clanBoardLive: null,
    clanBoardSeasonId: 0,
    clanBoardSource: 'local',
    simplifiedMenus: false,
    setTab: () => undefined,
    render: () => undefined,
    openModal: () => document.createElement('div'),
    closeModal: () => undefined,
    openDailyShop: () => undefined,
    refreshClanBoard: () => undefined,
    ensureStage: async () => undefined,
  } as unknown as UIContext;
}

describe('Raid duel shop + Adventure entry', () => {
  it('shows Clan chest SKU at 12k with 2/day cap copy', () => {
    const game = new Game();
    game.save.stagesCleared = 45;
    game.save.gold = 50_000;
    const html = renderCamp(ctx(game));
    expect(html).toContain('Clan chest');
    expect(html).toMatch(/12,?000/);
    expect(html).toContain(`/${SHOP_CLAN_CHEST_DAY_CAP} today`);
    void SHOP_CLAN_CHEST_PRICE;
    expect(html).toContain('data-action="shop-clan-chest"');
  });

  it('locks Raid duel before Act 9 and queues after', () => {
    const locked = new Game();
    locked.save.stagesCleared = 40;
    locked.save.gold = 50_000;
    expect(renderAdventure(ctx(locked))).toContain('Locked');
    expect(renderAdventure(ctx(locked))).toContain('Act 9');

    const ready = new Game();
    ready.save.stagesCleared = 45;
    ready.save.gold = 50_000;
    const html = renderAdventure(ctx(ready));
    expect(html).toContain('Raid duel');
    expect(html).toContain('data-action="raid-duel-queue"');
    expect(html).not.toContain('>Locked<');
  });

  it('shows an opponent name and hides raw match or user ids', () => {
    expect(raidDuelOpponentLabel('Rowan')).toBe('Rowan');
    expect(raidDuelOpponentLabel('')).toBe('your opponent');
    expect(raidDuelOpponentLabel('rdm_303e89aee7de4659b3')).toBe('your opponent');
    expect(raidDuelOpponentLabel('3a71aac4-cee4-4e0f-b787-1d22c19a1f87')).toBe('your opponent');
    expect(raidDuelOpponentLabel('Mira', ['Mira'])).toBe('your opponent');
  });

  it('keeps raid duel sheets opaque with ink text on parchment', () => {
    const css = readFileSync(resolve(import.meta.dirname, '../style.css'), 'utf8');
    expect(css).toMatch(/\.dim\.raid-duel-dim\s*\{[^}]*animation:\s*none/s);
    expect(css).toMatch(/\.dim\.raid-duel-dim\s*\{[^}]*opacity:\s*1/s);
    expect(css).toMatch(/\.raid-duel-sheet[\s\S]*?color:\s*#1c1814/);
    expect(css).toMatch(/\.raid-duel-sheet\s*\{[^}]*background-color:\s*#ead9b8/s);
  });

  it('centers raid duel sheet title, stake line, and buttons', () => {
    const css = readFileSync(resolve(import.meta.dirname, '../style.css'), 'utf8');
    expect(css).toMatch(/\.raid-duel-sheet\s*\{[^}]*text-align:\s*center/s);
    expect(css).toMatch(/\.raid-duel-sheet h2,[\s\S]*?text-align:\s*center/);
    expect(css).toMatch(/\.raid-duel-sheet \.btns\s*\{[^}]*justify-content:\s*center/s);
    expect(css).toMatch(/\.raid-duel-sheet \.btns \.btn,[\s\S]*?flex:\s*1 1 0/);
  });
});
