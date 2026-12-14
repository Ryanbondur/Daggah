import { describe, expect, it } from 'vitest';
import { rollCape, rollItem } from '../data/gear';
import type { Item } from '../data/types';
import { pickDungeonChestPrize, shouldShowDungeonChest } from './dungeonChest';
import { mulberry32 } from './rng';

function item(opts: {
  id: string;
  rarity: Item['rarity'];
  slot?: Item['slot'];
  setId?: Item['setId'];
  capeId?: Item['capeId'];
}): Item {
  if (opts.capeId) {
    const cape = rollCape(mulberry32(1), {
      gearLevel: 10,
      rarity: opts.rarity,
      heroClass: 'Warrior',
      actId: 8,
    });
    if (!cape) throw new Error('expected cape');
    return { ...cape, id: opts.id, rarity: opts.rarity, capeId: opts.capeId };
  }
  const base = rollItem(mulberry32(2), {
    gearLevel: 10,
    rarity: opts.rarity,
    slot: opts.slot ?? 'chest',
    setId: opts.setId,
    heroClass: 'Warrior',
  });
  return { ...base, id: opts.id, rarity: opts.rarity, setId: opts.setId };
}

describe('pickDungeonChestPrize', () => {
  it('returns null for empty loot', () => {
    expect(pickDungeonChestPrize([])).toBeNull();
  });

  it('picks the highest rarity', () => {
    const loot = [
      item({ id: 'c', rarity: 'common' }),
      item({ id: 'e', rarity: 'epic' }),
      item({ id: 'r', rarity: 'rare' }),
    ];
    expect(pickDungeonChestPrize(loot)?.id).toBe('e');
  });

  it('prefers set over cape at the same rarity', () => {
    const loot = [
      item({ id: 'cape', rarity: 'epic', capeId: 'bulwark-mantle', slot: 'cape' }),
      item({ id: 'set', rarity: 'epic', setId: 'ember-raider' }),
    ];
    expect(pickDungeonChestPrize(loot)?.id).toBe('set');
  });

  it('prefers later-floor drops when rarity and set/cape tie', () => {
    const loot = [
      item({ id: 'early', rarity: 'rare', setId: 'ember-raider' }),
      item({ id: 'mid', rarity: 'rare', setId: 'ember-raider' }),
      item({ id: 'boss', rarity: 'rare', setId: 'ember-raider' }),
    ];
    expect(pickDungeonChestPrize(loot)?.id).toBe('boss');
  });

  it('is stable for a single item', () => {
    const only = item({ id: 'solo', rarity: 'legendary', setId: 'nightscar-regalia' });
    expect(pickDungeonChestPrize([only])?.id).toBe('solo');
  });
});

describe('shouldShowDungeonChest', () => {
  const loot = [item({ id: 'x', rarity: 'rare' })];

  it('shows for successful dungeon loot', () => {
    expect(shouldShowDungeonChest({ kind: 'dungeon', success: true, loot })).toBe(true);
  });

  it('hides on failed runs', () => {
    expect(shouldShowDungeonChest({ kind: 'dungeon', success: false, loot })).toBe(false);
  });

  it('hides for clan raid / non-dungeon', () => {
    expect(shouldShowDungeonChest({ kind: 'clanRaid', success: true, loot: [] })).toBe(false);
    expect(shouldShowDungeonChest({ kind: 'stageClear', success: true, loot })).toBe(false);
  });

  it('hides when quiet or skipLootReveal', () => {
    expect(shouldShowDungeonChest({ kind: 'dungeon', success: true, loot, quiet: true })).toBe(false);
    expect(
      shouldShowDungeonChest({ kind: 'dungeon', success: true, loot, skipLootReveal: true }),
    ).toBe(false);
  });

  it('still allows Sweep path when not skipped', () => {
    expect(shouldShowDungeonChest({ kind: 'dungeon', success: true, loot, sweep: true })).toBe(true);
  });
});
