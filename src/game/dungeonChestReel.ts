import type { Item, RarityId } from '../data/types';

/** Spin length by prize rarity (ms). Theater only — outcome already fixed. */
export const REEL_DURATION_MS: Record<RarityId, number> = {
  common: 1400,
  rare: 2200,
  epic: 3000,
  legendary: 4000,
};

/** Extra hold / pulse after a Legendary lands. */
export const LEGENDARY_CELEBRATION_MS = 900;

/** Skip control appears after this delay (Sweep shows Skip immediately). */
export const REEL_SKIP_DELAY_MS = 400;

export const REEL_SLOT_COUNT = 36;

export function reelDurationMs(rarity: RarityId): number {
  return REEL_DURATION_MS[rarity];
}

/**
 * Build a display strip that lands on `prize` at a fixed late index.
 * Fillers cycle run loot (cosmetic only; never rolls).
 */
export function buildReelStrip(
  loot: readonly Item[],
  prize: Item,
  slotCount = REEL_SLOT_COUNT,
): { items: Item[]; prizeIndex: number } {
  const prizeIndex = Math.min(slotCount - 3, Math.max(14, Math.floor(slotCount * 0.78)));
  const pool = loot.length ? loot : [prize];
  const items: Item[] = [];
  let filler = 0;
  for (let i = 0; i < slotCount; i++) {
    if (i === prizeIndex) {
      items.push(prize);
      continue;
    }
    // Prefer non-prize fillers when the run has variety.
    let pick = pool[filler % pool.length]!;
    filler += 1;
    if (pool.length > 1 && pick.id === prize.id) {
      pick = pool[filler % pool.length]!;
      filler += 1;
    }
    items.push(pick);
  }
  return { items, prizeIndex };
}

/** Cubic ease-out for the reel translate. */
export function reelEase(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return 1 - (1 - x) ** 3;
}

/** Offset (px) so slot `index` centers in a window of `windowWidth` with slot size `slotSize` + gap. */
export function reelOffsetPx(
  index: number,
  slotSize: number,
  gap: number,
  windowWidth: number,
): number {
  const center = index * (slotSize + gap) + slotSize / 2;
  return windowWidth / 2 - center;
}
