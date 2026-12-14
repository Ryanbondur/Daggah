import { describe, expect, it } from 'vitest';
import { CLAN_CREATE_COST } from './clan';
import { Game } from './game';
import { resetCharacterProgress } from './characterReset';
import { mulberry32 } from './rng';
import { defaultSave, type Storage } from './state';

function memoryStorage(seed: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(seed));
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('resetCharacterProgress', () => {
  it('wipes character fields and keeps season + clan record + cosmetics', () => {
    const now = Date.UTC(2026, 0, 15);
    const prev = defaultSave(now);
    prev.classPicked = true;
    prev.heroClass = 'Mage';
    prev.level = 12;
    prev.xp = 40;
    prev.gold = 900;
    prev.crystals = 500;
    prev.dust = 80;
    prev.ascendedSeals = 2;
    prev.stagesCleared = 20;
    prev.currentStage = 18;
    prev.nodeProgress = 2;
    prev.dungeons = { 'hollow-crypt': { cleared: true, clears: 5 } };
    prev.clanTokens = 120;
    prev.clanWins = 7;
    prev.clanLosses = 3;
    prev.clanScoreWins = 5;
    prev.seasonClaimed = ['login-5'];
    prev.seasonLoginDays = ['2026-01-10', '2026-01-11', '2026-01-12'];
    prev.seasonLegacy = {
      marks: 150,
      titles: ['login-5'],
      hallOfFame: [],
      pending: null,
    };
    prev.clanCosmetics = { ownedBanners: ['clanforged'], clanforgedCodes: ['ABCD12'] };
    prev.clan = {
      id: 'c1',
      name: 'Keepers',
      code: 'KEEP01',
      seasonId: prev.season.seasonId,
      wins: 9,
      losses: 2,
      tokens: 300,
      members: [
        {
          id: 'human_1',
          name: 'Hero',
          heroClass: 'Mage',
          level: 12,
          cp: 4000,
          loadout: [],
          primary: null,
          isPlayer: true,
          isAi: false,
          role: 'leader',
        },
      ],
    };
    prev.clanHumanId = 'human_1';
    prev.tutorial = { everCompleted: true, step: 6, skipped: true };

    const next = resetCharacterProgress(prev, now);
    expect(next.classPicked).toBe(false);
    expect(next.level).toBe(1);
    expect(next.xp).toBe(0);
    expect(next.gold).toBe(0);
    expect(next.stagesCleared).toBe(0);
    expect(next.currentStage).toBe(0);
    expect(next.nodeProgress).toBe(0);
    expect(next.dungeons).toEqual({});
    expect(next.bag).toEqual([]);
    expect(next.pending).toEqual([]);
    expect(next.gearPresets.every((p) => p === null)).toBe(true);

    // Season timer / standing / points kept
    expect(next.season).toEqual(prev.season);
    expect(next.seasonClaimed).toEqual(['login-5']);
    expect(next.seasonLoginDays).toEqual(prev.seasonLoginDays);
    expect(next.clanTokens).toBe(120);
    expect(next.clanWins).toBe(7);
    expect(next.clanLosses).toBe(3);
    expect(next.clanScoreWins).toBe(5);
    expect(next.seasonLegacy.marks).toBe(150);

    // Account resources + cosmetics kept
    expect(next.crystals).toBe(500);
    expect(next.dust).toBe(80);
    expect(next.ascendedSeals).toBe(2);
    expect(next.clanCosmetics.ownedBanners).toContain('clanforged');
    expect(next.clanCosmetics.clanforgedCodes).toContain('ABCD12');
    expect(next.tutorial.everCompleted).toBe(true);

    // Clan membership + hall record kept; player row soft-reset
    expect(next.clan?.name).toBe('Keepers');
    expect(next.clan?.wins).toBe(9);
    expect(next.clan?.losses).toBe(2);
    expect(next.clan?.tokens).toBe(300);
    expect(next.clan?.members[0]?.level).toBe(1);
    expect(next.clan?.members[0]?.isPlayer).toBe(true);
  });
});

describe('Game.resetCharacterLocal', () => {
  it('keeps clan record and season window while reopening class pick', async () => {
    const game = new Game(memoryStorage(), mulberry32(4));
    game.pickClass('Warrior');
    game.save.crystals = CLAN_CREATE_COST;
    await game.createClan('Stay');
    game.save.clan!.wins = 4;
    game.save.clan!.losses = 1;
    game.save.clan!.tokens = 55;
    game.save.clanTokens = 40;
    game.save.clanWins = 4;
    game.save.level = 10;
    game.devUnlockThroughAct(4);
    game.save.dungeons['rime-vault'] = { cleared: true, clears: 3 };
    game.save.gold = 200;
    const seasonSnap = { ...game.save.season };
    const marks = game.save.seasonLegacy.marks;

    game.resetCharacterLocal();
    expect(game.save.classPicked).toBe(false);
    expect(game.save.level).toBe(1);
    expect(game.save.stagesCleared).toBe(0);
    expect(game.save.dungeons).toEqual({});
    expect(game.save.gold).toBe(0);
    expect(game.clan?.name).toBe('Stay');
    expect(game.clan?.wins).toBe(4);
    expect(game.clan?.losses).toBe(1);
    expect(game.clan?.tokens).toBe(55);
    expect(game.save.clanTokens).toBe(40);
    expect(game.save.clanWins).toBe(4);
    expect(game.save.season).toEqual(seasonSnap);
    expect(game.save.seasonLegacy.marks).toBe(marks);
  });
});
