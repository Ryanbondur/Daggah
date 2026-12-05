import { describe, expect, it } from 'vitest';
import { Game } from './game';
import { CLAN_CREATE_COST, CLAN_MAX_SIZE, findAiToReplace } from './clan';
import {
  LIVING_AI_CLAN_COUNT,
  LIVING_AI_CLAN_NAMES,
  applySeasonSimStats,
  claimLivingAiClanByCode,
  computeSeasonSimRecord,
  expectedSimMatchesByDay,
  findLivingAiClan,
  formatLivingAiActivity,
  livingAiClanToHall,
  livingAiPowerBias,
  livingAiStrengthBand,
  livingClanCanQueue,
  livingClanFightCp,
  mergeClanRecord,
  pickLivingAiFightRoster,
  pickLivingAiOpponent,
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
    expect(LIVING_AI_CLAN_COUNT).toBeGreaterThanOrEqual(24);
    expect(LIVING_AI_CLAN_COUNT).toBeLessThanOrEqual(32);
    expect(LIVING_AI_CLAN_NAMES.length).toBeGreaterThanOrEqual(LIVING_AI_CLAN_COUNT);
    expect(world.clans.length).toBe(LIVING_AI_CLAN_COUNT);
    const names = new Set(world.clans.map((c) => c.name));
    expect(names.size).toBe(LIVING_AI_CLAN_COUNT);
    for (const clan of world.clans) {
      expect(clan.members.length).toBe(CLAN_MAX_SIZE);
      expect(pickLivingAiFightRoster(clan)?.length).toBe(4);
      expect(livingClanCanQueue(clan)).toBe(true);
      expect(clan.fightCp).toBeGreaterThan(0);
      expect(clan.wins + clan.losses).toBeGreaterThan(0);
    }
  });

  it('spreads fight CP across weak/mid/strong bands and within halls', () => {
    const rng = mulberry32(41);
    const world = seedLivingAiClans(rng, 1, 12, Date.now(), 1);
    expect(livingAiPowerBias(0)).toBeLessThanOrEqual(-4);
    expect(livingAiPowerBias(LIVING_AI_CLAN_COUNT - 1)).toBeGreaterThanOrEqual(5);
    expect(livingAiStrengthBand(0)).toBe('weak');
    expect(livingAiStrengthBand(Math.floor(LIVING_AI_CLAN_COUNT / 2))).toBe('mid');
    expect(livingAiStrengthBand(LIVING_AI_CLAN_COUNT - 1)).toBe('strong');

    const fightCps = world.clans.map((c) => c.fightCp).sort((a, b) => a - b);
    const weakest = fightCps[0]!;
    const strongest = fightCps[fightCps.length - 1]!;
    expect(strongest).toBeGreaterThan(weakest * 1.15);

    const mid = world.clans[Math.floor(world.clans.length / 2)]!;
    const memberCps = mid.members.map((m) => m.cp);
    expect(Math.max(...memberCps)).toBeGreaterThan(Math.min(...memberCps));
  });

  it('matchmaking draws from a soft CP band of living rivals', () => {
    const rng = mulberry32(88);
    const world = seedLivingAiClans(rng, 2, 11, Date.now(), 5);
    const midCp = world.clans[Math.floor(world.clans.length / 2)]!.fightCp;
    const seen = new Set<string>();
    for (let i = 0; i < 24; i++) {
      const hit = pickLivingAiOpponent(world, midCp, mulberry32(1000 + i));
      expect(hit).not.toBeNull();
      seen.add(hit!.clan.id);
    }
    // Wider pool + soft band should yield more than one face across sessions.
    expect(seen.size).toBeGreaterThan(1);
  });

  it('tops up legacy short worlds to the current pool with full halls', () => {
    const rng = mulberry32(21);
    const legacy = seedLivingAiClans(rng, 3, 9, 5_000, 4);
    // Simulate an older 8-clan save with partial rosters.
    legacy.clans = legacy.clans.slice(0, 8).map((c, i) => ({
      ...c,
      members: c.members.slice(0, 6 + (i % 3)),
      playedWins: i === 0 ? 2 : 0,
      playedLosses: i === 0 ? 1 : 0,
      playedTokens: i === 0 ? 45 : 0,
    }));
    const keptId = legacy.clans[0]!.id;
    const keptName = legacy.clans[0]!.name;
    const next = sanitizeLivingAiWorld(legacy, 3, 9, mulberry32(22), 6_000, 4);
    expect(next.clans.length).toBe(LIVING_AI_CLAN_COUNT);
    expect(next.clans.every((c) => c.members.length === CLAN_MAX_SIZE)).toBe(true);
    const kept = next.clans.find((c) => c.id === keptId);
    expect(kept?.name).toBe(keptName);
    expect(kept?.playedWins).toBe(2);
    expect(kept?.playedLosses).toBe(1);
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
    const playerCode = game.save.clan!.code;
    const playerMembers = game.save.clan!.members.length;
    game.ensureLivingAiWorld();
    expect(game.save.clan?.code).toBe(playerCode);
    expect(game.save.clan?.members.length).toBe(playerMembers);
    expect(game.save.livingAiWorld!.clans.length).toBe(LIVING_AI_CLAN_COUNT);
    expect(game.save.livingAiWorld!.clans.every((c) => c.code !== playerCode)).toBe(true);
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
    // Player hall unchanged by living-AI seed / fight bookkeeping.
    expect(game.save.clan?.code).toBe(playerCode);
    expect(game.save.clan?.members.length).toBe(playerMembers);
  });

  it('puts living AI clans on the local board competing by season score', () => {
    const game = new Game(memoryStorage(), mulberry32(77));
    game.pickClass('Warrior');
    const board = game.localLivingClanBoard();
    expect(board.length).toBe(LIVING_AI_CLAN_COUNT);
    expect(board[0]!.rank).toBe(1);
    expect(board.every((e) => !e.isPlayer)).toBe(true);
    const scores = board.map((e) => e.score);
    for (let i = 1; i < scores.length; i++) {
      expect(scores[i - 1]!).toBeGreaterThanOrEqual(scores[i]!);
    }
    // Force AI-vs-AI so played* moves ranks around the CP curve.
    game.refreshLivingAiActivity({ force: true });
    const after = game.localLivingClanBoard();
    expect(after.length).toBe(LIVING_AI_CLAN_COUNT);
    expect(after.some((e) => (e.wins ?? 0) + (e.losses ?? 0) > 0)).toBe(true);
  });

  it('hybrid season board fills sparse live standings with living AI dens', async () => {
    const game = new Game(memoryStorage(), mulberry32(42));
    game.pickClass('Warrior');
    game.save.crystals = CLAN_CREATE_COST;
    expect(await game.createClan('Champions')).toBeNull();
    const liveSparse = [
      {
        rank: 1,
        name: 'Nameless Clan',
        score: 602,
        wins: 1,
        members: 4,
        isPlayer: false,
        code: 'NMLS',
        losses: 4,
        tokens: 0,
      },
      {
        rank: 2,
        name: 'Champions',
        score: 185,
        wins: 0,
        members: 25,
        isPlayer: true,
        code: game.save.clan!.code,
        losses: 3,
        tokens: 0,
      },
      {
        rank: 3,
        name: 'Clan J6JQ',
        score: 16,
        wins: 0,
        members: 2,
        isPlayer: false,
        code: 'J6JQ',
        losses: 0,
        tokens: 0,
      },
    ];
    const hybrid = game.seasonClanBoard(liveSparse);
    // 3 live humans (incl. player) + 28 AI dens that don't collide by code/name.
    expect(hybrid.length).toBe(LIVING_AI_CLAN_COUNT + 3);
    expect(hybrid.length).toBeGreaterThan(3);
    expect(hybrid.some((e) => e.name === 'Nameless Clan')).toBe(true);
    expect(hybrid.some((e) => e.name === 'Clan J6JQ')).toBe(true);
    expect(hybrid.filter((e) => e.isPlayer)).toHaveLength(1);
    expect(hybrid.find((e) => e.isPlayer)?.code).toBe(game.save.clan!.code);
    const aiNames = new Set(game.save.livingAiWorld!.clans.map((c) => c.name));
    expect(hybrid.filter((e) => aiNames.has(e.name)).length).toBe(LIVING_AI_CLAN_COUNT);
    expect(hybrid[hybrid.length - 1]!.rank).toBe(hybrid.length);
    // Footer range should not read 1–3 when rivals exist.
    expect(hybrid[hybrid.length - 1]!.rank).toBeGreaterThan(3);
  });

  it('finds dens by code case-insensitively and materializes a joinable hall', () => {
    const world = seedLivingAiClans(mulberry32(12), 1, 12, Date.now(), 5);
    const dens = world.clans.find((c) => c.name === 'Mire Fang') ?? world.clans[1]!;
    dens.code = 'AAF9F9';
    dens.wins = 11;
    dens.losses = 4;
    dens.tokens = 90;

    expect(findLivingAiClan(world, { code: 'aaf9f9' })?.id).toBe(dens.id);
    expect(findLivingAiClan(world, { code: 'AaF9f9' })?.name).toBe(dens.name);

    const hall = livingAiClanToHall(dens);
    expect(hall.code).toBe('AAF9F9');
    expect(hall.members).toHaveLength(CLAN_MAX_SIZE);
    expect(hall.members.every((m) => m.isAi)).toBe(true);
    expect(hall.wins).toBe(11);

    const expectedVictim = findAiToReplace(hall.members, 'Mage');
    const claim = claimLivingAiClanByCode(world, 'aaf9f9', {
      heroClass: 'Mage',
      level: 12,
      cp: 2200,
      loadout: [],
      primary: null,
      humanId: 'human_claim_test',
      name: 'Ryan',
    });
    expect(claim.ok).toBe(true);
    if (!claim.ok) return;
    expect(claim.clan.code).toBe('AAF9F9');
    expect(claim.clan.name).toBe(dens.name);
    expect(claim.clan.members).toHaveLength(CLAN_MAX_SIZE);
    expect(claim.clan.members.filter((m) => m.isAi).length).toBe(CLAN_MAX_SIZE - 1);
    expect(claim.clan.members.some((m) => m.id === 'human_claim_test' && m.role === 'leader')).toBe(
      true,
    );
    expect(claim.replacedAi?.id).toBe(expectedVictim?.id);
    expect(claim.world.clans.some((c) => c.id === dens.id)).toBe(false);
    expect(claim.world.clans.length).toBe(LIVING_AI_CLAN_COUNT - 1);
    expect(claim.clan.wins).toBe(11);
  });

  it('lets Game.joinClan succeed with a living dens code and bind standings', async () => {
    const game = new Game(memoryStorage(), mulberry32(77));
    game.pickClass('Warrior');
    const world = game.ensureLivingAiWorld();
    const dens = world.clans[0]!;
    dens.code = 'AAF9F9';
    // Re-sanitize so season-sim wins stick after the code mutation (join also ensure()s).
    game.ensureLivingAiWorld();
    const live = game.save.livingAiWorld!.clans.find((c) => c.code === 'AAF9F9')!;
    const beforeCount = game.save.livingAiWorld!.clans.length;
    const beforeAi = live.members.filter((m) => m.isAi).length;
    const standing = { wins: live.wins, losses: live.losses, tokens: live.tokens, name: live.name };

    expect(await game.joinClan('aaf9f9')).toBeNull();
    expect(game.clan?.code).toBe('AAF9F9');
    expect(game.clan?.name).toBe(standing.name);
    expect(game.clan?.members.length).toBe(CLAN_MAX_SIZE);
    expect(game.clan?.members.filter((m) => m.isAi).length).toBe(beforeAi - 1);
    expect(game.clan?.members.some((m) => m.isPlayer && !m.isAi)).toBe(true);
    expect(game.clan?.wins).toBe(standing.wins);
    expect(game.clan?.losses).toBe(standing.losses);
    expect(game.clan?.tokens).toBe(standing.tokens);
    expect(game.save.livingAiWorld!.clans.length).toBe(beforeCount - 1);
    expect(game.save.livingAiWorld!.clans.some((c) => c.code === 'AAF9F9')).toBe(false);
  });
});
