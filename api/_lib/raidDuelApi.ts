/**
 * Live Raid Duel API.
 * POST /api/daggah-raid-duel
 * { action: enqueue|poll|cancel|accept|report-phase|forfeit|settle|status|buy-shop-clan-chest }
 */
import { HERO_CLASSES, type HeroClass, type Item, type SkillId } from '../../src/data/types';
import { computeHero, type Gear } from '../../src/data/gear';
import { SLOTS } from '../../src/data/gear';
import {
  RAID_DUEL_QUEUE_TIMEOUT_S,
  canQueueRaidDuel,
  raidDuelEscrowAmount,
  systemGoldForMargin,
} from '../../src/game/raidDuel';
import { simulateRaidDuelMatch, type RaidDuelKit } from '../../src/game/raidDuelSim';
import { sanitizeMemberName, sanitizeClanCode } from '../../src/game/clanAdmit';
import { sanitizeItem } from '../../src/game/state';
import { extractSessionToken, resolveSessionToken, ownerKeyForUser } from './auth';
import { assertCsrf } from './csrf';
import { isDatabaseUnavailable, isUndefinedTable } from './db';
import { hitRateLimit } from './rateLimit';
import { readJsonBody } from './readBody';
import { TEN_MINUTES_MS, envLimit, guardIpAndGlobal } from './traffic';
import {
  buyShopClanChest,
  escrowGoldForMatch,
  peekSaveGold,
  settleMatchGold,
} from './raidDuelGold';
import {
  bothPhasesDone,
  claimSettle,
  finalizeMatch,
  findActiveRaidMatch,
  findLatestRaidMatch,
  getRaidMatch,
  getRaidQueue,
  markForfeit,
  matchHasSettleMarker,
  matchTimedOut,
  isRaidDuelAiUserId,
  payoutMulForMatch,
  pruneStaleRaidQueue,
  publicRaidMatch,
  type RaidMatchRow,
  recordPairFight,
  recordPhaseReport,
  rematchFightCount,
  removeRaidQueue,
  tryFormRaidMatch,
  upsertRaidQueue,
} from './raidDuelStore';

const BODY_MAX_BYTES = 120_000;
const NO_STORE = { 'cache-control': 'private, no-store' } as const;
const IP_LIMIT = 800;
const GLOBAL_LIMIT = 12_000;

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return Response.json(data, { status, headers: { ...NO_STORE, ...extra } });
}

function limited(retryAfterSec: number): Response {
  return json({ error: 'rate_limited', retryAfterSec }, 429, {
    'retry-after': String(retryAfterSec),
  });
}

function parseMatchResult(match: RaidMatchRow): Record<string, unknown> {
  if (!match.result_json) return {};
  try {
    const parsed = JSON.parse(match.result_json) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function payoutFromMatch(match: RaidMatchRow) {
  const result = parseMatchResult(match);
  return {
    stakeToWinner: typeof result.stakeToWinner === 'number' ? result.stakeToWinner : 0,
    systemPaid: match.system_gold,
    burn: match.burn_gold,
    refunded: match.status === 'void' || result.refunded === true,
  };
}

function viewerForMatch(match: RaidMatchRow, viewerUserId?: string | null): string {
  return viewerUserId && (viewerUserId === match.user_a || viewerUserId === match.user_b)
    ? viewerUserId
    : match.user_a;
}

async function viewerPurse(viewerUserId: string | null): Promise<{
  gold: number | null;
  raidGoldSeq: number | null;
}> {
  if (!viewerUserId) return { gold: null, raidGoldSeq: null };
  const peek = await peekSaveGold(ownerKeyForUser(viewerUserId));
  const seq = peek?.save?.raidGoldSeq;
  return {
    gold: peek?.gold ?? null,
    raidGoldSeq: typeof seq === 'number' ? seq : null,
  };
}

/**
 * If a match is marked settled/void but gold never finished (crash or the old
 * bad-kit order), finish the ledger before anyone reads the purse.
 */
async function recoverUnmarkedSettle(match: RaidMatchRow): Promise<RaidMatchRow> {
  if (await matchHasSettleMarker(match.id)) return match;
  const voidRefund = match.status === 'void' || !match.winner_user_id;
  const winnerUserId = voidRefund ? null : match.winner_user_id;
  const loserUserId =
    winnerUserId == null
      ? null
      : winnerUserId === match.user_a
        ? match.user_b
        : match.user_a;
  const winnerIsB = winnerUserId === match.user_b;
  await settleMatchGold({
    matchId: match.id,
    winnerUserId,
    loserUserId,
    winnerOwnerKey: winnerUserId ? ownerKeyForUser(winnerUserId) : null,
    loserOwnerKey: loserUserId ? ownerKeyForUser(loserUserId) : null,
    escrowWinner: winnerIsB ? match.escrow_b : match.escrow_a,
    escrowLoser: winnerIsB ? match.escrow_a : match.escrow_b,
    payoutMul: match.payout_mul,
    systemGoldWanted: match.system_gold,
    voidRefund,
    refundSides: refundSidesFor(match),
  });
  return (await getRaidMatch(match.id)) ?? match;
}

/** Settled/void payload the waiting peer can apply: viewer scores, gold, payout. */
async function settledMatchResponse(
  match: RaidMatchRow,
  viewerUserId?: string | null,
): Promise<Response> {
  const recovered =
    match.status === 'settled' || match.status === 'void'
      ? await recoverUnmarkedSettle(match)
      : match;
  const viewer = viewerForMatch(recovered, viewerUserId);
  const purse = await viewerPurse(viewer);
  return json({
    ok: true,
    status: recovered.status,
    match: publicRaidMatch(recovered, viewer),
    gold: purse.gold,
    raidGoldSeq: purse.raidGoldSeq,
    payout: payoutFromMatch(recovered),
  });
}

function internalError(error: unknown, where: string): Response {
  console.error(`${where} failed`, error instanceof Error ? error.message : 'unknown');
  if (isDatabaseUnavailable(error)) {
    return json(
      { error: 'database_unavailable', hint: 'Raid duel is temporarily unavailable.' },
      503,
    );
  }
  if (isUndefinedTable(error)) {
    return json(
      { error: 'schema_missing', hint: 'Raid duel tables are not ready yet.' },
      503,
    );
  }
  return json({ error: 'internal', hint: 'Raid duel request failed.' }, 500);
}

async function requireUser(request: Request) {
  const token = extractSessionToken(request);
  if (!token) return { error: json({ error: 'unauthorized' }, 401) as Response };
  const user = await resolveSessionToken(token);
  if (!user) return { error: json({ error: 'unauthorized' }, 401) as Response };
  return { token, user };
}

function isHeroClass(v: unknown): v is HeroClass {
  return typeof v === 'string' && (HERO_CLASSES as readonly string[]).includes(v);
}

function parseKitFromSave(
  save: Record<string, unknown>,
  userId: string,
  displayName: string,
): RaidDuelKit | null {
  if (!isHeroClass(save.heroClass)) return null;
  const level = Math.max(1, Math.min(99, Math.floor(Number(save.level) || 1)));
  const loadoutRaw = Array.isArray(save.loadout) ? save.loadout : [];
  const loadout = loadoutRaw
    .filter((x): x is string => typeof x === 'string')
    .map((x) => x.slice(0, 48) as SkillId)
    .slice(0, 4);
  const primary =
    typeof save.primary === 'string' && save.primary.trim()
      ? (save.primary.slice(0, 48) as SkillId)
      : null;
  const gearIn = save.gear && typeof save.gear === 'object' && !Array.isArray(save.gear)
    ? (save.gear as Gear)
    : {};
  const gear: Gear = {};
  for (const slot of SLOTS) {
    const item = gearIn[slot];
    if (item && typeof item === 'object') gear[slot] = sanitizeItem(item as Item, save.heroClass);
  }
  const totals = computeHero(level, gear, save.heroClass, loadout);
  const clan =
    save.clan && typeof save.clan === 'object' && !Array.isArray(save.clan)
      ? (save.clan as { code?: unknown })
      : null;
  return {
    userId,
    name: sanitizeMemberName(displayName),
    heroClass: save.heroClass,
    level,
    cp: totals.cp,
    loadout,
    primary,
    gear,
    clanCode: sanitizeClanCode(typeof clan?.code === 'string' ? clan.code : ''),
  };
}

function parseKitJson(raw: string): RaidDuelKit | null {
  try {
    const k = JSON.parse(raw) as RaidDuelKit;
    if (!k || !isHeroClass(k.heroClass)) return null;
    // Rebuild through kitFromSave sanitizer path so forged stats/gear cannot
    // inflate CP beyond computeHero of sanitized items.
    const gear: Gear = {};
    const src = k.gear && typeof k.gear === 'object' ? k.gear : {};
    for (const slot of SLOTS) {
      const item = (src as Gear)[slot];
      if (item && typeof item === 'object') {
        gear[slot] = sanitizeItem(item as Item, k.heroClass);
      }
    }
    const loadout = (Array.isArray(k.loadout) ? k.loadout : [])
      .filter((x): x is SkillId => typeof x === 'string')
      .map((x) => x.slice(0, 48) as SkillId)
      .slice(0, 4);
    const primary =
      typeof k.primary === 'string' && loadout.includes(k.primary as SkillId)
        ? (k.primary as SkillId)
        : null;
    const level = Math.max(1, Math.min(99, Math.floor(Number(k.level) || 1)));
    const totals = computeHero(level, gear, k.heroClass, loadout);
    return {
      userId: typeof k.userId === 'string' ? k.userId.slice(0, 64) : '',
      name: sanitizeMemberName(typeof k.name === 'string' ? k.name : 'Fighter'),
      heroClass: k.heroClass,
      level,
      cp: totals.cp,
      loadout,
      primary,
      gear,
      clanCode: sanitizeClanCode(typeof k.clanCode === 'string' ? k.clanCode : ''),
    };
  } catch {
    return null;
  }
}

async function phaseCompletion(matchId: string, userId: string): Promise<{
  race: boolean;
  raid: boolean;
}> {
  const rows = await sqlReports(matchId, userId);
  return {
    race: rows.some((r) => r.phase === 'race'),
    raid: rows.some((r) => r.phase === 'raid'),
  };
}

async function sqlReports(matchId: string, userId?: string) {
  const { sql } = await import('./db');
  if (userId) {
    return sql<{ user_id: string; phase: string }>(
      `select user_id, phase from raid_duel_reports where match_id = $1 and user_id = $2`,
      [matchId, userId],
    );
  }
  return sql<{ user_id: string; phase: string }>(
    `select user_id, phase from raid_duel_reports where match_id = $1`,
    [matchId],
  );
}

function refundSidesFor(match: {
  user_a: string;
  user_b: string;
  escrow_a: number;
  escrow_b: number;
}) {
  return [
    {
      userId: match.user_a,
      ownerKey: ownerKeyForUser(match.user_a),
      escrow: match.escrow_a,
    },
    {
      userId: match.user_b,
      ownerKey: ownerKeyForUser(match.user_b),
      escrow: match.escrow_b,
    },
  ];
}

async function settleRaidMatch(
  matchId: string,
  opts: {
    forfeitUserId?: string | null;
    bothDisconnect?: boolean;
    allowPending?: boolean;
    /** When set, response includes this player's post-settle gold. */
    viewerUserId?: string | null;
  } = {},
): Promise<Response> {
  const match = await getRaidMatch(matchId);
  if (!match) return json({ error: 'not_found' }, 404);
  if (match.status === 'settled' || match.status === 'void') {
    return settledMatchResponse(match, opts.viewerUserId);
  }

  const forfeitUserId = opts.forfeitUserId ?? match.forfeit_user_id;
  const bothAccepted = match.accepted_a && match.accepted_b;
  const phasesDone = await bothPhasesDone(matchId);

  // Block premature settle that would mint system gold / transfer stake
  // unless forfeit, timeout void, or both phases reported after accept.
  if (
    !opts.bothDisconnect &&
    !forfeitUserId &&
    !opts.allowPending &&
    (!bothAccepted || !phasesDone)
  ) {
    return json(
      {
        error: 'not_ready',
        hint: 'Both players must accept and finish race + raid before settle.',
      },
      400,
    );
  }

  const claimed = await claimSettle(matchId);
  if (!claimed) {
    const again = await getRaidMatch(matchId);
    if (again && (again.status === 'settled' || again.status === 'void')) {
      return settledMatchResponse(again, opts.viewerUserId);
    }
    // Another worker is settling — return current.
    return json({ ok: true, status: 'settling', matchId });
  }

  const kitA = parseKitJson(match.kit_a);
  const kitB = parseKitJson(match.kit_b);
  if (!kitA || !kitB) {
    // Refund before flipping status to void. A void row is no longer active, so
    // a crash between finalize and refund used to leave both stakes escrowed.
    await settleMatchGold({
      matchId,
      winnerUserId: null,
      loserUserId: null,
      winnerOwnerKey: null,
      loserOwnerKey: null,
      escrowWinner: match.escrow_a,
      escrowLoser: match.escrow_b,
      payoutMul: 0,
      systemGoldWanted: 0,
      voidRefund: true,
      refundSides: refundSidesFor(match),
    });
    await finalizeMatch(matchId, {
      status: 'void',
      winnerUserId: null,
      aScore: 0,
      bScore: 0,
      systemGold: 0,
      burnGold: 0,
      payoutMul: 0,
      resultJson: JSON.stringify({ error: 'bad_kit', refunded: true }),
    });
    const voided = await getRaidMatch(matchId);
    if (voided) return settledMatchResponse(voided, opts.viewerUserId);
    return json({ ok: true, status: 'void', hint: 'Invalid kits; escrow refunded.' });
  }

  const vsAi = isRaidDuelAiUserId(match.user_a) || isRaidDuelAiUserId(match.user_b);
  const prior = vsAi ? 0 : await rematchFightCount(match.user_a, match.user_b);
  let payoutMul = payoutMulForMatch({
    sameClan: match.same_clan,
    priorFights: prior,
    vsAi,
  });

  let winnerUserId: string | null = null;
  let aScore = 0;
  let bScore = 0;
  let systemWanted = 0;
  let voidRefund = false;
  let result: unknown = null;

  if (opts.bothDisconnect) {
    voidRefund = true;
    result = { reason: 'both_disconnect' };
  } else if (forfeitUserId) {
    // Only pay out if the winner had accepted (escrowed). Otherwise void.
    const winnerId = forfeitUserId === match.user_a ? match.user_b : match.user_a;
    const winnerAccepted =
      winnerId === match.user_a ? match.accepted_a : match.accepted_b;
    if (!winnerAccepted && !bothAccepted) {
      voidRefund = true;
      result = { reason: 'forfeit_before_accept', forfeitUserId };
    } else {
      winnerUserId = winnerId;
      const floor = systemGoldForMargin(0, true);
      systemWanted = floor.systemGold;
      aScore = winnerUserId === match.user_a ? 1 : 0;
      bScore = winnerUserId === match.user_b ? 1 : 0;
      result = { reason: 'forfeit', forfeitUserId, band: floor.band };
    }
  } else {
    const sim = simulateRaidDuelMatch(kitA, kitB, Number(match.seed) || 1);
    aScore = sim.aScore;
    bScore = sim.bScore;
    result = sim;
    if (sim.winner === 'tie') {
      voidRefund = true;
      payoutMul = 0;
    } else {
      winnerUserId = sim.winner === 'a' ? match.user_a : match.user_b;
      systemWanted = sim.systemGold;
    }
  }

  const loserUserId =
    winnerUserId == null
      ? null
      : winnerUserId === match.user_a
        ? match.user_b
        : match.user_a;

  const escrowWinner =
    winnerUserId === match.user_a
      ? match.escrow_a
      : winnerUserId === match.user_b
        ? match.escrow_b
        : match.escrow_a;
  const escrowLoser =
    loserUserId === match.user_a
      ? match.escrow_a
      : loserUserId === match.user_b
        ? match.escrow_b
        : match.escrow_b;

  const paid = await settleMatchGold({
    matchId,
    winnerUserId,
    loserUserId,
    winnerOwnerKey: winnerUserId ? ownerKeyForUser(winnerUserId) : null,
    loserOwnerKey: loserUserId ? ownerKeyForUser(loserUserId) : null,
    escrowWinner,
    escrowLoser,
    payoutMul: voidRefund ? 0 : payoutMul,
    systemGoldWanted: systemWanted,
    voidRefund,
    refundSides: refundSidesFor(match),
  });

  if (!vsAi) await recordPairFight(match.user_a, match.user_b, matchId);

  await finalizeMatch(matchId, {
    status: voidRefund ? 'void' : 'settled',
    winnerUserId,
    aScore,
    bScore,
    systemGold: paid.systemPaid,
    burnGold: paid.burn,
    payoutMul: voidRefund ? 0 : payoutMul,
    resultJson: JSON.stringify({
      ...(typeof result === 'object' && result ? result : { result }),
      stakeToWinner: paid.stakeToWinner,
      systemPaid: paid.systemPaid,
      burn: paid.burn,
      refunded: paid.refunded,
    }),
    forfeitUserId,
  });

  const settled = await getRaidMatch(matchId);
  const viewer = opts.viewerUserId ?? null;
  const purse = await viewerPurse(
    viewer && (viewer === match.user_a || viewer === match.user_b) ? viewer : null,
  );
  return json({
    ok: true,
    status: settled?.status ?? 'settled',
    match: settled ? publicRaidMatch(settled, viewerForMatch(match, viewer)) : null,
    gold: purse.gold ?? paid.winnerGoldAfter ?? paid.loserGoldAfter ?? null,
    raidGoldSeq: purse.raidGoldSeq,
    payout: {
      stakeToWinner: paid.stakeToWinner,
      systemPaid: paid.systemPaid,
      burn: paid.burn,
      refunded: paid.refunded,
      winnerGoldAfter: paid.winnerGoldAfter,
      loserGoldAfter: paid.loserGoldAfter,
    },
  });
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: { ...NO_STORE, allow: 'POST, OPTIONS' },
  });
}

export async function POST(request: Request): Promise<Response> {
  try {
    const csrf = assertCsrf(request);
    if (csrf) return csrf;
    const pre = await guardIpAndGlobal(
      request,
      'raidduel:post',
      envLimit('DAGGAH_RAID_DUEL_IP_LIMIT', IP_LIMIT),
      envLimit('DAGGAH_RAID_DUEL_GLOBAL_LIMIT', GLOBAL_LIMIT),
      TEN_MINUTES_MS,
    );
    if (!pre.ok) return limited(pre.retryAfterSec);

    let body: unknown;
    try {
      body = await readJsonBody(request, BODY_MAX_BYTES);
    } catch (error) {
      if (error instanceof Error && error.message === 'too_large') {
        return json({ error: 'payload_too_large' }, 413);
      }
      return json({ error: 'invalid_json' }, 400);
    }
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      return json({ error: 'invalid_body' }, 400);
    }
    const obj = body as Record<string, unknown>;
    const action = typeof obj.action === 'string' ? obj.action : '';

    const auth = await requireUser(request);
    if ('error' in auth && auth.error) return auth.error;
    const { user } = auth as { user: { id: string; username: string } };

    const rate = await hitRateLimit(`raidduel:post:${user.id}`, 180, 10 * 60 * 1000);
    if (!rate.ok) return limited(rate.retryAfterSec);

    if (Math.random() < 0.1) {
      void pruneStaleRaidQueue().catch(() => undefined);
    }

    if (action === 'buy-shop-clan-chest') {
      const bought = await buyShopClanChest({
        ownerKey: ownerKeyForUser(user.id),
        userId: user.id,
      });
      if (!bought.ok) {
        return json({ error: bought.error, hint: bought.hint }, bought.status);
      }
      return json({
        ok: true,
        status: 'shop-clan-chest',
        item: bought.item,
        capeDropped: bought.capeDropped,
        gold: bought.goldAfter,
        raidGoldSeq: bought.raidGoldSeq,
        shopClanChestsToday: bought.shopClanChestsToday,
        clanCapePity: bought.clanCapePity,
      });
    }

    if (action === 'cancel') {
      await removeRaidQueue(user.id);
      return json({ ok: true, status: 'cancelled' });
    }

    if (action === 'status') {
      const requestedId = typeof obj.matchId === 'string' ? obj.matchId.slice(0, 48) : '';
      let active = await findActiveRaidMatch(user.id);
      if (requestedId) {
        const requested = await getRaidMatch(requestedId);
        if (!requested) return json({ error: 'not_found' }, 404);
        if (requested.user_a !== user.id && requested.user_b !== user.id) {
          return json({ error: 'forbidden' }, 403);
        }
        // Peer already settled: waiter must see scores + purse, not idle.
        if (requested.status === 'settled' || requested.status === 'void') {
          return settledMatchResponse(requested, user.id);
        }
        active = requested;
      }
      if (active) {
        if (matchTimedOut(active) && (active.status === 'active' || active.status === 'pending_accept')) {
          if (!active.accepted_a && !active.accepted_b) {
            return settleRaidMatch(active.id, { bothDisconnect: true, allowPending: true , viewerUserId: user.id });
          }
          if (active.status === 'pending_accept') {
            // Accept timeout: whoever didn't accept forfeits if the other did.
            if (active.accepted_a !== active.accepted_b) {
              const slow = active.accepted_a ? active.user_b : active.user_a;
              await markForfeit(active.id, slow);
              return settleRaidMatch(active.id, { forfeitUserId: slow, allowPending: true , viewerUserId: user.id });
            }
            return settleRaidMatch(active.id, { bothDisconnect: true, allowPending: true , viewerUserId: user.id });
          }
          const aDone = await phaseCompletion(active.id, active.user_a);
          const bDone = await phaseCompletion(active.id, active.user_b);
          const aComplete = aDone.race && aDone.raid;
          const bComplete = bDone.race && bDone.raid;
          // Both finished race+raid — settle normally (do not void a completed duel).
          if (aComplete && bComplete) {
            return settleRaidMatch(active.id, { viewerUserId: user.id });
          }
          if (aComplete && !bComplete) {
            await markForfeit(active.id, active.user_b);
            return settleRaidMatch(active.id, { forfeitUserId: active.user_b , viewerUserId: user.id });
          }
          if (bComplete && !aComplete) {
            await markForfeit(active.id, active.user_a);
            return settleRaidMatch(active.id, { forfeitUserId: active.user_a , viewerUserId: user.id });
          }
          // Neither finished after grace → void + refund.
          return settleRaidMatch(active.id, { bothDisconnect: true, allowPending: true , viewerUserId: user.id });
        }
        return json({ ok: true, status: active.status, match: publicRaidMatch(active, user.id) });
      }
      const ticket = await getRaidQueue(user.id);
      if (ticket) {
        return json({
          ok: true,
          status: 'queued',
          ticketId: ticket.ticket_id,
          waitS: Math.round(
            (Math.max(0, Date.now() - new Date(ticket.created_at).getTime()) / 1000) * 10,
          ) / 10,
          fallbackAfterS: RAID_DUEL_QUEUE_TIMEOUT_S,
        });
      }
      const latest = await findLatestRaidMatch(user.id);
      if (latest && (latest.status === 'settled' || latest.status === 'void')) {
        const settledAt = latest.settled_at
          ? latest.settled_at instanceof Date
            ? latest.settled_at.getTime()
            : new Date(latest.settled_at).getTime()
          : 0;
        if (settledAt && Date.now() - settledAt < 15 * 60 * 1000) {
          return settledMatchResponse(latest, user.id);
        }
      }
      return json({ ok: true, status: 'idle' });
    }

    if (action === 'enqueue' || action === 'poll') {
      const active = await findActiveRaidMatch(user.id);
      if (active) {
        return json({ ok: true, status: 'matched', match: publicRaidMatch(active, user.id) });
      }

      if (action === 'enqueue') {
        const peek = await peekSaveGold(ownerKeyForUser(user.id));
        if (!peek || !peek.save) {
          return json(
            { error: 'missing_save', hint: 'Sync your save, then queue again.' },
            400,
          );
        }
        const gate = canQueueRaidDuel({
          stagesCleared: peek.stagesCleared,
          gold: peek.gold,
          matchesToday: peek.matchesToday,
        });
        if (!gate.ok) {
          return json({ error: gate.error, hint: gate.hint }, 400);
        }
        const kit = parseKitFromSave(peek.save, user.id, user.username);
        if (!kit) return json({ error: 'bad_kit', hint: 'Hero kit incomplete.' }, 400);

        await upsertRaidQueue({
          userId: user.id,
          displayName: user.username,
          clanCode: kit.clanCode || peek.clanCode || '',
          cp: kit.cp,
          kitJson: JSON.stringify(kit),
        });
      }

      const formed = await tryFormRaidMatch(user.id);
      if (formed.cancelledEmpty) {
        return json({
          ok: true,
          status: 'cancelled',
          hint: 'No opponent found. Queue cancelled.',
        });
      }
      if (formed.match) {
        return json({
          ok: true,
          status: 'matched',
          match: publicRaidMatch(formed.match, user.id),
        });
      }
      const ticket = formed.ticket ?? (await getRaidQueue(user.id));
      if (!ticket) {
        if (action === 'poll') {
          return json({
            ok: true,
            status: 'idle',
            fallbackAfterS: RAID_DUEL_QUEUE_TIMEOUT_S,
          });
        }
        return json({ error: 'not_queued' }, 404);
      }
      const waitS =
        Math.round(
          (Math.max(0, Date.now() - new Date(ticket.created_at).getTime()) / 1000) * 10,
        ) / 10;
      return json({
        ok: true,
        status: 'queued',
        ticketId: ticket.ticket_id,
        waitS,
        fallbackAfterS: RAID_DUEL_QUEUE_TIMEOUT_S,
        stakePreview: raidDuelEscrowAmount(
          (await peekSaveGold(ownerKeyForUser(user.id)))?.gold ?? 0,
        ),
      });
    }

    if (action === 'accept') {
      const matchId = typeof obj.matchId === 'string' ? obj.matchId.slice(0, 48) : '';
      if (!matchId) return json({ error: 'missing_match' }, 400);
      const match = await getRaidMatch(matchId);
      if (!match) return json({ error: 'not_found' }, 404);
      if (match.user_a !== user.id && match.user_b !== user.id) {
        return json({ error: 'forbidden' }, 403);
      }
      if (match.status !== 'pending_accept' && match.status !== 'active') {
        if (match.status === 'settled' || match.status === 'void') {
          return settledMatchResponse(match, user.id);
        }
        return json({ ok: true, status: match.status, match: publicRaidMatch(match, user.id) });
      }

      const peek = await peekSaveGold(ownerKeyForUser(user.id));
      if (!peek) return json({ error: 'missing_save' }, 400);
      const escrowWant = raidDuelEscrowAmount(peek.gold);
      // Escrow + markAccepted share one transaction so a void mid-accept
      // cannot strand gold without an accepted flag.
      const escrowed = await escrowGoldForMatch({
        ownerKey: ownerKeyForUser(user.id),
        userId: user.id,
        matchId,
        escrow: escrowWant,
        markAccepted: true,
      });
      if (!escrowed.ok) {
        return json({ error: escrowed.error, hint: escrowed.hint }, 400);
      }
      const updated = await getRaidMatch(matchId);
      return json({
        ok: true,
        status: updated?.status ?? 'pending_accept',
        escrow: escrowed.escrow,
        gold: escrowed.goldAfter >= 0 ? escrowed.goldAfter : peek.gold,
        raidGoldSeq: (await peekSaveGold(ownerKeyForUser(user.id)))?.save?.raidGoldSeq ?? null,
        match: updated ? publicRaidMatch(updated, user.id) : null,
      });
    }

    if (action === 'report-phase') {
      const matchId = typeof obj.matchId === 'string' ? obj.matchId.slice(0, 48) : '';
      const phase = obj.phase === 'raid' ? 'raid' : obj.phase === 'forfeit' ? 'forfeit' : 'race';
      if (!matchId) return json({ error: 'missing_match' }, 400);
      const match = await getRaidMatch(matchId);
      if (!match) return json({ error: 'not_found' }, 404);
      if (match.user_a !== user.id && match.user_b !== user.id) {
        return json({ error: 'forbidden' }, 403);
      }
      if (match.status === 'settled' || match.status === 'void') {
        return settledMatchResponse(match, user.id);
      }
      if (phase === 'forfeit') {
        await markForfeit(matchId, user.id);
        return settleRaidMatch(matchId, { forfeitUserId: user.id, allowPending: true , viewerUserId: user.id });
      }
      if (match.status !== 'active') {
        return json({ error: 'not_active', hint: 'Accept the match first.' }, 400);
      }
      await recordPhaseReport(matchId, user.id, phase);
      const opponentId = match.user_a === user.id ? match.user_b : match.user_a;
      if (isRaidDuelAiUserId(opponentId)) {
        await recordPhaseReport(matchId, opponentId, phase);
      }
      const done = await bothPhasesDone(matchId);
      if (done) {
        return settleRaidMatch(matchId, { viewerUserId: user.id });
      }
      return json({
        ok: true,
        status: 'active',
        awaitingPeer: true,
        match: publicRaidMatch((await getRaidMatch(matchId))!, user.id),
      });
    }

    if (action === 'forfeit') {
      const matchId = typeof obj.matchId === 'string' ? obj.matchId.slice(0, 48) : '';
      if (!matchId) return json({ error: 'missing_match' }, 400);
      const match = await getRaidMatch(matchId);
      if (!match) return json({ error: 'not_found' }, 404);
      if (match.user_a !== user.id && match.user_b !== user.id) {
        return json({ error: 'forbidden' }, 403);
      }
      await markForfeit(matchId, user.id);
      return settleRaidMatch(matchId, { forfeitUserId: user.id, allowPending: true , viewerUserId: user.id });
    }

    if (action === 'settle') {
      const matchId = typeof obj.matchId === 'string' ? obj.matchId.slice(0, 48) : '';
      if (!matchId) return json({ error: 'missing_match' }, 400);
      const match = await getRaidMatch(matchId);
      if (!match) return json({ error: 'not_found' }, 404);
      if (match.user_a !== user.id && match.user_b !== user.id) {
        return json({ error: 'forbidden' }, 403);
      }
      // Client settle is only a nudge — server still requires accept + phases
      // (or forfeit / timeout paths).
      return settleRaidMatch(matchId, { viewerUserId: user.id });
    }

    return json({ error: 'unknown_action' }, 400);
  } catch (error) {
    return internalError(error, 'POST /api/daggah-raid-duel');
  }
}
