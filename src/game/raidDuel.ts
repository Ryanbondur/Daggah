/**
 * Dungeon Raid Duel — pure constants, stake math, gates, anti-farm.
 * Spec: docs/dungeon-raid-duel-design.md
 */
import { MATCH_CP_BANDS, matchCpBandForQueue, type MatchCpBand } from './clanBrackets';
import { dayKey } from './clan';

/** Act 9 cleared → stagesCleared >= 45. */
export const RAID_DUEL_UNLOCK_STAGES = 45;

/** Hard queue block below this gold (no stake-free practice). */
export const RAID_DUEL_MIN_GOLD = 8_000;

/** Bank never drops below this after escrow. */
export const RAID_DUEL_RESERVE = 5_000;

export const RAID_DUEL_STAKE_RATE = 0.05;
export const RAID_DUEL_STAKE_FLOOR = 2_000;
export const RAID_DUEL_STAKE_CAP = 12_000;
/** Fraction of escrow destroyed (not paid to winner). */
export const RAID_DUEL_BURN_RATE = 0.1;

/**
 * Wait this long for a human peer. After that, or sooner when nobody else is
 * queued, the server seats an AI opponent instead of cancelling the ticket.
 */
export const RAID_DUEL_QUEUE_TIMEOUT_S = 55;

/** Empty-queue AI fill. Long enough for a second human to enqueue, short enough to start the duel. */
export const RAID_DUEL_AI_FILL_S = 6;

/** Abandoned tickets (client stopped polling) are pruned after this. */
export const RAID_DUEL_QUEUE_STALE_S = 180;

export const RAID_DUEL_AI_USER_PREFIX = 'ai:';
export const RAID_DUEL_AI_NAME = 'Raid AI';

export function isRaidDuelAiUserId(userId: string | null | undefined): boolean {
  return typeof userId === 'string' && userId.startsWith(RAID_DUEL_AI_USER_PREFIX);
}

/** Silent side forfeits after this grace with no phase report. */
export const RAID_DUEL_REPORT_GRACE_S = 90;

export const RAID_DUEL_MATCHES_DAY_CAP = 5;
export const RAID_DUEL_SYSTEM_GOLD_DAY_CAP = 40_000;

export const RAID_DUEL_SHOP_CHEST_PRICE = 12_000;
export const RAID_DUEL_SHOP_CHEST_DAY_CAP = 2;

/** System purse by performance band (winner only). */
export const RAID_DUEL_SYSTEM_GOLD = {
  floor: 4_000,
  solid: 8_000,
  strong: 12_000,
  perfect: 16_000,
} as const;

export type RaidDuelSystemBand = keyof typeof RAID_DUEL_SYSTEM_GOLD;

/** Soft solo-CP band widening (same ladder as 4v4). */
export function raidDuelCpBand(waitS: number): MatchCpBand {
  return matchCpBandForQueue(waitS, { atTopOfLadder: false });
}

export function raidDuelTicketsCompatible(
  a: { userId: string; cp: number; waitS: number },
  b: { userId: string; cp: number; waitS: number },
): boolean {
  if (a.userId === b.userId) return false;
  if (a.cp <= 0 || b.cp <= 0) return false;
  const wait = Math.max(a.waitS, b.waitS);
  const band = raidDuelCpBand(wait);
  const lo = 1 - band.pct;
  const hi = 1 + band.pct;
  const aOk = b.cp >= a.cp * lo && b.cp <= a.cp * hi;
  const bOk = a.cp >= b.cp * lo && a.cp <= b.cp * hi;
  return aOk && bOk;
}

export function raidDuelUnlocked(stagesCleared: number): boolean {
  return Math.max(0, Math.floor(stagesCleared)) >= RAID_DUEL_UNLOCK_STAGES;
}

export function canQueueRaidDuel(opts: {
  stagesCleared: number;
  gold: number;
  matchesToday: number;
}): { ok: true } | { ok: false; error: string; hint: string } {
  if (!raidDuelUnlocked(opts.stagesCleared)) {
    return {
      ok: false,
      error: 'locked',
      hint: 'Clear Act 9 to unlock Raid duel.',
    };
  }
  if (opts.gold < RAID_DUEL_MIN_GOLD) {
    return {
      ok: false,
      error: 'gold_low',
      hint: `Need at least ${RAID_DUEL_MIN_GOLD.toLocaleString()} gold to queue.`,
    };
  }
  if (opts.matchesToday >= RAID_DUEL_MATCHES_DAY_CAP) {
    return {
      ok: false,
      error: 'match_cap',
      hint: `Daily Raid duel cap (${RAID_DUEL_MATCHES_DAY_CAP}) reached.`,
    };
  }
  return { ok: true };
}

/**
 * Raw stake before reserve clamp.
 * stake = clamp(round(gold × 0.05), FLOOR, CAP)
 */
export function raidDuelRawStake(gold: number): number {
  const g = Math.max(0, Math.floor(gold));
  const raw = Math.round(g * RAID_DUEL_STAKE_RATE);
  return Math.max(RAID_DUEL_STAKE_FLOOR, Math.min(RAID_DUEL_STAKE_CAP, raw));
}

/**
 * Escrow deducted at accept: min(stake, max(0, gold − RESERVE)).
 * Player never drops below RESERVE.
 */
export function raidDuelEscrowAmount(gold: number): number {
  const g = Math.max(0, Math.floor(gold));
  const stake = raidDuelRawStake(g);
  return Math.min(stake, Math.max(0, g - RAID_DUEL_RESERVE));
}

export function raidDuelBurnAmount(escrow: number): number {
  return Math.floor(Math.max(0, Math.floor(escrow)) * RAID_DUEL_BURN_RATE);
}

export function raidDuelWinnerStakeShare(escrow: number): number {
  const e = Math.max(0, Math.floor(escrow));
  return e - raidDuelBurnAmount(e);
}

/**
 * Rematch multiplier vs the same opponent within 24h.
 * 0 prior fights → 1; 1 → 0.5; 2+ → 0.
 */
export function rematchPayoutMul(fightsInWindow: number): number {
  const n = Math.max(0, Math.floor(fightsInWindow));
  if (n <= 0) return 1;
  if (n === 1) return 0.5;
  return 0;
}

/** Same clan → stake transfer + system gold both 0 (still play). */
export function clanCollusionZeroPayout(sameClan: boolean): boolean {
  return sameClan;
}

export type RaidDuelPerformance = {
  band: RaidDuelSystemBand;
  systemGold: number;
};

/**
 * Map score margin to system purse band.
 * margin = (winnerScore - loserScore) / max(1, winnerScore)
 */
export function systemGoldForMargin(margin: number, forfeited: boolean): RaidDuelPerformance {
  if (forfeited) {
    return { band: 'floor', systemGold: RAID_DUEL_SYSTEM_GOLD.floor };
  }
  const m = Math.max(0, Math.min(1, margin));
  if (m >= 0.45) return { band: 'perfect', systemGold: RAID_DUEL_SYSTEM_GOLD.perfect };
  if (m >= 0.25) return { band: 'strong', systemGold: RAID_DUEL_SYSTEM_GOLD.strong };
  if (m >= 0.08) return { band: 'solid', systemGold: RAID_DUEL_SYSTEM_GOLD.solid };
  return { band: 'floor', systemGold: RAID_DUEL_SYSTEM_GOLD.floor };
}

export function clampSystemGoldToDayCap(want: number, earnedToday: number): number {
  const left = Math.max(0, RAID_DUEL_SYSTEM_GOLD_DAY_CAP - Math.max(0, Math.floor(earnedToday)));
  return Math.max(0, Math.min(Math.floor(want), left));
}

export function refreshRaidDuelDay(
  counters: {
    raidDuelMatchesToday: number;
    raidDuelSystemGoldToday: number;
    raidDuelDayKey: string;
    shopClanChestsToday: number;
    shopClanChestDayKey: string;
  },
  today = dayKey(),
): typeof counters {
  const matches =
    counters.raidDuelDayKey === today
      ? counters.raidDuelMatchesToday
      : 0;
  const system =
    counters.raidDuelDayKey === today
      ? counters.raidDuelSystemGoldToday
      : 0;
  const shop =
    counters.shopClanChestDayKey === today
      ? counters.shopClanChestsToday
      : 0;
  return {
    raidDuelMatchesToday: matches,
    raidDuelSystemGoldToday: system,
    raidDuelDayKey: today,
    shopClanChestsToday: shop,
    shopClanChestDayKey: today,
  };
}

/** Money conservation: winner stake share + burn === escrow (integer). */
export function escrowConserves(escrow: number): boolean {
  const e = Math.max(0, Math.floor(escrow));
  return raidDuelWinnerStakeShare(e) + raidDuelBurnAmount(e) === e;
}

export { MATCH_CP_BANDS, dayKey };
