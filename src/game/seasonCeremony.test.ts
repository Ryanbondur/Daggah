import { describe, expect, it } from 'vitest';
import { DEFAULT_LOADOUT } from '../data/skills';
import { CLAN_CREATE_COST } from './clan';
import { Game } from './game';
import { mulberry32 } from './rng';
import { defaultSeasonLegacy } from './seasonCeremony';
import {
  GLOBAL_SEASON_EPOCH_MS,
  GLOBAL_SEASON_LENGTH_MS,
} from './seasonClock';
import { alignSaveToGlobalSeason } from './seasonReset';
import { defaultSave, normalizeParsedSave, type Storage } from './state';

const EPOCH = GLOBAL_SEASON_EPOCH_MS;
const LENGTH = GLOBAL_SEASON_LENGTH_MS;

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

describe('season ceremony', () => {
  it('banks unclaimed marks and titles once, and keeps claimed marks', () => {
    const save = defaultSave(EPOCH);
    save.level = 14;
    save.classPicked = true;
    save.stagesCleared = 25;
    save.clanWins = 10;
    save.seasonLoginDays = ['a', 'b', 'c', 'd', 'e'];
    save.dungeons = { apex: { cleared: true, clears: 20 } };
    save.seasonClaimed = ['login-5'];
    save.seasonLegacy = {
      ...defaultSeasonLegacy(),
      marks: 50,
      titles: ['login-5'],
    };
    save.season = { seasonId: 1, startedAt: EPOCH, endsAt: EPOCH + LENGTH };

    const rolled = alignSaveToGlobalSeason(save, EPOCH + LENGTH);
    expect(rolled.rolled).toBe(true);
    expect(rolled.save.level).toBe(1);
    expect(rolled.save.seasonClaimed).toEqual([]);
    expect(rolled.save.season.seasonId).toBe(2);
    // 50 already claimed + Campaigner 100 + Warlord 150 + dungeon 200.
    expect(rolled.save.seasonLegacy.marks).toBe(500);
    expect(rolled.save.seasonLegacy.titles).toEqual(
      expect.arrayContaining(['login-5', 'clear-act-5', 'wins-10']),
    );
    expect(rolled.save.seasonLegacy.titles.filter((id) => id === 'login-5')).toHaveLength(1);
    const pending = rolled.save.seasonLegacy.pending;
    expect(pending?.seasonId).toBe(1);
    expect(pending?.personal.marksEarned).toBe(500);
    expect(pending?.personal.marksTotal).toBe(500);
    expect(pending?.personal.titlesEarned).toEqual(
      expect.arrayContaining(['Recruit', 'Campaigner', 'Warlord']),
    );
    expect(pending?.personal.level).toBe(14);
    expect(pending?.personal.stagesCleared).toBe(25);
    expect(pending?.personal.dungeonClears).toBe(20);
    expect(rolled.save.seasonLegacy.hallOfFame).toHaveLength(1);

    const again = alignSaveToGlobalSeason(rolled.save, EPOCH + LENGTH + 5_000);
    expect(again.rolled).toBe(false);
    expect(again.save.seasonLegacy.marks).toBe(500);
    expect(again.save.seasonLegacy.hallOfFame).toHaveLength(1);
    expect(again.save.level).toBe(1);
  });

  it('backfills marks and titles from claims when the legacy block is missing', () => {
    const save = defaultSave(EPOCH);
    save.seasonClaimed = ['login-5', 'wins-10'];
    const raw = JSON.parse(JSON.stringify(save)) as Record<string, unknown>;
    delete raw.seasonLegacy;
    const loaded = normalizeParsedSave(raw, EPOCH);
    expect(loaded?.seasonLegacy.marks).toBe(200);
    expect(loaded?.seasonLegacy.titles).toEqual(expect.arrayContaining(['login-5', 'wins-10']));
  });

  it('rolls an open session at the season end, scales AI teammates, and snapshots the crest', async () => {
    const game = new Game(memoryStorage(), mulberry32(4));
    game.pickClass('Warrior');
    game.save.crystals = CLAN_CREATE_COST;
    await game.createClan('Persist');
    game.save.level = 20;
    game.fillAiClanRoster();
    game.save.clan!.members.push({
      id: 'human_other',
      name: 'Ally',
      heroClass: 'Mage',
      role: 'officer',
      isPlayer: false,
      isAi: false,
      level: 18,
      cp: 900,
      loadout: [...DEFAULT_LOADOUT.Mage],
      primary: null,
    });
    game.ensureLivingAiWorld(EPOCH + 8 * 86_400_000);
    const aiBefore = game.clan!.members.find((m) => m.isAi)!;
    expect(aiBefore.level).toBeGreaterThan(10);
    game.save.clan!.wins = 50_000;
    game.save.clan!.tokens = 50_000;
    game.save.season = { seasonId: 1, startedAt: EPOCH, endsAt: EPOCH + LENGTH };
    game.mode = 'stage';

    const end = EPOCH + LENGTH;
    expect(game.syncGlobalSeason(end - 1)).toBe(false);
    expect(game.save.level).toBe(20);
    expect(game.clan!.members.find((m) => m.id === aiBefore.id)!.level).toBe(aiBefore.level);
    expect(game.mode).toBe('stage');

    expect(game.syncGlobalSeason(end)).toBe(true);
    expect(game.mode).toBe('camp');
    expect(game.save.level).toBe(1);
    expect(game.save.season.seasonId).toBe(2);
    expect(game.clan?.name).toBe('Persist');
    expect(game.clan?.wins).toBe(0);
    const aiAfter = game.clan!.members.find((m) => m.id === aiBefore.id)!;
    expect(aiAfter.name).toBe(aiBefore.name);
    expect(aiAfter.heroClass).toBe(aiBefore.heroClass);
    expect(aiAfter.level).toBe(1);
    expect(aiAfter.isAi).toBe(true);
    const piece = Object.values(aiAfter.gear ?? {})[0];
    expect(piece?.gearLevel).toBe(1);
    const human = game.clan!.members.find((m) => m.id === 'human_other')!;
    expect(human.level).toBe(18);
    expect(human.cp).toBe(900);
    expect(human.isAi).toBe(false);

    const pending = game.pendingSeasonCeremony();
    expect(pending?.seasonId).toBe(1);
    expect(pending?.clan?.name).toBe('Persist');
    expect(pending?.clan?.crest).toBe(true);
    expect(pending?.top3.some((row) => row.isPlayer)).toBe(true);
    expect(pending?.top3.filter((row) => !row.isPlayer).every((row) => row.isAi)).toBe(true);
    expect(game.save.clanCosmetics.ownedBanners).toContain('clanforged');
    const snapCodes = new Set(pending!.top3.map((row) => row.code).filter(Boolean));
    expect(new Set(game.save.clanCosmetics.clanforgedCodes)).toEqual(snapCodes);
    expect(game.save.seasonLegacy.hallOfFame).toHaveLength(1);
    expect(game.save.livingAiWorld).toBeNull();

    game.save.level = 3;
    expect(game.syncGlobalSeason(end + 8_000)).toBe(false);
    expect(game.save.level).toBe(3);
    expect(game.save.seasonLegacy.hallOfFame).toHaveLength(1);
    expect(game.clan!.members.find((m) => m.id === aiBefore.id)!.level).toBe(1);

    game.dismissSeasonCeremony();
    expect(game.pendingSeasonCeremony()).toBeNull();
    expect(game.save.seasonLegacy.hallOfFame).toHaveLength(1);
    expect(game.save.seasonLegacy.marks).toBeGreaterThanOrEqual(0);
  });

  it('keeps a title across the wipe and does not grant its marks twice', () => {
    const game = new Game(memoryStorage(), mulberry32(8));
    game.pickClass('Mage');
    game.save.seasonLoginDays = ['a', 'b', 'c', 'd', 'e'];
    expect(game.claimSeasonMilestone('login-5')).toBeNull();
    expect(game.save.seasonLegacy.marks).toBe(50);
    expect(game.save.seasonLegacy.titles).toEqual(['login-5']);
    game.save.season = { seasonId: 1, startedAt: EPOCH, endsAt: EPOCH + LENGTH };
    expect(game.syncGlobalSeason(EPOCH + LENGTH)).toBe(true);
    expect(game.save.seasonClaimed).toEqual([]);
    expect(game.save.seasonLegacy.marks).toBe(50);
    expect(game.save.seasonLegacy.titles).toEqual(['login-5']);
    game.pickClass('Mage');
    game.save.seasonLoginDays = ['a', 'b', 'c', 'd', 'e'];
    expect(game.claimSeasonMilestone('login-5')).toBeNull();
    expect(game.save.seasonLegacy.marks).toBe(100);
    expect(game.save.seasonLegacy.titles).toEqual(['login-5']);
  });

  it('still counts Queue vs AI toward the clan season record', async () => {
    const game = new Game(memoryStorage(), mulberry32(3));
    game.pickClass('Ranger');
    game.save.crystals = CLAN_CREATE_COST;
    game.save.stagesCleared = 15;
    await game.createClan('Quills');
    game.recruitClanRoster();
    const before = (game.clan?.wins ?? 0) + (game.clan?.losses ?? 0);
    expect(game.queueClanPvp()).toBeNull();
    expect((game.save.clanWins ?? 0) + (game.save.clanLosses ?? 0)).toBe(1);
    expect((game.clan?.wins ?? 0) + (game.clan?.losses ?? 0)).toBe(before + 1);
  });
});
