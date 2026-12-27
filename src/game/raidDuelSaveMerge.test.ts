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
    pendingGoldAck: false,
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

  it('holds gold to cloud when open escrow even if seq matches', () => {
    const { save, mergedGold, reason } = mergeRaidDuelAuthoritativeSave(
      {
        gold: 50_000,
        raidGoldSeq: 3,
        raidDuelDayKey: today,
        shopClanChestDayKey: today,
      },
      { gold: 38_000 },
      wallet,
      today,
      { openEscrow: true },
    );
    expect(mergedGold).toBe(true);
    expect(reason).toBe('open_escrow_gold_hold');
    expect(save.gold).toBe(38_000);
  });

  it('pins gold while pending ack even after escrow released', () => {
    const { save, mergedGold, reason, ackGold } = mergeRaidDuelAuthoritativeSave(
      { gold: 50_000, raidGoldSeq: 3, raidDuelDayKey: today, shopClanChestDayKey: today },
      { gold: 38_000 },
      { ...wallet, pendingGoldAck: true },
      today,
    );
    expect(mergedGold).toBe(true);
    expect(reason).toBe('pending_gold_ack');
    expect(save.gold).toBe(38_000);
    expect(ackGold).toBe(false);
  });

  it('keeps a server-granted pending item when an ack PUT omits it', () => {
    const chest = { id: 'chest-1', name: 'Clan piece', slot: 'weapon', rarity: 'rare', gearLevel: 10 };
    const { save, ackGold } = mergeRaidDuelAuthoritativeSave(
      {
        gold: 38_000,
        raidGoldSeq: 3,
        raidDuelDayKey: today,
        shopClanChestDayKey: today,
        pending: [],
      },
      { gold: 38_000, clanCapePity: 2, pending: [chest] },
      { ...wallet, pendingGoldAck: true },
      today,
    );
    expect(ackGold).toBe(true);
    expect(save.pending).toEqual([chest]);
    expect(save.clanCapePity).toBe(2);
  });

  it('does not duplicate a granted item the client already moved to the bag', () => {
    const chest = { id: 'chest-1', name: 'Clan piece', slot: 'weapon', rarity: 'rare', gearLevel: 10 };
    const { save } = mergeRaidDuelAuthoritativeSave(
      {
        gold: 38_000,
        raidGoldSeq: 3,
        raidDuelDayKey: today,
        shopClanChestDayKey: today,
        pending: [],
        bag: [chest],
      },
      { gold: 38_000, pending: [chest] },
      { ...wallet, pendingGoldAck: true },
      today,
    );
    expect(save.pending).toEqual([]);
    expect(save.bag).toEqual([chest]);
  });

  it('acks pending gold when client PUTs matching seq and purse', () => {
    const { save, ackGold } = mergeRaidDuelAuthoritativeSave(
      { gold: 38_000, raidGoldSeq: 3, raidDuelDayKey: today, shopClanChestDayKey: today },
      { gold: 38_000 },
      { ...wallet, pendingGoldAck: true },
      today,
    );
    expect(save.gold).toBe(38_000);
    expect(ackGold).toBe(true);
  });
});
