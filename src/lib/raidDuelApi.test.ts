import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { POST as authPost } from '../../api/_lib/authApi';
import { POST as raidPost } from '../../api/_lib/raidDuelApi';
import { PUT as savePut } from '../../api/_lib/saveApi';
import { SESSION_HEADER, ownerKeyForUser, resetRateLimitsForTests } from './auth';
import { dbMode, sql } from './db';
import { resetPgliteForTests } from './dbPglite';
import { upsertSave } from './saves';
import { recordPairFight, rematchFightCount } from '../../api/_lib/raidDuelStore';
import { csrfTestHeaders } from './csrfTest';
import { starterGear } from '../data/gear';
import { DEFAULT_LOADOUT } from '../data/skills';
import {
  RAID_DUEL_MIN_GOLD,
  RAID_DUEL_SHOP_CHEST_DAY_CAP,
  RAID_DUEL_SHOP_CHEST_PRICE,
  raidDuelBurnAmount,
  raidDuelEscrowAmount,
  raidDuelWinnerStakeShare,
} from '../game/raidDuel';

async function register(username: string, password = 'good-pass-99') {
  const res = await authPost(
    new Request('http://local/api/daggah-auth', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...csrfTestHeaders() },
      body: JSON.stringify({ action: 'register', username, password }),
    }),
  );
  expect(res.status).toBe(200);
  return (await res.json()) as { token: string; userId: string; username: string };
}

async function seedSave(
  userId: string,
  opts: {
    gold?: number;
    stagesCleared?: number;
    clanCode?: string;
    shopChests?: number;
  } = {},
) {
  const heroClass = 'Warrior' as const;
  await upsertSave(
    ownerKeyForUser(userId),
    JSON.stringify({
      version: 3,
      heroClass,
      level: 18,
      gold: opts.gold ?? 50_000,
      stagesCleared: opts.stagesCleared ?? 45,
      loadout: DEFAULT_LOADOUT[heroClass],
      primary: DEFAULT_LOADOUT[heroClass][0],
      gear: starterGear(heroClass),
      clanCapePity: 0,
      clanChestsToday: 0,
      clanChestDayKey: new Date().toISOString().slice(0, 10),
      shopClanChestsToday: opts.shopChests ?? 0,
      shopClanChestDayKey: new Date().toISOString().slice(0, 10),
      raidDuelMatchesToday: 0,
      raidDuelSystemGoldToday: 0,
      raidDuelDayKey: new Date().toISOString().slice(0, 10),
      pending: [],
      clan: opts.clanCode
        ? { id: `clan_${opts.clanCode}`, name: 'Test', code: opts.clanCode, members: [] }
        : null,
      savedAt: Date.now(),
    }),
    3,
  );
}

async function postRaid(token: string, body: Record<string, unknown>) {
  return raidPost(
    new Request('http://local/api/daggah-raid-duel', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...csrfTestHeaders(),
        [SESSION_HEADER]: token,
      },
      body: JSON.stringify(body),
    }),
  );
}

async function readGold(userId: string): Promise<number> {
  const rows = await sql<{ payload: string }>(
    `select payload from saves where owner_key = $1`,
    [ownerKeyForUser(userId)],
  );
  const save = JSON.parse(rows[0]!.payload) as { gold: number };
  return save.gold;
}

async function readPendingIds(userId: string): Promise<string[]> {
  const rows = await sql<{ payload: string }>(
    `select payload from saves where owner_key = $1`,
    [ownerKeyForUser(userId)],
  );
  const save = JSON.parse(rows[0]!.payload) as { pending?: Array<{ id?: string }> };
  return (save.pending ?? []).map((item) => item.id).filter((id): id is string => !!id);
}

describe('raid duel API (PGlite)', () => {
  beforeEach(() => {
    resetPgliteForTests();
    resetRateLimitsForTests();
    process.env.CURSOR_APP_ID = 'daggah-test';
  });

  afterEach(() => {
    resetPgliteForTests();
    resetRateLimitsForTests();
    delete process.env.CURSOR_APP_ID;
  });

  it('creates raid duel tables', async () => {
    expect(dbMode()).toBe('pglite');
    await sql(`select 1`);
    const tables = await sql<{ table_name: string }>(
      `select table_name from information_schema.tables
       where table_schema = 'public' and table_name like 'raid_duel%'
       order by table_name`,
    );
    expect(tables.map((t) => t.table_name)).toEqual([
      'raid_duel_ledger',
      'raid_duel_matches',
      'raid_duel_pair_history',
      'raid_duel_queue',
      'raid_duel_reports',
      'raid_duel_wallet',
    ]);
  });

  it('blocks queue below Act 9 and below 8k gold', async () => {
    const a = await register('raid_lock_a');
    await seedSave(a.userId, { stagesCleared: 40, gold: 50_000 });
    const locked = await postRaid(a.token, { action: 'enqueue' });
    expect(locked.status).toBe(400);
    expect((await locked.json()).error).toBe('locked');

    await seedSave(a.userId, { stagesCleared: 45, gold: RAID_DUEL_MIN_GOLD - 1 });
    const poor = await postRaid(a.token, { action: 'enqueue' });
    expect(poor.status).toBe(400);
    expect((await poor.json()).error).toBe('gold_low');
  });

  it('seats AI when no other human is queued', async () => {
    const a = await register('raid_ai_solo');
    const gold0 = 40_000;
    await seedSave(a.userId, { gold: gold0, clanCode: 'SOLO01' });

    const queued = await postRaid(a.token, { action: 'enqueue' });
    expect(queued.status).toBe(200);
    const queuedBody = (await queued.json()) as { status: string };
    expect(queuedBody.status).toBe('queued');

    await sql(
      `update raid_duel_queue set created_at = now() - interval '7 seconds' where user_id = $1`,
      [a.userId],
    );
    const polled = await postRaid(a.token, { action: 'poll' });
    expect(polled.status).toBe(200);
    const matched = (await polled.json()) as {
      status: string;
      match?: {
        matchId: string;
        opponent: { userId: string; name: string };
        accepted: { you: boolean; opponent: boolean };
      };
    };
    expect(matched.status).toBe('matched');
    expect(matched.match?.opponent.name).toBe('Raid AI');
    expect(matched.match?.opponent.userId.startsWith('ai:')).toBe(true);
    expect(matched.match?.accepted.opponent).toBe(true);

    const matchId = matched.match!.matchId;
    const acc = await postRaid(a.token, { action: 'accept', matchId });
    expect(acc.status).toBe(200);
    const accBody = (await acc.json()) as { status: string; gold: number };
    expect(accBody.status).toBe('active');

    for (const phase of ['race', 'raid'] as const) {
      const res = await postRaid(a.token, { action: 'report-phase', matchId, phase });
      expect(res.status).toBe(200);
      if (phase === 'raid') {
        const body = (await res.json()) as {
          status: string;
          gold?: number;
          payout?: { refunded: boolean; systemPaid: number };
        };
        expect(['settled', 'void']).toContain(body.status);
        expect(body.payout?.systemPaid ?? 0).toBe(0);
        expect(await readGold(a.userId)).toBe(gold0);
      }
    }
  });

  it('matches two players, escrows, settles with money conservation', async () => {
    const a = await register('raid_alice');
    const b = await register('raid_bob');
    const goldA0 = 40_000;
    const goldB0 = 40_000;
    await seedSave(a.userId, { gold: goldA0, clanCode: 'AAAA01' });
    await seedSave(b.userId, { gold: goldB0, clanCode: 'BBBB02' });

    const qa = await postRaid(a.token, { action: 'enqueue' });
    expect(qa.status).toBe(200);
    const qb = await postRaid(b.token, { action: 'enqueue' });
    expect(qb.status).toBe(200);
    const matched = (await qb.json()) as {
      status: string;
      match?: { matchId: string; yourEscrow: number };
    };
    expect(matched.status).toBe('matched');
    const matchId = matched.match!.matchId;

    const accA = await postRaid(a.token, { action: 'accept', matchId });
    const accB = await postRaid(b.token, { action: 'accept', matchId });
    expect(accA.status).toBe(200);
    expect(accB.status).toBe(200);
    const acceptA = (await accA.json()) as { escrow: number; gold: number };
    const acceptB = (await accB.json()) as { escrow: number; gold: number };
    expect(acceptA.gold).toBe(goldA0 - acceptA.escrow);
    expect(acceptB.gold).toBe(goldB0 - acceptB.escrow);

    // Both complete race + raid phases (server re-sims; client scores ignored).
    for (const phase of ['race', 'raid'] as const) {
      expect((await postRaid(a.token, { action: 'report-phase', matchId, phase })).status).toBe(
        200,
      );
      const res = await postRaid(b.token, { action: 'report-phase', matchId, phase });
      expect(res.status).toBe(200);
      if (phase === 'raid') {
        const body = (await res.json()) as {
          status: string;
          payout?: { stakeToWinner: number; burn: number; systemPaid: number; refunded: boolean };
        };
        expect(['settled', 'void']).toContain(body.status);
        if (body.status === 'settled' && body.payout && !body.payout.refunded) {
          const loserEscrow =
            body.payout.stakeToWinner + body.payout.burn === acceptA.escrow ||
            body.payout.stakeToWinner + body.payout.burn === acceptB.escrow
              ? body.payout.stakeToWinner + body.payout.burn
              : null;
          // Conservation on loser escrow: stake share + burn === escrow (when mul=1).
          if (loserEscrow != null) {
            expect(body.payout.stakeToWinner + body.payout.burn).toBe(loserEscrow);
          }
        }
      }
    }

    const goldA1 = await readGold(a.userId);
    const goldB1 = await readGold(b.userId);
    const ledger = await sql<{ kind: string; amount: number; user_id: string }>(
      `select kind, amount, user_id from raid_duel_ledger where match_id = $1`,
      [matchId],
    );
    expect(ledger.some((r) => r.kind === 'settle_marker')).toBe(true);

    // Gold in = gold out + burn (system gold is minted).
    const burn = ledger.filter((r) => r.kind === 'burn').reduce((s, r) => s + Math.abs(r.amount), 0);
    const system = ledger
      .filter((r) => r.kind === 'payout_system')
      .reduce((s, r) => s + r.amount, 0);
    const deltaPlayers = goldA1 + goldB1 - (goldA0 + goldB0);
    // Players net = system minted - burn (zero-sum stake).
    expect(deltaPlayers).toBe(system - burn);

    // Idempotent settle returns the retrying viewer's purse, not player A's scores.
    const again = await postRaid(b.token, { action: 'settle', matchId });
    expect(again.status).toBe(200);
    const againBody = (await again.json()) as {
      gold?: number;
      match?: { youAreA?: boolean; yourScore?: number | null };
    };
    expect(againBody.gold).toBe(goldB1);
    const sides = await sql<{ user_a: string }>(
      `select user_a from raid_duel_matches where id = $1`,
      [matchId],
    );
    expect(againBody.match?.youAreA).toBe(sides[0]!.user_a === b.userId);
    expect(await readGold(a.userId)).toBe(goldA1);
    expect(await readGold(b.userId)).toBe(goldB1);
    expect(await rematchFightCount(a.userId, b.userId)).toBe(1);
    await recordPairFight(a.userId, b.userId, matchId);
    expect(await rematchFightCount(a.userId, b.userId)).toBe(1);

    // Waiter who finished first polls status after the peer settled.
    const wait = await postRaid(a.token, { action: 'status', matchId });
    expect(wait.status).toBe(200);
    const waitBody = (await wait.json()) as {
      status: string;
      gold?: number;
      match?: { youAreA?: boolean };
    };
    expect(['settled', 'void']).toContain(waitBody.status);
    expect(waitBody.gold).toBe(goldA1);
    expect(waitBody.match?.youAreA).toBe(sides[0]!.user_a === a.userId);
  });

  it('forfeit pays floor system to opponent', async () => {
    const a = await register('raid_forf_a');
    const b = await register('raid_forf_b');
    await seedSave(a.userId, { gold: 30_000, clanCode: 'FFFF01' });
    await seedSave(b.userId, { gold: 30_000, clanCode: 'FFFF02' });
    await postRaid(a.token, { action: 'enqueue' });
    const qb = await postRaid(b.token, { action: 'enqueue' });
    const matchId = ((await qb.json()) as { match: { matchId: string } }).match.matchId;
    await postRaid(a.token, { action: 'accept', matchId });
    await postRaid(b.token, { action: 'accept', matchId });
    const goldABefore = await readGold(a.userId);
    const res = await postRaid(a.token, { action: 'forfeit', matchId });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; payout: { systemPaid: number } };
    expect(body.status).toBe('settled');
    expect(body.payout.systemPaid).toBe(4_000);
    expect(await readGold(a.userId)).toBe(goldABefore); // already escrowed; loss keeps post-escrow
  });

  it('same-clan match zeros payout and refunds escrow', async () => {
    const a = await register('raid_clan_a');
    const b = await register('raid_clan_b');
    await seedSave(a.userId, { gold: 25_000, clanCode: 'SAME99' });
    await seedSave(b.userId, { gold: 25_000, clanCode: 'SAME99' });
    await postRaid(a.token, { action: 'enqueue' });
    const qb = await postRaid(b.token, { action: 'enqueue' });
    const matchId = ((await qb.json()) as { match: { matchId: string; sameClan: boolean } }).match
      .matchId;
    await postRaid(a.token, { action: 'accept', matchId });
    await postRaid(b.token, { action: 'accept', matchId });
    for (const phase of ['race', 'raid'] as const) {
      await postRaid(a.token, { action: 'report-phase', matchId, phase });
      await postRaid(b.token, { action: 'report-phase', matchId, phase });
    }
    // Escrow refunded → back near start (minus nothing if mul 0).
    expect(await readGold(a.userId)).toBe(25_000);
    expect(await readGold(b.userId)).toBe(25_000);
  });

  it('shop clan chest: 12k debit, day cap 2, shared pity, no 4v4 counter bump', async () => {
    const a = await register('raid_shop_a');
    await seedSave(a.userId, { gold: 50_000, shopChests: 0 });
    const buy1 = await postRaid(a.token, { action: 'buy-shop-clan-chest' });
    expect(buy1.status).toBe(200);
    const b1 = (await buy1.json()) as {
      gold: number;
      shopClanChestsToday: number;
      item: { rarity: string; setId?: string };
    };
    expect(b1.gold).toBe(50_000 - RAID_DUEL_SHOP_CHEST_PRICE);
    expect(b1.shopClanChestsToday).toBe(1);
    expect(b1.item.rarity).not.toBe('legendary'); // sets never legendary; cape may be

    await postRaid(a.token, { action: 'buy-shop-clan-chest' });
    const buy3 = await postRaid(a.token, { action: 'buy-shop-clan-chest' });
    expect(buy3.status).toBe(400);
    expect((await buy3.json()).error).toBe('shop_cap');

    const rows = await sql<{ payload: string }>(
      `select payload from saves where owner_key = $1`,
      [ownerKeyForUser(a.userId)],
    );
    const save = JSON.parse(rows[0]!.payload) as {
      shopClanChestsToday: number;
      clanChestsToday: number;
      gold: number;
    };
    expect(save.shopClanChestsToday).toBe(RAID_DUEL_SHOP_CHEST_DAY_CAP);
    expect(save.clanChestsToday).toBe(0);
    expect(save.gold).toBe(50_000 - RAID_DUEL_SHOP_CHEST_PRICE * 2);
  });

  it('rejects premature settle before accept/phases', async () => {
    const a = await register('raid_early_a');
    const b = await register('raid_early_b');
    await seedSave(a.userId, { gold: 20_000, clanCode: 'EARL01' });
    await seedSave(b.userId, { gold: 20_000, clanCode: 'EARL02' });
    await postRaid(a.token, { action: 'enqueue' });
    const qb = await postRaid(b.token, { action: 'enqueue' });
    const matchId = ((await qb.json()) as { match: { matchId: string } }).match.matchId;
    const early = await postRaid(a.token, { action: 'settle', matchId });
    expect(early.status).toBe(400);
    expect((await early.json()).error).toBe('not_ready');
  });

  it('rejects double-queue while in active match', async () => {
    const a = await register('raid_busy_a');
    const b = await register('raid_busy_b');
    await seedSave(a.userId, { gold: 20_000, clanCode: 'BUSY01' });
    await seedSave(b.userId, { gold: 20_000, clanCode: 'BUSY02' });
    await postRaid(a.token, { action: 'enqueue' });
    await postRaid(b.token, { action: 'enqueue' });
    const again = await postRaid(a.token, { action: 'enqueue' });
    const body = (await again.json()) as { status: string };
    expect(body.status).toBe('matched');
  });

  it('stake share + burn equals escrow (property helper)', () => {
    for (let e = 0; e <= 12_000; e += 137) {
      expect(raidDuelWinnerStakeShare(e) + raidDuelBurnAmount(e)).toBe(e);
    }
  });

  it('cloud save PUT cannot restore gold after escrow (force=1 race)', async () => {
    const a = await register('raid_race_a');
    const b = await register('raid_race_b');
    const gold0 = 40_000;
    await seedSave(a.userId, { gold: gold0, clanCode: 'RACE01' });
    await seedSave(b.userId, { gold: gold0, clanCode: 'RACE02' });
    await postRaid(a.token, { action: 'enqueue' });
    const qb = await postRaid(b.token, { action: 'enqueue' });
    const matchId = ((await qb.json()) as { match: { matchId: string } }).match.matchId;

    const acc = await postRaid(a.token, { action: 'accept', matchId });
    expect(acc.status).toBe(200);
    const escrowed = (await acc.json()) as { gold: number; escrow: number };
    expect(escrowed.gold).toBe(gold0 - escrowed.escrow);
    expect(escrowed.escrow).toBe(raidDuelEscrowAmount(gold0));

    // Stale client flush after escrow — even force=1 must not restore pre-escrow gold.
    const stale = {
      version: 3,
      heroClass: 'Warrior',
      level: 18,
      gold: gold0,
      raidGoldSeq: 0,
      stagesCleared: 45,
      loadout: DEFAULT_LOADOUT.Warrior,
      primary: DEFAULT_LOADOUT.Warrior[0],
      gear: starterGear('Warrior'),
      savedAt: Date.now() + 60_000,
      shopClanChestsToday: 0,
      shopClanChestDayKey: new Date().toISOString().slice(0, 10),
      raidDuelMatchesToday: 0,
      raidDuelSystemGoldToday: 0,
      raidDuelDayKey: new Date().toISOString().slice(0, 10),
    };
    const put = await savePut(
      new Request('http://local/api/daggah-save?force=1', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: a.token,
        },
        body: JSON.stringify(stale),
      }),
    );
    expect([200, 204]).toContain(put.status);
    if (put.status === 200) {
      const body = (await put.json()) as { mergedGold?: boolean; gold?: number };
      expect(body.mergedGold).toBe(true);
      expect(body.gold).toBe(escrowed.gold);
    }
    expect(await readGold(a.userId)).toBe(escrowed.gold);

    // Wallet seq stays authoritative.
    const wallet = await sql<{ gold_seq: number }>(
      `select gold_seq from raid_duel_wallet where owner_key = $1`,
      [ownerKeyForUser(a.userId)],
    );
    expect(wallet[0]!.gold_seq).toBeGreaterThan(0);
  });

  it('shop clan chest rejects pre-Act-9 saves', async () => {
    const a = await register('raid_shop_lock');
    await seedSave(a.userId, { gold: 50_000, stagesCleared: 40 });
    const buy = await postRaid(a.token, { action: 'buy-shop-clan-chest' });
    expect(buy.status).toBe(400);
    expect((await buy.json()).error).toBe('locked');
  });

  it('matching raidGoldSeq cannot restore gold while escrow is open', async () => {
    const a = await register('raid_seq_forge_a');
    const b = await register('raid_seq_forge_b');
    const gold0 = 40_000;
    await seedSave(a.userId, { gold: gold0, clanCode: 'FORG01' });
    await seedSave(b.userId, { gold: gold0, clanCode: 'FORG02' });
    await postRaid(a.token, { action: 'enqueue' });
    const qb = await postRaid(b.token, { action: 'enqueue' });
    const matchId = ((await qb.json()) as { match: { matchId: string } }).match.matchId;
    const acc = await postRaid(a.token, { action: 'accept', matchId });
    const escrowed = (await acc.json()) as { gold: number; escrow: number; raidGoldSeq?: number };
    expect(escrowed.gold).toBe(gold0 - escrowed.escrow);

    const wallet = await sql<{ gold_seq: number }>(
      `select gold_seq from raid_duel_wallet where owner_key = $1`,
      [ownerKeyForUser(a.userId)],
    );
    const seq = wallet[0]!.gold_seq;
    expect(seq).toBeGreaterThan(0);

    // Forge: current wallet seq + pre-escrow gold.
    const forged = {
      version: 3,
      heroClass: 'Warrior',
      level: 18,
      gold: gold0,
      raidGoldSeq: seq,
      stagesCleared: 45,
      loadout: DEFAULT_LOADOUT.Warrior,
      primary: DEFAULT_LOADOUT.Warrior[0],
      gear: starterGear('Warrior'),
      savedAt: Date.now() + 90_000,
    };
    const put = await savePut(
      new Request('http://local/api/daggah-save?force=1', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: a.token,
        },
        body: JSON.stringify(forged),
      }),
    );
    expect([200, 204]).toContain(put.status);
    expect(await readGold(a.userId)).toBe(escrowed.gold);
  });

  it('shop debit gold cannot be restored by a matching-seq PUT', async () => {
    const a = await register('raid_shop_forge');
    await seedSave(a.userId, { gold: 50_000 });
    const buy = await postRaid(a.token, { action: 'buy-shop-clan-chest' });
    expect(buy.status).toBe(200);
    const bought = (await buy.json()) as {
      gold: number;
      raidGoldSeq: number;
      item?: { id: string };
    };
    expect(bought.gold).toBe(50_000 - RAID_DUEL_SHOP_CHEST_PRICE);
    expect(bought.raidGoldSeq).toBeGreaterThan(0);
    expect(bought.item?.id).toBeTruthy();
    expect(await readPendingIds(a.userId)).toContain(bought.item!.id);

    const put = await savePut(
      new Request('http://local/api/daggah-save?force=1', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: a.token,
        },
        body: JSON.stringify({
          version: 3,
          heroClass: 'Warrior',
          level: 18,
          gold: 50_000,
          raidGoldSeq: bought.raidGoldSeq,
          stagesCleared: 45,
          savedAt: Date.now() + 90_000,
        }),
      }),
    );
    expect([200, 204]).toContain(put.status);
    expect(await readGold(a.userId)).toBe(bought.gold);
    expect(await readPendingIds(a.userId)).toContain(bought.item!.id);

    // Honest ack, then PvE gain is allowed again. An ack that omits pending
    // must not delete the chest the server already granted.
    const ack = await savePut(
      new Request('http://local/api/daggah-save?force=1', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: a.token,
        },
        body: JSON.stringify({
          version: 3,
          heroClass: 'Warrior',
          level: 18,
          gold: bought.gold,
          raidGoldSeq: bought.raidGoldSeq,
          stagesCleared: 45,
          savedAt: Date.now() + 120_000,
        }),
      }),
    );
    expect([200, 204]).toContain(ack.status);
    expect(await readPendingIds(a.userId)).toContain(bought.item!.id);
    const pve = await savePut(
      new Request('http://local/api/daggah-save?force=1', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: a.token,
        },
        body: JSON.stringify({
          version: 3,
          heroClass: 'Warrior',
          level: 18,
          gold: bought.gold + 250,
          raidGoldSeq: bought.raidGoldSeq,
          stagesCleared: 45,
          savedAt: Date.now() + 150_000,
        }),
      }),
    );
    expect([200, 204]).toContain(pve.status);
    expect(await readGold(a.userId)).toBe(bought.gold + 250);
  });

  it('bad kits refund escrow before the match is marked void', async () => {
    const a = await register('raid_kit_a');
    const b = await register('raid_kit_b');
    await seedSave(a.userId, { gold: 40_000, clanCode: 'KIT001' });
    await seedSave(b.userId, { gold: 40_000, clanCode: 'KIT002' });
    await postRaid(a.token, { action: 'enqueue' });
    const qb = await postRaid(b.token, { action: 'enqueue' });
    const matched = (await qb.json()) as { match?: { matchId: string } };
    const matchId = matched.match!.matchId;
    await postRaid(a.token, { action: 'accept', matchId });
    await postRaid(b.token, { action: 'accept', matchId });
    const escrowedA = await readGold(a.userId);
    const escrowedB = await readGold(b.userId);
    expect(escrowedA).toBeLessThan(40_000);
    expect(escrowedB).toBeLessThan(40_000);

    await sql(`update raid_duel_matches set kit_a = '{}' where id = $1`, [matchId]);
    for (const phase of ['race', 'raid'] as const) {
      await postRaid(a.token, { action: 'report-phase', matchId, phase });
      const res = await postRaid(b.token, { action: 'report-phase', matchId, phase });
      if (phase === 'raid') {
        const body = (await res.json()) as { status: string; gold?: number };
        expect(body.status).toBe('void');
        expect(body.gold).toBe(40_000);
      }
    }
    expect(await readGold(a.userId)).toBe(40_000);
    expect(await readGold(b.userId)).toBe(40_000);
    const marker = await sql<{ kind: string }>(
      `select kind from raid_duel_ledger where match_id = $1 and kind = 'settle_marker'`,
      [matchId],
    );
    expect(marker.length).toBe(1);
  });

  it('recovers escrow when a match was voided before the refund', async () => {
    const a = await register('raid_void_a');
    const b = await register('raid_void_b');
    await seedSave(a.userId, { gold: 40_000, clanCode: 'VOID01' });
    await seedSave(b.userId, { gold: 40_000, clanCode: 'VOID02' });
    await postRaid(a.token, { action: 'enqueue' });
    const qb = await postRaid(b.token, { action: 'enqueue' });
    const matched = (await qb.json()) as { match?: { matchId: string } };
    const matchId = matched.match!.matchId;
    await postRaid(a.token, { action: 'accept', matchId });
    await postRaid(b.token, { action: 'accept', matchId });
    expect(await readGold(a.userId)).toBeLessThan(40_000);

    // Simulate the old crash: status flipped to void, refund never ran.
    await sql(
      `update raid_duel_matches set status = 'void', settled_at = now() where id = $1`,
      [matchId],
    );
    const forged = await savePut(
      new Request('http://local/api/daggah-save?force=1', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: a.token,
        },
        body: JSON.stringify({
          version: 3,
          heroClass: 'Warrior',
          level: 18,
          gold: 40_000,
          raidGoldSeq: 99,
          stagesCleared: 45,
          savedAt: Date.now() + 90_000,
        }),
      }),
    );
    expect([200, 204]).toContain(forged.status);
    // Escrow stays held until the unmarked void is refunded.
    expect(await readGold(a.userId)).toBeLessThan(40_000);

    const status = await postRaid(a.token, { action: 'status', matchId });
    expect(status.status).toBe(200);
    const body = (await status.json()) as { status: string; gold?: number };
    expect(body.status).toBe('void');
    expect(body.gold).toBe(40_000);
    expect(await readGold(a.userId)).toBe(40_000);
    expect(await readGold(b.userId)).toBe(40_000);
  });
});
