import { describe, expect, it } from 'vitest';
import {
  CLANFORGED_BANNER_ID,
  clanBannerAssetPath,
  clanShowsClanforged,
  defaultClanCosmetics,
  grantTop3Clanforged,
  sanitizeClanCosmetics,
} from './clanCosmetics';
import type { ClanLeaderboardEntry } from './clan';
import { Game } from './game';
import { mulberry32 } from './rng';
import type { Storage } from './state';

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function row(
  partial: Partial<ClanLeaderboardEntry> & Pick<ClanLeaderboardEntry, 'rank' | 'name'>,
): ClanLeaderboardEntry {
  return {
    score: 1000 - partial.rank * 10,
    wins: 5,
    members: 25,
    isPlayer: false,
    code: partial.code ?? `C${partial.rank}`,
    losses: 1,
    tokens: 20,
    ...partial,
  };
}

describe('clan cosmetics (Clanforged crest)', () => {
  it('sanitizes legacy / junk cosmetic payloads', () => {
    expect(sanitizeClanCosmetics(null)).toEqual(defaultClanCosmetics());
    expect(
      sanitizeClanCosmetics({
        ownedBanners: ['clanforged', 'nope'],
        clanforgedCodes: [' ab12 ', 'AB12', 3],
      }),
    ).toEqual({
      ownedBanners: [CLANFORGED_BANNER_ID],
      clanforgedCodes: ['AB12'],
    });
  });

  it('shows Clanforged for top-3 ranks and permanent owners', () => {
    const empty = defaultClanCosmetics();
    expect(clanShowsClanforged({ rank: 2, cosmetics: empty })).toBe(true);
    expect(clanShowsClanforged({ rank: 4, cosmetics: empty })).toBe(false);
    expect(
      clanShowsClanforged({
        rank: 9,
        code: 'ASH7',
        cosmetics: { ownedBanners: [], clanforgedCodes: ['ASH7'] },
      }),
    ).toBe(true);
    expect(
      clanShowsClanforged({
        rank: 9,
        isPlayer: true,
        playerOwns: true,
        cosmetics: empty,
      }),
    ).toBe(true);
    expect(clanBannerAssetPath(true)).toContain('clanforged-banner');
    expect(clanBannerAssetPath(false)).toContain('clan-hall');
  });

  it('grants Clanforged to season top 3 codes', () => {
    const board = [
      row({ rank: 1, name: 'Alpha', code: 'AAA111', isPlayer: true }),
      row({ rank: 2, name: 'Beta', code: 'BBB222' }),
      row({ rank: 3, name: 'Gamma', code: 'CCC333' }),
      row({ rank: 4, name: 'Delta', code: 'DDD444' }),
    ];
    const { cosmetics, grantedNames } = grantTop3Clanforged(board, defaultClanCosmetics());
    expect(grantedNames).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(cosmetics.ownedBanners).toContain(CLANFORGED_BANNER_ID);
    expect(cosmetics.clanforgedCodes.sort()).toEqual(['AAA111', 'BBB222', 'CCC333']);
  });

  it('inspects living AI clans with top members and banner', () => {
    const game = new Game(memoryStorage(), mulberry32(42));
    game.pickClass('Warrior');
    const board = game.localLivingClanBoard();
    expect(board.length).toBeGreaterThan(0);
    const top = board[0]!;
    const view = game.inspectClanFromBoard(top);
    expect(view.name).toBe(top.name);
    expect(view.rank).toBe(1);
    expect(view.hasClanforged).toBe(true);
    expect(view.bannerPath).toContain('clanforged');
    expect(view.topMembers.length).toBeGreaterThan(0);
    expect(view.wins).toBe(top.wins);
  });

  it('lists at most 3 top members by fight CP with real names', async () => {
    const { CLAN_CREATE_COST } = await import('./clan');
    const { CLAN_INSPECT_TOP_MEMBERS } = await import('./game');
    const game = new Game(memoryStorage(), mulberry32(19));
    game.pickClass('Mage');
    game.save.crystals = CLAN_CREATE_COST;
    await game.createClan('Inspect Wolves');
    expect(game.fillAiClanRoster()).toBeNull();
    expect(game.save.clan!.members.length).toBeGreaterThan(3);

    const board = game.localLivingClanBoard();
    const mine = board.find((e) => e.isPlayer)!;
    const playerView = game.inspectClanFromBoard(mine);
    expect(playerView.topMembers.length).toBe(CLAN_INSPECT_TOP_MEMBERS);
    expect(playerView.topMembers.every((m) => m.name.trim().length > 0)).toBe(true);
    const cps = playerView.topMembers.map((m) => m.cp);
    expect(cps).toEqual([...cps].sort((a, b) => b - a));

    const ai = board.find((e) => !e.isPlayer)!;
    const aiView = game.inspectClanFromBoard(ai);
    expect(aiView.source).toBe('living-ai');
    expect(aiView.topMembers.length).toBe(CLAN_INSPECT_TOP_MEMBERS);
    expect(aiView.topMembers[0]!.name.trim().length).toBeGreaterThan(0);

    // Live standings without a matching living code: no invented roster / no placeholder payload.
    const liveOnly = game.inspectClanFromBoard(
      {
        rank: 9,
        name: 'Unknown Hall',
        score: 10,
        wins: 1,
        members: 2,
        isPlayer: false,
        code: 'ZZZZ99',
      },
      { live: true },
    );
    expect(liveOnly.topMembers).toEqual([]);
    expect(liveOnly.source).toBe('live');
  });

  it('persists Clanforged cosmetics across character reset', () => {
    const game = new Game(memoryStorage(), mulberry32(7));
    game.pickClass('Rogue');
    const board = game.localLivingClanBoard();
    const topCode = board[0]!.code!;
    game.grantSeasonTop3Clanforged(board);
    expect(game.save.clanCosmetics.clanforgedCodes).toContain(topCode.toUpperCase());
    game.resetCharacterLocal();
    expect(game.save.clanCosmetics.clanforgedCodes).toContain(topCode.toUpperCase());
    expect(
      game.clanHasClanforgedBanner({ code: topCode, rank: 99, isPlayer: false }),
    ).toBe(true);
  });
});
