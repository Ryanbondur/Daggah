/**
 * Online clients prefer the server's clock so two devices with skewed
 * local clocks still share one countdown. Guests and offline play use the
 * same pure function in seasonClock.ts — the server payload is that
 * function evaluated at server time, so they agree when clocks agree.
 */
import { globalSeasonAt, type GlobalSeasonWindow } from './seasonClock';

export const SEASON_API_PATH = '/api/daggah-season';

let skewMs = 0;

/** Wall clock used for the season. Includes server skew after a successful fetch. */
export function seasonNow(): number {
  return Date.now() + skewMs;
}

export function currentGlobalSeason(now = seasonNow()): GlobalSeasonWindow {
  return globalSeasonAt(now);
}

export function seasonClockSkewMs(): number {
  return skewMs;
}

/** Test hook. */
export function resetSeasonClockSkew(): void {
  skewMs = 0;
}

/**
 * Fetch the server window and adopt its clock when it matches the shared formula.
 * Returns false when offline, guest with no network, or the payload disagrees.
 */
export async function refreshSeasonClock(fetchFn: typeof fetch = fetch): Promise<boolean> {
  try {
    const res = await fetchFn(SEASON_API_PATH, { credentials: 'same-origin' });
    if (!res.ok) return false;
    const body = (await res.json()) as {
      serverNow?: unknown;
      seasonId?: unknown;
      startedAt?: unknown;
      endsAt?: unknown;
    };
    if (typeof body.serverNow !== 'number' || !Number.isFinite(body.serverNow)) return false;
    const expect = globalSeasonAt(body.serverNow);
    if (body.seasonId !== expect.seasonId || body.startedAt !== expect.startedAt || body.endsAt !== expect.endsAt) {
      return false;
    }
    skewMs = body.serverNow - Date.now();
    return true;
  } catch {
    return false;
  }
}
