import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { POST as authPost } from '../../api/_lib/authApi';
import { POST as clanPost } from '../../api/_lib/clanApi';
import {
  authorizeEnqueueRoster,
  POST as matchPost,
  resolveReportRosterCounts,
} from '../../api/_lib/matchApi';
import { SESSION_HEADER, ownerKeyForUser, resetRateLimitsForTests } from './auth';
import { captureSqlForTests, capturedSqlTexts, dbMode, sql } from './db';
import { resetPgliteForTests } from './dbPglite';
import { upsertSave } from './saves';
import { HERO_CLASSES } from '../data/types';
import { csrfTestHeaders } from './csrfTest';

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

function roster(cp = 900, playerName = 'Warrior') {
  return HERO_CLASSES.map((heroClass, i) => ({
    id: `m_${heroClass}`,
    name: i === 0 ? playerName : heroClass,
    heroClass,
    role: i === 0 ? 'leader' : 'member',
    isPlayer: i === 0,
    isAi: i !== 0,
    level: 12,
    cp,
    loadout: ['slash', 'guard', 'cleave', 'rally'],
    primary: 'slash',
    gear: {},
  }));
}

async function seedClanSave(
  userId: string,
  clanCode: string,
  clanName: string,
  members: unknown[] = [],
) {
  await upsertSave(
    ownerKeyForUser(userId),
    JSON.stringify({
      version: 3,
      heroClass: 'Warrior',
      savedAt: Date.now(),
      clan: { id: `clan_${clanCode}`, name: clanName, code: clanCode, members },
    }),
    3,
  );
}

async function enqueueAs(
  user: { token: string; userId: string; username: string },
  body: Record<string, unknown>,
) {
  const clanCode = typeof body.clanCode === 'string' ? body.clanCode : '';
  const clanName = typeof body.clanName === 'string' ? body.clanName : '';
  if (clanCode && clanName) await seedClanSave(user.userId, clanCode, clanName);
  const rows = Array.isArray(body.roster) ? body.roster : roster(900, user.username);
  const named = rows.map((row) => {
    if (!row || typeof row !== 'object') return row;
    const member = row as { isPlayer?: unknown };
    return member.isPlayer === true ? { ...member, name: user.username } : row;
  });
  return postMatch(user.token, { ...body, roster: named });
}

function enqueueBody(overrides: Record<string, unknown> = {}) {
  return {
    action: 'enqueue',
    clanCode: 'ALPHA1',
    clanName: 'Alpha',
    teamCp: 3600,
    avgCp: 900,
    bracket: 'veteran',
    challengeUp: false,
    atTop: false,
    seasonId: 1,
    roster: roster(900),
    ...overrides,
  };
}

async function postMatch(token: string, body: Record<string, unknown>) {
  return matchPost(
    new Request('http://local/api/daggah-match', {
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

describe('match report roster counts', () => {
  it('discards client counts that do not match the server roster', () => {
    const server = [
      { isAi: false, isPlayer: true },
      { isAi: true },
      { isAi: true },
      { isAi: true },
      { isAi: true },
      { isAi: true },
    ];
    expect(resolveReportRosterCounts(server, { members: 25, humans: 25 })).toEqual({
      members: 6,
      humans: 1,
      rejectedClient: true,
    });
    expect(resolveReportRosterCounts(server, { members: 6, humans: 1 }).rejectedClient).toBe(false);
    expect(resolveReportRosterCounts(server, {}).rejectedClient).toBe(false);
  });
});

describe('4v4 matchmaking API (PGlite)', () => {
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

  it('uses PGlite and creates matchmaking tables', async () => {
    expect(dbMode()).toBe('pglite');
    await sql(`select 1`);
    const tables = await sql<{ table_name: string }>(
      `select table_name from information_schema.tables
       where table_schema = 'public' and table_name = any($1)
       order by table_name`,
      [['match_queue', 'match_reports', 'matches']],
    );
    expect(tables.map((t) => t.table_name)).toEqual([
      'match_queue',
      'match_reports',
      'matches',
    ]);
  });

  it('requires auth to enqueue', async () => {
    const res = await matchPost(
      new Request('http://local/api/daggah-match', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...csrfTestHeaders() },
        body: JSON.stringify(enqueueBody()),
      }),
    );
    expect(res.status).toBe(401);
  });

  it('keeps the original queue time when the same player enqueues again', async () => {
    const a = await register('Waiter');
    const firstRes = await enqueueAs(
      a,
      enqueueBody({ clanCode: 'WAIT01', clanName: 'Waiters', avgCp: 800, teamCp: 3200 }),
    );
    expect(((await firstRes.json()) as { status: string }).status).toBe('queued');
    const first = await sql<{ id: string; created_at: string | Date }>(
      `select id, created_at from match_queue where user_id = $1`,
      [a.userId],
    );
    const secondRes = await enqueueAs(
      a,
      enqueueBody({ clanCode: 'WAIT01', clanName: 'Waiters', avgCp: 810, teamCp: 3240 }),
    );
    expect(((await secondRes.json()) as { status: string }).status).toBe('queued');
    const second = await sql<{ id: string; created_at: string | Date; avg_cp: number }>(
      `select id, created_at, avg_cp from match_queue where user_id = $1`,
      [a.userId],
    );
    expect(second).toHaveLength(1);
    expect(second[0]!.id).toBe(first[0]!.id);
    expect(new Date(second[0]!.created_at).toISOString()).toBe(
      new Date(first[0]!.created_at).toISOString(),
    );
    // teamCp / avgCp come from the roster (and save/hall), not the client fields.
    expect(Number(second[0]!.avg_cp)).toBe(900);
  });

  it('reads a waiting poll in one match query and does not pull peer rosters', async () => {
    const a = await register('PollOnce');
    const enq = await enqueueAs(a, enqueueBody({ clanCode: 'POLLA1', clanName: 'Poll A' }));
    const queued = (await enq.json()) as { status: string; ticketId: string };
    expect(queued.status).toBe('queued');
    const random = Math.random;
    Math.random = () => 0.99;
    captureSqlForTests(true);
    try {
      const poll = await postMatch(a.token, { action: 'poll' });
      const texts = capturedSqlTexts().filter((q) => /match_queue|\bmatches\b/i.test(q));
      expect(poll.status).toBe(200);
      const body = (await poll.json()) as { status: string; ticketId: string; bracket: string };
      expect(body).toMatchObject({
        status: 'queued',
        ticketId: queued.ticketId,
        bracket: 'veteran',
      });
      expect(texts).toHaveLength(1);
      expect(texts[0]!.split('roster_json').length - 1).toBe(1);
    } finally {
      captureSqlForTests(false);
      Math.random = random;
    }
  });

  it('queues a solo ticket then cancels', async () => {
    const a = await register('QueuerA');
    const enq = await enqueueAs(a, enqueueBody({ clanCode: 'QUEUA1', clanName: 'Queuer A' }));
    expect(enq.status).toBe(200);
    const queued = (await enq.json()) as { status: string; ticketId: string };
    expect(queued.status).toBe('queued');
    expect(queued.ticketId).toBeTruthy();

    const cancel = await postMatch(a.token, { action: 'cancel' });
    expect(cancel.status).toBe(200);
    const rows = await sql(`select * from match_queue where user_id = $1`, [a.userId]);
    expect(rows).toHaveLength(0);
  });

  it('forms a live 4v4 when two peers in band enqueue', async () => {
    const a = await register('PeerAlpha');
    const b = await register('PeerBravo');

    const enqA = await enqueueAs(
      a,
      enqueueBody({ clanCode: 'ALPH01', clanName: 'Alpha', avgCp: 900, teamCp: 3600 }),
    );
    expect(enqA.status).toBe(200);
    expect(((await enqA.json()) as { status: string }).status).toBe('queued');

    const enqB = await enqueueAs(
      b,
      enqueueBody({
        clanCode: 'BRAV01',
        clanName: 'Bravo',
        avgCp: 920,
        teamCp: 3680,
        roster: roster(920, b.username),
      }),
    );
    expect(enqB.status).toBe(200);
    const matchedB = (await enqB.json()) as {
      status: string;
      match: { matchId: string; seed: number; live: boolean; enemy: { clanName: string } };
    };
    expect(matchedB.status).toBe('matched');
    expect(matchedB.match.live).toBe(true);
    expect(matchedB.match.seed).toBeGreaterThan(0);
    expect(matchedB.match.enemy.clanName).toBe('Alpha');

    const pollA = await postMatch(a.token, { action: 'poll' });
    expect(pollA.status).toBe(200);
    const matchedA = (await pollA.json()) as {
      status: string;
      match: { matchId: string; enemy: { clanName: string } };
    };
    expect(matchedA.status).toBe('matched');
    expect(matchedA.match.matchId).toBe(matchedB.match.matchId);
    expect(matchedA.match.enemy.clanName).toBe('Bravo');

    const reportA = await postMatch(a.token, {
      action: 'report',
      matchId: matchedA.match.matchId,
      won: true,
      seasonId: 1,
      members: 25,
      humans: 25,
    });
    expect(reportA.status).toBe(200);
    const bodyA = (await reportA.json()) as { awaitingPeer?: boolean; boardApplied?: boolean };
    expect(bodyA.awaitingPeer).toBe(true);
    expect(bodyA.boardApplied).toBe(false);

    // One-sided report must not write the public board (client W/L ignored).
    const earlyBoard = await sql<{ wins: number }>(
      `select wins from clan_results where season_id = 1 and clan_code = $1`,
      ['ALPH01'],
    );
    expect(earlyBoard).toHaveLength(0);

    const reportB = await postMatch(b.token, {
      action: 'report',
      matchId: matchedA.match.matchId,
      won: false,
      seasonId: 1,
      members: 25,
      humans: 25,
    });
    expect(reportB.status).toBe(200);
    const bodyB = (await reportB.json()) as { boardApplied?: boolean };
    expect(bodyB.boardApplied).toBe(true);

    const board = await sql<{
      wins: number;
      losses: number;
      clan_code: string;
      members: number;
      humans: number;
    }>(
      `select wins, losses, clan_code, members, humans from clan_results where season_id = 1 order by clan_code`,
    );
    // No cloud hall: counts come from the stored 4-fighter roster (1 human + 3 AI), not the client.
    expect(board.find((r) => r.clan_code === 'ALPH01')).toMatchObject({
      wins: 1,
      members: 4,
      humans: 1,
    });
    expect(board.find((r) => r.clan_code === 'BRAV01')).toMatchObject({
      losses: 1,
      members: 4,
      humans: 1,
    });

    // Inflated client absolutes on a settled match must not rewrite the board.
    const replay = await postMatch(a.token, {
      action: 'report',
      matchId: matchedA.match.matchId,
      won: true,
      seasonId: 1,
      wins: 999,
      losses: 0,
      tokens: 99999,
      members: 4,
    });
    expect(replay.status).toBe(200);
    const after = await sql<{ wins: number }>(
      `select wins from clan_results where season_id = 1 and clan_code = $1`,
      ['ALPH01'],
    );
    expect(after[0]?.wins).toBe(1);
  });

  it('derives season roster counts from the clan hall, including AI fillers', async () => {
    const a = await register('HallAlpha');
    const b = await register('HallBravo');

    async function found(token: string, name: string, code: string, aiCount: number) {
      const created = await clanPost(
        new Request('http://local/api/daggah-clan', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...csrfTestHeaders(),
            [SESSION_HEADER]: token,
          },
          body: JSON.stringify({
            action: 'create',
            name,
            code,
            heroClass: 'Warrior',
            level: 12,
            cp: 900,
            loadout: ['slash', 'guard', 'cleave', 'rally'],
            primary: 'slash',
            memberName: name,
          }),
        }),
      );
      expect(created.status).toBe(200);
      const body = (await created.json()) as {
        clan: { id: string; code: string; name: string; members: object[] };
      };
      const fillers = Array.from({ length: aiCount }, (_, i) => ({
        id: `ai_${code}_${i}`,
        name: `Bot ${i}`,
        heroClass: (['Mage', 'Ranger', 'Rogue', 'Warrior'] as const)[i % 4],
        role: 'member',
        isPlayer: false,
        isAi: true,
        level: 8,
        cp: 400,
        loadout: [],
        primary: null,
      }));
      if (!fillers.length) return body.clan;
      const published = await clanPost(
        new Request('http://local/api/daggah-clan', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...csrfTestHeaders(),
            [SESSION_HEADER]: token,
          },
          body: JSON.stringify({
            action: 'publish',
            clan: { ...body.clan, members: [...body.clan.members, ...fillers] },
          }),
        }),
      );
      expect(published.status).toBe(200);
      return body.clan;
    }

    await found(a.token, 'Hall Alpha', 'HALLA1', 5);
    await found(b.token, 'Hall Bravo', 'HALLB1', 0);

    const enqA = await enqueueAs(
      a,
      enqueueBody({ clanCode: 'HALLA1', clanName: 'Hall Alpha', avgCp: 900, teamCp: 3600 }),
    );
    expect(((await enqA.json()) as { status: string }).status).toBe('queued');
    const enqB = await enqueueAs(
      b,
      enqueueBody({
        clanCode: 'HALLB1',
        clanName: 'Hall Bravo',
        avgCp: 910,
        teamCp: 3640,
        roster: roster(910, b.username),
      }),
    );
    const matched = (await enqB.json()) as { status: string; match: { matchId: string } };
    expect(matched.status).toBe('matched');

    const reportA = await postMatch(a.token, {
      action: 'report',
      matchId: matched.match.matchId,
      won: true,
      seasonId: 1,
      members: 25,
      humans: 25,
    });
    expect(reportA.status).toBe(200);
    const reportB = await postMatch(b.token, {
      action: 'report',
      matchId: matched.match.matchId,
      won: false,
      seasonId: 1,
      members: 25,
      humans: 25,
    });
    expect(reportB.status).toBe(200);
    expect(((await reportB.json()) as { boardApplied?: boolean }).boardApplied).toBe(true);

    const board = await sql<{
      clan_code: string;
      wins: number;
      losses: number;
      members: number;
      humans: number;
    }>(
      `select clan_code, wins, losses, members, humans from clan_results where season_id = 1 order by clan_code`,
    );
    // 1 human + 5 AI fillers. Client 25/25 is ignored. AI seats still count as members.
    expect(board.find((r) => r.clan_code === 'HALLA1')).toMatchObject({
      wins: 1,
      members: 6,
      humans: 1,
    });
    expect(board.find((r) => r.clan_code === 'HALLB1')).toMatchObject({
      losses: 1,
      members: 1,
      humans: 1,
    });
  });

  it('does not match far CP at tight wait', async () => {
    const a = await register('TightA');
    const b = await register('TightB');
    await enqueueAs(
      a,
      enqueueBody({ clanCode: 'TITA01', clanName: 'Tight A', avgCp: 800, teamCp: 3200 }),
    );
    const enqB = await enqueueAs(
      b,
      enqueueBody({
        clanCode: 'TITB01',
        clanName: 'Tight B',
        avgCp: 1400,
        teamCp: 5600,
        roster: roster(1400, b.username),
      }),
    );
    const body = (await enqB.json()) as { status: string };
    expect(body.status).toBe('queued');
  });

  it('rejects a caller-supplied clan or fighter name that is not on the account save', async () => {
    const a = await register('Spoofer');
    await seedClanSave(a.userId, 'REAL01', 'Real Hall');

    const wrongClan = await postMatch(
      a.token,
      enqueueBody({ clanCode: 'FAKE01', clanName: 'Fake Hall' }),
    );
    expect(wrongClan.status).toBe(403);
    expect(((await wrongClan.json()) as { error: string }).error).toBe('clan_mismatch');

    const wrongName = await postMatch(
      a.token,
      enqueueBody({
        clanCode: 'REAL01',
        clanName: 'Real Hall',
        roster: roster(900, 'NotSpoofer'),
      }),
    );
    expect(wrongName.status).toBe(403);
    expect(((await wrongName.json()) as { error: string }).error).toBe('name_mismatch');

    const honest = await enqueueAs(a, enqueueBody({ clanCode: 'REAL01', clanName: 'Real Hall' }));
    expect(honest.status).toBe(200);
    const queued = (await honest.json()) as { status: string };
    expect(queued.status).toBe('queued');
    const ticket = await sql<{ clan_code: string; clan_name: string }>(
      `select clan_code, clan_name from match_queue where user_id = $1`,
      [a.userId],
    );
    expect(ticket[0]).toMatchObject({ clan_code: 'REAL01', clan_name: 'Real Hall' });
  });

  it('queues from the stored clan when the client omits clan fields', async () => {
    const a = await register('Derived');
    await seedClanSave(a.userId, 'DERV01', 'Derived Hall');
    const body = enqueueBody({ roster: roster(900, a.username) }) as Record<string, unknown>;
    delete body.clanCode;
    delete body.clanName;
    const enq = await postMatch(a.token, body);
    expect(enq.status).toBe(200);
    const ticket = await sql<{ clan_code: string; clan_name: string }>(
      `select clan_code, clan_name from match_queue where user_id = $1`,
      [a.userId],
    );
    expect(ticket[0]).toMatchObject({ clan_code: 'DERV01', clan_name: 'Derived Hall' });
  });

  it('derives queue CP from the save roster instead of client inflation', async () => {
    const members = roster(500, 'CpGuard');
    const authorized = authorizeEnqueueRoster(
      members.map((m) => ({
        ...m,
        role: m.role as 'leader' | 'officer' | 'member',
        loadout: m.loadout as never,
        primary: m.primary as never,
      })),
      {
        clan: {
          code: 'CPGD01',
          name: 'CP Guard',
          members: members.map((m) => ({ ...m, cp: 500 })),
        },
      },
    );
    expect(authorized.teamCp).toBe(2000);
    expect(authorized.avgCp).toBe(500);

    const a = await register('CpGuard');
    await seedClanSave(a.userId, 'CPGD01', 'CP Guard', members.map((m) => ({ ...m, cp: 500 })));
    const enq = await postMatch(
      a.token,
      enqueueBody({
        clanCode: 'CPGD01',
        clanName: 'CP Guard',
        teamCp: 4_000_000,
        avgCp: 1_000_000,
        roster: roster(999_999, a.username).map((m, i) => ({
          ...m,
          id: members[i]!.id,
          cp: 999_999,
        })),
      }),
    );
    expect(enq.status).toBe(200);
    const ticket = await sql<{ team_cp: number; avg_cp: number; roster_json: string }>(
      `select team_cp, avg_cp, roster_json from match_queue where user_id = $1`,
      [a.userId],
    );
    expect(Number(ticket[0]!.team_cp)).toBe(2000);
    expect(Number(ticket[0]!.avg_cp)).toBe(500);
    const stored = JSON.parse(ticket[0]!.roster_json) as Array<{ cp: number }>;
    expect(stored.every((m) => m.cp === 500)).toBe(true);
  });

  it('claims a server-authoritative Clan chest on scored wins', async () => {
    const a = await register('ChestClaim');
    const today = new Date().toISOString().slice(0, 10);
    await upsertSave(
      ownerKeyForUser(a.userId),
      JSON.stringify({
        version: 3,
        heroClass: 'Warrior',
        level: 18,
        stagesCleared: 50,
        savedAt: Date.now(),
        clanScoreWinsToday: 2,
        clanScoreWinsDayKey: today,
        clanChestsToday: 0,
        clanChestDayKey: today,
        clanCapePity: 0,
        clanChestClaimIds: [],
        pending: [],
        dungeons: { 'nightscar-apex': { cleared: true, clears: 1 } },
        clan: { id: 'clan_CHEST1', name: 'Chesters', code: 'CHEST1', members: [] },
      }),
      3,
    );
    const res = await postMatch(a.token, { action: 'claim-clan-chest' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      status: string;
      item: { id: string; rarity: string; capeId?: string; setId?: string };
      clanChestsToday: number;
    };
    expect(body.status).toBe('clan-chest');
    expect(body.item.id).toBeTruthy();
    expect(body.clanChestsToday).toBe(1);
    if (!body.item.capeId) {
      expect(body.item.rarity).not.toBe('legendary');
    }

    const denied = await postMatch(a.token, { action: 'claim-clan-chest' });
    // One score win remaining after first claim (2 wins, 1 chest) — second claim ok
    expect([200, 400]).toContain(denied.status);
    await postMatch(a.token, { action: 'claim-clan-chest' });
    const capped = await postMatch(a.token, { action: 'claim-clan-chest' });
    expect(capped.status).toBe(400);
  });
});
