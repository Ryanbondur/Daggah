import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET as authGet, POST as authPost } from '../../api/_lib/authApi';
import { GET as clanGet } from '../../api/_lib/clanApi';
import { POST as matchPost } from '../../api/_lib/matchApi';
import { GET as saveGet, POST as savePost, PUT as savePut } from '../../api/_lib/saveApi';
import { readJsonBody } from '../../api/_lib/readBody';
import { getIdentity } from '../../cursor/identity';
import { itemIcon } from '../ui/assets';
import { generateAccountCode, parseAccountLink } from '../game/accountCode';
import { sanitizeItem } from '../game/state';
import type { Item } from '../data/types';
import { hashAccountCode } from './owner';
import { resetRateLimitsForTests } from './auth';
import { sql } from './db';
import { resetPgliteForTests } from './dbPglite';
import { upsertSave } from './saves';
import { csrfTestHeaders } from './csrfTest';

const save = { version: 3, heroClass: 'Warrior', savedAt: 1_700_000_000_000 };

function auth(body: Record<string, unknown>, xff?: string) {
  return authPost(
    new Request('http://localhost/api/daggah-auth', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...csrfTestHeaders(xff ? { 'x-forwarded-for': xff } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
}

function issue(xff = '9.9.9.9') {
  return savePost(
    new Request('http://localhost/api/daggah-save', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...csrfTestHeaders({ 'x-forwarded-for': xff }),
      },
      body: '{}',
    }),
  );
}

async function guest(xff = '9.9.9.9') {
  const res = await issue(xff);
  expect(res.status).toBe(200);
  return (await res.json()) as { accountCode: string; guestSecret: string };
}

function putGuest(
  id: { accountCode: string; guestSecret: string },
  xff = '9.9.9.9',
  body: unknown = save,
) {
  return savePut(
    new Request('http://localhost/api/daggah-save', {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'x-daggah-account-code': id.accountCode,
        'x-daggah-guest-secret': id.guestSecret,
        ...csrfTestHeaders({ 'x-forwarded-for': xff }),
      },
      body: JSON.stringify(body),
    }),
  );
}

function getGuest(id: { accountCode: string; guestSecret?: string }, xff = '9.9.9.9') {
  const headers: Record<string, string> = {
    'x-daggah-account-code': id.accountCode,
    'x-forwarded-for': xff,
  };
  if (id.guestSecret) headers['x-daggah-guest-secret'] = id.guestSecret;
  return saveGet(new Request('http://localhost/api/daggah-save', { headers }));
}

beforeEach(() => {
  resetPgliteForTests();
  resetRateLimitsForTests();
  process.env.CURSOR_APP_ID = 'daggah-test';
  process.env.CURSOR_APP_IDENTITY_ISSUER = 'https://example.invalid';
  delete process.env.DAGGAH_MAX_USERS;
  delete process.env.DAGGAH_MAX_ACCOUNT_CODE_SAVES;
  delete process.env.DAGGAH_GUEST_SAVE_TTL_DAYS;
  delete process.env.DAGGAH_INACTIVE_USER_DAYS;
  delete process.env.DAGGAH_SAVE_READ_IP_LIMIT;
  delete process.env.DAGGAH_SAVE_READ_GLOBAL_LIMIT;
  delete process.env.DAGGAH_AUTH_IP_LIMIT;
  delete process.env.DAGGAH_AUTH_GLOBAL_LIMIT;
  delete process.env.DAGGAH_MATCH_IP_LIMIT;
  delete process.env.DAGGAH_CLAN_GET_GLOBAL_LIMIT;
});
afterEach(() => {
  resetPgliteForTests();
  resetRateLimitsForTests();
  delete process.env.CURSOR_APP_ID;
  delete process.env.CURSOR_APP_IDENTITY_ISSUER;
  delete process.env.DAGGAH_MAX_USERS;
  delete process.env.DAGGAH_MAX_ACCOUNT_CODE_SAVES;
  delete process.env.DAGGAH_GUEST_SAVE_TTL_DAYS;
  delete process.env.DAGGAH_INACTIVE_USER_DAYS;
  delete process.env.DAGGAH_SAVE_READ_IP_LIMIT;
  delete process.env.DAGGAH_SAVE_READ_GLOBAL_LIMIT;
  delete process.env.DAGGAH_AUTH_IP_LIMIT;
  delete process.env.DAGGAH_AUTH_GLOBAL_LIMIT;
  delete process.env.DAGGAH_MATCH_IP_LIMIT;
  delete process.env.DAGGAH_CLAN_GET_GLOBAL_LIMIT;
});

describe('save-code item hardening', () => {
  it('clamps icon / level / stats / set from imported items', () => {
    const evil = {
      id: 'x',
      slot: 'chest',
      rarity: 'epic',
      gearLevel: '<img onerror=alert(1)>',
      name: 'Evil',
      icon: '"><script>alert(1)</script>',
      setId: '"><b>',
      stats: { atk: 5, hp: '<i>', bogus: 9 },
    } as unknown as Item;
    const clean = sanitizeItem(evil);
    expect(clean.icon).toBe('a');
    expect(clean.gearLevel).toBe(1);
    expect(clean.setId).toBeUndefined();
    expect(clean.stats).toEqual({ atk: 5 });
    expect(itemIcon(clean)).not.toMatch(/[<>"]/);
    expect(itemIcon({ ...clean, icon: '"><x' as never })).toMatch(/gear-a\//);
  });
});

describe('save endpoint abuse limits', () => {
  it('ignores account codes passed in the URL', async () => {
    const res = await saveGet(
      new Request(`http://localhost/api/daggah-save?accountCode=${generateAccountCode()}`),
    );
    expect(res.status).toBe(401);
  });

  it('rate-limits writes per owner', async () => {
    const id = await guest();
    for (let i = 0; i < 60; i++) expect((await putGuest(id)).status).toBe(204);
    expect((await putGuest(id)).status).toBe(429);
  });

  it('rate-limits save reads per owner', async () => {
    const id = await guest();
    expect((await putGuest(id)).status).toBe(204);
    for (let i = 0; i < 60; i++) expect((await getGuest(id)).status).toBe(200);
    const limited = await getGuest(id);
    expect(limited.status).toBe(429);
    expect(((await limited.json()) as { error: string }).error).toBe('rate_limited');
    const other = await guest('8.8.8.8');
    expect((await putGuest(other, '8.8.8.8')).status).toBe(204);
    expect((await getGuest(other)).status).toBe(200);
  });

  it('stops one IP from spending a fresh read budget on every guest code', async () => {
    process.env.DAGGAH_SAVE_READ_IP_LIMIT = '4';
    const codes: string[] = [];
    for (let i = 0; i < 3; i++) {
      const code = generateAccountCode();
      codes.push(code);
      await upsertSave(`ac:${await hashAccountCode(code)}`, JSON.stringify(save), 3);
    }
    const read = (code: string, xff: string) =>
      saveGet(
        new Request('http://localhost/api/daggah-save', {
          headers: { 'x-daggah-account-code': code, 'x-forwarded-for': xff },
        }),
      );
    expect((await read(codes[0]!, '1.1.1.1')).status).toBe(200);
    expect((await read(codes[1]!, '1.1.1.1')).status).toBe(200);
    expect((await read(codes[2]!, '1.1.1.1')).status).toBe(200);
    expect((await read(codes[0]!, '1.1.1.1')).status).toBe(200);
    const blocked = await read(codes[1]!, '1.1.1.1');
    expect(blocked.status).toBe(429);
    expect((await read(codes[2]!, '2.2.2.2')).status).toBe(200);
  });

  it('applies a global ceiling on save reads across IPs', async () => {
    process.env.DAGGAH_SAVE_READ_GLOBAL_LIMIT = '3';
    const code = generateAccountCode();
    await upsertSave(`ac:${await hashAccountCode(code)}`, JSON.stringify(save), 3);
    const read = (xff: string) =>
      saveGet(
        new Request('http://localhost/api/daggah-save', {
          headers: { 'x-daggah-account-code': code, 'x-forwarded-for': xff },
        }),
      );
    expect((await read('10.0.0.1')).status).toBe(200);
    expect((await read('10.0.0.2')).status).toBe(200);
    expect((await read('10.0.0.3')).status).toBe(200);
    expect((await read('10.0.0.4')).status).toBe(429);
  });

  it('rejects oversized guest saves but not their size-compliant neighbours', async () => {
    const id = await guest('4.4.4.4');
    const big = await putGuest(id, '4.4.4.4', { ...save, filler: 'x'.repeat(100_000) });
    expect(big.status).toBe(400);
    expect((await putGuest(id, '4.4.4.4')).status).toBe(204);
  });

  it('throttles guest account creation per IP and globally', async () => {
    for (let i = 0; i < 3; i++) expect((await issue('3.3.3.3')).status).toBe(200);
    expect((await issue('3.3.3.3')).status).toBe(429);
    expect((await issue('3.3.3.4')).status).toBe(200);
  });

  it('rejects a client-minted guest code and requires the issued secret', async () => {
    const minted = generateAccountCode();
    const put = await savePut(
      new Request('http://localhost/api/daggah-save', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          'x-daggah-account-code': minted,
          'x-forwarded-for': '6.1.1.1',
        },
        body: JSON.stringify(save),
      }),
    );
    expect(put.status).toBe(401);
    const rows = await sql<{ n: number | string }>(`select count(*) as n from saves`);
    expect(Number(rows[0]?.n ?? 0)).toBe(0);

    const id = await guest('6.1.1.2');
    expect(id.accountCode.split('.')[1]!.length).toBeGreaterThanOrEqual(32);
    expect(id.guestSecret.length).toBeGreaterThanOrEqual(43);
    expect(parseAccountLink(`${id.accountCode}~${id.guestSecret}`)?.secret).toBe(id.guestSecret);

    expect((await getGuest({ accountCode: id.accountCode }, '6.1.1.3')).status).toBe(401);
    expect(
      (await getGuest({ accountCode: id.accountCode, guestSecret: 'not-the-secret-not-the-secret-xx' }, '6.1.1.4'))
        .status,
    ).toBe(401);
    expect((await putGuest(id, '6.1.1.2')).status).toBe(204);
    expect((await getGuest(id, '6.1.1.2')).status).toBe(200);
    expect((await getGuest({ accountCode: id.accountCode }, '6.1.1.5')).status).toBe(401);
  });

  it('keeps a legacy guest save usable without a secret', async () => {
    const code = generateAccountCode();
    await upsertSave(`ac:${await hashAccountCode(code)}`, JSON.stringify(save), 3);
    expect((await getGuest({ accountCode: code }, '6.2.2.2')).status).toBe(200);
    const put = await savePut(
      new Request('http://localhost/api/daggah-save', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          'x-daggah-account-code': code,
          'x-forwarded-for': '6.2.2.2',
        },
        body: JSON.stringify({ ...save, savedAt: save.savedAt + 10 }),
      }),
    );
    expect(put.status).toBe(204);
  });

  it('binds a secret onto a legacy guest only after the client stores one', async () => {
    const code = generateAccountCode();
    await upsertSave(`ac:${await hashAccountCode(code)}`, JSON.stringify(save), 3);
    const secret = `${'b'.repeat(32)}-_boundSecret01`;
    const bind = await saveGet(
      new Request('http://localhost/api/daggah-save', {
        headers: {
          'x-daggah-account-code': code,
          'x-daggah-guest-secret': secret,
          'x-daggah-bind-guest-secret': '1',
          'x-forwarded-for': '6.3.3.3',
        },
      }),
    );
    expect(bind.status).toBe(200);
    expect(((await bind.json()) as { guestSecretBound?: boolean }).guestSecretBound).toBe(true);
    expect((await getGuest({ accountCode: code }, '6.3.3.4')).status).toBe(401);
    expect((await getGuest({ accountCode: code, guestSecret: secret }, '6.3.3.5')).status).toBe(200);
  });

  it('caps issued guest identities at the save-table ceiling', async () => {
    process.env.DAGGAH_MAX_ACCOUNT_CODE_SAVES = '1';
    expect((await issue('7.1.1.1')).status).toBe(200);
    const full = await issue('7.1.1.2');
    expect(full.status).toBe(503);
    expect(((await full.json()) as { error: string }).error).toBe('guest_saves_full');
  });
});

describe('auth abuse limits', () => {
  it('throttles auth by IP before the password check', async () => {
    process.env.DAGGAH_AUTH_IP_LIMIT = '3';
    const attempt = (xff: string) =>
      auth({ action: 'login', username: 'nobody', password: 'whatever12' }, xff);
    expect((await attempt('4.4.4.4')).status).toBe(401);
    expect((await attempt('4.4.4.4')).status).toBe(401);
    expect((await attempt('4.4.4.4')).status).toBe(401);
    expect((await attempt('4.4.4.4')).status).toBe(429);
    expect((await attempt('4.4.4.5')).status).toBe(401);
  });

  it('throttles auth globally across IPs', async () => {
    process.env.DAGGAH_AUTH_GLOBAL_LIMIT = '2';
    const attempt = (xff: string) =>
      authGet(
        new Request('http://localhost/api/daggah-auth', {
          headers: { 'x-forwarded-for': xff },
        }),
      );
    expect((await attempt('5.5.0.1')).status).toBe(401);
    expect((await attempt('5.5.0.2')).status).toBe(401);
    expect((await attempt('5.5.0.3')).status).toBe(429);
  });

  it('throttles matchmaking by IP before session lookup', async () => {
    process.env.DAGGAH_MATCH_IP_LIMIT = '2';
    const post = (xff: string) =>
      matchPost(
        new Request('http://local/api/daggah-match', {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...csrfTestHeaders(), 'x-forwarded-for': xff },
          body: '{}',
        }),
      );
    expect((await post('6.6.0.1')).status).toBe(401);
    expect((await post('6.6.0.1')).status).toBe(401);
    expect((await post('6.6.0.1')).status).toBe(429);
    expect((await post('6.6.0.2')).status).toBe(401);
  });

  it('applies a global ceiling on public clan lookups', async () => {
    process.env.DAGGAH_CLAN_GET_GLOBAL_LIMIT = '2';
    const get = (xff: string) =>
      clanGet(
        new Request('http://local/api/daggah-clan?code=ABCD', {
          headers: { 'x-forwarded-for': xff },
        }),
      );
    expect((await get('7.7.0.1')).status).toBe(404);
    expect((await get('7.7.0.2')).status).toBe(404);
    expect((await get('7.7.0.3')).status).toBe(429);
  });

  it('does not trust client-supplied left-hand X-Forwarded-For hops', async () => {
    for (let i = 0; i < 3; i++) {
      const res = await auth(
        { action: 'register', username: `user_${i}`, password: 'long-enough-1' },
        `10.0.0.${i}, 1.2.3.4`,
      );
      expect(res.status).toBe(200);
    }
    const blocked = await auth(
      { action: 'register', username: 'user_x', password: 'long-enough-1' },
      '10.0.0.99, 1.2.3.4',
    );
    expect(blocked.status).toBe(429);
  });

  it('locks a username only for the failing IP, not for the real owner elsewhere', async () => {
    await auth({ action: 'register', username: 'victim', password: 'right-pass-1' }, '5.5.5.5');
    for (let i = 0; i < 8; i++) {
      const res = await auth(
        { action: 'login', username: 'victim', password: 'wrong-pass' },
        '7.7.7.7',
      );
      expect(res.status).toBe(401);
    }
    const attacker = await auth(
      { action: 'login', username: 'victim', password: 'wrong-pass' },
      '7.7.7.7',
    );
    expect(attacker.status).toBe(429);
    const owner = await auth(
      { action: 'login', username: 'victim', password: 'right-pass-1' },
      '6.6.6.6',
    );
    expect(owner.status).toBe(200);
  });

  it('keeps only the newest sessions per account', async () => {
    await auth({ action: 'register', username: 'sessionly', password: 'right-pass-1' }, '1.0.0.1');
    for (let i = 0; i < 12; i++) {
      const res = await auth(
        { action: 'login', username: 'sessionly', password: 'right-pass-1' },
        `1.0.1.${i}`,
      );
      expect(res.status).toBe(200);
    }
    const rows = await sql<{ n: number | string }>(
      `select count(*) as n from sessions s join users u on u.id = s.user_id where u.username = 'sessionly'`,
    );
    expect(Number(rows[0]?.n)).toBe(10);
  });

  it('answers a duplicate registration generically and unknown logins identically', async () => {
    await auth({ action: 'register', username: 'taken_one', password: 'right-pass-1' }, '1.1.1.1');
    const dup = await auth(
      { action: 'register', username: 'taken_one', password: 'other-pass-1' },
      '2.2.2.2',
    );
    expect(dup.status).toBe(409);
    expect(((await dup.json()) as { error: string }).error).toBe('registration_failed');

    const unknown = await auth({ action: 'login', username: 'nobody_here', password: 'x-pass-123' }, '3.3.3.3');
    const wrong = await auth({ action: 'login', username: 'taken_one', password: 'x-pass-123' }, '3.3.3.4');
    expect(unknown.status).toBe(401);
    expect(await unknown.json()).toEqual(await wrong.json());
  });

  it('rate-limits login per IP without a shared global bucket starving other clients', async () => {
    await auth({ action: 'register', username: 'shared', password: 'right-pass-1' }, '9.0.0.1');
    for (let i = 0; i < 15; i++) {
      const res = await auth(
        { action: 'login', username: 'shared', password: 'right-pass-1' },
        '9.0.0.2',
      );
      expect(res.status).toBe(200);
    }
    expect(
      (await auth({ action: 'login', username: 'shared', password: 'right-pass-1' }, '9.0.0.2')).status,
    ).toBe(429);
    // A different client still has its own budget.
    expect(
      (await auth({ action: 'login', username: 'shared', password: 'right-pass-1' }, '9.0.0.3')).status,
    ).toBe(200);
  });

  it('reclaims abandoned accounts when at the env-configured user cap', async () => {
    process.env.DAGGAH_MAX_USERS = '2';
    process.env.DAGGAH_INACTIVE_USER_DAYS = '30';
    expect((await auth({ action: 'register', username: 'keep_me', password: 'right-pass-1' }, '2.0.0.1')).status).toBe(
      200,
    );
    expect((await auth({ action: 'register', username: 'stale_one', password: 'right-pass-1' }, '2.0.0.2')).status).toBe(
      200,
    );
    await sql(`delete from sessions`);
    await sql(`update users set updated_at = now() - interval '60 days' where username = 'stale_one'`);
    // keep_me stays recent so reclaim prefers stale_one only.
    await sql(`update users set updated_at = now() where username = 'keep_me'`);
    const next = await auth({ action: 'register', username: 'fresh_one', password: 'right-pass-1' }, '2.0.0.3');
    expect(next.status).toBe(200);
    const names = await sql<{ username: string }>(`select username from users order by username`);
    expect(names.map((r) => r.username)).toEqual(['fresh_one', 'keep_me']);
  });

  it('rejects oversized auth bodies while reading (not after)', async () => {
    const res = await authPost(
      new Request('http://localhost/api/daggah-auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...csrfTestHeaders(), 'x-forwarded-for': '4.0.0.1' },
        body: 'x'.repeat(20_000),
      }),
    );
    expect(res.status).toBe(413);
  });

  it('rate-limits change-password via Postgres (not an in-memory stub)', async () => {
    const reg = await auth(
      { action: 'register', username: 'pw_change', password: 'right-pass-1' },
      '5.0.0.1',
    );
    expect(reg.status).toBe(200);
    const { token } = (await reg.json()) as { token: string };

    const change = (password: string) =>
      authPost(
        new Request('http://localhost/api/daggah-auth', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...csrfTestHeaders(),
            'x-daggah-session': token,
            'x-forwarded-for': '5.0.0.1',
          },
          body: JSON.stringify({
            action: 'change-password',
            currentPassword: password,
            newPassword: 'right-pass-2',
          }),
        }),
      );

    for (let i = 0; i < 10; i++) {
      // Wrong current password still counts against the budget.
      expect((await change('wrong-pass-1')).status).toBe(401);
    }
    expect((await change('wrong-pass-1')).status).toBe(429);
  });
});

describe('readJsonBody size ceiling', () => {
  it('throws too_large once streamed bytes exceed the limit', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"a":"'));
        controller.enqueue(new TextEncoder().encode('y'.repeat(100)));
        controller.enqueue(new TextEncoder().encode('"}'));
        controller.close();
      },
    });
    const request = new Request('http://localhost/', {
      method: 'POST',
      body: stream,
      // Node requires duplex when the body is a stream.
      duplex: 'half',
    } as RequestInit);
    await expect(readJsonBody(request, 50)).rejects.toThrow('too_large');
  });

  it('parses a body that stays under the limit', async () => {
    const request = new Request('http://localhost/', {
      method: 'POST',
      body: JSON.stringify({ ok: true }),
    });
    await expect(readJsonBody(request, 1_000)).resolves.toEqual({ ok: true });
  });
});

describe('identity simulated fallback', () => {
  it('does not treat a missing header as a simulated admin when CURSOR_APP_ID is set', async () => {
    const identity = await getIdentity(new Request('http://localhost/'));
    expect(identity.verified).toBe(false);
    if (!identity.verified) expect(identity.reason).toBe('missing_header');
  });

  it('does not use the simulated admin under NODE_ENV=production', async () => {
    const prevApp = process.env.CURSOR_APP_ID;
    const prevNode = process.env.NODE_ENV;
    delete process.env.CURSOR_APP_ID;
    process.env.NODE_ENV = 'production';
    try {
      const identity = await getIdentity(new Request('http://localhost/'));
      expect(identity.verified).toBe(false);
      if (!identity.verified) expect(identity.reason).toBe('missing_header');
    } finally {
      if (prevApp === undefined) delete process.env.CURSOR_APP_ID;
      else process.env.CURSOR_APP_ID = prevApp;
      process.env.NODE_ENV = prevNode;
    }
  });
});
