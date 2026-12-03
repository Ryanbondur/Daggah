import { describe, expect, it } from 'vitest';
import { Game } from './game';
import { CLAN_CREATE_COST, CLAN_MAX_SIZE } from './clan';
import {
  LIVING_AI_CLAN_COUNT,
  applySeasonSimStats,
  computeSeasonSimRecord,
  expectedSimMatchesByDay,
  formatLivingAiActivity,
  livingClanCanQueue,
  livingClanFightCp,
  mergeClanRecord,
  pickLivingAiFightRoster,
  sanitizeLivingAiWorld,
  seedLivingAiClans,
  simulateLivingAiClanActivity,
  winChanceFromCpRank,
} from './livingAiClans';
import { mulberry32 } from './rng';
import type { Storage } from './state';

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

describe('living AI clans', () => {
  it('seeds a full world of fight-ready AI clans', () => {
    const rng = mulberry32(9);
    const world = seedLivingAiClans(rng, 1, 10, Date.now(), 1);
    expect(world.clans.length).toBe(LIVING_AI_CLAN_COUNT);
    for (const clan of world.clans) {
      expect(clan.members.length).toBeGreaterThanOrEqual(4);
      expect(clan.members.length).toBeLessThanOrEqual(CLAN_MAX_SIZE);
      expect(pickLivingAiFightRoster(clan)?.length).toBe(4);
      expect(livingClanCanQueue(clan)).toBe(true);
      expect(clan.fightCp).toBeGreaterThan(0);
      expect(clan.wins + clan.losses).toBeGreaterThan(0);
    }
  });

  it('ramps season match volume slowly then faster', () => {
    expect(expectedSimMatchesByDay(1)).toBeLessThan(expectedSimMatchesByDay(10));
    expect(expectedSimMatchesByDay(10)).toBeLessThan(expectedSimMatchesByDay(30));
    expect(expectedSimMatchesByDay(1)).toBeLessThanOrEqual(3);
  });

  it('gives stronger CP a higher expected win chance', () => {
    expect(winChanceFromCpRank(1, 0.5)).toBeGreaterThan(winChanceFromCpRank(0, 0.5));
    const peers = [800, 1200, 1600, 2000];
    const weak = computeSeasonSimRecord('weak', 800, peers, 20);
    const strong = computeSeasonSimRecord('strong', 2000, peers, 20);
    expect(strong.wins / Math.max(1, strong.wins + strong.losses)).toBeGreaterThan(
      weak.wins / Math.max(1, weak.wins + weak.losses),
    );
  });

  it('merges season-sim curve with played results', () => {
    const sim = { wins: 10, losses: 5, tokens: 225 };
    const played = { wins: 2, losses: 1, tokens: 45 };
    expect(mergeClanRecord(sim, played)).toEqual({ wins: 12, losses: 6, tokens: 270 });
  });

  it('formats activity with short chips (not inline fine-print)', () => {
    expect(
      formatLivingAiActivity({
        id: 'a1',
        at: 1,
        seasonDay: 1,
        kind: 'ai-vs-ai',
        winnerName: 'Void Lark Cohort',
        loserName: 'Ashen Pact',
        simulated: true,
      }),
    ).toEqual({ text: 'Void Lark Cohort beat Ashen Pact', chip: 'AI', simulated: true });
    expect(
      formatLivingAiActivity({
        id: 'a2',
        at: 1,
        seasonDay: 1,
        kind: 'season-sim',
        winnerName: 'A',
        loserName: 'B',
        simulated: true,
      }).chip,
    ).toBe('Sim');
    expect(
      formatLivingAiActivity({
        id: 'a3',
        at: 1,
        seasonDay: 1,
        kind: 'vs-player',
        winnerName: 'A',
        loserName: 'B',
        simulated: false,
      }).chip,
    ).toBe('Played');
  });

  it('advances CP season stats with the day and logs distinguishable activity', () => {
    const rng = mulberry32(12);
    let world = seedLivingAiClans(rng, 2, 8, 1_000, 1);
    const day1Wins = world.clans.reduce((s, c) => s + c.wins, 0);
    world = applySeasonSimStats(world, 15, 2_000);
    const day15Wins = world.clans.reduce((s, c) => s + c.wins, 0);
    expect(day15Wins).toBeGreaterThan(day1Wins);
    expect(world.activity.some((a) => a.kind === 'season-sim' && a.simulated)).toBe(true);

    const beforePlayed = world.clans.reduce((s, c) => s + c.playedWins + c.playedLosses, 0);
    world = simulateLivingAiClanActivity(world, rng, 1_000 + 60_000, {
      force: true,
      matches: 4,
      seasonDay: 15,
    });
    const afterPlayed = world.clans.reduce((s, c) => s + c.playedWins + c.playedLosses, 0);
    expect(afterPlayed).toBeGreaterThan(beforePlayed);
    expect(world.activity.some((a) => a.kind === 'ai-vs-ai')).toBe(true);
  });

  it('reseeds when season changes and persists on Game', () => {
    const game = new Game(memoryStorage(), mulberry32(3));
    game.pickClass('Ranger');
    const a = game.ensureLivingAiWorld();
    expect(a.clans.length).toBe(LIVING_AI_CLAN_COUNT);
    expect(game.save.livingAiWorld?.clans[0]?.name).toBeTruthy();

    const board = game.localLivingClanBoard();
    expect(board.length).toBeGreaterThanOrEqual(LIVING_AI_CLAN_COUNT);
    expect(board.every((e) => e.rank >= 1)).toBe(true);
    expect(game.livingAiActivityFeed().length).toBeGreaterThan(0);

    game.save.season.seasonId = 99;
    const b = sanitizeLivingAiWorld(
      game.save.livingAiWorld,
      99,
      game.save.level,
      mulberry32(4),
      Date.now(),
      1,
    );
    expect(b.seasonId).toBe(99);
    expect(b.clans[0]?.id).not.toBe(a.clans[0]?.id);
  });

  it('lets Queue vs AI fight a living clan and update played + activity', async () => {
    const game = new Game(memoryStorage(), mulberry32(55));
    game.pickClass('Mage');
    game.save.crystals = CLAN_CREATE_COST;
    game.save.stagesCleared = 15;
    await game.createClan('Players');
    expect(game.fillAiClanRoster()).toBeNull();
    game.ensureLivingAiWorld();
    const beforePlayed = game.save.livingAiWorld!.clans.reduce(
      (s, c) => s + c.playedWins + c.playedLosses,
      0,
    );
    expect(game.queuePractice4v4()).toBeNull();
    const afterPlayed = game.save.livingAiWorld!.clans.reduce(
      (s, c) => s + c.playedWins + c.playedLosses,
      0,
    );
    expect(afterPlayed).toBeGreaterThan(beforePlayed);
    expect(game.save.livingAiWorld!.activity.some((a) => a.kind === 'vs-player' && !a.simulated)).toBe(
      true,
    );
    expect(game.mode).toBe('pvp');
    expect(livingClanFightCp(game.save.livingAiWorld!.clans[0]!)).toBeGreaterThan(0);
  });
});
