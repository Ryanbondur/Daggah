/**
 * Global season clock.
 * GET /api/daggah-season
 *
 * Public, no auth. The body is `globalSeasonAt(serverNow)` — the same function
 * guests and offline clients run locally. When Postgres is up, the window is
 * also upserted into season_clock so the database records the live season.
 */
import { globalSeasonAt, seasonDayNumber, seasonWholeDaysLeft } from '../../src/game/seasonClock';
import { isDatabaseUnavailable, localDbEpoch, sql } from './db';
import { TEN_MINUTES_MS, envLimit, guardIpAndGlobal } from './traffic';

const NO_STORE = { 'cache-control': 'private, no-store' } as const;

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: NO_STORE });
}

export function seasonPayload(now = Date.now()) {
  const window = globalSeasonAt(now);
  // lengthMs, epochMs, and remainingMs are derived from serverNow by the same
  // clock the client already runs. They are not part of the response.
  return {
    seasonId: window.seasonId,
    startedAt: window.startedAt,
    endsAt: window.endsAt,
    serverNow: now,
    day: seasonDayNumber(now),
    daysLeft: seasonWholeDaysLeft(now),
    source: 'server' as const,
  };
}

let recordedSeason: { epoch: number; key: string } | undefined;

/** Test hook. Production resets with the process, or when the local DB epoch changes. */
export function forgetRecordedSeasonForTests(): void {
  recordedSeason = undefined;
}

function seasonWindowKey(now: number): string {
  const window = globalSeasonAt(now);
  return `${window.epochMs}|${window.lengthMs}|${window.seasonId}|${window.startedAt}|${window.endsAt}`;
}

async function recordSeasonClock(now = Date.now()): Promise<void> {
  const window = globalSeasonAt(now);
  const key = seasonWindowKey(now);
  const epoch = localDbEpoch();
  if (recordedSeason?.epoch === epoch && recordedSeason.key === key) return;
  // The WHERE clause skips the row update when this window is already stored,
  // so a cold isolate does not write a new tuple on every boot.
  await sql(
    `insert into season_clock
       (id, epoch_ms, length_ms, season_id, started_at, ends_at, updated_at)
     values (1, $1, $2, $3, $4, $5, now())
     on conflict (id) do update set
       epoch_ms = excluded.epoch_ms,
       length_ms = excluded.length_ms,
       season_id = excluded.season_id,
       started_at = excluded.started_at,
       ends_at = excluded.ends_at,
       updated_at = now()
     where season_clock.epoch_ms is distinct from excluded.epoch_ms
        or season_clock.length_ms is distinct from excluded.length_ms
        or season_clock.season_id is distinct from excluded.season_id
        or season_clock.started_at is distinct from excluded.started_at
        or season_clock.ends_at is distinct from excluded.ends_at`,
    [window.epochMs, window.lengthMs, window.seasonId, window.startedAt, window.endsAt],
  );
  recordedSeason = { epoch, key };
}

function rateLimited(retryAfterSec: number): Response {
  return Response.json(
    { error: 'rate_limited', retryAfterSec },
    {
      status: 429,
      headers: { 'cache-control': 'private, no-store', 'retry-after': String(retryAfterSec) },
    },
  );
}

export async function GET(request?: Request): Promise<Response> {
  const now = Date.now();
  if (request) {
    try {
      const guard = await guardIpAndGlobal(
        request,
        'season:get',
        envLimit('DAGGAH_SEASON_IP_LIMIT', 60),
        envLimit('DAGGAH_SEASON_GLOBAL_LIMIT', 20_000),
        TEN_MINUTES_MS,
      );
      if (!guard.ok) return rateLimited(guard.retryAfterSec);
    } catch (error) {
      if (!isDatabaseUnavailable(error)) {
        console.error(
          'season rate limit failed',
          error instanceof Error ? error.message : 'unknown',
        );
      }
    }
  }
  try {
    await recordSeasonClock(now);
  } catch (error) {
    if (!isDatabaseUnavailable(error)) {
      console.error('season_clock upsert failed', error instanceof Error ? error.message : 'unknown');
    }
  }
  return json(seasonPayload(now));
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: { ...NO_STORE, allow: 'GET, OPTIONS' },
  });
}
