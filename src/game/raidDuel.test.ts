import { describe, expect, it } from 'vitest';
import {
  RAID_DUEL_MIN_GOLD,
  RAID_DUEL_RESERVE,
  RAID_DUEL_STAKE_CAP,
  RAID_DUEL_STAKE_FLOOR,
  RAID_DUEL_UNLOCK_STAGES,
  canQueueRaidDuel,
  clampSystemGoldToDayCap,
  escrowConserves,
  raidDuelBurnAmount,
  raidDuelEscrowAmount,
  raidDuelRawStake,
  isRaidDuelAiUserId,
  raidDuelTicketsCompatible,
  raidDuelUnlocked,
  raidDuelWinnerStakeShare,
  rematchPayoutMul,
  systemGoldForMargin,
} from './raidDuel';

describe('raid duel gates', () => {
  it('unlocks at Act 9 cleared (45 stages)', () => {
    expect(raidDuelUnlocked(44)).toBe(false);
    expect(raidDuelUnlocked(RAID_DUEL_UNLOCK_STAGES)).toBe(true);
  });

  it('hard-blocks queue below 8k gold', () => {
    const low = canQueueRaidDuel({
      stagesCleared: 45,
      gold: RAID_DUEL_MIN_GOLD - 1,
      matchesToday: 0,
    });
    expect(low.ok).toBe(false);
    if (!low.ok) expect(low.error).toBe('gold_low');
    expect(
      canQueueRaidDuel({ stagesCleared: 45, gold: RAID_DUEL_MIN_GOLD, matchesToday: 0 }).ok,
    ).toBe(true);
  });

  it('blocks before Act 9 and at match day cap', () => {
    expect(canQueueRaidDuel({ stagesCleared: 40, gold: 20_000, matchesToday: 0 }).ok).toBe(false);
    expect(canQueueRaidDuel({ stagesCleared: 45, gold: 20_000, matchesToday: 5 }).ok).toBe(false);
  });
});

describe('stake escrow', () => {
  it('clamps 5% between floor and cap', () => {
    expect(raidDuelRawStake(10_000)).toBe(RAID_DUEL_STAKE_FLOOR); // 500 → floor 2k
    expect(raidDuelRawStake(100_000)).toBe(5_000);
    expect(raidDuelRawStake(1_000_000)).toBe(RAID_DUEL_STAKE_CAP);
  });

  it('never drops bank below reserve', () => {
    // 8k gold → stake floor 2k, escrow min(2k, 8k-5k)=2k → bank 6k >= reserve
    expect(raidDuelEscrowAmount(8_000)).toBe(2_000);
    // 6k cannot queue but if escrowed: min(2k, 6k-5k)=1k
    expect(raidDuelEscrowAmount(6_000)).toBe(1_000);
    expect(raidDuelEscrowAmount(RAID_DUEL_RESERVE)).toBe(0);
    const g = 50_000;
    const e = raidDuelEscrowAmount(g);
    expect(g - e).toBeGreaterThanOrEqual(RAID_DUEL_RESERVE);
  });

  it('conserves escrow = winner share + burn', () => {
    for (const e of [0, 1, 2_000, 5_000, 12_000, 7_777]) {
      expect(escrowConserves(e)).toBe(true);
      expect(raidDuelWinnerStakeShare(e) + raidDuelBurnAmount(e)).toBe(Math.floor(e));
    }
  });
});

describe('anti-farm multipliers', () => {
  it('rematch diminishes then zeros', () => {
    expect(rematchPayoutMul(0)).toBe(1);
    expect(rematchPayoutMul(1)).toBe(0.5);
    expect(rematchPayoutMul(2)).toBe(0);
    expect(rematchPayoutMul(9)).toBe(0);
  });

  it('system gold bands and day cap', () => {
    expect(systemGoldForMargin(0.5, false).band).toBe('perfect');
    expect(systemGoldForMargin(0, true).systemGold).toBe(4_000);
    expect(clampSystemGoldToDayCap(16_000, 39_000)).toBe(1_000);
    expect(clampSystemGoldToDayCap(8_000, 40_000)).toBe(0);
  });
});

describe('CP matchmaking', () => {
  it('pairs within progressive band and rejects self', () => {
    expect(
      raidDuelTicketsCompatible(
        { userId: 'a', cp: 2000, waitS: 0 },
        { userId: 'b', cp: 2100, waitS: 0 },
      ),
    ).toBe(true);
    expect(
      raidDuelTicketsCompatible(
        { userId: 'a', cp: 2000, waitS: 0 },
        { userId: 'a', cp: 2000, waitS: 0 },
      ),
    ).toBe(false);
    expect(
      raidDuelTicketsCompatible(
        { userId: 'a', cp: 2000, waitS: 0 },
        { userId: 'b', cp: 5000, waitS: 0 },
      ),
    ).toBe(false);
    // Wide wait opens to ±40%
    expect(
      raidDuelTicketsCompatible(
        { userId: 'a', cp: 2000, waitS: 35 },
        { userId: 'b', cp: 2700, waitS: 35 },
      ),
    ).toBe(true);
  });
});

describe('AI fill ids', () => {
  it('recognizes raid duel AI user ids', () => {
    expect(isRaidDuelAiUserId('ai:rdm_abc')).toBe(true);
    expect(isRaidDuelAiUserId('user-1')).toBe(false);
    expect(isRaidDuelAiUserId('')).toBe(false);
  });
});
