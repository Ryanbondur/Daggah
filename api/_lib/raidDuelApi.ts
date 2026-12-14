/**
 * Live Raid Duel API.
 * POST /api/daggah-raid-duel
 * { action: enqueue|poll|cancel|accept|report-phase|forfeit|settle|status|buy-shop-clan-chest }
 */
import { HERO_CLASSES, type HeroClass, type SkillId } from '../../src/data/types';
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
  getRaidMatch,
  getRaidQueue,
  markAccepted,
  markForfeit,
  matchTimedOut,
  payoutMulForMatch,
  pruneStaleRaidQueue,
  publicRaidMatch,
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
    if (item && typeof item === 'object') gear[slot] = item;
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
    return k;
  } catch {
    return null;
  }
}

async function settleRaidMatch(
  matchId: string,
  opts: { forfeitUserId?: string | null; bothDisconnect?: boolean } = {},
): Promise<Response> {
  const match = await getRaidMatch(matchId);
  if (!match) return json({ error: 'not_found' }, 404);
  if (match.status === 'settled' || match.status === 'void') {
    return json({ ok: true, status: match.status, match: publicRaidMatch(match, match.user_a) });
  }

  const claimed = await claimSettle(matchId);
  if (!claimed) {
    const again = await getRaidMatch(matchId);
    if (again && (again.status === 'settled' || again.status === 'void')) {
      return json({ ok: true, status: again.status, match: publicRaidMatch(again, again.user_a) });
    }
    // Another worker is settling — return current.
    return json({ ok: true, status: 'settling', matchId });
  }

  const kitA = parseKitJson(match.kit_a);
  const kitB = parseKitJson(match.kit_b);
  if (!kitA || !kitB) {
    await finalizeMatch(matchId, {
      status: 'void',
      winnerUserId: null,
      aScore: 0,
      bScore: 0,
      systemGold: 0,
      burnGold: 0,
      payoutMul: 0,
      resultJson: JSON.stringify({ error: 'bad_kit' }),
    });
    await settleMatchGold({
      matchId,
      winnerUserId: match.user_a,
      loserUserId: match.user_b,
      winnerOwnerKey: ownerKeyForUser(match.user_a),
      loserOwnerKey: ownerKeyForUser(match.user_b),
      escrowWinner: match.escrow_a,
      escrowLoser: match.escrow_b,
      payoutMul: 0,
      systemGoldWanted: 0,
      voidRefund: true,
    });
    return json({ ok: true, status: 'void', hint: 'Invalid kits; escrow refunded.' });
  }

  const prior = await rematchFightCount(match.user_a, match.user_b);
  let payoutMul = payoutMulForMatch({ sameClan: match.same_clan, priorFights: prior });

  let winnerUserId: string | null = null;
  let aScore = 0;
  let bScore = 0;
  let systemWanted = 0;
  let voidRefund = false;
  let result: unknown = null;
  let forfeitUserId = opts.forfeitUserId ?? match.forfeit_user_id;

  if (opts.bothDisconnect) {
    voidRefund = true;
    result = { reason: 'both_disconnect' };
  } else if (forfeitUserId) {
    winnerUserId = forfeitUserId === match.user_a ? match.user_b : match.user_a;
    const floor = systemGoldForMargin(0, true);
    systemWanted = floor.systemGold;
    aScore = winnerUserId === match.user_a ? 1 : 0;
    bScore = winnerUserId === match.user_b ? 1 : 0;
    result = { reason: 'forfeit', forfeitUserId, band: floor.band };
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
    winnerOwnerKey: winnerUserId ? ownerKeyForUser(winnerUserId) : ownerKeyForUser(match.user_a),
    loserOwnerKey: loserUserId ? ownerKeyForUser(loserUserId) : ownerKeyForUser(match.user_b),
    escrowWinner,
    escrowLoser,
    payoutMul: voidRefund ? 0 : payoutMul,
    systemGoldWanted: systemWanted,
    voidRefund,
  });

  await recordPairFight(match.user_a, match.user_b, matchId);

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
  return json({
    ok: true,
    status: settled?.status ?? 'settled',
    match: settled ? publicRaidMatch(settled, match.user_a) : null,
    payout: {
      stakeToWinner: paid.stakeToWinner,
      systemPaid: paid.systemPaid,
      burn: paid.burn,
      refunded: paid.refunded,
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

    const rate = await hitRateLimit(`raidduel:post:${user.id}`, 90, 10 * 60 * 1000);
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
        shopClanChestsToday: bought.shopClanChestsToday,
        clanCapePity: bought.clanCapePity,
      });
    }

    if (action === 'cancel') {
      await removeRaidQueue(user.id);
      return json({ ok: true, status: 'cancelled' });
    }

    if (action === 'status') {
      const active = await findActiveRaidMatch(user.id);
      if (active) {
        if (matchTimedOut(active)) {
          // Silent forfeit for the side that has not finished — both timed out → void.
          const reports = await bothPhasesDone(active.id);
          if (!reports && active.status === 'active') {
            // Treat as both stalled → void if neither finished; else forfeit incomplete side.
            return settleRaidMatch(active.id, { bothDisconnect: true });
          }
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
        return json({ ok: true, status: match.status, match: publicRaidMatch(match, user.id) });
      }

      const peek = await peekSaveGold(ownerKeyForUser(user.id));
      if (!peek) return json({ error: 'missing_save' }, 400);
      const escrowWant = raidDuelEscrowAmount(peek.gold);
      const escrowed = await escrowGoldForMatch({
        ownerKey: ownerKeyForUser(user.id),
        userId: user.id,
        matchId,
        escrow: escrowWant,
      });
      if (!escrowed.ok) {
        return json({ error: escrowed.error, hint: escrowed.hint }, 400);
      }
      const updated = await markAccepted(matchId, user.id, escrowed.escrow);
      return json({
        ok: true,
        status: updated?.status ?? 'pending_accept',
        escrow: escrowed.escrow,
        gold: escrowed.goldAfter,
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
        return json({ ok: true, status: match.status, match: publicRaidMatch(match, user.id) });
      }
      if (phase === 'forfeit') {
        await markForfeit(matchId, user.id);
        return settleRaidMatch(matchId, { forfeitUserId: user.id });
      }
      if (match.status !== 'active') {
        return json({ error: 'not_active', hint: 'Accept the match first.' }, 400);
      }
      await recordPhaseReport(matchId, user.id, phase);
      const done = await bothPhasesDone(matchId);
      if (done) {
        return settleRaidMatch(matchId);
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
      return settleRaidMatch(matchId, { forfeitUserId: user.id });
    }

    if (action === 'settle') {
      const matchId = typeof obj.matchId === 'string' ? obj.matchId.slice(0, 48) : '';
      if (!matchId) return json({ error: 'missing_match' }, 400);
      const match = await getRaidMatch(matchId);
      if (!match) return json({ error: 'not_found' }, 404);
      if (match.user_a !== user.id && match.user_b !== user.id) {
        return json({ error: 'forbidden' }, 403);
      }
      return settleRaidMatch(matchId);
    }

    return json({ error: 'unknown_action' }, 400);
  } catch (error) {
    return internalError(error, 'POST /api/daggah-raid-duel');
  }
}
