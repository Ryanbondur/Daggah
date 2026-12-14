import { describe, expect, it } from 'vitest';
import { shouldShowDungeonChest } from './dungeonChest';
import { Game } from './game';
import { mulberry32 } from './rng';
import { SAVE_KEY, SWEEP_UNLOCK_CLEARS, defaultSave, loadSave, type Storage } from './state';

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

describe('loot reveal settings', () => {
  it('defaults skipLootReveal and haptics OFF', () => {
    const s = defaultSave().settings;
    expect(s.skipLootReveal).toBe(false);
    expect(s.haptics).toBe(false);
  });

  it('migrates missing keys to OFF', () => {
    const store = memoryStorage();
    const raw = defaultSave();
    const settings = { ...raw.settings } as Record<string, unknown>;
    delete settings.skipLootReveal;
    delete settings.haptics;
    store.setItem(SAVE_KEY, JSON.stringify({ ...raw, settings }));
    const loaded = loadSave(store).settings;
    expect(loaded.skipLootReveal).toBe(false);
    expect(loaded.haptics).toBe(false);
  });

  it('preserves explicit ON across load', () => {
    const store = memoryStorage();
    const raw = defaultSave();
    raw.settings.skipLootReveal = true;
    raw.settings.haptics = true;
    store.setItem(SAVE_KEY, JSON.stringify(raw));
    const loaded = loadSave(store).settings;
    expect(loaded.skipLootReveal).toBe(true);
    expect(loaded.haptics).toBe(true);
  });

  it('Game setters flip and persist', () => {
    const store = memoryStorage();
    const game = new Game(store, mulberry32(3));
    expect(game.skipLootReveal).toBe(false);
    game.setSkipLootReveal(true);
    expect(game.skipLootReveal).toBe(true);
    expect(loadSave(store).settings.skipLootReveal).toBe(true);
    game.setHaptics(true);
    expect(game.haptics).toBe(true);
    expect(loadSave(store).settings.haptics).toBe(true);
  });
});

describe('quiet / offline dungeon chest skip', () => {
  it('stamps skipChestReveal and sweep on quiet sweep emit', () => {
    const game = new Game(memoryStorage(), mulberry32(11));
    game.pickClass('Warrior');
    game.save.keys = 10;
    game.save.dungeons['hollow-crypt'] = { cleared: true, clears: SWEEP_UNLOCK_CLEARS };
    const results: {
      skipChestReveal?: boolean;
      sweep?: boolean;
      kind: string;
      success: boolean;
      loot: { id: string }[];
    }[] = [];
    game.on((e) => {
      if (e.t === 'result') results.push(e.result);
    });
    game.beginQuiet();
    expect(game.sweepDungeon('hollow-crypt')).toBe(true);
    game.endQuiet();
    expect(results).toHaveLength(1);
    const r = results[0]!;
    expect(r.kind).toBe('dungeon');
    expect(r.success).toBe(true);
    expect(r.sweep).toBe(true);
    expect(r.skipChestReveal).toBe(true);
    expect(r.loot.length).toBeGreaterThan(0);
    expect(
      shouldShowDungeonChest({
        kind: r.kind,
        success: r.success,
        loot: r.loot as never,
        quiet: !!r.skipChestReveal,
      }),
    ).toBe(false);
  });

  it('interactive sweep keeps chest available (no skip stamp)', () => {
    const game = new Game(memoryStorage(), mulberry32(12));
    game.pickClass('Warrior');
    game.save.keys = 10;
    game.save.dungeons['hollow-crypt'] = { cleared: true, clears: SWEEP_UNLOCK_CLEARS };
    const results: { skipChestReveal?: boolean; sweep?: boolean; loot: unknown[] }[] = [];
    game.on((e) => {
      if (e.t === 'result') results.push(e.result);
    });
    expect(game.sweepDungeon('hollow-crypt')).toBe(true);
    expect(results[0]?.sweep).toBe(true);
    expect(results[0]?.skipChestReveal).toBeFalsy();
    expect(
      shouldShowDungeonChest({
        kind: 'dungeon',
        success: true,
        loot: results[0]!.loot as never,
        quiet: !!results[0]?.skipChestReveal,
      }),
    ).toBe(true);
  });
});
