/** Run-average combat DPS for the HUD readout under the quest FAB. */

/** Hold 0.0 until this much run fight time has elapsed (avoids start jitter). */
export const HUD_DPS_HOLD_S = 1;
/** Light blend toward the true average so the pip stays calm. */
export const HUD_DPS_SMOOTH = 0.35;

/** @deprecated Rolling window removed; kept so old imports fail loudly in search. */
export const HUD_DPS_WINDOW_S = HUD_DPS_HOLD_S;

export interface HudDpsView {
  /** One-decimal string, e.g. "23.1". */
  text: string;
  /** True while actively measuring combat damage past the hold. */
  live: boolean;
  value: number;
}

export interface HudDpsTracker {
  reset(): void;
  /**
   * @param t Run fight elapsed seconds (pauses between waves; not wall clock).
   * @param cumulative Hero damage dealt so far this run.
   * @param active True while the player is inside a live run (including walks).
   * @param encounterId Stable id for the current run/match; change resets.
   */
  sample(t: number, cumulative: number, active: boolean, encounterId?: string | number): HudDpsView;
}

export function formatHudDps(n: number): string {
  return (Math.round(Math.max(0, n) * 10) / 10).toFixed(1);
}

/**
 * Average DPS for the current run: total damage / elapsed fight time.
 * Resets when `encounterId` changes or the run ends.
 *
 * Choice: snap to **0.0** when a new run/match starts (and when leaving it), then
 * hold 0.0 until {@link HUD_DPS_HOLD_S} so the first second does not spike.
 * Wave transitions keep the same id so the average keeps accumulating.
 * After that, ease toward the true average.
 */
export function createHudDpsTracker(opts?: {
  holdSec?: number;
  smooth?: number;
}): HudDpsTracker {
  const holdSec = opts?.holdSec ?? HUD_DPS_HOLD_S;
  const smooth = opts?.smooth ?? HUD_DPS_SMOOTH;
  let display = 0;
  let encounterKey: string | number | null = null;

  const view = (live: boolean): HudDpsView => ({
    text: formatHudDps(display),
    live,
    value: display,
  });

  const clear = () => {
    display = 0;
    encounterKey = null;
  };

  return {
    reset() {
      clear();
    },
    sample(t, cumulative, active, encounterId) {
      if (!active) {
        clear();
        return view(false);
      }

      const key = encounterId ?? 'active';
      if (encounterKey !== key) {
        encounterKey = key;
        display = 0;
      }

      const elapsed = Math.max(0, t);
      const dmg = Math.max(0, cumulative);
      if (elapsed < holdSec || elapsed <= 0) {
        // Hold calm 0.0 through the first second of the run.
        display = 0;
        return view(false);
      }

      const avg = dmg / elapsed;
      display += (avg - display) * smooth;
      if (display < 0.05 && avg < 0.05) display = 0;
      return view(display >= 0.05);
    },
  };
}
