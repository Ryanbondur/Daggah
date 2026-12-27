import { describe, expect, it } from 'vitest';
import { Game } from '../game/game';
import { mulberry32 } from '../game/rng';
import type { Storage } from '../game/state';
import type { UIContext } from './context';
import { renderClan } from './panes';
import { ICON } from './svg';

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
    clanPane: 'town',
    clanBoardLive: null,
    clanBoardSource: 'local',
    clanBoardSeasonId: null,
    clanBoardError: null,
    refreshClanBoard() {},
  } as UIContext;
}

function tiles(html: string): string[] {
  return html.match(/<button type="button" class="[^"]*svc-tile[^"]*"/g) ?? [];
}

describe('clan services tiles', () => {
  it('uses one stone tile system and drops the how-to blurbs', () => {
    const game = new Game(memoryStorage(), mulberry32(4));
    game.pickClass('Warrior');
    game.save.gold = 13415;
    game.save.clanTokens = 380;
    game.save.dust = 790;
    const html = renderClan(ctx(game));

    expect(html).toContain('id="svc-heading"');
    expect(html).toContain('>Services<');
    expect(html).toContain('class="svc-grid"');
    // Services is its own page: back arrow and tiles, including Leaderboard.
    expect(html).toContain('data-action="clan-back"');
    expect(html).not.toContain('clan-board-embed');
    expect(html).not.toContain('data-action="settings"');
    expect(tiles(html)).toHaveLength(6);
    expect(html).toContain('data-action="gear-hub"');
    expect(html).toContain('data-action="open-daily-shop"');
    expect(html).toContain('data-action="season-board"');
    expect(html).toContain('data-action="clan-armorer"');
    expect(html).toContain('data-action="quest-hub"');
    expect(html).toContain('data-action="clan-pane" data-pane="board"');
    expect(html).toContain('>Leaderboard<');
    const board = renderClan({ ...ctx(game), clanPane: 'board' } as UIContext);
    expect(board).toContain('Clan Leaderboard');
    expect(board).toContain('data-action="clan-back"');
    expect(board).toContain('>Leaderboard<');
    expect(html).toContain('svc-featured svc-wide');
    expect(html).toContain('0/3 kits');
    expect(html).toContain('380 tokens');
    expect(html).toContain('13,415 gold');
    expect(html).toContain('safe-img svc-ico');
    expect(html).toContain('svc-ico-plate');
    expect(html).toContain('svc-medal');
    expect(html.match(/svc-go/g)?.length).toBe(6);
    expect(html).toContain(ICON.chevron);
    expect(html).not.toContain('one forge');
    expect(html).not.toContain('Milestones reset');
    expect(html).not.toContain('Trade Clan Tokens');
    expect(html).not.toContain('open from any menu');
    expect(html).not.toContain('town-card');
    // Featured Arsenal is wide, and the odd last Leaderboard row spans the grid.
    expect(html.match(/svc-wide/g)?.length).toBe(2);
  });

  it('spans the last tile when simplified menus are off', () => {
    const game = new Game(memoryStorage(), mulberry32(5));
    game.pickClass('Mage');
    game.save.settings.simplifiedMenus = false;
    const html = renderClan(ctx(game));
    expect(html).toContain('data-action="blacksmith"');
    expect(html).toContain('data-action="gear-loadouts"');
    expect(html).toContain('data-action="set-progress"');
    expect(html).not.toContain('data-action="gear-hub"');
    expect(html).not.toContain('Spend dust');
    expect(html).not.toContain('Owned pieces');
    expect(tiles(html)).toHaveLength(7);
    const quest = html.slice(html.indexOf('data-action="quest-hub"') - 180, html.indexOf('data-action="quest-hub"'));
    expect(quest).toContain('svc-wide');
    expect(quest).not.toContain('svc-featured');
  });
});
