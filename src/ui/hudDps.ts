/** Rolling combat DPS for the in-game HUD readout under the quest FAB. */

export const HUD_DPS_WINDOW_S = 4;
/** EMA blend toward the window rate (higher = snappier, lower = calmer). */
export const HUD_DPS_SMOOTH = 0.28;

export interface HudDpsView {
  /** One-decimal string, e.g. "23.1". */
  text: string;
  /** True while actively measuring combat damage. */
  live: boolean;
  value: number;
}

export interface HudDpsTracker {
  reset(): void;
  /**
   * @param t Sim/battle time in seconds (not wall clock).
   * @param cumulative Hero damage dealt so far this fight (includes clean-cast, excludes ally).
   * @param active True while the player is in a live fight.
   */
  sample(t: number, cumulative: number, active: boolean): HudDpsView;
}

export function formatHudDps(n: number): string {
  return (Math.round(Math.max(0, n) * 10) / 10).toFixed(1);
}

/**
 * Short rolling-window DPS with light smoothing so the HUD number does not flicker.
 * Idle / out of combat decays to a calm "0.0" placeholder (fixed width, no layout shift).
 */
export function createHudDpsTracker(opts?: {
  windowSec?: number;
  smooth?: number;
}): HudDpsTracker {
  const windowSec = opts?.windowSec ?? HUD_DPS_WINDOW_S;
  const smooth = opts?.smooth ?? HUD_DPS_SMOOTH;
  let samples: { t: number; dmg: number }[] = [];
  let display = 0;
  let lastT = -1;
  let lastDmg = -1;

  const view = (active: boolean): HudDpsView => ({
    text: formatHudDps(display),
    // Dim while out of combat or when the window is still quiet.
    live: active && display >= 0.05,
    value: display,
  });

  return {
    reset() {
      samples = [];
      display = 0;
      lastT = -1;
      lastDmg = -1;
    },
    sample(t, cumulative, active) {
      if (!active) {
        samples = [];
        lastT = -1;
        lastDmg = -1;
        // Snap idle to the calm placeholder so the pip does not linger.
        display = 0;
        return view(false);
      }

      const dmg = Math.max(0, cumulative);
      if (t !== lastT || dmg !== lastDmg) {
        samples.push({ t, dmg });
        lastT = t;
        lastDmg = dmg;
      }

      const cutoff = t - windowSec;
      while (samples.length > 1 && samples[1]!.t <= cutoff) samples.shift();

      let instant = 0;
      if (samples.length >= 2) {
        const a = samples[0]!;
        const b = samples[samples.length - 1]!;
        let startT = a.t;
        let startDmg = a.dmg;
        // Interpolate the window edge so a long idle gap does not dilute the rate.
        if (a.t < cutoff && samples.length > 1) {
          const n = samples[1]!;
          const span = n.t - a.t;
          if (span > 0) {
            const u = (cutoff - a.t) / span;
            startT = cutoff;
            startDmg = a.dmg + (n.dmg - a.dmg) * u;
          }
        }
        const dt = b.t - startT;
        if (dt >= 0.2) instant = Math.max(0, (b.dmg - startDmg) / dt);
      }

      display += (instant - display) * smooth;
      if (display < 0.05 && instant < 0.05) display = 0;
      return view(true);
    },
  };
}
