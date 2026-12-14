import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET as authGet, POST as authPost } from '../../api/_lib/authApi';
import { GET as clanGet, POST as clanPost } from '../../api/_lib/clanApi';
import { SESSION_HEADER, resetRateLimitsForTests } from './auth';
import { dbMode, sql } from './db';
import { resetPgliteForTests } from './dbPglite';
import { CLAN_MAX_SIZE } from '../game/clanAdmit';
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
  const body = (await res.json()) as { token: string; userId: string; username: string };
  return body;
}

function playerBody(heroClass: string, overrides: Record<string, unknown> = {}) {
  return {
    heroClass,
    level: 10,
    cp: 800,
    loadout: ['slash', 'guard', 'cleave', 'rally'],
    primary: 'slash',
    memberName: heroClass,
    ...overrides,
  };
}

describe('clan hall API (PGlite)', () => {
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

  it('uses PGlite when DATABASE_URL is unset', () => {
    expect(dbMode()).toBe('pglite');
  });

  it('creates clan_halls schema', async () => {
    await sql(`select 1`);
    const tables = await sql<{ table_name: string }>(
      `select table_name from information_schema.tables
       where table_schema = 'public' and table_name = any($1)
       order by table_name`,
      [['clan_hall_seats', 'clan_halls']],
    );
    expect(tables.map((t) => t.table_name)).toEqual(['clan_hall_seats', 'clan_halls']);
  });

  it('requires auth for create/join and allows public GET by code', async () => {
    const unauth = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...csrfTestHeaders() },
        body: JSON.stringify({ action: 'create', name: 'No Auth', ...playerBody('Warrior') }),
      }),
    );
    expect(unauth.status).toBe(401);

    const leader = await register('HallLeader');
    const create = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: leader.token,
        },
        body: JSON.stringify({
          action: 'create',
          name: 'Cross Device',
          code: 'CROSS1',
          clanId: 'clan_cross',
          ...playerBody('Warrior', { memberName: 'HallLeader', cp: 900 }),
        }),
      }),
    );
    expect(create.status).toBe(200);
    const created = (await create.json()) as { clan: { code: string; members: unknown[] } };
    expect(created.clan.code).toBe('CROSS1');
    expect(created.clan.members).toHaveLength(1);

    const lookup = await clanGet(new Request('http://local/api/daggah-clan?code=CROSS1'));
    expect(lookup.status).toBe(200);
    const looked = (await lookup.json()) as { clan: { name: string } };
    expect(looked.clan.name).toBe('Cross Device');

    // Publish AI fillers then join as second auth user — replace weakest AI.
    const withAi = {
      ...created.clan,
      members: [
        ...(created.clan.members as object[]),
        {
          id: 'ai_weak',
          name: 'Weak Bot',
          heroClass: 'Mage',
          role: 'member',
          isPlayer: false,
          isAi: true,
          level: 5,
          cp: 100,
          loadout: [],
          primary: null,
        },
        {
          id: 'ai_strong',
          name: 'Strong Bot',
          heroClass: 'Ranger',
          role: 'member',
          isPlayer: false,
          isAi: true,
          level: 12,
          cp: 1200,
          loadout: [],
          primary: null,
        },
      ],
    };
    const publish = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: leader.token,
        },
        body: JSON.stringify({ action: 'publish', clan: withAi }),
      }),
    );
    expect(publish.status).toBe(200);

    const joiner = await register('HallJoiner');
    const join = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: joiner.token,
        },
        body: JSON.stringify({
          action: 'join',
          code: 'CROSS1',
          ...playerBody('Rogue', { memberName: 'HallJoiner', cp: 850 }),
        }),
      }),
    );
    expect(join.status).toBe(200);
    const joined = (await join.json()) as {
      clan: { members: Array<{ id: string; isAi: boolean; name: string }> };
      replacedAi: { id: string; name: string } | null;
    };
    expect(joined.replacedAi?.id).toBe('ai_weak');
    expect(joined.clan.members.some((m) => m.name === 'Weak Bot')).toBe(false);
    expect(joined.clan.members.filter((m) => !m.isAi)).toHaveLength(2);
    expect(joined.clan.members.some((m) => m.isAi && m.name === 'Strong Bot')).toBe(true);

    // Sync from joiner device
    const sync = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: joiner.token,
        },
        body: JSON.stringify({ action: 'sync', code: 'CROSS1', ...playerBody('Rogue', { cp: 900 }) }),
      }),
    );
    expect(sync.status).toBe(200);

    const leave = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: joiner.token,
        },
        body: JSON.stringify({ action: 'leave' }),
      }),
    );
    expect(leave.status).toBe(200);
    const left = (await leave.json()) as { left: boolean; clan: { members: unknown[] } | null };
    expect(left.left).toBe(true);
    expect(left.clan?.members).toHaveLength(2); // leader + strong AI
  });

  it('rejects full halls at capacity 25 and never drops other reals on publish', async () => {
    expect(CLAN_MAX_SIZE).toBe(25);
    const leader = await register('CapLead');
    const members = [
      {
        id: `human_${leader.userId}`,
        name: 'CapLead',
        heroClass: 'Warrior',
        role: 'leader',
        isPlayer: false,
        isAi: false,
        level: 10,
        cp: 900,
        loadout: [],
        primary: null,
      },
    ];
    for (let i = 0; i < 24; i++) {
      members.push({
        id: `ai_${i}`,
        name: `Bot${i}`,
        heroClass: (['Mage', 'Ranger', 'Rogue', 'Warrior'] as const)[i % 4]!,
        role: 'member',
        isPlayer: false,
        isAi: true,
        level: 8,
        cp: 200 + i,
        loadout: [],
        primary: null,
      });
    }
    const create = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: leader.token,
        },
        body: JSON.stringify({
          action: 'create',
          name: 'Full Hall',
          code: 'FULL25',
          ...playerBody('Warrior', { memberName: 'CapLead' }),
        }),
      }),
    );
    expect(create.status).toBe(200);
    const created = (await create.json()) as { clan: { id: string; code: string } };
    const publish = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: leader.token,
        },
        body: JSON.stringify({
          action: 'publish',
          clan: { id: created.clan.id, code: 'FULL25', name: 'Full Hall', members },
        }),
      }),
    );
    expect(publish.status).toBe(200);

    // Fill remaining AI seats so join replaces AI rather than failing full —
    // first join should replace weakest AI (cp 200 = ai_0).
    const joiner = await register('CapJoin');
    const join = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: joiner.token,
        },
        body: JSON.stringify({
          action: 'join',
          code: 'FULL25',
          ...playerBody('Mage', { memberName: 'CapJoin' }),
        }),
      }),
    );
    expect(join.status).toBe(200);
    const joined = (await join.json()) as { replacedAi: { id: string } | null; clan: { members: unknown[] } };
    expect(joined.replacedAi?.id).toBe('ai_0');
    expect(joined.clan.members).toHaveLength(25);

    // Publish that drops another real is rejected.
    const drop = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: leader.token,
        },
        body: JSON.stringify({
          action: 'publish',
          clan: {
            id: created.clan.id,
            code: 'FULL25',
            name: 'Full Hall',
            members: members.slice(0, 1), // only leader
          },
        }),
      }),
    );
    expect(drop.status).toBe(409);

    // Session still valid
    const me = await authGet(
      new Request('http://local/api/daggah-auth', {
        headers: { [SESSION_HEADER]: leader.token },
      }),
    );
    expect(me.status).toBe(200);
  });

  it('blocks regular members from promoting themselves to leader on publish', async () => {
    const leader = await register('RoleLead');
    const create = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: leader.token,
        },
        body: JSON.stringify({
          action: 'create',
          name: 'Role Gate',
          code: 'ROLEG1',
          ...playerBody('Warrior', { memberName: 'RoleLead' }),
        }),
      }),
    );
    expect(create.status).toBe(200);
    const created = (await create.json()) as {
      clan: { id: string; code: string; members: Array<{ id: string; role: string }> };
    };

    const withAi = {
      ...created.clan,
      members: [
        ...created.clan.members,
        {
          id: 'ai_filler',
          name: 'Filler',
          heroClass: 'Mage',
          role: 'member',
          isPlayer: false,
          isAi: true,
          level: 5,
          cp: 100,
          loadout: [],
          primary: null,
        },
      ],
    };
    const pubAi = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: leader.token,
        },
        body: JSON.stringify({ action: 'publish', clan: withAi }),
      }),
    );
    expect(pubAi.status).toBe(200);

    const joiner = await register('RoleMember');
    const join = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: joiner.token,
        },
        body: JSON.stringify({
          action: 'join',
          code: 'ROLEG1',
          ...playerBody('Rogue', { memberName: 'RoleMember' }),
        }),
      }),
    );
    expect(join.status).toBe(200);
    const joined = (await join.json()) as {
      clan: { members: Array<{ id: string; role: string; name: string; isAi: boolean }> };
    };
    const memberRow = joined.clan.members.find((m) => m.name === 'RoleMember');
    expect(memberRow?.role).toBe('member');

    const escalate = {
      id: created.clan.id,
      code: 'ROLEG1',
      name: 'Hijacked',
      wins: 7,
      losses: 2,
      tokens: 40,
      members: [
        ...joined.clan.members.map((m) =>
          m.id === memberRow!.id ? { ...m, role: 'leader', isAi: false, cp: 4242 } : m,
        ),
        {
          id: 'ai_injected',
          name: 'Injected',
          heroClass: 'Ranger',
          role: 'member',
          isPlayer: false,
          isAi: true,
          level: 9,
          cp: 500,
          loadout: [],
          primary: null,
        },
      ],
    };
    const pub = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: joiner.token,
        },
        body: JSON.stringify({ action: 'publish', clan: escalate }),
      }),
    );
    expect(pub.status).toBe(200);
    const published = (await pub.json()) as {
      rosterLocked?: boolean;
      clan: {
        name: string;
        wins?: number;
        losses?: number;
        tokens?: number;
        members: Array<{ id: string; role: string; cp?: number }>;
      };
    };
    expect(published.rosterLocked).toBe(true);
    expect(published.clan.name).toBe('Role Gate');
    // Publish must not accept client W/L/token absolutes (record-fight is the path).
    expect(published.clan.wins).toBe(0);
    expect(published.clan.losses).toBe(0);
    expect(published.clan.tokens).toBe(0);
    expect(published.clan.members.some((m) => m.id === 'ai_injected')).toBe(false);
    const after = published.clan.members.find((m) => m.id === memberRow!.id);
    expect(after?.role).toBe('member');
    expect(after?.cp).toBe(4242);
    expect(published.clan.members.filter((m) => m.role === 'leader')).toHaveLength(1);
    expect(
      published.clan.members.find((m) => m.id === `human_${leader.userId}`)?.role,
    ).toBe('leader');
  });

  it('lets an officer publish the roster', async () => {
    const leader = await register('OfficerLead');
    const create = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: leader.token,
        },
        body: JSON.stringify({
          action: 'create',
          name: 'Officer Gate',
          code: 'OFFIC1',
          ...playerBody('Warrior', { memberName: 'OfficerLead' }),
        }),
      }),
    );
    expect(create.status).toBe(200);
    const created = (await create.json()) as {
      clan: { id: string; code: string; name: string; members: Array<{ id: string; role: string }> };
    };

    const joiner = await register('OfficerJoiner');
    const join = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: joiner.token,
        },
        body: JSON.stringify({
          action: 'join',
          code: 'OFFIC1',
          ...playerBody('Mage', { memberName: 'OfficerJoiner' }),
        }),
      }),
    );
    expect(join.status).toBe(200);
    const joined = (await join.json()) as {
      clan: { members: Array<{ id: string; role: string; name: string }> };
    };
    const memberRow = joined.clan.members.find((m) => m.name === 'OfficerJoiner');
    expect(memberRow?.role).toBe('member');

    const promote = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: leader.token,
        },
        body: JSON.stringify({
          action: 'publish',
          clan: {
            id: created.clan.id,
            code: 'OFFIC1',
            name: 'Officer Gate',
            members: joined.clan.members.map((m) =>
              m.id === memberRow!.id ? { ...m, role: 'officer', isAi: false } : m,
            ),
          },
        }),
      }),
    );
    expect(promote.status).toBe(200);
    const promoted = (await promote.json()) as {
      clan: { members: Array<{ id: string; role: string }> };
    };
    expect(promoted.clan.members.find((m) => m.id === memberRow!.id)?.role).toBe('officer');

    const published = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: joiner.token,
        },
        body: JSON.stringify({
          action: 'publish',
          clan: {
            id: created.clan.id,
            code: 'OFFIC1',
            name: 'Officer Gate',
            members: [
              ...promoted.clan.members,
              {
                id: 'ai_officer',
                name: 'Officer Bot',
                heroClass: 'Ranger',
                role: 'member',
                isPlayer: false,
                isAi: true,
                level: 6,
                cp: 200,
                loadout: [],
                primary: null,
              },
            ],
          },
        }),
      }),
    );
    expect(published.status).toBe(200);
    const body = (await published.json()) as {
      rosterLocked?: boolean;
      clan: { members: Array<{ id: string; name: string }> };
    };
    expect(body.rosterLocked).toBeUndefined();
    expect(body.clan.members.some((m) => m.id === 'ai_officer')).toBe(true);
  });

  it('keeps create available after sync/publish spam (separate rate buckets)', async () => {
    const browser = await register('HallBrowser');
    const headers = {
      'content-type': 'application/json',
      ...csrfTestHeaders({}, { origin: 'http://local' }),
      [SESSION_HEADER]: browser.token,
    };

    // Exhaust the old shared-style volume of sync/publish chatter (40+) without a seat.
    // These fail with not_in_clan but must not poison the mutate bucket.
    for (let i = 0; i < 45; i++) {
      const sync = await clanPost(
        new Request('http://local/api/daggah-clan', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            action: i % 2 === 0 ? 'sync' : 'publish',
            code: 'NOSYNC',
            clan: {
              id: 'clan_nosync',
              code: 'NOSYNC',
              name: 'No Sync',
              members: [],
            },
            ...playerBody('Warrior', { memberName: 'HallBrowser' }),
          }),
        }),
      );
      // not_in_clan / invalid — but never mutate rate_limited
      expect(sync.status).not.toBe(429);
    }

    const create = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'create',
          name: 'Still Works',
          code: 'STILL1',
          ...playerBody('Warrior', { memberName: 'HallBrowser' }),
        }),
      }),
    );
    expect(create.status).toBe(200);
    const body = (await create.json()) as { created?: boolean; clan: { code: string } };
    expect(body.clan.code).toBe('STILL1');
  });

  it('rate-limits create spam on the dedicated create bucket', async () => {
    const spammer = await register('CreateSpam');
    const headers = {
      'content-type': 'application/json',
      ...csrfTestHeaders({}, { origin: 'http://local' }),
      [SESSION_HEADER]: spammer.token,
    };

    // Create allowance is 40/10m; leave uses a separate mutate bucket so it cannot
    // starve founding. Exhaust create by create+leave loops past 40.
    let limited = false;
    let lastRetry: number | undefined;
    for (let i = 0; i < 50; i++) {
      const create = await clanPost(
        new Request('http://local/api/daggah-clan', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            action: 'create',
            name: `Spam ${i}`,
            code: `SPM${String(i).padStart(3, '0')}`.slice(0, 6),
            ...playerBody('Mage', { memberName: 'CreateSpam' }),
          }),
        }),
      );
      if (create.status === 429) {
        const body = (await create.json()) as { error: string; retryAfterSec?: number };
        expect(body.error).toBe('rate_limited');
        expect(typeof body.retryAfterSec).toBe('number');
        lastRetry = body.retryAfterSec;
        limited = true;
        break;
      }
      if (create.status === 200) {
        const created = (await create.json()) as { alreadyMember?: boolean };
        if (created.alreadyMember || i === 0) {
          await clanPost(
            new Request('http://local/api/daggah-clan', {
              method: 'POST',
              headers,
              body: JSON.stringify({ action: 'leave' }),
            }),
          );
        }
      }
    }
    expect(limited).toBe(true);
    expect(lastRetry).toBeGreaterThan(0);
  });

  it('keeps create available after join/leave spam (separate create bucket)', async () => {
    const founder = await register('JoinLeaveLead');
    const founderHeaders = {
      'content-type': 'application/json',
      ...csrfTestHeaders({}, { origin: 'http://local' }),
      [SESSION_HEADER]: founder.token,
    };
    const made = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: founderHeaders,
        body: JSON.stringify({
          action: 'create',
          name: 'Busy Hall',
          code: 'BUSY01',
          ...playerBody('Warrior', { memberName: 'JoinLeaveLead' }),
        }),
      }),
    );
    expect(made.status).toBe(200);
    // Publish an AI so join can replace instead of appending forever.
    const created = (await made.json()) as { clan: { id: string; code: string; members: object[] } };
    await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: founderHeaders,
        body: JSON.stringify({
          action: 'publish',
          clan: {
            ...created.clan,
            members: [
              ...created.clan.members,
              {
                id: 'ai_busy',
                name: 'Busy Bot',
                heroClass: 'Mage',
                role: 'member',
                isPlayer: false,
                isAi: true,
                level: 5,
                cp: 100,
                loadout: [],
                primary: null,
              },
            ],
          },
        }),
      }),
    );

    const hopper = await register('JoinLeaveHop');
    const hopHeaders = {
      'content-type': 'application/json',
      ...csrfTestHeaders({}, { origin: 'http://local' }),
      [SESSION_HEADER]: hopper.token,
    };
    // 15 join+leave pairs = 30 mutate hits (under the 40/10m join/leave budget).
    for (let i = 0; i < 15; i++) {
      const join = await clanPost(
        new Request('http://local/api/daggah-clan', {
          method: 'POST',
          headers: hopHeaders,
          body: JSON.stringify({
            action: 'join',
            code: 'BUSY01',
            ...playerBody('Rogue', { memberName: 'JoinLeaveHop' }),
          }),
        }),
      );
      expect(join.status).not.toBe(429);
      const leave = await clanPost(
        new Request('http://local/api/daggah-clan', {
          method: 'POST',
          headers: hopHeaders,
          body: JSON.stringify({ action: 'leave' }),
        }),
      );
      expect(leave.status).not.toBe(429);
    }

    const create = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: hopHeaders,
        body: JSON.stringify({
          action: 'create',
          name: 'After Hop',
          code: 'AFTER1',
          ...playerBody('Rogue', { memberName: 'JoinLeaveHop' }),
        }),
      }),
    );
    expect(create.status).toBe(200);
    const body = (await create.json()) as { clan: { code: string } };
    expect(body.clan.code).toBe('AFTER1');
  });

  it('records fight increments and ignores publish W/L absolutes', async () => {
    const leader = await register('FightLead');
    const create = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: leader.token,
        },
        body: JSON.stringify({
          action: 'create',
          name: 'Fight Hall',
          code: 'FIGHT1',
          ...playerBody('Warrior', { memberName: 'FightLead' }),
        }),
      }),
    );
    expect(create.status).toBe(200);
    const created = (await create.json()) as { clan: { id: string; members: object[] } };

    const fight = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: leader.token,
        },
        body: JSON.stringify({ action: 'record-fight', won: true, tokenDelta: 20 }),
      }),
    );
    expect(fight.status).toBe(200);
    const afterFight = (await fight.json()) as {
      recorded?: boolean;
      clan: { wins?: number; losses?: number; tokens?: number };
    };
    expect(afterFight.recorded).toBe(true);
    expect(afterFight.clan.wins).toBe(1);
    expect(afterFight.clan.losses).toBe(0);
    expect(afterFight.clan.tokens).toBe(20);

    const loss = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: leader.token,
        },
        body: JSON.stringify({ action: 'record-fight', won: false, tokenDelta: 99 }),
      }),
    );
    expect(loss.status).toBe(200);
    const afterLoss = (await loss.json()) as {
      clan: { wins?: number; losses?: number; tokens?: number };
    };
    expect(afterLoss.clan.wins).toBe(1);
    expect(afterLoss.clan.losses).toBe(1);
    // tokenDelta is capped at Nightscar win (25).
    expect(afterLoss.clan.tokens).toBe(45);

    const inflate = await clanPost(
      new Request('http://local/api/daggah-clan', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: leader.token,
        },
        body: JSON.stringify({
          action: 'publish',
          clan: {
            id: created.clan.id,
            code: 'FIGHT1',
            name: 'Fight Hall',
            wins: 999,
            losses: 0,
            tokens: 9999,
            members: [
              {
                id: `human_${leader.userId}`,
                name: 'FightLead',
                heroClass: 'Warrior',
                role: 'leader',
                isPlayer: false,
                isAi: false,
                level: 10,
                cp: 800,
                loadout: [],
                primary: null,
              },
            ],
          },
        }),
      }),
    );
    expect(inflate.status).toBe(200);
    const published = (await inflate.json()) as {
      clan: { wins?: number; losses?: number; tokens?: number };
    };
    expect(published.clan.wins).toBe(1);
    expect(published.clan.losses).toBe(1);
    expect(published.clan.tokens).toBe(45);
  });
});
