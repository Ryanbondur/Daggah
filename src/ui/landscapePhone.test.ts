import { describe, expect, it } from 'vitest';
import { SAVE_KEY, defaultSave, loadSave, type Storage } from '../game/state';

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

describe('landscapePhoneUi flag', () => {
  it('defaults ON for new saves', () => {
    expect(defaultSave().settings.landscapePhoneUi).toBe(true);
  });

  it('defaults ON when migrating saves that lack the key', () => {
    const store = memoryStorage();
    const raw = defaultSave();
    const settings = { ...raw.settings } as Record<string, unknown>;
    delete settings.landscapePhoneUi;
    store.setItem(SAVE_KEY, JSON.stringify({ ...raw, settings }));
    expect(loadSave(store).settings.landscapePhoneUi).toBe(true);
  });

  it('preserves explicit OFF across load', () => {
    const store = memoryStorage();
    const raw = defaultSave();
    raw.settings.landscapePhoneUi = false;
    store.setItem(SAVE_KEY, JSON.stringify(raw));
    expect(loadSave(store).settings.landscapePhoneUi).toBe(false);
  });
});
