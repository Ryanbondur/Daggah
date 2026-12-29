import { describe, expect, it } from 'vitest';
import { CLAN_CREATE_COST, CLAN_MAX_SIZE } from '../game/clan';
import { CLAN_QUEUE_FLOOR_STAGES } from '../game/clanBrackets';
import { Game } from '../game/game';
import { mulberry32 } from '../game/rng';
import type { Storage } from '../game/state';
import type { ClanHallSection, UIContext } from './context';
import { renderClan } from './panes';

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

function ctx(game: Game, section: ClanHallSection, enter = false): UIContext {
  return {
    game,
    clanPane: 'hall',
    clanHallSection: section,
    clanHallEnter: enter,
    clanBoardLive: null,
    clanBoardSource: 'local',
    clanBoardSeasonId: null,
    clanBoardError: null,
    refreshClanBoard() {},
  } as UIContext;
}

describe('clan hall hub', () => {
  it('lists Battle, Roster, Season, Services, and options as rows and opens each as its own page', async () => {
    const game = new Game(memoryStorage(), mulberry32(3));
    game.pickClass('Warrior');
    game.save.crystals = CLAN_CREATE_COST;
    game.save.stagesCleared = CLAN_QUEUE_FLOOR_STAGES;
    game.save.level = 20;
    expect(await game.createClan('Nightscar')).toBeNull();
    expect(game.fillAiClanRoster()).toBeNull();
    expect(game.clan?.members.length).toBe(CLAN_MAX_SIZE);

    const hub = renderClan(ctx(game, 'overview'));
    expect(hub).toContain('class="hub-list"');
    for (const section of ['battle', 'roster', 'season', 'manage']) {
      expect(hub).toContain(`data-action="clan-section" data-section="${section}"`);
    }
    expect(hub).toContain('data-action="clan-pane" data-pane="town"');
    expect(hub).toContain('Nightscar');
    expect(hub).not.toContain('clan-sec"');
    expect(hub).not.toContain('class="clan-subs');
    expect(hub).not.toContain('Queue 4v4');
    expect(hub).not.toContain('Fill with AI');
    expect(hub).not.toContain('Leave clan');
    expect(hub).not.toContain('data-action="clan-back"');

    const battle = renderClan(ctx(game, 'battle', true));
    expect(battle).toContain('data-action="clan-back"');
    expect(battle).toContain('data-enter="1"');
    expect(battle).toContain('Queue 4v4');
    expect(battle).toContain('Queue vs AI');
    expect(battle).toContain('data-action="clan-queue"');
    expect(battle).toContain('data-action="clan-practice"');
    expect(battle).toContain('Start Clan Raid');
    expect(battle).not.toContain('Clear Nightscar Depths (Act 10) to unlock Clan Raid.');
    expect(battle).toContain('Start Clan Dungeon Raid');
    expect(battle).toContain('Start Clan Dungeon Raid 2');
    expect(battle).toContain('Start Clan Dungeon Raid 3');
    expect(battle).toContain('data-action="clan-dungeon-raid"');
    expect(battle).toContain('data-tier="2"');
    expect(battle).toContain('data-tier="3"');
    expect(battle).not.toContain('Clear Clan Dungeon Raid to unlock Clan Dungeon Raid 2.');
    expect(battle).not.toContain('Clear Clan Dungeon Raid 2 to unlock Clan Dungeon Raid 3.');
    expect(battle).not.toContain('Need 2 Legendary Voidscar');
    expect(battle).toContain('Team CP');
    expect(battle).toContain('clan-token-line');
    expect(battle).not.toContain('Leave clan');
    expect(battle).not.toContain('Fill with AI');

    const roster = renderClan(ctx(game, 'roster'));
    expect(roster).toContain('>Roster<');
    expect(roster).toContain('Fill with AI');
    expect(roster).toContain('data-action="clan-recruit"');
    expect(roster).toContain(`${CLAN_MAX_SIZE}/${CLAN_MAX_SIZE}`);
    expect(roster).toContain('Roster ready');
    expect(roster).toContain('clan-member');
    expect(roster).not.toContain('Queue 4v4');
    expect(roster).not.toContain('Leave clan');

    const season = renderClan(ctx(game, 'season'));
    expect(season).toContain('Clan Leaderboard');
    expect(season).toContain('data-action="clan-back"');
    expect(season).not.toContain('Queue 4v4');
    expect(season).not.toContain('Fill with AI');

    const manage = renderClan(ctx(game, 'manage'));
    expect(manage).toContain('Clan options');
    expect(manage).toContain('Invite');
    expect(manage).toContain('Copy code');
    expect(manage).toContain('Leave clan');
    expect(manage).not.toContain('Queue 4v4');
  });

  it('makes Join the one action on an empty hall and tucks Create behind its own entry', () => {
    const game = new Game(memoryStorage(), mulberry32(5));
    game.pickClass('Mage');
    const hub = renderClan(ctx(game, 'overview'));
    expect(hub).toContain('data-action="clan-join"');
    expect(hub).toContain('data-action="clan-request"');
    expect(hub).toContain('data-action="clan-create-toggle"');
    expect(hub).not.toContain('data-action="clan-create"');
    expect(hub).not.toContain('Queue vs AI"');

    const open = renderClan({ ...ctx(game, 'overview'), clanCreateOpen: true } as UIContext);
    expect(open).toContain('data-action="clan-create"');
    expect(open).toContain('id="clan-name"');

    const battle = renderClan(ctx(game, 'battle'));
    expect(battle).toContain('Queue vs AI');
    expect(battle).toContain('data-action="clan-practice"');
    const roster = renderClan(ctx(game, 'roster'));
    expect(roster).toContain('No clan');
    expect(roster).not.toContain('Fill with AI');
  });

  it('keeps the four hall tabs when simplified menus are off', async () => {
    const game = new Game(memoryStorage(), mulberry32(7));
    game.pickClass('Warrior');
    game.save.settings.simplifiedMenus = false;
    const html = renderClan(ctx(game, 'overview'));
    expect(html).toContain('class="btn gold clan-sec"');
    expect(html).toContain('class="btn stone clan-sec"');
    expect(html).toContain('data-action="clan-create"');
  });
});
