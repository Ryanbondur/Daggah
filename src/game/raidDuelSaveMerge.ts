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

function itemId(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const id = (value as { id?: unknown }).id;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

function collectOwnedIds(save: Record<string, unknown>, into: Set<string>): void {
  const pending = Array.isArray(save.pending) ? save.pending : [];
  const bag = Array.isArray(save.bag) ? save.bag : [];
  for (const item of [...pending, ...bag]) {
    const id = itemId(item);
    if (id) into.add(id);
  }
  const gear = save.gear;
  if (gear && typeof gear === 'object' && !Array.isArray(gear)) {
    for (const item of Object.values(gear as Record<string, unknown>)) {
      const id = itemId(item);
      if (id) into.add(id);
    }
  }
}

/**
 * While gold is server-held, an ack/stale PUT must not drop items the server
 * already granted (shop Clan chest lands in cloud `pending` before the client
 * writes its post-debit save). Keep those items unless the incoming save
 * already owns them in pending, bag, or gear.
 */
function keepServerGrantedLoot(
  out: Record<string, unknown>,
  existing: Record<string, unknown> | null,
): void {
  if (!existing) return;
  const cloudPending = Array.isArray(existing.pending) ? existing.pending : [];
  if (cloudPending.length === 0) {
    if (existing.clanCapePity != null) {
      out.clanCapePity = Math.max(asInt(out.clanCapePity), asInt(existing.clanCapePity));
    }
    return;
  }
  const owned = new Set<string>();
  collectOwnedIds(out, owned);
  const incomingPending = Array.isArray(out.pending) ? [...out.pending] : [];
  for (const item of cloudPending) {
    const id = itemId(item);
    if (id && owned.has(id)) continue;
    if (id) owned.add(id);
    incomingPending.push(item);
  }
  out.pending = incomingPending;
  if (existing.clanCapePity != null) {
    out.clanCapePity = Math.max(asInt(out.clanCapePity), asInt(existing.clanCapePity));
  }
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
    keepServerGrantedLoot(out, existing);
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

  if (holdGold) keepServerGrantedLoot(out, existing);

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
