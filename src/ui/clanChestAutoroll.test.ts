/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import type { Item } from '../data/types';
import { CLAN_CHEST_AUTOROLL_MS, scheduleClanChestAutoroll } from './clanChestAutoroll';

function stubItem(id: string): Item {
  return {
    id,
    name: 'Test',
    slot: 'chest',
    rarity: 'rare',
    gearLevel: 10,
    icon: 'a',
    stats: { atk: 1 },
  } as unknown as Item;
}

describe('scheduleClanChestAutoroll', () => {
  it(`claims once after ${CLAN_CHEST_AUTOROLL_MS}ms`, async () => {
    vi.useFakeTimers();
    const claim = vi.fn(async () => stubItem('prize-1'));
    const onPrize = vi.fn();
    const onEmpty = vi.fn();
    scheduleClanChestAutoroll({ claim, onPrize, onEmpty });
    expect(claim).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(CLAN_CHEST_AUTOROLL_MS - 1);
    expect(claim).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(claim).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    expect(onPrize).toHaveBeenCalledWith(expect.objectContaining({ id: 'prize-1' }));
    expect(onEmpty).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('does not claim when cancelled before the delay', async () => {
    vi.useFakeTimers();
    const claim = vi.fn(async () => stubItem('prize-1'));
    const onPrize = vi.fn();
    const onEmpty = vi.fn();
    const handle = scheduleClanChestAutoroll({ claim, onPrize, onEmpty });
    handle.cancel();
    await vi.advanceTimersByTimeAsync(CLAN_CHEST_AUTOROLL_MS + 50);
    expect(claim).not.toHaveBeenCalled();
    expect(onPrize).not.toHaveBeenCalled();
    expect(onEmpty).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('routes null claim results to onEmpty (cap / fail / none)', async () => {
    vi.useFakeTimers();
    const claim = vi.fn(async () => null);
    const onPrize = vi.fn();
    const onEmpty = vi.fn();
    scheduleClanChestAutoroll({ claim, onPrize, onEmpty });
    await vi.advanceTimersByTimeAsync(CLAN_CHEST_AUTOROLL_MS);
    await Promise.resolve();
    expect(onEmpty).toHaveBeenCalledTimes(1);
    expect(onPrize).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('orphans the prize when the sheet closes after claim starts', async () => {
    vi.useFakeTimers();
    let resolveClaim!: (item: Item | null) => void;
    const claim = vi.fn(
      () =>
        new Promise<Item | null>((resolve) => {
          resolveClaim = resolve;
        }),
    );
    const onPrize = vi.fn();
    const onEmpty = vi.fn();
    const onOrphaned = vi.fn();
    const handle = scheduleClanChestAutoroll({ claim, onPrize, onEmpty, onOrphaned });
    await vi.advanceTimersByTimeAsync(CLAN_CHEST_AUTOROLL_MS);
    expect(claim).toHaveBeenCalledTimes(1);
    handle.cancel();
    resolveClaim(stubItem('late'));
    await Promise.resolve();
    expect(onPrize).not.toHaveBeenCalled();
    expect(onOrphaned).toHaveBeenCalledWith(expect.objectContaining({ id: 'late' }));
    vi.useRealTimers();
  });

  it('ignores a second schedule claim when the caller shares one claim fn (once)', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const shared = vi.fn(async () => {
      calls += 1;
      return stubItem(`p-${calls}`);
    });
    // Simulate Game.claimPendingClanChest once-guard wrapping a raw roller.
    let inflight: Promise<Item | null> | null = null;
    const claimOnce = () => {
      if (!inflight) inflight = shared();
      return inflight;
    };
    const a = vi.fn();
    const b = vi.fn();
    scheduleClanChestAutoroll({ delayMs: 10, claim: claimOnce, onPrize: a, onEmpty: () => {} });
    scheduleClanChestAutoroll({ delayMs: 10, claim: claimOnce, onPrize: b, onEmpty: () => {} });
    await vi.advanceTimersByTimeAsync(10);
    await Promise.resolve();
    expect(shared).toHaveBeenCalledTimes(1);
    expect(a).toHaveBeenCalled();
    expect(b).toHaveBeenCalled();
    vi.useRealTimers();
  });
});
