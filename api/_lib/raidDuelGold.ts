/**
 * Atomic gold movements for Raid Duel (escrow / payout / refund / shop).
 * All mutations run under withTransaction + SELECT … FOR UPDATE on saves.
 * raid_duel_wallet.gold_seq is the merge authority for cloud save PUTs.
 */
import {
  RAID_DUEL_RESERVE,
  RAID_DUEL_SHOP_CHEST_DAY_CAP,
  RAID_DUEL_SHOP_CHEST_PRICE,
  RAID_DUEL_UNLOCK_STAGES,
  clampSystemGoldToDayCap,
  dayKey,
  raidDuelBurnAmount,
  raidDuelEscrowAmount,
  raidDuelUnlocked,
  raidDuelWinnerStakeShare,
  refreshRaidDuelDay,
} from '../../src/game/raidDuel';
import { refreshClanChestDay, rollClanChest } from '../../src/game/clanChest';
import type { RaidDuelWalletSnap } from '../../src/game/raidDuelSaveMerge';
import { mulberry32 } from '../../src/game/rng';
import { HERO_CLASSES, type HeroClass, type Item } from '../../src/data/types';
import { STAGES_PER_ACT } from '../../src/game/state';
import { type SqlFn, withTransaction } from './db';
import { randomUUID } from './webCrypto';
import { parseStoredPayload } from './saves';

function asInt(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : fallback;
}

function isHeroClass(v: unknown): v is HeroClass {
  return typeof v === 'string' && (HERO_CLASSES as readonly string[]).includes(v);
}

function hashSeed(...parts: Array<string | number>): number {
  let h = 2166136261;
  for (const p of parts) {
    const s = String(p);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
  }
  return h >>> 0;
}

async function lockSave(
  q: SqlFn,
  ownerKey: string,
): Promise<{ payload: string; schema_version: number } | null> {
  const rows = await q<{ payload: string; schema_version: number }>(
    `select payload, schema_version from saves where owner_key = $1 for update`,
    [ownerKey],
  );
  return rows[0] ?? null;
}

function parseSave(payload: string): Record<string, unknown> | null {
  const parsed = parseStoredPayload(payload);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  return parsed as Record<string, unknown>;
}

export type WalletRow = RaidDuelWalletSnap;

/** Lock (or create) the wallet row for merge-safe gold authority. */
export async function lockRaidWallet(q: SqlFn, ownerKey: string): Promise<WalletRow> {
  await q(
    `insert into raid_duel_wallet (owner_key, gold_seq, matches_today, system_gold_today, shop_chests_today, day_key, updated_at)
     values ($1, 0, 0, 0, 0, '', now())
     on conflict (owner_key) do nothing`,
    [ownerKey],
  );
  const rows = await q<{
    gold_seq: number;
    matches_today: number;
    system_gold_today: number;
    shop_chests_today: number;
    day_key: string;
    pending_gold_ack: boolean | string | number;
  }>(
    `select gold_seq, matches_today, system_gold_today, shop_chests_today, day_key, pending_gold_ack
     from raid_duel_wallet where owner_key = $1 for update`,
    [ownerKey],
  );
  const row = rows[0]!;
  const pending =
    row.pending_gold_ack === true ||
    row.pending_gold_ack === 't' ||
    row.pending_gold_ack === 'true' ||
    row.pending_gold_ack === 1;
  return {
    goldSeq: asInt(row.gold_seq),
    matchesToday: asInt(row.matches_today),
    systemGoldToday: asInt(row.system_gold_today),
    shopChestsToday: asInt(row.shop_chests_today),
    dayKey: typeof row.day_key === 'string' ? row.day_key : '',
    pendingGoldAck: pending,
  };
}

export async function ackRaidWalletGold(q: SqlFn, ownerKey: string): Promise<void> {
  await q(
    `update raid_duel_wallet set pending_gold_ack = false, updated_at = now()
     where owner_key = $1`,
    [ownerKey],
  );
}

/** Bump gold_seq and optionally sync day counters. Returns new seq. */
export async function bumpRaidWallet(
  q: SqlFn,
  ownerKey: string,
  patch: {
    matchesToday?: number;
    systemGoldToday?: number;
    shopChestsToday?: number;
    dayKey?: string;
  } = {},
): Promise<number> {
  await lockRaidWallet(q, ownerKey);
  const rows = await q<{ gold_seq: number }>(
    `update raid_duel_wallet set
       gold_seq = gold_seq + 1,
       matches_today = coalesce($2, matches_today),
       system_gold_today = coalesce($3, system_gold_today),
       shop_chests_today = coalesce($4, shop_chests_today),
       day_key = coalesce($5, day_key),
       pending_gold_ack = true,
       updated_at = now()
     where owner_key = $1
     returning gold_seq`,
    [
      ownerKey,
      patch.matchesToday ?? null,
      patch.systemGoldToday ?? null,
      patch.shopChestsToday ?? null,
      patch.dayKey ?? null,
    ],
  );
  return asInt(rows[0]?.gold_seq);
}

async function writeSave(
  q: SqlFn,
  ownerKey: string,
  save: Record<string, unknown>,
  schemaVersion: number,
  walletPatch: {
    matchesToday?: number;
    systemGoldToday?: number;
    shopChestsToday?: number;
    dayKey?: string;
  } = {},
): Promise<number> {
  const seq = await bumpRaidWallet(q, ownerKey, walletPatch);
  save.raidGoldSeq = seq;
  save.savedAt = Date.now();
  const payload = JSON.stringify(save);
  await q(
    `update saves set payload = $2, schema_version = $3, updated_at = now()
     where owner_key = $1`,
    [ownerKey, payload, schemaVersion],
  );
  return seq;
}

function walletPatchFromSave(save: Record<string, unknown>): {
  matchesToday: number;
  systemGoldToday: number;
  shopChestsToday: number;
  dayKey: string;
} {
  return {
    matchesToday: asInt(save.raidDuelMatchesToday),
    systemGoldToday: asInt(save.raidDuelSystemGoldToday),
    shopChestsToday: asInt(save.shopClanChestsToday),
    dayKey:
      typeof save.raidDuelDayKey === 'string' && save.raidDuelDayKey
        ? save.raidDuelDayKey
        : dayKey(),
  };
}

async function insertLedger(
  q: SqlFn,
  opts: {
    matchId: string | null;
    userId: string;
    kind: string;
    amount: number;
    goldBefore: number;
    goldAfter: number;
    meta?: Record<string, unknown>;
  },
): Promise<boolean> {
  const id = `rdl_${randomUUID().replace(/-/g, '').slice(0, 18)}`;
  if (opts.matchId) {
    const existing = await q<{ id: string }>(
      `select id from raid_duel_ledger
       where match_id = $1 and user_id = $2 and kind = $3 limit 1`,
      [opts.matchId, opts.userId, opts.kind],
    );
    if (existing[0]) return false;
  }
  try {
    await q(
      `insert into raid_duel_ledger
         (id, match_id, user_id, kind, amount, gold_before, gold_after, meta, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8, now())`,
      [
        id,
        opts.matchId,
        opts.userId,
        opts.kind,
        opts.amount,
        opts.goldBefore,
        opts.goldAfter,
        opts.meta ? JSON.stringify(opts.meta) : null,
      ],
    );
    return true;
  } catch {
    if (opts.matchId) {
      const existing = await q<{ id: string }>(
        `select id from raid_duel_ledger
         where match_id = $1 and user_id = $2 and kind = $3 limit 1`,
        [opts.matchId, opts.userId, opts.kind],
      );
      if (existing[0]) return false;
    }
    throw new Error('ledger_insert_failed');
  }
}

export type EscrowResult =
  | { ok: true; escrow: number; goldAfter: number }
  | { ok: false; error: string; hint?: string };

/** Debit escrow from cloud save gold. Idempotent per (match, user, escrow). */
export async function escrowGoldForMatch(opts: {
  ownerKey: string;
  userId: string;
  matchId: string;
  /** When set, use this escrow; else compute from current gold. */
  escrow?: number;
  /**
   * Lock the match row, refuse closed matches, and mark accepted in the same
   * transaction so escrow cannot strand if the match voids mid-accept.
   */
  markAccepted?: boolean;
}): Promise<EscrowResult> {
  return withTransaction(async (q) => {
    let isA = false;
    if (opts.markAccepted !== false) {
      const matches = await q<{
        status: string;
        user_a: string;
        user_b: string;
        accepted_a: boolean;
        accepted_b: boolean;
        escrow_a: number;
        escrow_b: number;
      }>(
        `select status, user_a, user_b, accepted_a, accepted_b, escrow_a, escrow_b
         from raid_duel_matches where id = $1 for update`,
        [opts.matchId],
      );
      const match = matches[0];
      if (!match) return { ok: false, error: 'not_found', hint: 'Match gone.' };
      if (match.user_a !== opts.userId && match.user_b !== opts.userId) {
        return { ok: false, error: 'forbidden' };
      }
      if (match.status !== 'pending_accept' && match.status !== 'active') {
        return { ok: false, error: 'match_closed', hint: 'Match already closed.' };
      }
      isA = match.user_a === opts.userId;
      if ((isA && match.accepted_a) || (!isA && match.accepted_b)) {
        const existingEscrow = isA ? match.escrow_a : match.escrow_b;
        const ledger = await q<{ amount: number; gold_after: number }>(
          `select amount, gold_after from raid_duel_ledger
           where match_id = $1 and user_id = $2 and kind = 'escrow' limit 1`,
          [opts.matchId, opts.userId],
        );
        if (ledger[0]) {
          return {
            ok: true,
            escrow: Math.abs(ledger[0].amount),
            goldAfter: ledger[0].gold_after,
          };
        }
        // Already accepted but goldAfter unknown — peek save.
        const peek = await lockSave(q, opts.ownerKey);
        const goldAfter = peek ? asInt(parseSave(peek.payload)?.gold) : -1;
        return { ok: true, escrow: existingEscrow, goldAfter };
      }
    }

    // Lock save so concurrent accepts cannot double-debit.
    const row = await lockSave(q, opts.ownerKey);
    if (!row) return { ok: false, error: 'missing_save', hint: 'Sync your save first.' };
    const existing = await q<{ amount: number; gold_after: number }>(
      `select amount, gold_after from raid_duel_ledger
       where match_id = $1 and user_id = $2 and kind = 'escrow' limit 1`,
      [opts.matchId, opts.userId],
    );
    if (existing[0]) {
      return {
        ok: true,
        escrow: Math.abs(existing[0].amount),
        goldAfter: existing[0].gold_after,
      };
    }
    const save = parseSave(row.payload);
    if (!save) return { ok: false, error: 'bad_save' };
    const gold = asInt(save.gold);
    const escrow =
      typeof opts.escrow === 'number'
        ? Math.max(0, Math.floor(opts.escrow))
        : raidDuelEscrowAmount(gold);
    if (escrow <= 0) {
      return { ok: false, error: 'escrow_zero', hint: 'Not enough gold above reserve.' };
    }
    if (gold - escrow < RAID_DUEL_RESERVE) {
      return {
        ok: false,
        error: 'reserve',
        hint: `Bank cannot drop below ${RAID_DUEL_RESERVE.toLocaleString()} gold.`,
      };
    }
    const goldAfter = gold - escrow;
    save.gold = goldAfter;
    await writeSave(q, opts.ownerKey, save, row.schema_version);
    const inserted = await insertLedger(q, {
      matchId: opts.matchId,
      userId: opts.userId,
      kind: 'escrow',
      amount: -escrow,
      goldBefore: gold,
      goldAfter,
      meta: { reserve: RAID_DUEL_RESERVE },
    });
    if (!inserted) {
      // Lost the ledger race — restore gold and return the winner's escrow row.
      save.gold = gold;
      await writeSave(q, opts.ownerKey, save, row.schema_version);
      const again = await q<{ amount: number; gold_after: number }>(
        `select amount, gold_after from raid_duel_ledger
         where match_id = $1 and user_id = $2 and kind = 'escrow' limit 1`,
        [opts.matchId, opts.userId],
      );
      if (again[0]) {
        return {
          ok: true,
          escrow: Math.abs(again[0].amount),
          goldAfter: again[0].gold_after,
        };
      }
      return { ok: false, error: 'escrow_race' };
    }

    if (opts.markAccepted !== false) {
      if (isA) {
        await q(
          `update raid_duel_matches set
             accepted_a = true,
             escrow_a = $2,
             status = case when accepted_b then 'active' else status end,
             accepted_at = case when accepted_b then coalesce(accepted_at, now()) else accepted_at end
           where id = $1`,
          [opts.matchId, escrow],
        );
      } else {
        await q(
          `update raid_duel_matches set
             accepted_b = true,
             escrow_b = $2,
             status = case when accepted_a then 'active' else status end,
             accepted_at = case when accepted_a then coalesce(accepted_at, now()) else accepted_at end
           where id = $1`,
          [opts.matchId, escrow],
        );
      }
    }
    return { ok: true, escrow, goldAfter };
  });
}

export type PayoutPlan = {
  matchId: string;
  winnerUserId: string | null;
  loserUserId: string | null;
  winnerOwnerKey: string | null;
  loserOwnerKey: string | null;
  escrowWinner: number;
  escrowLoser: number;
  /** Applied to stake share + system (0 for same-clan / rematch exhausted). */
  payoutMul: number;
  systemGoldWanted: number;
  voidRefund: boolean;
  /**
   * Explicit refund targets for void/tie (both players). Required when
   * winner/loser ids are null so escrow is never stranded.
   */
  refundSides?: Array<{ userId: string; ownerKey: string; escrow: number }>;
};

export type PayoutResult = {
  ok: true;
  burn: number;
  stakeToWinner: number;
  systemPaid: number;
  winnerGoldAfter: number | null;
  loserGoldAfter: number | null;
  refunded: boolean;
};

/**
 * Settle match gold. Conservation: escrowA+escrowB = stakeToWinner + burn + refunds.
 * Idempotent via ledger kinds payout/burn/system/refund.
 */
export async function settleMatchGold(plan: PayoutPlan): Promise<PayoutResult> {
  return withTransaction(async (q) => {
    const already = await q<{ kind: string }>(
      `select kind from raid_duel_ledger where match_id = $1 and kind = 'settle_marker' limit 1`,
      [plan.matchId],
    );
    if (already[0]) {
      const burnRow = await q<{ amount: number }>(
        `select amount from raid_duel_ledger where match_id = $1 and kind = 'burn' limit 1`,
        [plan.matchId],
      );
      const stakeRow = await q<{ amount: number; gold_after: number }>(
        `select amount, gold_after from raid_duel_ledger
         where match_id = $1 and kind = 'payout_stake' limit 1`,
        [plan.matchId],
      );
      const sysRow = await q<{ amount: number; gold_after: number }>(
        `select amount, gold_after from raid_duel_ledger
         where match_id = $1 and kind = 'payout_system' limit 1`,
        [plan.matchId],
      );
      const refundRow = await q<{ amount: number; gold_after: number; user_id: string }>(
        `select amount, gold_after, user_id from raid_duel_ledger
         where match_id = $1 and kind = 'refund' limit 2`,
        [plan.matchId],
      );
      // Prefer payout_system.gold_after (includes stake + system); else stake row.
      const winnerGoldAfter =
        sysRow[0]?.gold_after ??
        stakeRow[0]?.gold_after ??
        refundRow.find((r) => r.user_id === plan.winnerUserId)?.gold_after ??
        null;
      const loserGoldAfter =
        (
          await q<{ gold_after: number }>(
            `select gold_after from raid_duel_ledger
             where match_id = $1 and user_id = $2
               and kind in ('refund_rematch','loss_escrow','refund')
             order by case kind
               when 'refund_rematch' then 0
               when 'refund' then 1
               else 2 end
             limit 1`,
            [plan.matchId, plan.loserUserId ?? ''],
          )
        )[0]?.gold_after ?? null;
      return {
        ok: true as const,
        burn: Math.abs(burnRow[0]?.amount ?? 0),
        stakeToWinner: stakeRow[0]?.amount ?? 0,
        systemPaid: sysRow[0]?.amount ?? 0,
        winnerGoldAfter,
        loserGoldAfter,
        refunded: plan.voidRefund || !!refundRow[0],
      };
    }

    if (plan.voidRefund || !plan.winnerUserId || !plan.loserUserId) {
      // Refund both escrows. Prefer explicit refundSides (tie / both-disconnect
      // leave winner/loser null — still must return gold).
      const sides =
        plan.refundSides && plan.refundSides.length
          ? plan.refundSides
          : [
              {
                userId: plan.winnerUserId,
                ownerKey: plan.winnerOwnerKey,
                escrow: plan.escrowWinner,
              },
              {
                userId: plan.loserUserId,
                ownerKey: plan.loserOwnerKey,
                escrow: plan.escrowLoser,
              },
            ];
      let winnerGoldAfter: number | null = null;
      for (const side of sides) {
        if (!side.userId || !side.ownerKey || side.escrow <= 0) continue;
        const row = await lockSave(q, side.ownerKey);
        if (!row) continue;
        const save = parseSave(row.payload);
        if (!save) continue;
        const gold = asInt(save.gold);
        const goldAfter = gold + side.escrow;
        save.gold = goldAfter;
        await writeSave(q, side.ownerKey, save, row.schema_version, walletPatchFromSave(save));
        await insertLedger(q, {
          matchId: plan.matchId,
          userId: side.userId,
          kind: 'refund',
          amount: side.escrow,
          goldBefore: gold,
          goldAfter,
        });
        winnerGoldAfter = goldAfter;
      }
      await insertLedger(q, {
        matchId: plan.matchId,
        userId: plan.winnerUserId || plan.loserUserId || sides[0]?.userId || 'system',
        kind: 'settle_marker',
        amount: 0,
        goldBefore: 0,
        goldAfter: 0,
        meta: { void: true },
      });
      return {
        ok: true as const,
        burn: 0,
        stakeToWinner: 0,
        systemPaid: 0,
        winnerGoldAfter,
        loserGoldAfter: null,
        refunded: true,
      };
    }

    // Combined escrow from both sides — loser pays their escrow; winner's escrow refunds to self then netted.
    // Spec: loser loses full escrow; winner gets 0.9 × stake (loser's escrow) + system.
    // Winner's own escrow is refunded (they did not lose).
    const loserEscrow = plan.escrowLoser;
    const winnerEscrow = plan.escrowWinner;
    // When payoutMul is 0 (same clan / rematch), burn 0 and refund both.
    const effectiveMul = plan.payoutMul;
    let stakeToWinner = 0;
    let systemPaid = 0;

    if (effectiveMul <= 0) {
      // Refund both.
      for (const side of [
        {
          userId: plan.winnerUserId,
          ownerKey: plan.winnerOwnerKey!,
          escrow: winnerEscrow,
          kind: 'refund',
        },
        {
          userId: plan.loserUserId,
          ownerKey: plan.loserOwnerKey!,
          escrow: loserEscrow,
          kind: 'refund',
        },
      ]) {
        const row = await lockSave(q, side.ownerKey);
        if (!row) continue;
        const save = parseSave(row.payload);
        if (!save) continue;
        const gold = asInt(save.gold);
        const goldAfter = gold + side.escrow;
        save.gold = goldAfter;
        // Still count the match toward day caps.
        const today = dayKey();
        const refreshed = refreshRaidDuelDay(
          {
            raidDuelMatchesToday: asInt(save.raidDuelMatchesToday),
            raidDuelSystemGoldToday: asInt(save.raidDuelSystemGoldToday),
            raidDuelDayKey: typeof save.raidDuelDayKey === 'string' ? save.raidDuelDayKey : '',
            shopClanChestsToday: asInt(save.shopClanChestsToday),
            shopClanChestDayKey:
              typeof save.shopClanChestDayKey === 'string' ? save.shopClanChestDayKey : '',
          },
          today,
        );
        save.raidDuelMatchesToday = refreshed.raidDuelMatchesToday + 1;
        save.raidDuelSystemGoldToday = refreshed.raidDuelSystemGoldToday;
        save.raidDuelDayKey = today;
        await writeSave(q, side.ownerKey, save, row.schema_version, walletPatchFromSave(save));
        await insertLedger(q, {
          matchId: plan.matchId,
          userId: side.userId,
          kind: side.kind,
          amount: side.escrow,
          goldBefore: gold,
          goldAfter,
          meta: { payoutMul: 0 },
        });
      }
      await insertLedger(q, {
        matchId: plan.matchId,
        userId: plan.winnerUserId,
        kind: 'settle_marker',
        amount: 0,
        goldBefore: 0,
        goldAfter: 0,
        meta: { payoutMul: 0 },
      });
      return {
        ok: true as const,
        burn: 0,
        stakeToWinner: 0,
        systemPaid: 0,
        winnerGoldAfter: null,
        loserGoldAfter: null,
        refunded: true,
      };
    }

    // Rematch mul scales stake transfer + system; burn stays 10% of loser escrow;
    // unused stake share refunds to loser so gold in = out + burn.
    const fullShare = raidDuelWinnerStakeShare(loserEscrow);
    const burnActual = raidDuelBurnAmount(loserEscrow);
    stakeToWinner = Math.floor(fullShare * effectiveMul);
    const refundToLoser = Math.max(0, loserEscrow - burnActual - stakeToWinner);

    // Winner: refund own escrow + stake share + system gold.
    const winRow = await lockSave(q, plan.winnerOwnerKey!);
    let winnerGoldAfter: number | null = null;
    if (winRow) {
      const save = parseSave(winRow.payload);
      if (save) {
        const gold = asInt(save.gold);
        const today = dayKey();
        const refreshed = refreshRaidDuelDay(
          {
            raidDuelMatchesToday: asInt(save.raidDuelMatchesToday),
            raidDuelSystemGoldToday: asInt(save.raidDuelSystemGoldToday),
            raidDuelDayKey: typeof save.raidDuelDayKey === 'string' ? save.raidDuelDayKey : '',
            shopClanChestsToday: asInt(save.shopClanChestsToday),
            shopClanChestDayKey:
              typeof save.shopClanChestDayKey === 'string' ? save.shopClanChestDayKey : '',
          },
          today,
        );
        systemPaid = clampSystemGoldToDayCap(
          Math.floor(plan.systemGoldWanted * effectiveMul),
          refreshed.raidDuelSystemGoldToday,
        );
        const credit = winnerEscrow + stakeToWinner + systemPaid;
        const goldAfter = gold + credit;
        save.gold = goldAfter;
        save.raidDuelMatchesToday = refreshed.raidDuelMatchesToday + 1;
        save.raidDuelSystemGoldToday = refreshed.raidDuelSystemGoldToday + systemPaid;
        save.raidDuelDayKey = today;
        await writeSave(q, plan.winnerOwnerKey!, save, winRow.schema_version, walletPatchFromSave(save));
        winnerGoldAfter = goldAfter;
        if (winnerEscrow > 0) {
          await insertLedger(q, {
            matchId: plan.matchId,
            userId: plan.winnerUserId,
            kind: 'refund_own_escrow',
            amount: winnerEscrow,
            goldBefore: gold,
            goldAfter: gold + winnerEscrow,
          });
        }
        await insertLedger(q, {
          matchId: plan.matchId,
          userId: plan.winnerUserId,
          kind: 'payout_stake',
          amount: stakeToWinner,
          goldBefore: gold + winnerEscrow,
          goldAfter: gold + winnerEscrow + stakeToWinner,
        });
        if (systemPaid > 0) {
          await insertLedger(q, {
            matchId: plan.matchId,
            userId: plan.winnerUserId,
            kind: 'payout_system',
            amount: systemPaid,
            goldBefore: gold + winnerEscrow + stakeToWinner,
            goldAfter,
          });
        }
      }
    }

    // Loser: escrow already deducted; optional rematch refund; bump day counter.
    const loseRow = await lockSave(q, plan.loserOwnerKey!);
    let loserGoldAfter: number | null = null;
    if (loseRow) {
      const save = parseSave(loseRow.payload);
      if (save) {
        const gold = asInt(save.gold);
        const today = dayKey();
        const refreshed = refreshRaidDuelDay(
          {
            raidDuelMatchesToday: asInt(save.raidDuelMatchesToday),
            raidDuelSystemGoldToday: asInt(save.raidDuelSystemGoldToday),
            raidDuelDayKey: typeof save.raidDuelDayKey === 'string' ? save.raidDuelDayKey : '',
            shopClanChestsToday: asInt(save.shopClanChestsToday),
            shopClanChestDayKey:
              typeof save.shopClanChestDayKey === 'string' ? save.shopClanChestDayKey : '',
          },
          today,
        );
        const goldAfter = gold + refundToLoser;
        save.gold = goldAfter;
        save.raidDuelMatchesToday = refreshed.raidDuelMatchesToday + 1;
        save.raidDuelSystemGoldToday = refreshed.raidDuelSystemGoldToday;
        save.raidDuelDayKey = today;
        await writeSave(q, plan.loserOwnerKey!, save, loseRow.schema_version, walletPatchFromSave(save));
        loserGoldAfter = goldAfter;
        await insertLedger(q, {
          matchId: plan.matchId,
          userId: plan.loserUserId,
          kind: 'loss_escrow',
          amount: -loserEscrow,
          goldBefore: gold + loserEscrow,
          goldAfter: gold,
          meta: { note: 'escrow already held' },
        });
        if (refundToLoser > 0) {
          await insertLedger(q, {
            matchId: plan.matchId,
            userId: plan.loserUserId,
            kind: 'refund_rematch',
            amount: refundToLoser,
            goldBefore: gold,
            goldAfter,
            meta: { payoutMul: effectiveMul },
          });
        }
      }
    }

    await insertLedger(q, {
      matchId: plan.matchId,
      userId: 'system',
      kind: 'burn',
      amount: -burnActual,
      goldBefore: 0,
      goldAfter: 0,
      meta: { fromEscrow: loserEscrow },
    });
    await insertLedger(q, {
      matchId: plan.matchId,
      userId: plan.winnerUserId,
      kind: 'settle_marker',
      amount: 0,
      goldBefore: 0,
      goldAfter: 0,
    });

    return {
      ok: true as const,
      burn: burnActual,
      stakeToWinner,
      systemPaid,
      winnerGoldAfter,
      loserGoldAfter,
      refunded: false,
    };
  });
}

export type ShopChestBuyResult =
  | {
      ok: true;
      item: Item;
      capeDropped: boolean;
      goldAfter: number;
      raidGoldSeq: number;
      shopClanChestsToday: number;
      clanCapePity: number;
    }
  | { ok: false; error: string; hint?: string; status: number };

/** Server-authoritative shop Clan chest purchase (12k, 2/day, shared pity). */
export async function buyShopClanChest(opts: {
  ownerKey: string;
  userId: string;
  now?: number;
}): Promise<ShopChestBuyResult> {
  const now = opts.now ?? Date.now();
  const today = dayKey(now);
  return withTransaction(async (q) => {
    const row = await lockSave(q, opts.ownerKey);
    if (!row) {
      return { ok: false as const, error: 'missing_save', hint: 'Sync your save first.', status: 400 };
    }
    const save = parseSave(row.payload);
    if (!save || !isHeroClass(save.heroClass)) {
      return { ok: false as const, error: 'bad_save', status: 400 };
    }
    const stagesClearedEarly = asInt(save.stagesCleared);
    if (!raidDuelUnlocked(stagesClearedEarly)) {
      return {
        ok: false as const,
        error: 'locked',
        hint: `Clear Act 9 (${RAID_DUEL_UNLOCK_STAGES} stages) to buy shop Clan chests.`,
        status: 400,
      };
    }
    const gold = asInt(save.gold);
    if (gold < RAID_DUEL_SHOP_CHEST_PRICE) {
      return {
        ok: false as const,
        error: 'gold_low',
        hint: `Need ${RAID_DUEL_SHOP_CHEST_PRICE.toLocaleString()} gold.`,
        status: 400,
      };
    }
    const refreshed = refreshRaidDuelDay(
      {
        raidDuelMatchesToday: asInt(save.raidDuelMatchesToday),
        raidDuelSystemGoldToday: asInt(save.raidDuelSystemGoldToday),
        raidDuelDayKey: typeof save.raidDuelDayKey === 'string' ? save.raidDuelDayKey : '',
        shopClanChestsToday: asInt(save.shopClanChestsToday),
        shopClanChestDayKey:
          typeof save.shopClanChestDayKey === 'string' ? save.shopClanChestDayKey : '',
      },
      today,
    );
    if (refreshed.shopClanChestsToday >= RAID_DUEL_SHOP_CHEST_DAY_CAP) {
      return {
        ok: false as const,
        error: 'shop_cap',
        hint: `Shop Clan chest day cap (${RAID_DUEL_SHOP_CHEST_DAY_CAP}) reached.`,
        status: 400,
      };
    }

    // Shared pity with 4v4; 4v4 day counter untouched.
    const clanDay = refreshClanChestDay(
      {
        clanChestsToday: asInt(save.clanChestsToday),
        clanChestDayKey:
          typeof save.clanChestDayKey === 'string' ? save.clanChestDayKey : today,
        clanCapePity: asInt(save.clanCapePity),
        clanScoreWinsToday: asInt(save.clanScoreWinsToday),
        clanScoreWinsDayKey:
          typeof save.clanScoreWinsDayKey === 'string' ? save.clanScoreWinsDayKey : today,
      },
      today,
    );

    const stagesCleared = stagesClearedEarly;
    const actUnlocked = Math.max(1, Math.min(10, Math.floor(stagesCleared / STAGES_PER_ACT) + 1));
    const nightscarUnlocked =
      save.clanNightscarUnlocked === true ||
      !!(
        save.dungeons &&
        typeof save.dungeons === 'object' &&
        (save.dungeons as Record<string, unknown>)['nightscar-apex']
      );

    const pity = clanDay.clanCapePity;
    const shopCount = refreshed.shopClanChestsToday;
    const seedBase = hashSeed(opts.userId, today, 'shop-clan-chest', shopCount, pity);
    const rng = mulberry32(seedBase);
    const rolled = rollClanChest(rng, {
      heroClass: save.heroClass,
      level: Math.max(1, asInt(save.level, 1)),
      actUnlocked,
      nightscarUnlocked,
      pity,
    });

    const goldAfter = gold - RAID_DUEL_SHOP_CHEST_PRICE;
    save.gold = goldAfter;
    save.shopClanChestsToday = shopCount + 1;
    save.shopClanChestDayKey = today;
    save.clanCapePity = rolled.nextPity;
    // Keep 4v4 counters as refreshed day keys only (do not increment clanChestsToday).
    save.clanChestsToday = clanDay.clanChestsToday;
    save.clanChestDayKey = clanDay.clanChestDayKey;
    save.raidDuelMatchesToday = refreshed.raidDuelMatchesToday;
    save.raidDuelSystemGoldToday = refreshed.raidDuelSystemGoldToday;
    save.raidDuelDayKey = refreshed.raidDuelDayKey;
    const pending = Array.isArray(save.pending) ? [...save.pending] : [];
    pending.push(rolled.item);
    save.pending = pending;

    const raidGoldSeq = await writeSave(q, opts.ownerKey, save, row.schema_version, {
      shopChestsToday: shopCount + 1,
      matchesToday: refreshed.raidDuelMatchesToday,
      systemGoldToday: refreshed.raidDuelSystemGoldToday,
      dayKey: today,
    });
    await insertLedger(q, {
      matchId: null,
      userId: opts.userId,
      kind: `shop_chest_${today}_${shopCount}`,
      amount: -RAID_DUEL_SHOP_CHEST_PRICE,
      goldBefore: gold,
      goldAfter,
      meta: { itemId: rolled.item.id, cape: rolled.capeDropped },
    });

    return {
      ok: true as const,
      item: rolled.item,
      capeDropped: rolled.capeDropped,
      goldAfter,
      raidGoldSeq,
      shopClanChestsToday: shopCount + 1,
      clanCapePity: rolled.nextPity,
    };
  });
}

/** Read gold from save without lock (pre-checks). */
export async function peekSaveGold(ownerKey: string): Promise<{
  gold: number;
  stagesCleared: number;
  matchesToday: number;
  systemGoldToday: number;
  shopChestsToday: number;
  clanCode: string;
  save: Record<string, unknown> | null;
} | null> {
  const { sql } = await import('./db');
  const rows = await sql<{ payload: string }>(
    `select payload from saves where owner_key = $1 limit 1`,
    [ownerKey],
  );
  const row = rows[0];
  if (!row) return null;
  const save = parseSave(row.payload);
  if (!save) return null;
  const today = dayKey();
  const refreshed = refreshRaidDuelDay(
    {
      raidDuelMatchesToday: asInt(save.raidDuelMatchesToday),
      raidDuelSystemGoldToday: asInt(save.raidDuelSystemGoldToday),
      raidDuelDayKey: typeof save.raidDuelDayKey === 'string' ? save.raidDuelDayKey : '',
      shopClanChestsToday: asInt(save.shopClanChestsToday),
      shopClanChestDayKey:
        typeof save.shopClanChestDayKey === 'string' ? save.shopClanChestDayKey : '',
    },
    today,
  );
  const clan =
    save.clan && typeof save.clan === 'object' && !Array.isArray(save.clan)
      ? (save.clan as { code?: unknown })
      : null;
  return {
    gold: asInt(save.gold),
    stagesCleared: asInt(save.stagesCleared),
    matchesToday: refreshed.raidDuelMatchesToday,
    systemGoldToday: refreshed.raidDuelSystemGoldToday,
    shopChestsToday: refreshed.shopClanChestsToday,
    clanCode: typeof clan?.code === 'string' ? clan.code : '',
    save,
  };
}
