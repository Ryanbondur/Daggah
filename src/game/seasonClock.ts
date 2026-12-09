/**
 * One global 30-day season clock.
 *
 * Anchor: 2026-12-01T00:00:00.000Z (season 1, day 1).
 * Season N starts at epoch + (N-1) * 30 days and ends 30 days later.
 * Every client and the API use this function, so a guest offline and a
 * signed-in player online describe the same season at the same instant.
 *
 * Calendar months would differ: December 2026 is 31 days, so a month
 * boundary would land a day later than this 30-day cycle, and February
 * would be shorter than 30. Ryan asked for 30-day cycles ("30 days left").
 */

export const GLOBAL_SEASON_EPOCH_MS = Date.UTC(2026, 11, 1, 0, 0, 0);
export const SEASON_LENGTH_DAYS = 30;
export const SEASON_DAY_MS = 86_400_000;
export const GLOBAL_SEASON_LENGTH_MS = SEASON_LENGTH_DAYS * SEASON_DAY_MS;

export interface GlobalSeasonWindow {
  /** 1-based. Season 1 starts at {@link GLOBAL_SEASON_EPOCH_MS}. */
  seasonId: number;
  startedAt: number;
  endsAt: number;
  lengthMs: number;
  epochMs: number;
}

/** Season window that contains `now`. Instants before the anchor are season 1. */
export function globalSeasonAt(now = Date.now()): GlobalSeasonWindow {
  const t = Number.isFinite(now) ? now : Date.now();
  const elapsed = t - GLOBAL_SEASON_EPOCH_MS;
  const index = elapsed < 0 ? 0 : Math.floor(elapsed / GLOBAL_SEASON_LENGTH_MS);
  const startedAt = GLOBAL_SEASON_EPOCH_MS + index * GLOBAL_SEASON_LENGTH_MS;
  return {
    seasonId: index + 1,
    startedAt,
    endsAt: startedAt + GLOBAL_SEASON_LENGTH_MS,
    lengthMs: GLOBAL_SEASON_LENGTH_MS,
    epochMs: GLOBAL_SEASON_EPOCH_MS,
  };
}

/** Day 1..30 inside the global season that contains `now`. */
export function seasonDayNumber(now = Date.now()): number {
  const window = globalSeasonAt(now);
  if (now < window.startedAt) return 1;
  const elapsed = now - window.startedAt;
  return Math.min(SEASON_LENGTH_DAYS, Math.floor(elapsed / SEASON_DAY_MS) + 1);
}

/** Milliseconds until the current global season ends. */
export function seasonRemainingMsAt(now = Date.now()): number {
  const window = globalSeasonAt(now);
  return Math.max(0, window.endsAt - now);
}

/**
 * Whole days still left in the season (floor).
 * Login at the start instant → 30. Login exactly 7 days later → 23.
 */
export function seasonWholeDaysLeft(now = Date.now()): number {
  return Math.floor(seasonRemainingMsAt(now) / SEASON_DAY_MS);
}
