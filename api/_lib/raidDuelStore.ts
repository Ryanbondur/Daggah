/**
 * Postgres-backed Raid Duel queue + matches.
 */
import {
  RAID_DUEL_AI_FILL_S,
  RAID_DUEL_AI_NAME,
  RAID_DUEL_QUEUE_STALE_S,
  RAID_DUEL_QUEUE_TIMEOUT_S,
  RAID_DUEL_REPORT_GRACE_S,
  isRaidDuelAiUserId,
  raidDuelCpBand,
  raidDuelTicketsCompatible,
  rematchPayoutMul,
} from '../../src/game/raidDuel';
import { matchBandTitle } from '../../src/game/clanBrackets';
import { randomBytes, randomUUID } from './webCrypto';
import { sql, withTransaction } from './db';

export type RaidQueueRow = {
  user_id: string;
  ticket_id: string;
  display_name: string;
  clan_code: string;
  cp: number;
  kit_json: string;
  created_at: string | Date;
};

export type RaidMatchRow = {
  id: string;
  seed: number;
  status: string;
  band_label: string;
  user_a: string;
  user_b: string;
  name_a: string;
  name_b: string;
  clan_a: string;
  clan_b: string;
  cp_a: number;
  cp_b: number;
  kit_a: string;
  kit_b: string;
  escrow_a: number;
  escrow_b: number;
  same_clan: boolean;
  winner_user_id: string | null;
  a_score: number | null;
  b_score: number | null;
  system_gold: number;
  burn_gold: number;
  payout_mul: number;
  result_json: string | null;
  accepted_a: boolean;
  accepted_b: boolean;
  phase_a_done: boolean;
  phase_b_done: boolean;
  forfeit_user_id: string | null;
  created_at: string | Date;
  accepted_at: string | Date | null;
  settled_at: string | Date | null;
};

const MATCH_COLS = `id, seed, status, band_label, user_a, user_b, name_a, name_b,
  clan_a, clan_b, cp_a, cp_b, kit_a, kit_b, escrow_a, escrow_b, same_clan,
  winner_user_id, a_score, b_score, system_gold, burn_gold, payout_mul, result_json,
  accepted_a, accepted_b, phase_a_done, phase_b_done, forfeit_user_id,
  created_at, accepted_at, settled_at`;

function asTime(v: string | Date | null | undefined): number {
  if (!v) return 0;
  return v instanceof Date ? v.getTime() : new Date(v).getTime();
}

function waitSeconds(createdAt: string | Date, nowMs: number): number {
  return Math.max(0, (nowMs - asTime(createdAt)) / 1000);
}

function seedFromBytes(): number {
  const bytes = randomBytes(4);
  const raw =
    ((bytes[0]! << 24) | (bytes[1]! << 16) | (bytes[2]! << 8) | bytes[3]!) & 0x7fffffff;
  return raw || 1;
}

function pairKey(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

export async function removeRaidQueue(userId: string): Promise<void> {
  await sql(`delete from raid_duel_queue where user_id = $1`, [userId]);
}

export async function getRaidQueue(userId: string): Promise<RaidQueueRow | null> {
  const rows = await sql<RaidQueueRow>(
    `select user_id, ticket_id, display_name, clan_code, cp, kit_json, created_at
     from raid_duel_queue where user_id = $1 limit 1`,
    [userId],
  );
  return rows[0] ?? null;
}

export async function upsertRaidQueue(input: {
  userId: string;
  displayName: string;
  clanCode: string;
  cp: number;
  kitJson: string;
}): Promise<RaidQueueRow> {
  const ticketId = `rdq_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const rows = await sql<RaidQueueRow>(
    `insert into raid_duel_queue
       (user_id, ticket_id, display_name, clan_code, cp, kit_json, created_at)
     values ($1,$2,$3,$4,$5,$6, now())
     on conflict (user_id) do update set
       display_name = excluded.display_name,
       clan_code = excluded.clan_code,
       cp = excluded.cp,
       kit_json = excluded.kit_json
     returning user_id, ticket_id, display_name, clan_code, cp, kit_json, created_at`,
    [
      input.userId,
      ticketId,
      input.displayName,
      input.clanCode,
      input.cp,
      input.kitJson,
    ],
  );
  const row = rows[0];
  if (!row) throw new Error('raid_queue_upsert_failed');
  return row;
}

export async function pruneStaleRaidQueue(nowMs = Date.now()): Promise<number> {
  // Keep tickets through the human-search window so poll can seat AI.
  // Only drop abandoned rows after the client has stopped polling.
  const cutoff = new Date(nowMs - RAID_DUEL_QUEUE_STALE_S * 1000).toISOString();
  const rows = await sql<{ user_id: string }>(
    `delete from raid_duel_queue where created_at < $1::timestamptz returning user_id`,
    [cutoff],
  );
  return rows.length;
}

function raidDuelAiKitJson(playerKitJson: string, aiUserId: string): string {
  try {
    const kit = JSON.parse(playerKitJson) as Record<string, unknown>;
    if (kit && typeof kit === 'object' && !Array.isArray(kit)) {
      return JSON.stringify({
        ...kit,
        userId: aiUserId,
        name: RAID_DUEL_AI_NAME,
        clanCode: '',
      });
    }
  } catch {
    /* fall through to the original kit blob */
  }
  return playerKitJson;
}

async function formAiRaidMatch(ticket: RaidQueueRow): Promise<RaidMatchRow | null> {
  const claimed = await sql<{ user_id: string }>(
    `delete from raid_duel_queue where user_id = $1 returning user_id`,
    [ticket.user_id],
  );
  if (!claimed[0]) return null;

  const id = `rdm_${randomUUID().replace(/-/g, '').slice(0, 18)}`;
  const aiUserId = `ai:${id}`;
  const seed = seedFromBytes();
  const band = raidDuelCpBand(0);
  const bandLabel = `${matchBandTitle(band)} ${band.label}`;
  const aiKit = raidDuelAiKitJson(ticket.kit_json, aiUserId);

  const rows = await sql<RaidMatchRow>(
    `insert into raid_duel_matches
       (id, seed, status, band_label, user_a, user_b, name_a, name_b,
        clan_a, clan_b, cp_a, cp_b, kit_a, kit_b, same_clan, accepted_b, created_at)
     values ($1,$2,'pending_accept',$3,$4,$5,$6,$7,$8,'',$9,$10,$11,$12,false,true, now())
     returning ${MATCH_COLS}`,
    [
      id,
      seed,
      bandLabel,
      ticket.user_id,
      aiUserId,
      ticket.display_name,
      RAID_DUEL_AI_NAME,
      ticket.clan_code || '',
      ticket.cp,
      ticket.cp,
      ticket.kit_json,
      aiKit,
    ],
  );
  return rows[0] ?? null;
}

export async function findActiveRaidMatch(userId: string): Promise<RaidMatchRow | null> {
  const rows = await sql<RaidMatchRow>(
    `select ${MATCH_COLS} from raid_duel_matches
     where (user_a = $1 or user_b = $1)
       and status = any($2::text[])
     order by created_at desc limit 1`,
    [userId, ['pending_accept', 'active', 'settling']],
  );
  return rows[0] ?? null;
}

/** Latest match for this player, including settled/void — used so a waiter can see the result. */
export async function findLatestRaidMatch(userId: string): Promise<RaidMatchRow | null> {
  const rows = await sql<RaidMatchRow>(
    `select ${MATCH_COLS} from raid_duel_matches
     where (user_a = $1 or user_b = $1)
     order by created_at desc limit 1`,
    [userId],
  );
  return rows[0] ?? null;
}

export async function getRaidMatch(matchId: string): Promise<RaidMatchRow | null> {
  const rows = await sql<RaidMatchRow>(
    `select ${MATCH_COLS} from raid_duel_matches where id = $1 limit 1`,
    [matchId],
  );
  return rows[0] ?? null;
}

export async function tryFormRaidMatch(userId: string, nowMs = Date.now()): Promise<{
  match: RaidMatchRow | null;
  ticket: RaidQueueRow | null;
  cancelledEmpty: boolean;
}> {
  const ticket = await getRaidQueue(userId);
  if (!ticket) return { match: null, ticket: null, cancelledEmpty: false };

  const waitS = waitSeconds(ticket.created_at, nowMs);

  const peers = await sql<RaidQueueRow>(
    `select user_id, ticket_id, display_name, clan_code, cp, kit_json, created_at
     from raid_duel_queue where user_id <> $1 order by created_at asc limit 40`,
    [userId],
  );

  const selfSnap = {
    userId: ticket.user_id,
    cp: Number(ticket.cp) || 0,
    waitS,
  };

  let partner: RaidQueueRow | null = null;
  let liveHumans = 0;
  for (const p of peers) {
    const peerWait = waitSeconds(p.created_at, nowMs);
    if (peerWait >= RAID_DUEL_QUEUE_STALE_S) continue;
    liveHumans += 1;
    if (partner) continue;
    if (
      raidDuelTicketsCompatible(selfSnap, {
        userId: p.user_id,
        cp: Number(p.cp) || 0,
        waitS: peerWait,
      })
    ) {
      partner = p;
    }
  }

  if (!partner) {
    const aiAfterS = liveHumans === 0 ? RAID_DUEL_AI_FILL_S : RAID_DUEL_QUEUE_TIMEOUT_S;
    if (waitS >= aiAfterS) {
      const aiMatch = await formAiRaidMatch(ticket);
      if (aiMatch) return { match: aiMatch, ticket: null, cancelledEmpty: false };
    }
    return { match: null, ticket: await getRaidQueue(userId), cancelledEmpty: false };
  }

  // Ensure neither already in an active match.
  const busyA = await findActiveRaidMatch(ticket.user_id);
  const busyB = await findActiveRaidMatch(partner.user_id);
  if (busyA || busyB) {
    return { match: null, ticket, cancelledEmpty: false };
  }

  const band = raidDuelCpBand(Math.max(waitS, waitSeconds(partner.created_at, nowMs)));
  const bandLabel = `${matchBandTitle(band)} ${band.label}`;
  const id = `rdm_${randomUUID().replace(/-/g, '').slice(0, 18)}`;
  const seed = seedFromBytes();
  const sameClan =
    !!ticket.clan_code &&
    !!partner.clan_code &&
    ticket.clan_code === partner.clan_code;

  // Atomically claim both queue rows (delete must remove exactly 2) then insert.
  // If another poll already paired one player, deleted < 2 and we abort.
  const claimed = await sql<{ user_id: string }>(
    `delete from raid_duel_queue
     where user_id = any($1::text[])
     returning user_id`,
    [[ticket.user_id, partner.user_id]],
  );
  if (claimed.length !== 2) {
    // Put ourselves back if we were removed alone.
    if (claimed.some((r) => r.user_id === ticket.user_id)) {
      await upsertRaidQueue({
        userId: ticket.user_id,
        displayName: ticket.display_name,
        clanCode: ticket.clan_code,
        cp: ticket.cp,
        kitJson: ticket.kit_json,
      });
    }
    if (claimed.some((r) => r.user_id === partner.user_id)) {
      await upsertRaidQueue({
        userId: partner.user_id,
        displayName: partner.display_name,
        clanCode: partner.clan_code,
        cp: partner.cp,
        kitJson: partner.kit_json,
      });
    }
    return { match: null, ticket: await getRaidQueue(userId), cancelledEmpty: false };
  }

  const rows = await sql<RaidMatchRow>(
    `insert into raid_duel_matches
       (id, seed, status, band_label, user_a, user_b, name_a, name_b,
        clan_a, clan_b, cp_a, cp_b, kit_a, kit_b, same_clan, created_at)
     values ($1,$2,'pending_accept',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, now())
     returning ${MATCH_COLS}`,
    [
      id,
      seed,
      bandLabel,
      ticket.user_id,
      partner.user_id,
      ticket.display_name,
      partner.display_name,
      ticket.clan_code || '',
      partner.clan_code || '',
      ticket.cp,
      partner.cp,
      ticket.kit_json,
      partner.kit_json,
      sameClan,
    ],
  );
  return { match: rows[0] ?? null, ticket: null, cancelledEmpty: false };
}

export async function markAccepted(
  matchId: string,
  userId: string,
  escrow: number,
): Promise<RaidMatchRow | null> {
  const match = await getRaidMatch(matchId);
  if (!match) return null;
  const isA = match.user_a === userId;
  const isB = match.user_b === userId;
  if (!isA && !isB) return null;
  if (match.status !== 'pending_accept' && match.status !== 'active') return match;

  if (isA) {
    await sql(
      `update raid_duel_matches set
         accepted_a = true,
         escrow_a = $2,
         status = case when accepted_b then 'active' else status end,
         accepted_at = case when accepted_b then coalesce(accepted_at, now()) else accepted_at end
       where id = $1`,
      [matchId, escrow],
    );
  } else {
    await sql(
      `update raid_duel_matches set
         accepted_b = true,
         escrow_b = $2,
         status = case when accepted_a then 'active' else status end,
         accepted_at = case when accepted_a then coalesce(accepted_at, now()) else accepted_at end
       where id = $1`,
      [matchId, escrow],
    );
  }
  return getRaidMatch(matchId);
}

export async function recordPhaseReport(
  matchId: string,
  userId: string,
  phase: 'race' | 'raid' | 'forfeit',
): Promise<{ first: boolean }> {
  const rows = await sql<{ match_id: string }>(
    `insert into raid_duel_reports (match_id, user_id, phase, created_at)
     values ($1,$2,$3, now())
     on conflict do nothing
     returning match_id`,
    [matchId, userId, phase],
  );
  if (phase === 'race') {
    const match = await getRaidMatch(matchId);
    if (match) {
      const isA = match.user_a === userId;
      // Mark side done when both race+raid reported — handled in API.
      void isA;
    }
  }
  return { first: !!rows[0] };
}

export async function bothPhasesDone(matchId: string): Promise<boolean> {
  const reports = await sql<{ user_id: string; phase: string }>(
    `select user_id, phase from raid_duel_reports where match_id = $1`,
    [matchId],
  );
  const match = await getRaidMatch(matchId);
  if (!match) return false;
  const need = new Set([
    `${match.user_a}:race`,
    `${match.user_a}:raid`,
    `${match.user_b}:race`,
    `${match.user_b}:raid`,
  ]);
  for (const r of reports) {
    need.delete(`${r.user_id}:${r.phase}`);
  }
  return need.size === 0;
}

export async function claimSettle(matchId: string): Promise<boolean> {
  // Also reclaim stuck `settling` rows older than report grace so a crashed
  // worker cannot permanently lock escrow. Uses settling_at (not accepted_at)
  // so a long-lived active match is not reclaimed mid-settle.
  const rows = await sql<{ id: string }>(
    `update raid_duel_matches set status = 'settling', settling_at = now()
     where id = $1 and (
       status = any($2::text[])
       or (
         status = 'settling'
         and coalesce(settling_at, accepted_at, created_at)
           < now() - ($3::text || ' seconds')::interval
       )
     )
     returning id`,
    [matchId, ['active', 'pending_accept'], String(RAID_DUEL_REPORT_GRACE_S)],
  );
  return !!rows[0];
}

export async function finalizeMatch(
  matchId: string,
  patch: {
    status: string;
    winnerUserId: string | null;
    aScore: number;
    bScore: number;
    systemGold: number;
    burnGold: number;
    payoutMul: number;
    resultJson: string;
    forfeitUserId?: string | null;
  },
): Promise<void> {
  await sql(
    `update raid_duel_matches set
       status = $2,
       winner_user_id = $3,
       a_score = $4,
       b_score = $5,
       system_gold = $6,
       burn_gold = $7,
       payout_mul = $8,
       result_json = $9,
       forfeit_user_id = coalesce($10, forfeit_user_id),
       settled_at = now()
     where id = $1`,
    [
      matchId,
      patch.status,
      patch.winnerUserId,
      patch.aScore,
      patch.bScore,
      patch.systemGold,
      patch.burnGold,
      patch.payoutMul,
      patch.resultJson,
      patch.forfeitUserId ?? null,
    ],
  );
}

/** Fights vs this opponent in the last 24h (before current match). */
export async function rematchFightCount(userA: string, userB: string): Promise<number> {
  const [lo, hi] = pairKey(userA, userB);
  const rows = await sql<{ fight_count: number; window_started_at: string | Date }>(
    `select fight_count, window_started_at from raid_duel_pair_history
     where user_lo = $1 and user_hi = $2 limit 1`,
    [lo, hi],
  );
  const row = rows[0];
  if (!row) return 0;
  const age = Date.now() - asTime(row.window_started_at);
  if (age > 24 * 60 * 60 * 1000) return 0;
  return Math.max(0, Math.floor(Number(row.fight_count) || 0));
}

export async function matchHasSettleMarker(matchId: string): Promise<boolean> {
  const rows = await sql<{ ok: number }>(
    `select 1 as ok from raid_duel_ledger
     where match_id = $1 and kind = 'settle_marker' limit 1`,
    [matchId],
  );
  return !!rows[0];
}

export async function recordPairFight(
  userA: string,
  userB: string,
  matchId: string,
): Promise<number> {
  const [lo, hi] = pairKey(userA, userB);
  return withTransaction(async (q) => {
    const existing = await q<{
      fight_count: number;
      last_match_id: string | null;
      window_started_at: string | Date;
    }>(
      `select fight_count, last_match_id, window_started_at from raid_duel_pair_history
       where user_lo = $1 and user_hi = $2 limit 1 for update`,
      [lo, hi],
    );
    const row = existing[0];
    // Settle reclaim can re-enter after the fight was already counted.
    if (row?.last_match_id === matchId) {
      return Math.max(0, Math.floor(Number(row.fight_count) || 0));
    }
    const age = row ? Date.now() - asTime(row.window_started_at) : Number.POSITIVE_INFINITY;
    const prior =
      !row || age > 24 * 60 * 60 * 1000
        ? 0
        : Math.max(0, Math.floor(Number(row.fight_count) || 0));
    const next = prior + 1;
    if (prior === 0) {
      await q(
        `insert into raid_duel_pair_history
           (user_lo, user_hi, fight_count, window_started_at, last_match_id, updated_at)
         values ($1,$2,$3, now(), $4, now())
         on conflict (user_lo, user_hi) do update set
           fight_count = $3,
           window_started_at = now(),
           last_match_id = $4,
           updated_at = now()`,
        [lo, hi, next, matchId],
      );
    } else {
      await q(
        `update raid_duel_pair_history set
           fight_count = $3,
           last_match_id = $4,
           updated_at = now()
         where user_lo = $1 and user_hi = $2`,
        [lo, hi, next, matchId],
      );
    }
    return next;
  });
}

export function payoutMulForMatch(opts: {
  sameClan: boolean;
  priorFights: number;
  vsAi?: boolean;
}): number {
  if (opts.vsAi || opts.sameClan) return 0;
  return rematchPayoutMul(opts.priorFights);
}

export { isRaidDuelAiUserId };

/** Forfeit / timeout helpers. */
export async function markForfeit(matchId: string, userId: string): Promise<RaidMatchRow | null> {
  await sql(
    `update raid_duel_matches set forfeit_user_id = $2
     where id = $1 and forfeit_user_id is null`,
    [matchId, userId],
  );
  return getRaidMatch(matchId);
}

export function matchTimedOut(match: RaidMatchRow, nowMs = Date.now()): boolean {
  if (match.status !== 'active' && match.status !== 'pending_accept') return false;
  const start = match.accepted_at ? asTime(match.accepted_at) : asTime(match.created_at);
  return nowMs - start > RAID_DUEL_REPORT_GRACE_S * 1000;
}

export function publicRaidMatch(match: RaidMatchRow, viewerId: string) {
  const youAreA = match.user_a === viewerId;
  return {
    matchId: match.id,
    seed: match.seed,
    status: match.status,
    bandLabel: match.band_label,
    youAreA,
    opponent: {
      userId: youAreA ? match.user_b : match.user_a,
      name: youAreA ? match.name_b : match.name_a,
      cp: youAreA ? match.cp_b : match.cp_a,
      clanCode: youAreA ? match.clan_b : match.clan_a,
    },
    yourEscrow: youAreA ? match.escrow_a : match.escrow_b,
    opponentEscrow: youAreA ? match.escrow_b : match.escrow_a,
    sameClan: match.same_clan,
    accepted: {
      you: youAreA ? match.accepted_a : match.accepted_b,
      opponent: youAreA ? match.accepted_b : match.accepted_a,
    },
    winnerUserId: match.winner_user_id,
    yourScore: youAreA ? match.a_score : match.b_score,
    opponentScore: youAreA ? match.b_score : match.a_score,
    systemGold: match.system_gold,
    burnGold: match.burn_gold,
    payoutMul: match.payout_mul,
    forfeitUserId: match.forfeit_user_id,
    result: match.result_json
      ? (() => {
          try {
            return JSON.parse(match.result_json!);
          } catch {
            return null;
          }
        })()
      : null,
    kitOpponent: youAreA ? match.kit_b : match.kit_a,
    kitYou: youAreA ? match.kit_a : match.kit_b,
  };
}
