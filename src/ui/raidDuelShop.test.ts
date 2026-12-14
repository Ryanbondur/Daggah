import { describe, expect, it } from 'vitest';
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
});
