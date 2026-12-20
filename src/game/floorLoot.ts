import {
  cpDelta,
  cpFromStats,
  lootCompareHighlight,
  rarityIndex,
} from '../data/gear';
import type { Gear } from '../data/gear';
import { emptyStats, type HeroClass, type Item, type SkillId } from '../data/types';

export interface FloorLootCompareCtx {
  level: number;
  gear: Gear;
  heroClass: HeroClass;
  loadout?: SkillId[];
}

/**
 * Standout drop from a loot lot.
 * Uses the keep/replace compare order: upgrade over equipped, then rarity,
 * then item power (stat CP, then CP delta vs the worn piece).
 */
export function pickBestFloorDrop(
  loot: readonly Item[],
  ctx: FloorLootCompareCtx,
): Item | null {
  if (!loot.length) return null;
  let best = loot[0]!;
  for (let i = 1; i < loot.length; i++) {
    const cand = loot[i]!;
    if (floorDropBeats(cand, best, ctx)) best = cand;
  }
  return best;
}

export function floorDropBeats(a: Item, b: Item, ctx: FloorLootCompareCtx): boolean {
  const ua = isFloorUpgrade(a, ctx);
  const ub = isFloorUpgrade(b, ctx);
  if (ua !== ub) return ua;
  const ra = rarityIndex(a.rarity);
  const rb = rarityIndex(b.rarity);
  if (ra !== rb) return ra > rb;
  const pa = cpFromStats({ ...emptyStats(), ...a.stats });
  const pb = cpFromStats({ ...emptyStats(), ...b.stats });
  if (pa !== pb) return pa > pb;
  const da = cpDelta(ctx.level, ctx.gear, a, ctx.heroClass, ctx.loadout);
  const db = cpDelta(ctx.level, ctx.gear, b, ctx.heroClass, ctx.loadout);
  return da > db;
}

function isFloorUpgrade(item: Item, ctx: FloorLootCompareCtx): boolean {
  return lootCompareHighlight(ctx.level, ctx.gear, item, ctx.heroClass, ctx.loadout).upgrade;
}
