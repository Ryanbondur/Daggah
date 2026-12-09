import { describe, expect, it } from 'vitest';
import { DEFAULT_LOADOUT } from '../data/skills';
import { SEASON_MS, createClan, defaultSeason } from './clan';
import { alignClanHallSeason, mergeHallForSeason, type ClanData } from './clanAdmit';
import { Game } from './game';
import { mulberry32 } from './rng';
import {
  GLOBAL_SEASON_EPOCH_MS,
  GLOBAL_SEASON_LENGTH_MS,
  SEASON_DAY_MS,
  globalSeasonAt,
  seasonDayNumber,
  seasonWholeDaysLeft,
} from './seasonClock';
import { alignSaveToGlobalSeason } from './seasonReset';
import { defaultSave, type Storage } from './state';

const EPOCH = GLOBAL_SEASON_EPOCH_MS;
const LENGTH = GLOBAL_SEASON_LENGTH_MS;
const DAY8 = EPOCH + 7 * SEASON_DAY_MS;

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

function hall(wins: number, seasonId?: number): ClanData {
  return {
    id: 'c1',
    name: 'Persist',
    code: 'PERS',
    members: [],
    wins,
    losses: 1,
    tokens: 3,
    seasonId,
  };
}

describe('global season clock', () => {
  it('uses one 30-day cycle from the UTC anchor', () => {
    expect(SEASON_MS).toBe(GLOBAL_SEASON_LENGTH_MS);
    expect(new Date(EPOCH).toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(seasonDayNumber(EPOCH)).toBe(1);
    expect(seasonWholeDaysLeft(EPOCH)).toBe(30);
    expect(seasonDayNumber(DAY8)).toBe(8);
    expect(seasonWholeDaysLeft(DAY8)).toBe(23);
  });

  it('gives every client the same window at the same instant', () => {
    const t = DAY8 + 12_345;
    const a = globalSeasonAt(t);
    const b = globalSeasonAt(t);
    expect(a).toEqual(b);
    expect(seasonWholeDaysLeft(t)).toBe(seasonWholeDaysLeft(t));
    expect(seasonDayNumber(t)).toBe(seasonDayNumber(t));
    // A first login on opening day and a first login a week later share the season start.
    expect(defaultSeason(EPOCH)).toEqual(defaultSeason(DAY8));
    expect(defaultSeason(DAY8).startedAt).toBe(EPOCH);
    expect(defaultSeason(DAY8).startedAt).not.toBe(DAY8);
  });

  it('rolls the boundary into the next season and stays on day 30 until then', () => {
    const end = EPOCH + LENGTH;
    expect(globalSeasonAt(end - 1).seasonId).toBe(1);
    expect(seasonDayNumber(end - 1)).toBe(30);
    expect(seasonWholeDaysLeft(end - 1)).toBe(0);
    const next = globalSeasonAt(end);
    expect(next.seasonId).toBe(2);
    expect(next.startedAt).toBe(end);
    expect(next.endsAt).toBe(end + LENGTH);
    expect(seasonDayNumber(end)).toBe(1);
    expect(seasonWholeDaysLeft(end)).toBe(30);
  });

  it('corrects a personal season start without wiping the current season', () => {
    const save = defaultSave(DAY8);
    save.level = 11;
    save.classPicked = true;
    save.stagesCleared = 6;
    save.season = { seasonId: 1, startedAt: DAY8, endsAt: DAY8 + LENGTH };
    const aligned = alignSaveToGlobalSeason(save, DAY8);
    expect(aligned.rolled).toBe(false);
    expect(aligned.patched).toBe(true);
    expect(aligned.save.level).toBe(11);
    expect(aligned.save.stagesCleared).toBe(6);
    expect(aligned.save.classPicked).toBe(true);
    expect(aligned.save.season.seasonId).toBe(globalSeasonAt(DAY8).seasonId);
    expect(aligned.save.season.startedAt).toBe(globalSeasonAt(DAY8).startedAt);
    expect(aligned.save.season.endsAt).toBe(globalSeasonAt(DAY8).endsAt);
    expect(seasonWholeDaysLeft(DAY8)).toBe(23);
    const again = alignSaveToGlobalSeason(aligned.save, DAY8 + 50);
    expect(again.rolled).toBe(false);
    expect(again.save.level).toBe(11);
  });

  it('applies rollover once when the season id is behind, even if several seasons were skipped', () => {
    const save = defaultSave(EPOCH);
    save.level = 9;
    save.classPicked = true;
    save.crystals = 80;
    save.seasonClaimed = ['login-5'];
    save.season = { seasonId: 1, startedAt: EPOCH, endsAt: EPOCH + LENGTH };
    save.clan = createClan(mulberry32(1), 'Persist', {
      heroClass: 'Warrior',
      level: 9,
      cp: 100,
      loadout: [...DEFAULT_LOADOUT.Warrior],
      primary: DEFAULT_LOADOUT.Warrior[0]!,
      humanId: 'human_keep',
      name: 'You',
    });
    save.clan.wins = 4;
    save.clan.losses = 1;
    save.clanHumanId = 'human_keep';
    save.settings.muted = true;

    const jumped = alignSaveToGlobalSeason(save, EPOCH + 2 * LENGTH);
    expect(jumped.rolled).toBe(true);
    expect(jumped.save.season.seasonId).toBe(3);
    expect(jumped.save.season.startedAt).toBe(EPOCH + 2 * LENGTH);
    expect(jumped.save.level).toBe(1);
    expect(jumped.save.crystals).toBe(0);
    expect(jumped.save.classPicked).toBe(false);
    expect(jumped.save.stagesCleared).toBe(0);
    expect(jumped.save.seasonClaimed).toEqual([]);
    expect(jumped.save.clan?.name).toBe('Persist');
    expect(jumped.save.clan?.wins).toBe(0);
    expect(jumped.save.clan?.losses).toBe(0);
    expect(jumped.save.clan?.members.length).toBe(1);
    expect(jumped.save.clanHumanId).toBe('human_keep');
    expect(jumped.save.settings.muted).toBe(true);
    expect(jumped.save.livingAiWorld).toBeNull();

    jumped.save.level = 4;
    jumped.save.classPicked = true;
    const again = alignSaveToGlobalSeason(jumped.save, EPOCH + 2 * LENGTH + 8_000);
    expect(again.rolled).toBe(false);
    expect(again.save.level).toBe(4);
    expect(again.save.clan?.name).toBe('Persist');
  });

  it('does not wipe a save whose season id is ahead of the clock', () => {
    const save = defaultSave(EPOCH);
    save.level = 7;
    save.classPicked = true;
    save.season = { seasonId: 4, startedAt: EPOCH + 99, endsAt: EPOCH + LENGTH };
    const snapped = alignSaveToGlobalSeason(save, EPOCH + 1_000);
    expect(snapped.rolled).toBe(false);
    expect(snapped.save.level).toBe(7);
    expect(snapped.save.season.seasonId).toBe(1);
    expect(snapped.save.season.startedAt).toBe(EPOCH);
  });

  it('rolls a live save once through Game and keeps the clan', () => {
    const game = new Game(memoryStorage(), mulberry32(2));
    game.pickClass('Warrior');
    game.save.level = 12;
    game.save.stagesCleared = 20;
    game.save.crystals = 50;
    game.save.settings.muted = true;
    game.save.clanHumanId = 'human_keep';
    game.save.clan = createClan(mulberry32(3), 'Persist', {
      heroClass: 'Warrior',
      level: 12,
      cp: 400,
      loadout: [...DEFAULT_LOADOUT.Warrior],
      primary: DEFAULT_LOADOUT.Warrior[0]!,
      humanId: 'human_keep',
      name: 'You',
    });
    game.save.clan.wins = 6;
    game.save.clan.losses = 2;
    game.save.clan.tokens = 40;
    game.save.season = {
      seasonId: 1,
      startedAt: EPOCH,
      endsAt: EPOCH + LENGTH,
    };

    const next = EPOCH + LENGTH;
    expect(game.syncGlobalSeason(next)).toBe(true);
    expect(game.save.level).toBe(1);
    expect(game.save.stagesCleared).toBe(0);
    expect(game.save.crystals).toBe(0);
    expect(game.save.classPicked).toBe(false);
    expect(game.clan?.name).toBe('Persist');
    expect(game.clan?.wins).toBe(0);
    expect(game.clan?.losses).toBe(0);
    expect(game.clan?.members.length).toBeGreaterThan(0);
    expect(game.save.clanHumanId).toBe('human_keep');
    expect(game.save.settings.muted).toBe(true);
    expect(game.save.season.seasonId).toBe(2);
    expect(game.save.season.startedAt).toBe(next);

    game.save.level = 4;
    expect(game.syncGlobalSeason(next + 5_000)).toBe(false);
    expect(game.save.level).toBe(4);
    expect(game.clan?.name).toBe('Persist');
  });
});

describe('clan hall global season', () => {
  it('zeroes hall W/L when the stored season is behind and keeps the name', () => {
    const fresh = { ...hall(0, 2), losses: 0, tokens: 0 };
    const merged = mergeHallForSeason(hall(9, 1), fresh, EPOCH + LENGTH);
    expect(merged.name).toBe('Persist');
    expect(merged.code).toBe('PERS');
    expect(merged.wins).toBe(0);
    expect(merged.losses).toBe(0);
    expect(merged.tokens).toBe(0);
    expect(merged.seasonId).toBe(2);
  });

  it('keeps the stronger record inside the same season', () => {
    expect(mergeHallForSeason(hall(2, 1), hall(5, 1), EPOCH + 1_000).wins).toBe(5);
  });

  it('does not let an unstamped client restore last season after rollover', () => {
    const lag = hall(9);
    delete lag.seasonId;
    expect(mergeHallForSeason(hall(5, 1), lag, EPOCH + LENGTH).wins).toBe(0);
    expect(alignClanHallSeason(hall(5, 1), EPOCH + LENGTH).wins).toBe(0);
  });

  it('stamps an unstamped season-1 hall without wiping wins', () => {
    const lag = hall(4);
    delete lag.seasonId;
    const merged = mergeHallForSeason(hall(2, 1), lag, EPOCH + 1_000);
    expect(merged.wins).toBe(4);
    expect(merged.seasonId).toBe(1);
  });
});
