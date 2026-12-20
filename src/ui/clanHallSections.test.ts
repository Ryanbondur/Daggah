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

describe('clan hall sections', () => {
  it('keeps clan, battle, and roster actions in separate sections', async () => {
    const game = new Game(memoryStorage(), mulberry32(3));
    game.pickClass('Warrior');
    game.save.crystals = CLAN_CREATE_COST;
    game.save.stagesCleared = CLAN_QUEUE_FLOOR_STAGES;
    game.save.level = 20;
    expect(await game.createClan('Nightscar')).toBeNull();
    expect(game.fillAiClanRoster()).toBeNull();
    expect(game.clan?.members.length).toBe(CLAN_MAX_SIZE);

    const overview = renderClan(ctx(game, 'overview'));
    expect(overview).toContain('data-section="overview"');
    expect(overview).toContain('data-section="battle"');
    expect(overview).toContain('data-section="roster"');
    expect(overview).toContain('data-section="season"');
    expect(overview).toContain('aria-selected="true"');
    expect(overview).toContain('class="btn gold clan-sec"');
    expect(overview).toContain('class="btn stone clan-sec"');
    expect(overview).toContain('Invite');
    expect(overview).toContain('Copy code');
    expect(overview).toContain('Leave clan');
    expect(overview).not.toContain('Queue 4v4');
    expect(overview).not.toContain('Fill with AI');
    expect(overview).not.toContain('Start Clan Raid');

    const battle = renderClan(ctx(game, 'battle', true));
    expect(battle).toContain('data-enter="1"');
    expect(battle).toContain('Queue 4v4');
    expect(battle).toContain('Queue vs AI');
    expect(battle).toContain('data-action="clan-queue"');
    expect(battle).toContain('data-action="clan-practice"');
    expect(battle).toContain('Start Clan Raid');
    expect(battle).toContain('Start Clan Dungeon Raid');
    expect(battle).toContain('data-action="clan-dungeon-raid"');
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
    expect(season).toContain('Season board');
    expect(season).toContain('Full standings');
    expect(season).not.toContain('Queue 4v4');
    expect(season).not.toContain('Fill with AI');
  });

  it('keeps create, join, and practice when the hall is empty', () => {
    const game = new Game(memoryStorage(), mulberry32(5));
    game.pickClass('Mage');
    const overview = renderClan(ctx(game, 'overview'));
    expect(overview).toContain('data-action="clan-create"');
    expect(overview).toContain('data-action="clan-join"');
    expect(overview).not.toContain('Queue vs AI');
    const battle = renderClan(ctx(game, 'battle'));
    expect(battle).toContain('Queue vs AI');
    expect(battle).toContain('data-action="clan-practice"');
    const roster = renderClan(ctx(game, 'roster'));
    expect(roster).toContain('No clan');
    expect(roster).not.toContain('Fill with AI');
  });
});
