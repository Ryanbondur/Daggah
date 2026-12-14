import type { Item } from '../data/types';
import { CLAN_CHEST_AUTOROLL_MS } from '../game/clanChest';

export interface ClanChestAutorollHandle {
  /** Cancel the pending delay (and ignore a late claim result). Does not revoke an in-flight claim. */
  cancel: () => void;
  readonly cancelled: boolean;
}

export interface ScheduleClanChestAutorollOpts {
  /** Defaults to {@link CLAN_CHEST_AUTOROLL_MS}. */
  delayMs?: number;
  /** Must claim at most once; callers typically pass `game.claimPendingClanChest`. */
  claim: () => Promise<Item | null>;
  onPrize: (item: Item) => void;
  /** Cap reached, claim failure, unscored path returning null, etc. */
  onEmpty: () => void;
  /**
   * Claim finished after the player left the victory sheet — keep the item
   * (e.g. queue into pending loot) so counters and gear stay in sync.
   */
  onOrphaned?: (item: Item) => void;
}

/**
 * After the victory sheet is up, wait ~2s then claim once and hand the prize to the reel.
 * Leaving the screen before the delay fires cancels the timer so claim is never started.
 */
export function scheduleClanChestAutoroll(
  opts: ScheduleClanChestAutorollOpts,
): ClanChestAutorollHandle {
  let cancelled = false;
  let timer = 0;

  timer = window.setTimeout(() => {
    timer = 0;
    if (cancelled) return;
    void opts.claim().then(
      (item) => {
        if (cancelled) {
          if (item) opts.onOrphaned?.(item);
          return;
        }
        if (item) opts.onPrize(item);
        else opts.onEmpty();
      },
      () => {
        if (!cancelled) opts.onEmpty();
      },
    );
  }, opts.delayMs ?? CLAN_CHEST_AUTOROLL_MS);

  return {
    cancel: () => {
      cancelled = true;
      if (timer) {
        window.clearTimeout(timer);
        timer = 0;
      }
    },
    get cancelled() {
      return cancelled;
    },
  };
}

export { CLAN_CHEST_AUTOROLL_MS };
