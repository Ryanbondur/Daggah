import { describe, expect, it } from 'vitest';
import {
  CAMP_CHEST_CAP_MS,
  CAMP_CHEST_GOLD_FRAC,
  STAGE_GOLD_MINUTES,
  accrueCampChest,
  campChestGoldForMs,
  claimCampChestGold,
  estimateStageGold,
} from './campChest';
import { Game } from './game';
import { applyOfflineProgress } from './offline';
import { mulberry32 } from './rng';
import type { Storage } from './state';
import { defaultSave, loadSaveFromRaw } from './state';

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

describe('camp chest (gold only)', () => {
  it('caps at 8 hours and pays only gold under stage rate', () => {
    expect(CAMP_CHEST_CAP_MS).toBe(8 * 60 * 60 * 1000);
    expect(CAMP_CHEST_GOLD_FRAC).toBeLessThan(1);
    const stageGold = estimateStageGold(0);
    const stagePerHour = (stageGold / STAGE_GOLD_MINUTES) * 60;
    const hourGold = campChestGoldForMs(60 * 60 * 1000, 0);
    expect(hourGold).toBeGreaterThan(0);
    expect(hourGold).toBeLessThan(stagePerHour);
    expect(hourGold / stagePerHour).toBeCloseTo(CAMP_CHEST_GOLD_FRAC, 2);
    const over = accrueCampChest({ campChestMs: 0, campChestAt: 0 }, CAMP_CHEST_CAP_MS * 3, 1000);
    expect(over.campChestMs).toBe(CAMP_CHEST_CAP_MS);
  });

  it('claim resets accrual and grants gold', () => {
    const filled = { campChestMs: 60 * 60 * 1000, campChestAt: 1 };
    const { gold, state } = claimCampChestGold(filled, 0);
    expect(gold).toBe(campChestGoldForMs(60 * 60 * 1000, 0));
    expect(state.campChestMs).toBe(0);
  });

  it('offline at camp fills the chest without stage XP', () => {
    const game = new Game(memoryStorage(), mulberry32(2));
    game.pickClass('Warrior');
    expect(game.mode).toBe('camp');
    const beforeXp = game.save.xp;
    const beforeGold = game.save.gold;
    applyOfflineProgress(game, 2 * 60 * 60 * 1000);
    expect(game.save.campChestMs).toBeGreaterThan(0);
    expect(game.save.campChestMs).toBeLessThanOrEqual(CAMP_CHEST_CAP_MS);
    expect(game.save.xp).toBe(beforeXp);
    expect(game.save.gold).toBe(beforeGold);
    const gained = game.openCampChest();
    expect(gained).toBeGreaterThan(0);
    expect(game.save.gold).toBe(beforeGold + gained);
    expect(game.save.campChestMs).toBe(0);
  });

  it('migrates missing camp chest fields', () => {
    const raw = { ...defaultSave() } as Record<string, unknown>;
    delete raw.campChestMs;
    delete raw.campChestAt;
    const loaded = loadSaveFromRaw(JSON.stringify(raw));
    expect(loaded?.campChestMs).toBe(0);
    expect(typeof loaded?.campChestAt).toBe('number');
  });

  it('strips removed campRite from older saves', () => {
    const raw = { ...defaultSave(), campRite: 'whetstone' } as Record<string, unknown>;
    const loaded = loadSaveFromRaw(JSON.stringify(raw));
    expect(loaded).toBeTruthy();
    expect('campRite' in (loaded as object)).toBe(false);
  });

  it('does not pay XP, dust, keys, or gear', () => {
    const game = new Game(memoryStorage(), mulberry32(3));
    game.pickClass('Warrior');
    game.save.campChestMs = CAMP_CHEST_CAP_MS;
    const dust = game.save.dust;
    const keys = game.save.keys;
    const bag = game.save.bag.length;
    game.openCampChest();
    expect(game.save.dust).toBe(dust);
    expect(game.save.keys).toBe(keys);
    expect(game.save.bag.length).toBe(bag);
  });
});
