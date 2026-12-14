import { afterEach, describe, expect, it, vi } from 'vitest';
import { playHaptic } from './haptics';

describe('playHaptic', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('does nothing when disabled', () => {
    const vibrate = vi.fn();
    vi.stubGlobal('navigator', { vibrate });
    playHaptic('chestTick', false);
    expect(vibrate).not.toHaveBeenCalled();
  });

  it('pulses when enabled', () => {
    const vibrate = vi.fn();
    vi.stubGlobal('navigator', { vibrate });
    playHaptic('chestLegendary', true);
    expect(vibrate).toHaveBeenCalled();
  });
});
