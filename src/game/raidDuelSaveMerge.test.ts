import { describe, expect, it } from 'vitest';
import {
  clampSuspiciousGoldGain,
  mergeRaidDuelAuthoritativeSave,
} from './raidDuelSaveMerge';

describe('mergeRaidDuelAuthoritativeSave', () => {
  const today = '2026-12-14';
  const wallet = {
    goldSeq: 3,
    matchesToday: 2,
    systemGoldToday: 8000,
    shopChestsToday: 1,
    dayKey: today,
  };

  it('keeps server gold when client seq is stale (post-escrow race)', () => {
    const existing = {
      gold: 38_000,
      raidGoldSeq: 3,
      clanCapePity: 4,
      raidDuelMatchesToday: 2,
      shopClanChestsToday: 1,
    };
    const incoming = {
      gold: 50_000,
      raidGoldSeq: 1,
      level: 20,
      clanCapePity: 0,
      raidDuelMatchesToday: 0,
      shopClanChestsToday: 0,
      raidDuelDayKey: today,
      shopClanChestDayKey: today,
    };
    const { save, mergedGold, reason } = mergeRaidDuelAuthoritativeSave(
      incoming,
      existing,
      wallet,
      today,
    );
    expect(mergedGold).toBe(true);
    expect(reason).toBe('stale_raid_gold_seq');
    expect(save.gold).toBe(38_000);
    expect(save.raidGoldSeq).toBe(3);
    expect(save.raidDuelMatchesToday).toBe(2);
    expect(save.shopClanChestsToday).toBe(1);
    expect(save.clanCapePity).toBe(4);
    expect(save.level).toBe(20);
  });

  it('never lets same-day shop/match counters drop below wallet', () => {
    const { save } = mergeRaidDuelAuthoritativeSave(
      {
        gold: 40_000,
        raidGoldSeq: 3,
        raidDuelMatchesToday: 0,
        raidDuelSystemGoldToday: 0,
        raidDuelDayKey: today,
        shopClanChestsToday: 0,
        shopClanChestDayKey: today,
      },
      { gold: 40_000 },
      wallet,
      today,
    );
    expect(save.raidGoldSeq).toBe(3);
    expect(save.raidDuelMatchesToday).toBe(2);
    expect(save.raidDuelSystemGoldToday).toBe(8000);
    expect(save.shopClanChestsToday).toBe(1);
  });

  it('clamps suspicious gold gains without a seq bump', () => {
    expect(clampSuspiciousGoldGain(900_000, 40_000)).toBe(540_000);
    expect(clampSuspiciousGoldGain(41_000, 40_000)).toBe(41_000);
  });
});
