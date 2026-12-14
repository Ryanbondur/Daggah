import { RARITIES, SETS } from '../data/gear';
import { CAPES } from '../data/capes';
import type { HeroClass, Item, RarityId } from '../data/types';
import { playSfx } from '../game/audio';
import {
  LEGENDARY_CELEBRATION_MS,
  REEL_SKIP_DELAY_MS,
  REEL_SLOT_COUNT,
  buildReelDecoys,
  buildReelStrip,
  reelDurationMs,
  reelOffsetPx,
  reelPosition,
} from '../game/dungeonChestReel';
import { playHaptic } from '../game/haptics';
import { mulberry32, type Rng } from '../game/rng';
import { itemIcon } from './assets';
import { escapeHtml } from './escape';
import { slotHtml } from './items';
import { preloadImages } from './safeImage';

export interface MountDungeonChestReelOpts {
  loot: readonly Item[];
  prize: Item;
  /** Sweep: Skip visible immediately. */
  sweep?: boolean;
  /** Snap without spinning (settings / reduced-motion callers). */
  instant?: boolean;
  muted?: boolean;
  haptics?: boolean;
  heroClass?: HeroClass;
  /** Optional RNG for display-only decoys (defaults to a hash of the prize id). */
  rng?: Rng;
  /** Fired when the pointer crosses a new slot (velocity falls as the reel coasts). */
  onTick?: () => void;
  onLanded?: (prize: Item) => void;
}

export interface DungeonChestReelHandle {
  skip: () => void;
  destroy: () => void;
  readonly landed: boolean;
}

export function prefersReducedMotion(): boolean {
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

function seedFromPrize(prize: Item): number {
  let h = 2166136261;
  for (let i = 0; i < prize.id.length; i++) {
    h ^= prize.id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Markup for the Dungeon / Clan chest block (reel host). */
export function dungeonChestReelHtml(
  prize: Item,
  sweep: boolean,
  opts?: { title?: string; tagline?: string },
): string {
  const { rarity, name } = prizeLabel(prize);
  const title = opts?.title ?? 'Dungeon chest';
  const tagline = opts?.tagline ?? 'Best find of the run';
  const war = prize.warforged ? ' · Warforged' : '';
  return `<div class="dungeon-chest" data-prize-id="${escapeHtml(prize.id)}" data-rarity="${escapeHtml(prize.rarity)}">
    <div class="dungeon-chest-head">
      <h3>${escapeHtml(title)}</h3>
      <button type="button" class="btn stone dungeon-chest-skip" data-action="chest-skip"${sweep ? '' : ' hidden'}>Skip</button>
    </div>
    <p class="tagline">${escapeHtml(tagline)}</p>
    <div class="dungeon-chest-reel" aria-hidden="true">
      <div class="dungeon-chest-window">
        <div class="dungeon-chest-pointer" aria-hidden="true"></div>
        <div class="dungeon-chest-track"></div>
      </div>
    </div>
    <div class="dungeon-chest-landed" hidden>
      <div class="dungeon-chest-prize${prize.rarity === 'legendary' ? ' legendary-land' : ''}">${slotHtml(prize)}</div>
      <p class="dungeon-chest-meta"><b class="rarity-label r-${prize.rarity}">${escapeHtml(rarity)}</b> · ${escapeHtml(name)}${escapeHtml(war)}</p>
    </div>
  </div>`;
}

/** Clan 4v4 scored-win chest — same reel, different copy. */
export function clanChestReelHtml(prize: Item): string {
  return dungeonChestReelHtml(prize, false, {
    title: 'Clan chest',
    tagline: 'War spoils',
  });
}

function landFx(prize: Item, muted: boolean, haptics: boolean): void {
  if (prize.rarity === 'legendary') {
    playSfx('chestLegendary', muted);
    playHaptic('chestLegendary', haptics);
  } else {
    playSfx('chestStop', muted);
    playHaptic('chestStop', haptics);
  }
}

/**
 * Drive the horizontal reel inside a mounted `.dungeon-chest` root.
 * Outcome is already `prize` — animation never re-rolls.
 * Uses transform-only motion; metrics are measured once after icons preload.
 * Tick SFX/haptics fire on slot crossings, so they naturally slow as the reel coasts.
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

  const muted = !!opts.muted;
  const hapticsOn = !!opts.haptics;
  const heroClass = opts.heroClass ?? 'Warrior';
  const rng = opts.rng ?? mulberry32(seedFromPrize(opts.prize));
  const decoys = buildReelDecoys(rng, {
    heroClass,
    gearLevel: opts.prize.gearLevel,
    count: REEL_SLOT_COUNT,
    avoidId: opts.prize.id,
  });
  const { items, prizeIndex } = buildReelStrip(opts.loot, opts.prize, { decoys });

  let landed = false;
  let destroyed = false;
  let raf = 0;
  let skipTimer = 0;
  let start = 0;
  let lastSlot = -1;
  let skipped = false;
  let metrics = { slotSize: 56, gap: 8, windowWidth: 280 };
  const duration = reelDurationMs(opts.prize.rarity);
  const reduced = prefersReducedMotion();
  const instant = !!opts.instant || reduced;

  const applyTransform = (index: number) => {
    if (!track) return;
    const x = reelOffsetPx(index, metrics.slotSize, metrics.gap, metrics.windowWidth);
    track.style.transform = `translate3d(${x}px,0,0)`;
  };

  const refreshMetrics = () => {
    const slot = track?.querySelector('.dungeon-chest-slot') as HTMLElement | null;
    const slotSize = slot?.offsetWidth || 56;
    const styles = track ? getComputedStyle(track) : null;
    const gap = styles ? parseFloat(styles.columnGap || styles.gap || '8') || 8 : 8;
    const windowWidth = windowEl?.clientWidth || 280;
    metrics = { slotSize, gap, windowWidth };
  };

  const finish = () => {
    if (landed) return;
    landed = true;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (skipTimer) window.clearTimeout(skipTimer);
    skipTimer = 0;
    applyTransform(prizeIndex);
    if (track) {
      const slots = track.querySelectorAll('.dungeon-chest-slot');
      slots[prizeIndex]?.classList.add('is-prize');
    }
    if (reelEl) {
      reelEl.classList.add('landed');
      if (reduced || skipped) reelEl.classList.add('snap');
    }
    if (landedEl) landedEl.hidden = false;
    if (skipBtn) skipBtn.hidden = true;
    root.classList.add('is-landed');
    if (reduced) root.classList.add('reduced-motion');

    const celebrate = opts.prize.rarity === 'legendary' && !reduced;
    if (celebrate) {
      sheet?.classList.add('chest-legendary-celebrate');
      dim?.classList.add('chest-legendary-flash');
      window.setTimeout(() => {
        sheet?.classList.remove('chest-legendary-celebrate');
        dim?.classList.remove('chest-legendary-flash');
      }, LEGENDARY_CELEBRATION_MS);
    }
    landFx(opts.prize, muted, hapticsOn);
    opts.onLanded?.(opts.prize);
  };

  const tick = (now: number) => {
    if (landed || destroyed) return;
    if (!start) start = now;
    const t = Math.min(1, (now - start) / duration);
    const idx = reelPosition(t, prizeIndex);
    const slot = Math.floor(idx);
    if (slot !== lastSlot && slot >= 0) {
      lastSlot = slot;
      playSfx('chestTick', muted);
      playHaptic('chestTick', hapticsOn);
      opts.onTick?.();
    }
    applyTransform(idx);
    if (t >= 1) {
      finish();
      return;
    }
    raf = requestAnimationFrame(tick);
  };

  const skip = () => {
    if (landed) return;
    skipped = true;
    finish();
  };

  const startSpin = () => {
    if (destroyed || landed) return;
    refreshMetrics();
    applyTransform(0);
    if (instant) {
      if (reelEl) reelEl.hidden = true;
      finish();
      return;
    }
    raf = requestAnimationFrame(tick);
    if (opts.sweep) {
      if (skipBtn) skipBtn.hidden = false;
    } else {
      skipTimer = window.setTimeout(() => {
        if (!landed && skipBtn) skipBtn.hidden = false;
      }, REEL_SKIP_DELAY_MS);
    }
  };

  // Paint strip after icons are in the safeImg ready-set so cells aren't blank mid-spin.
  const urls = [...new Set(items.map((it) => itemIcon(it)))];
  void preloadImages(urls).then(() => {
    if (destroyed) return;
    if (track) {
      track.innerHTML = items
        .map((it) => `<div class="dungeon-chest-slot">${slotHtml(it)}</div>`)
        .join('');
    }
    startSpin();
  });

  return {
    skip,
    destroy: () => {
      destroyed = true;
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
