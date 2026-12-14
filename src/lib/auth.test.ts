import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET as authGet, POST as authPost } from '../../api/_lib/authApi';
import { GET as saveGet, PUT as savePut } from '../../api/_lib/saveApi';
import {
  SESSION_HEADER,
  PBKDF2_ITERS,
  createUser,
  hashPassword,
  normalizeUsername,
  resetRateLimitsForTests,
  validateNewPassword,
  validatePassword,
  validatePresentedPassword,
  verifyPassword,
} from './auth';
import { dbMode, sql } from './db';
import { resetPgliteForTests } from './dbPglite';
import { csrfTestHeaders } from './csrfTest';

function sampleSave(overrides: Record<string, unknown> = {}) {
  return {
    version: 3,
    heroClass: 'Warrior',
    classPicked: true,
    level: 7,
    xp: 12,
    savedAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe('auth helpers', () => {
  it('normalizes usernames and rejects weak passwords', () => {
    expect(normalizeUsername('Hero_1')).toBe('Hero_1');
    expect(normalizeUsername('ab')).toBeNull();
    expect(normalizeUsername('<script>')).toBeNull();
    expect(normalizeUsername('bad name')).toBeNull();
    expect(validatePassword('')).toMatch(/empty/i);
    expect(validatePassword('   ')).toMatch(/empty/i);
    expect(validatePassword('short')).toMatch(/10/);
    expect(validatePassword('good-pass')).toMatch(/10/);
    expect(validatePassword('good-pass-1')).toBeNull();
    expect(validatePassword('password123')).toMatch(/common|breach/i);
    expect(validatePassword('aaaaaaaaaa')).toMatch(/easy to guess/i);
    expect(validateNewPassword('Nightscar99', 'Nightscar99')).toMatch(/username/i);
    expect(validatePresentedPassword('short')).toBeNull();
    expect(validatePresentedPassword('')).toMatch(/required/i);
  });

  it('hashes passwords with PBKDF2 and verifies', async () => {
    const hash = await hashPassword('correct-horse');
    expect(hash.startsWith(`pbkdf2$${PBKDF2_ITERS}$`)).toBe(true);
    expect(PBKDF2_ITERS).toBeGreaterThanOrEqual(600_000);
    expect(hash.includes('correct-horse')).toBe(false);
    expect(await verifyPassword('correct-horse', hash)).toBe(true);
    expect(await verifyPassword('wrong-pass!!', hash)).toBe(false);
  });

  it('still verifies passwords hashed at the previous iteration count', async () => {
    const { bytesToBase64Url, pbkdf2Sha256, randomBytes } = await import('../../api/_lib/webCrypto');
    const salt = randomBytes(16);
    const derived = await pbkdf2Sha256('legacy-pass-99', salt, 210_000, 32);
    const legacy = `pbkdf2$210000$${bytesToBase64Url(salt)}$${bytesToBase64Url(derived)}`;
    expect(await verifyPassword('legacy-pass-99', legacy)).toBe(true);
    expect(await verifyPassword('wrong-pass!!', legacy)).toBe(false);
  });
});

describe('register / login / save roundtrip (PGlite)', () => {
  beforeEach(() => {
    resetPgliteForTests();
    resetRateLimitsForTests();
    process.env.CURSOR_APP_ID = 'daggah-test';
    process.env.CURSOR_APP_IDENTITY_ISSUER = 'https://example.invalid';
  });

  afterEach(() => {
    resetPgliteForTests();
    resetRateLimitsForTests();
    delete process.env.CURSOR_APP_ID;
    delete process.env.CURSOR_APP_IDENTITY_ISSUER;
  });

  it('uses PGlite when DATABASE_URL is unset', () => {
    expect(dbMode()).toBe('pglite');
  });

  it('applies users + sessions migrations', async () => {
    // Touch db so migrations run.
    await sql(`select 1`);
    const tables = await sql<{ table_name: string }>(
      `select table_name from information_schema.tables
       where table_schema = 'public' and table_name = any($1)
       order by table_name`,
      [['sessions', 'users']],
    );
    expect(tables.map((t) => t.table_name)).toEqual(['sessions', 'users']);
  });

  it('applies saves, rate_limits, clan board columns, and clan hall tables', async () => {
    await sql(`select 1`);
    const tables = await sql<{ table_name: string }>(
      `select table_name from information_schema.tables
       where table_schema = 'public' and table_name = any($1)
       order by table_name`,
      [
        [
          'clan_hall_seats',
          'clan_halls',
          'clan_results',
          'rate_limits',
          'saves',
          'season_stats',
          'sessions',
          'users',
        ],
      ],
    );
    expect(tables.map((t) => t.table_name)).toEqual([
      'clan_hall_seats',
      'clan_halls',
      'clan_results',
      'rate_limits',
      'saves',
      'season_stats',
      'sessions',
      'users',
    ]);

    const seasonCols = await sql<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_schema = 'public' and table_name = 'season_stats'
         and column_name = any($1)
       order by column_name`,
      [['clan_name', 'members', 'tokens']],
    );
    expect(seasonCols.map((c) => c.column_name)).toEqual(['clan_name', 'members', 'tokens']);

    const clanCols = await sql<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_schema = 'public' and table_name = 'clan_results'
         and column_name = any($1)
       order by column_name`,
      [['clan_name', 'members', 'tokens']],
    );
    expect(clanCols.map((c) => c.column_name)).toEqual(['clan_name', 'members', 'tokens']);
  });

  it('registers, logs in, and round-trips a cloud save keyed by user', async () => {
    const register = await authPost(
      new Request('http://localhost/api/daggah-auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...csrfTestHeaders() },
        body: JSON.stringify({
          action: 'register',
          username: 'Nightscar',
          password: 'stone-gate-9',
        }),
      }),
    );
    expect(register.status).toBe(200);
    const regBody = (await register.json()) as {
      token: string;
      username: string;
      userId: string;
    };
    expect(regBody.username).toBe('Nightscar');
    expect(regBody.token.length).toBeGreaterThan(16);

    const me = await authGet(
      new Request('http://localhost/api/daggah-auth', {
        headers: { [SESSION_HEADER]: regBody.token },
      }),
    );
    expect(me.status).toBe(200);
    expect(((await me.json()) as { username: string }).username).toBe('Nightscar');

    const put = await savePut(
      new Request('http://localhost/api/daggah-save', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: regBody.token,
        },
        body: JSON.stringify(sampleSave({ level: 14, savedAt: 200 })),
      }),
    );
    expect(put.status).toBe(204);

    // Fresh login session can still read the same user-keyed save.
    const login = await authPost(
      new Request('http://localhost/api/daggah-auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...csrfTestHeaders() },
        body: JSON.stringify({
          action: 'login',
          username: 'nightscar',
          password: 'stone-gate-9',
        }),
      }),
    );
    expect(login.status).toBe(200);
    const loginBody = (await login.json()) as { token: string };

    const get = await saveGet(
      new Request('http://localhost/api/daggah-save', {
        headers: { [SESSION_HEADER]: loginBody.token },
      }),
    );
    expect(get.status).toBe(200);
    const saveBody = (await get.json()) as {
      save: { level: number };
      ownerKind: string;
    };
    expect(saveBody.save.level).toBe(14);
    expect(saveBody.ownerKind).toBe('user');

    const rows = await sql<{ owner_key: string }>(
      `select owner_key from saves where owner_key like 'user:%'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.owner_key).toBe(`user:${regBody.userId}`);
  });

  it('rejects duplicate username, bad login, and weak passwords', async () => {
    const first = await authPost(
      new Request('http://localhost/api/daggah-auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...csrfTestHeaders() },
        body: JSON.stringify({
          action: 'register',
          username: 'UniqueHero',
          password: 'stone-gate-9',
        }),
      }),
    );
    expect(first.status).toBe(200);

    const dup = await authPost(
      new Request('http://localhost/api/daggah-auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...csrfTestHeaders() },
        body: JSON.stringify({
          action: 'register',
          username: 'uniquehero',
          password: 'stone-gate-9',
        }),
      }),
    );
    expect(dup.status).toBe(409);

    const badLogin = await authPost(
      new Request('http://localhost/api/daggah-auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...csrfTestHeaders() },
        body: JSON.stringify({
          action: 'login',
          username: 'UniqueHero',
          password: 'wrong-password',
        }),
      }),
    );
    expect(badLogin.status).toBe(401);

    const weak = await authPost(
      new Request('http://localhost/api/daggah-auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...csrfTestHeaders() },
        body: JSON.stringify({
          action: 'register',
          username: 'OtherHero',
          password: '',
        }),
      }),
    );
    expect(weak.status).toBe(400);

    const xssName = await authPost(
      new Request('http://localhost/api/daggah-auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...csrfTestHeaders() },
        body: JSON.stringify({
          action: 'register',
          username: '<img src=x onerror=alert(1)>',
          password: 'stone-gate-9',
        }),
      }),
    );
    expect(xssName.status).toBe(400);

    const spaced = await authPost(
      new Request('http://localhost/api/daggah-auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...csrfTestHeaders() },
        body: JSON.stringify({
          action: 'login',
          username: 'Mod Bons',
          password: 'stone-gate-9',
        }),
      }),
    );
    expect(spaced.status).toBe(400);
    const spacedBody = (await spaced.json()) as { error?: string };
    expect(spacedBody.error).toBe('invalid_username');

    const short = await authPost(
      new Request('http://localhost/api/daggah-auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...csrfTestHeaders() },
        body: JSON.stringify({
          action: 'register',
          username: 'ShortPass',
          password: 'hunter22',
        }),
      }),
    );
    expect(short.status).toBe(400);
    expect(((await short.json()) as { error: string }).error).toBe('weak_password');

    const common = await authPost(
      new Request('http://localhost/api/daggah-auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...csrfTestHeaders() },
        body: JSON.stringify({
          action: 'register',
          username: 'CommonPass',
          password: 'password123',
        }),
      }),
    );
    expect(common.status).toBe(400);
    const commonBody = (await common.json()) as { error: string; hint: string };
    expect(commonBody.error).toBe('weak_password');
    expect(commonBody.hint).toMatch(/common|breach/i);
  });

  it('lets an existing short password log in and blocks it only when choosing a new one', async () => {
    await createUser('LegacyHero', 'hunter22');
    const login = await authPost(
      new Request('http://localhost/api/daggah-auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...csrfTestHeaders(), 'x-forwarded-for': '8.8.1.1' },
        body: JSON.stringify({
          action: 'login',
          username: 'LegacyHero',
          password: 'hunter22',
        }),
      }),
    );
    expect(login.status).toBe(200);
    const { token } = (await login.json()) as { token: string };

    const weakChange = await authPost(
      new Request('http://localhost/api/daggah-auth', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          'x-forwarded-for': '8.8.1.1',
          [SESSION_HEADER]: token,
        },
        body: JSON.stringify({
          action: 'change-password',
          currentPassword: 'hunter22',
          newPassword: 'password123',
        }),
      }),
    );
    expect(weakChange.status).toBe(400);
    expect(((await weakChange.json()) as { hint: string }).hint).toMatch(/common|breach/i);

    const still = await authPost(
      new Request('http://localhost/api/daggah-auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...csrfTestHeaders(), 'x-forwarded-for': '8.8.1.2' },
        body: JSON.stringify({
          action: 'login',
          username: 'LegacyHero',
          password: 'hunter22',
        }),
      }),
    );
    expect(still.status).toBe(200);

    const changed = await authPost(
      new Request('http://localhost/api/daggah-auth', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          'x-forwarded-for': '8.8.1.2',
          [SESSION_HEADER]: token,
        },
        body: JSON.stringify({
          action: 'change-password',
          currentPassword: 'hunter22',
          newPassword: 'river-stone-42',
        }),
      }),
    );
    expect(changed.status).toBe(200);
  });

  it('logs out and rejects the old session token', async () => {
    const register = await authPost(
      new Request('http://localhost/api/daggah-auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...csrfTestHeaders() },
        body: JSON.stringify({
          action: 'register',
          username: 'LogoutTest',
          password: 'stone-gate-9',
        }),
      }),
    );
    const { token } = (await register.json()) as { token: string };

    const logout = await authPost(
      new Request('http://localhost/api/daggah-auth', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [SESSION_HEADER]: token,
        },
        body: JSON.stringify({ action: 'logout' }),
      }),
    );
    expect(logout.status).toBe(200);

    const me = await authGet(
      new Request('http://localhost/api/daggah-auth', {
        headers: { [SESSION_HEADER]: token },
      }),
    );
    expect(me.status).toBe(401);

    const save = await saveGet(
      new Request('http://localhost/api/daggah-save', {
        headers: { [SESSION_HEADER]: token },
      }),
    );
    expect(save.status).toBe(401);
  });
});
