import { describe, expect, it } from 'vitest';
import { rollItem } from '../data/gear';
import type { Item } from '../data/types';
import {
  REEL_DURATION_MS,
  REEL_SKIP_DELAY_MS,
  REEL_SLOT_COUNT,
  buildReelDecoys,
  buildReelStrip,
  reelDurationMs,
  reelEase,
  reelOffsetPx,
  reelPosition,
} from './dungeonChestReel';
import { mulberry32 } from './rng';

function item(id: string, rarity: Item['rarity'] = 'rare'): Item {
  const base = rollItem(mulberry32(id.length + 3), {
    gearLevel: 8,
    rarity,
    slot: 'ring',
    heroClass: 'Warrior',
  });
  return { ...base, id };
}

describe('dungeonChestReel math', () => {
  it('maps rarities to long CS:GO-style spin durations', () => {
    expect(reelDurationMs('legendary')).toBeGreaterThanOrEqual(6000);
    expect(reelDurationMs('legendary')).toBeLessThanOrEqual(9000);
    expect(reelDurationMs('common')).toBe(REEL_DURATION_MS.common);
    expect(reelDurationMs('rare')).toBeGreaterThan(reelDurationMs('common'));
    expect(reelDurationMs('epic')).toBeGreaterThan(reelDurationMs('rare'));
    expect(reelDurationMs('legendary')).toBeGreaterThan(reelDurationMs('epic'));
  });

  it('keeps Skip delay under half a second', () => {
    expect(REEL_SKIP_DELAY_MS).toBe(400);
  });

  it('places the prize on a long strip with decoy variety', () => {
    const prize = item('prize', 'epic');
    const loot = [item('a'), item('b'), prize, item('c')];
    const decoys = buildReelDecoys(mulberry32(99), {
      heroClass: 'Warrior',
      gearLevel: 12,
      count: 40,
      avoidId: prize.id,
    });
    expect(decoys.length).toBeGreaterThan(10);
    const slots = new Set(decoys.map((d) => d.slot));
    expect(slots.size).toBeGreaterThan(3);
    const { items, prizeIndex } = buildReelStrip(loot, prize, {
      decoys,
      slotCount: REEL_SLOT_COUNT,
    });
    expect(items).toHaveLength(REEL_SLOT_COUNT);
    expect(items[prizeIndex]?.id).toBe('prize');
    expect(prizeIndex).toBeGreaterThan(12);
    expect(prizeIndex).toBeLessThan(REEL_SLOT_COUNT - 3);
  });

  it('eases out with a mild late overshoot then settles to 1', () => {
    expect(reelEase(0)).toBe(0);
    expect(reelEase(1)).toBe(1);
    expect(reelEase(0.5)).toBeGreaterThan(0.5);
    // Late frames may briefly exceed 1 (overshoot).
    let sawOver = false;
    for (let t = 0.72; t < 1; t += 0.02) {
      if (reelEase(t) > 1) sawOver = true;
    }
    expect(sawOver).toBe(true);
    expect(reelPosition(1, 40)).toBe(40);
    expect(reelPosition(0, 40)).toBe(0);
  });

  it('centers a slot in the window', () => {
    const slot = 50;
    const gap = 10;
    const windowW = 200;
    const x0 = reelOffsetPx(0, slot, gap, windowW);
    expect(x0).toBe(windowW / 2 - slot / 2);
    const x2 = reelOffsetPx(2, slot, gap, windowW);
    expect(x2).toBeLessThan(x0);
  });
});
