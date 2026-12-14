import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { POST as authPost } from '../../api/_lib/authApi';
import { POST as matchPost } from '../../api/_lib/matchApi';
import { GET as saveGet, POST as savePost, PUT as savePut } from '../../api/_lib/saveApi';
import {
  APP_HOST,
  assertCsrf,
  csrfRequestHeaders,
  isAllowedOrigin,
  sameSiteCookieAttributes,
} from '../../api/_lib/csrf';
import { resetRateLimitsForTests } from './auth';
import { csrfTestHeaders } from './csrfTest';
import { resetPgliteForTests } from './dbPglite';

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
  delete process.env.DAGGAH_ALLOWED_ORIGINS;
});

describe('assertCsrf', () => {
  it('allows GET without the CSRF header', () => {
    const req = new Request('http://localhost/api/daggah-save', { method: 'GET' });
    expect(assertCsrf(req)).toBeNull();
  });

  it('rejects POST without the CSRF header', async () => {
    const req = new Request('http://localhost/api/daggah-auth', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost' },
      body: '{}',
    });
    const res = assertCsrf(req);
    expect(res).toBeInstanceOf(Response);
    expect(res!.status).toBe(403);
    const body = (await res!.json()) as { error: string; reason: string; hint: string };
    expect(body.error).toBe('csrf');
    expect(body.reason).toBe('missing_header');
    expect(body.hint).toContain('x-daggah-csrf');
  });

  it('rejects cross-site Sec-Fetch-Site even with the CSRF header', async () => {
    const req = new Request('http://localhost/api/daggah-save', {
      method: 'POST',
      headers: {
        ...csrfRequestHeaders(),
        origin: 'https://evil.example',
        'sec-fetch-site': 'cross-site',
      },
      body: '{}',
    });
    const res = assertCsrf(req);
    expect(res!.status).toBe(403);
    expect(((await res!.json()) as { reason: string }).reason).toBe('cross_site');
  });

  it('rejects a foreign Origin', async () => {
    const req = new Request('http://localhost/api/daggah-save', {
      method: 'PUT',
      headers: {
        ...csrfRequestHeaders(),
        origin: 'https://evil.example',
        'sec-fetch-site': 'same-origin',
      },
      body: '{}',
    });
    const res = assertCsrf(req);
    expect(res!.status).toBe(403);
    expect(((await res!.json()) as { reason: string }).reason).toBe('bad_origin');
  });

  it('allows same-origin Origin + Sec-Fetch-Site', () => {
    const req = new Request('http://localhost/api/daggah-auth', {
      method: 'POST',
      headers: csrfTestHeaders(),
      body: '{}',
    });
    expect(assertCsrf(req)).toBeNull();
  });

  it('allows the published app host Origin against that host', () => {
    const req = new Request(`https://${APP_HOST}/api/daggah-auth`, {
      method: 'POST',
      headers: csrfTestHeaders({}, { origin: `https://${APP_HOST}`, site: 'same-origin' }),
      body: '{}',
    });
    expect(assertCsrf(req)).toBeNull();
  });

  it('allows the app host Origin listed even when Host differs (preview → prod)', () => {
    const req = new Request('http://localhost/api/daggah-auth', {
      method: 'POST',
      headers: csrfTestHeaders({}, { origin: `https://${APP_HOST}`, site: 'same-site' }),
      body: '{}',
    });
    expect(assertCsrf(req)).toBeNull();
    expect(isAllowedOrigin(`https://${APP_HOST}`, req)).toBe(true);
  });
});

describe('sameSiteCookieAttributes', () => {
  it('emits Strict Secure HttpOnly cookies', () => {
    expect(sameSiteCookieAttributes({ name: 'demo', value: 'x', maxAgeSec: 60 })).toBe(
      'demo=x; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=60',
    );
  });
});

describe('API CSRF integration', () => {
  it('rejects cross-origin guest issue POST', async () => {
    const res = await savePost(
      new Request('http://localhost/api/daggah-save', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(
            { 'x-forwarded-for': '8.8.8.8' },
            { origin: 'https://evil.example', site: 'cross-site' },
          ),
        },
        body: '{}',
      }),
    );
    expect(res.status).toBe(403);
    expect((await res.json()) as { error: string }).toMatchObject({ error: 'csrf' });
  });

  it('accepts same-origin guest issue + save round-trip', async () => {
    const issue = await savePost(
      new Request('http://localhost/api/daggah-save', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders({ 'x-forwarded-for': '8.8.1.1' }),
        },
        body: '{}',
      }),
    );
    expect(issue.status).toBe(200);
    const id = (await issue.json()) as { accountCode: string; guestSecret: string };
    expect(id.accountCode).toMatch(/^DGAC\./);
    expect(id.guestSecret.length).toBeGreaterThan(16);

    const put = await savePut(
      new Request('http://localhost/api/daggah-save', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          'x-daggah-account-code': id.accountCode,
          'x-daggah-guest-secret': id.guestSecret,
          ...csrfTestHeaders({ 'x-forwarded-for': '8.8.1.1' }),
        },
        body: JSON.stringify({ version: 3, heroClass: 'Warrior', savedAt: 1 }),
      }),
    );
    expect(put.status).toBe(204);

    const get = await saveGet(
      new Request('http://localhost/api/daggah-save', {
        headers: {
          'x-daggah-account-code': id.accountCode,
          'x-daggah-guest-secret': id.guestSecret,
          'x-forwarded-for': '8.8.1.1',
        },
      }),
    );
    expect(get.status).toBe(200);
  });

  it('accepts same-origin register + login', async () => {
    const reg = await authPost(
      new Request('http://localhost/api/daggah-auth', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders({ 'x-forwarded-for': '1.2.3.4' }),
        },
        body: JSON.stringify({
          action: 'register',
          username: 'csrf_user',
          password: 'right-pass-99',
        }),
      }),
    );
    expect(reg.status).toBe(200);
    const body = (await reg.json()) as { token: string; username: string };
    expect(body.token.length).toBeGreaterThan(16);
    expect(body.username).toBe('csrf_user');

    const login = await authPost(
      new Request('http://localhost/api/daggah-auth', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders({ 'x-forwarded-for': '1.2.3.5' }),
        },
        body: JSON.stringify({
          action: 'login',
          username: 'csrf_user',
          password: 'right-pass-99',
        }),
      }),
    );
    expect(login.status).toBe(200);
  });

  it('rejects match POST missing CSRF header before auth', async () => {
    const res = await matchPost(
      new Request('http://localhost/api/daggah-match', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost',
          'sec-fetch-site': 'same-origin',
        },
        body: JSON.stringify({ action: 'poll' }),
      }),
    );
    expect(res.status).toBe(403);
    expect(((await res.json()) as { reason: string }).reason).toBe('missing_header');
  });
});
