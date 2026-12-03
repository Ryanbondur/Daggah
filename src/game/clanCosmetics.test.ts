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

  it('persists Clanforged cosmetics across season reset', () => {
    const game = new Game(memoryStorage(), mulberry32(7));
    game.pickClass('Rogue');
    const board = game.localLivingClanBoard();
    const topCode = board[0]!.code!;
    game.grantSeasonTop3Clanforged(board);
    expect(game.save.clanCosmetics.clanforgedCodes).toContain(topCode.toUpperCase());
    game.resetSeasonLocal();
    expect(game.save.clanCosmetics.clanforgedCodes).toContain(topCode.toUpperCase());
    expect(
      game.clanHasClanforgedBanner({ code: topCode, rank: 99, isPlayer: false }),
    ).toBe(true);
  });
});
