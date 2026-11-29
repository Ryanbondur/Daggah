import { describe, expect, it } from 'vitest';
import { Game } from './game';
import { CLAN_CREATE_COST, CLAN_MAX_SIZE } from './clan';
import {
  LIVING_AI_CLAN_COUNT,
  livingClanCanQueue,
  pickLivingAiFightRoster,
  sanitizeLivingAiWorld,
  seedLivingAiClans,
  simulateLivingAiClanActivity,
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
    const world = seedLivingAiClans(rng, 1, 10);
    expect(world.clans.length).toBe(LIVING_AI_CLAN_COUNT);
    for (const clan of world.clans) {
      expect(clan.members.length).toBeGreaterThanOrEqual(4);
      expect(clan.members.length).toBeLessThanOrEqual(CLAN_MAX_SIZE);
      expect(pickLivingAiFightRoster(clan)?.length).toBe(4);
      expect(livingClanCanQueue(clan)).toBe(true);
      expect(clan.wins + clan.losses).toBeGreaterThan(0);
    }
  });

  it('simulates AI-vs-AI matches and moves the board', () => {
    const rng = mulberry32(12);
    const world = seedLivingAiClans(rng, 2, 8, 1_000);
    const before = world.clans.reduce((s, c) => s + c.wins + c.losses, 0);
    const next = simulateLivingAiClanActivity(world, rng, 1_000 + 60_000, { force: true, matches: 4 });
    const after = next.clans.reduce((s, c) => s + c.wins + c.losses, 0);
    expect(after).toBeGreaterThan(before);
    expect(next.simAt).toBe(1_000 + 60_000);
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

    game.save.season.seasonId = 99;
    const b = sanitizeLivingAiWorld(game.save.livingAiWorld, 99, game.save.level, mulberry32(4));
    expect(b.seasonId).toBe(99);
    expect(b.clans[0]?.id).not.toBe(a.clans[0]?.id);
  });

  it('lets Queue vs AI fight a living clan and update its record', async () => {
    const game = new Game(memoryStorage(), mulberry32(55));
    game.pickClass('Mage');
    game.save.crystals = CLAN_CREATE_COST;
    game.save.stagesCleared = 15;
    await game.createClan('Players');
    expect(game.fillAiClanRoster()).toBeNull();
    game.ensureLivingAiWorld();
    const beforeWins = game.save.livingAiWorld!.clans.reduce((s, c) => s + c.wins + c.losses, 0);
    expect(game.queuePractice4v4()).toBeNull();
    const afterWins = game.save.livingAiWorld!.clans.reduce((s, c) => s + c.wins + c.losses, 0);
    expect(afterWins).toBeGreaterThanOrEqual(beforeWins);
    expect(game.mode).toBe('pvp');
  });
});
