import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LoadProgress,
  advanceDisplayed,
  reportLoad,
  setActiveProgress,
  shouldOfferRetry,
} from './loadProgress';

afterEach(() => {
  setActiveProgress(null);
  vi.useRealTimers();
});

describe('LoadProgress weights', () => {
  it('weights partial tasks and treats a finished task as full', () => {
    const progress = new LoadProgress();
    progress.register('fonts', 1);
    progress.register('textures', 3);
    progress.set('fonts', 1);
    progress.set('textures', 0.5);
    expect(progress.ratio()).toBeCloseTo(0.625);
    expect(progress.isSettled()).toBe(false);
    progress.done('fonts');
    progress.done('textures');
    expect(progress.ratio()).toBe(1);
    expect(progress.isSettled()).toBe(true);
  });

  it('clamps fractions and ignores updates after settle', () => {
    const progress = new LoadProgress();
    progress.register('ui', 2);
    progress.set('ui', 4);
    expect(progress.ratio()).toBe(1);
    progress.set('ui', -3);
    expect(progress.ratio()).toBe(0);
    progress.done('ui');
    progress.set('ui', 0.2);
    expect(progress.ratio()).toBe(1);
    expect(progress.status('ui')).toBe('done');
  });

  it('reports into the active session and completes at 1', () => {
    const progress = new LoadProgress();
    setActiveProgress(progress);
    reportLoad('stage', 0.25, 4);
    expect(progress.ratio()).toBeCloseTo(0.25);
    reportLoad('stage', 1, 4);
    expect(progress.isSettled()).toBe(true);
    expect(progress.ratio()).toBe(1);
    setActiveProgress(null);
    reportLoad('other', 0.5, 1);
    expect(progress.has('other')).toBe(false);
  });
});

describe('LoadProgress errors', () => {
  it('counts a failure as finished weight and records the id', async () => {
    const progress = new LoadProgress();
    progress.register('ui', 2);
    progress.register('cloud', 2);
    progress.fail('ui');
    expect(progress.failedIds()).toEqual(['ui']);
    expect(progress.hasErrors()).toBe(true);
    expect(progress.ratio()).toBeCloseTo(0.5);
    expect(progress.isSettled()).toBe(false);
    progress.done('cloud');
    expect(progress.isSettled()).toBe(true);
    expect(progress.ratio()).toBe(1);
    await expect(progress.whenSettled(1000)).resolves.toBe('degraded');
  });

  it('reset puts a failed task back in progress', () => {
    const progress = new LoadProgress();
    progress.register('ui', 1);
    progress.fail('ui');
    progress.reset('ui');
    expect(progress.status('ui')).toBe('pending');
    expect(progress.ratio()).toBe(0);
    expect(progress.hasErrors()).toBe(false);
  });
});

describe('LoadProgress timeout', () => {
  it('resolves timeout and skips tasks that never finished', async () => {
    vi.useFakeTimers();
    const progress = new LoadProgress();
    progress.register('cloud', 1);
    progress.register('fonts', 1);
    progress.done('fonts');
    const pending = progress.whenSettled(5000);
    await vi.advanceTimersByTimeAsync(5000);
    await expect(pending).resolves.toBe('timeout');
    expect(progress.isSettled()).toBe(true);
    expect(progress.status('cloud')).toBe('skipped');
    expect(progress.ratio()).toBe(1);
    expect(progress.hasErrors()).toBe(false);
  });

  it('resolves ready without waiting when nothing is pending', async () => {
    const progress = new LoadProgress();
    progress.register('save', 1);
    progress.done('save');
    await expect(progress.whenSettled(20)).resolves.toBe('ready');
  });
});

describe('loading bar motion and retry policy', () => {
  it('eases forward and snaps when reduced motion is on', () => {
    expect(advanceDisplayed(0.4, 0.1, 32, false)).toBe(0.4);
    const stepped = advanceDisplayed(0, 1, 160, false);
    expect(stepped).toBeGreaterThan(0.5);
    expect(stepped).toBeLessThan(1);
    expect(advanceDisplayed(0.2, 1, 16, true)).toBe(1);
  });

  it('offers retry only when every critical asset missed and the network gave up', () => {
    expect(
      shouldOfferRetry({ criticalOk: 0, criticalAttempted: 4, offline: true, timedOut: false }),
    ).toBe(true);
    expect(
      shouldOfferRetry({ criticalOk: 0, criticalAttempted: 4, offline: false, timedOut: true }),
    ).toBe(true);
    expect(
      shouldOfferRetry({ criticalOk: 2, criticalAttempted: 4, offline: true, timedOut: true }),
    ).toBe(false);
    expect(
      shouldOfferRetry({ criticalOk: 0, criticalAttempted: 4, offline: false, timedOut: false }),
    ).toBe(false);
    expect(
      shouldOfferRetry({ criticalOk: 0, criticalAttempted: 0, offline: true, timedOut: true }),
    ).toBe(false);
  });
});
