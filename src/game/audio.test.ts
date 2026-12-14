import { afterEach, describe, expect, it, vi } from 'vitest';
import { playSfx, type SfxKind } from './audio';

describe('playSfx mute + chest kinds', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('no-ops when muted for every kind including chest', () => {
    const kinds: SfxKind[] = [
      'hit',
      'skill',
      'crit',
      'heroHit',
      'chestTick',
      'chestStop',
      'chestLegendary',
    ];
    // If muted short-circuits, AudioContext is never touched.
    const AC = vi.fn();
    vi.stubGlobal('AudioContext', AC);
    for (const kind of kinds) {
      expect(() => playSfx(kind, true)).not.toThrow();
    }
    expect(AC).not.toHaveBeenCalled();
  });
});
