/**
 * Merge-safe cloud save fields for Raid Duel.
 * Server wallet seq / day caps win over a stale or forged client payload.
 */
export const RAID_DUEL_SAVE_MONEY_KEYS = [
  'gold',
  'raidGoldSeq',
  'raidDuelMatchesToday',
  'raidDuelSystemGoldToday',
  'raidDuelDayKey',
  'shopClanChestsToday',
  'shopClanChestDayKey',
] as const;

export type RaidDuelWalletSnap = {
  goldSeq: number;
  matchesToday: number;
  systemGoldToday: number;
  shopChestsToday: number;
  dayKey: string;
};

function asInt(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : fallback;
}

function asDay(v: unknown, fallback: string): string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : fallback;
}

/**
 * Apply server wallet authority onto an incoming save blob.
 * - Stale/forged raidGoldSeq → keep server gold + counters from `existing` + wallet.
 * - Same day: never allow client to lower match/shop/system day counters below wallet.
 */
export function mergeRaidDuelAuthoritativeSave(
  incoming: Record<string, unknown>,
  existing: Record<string, unknown> | null,
  wallet: RaidDuelWalletSnap,
  today: string,
): { save: Record<string, unknown>; mergedGold: boolean; reason?: string } {
  const out: Record<string, unknown> = { ...incoming };
  const clientSeq = asInt(incoming.raidGoldSeq);
  let mergedGold = false;
  let reason: string | undefined;

  if (clientSeq < wallet.goldSeq) {
    // Stale client (or forged low seq): gold and duel counters come from cloud save + wallet.
    if (existing) {
      out.gold = asInt(existing.gold);
      out.clanCapePity = asInt(existing.clanCapePity, asInt(incoming.clanCapePity));
    } else {
      out.gold = asInt(incoming.gold);
    }
    out.raidGoldSeq = wallet.goldSeq;
    out.raidDuelMatchesToday = wallet.matchesToday;
    out.raidDuelSystemGoldToday = wallet.systemGoldToday;
    out.raidDuelDayKey = wallet.dayKey || today;
    out.shopClanChestsToday = wallet.shopChestsToday;
    out.shopClanChestDayKey = wallet.dayKey || today;
    mergedGold = true;
    reason = 'stale_raid_gold_seq';
    return { save: out, mergedGold, reason };
  }

  // Client seq is current or ahead (ahead is clamped — wallet is source of truth).
  out.raidGoldSeq = wallet.goldSeq;

  const walletDay = wallet.dayKey || today;
  const clientMatchDay = asDay(incoming.raidDuelDayKey, today);
  const clientShopDay = asDay(incoming.shopClanChestDayKey, today);

  if (clientMatchDay === walletDay) {
    out.raidDuelMatchesToday = Math.max(asInt(incoming.raidDuelMatchesToday), wallet.matchesToday);
    out.raidDuelSystemGoldToday = Math.max(
      asInt(incoming.raidDuelSystemGoldToday),
      wallet.systemGoldToday,
    );
  } else if (walletDay === today && clientMatchDay !== today) {
    // Client rolled a new calendar day locally — allow 0, but not below wallet if wallet already on today.
    out.raidDuelMatchesToday = wallet.matchesToday;
    out.raidDuelSystemGoldToday = wallet.systemGoldToday;
    out.raidDuelDayKey = walletDay;
  }

  if (clientShopDay === walletDay) {
    out.shopClanChestsToday = Math.max(asInt(incoming.shopClanChestsToday), wallet.shopChestsToday);
  } else if (walletDay === today && clientShopDay !== today) {
    out.shopClanChestsToday = wallet.shopChestsToday;
    out.shopClanChestDayKey = walletDay;
  }

  // While wallet seq matches, gold may rise from PvE — but never above a ceiling
  // that undoes a server debit without a seq bump (existing gold is the post-debit truth
  // only when we just merged). If existing is present and client gold is higher by more
  // than a soft PvE allowance while wallet says we're mid-duel... handled by active-escrow check in API.

  return { save: out, mergedGold, reason };
}

/** Soft clamp: if client invents huge gold with matching seq, cap to existing + earned slack. */
export function clampSuspiciousGoldGain(
  incomingGold: number,
  existingGold: number,
  opts: { maxGainWithoutSeqBump?: number } = {},
): number {
  const maxGain = opts.maxGainWithoutSeqBump ?? 500_000; // AFK/day headroom
  const inc = Math.max(0, Math.floor(incomingGold));
  const ex = Math.max(0, Math.floor(existingGold));
  if (inc <= ex) return inc;
  if (inc - ex > maxGain) return ex + maxGain;
  return inc;
}
