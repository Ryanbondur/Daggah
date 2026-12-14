import { rarityIndex } from '../data/gear';
import type { Item } from '../data/types';

/**
 * Pick the cosmetic "Dungeon chest" prize from already-rolled loot.
 * Highest rarity wins; ties: set over cape (plain between), later floor
 * (higher array index) over earlier, then first in array.
 * Never rolls — presentation only.
 */
export function pickDungeonChestPrize(loot: readonly Item[]): Item | null {
  if (!loot.length) return null;
  let bestIdx = 0;
  for (let i = 1; i < loot.length; i++) {
    if (prizeBeats(loot[i]!, i, loot[bestIdx]!, bestIdx)) bestIdx = i;
  }
  return loot[bestIdx] ?? null;
}

/** setId > plain > capeId — "set piece over cape" with plain in between. */
function setOverCapeRank(item: Item): number {
  if (item.setId) return 2;
  if (item.capeId) return 0;
  return 1;
}

function prizeBeats(a: Item, aIdx: number, b: Item, bIdx: number): boolean {
  const ra = rarityIndex(a.rarity);
  const rb = rarityIndex(b.rarity);
  if (ra !== rb) return ra > rb;
  const sa = setOverCapeRank(a);
  const sb = setOverCapeRank(b);
  if (sa !== sb) return sa > sb;
  // Later floors are appended later — prefer higher index.
  if (aIdx !== bIdx) return aIdx > bIdx;
  return false;
}

export interface ChestRevealOpts {
  /** Quiet / AFK catch-up: never animate the chest. */
  quiet?: boolean;
  /** Settings → Skip loot reveal. */
  skipLootReveal?: boolean;
  /**
   * Sweep always offers Skip in the reel PR; for the instant card / decision
   * helper this only marks the path (animation still allowed unless skipped).
   */
  sweep?: boolean;
}

/**
 * True when a successful keyed dungeon / Ascended clear should show the chest
 * (Clan Raid never). Failed / wipe loot stays sheet-only.
 */
export function shouldShowDungeonChest(
  opts: {
    kind: string;
    success: boolean;
    loot: readonly Item[];
  } & ChestRevealOpts,
): boolean {
  if (opts.kind !== 'dungeon') return false;
  if (!opts.success) return false;
  if (!opts.loot.length) return false;
  if (opts.quiet) return false;
  if (opts.skipLootReveal) return false;
  return pickDungeonChestPrize(opts.loot) != null;
}
