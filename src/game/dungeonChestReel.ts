import { RARITY_ORDER, SETS, rollItem } from '../data/gear';
import type { HeroClass, Item, RarityId, SetId, SlotId } from '../data/types';
import type { Rng } from './rng';

/**
 * Spin length by prize rarity (ms). CS:GO-style: long coast into the prize.
 * Theater only — outcome already fixed.
 */
export const REEL_DURATION_MS: Record<RarityId, number> = {
  common: 4800,
  rare: 6000,
  epic: 7200,
  legendary: 8500,
};

/** Extra hold / pulse after a Legendary lands. */
export const LEGENDARY_CELEBRATION_MS = 900;

/** Skip control appears after this delay (Sweep shows Skip immediately). */
export const REEL_SKIP_DELAY_MS = 400;

/** Strip length — long enough for a multi-second spin with variety. */
export const REEL_SLOT_COUNT = 52;

export function reelDurationMs(rarity: RarityId): number {
  return REEL_DURATION_MS[rarity];
}

const DECOY_SLOTS: SlotId[] = [
  'weapon',
  'chest',
  'helmet',
  'gloves',
  'boots',
  'shoulders',
  'belt',
  'bracers',
  'amulet',
  'ring',
  'medal',
];

/**
 * Display-only decoys for the strip (never granted). Mix rarities / slots /
 * sets so the reel reads as a full loot table, not a short loot recycle.
 */
export function buildReelDecoys(
  rng: Rng,
  opts: {
    heroClass: HeroClass;
    gearLevel: number;
    count: number;
    avoidId?: string;
  },
): Item[] {
  const setIds = Object.keys(SETS) as SetId[];
  const out: Item[] = [];
  for (let i = 0; i < opts.count; i++) {
    const rarity = rng.pick(RARITY_ORDER);
    const slot = rng.pick(DECOY_SLOTS);
    const withSet = rng.next() < 0.55;
    const item = rollItem(rng, {
      gearLevel: Math.max(1, opts.gearLevel + Math.floor(rng.next() * 3) - 1),
      rarity,
      slot,
      setId: withSet ? rng.pick(setIds) : undefined,
      heroClass: opts.heroClass,
    });
    if (opts.avoidId && item.id === opts.avoidId) continue;
    out.push(item);
  }
  return out;
}

/**
 * Build a display strip that lands on `prize` at a fixed late index.
 * Fillers prefer decoys, then run loot (cosmetic only; never re-rolls the prize).
 */
export function buildReelStrip(
  loot: readonly Item[],
  prize: Item,
  opts: { slotCount?: number; decoys?: readonly Item[] } = {},
): { items: Item[]; prizeIndex: number } {
  const slotCount = opts.slotCount ?? REEL_SLOT_COUNT;
  // Leave a few slots after the prize so a mild overshoot still has art.
  const prizeIndex = Math.min(slotCount - 5, Math.max(18, Math.floor(slotCount * 0.72)));
  const decoys = opts.decoys?.length ? opts.decoys : [];
  const pool =
    decoys.length > 0
      ? [...decoys, ...loot.filter((it) => it.id !== prize.id)]
      : loot.length
        ? loot
        : [prize];
  const items: Item[] = [];
  let filler = 0;
  for (let i = 0; i < slotCount; i++) {
    if (i === prizeIndex) {
      items.push(prize);
      continue;
    }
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

/**
 * CS:GO-style progress: snappy start, long smooth deceleration, mild overshoot
 * past 1 then settle back to 1 at t=1.
 */
export function reelEase(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  // Exponential out — high initial speed, long soft coast.
  const expo = 1 - 2 ** (-10 * x);
  // Mild overshoot bump in the final stretch (peaks ~4.5% past the mark).
  if (x <= 0.72) return expo;
  const u = (x - 0.72) / 0.28;
  const bump = Math.sin(u * Math.PI) * 0.048 * (1 - u);
  return Math.min(1.06, expo + bump);
}

/** Continuous strip index (slot units) for normalized time t. */
export function reelPosition(t: number, prizeIndex: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return prizeIndex;
  return reelEase(t) * prizeIndex;
}

/** Offset (px) so slot `index` centers in a window of `windowWidth`. */
export function reelOffsetPx(
  index: number,
  slotSize: number,
  gap: number,
  windowWidth: number,
): number {
  const center = index * (slotSize + gap) + slotSize / 2;
  return windowWidth / 2 - center;
}
