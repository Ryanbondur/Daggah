import { RARITIES, SETS } from '../data/gear';
import { CAPES } from '../data/capes';
import type { Item, RarityId } from '../data/types';
import {
  LEGENDARY_CELEBRATION_MS,
  REEL_SKIP_DELAY_MS,
  buildReelStrip,
  reelDurationMs,
  reelEase,
  reelOffsetPx,
} from '../game/dungeonChestReel';
import { escapeHtml } from './escape';
import { slotHtml } from './items';

export interface MountDungeonChestReelOpts {
  loot: readonly Item[];
  prize: Item;
  /** Sweep: Skip visible immediately. */
  sweep?: boolean;
  /** Snap without spinning (settings / reduced-motion callers). */
  instant?: boolean;
  onLanded?: (prize: Item) => void;
}

export interface DungeonChestReelHandle {
  skip: () => void;
  destroy: () => void;
  readonly landed: boolean;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

function prizeLabel(prize: Item): { rarity: string; name: string } {
  const rarity = RARITIES[prize.rarity].label;
  const name = prize.setId
    ? SETS[prize.setId]?.name ?? prize.name
    : prize.capeId
      ? CAPES[prize.capeId]?.name ?? prize.name
      : prize.name;
  return { rarity, name };
}

/** Markup for the Dungeon chest block (reel host). */
export function dungeonChestReelHtml(prize: Item, sweep: boolean): string {
  const { rarity, name } = prizeLabel(prize);
  return `<div class="dungeon-chest" data-prize-id="${escapeHtml(prize.id)}" data-rarity="${escapeHtml(prize.rarity)}">
    <div class="dungeon-chest-head">
      <h3>Dungeon chest</h3>
      <button type="button" class="btn stone dungeon-chest-skip" data-action="chest-skip"${sweep ? '' : ' hidden'}>Skip</button>
    </div>
    <p class="tagline">Best find of the run</p>
    <div class="dungeon-chest-reel" aria-hidden="true">
      <div class="dungeon-chest-window">
        <div class="dungeon-chest-pointer" aria-hidden="true"></div>
        <div class="dungeon-chest-track"></div>
      </div>
    </div>
    <div class="dungeon-chest-landed" hidden>
      <div class="dungeon-chest-prize${prize.rarity === 'legendary' ? ' legendary-land' : ''}">${slotHtml(prize)}</div>
      <p class="dungeon-chest-meta"><b class="rarity-label r-${prize.rarity}">${escapeHtml(rarity)}</b> · ${escapeHtml(name)}</p>
    </div>
  </div>`;
}

/**
 * Drive the horizontal reel inside a mounted `.dungeon-chest` root.
 * Outcome is already `prize` — animation never re-rolls.
 */
export function mountDungeonChestReel(
  root: HTMLElement,
  opts: MountDungeonChestReelOpts,
): DungeonChestReelHandle {
  const track = root.querySelector('.dungeon-chest-track') as HTMLElement | null;
  const windowEl = root.querySelector('.dungeon-chest-window') as HTMLElement | null;
  const skipBtn = root.querySelector('.dungeon-chest-skip') as HTMLButtonElement | null;
  const landedEl = root.querySelector('.dungeon-chest-landed') as HTMLElement | null;
  const reelEl = root.querySelector('.dungeon-chest-reel') as HTMLElement | null;
  const sheet = root.closest('.sheet');
  const dim = root.closest('.dim');

  const { items, prizeIndex } = buildReelStrip(opts.loot, opts.prize);
  if (track) {
    track.innerHTML = items.map((it) => `<div class="dungeon-chest-slot">${slotHtml(it)}</div>`).join('');
  }

  let landed = false;
  let raf = 0;
  let skipTimer = 0;
  let start = 0;
  const duration = reelDurationMs(opts.prize.rarity);
  const instant = !!opts.instant || prefersReducedMotion();

  const measure = () => {
    const slot = track?.querySelector('.dungeon-chest-slot') as HTMLElement | null;
    const slotSize = slot?.offsetWidth || 56;
    const styles = track ? getComputedStyle(track) : null;
    const gap = styles ? parseFloat(styles.columnGap || styles.gap || '8') || 8 : 8;
    const windowWidth = windowEl?.clientWidth || 280;
    return { slotSize, gap, windowWidth };
  };

  const setOffset = (index: number, animate = false) => {
    if (!track) return;
    const { slotSize, gap, windowWidth } = measure();
    const x = reelOffsetPx(index, slotSize, gap, windowWidth);
    track.style.transition = animate ? 'none' : 'none';
    track.style.transform = `translate3d(${x}px,0,0)`;
  };

  const finish = () => {
    if (landed) return;
    landed = true;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (skipTimer) window.clearTimeout(skipTimer);
    skipTimer = 0;
    setOffset(prizeIndex);
    if (track) {
      const slots = track.querySelectorAll('.dungeon-chest-slot');
      slots[prizeIndex]?.classList.add('is-prize');
    }
    if (reelEl) reelEl.classList.add('landed');
    if (landedEl) landedEl.hidden = false;
    if (skipBtn) skipBtn.hidden = true;
    root.classList.add('is-landed');
    if (opts.prize.rarity === 'legendary') {
      sheet?.classList.add('chest-legendary-celebrate');
      dim?.classList.add('chest-legendary-flash');
      window.setTimeout(() => {
        sheet?.classList.remove('chest-legendary-celebrate');
        dim?.classList.remove('chest-legendary-flash');
      }, LEGENDARY_CELEBRATION_MS);
    }
    opts.onLanded?.(opts.prize);
  };

  const tick = (now: number) => {
    if (landed) return;
    if (!start) start = now;
    const t = Math.min(1, (now - start) / duration);
    const eased = reelEase(t);
    // Overshoot a bit then settle: start from index 0 toward prizeIndex.
    const idx = eased * prizeIndex;
    if (!track) return;
    const { slotSize, gap, windowWidth } = measure();
    const x = reelOffsetPx(idx, slotSize, gap, windowWidth);
    track.style.transform = `translate3d(${x}px,0,0)`;
    if (t >= 1) {
      finish();
      return;
    }
    raf = requestAnimationFrame(tick);
  };

  const skip = () => {
    if (landed) return;
    finish();
  };

  // Initial paint at start of strip.
  setOffset(0);
  if (instant) {
    finish();
  } else {
    raf = requestAnimationFrame(tick);
    if (opts.sweep) {
      if (skipBtn) skipBtn.hidden = false;
    } else {
      skipTimer = window.setTimeout(() => {
        if (!landed && skipBtn) skipBtn.hidden = false;
      }, REEL_SKIP_DELAY_MS);
    }
  }

  return {
    skip,
    destroy: () => {
      if (raf) cancelAnimationFrame(raf);
      if (skipTimer) window.clearTimeout(skipTimer);
      sheet?.classList.remove('chest-legendary-celebrate');
      dim?.classList.remove('chest-legendary-flash');
    },
    get landed() {
      return landed;
    },
  };
}

/** Exported for tests — rarity → duration table. */
export function chestReelDurationFor(rarity: RarityId): number {
  return reelDurationMs(rarity);
}
