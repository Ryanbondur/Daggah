import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { forgetRecordedSeasonForTests, GET as seasonGet } from '../../api/_lib/seasonApi';
import { globalSeasonAt, seasonDayNumber, seasonWholeDaysLeft } from '../game/seasonClock';
import { captureSqlForTests, capturedSqlTexts, sql } from './db';
import { resetPgliteForTests } from './dbPglite';

describe('GET /api/daggah-season', () => {
  beforeEach(() => {
    resetPgliteForTests();
  });

  it('matches the client clock and records the window', async () => {
    const res = await seasonGet();
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      seasonId: number;
      startedAt: number;
      endsAt: number;
      serverNow: number;
      day: number;
      daysLeft: number;
      source: string;
    };
    const window = globalSeasonAt(body.serverNow);
    expect(body.source).toBe('server');
    expect(body.seasonId).toBe(window.seasonId);
    expect(body.startedAt).toBe(window.startedAt);
    expect(body.endsAt).toBe(window.endsAt);
    expect(body.day).toBe(seasonDayNumber(body.serverNow));
    expect(body.daysLeft).toBe(seasonWholeDaysLeft(body.serverNow));

    const rows = await sql<{ season_id: number | string; started_at: number | string }>(
      `select season_id, started_at from season_clock where id = 1`,
    );
    expect(Number(rows[0]?.season_id)).toBe(window.seasonId);
    expect(Number(rows[0]?.started_at)).toBe(window.startedAt);
    expect(body).not.toHaveProperty('lengthMs');
    expect(body).not.toHaveProperty('epochMs');
    expect(body).not.toHaveProperty('remainingMs');
  });

  it('does not rewrite the stored window on a later read', async () => {
    await seasonGet();
    const first = await sql<{ updated_at: string | Date }>(
      `select updated_at from season_clock where id = 1`,
    );
    forgetRecordedSeasonForTests();
    const again = await seasonGet();
    expect(again.status).toBe(200);
    const second = await sql<{ updated_at: string | Date }>(
      `select updated_at from season_clock where id = 1`,
    );
    expect(new Date(second[0]!.updated_at).toISOString()).toBe(
      new Date(first[0]!.updated_at).toISOString(),
    );

    captureSqlForTests(true);
    const cached = await seasonGet();
    const texts = capturedSqlTexts();
    captureSqlForTests(false);
    expect(cached.status).toBe(200);
    expect(texts.some((q) => q.includes('season_clock'))).toBe(false);
  });

  it('rate-limits season reads per IP and globally before they pile onto the clock write', async () => {
    process.env.DAGGAH_SEASON_IP_LIMIT = '2';
    process.env.DAGGAH_SEASON_GLOBAL_LIMIT = '3';
    const get = (xff: string) =>
      seasonGet(
        new Request('http://localhost/api/daggah-season', {
          headers: { 'x-forwarded-for': xff },
        }),
      );
    expect((await get('1.2.3.4')).status).toBe(200);
    expect((await get('1.2.3.4')).status).toBe(200);
    expect((await get('1.2.3.4')).status).toBe(429);
    expect((await get('1.2.3.5')).status).toBe(200);
    expect((await get('1.2.3.6')).status).toBe(429);
  });
});

afterEach(() => {
  delete process.env.DAGGAH_SEASON_IP_LIMIT;
  delete process.env.DAGGAH_SEASON_GLOBAL_LIMIT;
});
