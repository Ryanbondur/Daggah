import { describe, expect, it } from 'vitest';
import { rollItem } from '../data/gear';
import type { Item } from '../data/types';
import {
  REEL_DURATION_MS,
  REEL_SKIP_DELAY_MS,
  buildReelStrip,
  reelDurationMs,
  reelEase,
  reelOffsetPx,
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
  it('maps rarities to increasing spin durations', () => {
    expect(reelDurationMs('common')).toBe(REEL_DURATION_MS.common);
    expect(reelDurationMs('rare')).toBeGreaterThan(reelDurationMs('common'));
    expect(reelDurationMs('epic')).toBeGreaterThan(reelDurationMs('rare'));
    expect(reelDurationMs('legendary')).toBeGreaterThan(reelDurationMs('epic'));
  });

  it('keeps Skip delay under half a second', () => {
    expect(REEL_SKIP_DELAY_MS).toBe(400);
  });

  it('places the prize on the strip at a late index', () => {
    const prize = item('prize', 'epic');
    const loot = [item('a'), item('b'), prize, item('c')];
    const { items, prizeIndex } = buildReelStrip(loot, prize, 36);
    expect(items).toHaveLength(36);
    expect(items[prizeIndex]?.id).toBe('prize');
    expect(prizeIndex).toBeGreaterThan(12);
    expect(prizeIndex).toBeLessThan(36);
  });

  it('eases out toward 1', () => {
    expect(reelEase(0)).toBe(0);
    expect(reelEase(1)).toBe(1);
    expect(reelEase(0.5)).toBeGreaterThan(0.5);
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
