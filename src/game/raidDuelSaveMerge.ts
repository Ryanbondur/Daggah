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
  /** True after a server gold mutation until the client PUTs matching seq + gold ≤ cloud. */
  pendingGoldAck: boolean;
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
 * - Open escrow (held stake) or pending gold ack: pin gold to the cloud purse so a
 *   matching raidGoldSeq cannot restore escrowed/shop/settle gold.
 */
export function mergeRaidDuelAuthoritativeSave(
  incoming: Record<string, unknown>,
  existing: Record<string, unknown> | null,
  wallet: RaidDuelWalletSnap,
  today: string,
  opts: { openEscrow?: boolean } = {},
): { save: Record<string, unknown>; mergedGold: boolean; reason?: string; ackGold: boolean } {
  const out: Record<string, unknown> = { ...incoming };
  const clientSeq = asInt(incoming.raidGoldSeq);
  let mergedGold = false;
  let reason: string | undefined;
  let ackGold = false;
  const holdGold = !!(opts.openEscrow || wallet.pendingGoldAck);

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
    return { save: out, mergedGold, reason, ackGold: false };
  }

  // Client seq is current or ahead (ahead is clamped — wallet is source of truth).
  out.raidGoldSeq = wallet.goldSeq;

  if (holdGold && existing) {
    const cloudGold = asInt(existing.gold);
    const clientGold = asInt(incoming.gold);
    if (clientGold !== cloudGold) {
      out.gold = cloudGold;
      mergedGold = true;
      reason = opts.openEscrow ? 'open_escrow_gold_hold' : 'pending_gold_ack';
    }
    // Ack only when the client wrote the post-mutation purse (not a lower stale spend).
    if (clientSeq >= wallet.goldSeq && clientGold === cloudGold) {
      ackGold = true;
    }
  } else if (wallet.pendingGoldAck && clientSeq >= wallet.goldSeq) {
    ackGold = true;
  }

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

  return { save: out, mergedGold, reason, ackGold };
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
