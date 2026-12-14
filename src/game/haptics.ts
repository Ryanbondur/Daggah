/**
 * Optional Vibration API pulses for the Dungeon chest reel.
 * Default off via settings.haptics; no-ops when unsupported.
 */

export type HapticKind = 'chestTick' | 'chestStop' | 'chestLegendary';

const PATTERN: Record<HapticKind, number | number[]> = {
  chestTick: 8,
  chestStop: [12, 30, 18],
  chestLegendary: [20, 40, 30, 40, 50],
};

export function playHaptic(kind: HapticKind, enabled: boolean): void {
  if (!enabled) return;
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(PATTERN[kind]);
  } catch {
    /* ignore */
  }
}
