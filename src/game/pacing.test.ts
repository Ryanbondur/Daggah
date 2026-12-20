import { describe, expect, it } from 'vitest';
import { HERO_CLASSES } from '../data/types';
import { clanRaidWeekKey } from './clanRaid';
import {
  CLAN_CREATE_COST,
  CLAN_WEEKLY_DUST,
  CLAN_WEEKLY_TOKENS,
  CLAN_WEEKLY_WINS,
  SEASON_WIN_DAY_CAP,
  TOKEN_DAY_CAP,
  applySeasonWinCap,
  buildAiMember,
  clanSeasonScore,
  countedSeasonWins,
} from './clan';
import { mergePlayerOntoBoard } from './clanBoardClient';
import { CLAN_QUEUE_FLOOR_STAGES } from './clanBrackets';
import { CLAN_VENDOR, Game } from './game';
import { mulberry32 } from './rng';
import { CRYSTAL_KEY_DAY_CAP, defaultSave, normalizeParsedSave, type Storage } from './state';

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

async function clanGame(seed = 4): Promise<Game> {
  const game = new Game(memoryStorage(), mulberry32(seed));
  game.pickClass('Warrior');
  game.save.crystals = CLAN_CREATE_COST;
  game.save.stagesCleared = CLAN_QUEUE_FLOOR_STAGES;
  game.save.level = 20;
  await game.createClan('Pace Wolves');
  game.fillAiClanRoster();
  return game;
}

function weakEnemies(seed = 1) {
  const rng = mulberry32(seed);
  return HERO_CLASSES.map((heroClass) => buildAiMember(rng, heroClass, 1));
}

describe('season win day cap', () => {
  it('counts the first wins of the day and ignores losses', () => {
    let today = 0;
    for (let i = 0; i < SEASON_WIN_DAY_CAP; i++) {
      const next = applySeasonWinCap(today, true);
      expect(next.counted).toBe(true);
      today = next.countedToday;
    }
    expect(today).toBe(SEASON_WIN_DAY_CAP);
    expect(applySeasonWinCap(today, true)).toEqual({ counted: false, countedToday: SEASON_WIN_DAY_CAP });
    expect(applySeasonWinCap(3, false)).toEqual({ counted: false, countedToday: 3 });
    expect(countedSeasonWins(40, 8)).toBe(8);
    expect(clanSeasonScore(countedSeasonWins(40, 8), 0, 0, 4)).toBe(8 * 100 + 4 * 8);
  });

  it('counts Queue vs AI and clan fights toward stats, and caps score wins', async () => {
    const practice = new Game(memoryStorage(), mulberry32(21));
    practice.pickClass('Mage');
    practice.save.stagesCleared = CLAN_QUEUE_FLOOR_STAGES;
    expect(practice.queuePractice4v4()).toBeNull();
    const practiceWon = practice.pvpPlayback!.result.won;
    expect(practice.save.clanWins + practice.save.clanLosses).toBe(1);
    expect((practice.clan?.wins ?? 0) + (practice.clan?.losses ?? 0)).toBe(1);
    if (practiceWon) {
      expect(practice.save.clanWins).toBe(1);
      expect(practice.save.clanScoreWins).toBe(1);
      expect(practice.save.clanWeeklyWins).toBe(1);
    } else {
      expect(practice.save.clanScoreWins).toBe(0);
      expect(practice.save.clanWeeklyWins).toBe(0);
    }
    practice.finishPvpPlayback({ force: true });

    const game = await clanGame();
    const enemies = weakEnemies();
    let wins = 0;
    for (let i = 0; i < 14 && wins <= SEASON_WIN_DAY_CAP; i++) {
      expect(game.queueClanPvp({ enemyRoster: enemies })).toBeNull();
      const won = game.pvpPlayback!.result.won;
      game.finishPvpPlayback({ force: true });
      if (won) wins += 1;
    }
    expect(wins).toBeGreaterThan(SEASON_WIN_DAY_CAP);
    expect(game.save.clanWins).toBe(wins);
    expect(game.clan!.wins).toBe(wins);
    expect(game.save.clanScoreWins).toBe(SEASON_WIN_DAY_CAP);
    expect(game.save.clanScoreWinsToday).toBe(SEASON_WIN_DAY_CAP);
    expect(game.playerClanBoardStanding()?.scoreWins).toBe(SEASON_WIN_DAY_CAP);
    expect(game.playerClanBoardStanding()?.wins).toBe(wins);

    const board = game.localLivingClanBoard();
    const row = board.find((e) => e.isPlayer);
    expect(row?.wins).toBe(wins);
    expect(row?.score).toBe(
      clanSeasonScore(
        SEASON_WIN_DAY_CAP,
        game.clan!.losses ?? 0,
        row?.tokens ?? 0,
        game.clan!.members.length,
        row?.humans ?? 0,
      ),
    );
  });

  it('does not let a higher live win total raise a capped score', () => {
    const merged = mergePlayerOntoBoard(
      [
        {
          rank: 1,
          name: 'Pace Wolves',
          code: 'PACE1',
          score: clanSeasonScore(40, 0, 10, 4),
          wins: 40,
          losses: 0,
          tokens: 10,
          members: 4,
          isPlayer: false,
        },
      ],
      { name: 'Pace Wolves', code: 'PACE1', wins: 40, losses: 0, tokens: 10, members: 4, scoreWins: 8 },
    );
    const mine = merged.find((e) => e.isPlayer);
    expect(mine?.wins).toBe(40);
    expect(mine?.score).toBe(clanSeasonScore(8, 0, 10, 4));
  });

  it('seeds score wins from the hall record on older saves', () => {
    const fresh = defaultSave();
    const {
      clanScoreWins: _a,
      clanScoreWinsToday: _b,
      clanScoreWinsDayKey: _c,
      ...rest
    } = fresh;
    const loaded = normalizeParsedSave({
      ...rest,
      version: 4,
      heroClass: 'Warrior',
      clanWins: 3,
      clan: {
        id: 'c1',
        name: 'Old Hall',
        code: 'OLDHALL',
        wins: 22,
        losses: 1,
        tokens: 40,
        members: [],
      },
    });
    expect(loaded?.clanScoreWins).toBe(22);
    expect(loaded?.clan?.wins).toBe(22);
  });
});

describe('clan armorer pace', () => {
  it('keeps catalog prices and one purchase per day', () => {
    const total = CLAN_VENDOR.reduce((sum, row) => sum + row.cost, 0);
    expect(total).toBe(355);
    expect(total).toBeLessThan(TOKEN_DAY_CAP * 2);
    expect(CLAN_VENDOR).toHaveLength(7);
  });

  it('sells any catalog piece, then blocks a second buy that day', async () => {
    const game = await clanGame();
    game.save.clanTokens = 9999;
    game.save.clanNightscarUnlocked = true;
    game.save.level = 18;
    const day1 = Date.UTC(1970, 0, 1);
    expect(game.buyClanVendor(1, day1)).toBeNull();
    expect(game.buyClanVendor(2, day1)).toMatch(/today/i);
    const day2 = Date.UTC(1970, 0, 2);
    expect(game.buyClanVendor(2, day2)).toBeNull();
  });

  it('cannot finish the catalog in two days', async () => {
    const game = await clanGame();
    game.save.clanTokens = 9999;
    game.save.clanNightscarUnlocked = true;
    game.save.level = 18;
    expect(game.buyClanVendor(0, Date.UTC(1970, 0, 1))).toBeNull();
    expect(game.buyClanVendor(1, Date.UTC(1970, 0, 2))).toBeNull();
    expect(game.save.pending.length + Object.values(game.save.gear).filter((it) => it?.setId === 'clanforged').length).toBe(2);
  });

  it('can collect every Clanforged piece across seven daily buys', async () => {
    const game = await clanGame();
    game.save.clanTokens = 9999;
    game.save.clanNightscarUnlocked = true;
    game.save.level = 18;
    for (let i = 0; i < CLAN_VENDOR.length; i++) {
      const now = Date.UTC(1970, 0, 1 + i);
      expect(game.buyClanVendor(i, now)).toBeNull();
    }
    expect(game.save.pending.filter((it) => it.setId === 'clanforged')).toHaveLength(CLAN_VENDOR.length);
  });

  it('keeps Nightscar legendaries locked until a Nightscar match', async () => {
    const game = await clanGame();
    game.save.clanTokens = 9999;
    game.save.clanNightscarUnlocked = false;
    game.save.level = 18;
    expect(game.buyClanVendor(4, Date.UTC(1970, 0, 1))).toMatch(/Nightscar/i);
    expect(game.buyClanVendor(0, Date.UTC(1970, 0, 1))).toBeNull();
  });
});

describe('crystal key day cap', () => {
  it('stops crystal key buys at the daily cap and resets the next day', () => {
    const game = new Game(memoryStorage(), mulberry32(3));
    game.pickClass('Warrior');
    game.save.keys = 0;
    game.save.crystals = 500;
    expect(CRYSTAL_KEY_DAY_CAP).toBe(4);
    expect(game.buyDungeonKeys(CRYSTAL_KEY_DAY_CAP)).toBeNull();
    expect(game.save.keys).toBe(CRYSTAL_KEY_DAY_CAP);
    expect(game.buyDungeonKeys(1)).toMatch(/Daily cap/i);
    expect(game.save.crystals).toBe(500 - CRYSTAL_KEY_DAY_CAP * 50);
    game.save.crystalKeysDayKey = '1999-01-01';
    expect(game.buyDungeonKeys(1)).toBeNull();
    expect(game.save.crystalKeysBoughtToday).toBe(1);
  });
});

describe('weekly clan goal', () => {
  it('stays locked before the Act 3 queue floor', () => {
    const game = new Game(memoryStorage(), mulberry32(8));
    game.pickClass('Warrior');
    game.save.stagesCleared = 0;
    game.save.level = 1;
    expect(game.clanWeeklyUnlocked()).toBe(false);
    expect(game.claimClanWeekly()).toMatch(/Act 3/);
    expect(game.save.dust).toBe(0);
    expect(game.save.crystals).toBe(0);
  });

  it('pays dust and capped tokens, not crystals, then resets next week', async () => {
    const game = await clanGame(9);
    const crystals = game.save.crystals;
    const enemies = weakEnemies(2);
    let wins = 0;
    for (let i = 0; i < 8 && wins < CLAN_WEEKLY_WINS; i++) {
      expect(game.queueClanPvp({ enemyRoster: enemies })).toBeNull();
      const won = game.pvpPlayback!.result.won;
      game.finishPvpPlayback({ force: true });
      if (won) wins += 1;
    }
    expect(wins).toBe(CLAN_WEEKLY_WINS);
    expect(game.clanWeeklyStatus().ready).toBe(true);
    const tokens = game.save.clanTokens;
    expect(game.claimClanWeekly()).toBeNull();
    expect(game.save.dust).toBe(CLAN_WEEKLY_DUST);
    expect(game.save.clanTokens).toBe(tokens + CLAN_WEEKLY_TOKENS);
    expect(game.save.crystals).toBe(crystals);
    expect(game.claimClanWeekly()).toMatch(/claimed/i);

    const thisWeek = Date.UTC(2026, 10, 16);
    const nextWeek = Date.UTC(2026, 10, 23);
    expect(clanRaidWeekKey(thisWeek)).not.toBe(clanRaidWeekKey(nextWeek));
    game.save.clanWeeklyWeekKey = clanRaidWeekKey(thisWeek);
    game.save.clanWeeklyWins = 2;
    game.save.clanWeeklyClaimed = true;
    const rolled = game.clanWeeklyStatus(nextWeek);
    expect(rolled.wins).toBe(0);
    expect(rolled.claimed).toBe(false);
  });

  it('keeps the weekly token grant inside the day cap', async () => {
    const game = await clanGame(3);
    game.save.clanWeeklyWins = CLAN_WEEKLY_WINS;
    game.save.clanTokensEarnedToday = TOKEN_DAY_CAP - 10;
    const tokens = game.save.clanTokens;
    expect(game.claimClanWeekly()).toBeNull();
    expect(game.save.clanTokens).toBe(tokens + 10);
    expect(game.save.clanTokensEarnedToday).toBe(TOKEN_DAY_CAP);
    expect(game.save.crystals).toBe(0);
  });
});
