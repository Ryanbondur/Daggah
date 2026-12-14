/**
 * Cold-boot loading plate only.
 *
 * The DOM and the critical CSS live in index.html so the first paint is the
 * splash, before this module evaluates. This file drives real progress,
 * the minimum hold, the fade, and the offline Retry state.
 *
 * After {@link BootScreen.finish}, the plate stays hidden. In-game scene
 * switches (dungeons, raids, clan 4v4, camp, on-demand textures) must not
 * reopen it. Warm those textures with {@link prefetchHeavyScene} instead.
 */
import { ENEMIES, getAct, getDungeon, type BackgroundId } from '../data/acts';
import { HERO_CLASSES } from '../data/types';
import stoneUrl from '../assets/ui/tex-stone.jpg';
import parchUrl from '../assets/ui/tex-parchment.jpg';
import { asset, heroSprite, navIcon } from './assets';
import {
  LoadProgress,
  STAGE_TASK_ID,
  STAGE_TASK_WEIGHT,
  advanceDisplayed,
  setActiveProgress,
  shouldOfferRetry,
  type LoadSettle,
} from './loadProgress';
import { preloadImage } from './safeImage';

export const BOOT_WEIGHT = {
  save: 5,
  session: 4,
  cloud: 8,
  season: 4,
  fonts: 14,
  ui: 16,
  classes: 10,
  camp: 8,
  stage: STAGE_TASK_WEIGHT,
} as const;

const BOOT_TIMEOUT_MS = 12_000;
const MIN_BOOT_MS = 600;
const FADE_MS = 420;
const EASE_CAP_MS = 700;
const FLAVOR_MS = 3400;
const PRELOAD_LANES = 4;

/** One line each, in the game's voice. No dashes. */
export const FLAVOR_LINES = [
  'The Hungering does not sleep. Neither should you.',
  'Nightscar keeps its best drops for itself.',
  'Keys return. Spent crystals do not.',
  'Four classes fill a clan. The gate checks.',
  'Warm the fire before the long descent.',
  'A dull blade makes a short story.',
  'Sleep at camp. Wake a little less empty.',
  'The void gate keeps a tally.',
  'Skulls in the rock are not decoration.',
  'One raid attempt. Make the blow count.',
  'Gold buys the shop. It does not buy time.',
  'Swap your cloak before the Apex.',
] as const;

const BG_FILE: Record<BackgroundId, string> = {
  cavern: 'bg-deep-cavern.jpg',
  ember: 'bg-ember-hollow.jpg',
  bone: 'bg-bone-gallery.jpg',
  frost: 'bg-frostvein.jpg',
  mire: 'bg-witchmire.jpg',
  cinder: 'bg-cinderreach.jpg',
  spire: 'bg-ashen-spire.jpg',
  echo: 'bg-echoing-dark.jpg',
  void: 'bg-voidgate.jpg',
  nightscar: 'bg-nightscar-depths.jpg',
  clan: 'bg-clan-arena.jpg',
};

export type HeavyScene = 'clan' | 'raid' | 'dungeon';

export function criticalUiUrls(): string[] {
  return [
    stoneUrl,
    parchUrl,
    asset('ui/gargoyle.webp'),
    asset('ui/hooded-statue.webp'),
    asset('ui/battle-button.webp'),
    navIcon('camp'),
    navIcon('skill'),
    navIcon('adventure'),
    navIcon('clan'),
    navIcon('crystal'),
    navIcon('key'),
    navIcon('gold'),
  ];
}

export function classArtUrls(): string[] {
  return HERO_CLASSES.map((heroClass) => heroSprite(heroClass));
}

export function campUrls(): string[] {
  return [asset('sprites/camp-tent-fire.webp')];
}

/** Textures a heavy scene needs. Used for silent prefetch only. */
export function heavySceneUrls(kind: HeavyScene, dungeonId?: string): string[] {
  const urls = new Set<string>(classArtUrls());
  const addBg = (id: BackgroundId) => urls.add(asset(`bg/${BG_FILE[id]}`));
  const addEnemy = (id: string) => {
    const sprite = ENEMIES[id]?.sprite;
    if (sprite) urls.add(asset(`sprites/${sprite}.webp`));
  };
  if (kind === 'clan') {
    addBg('clan');
  } else if (kind === 'raid') {
    addBg('clan');
    addEnemy('daggah-hungering');
  } else if (dungeonId) {
    try {
      const dungeon = getDungeon(dungeonId);
      const act = getAct(dungeon.actId);
      addBg(dungeonId === 'clan-raid' ? 'clan' : act.bg);
      for (const id of [...act.trash, act.elite, act.boss]) addEnemy(id);
    } catch {
      // Unknown dungeon: class art only. The enter path still continues.
    }
  }
  return [...urls];
}

/**
 * Warm browser-decoded textures for a dungeon, raid, or clan fight without
 * showing the boot plate. Safe to call after cold boot; fire and forget.
 */
export function prefetchHeavyScene(kind: HeavyScene, dungeonId?: string): void {
  for (const url of heavySceneUrls(kind, dungeonId)) void preloadImage(url);
}

/** Test-only: drop the singleton so a fresh cold boot can be exercised. */
export function resetBootScreenForTests(): void {
  singleton = null;
  setActiveProgress(null);
}

type Report = (fraction: number) => void;

interface WorkJob {
  weight: number;
  work: (report: Report) => Promise<unknown>;
}

export interface BootScreen {
  settle(id: string, weight: number): void;
  fail(id: string): void;
  watch(id: string, weight: number, work: (report: Report) => Promise<unknown>): void;
  preload(id: string, weight: number, urls: readonly string[]): void;
  armStage(): void;
  setRetryHook(hook: () => Promise<unknown>): void;
  finish(): Promise<void>;
}

let singleton: BootController | null = null;

export function openBootScreen(): BootScreen {
  if (!singleton) singleton = new BootController();
  return singleton;
}

/** True after the cold-boot plate has faded. Tests and guards use this. */
export function bootScreenFinished(): boolean {
  return singleton?.isFinished() ?? false;
}

class BootController implements BootScreen {
  private tracker = new LoadProgress();
  private jobs = new Map<string, WorkJob>();
  private retryHook: (() => Promise<unknown>) | null = null;
  private criticalOk = 0;
  private criticalAttempted = 0;
  private displayed = 0;
  private pctShown = -1;
  private flavorIndex = 0;
  private flavorTimer = 0;
  private raf = 0;
  private lastFrame = 0;
  private closed = false;
  private finished = false;
  private root: HTMLElement | null;
  private fillEl: HTMLElement | null;
  private pctEl: HTMLElement | null;
  private barEl: HTMLElement | null;
  private flavorEl: HTMLElement | null;
  private statusEl: HTMLElement | null;
  private retryBtn: HTMLButtonElement | null;

  constructor() {
    this.root = document.getElementById('boot-screen');
    this.fillEl = this.root?.querySelector('.boot-bar-fill') ?? null;
    this.pctEl = this.root?.querySelector('.boot-pct') ?? null;
    this.barEl = this.root?.querySelector('.boot-bar') ?? null;
    this.flavorEl = document.getElementById('boot-flavor');
    this.statusEl = document.getElementById('boot-status');
    this.retryBtn = document.getElementById('boot-retry') as HTMLButtonElement | null;
    setActiveProgress(this.tracker);
    this.startLoop();
    this.startFlavor();
  }

  isFinished(): boolean {
    return this.finished;
  }

  settle(id: string, weight: number): void {
    this.tracker.register(id, weight);
    this.tracker.done(id);
  }

  fail(id: string): void {
    if (!this.tracker.has(id)) this.tracker.register(id, 1);
    this.tracker.fail(id);
  }

  watch(id: string, weight: number, work: (report: Report) => Promise<unknown>): void {
    this.jobs.set(id, { weight, work });
    this.startJob(id);
  }

  preload(id: string, weight: number, urls: readonly string[]): void {
    this.watch(id, weight, (report) => this.preloadUrls(urls, report));
  }

  armStage(): void {
    if (!this.tracker.has(STAGE_TASK_ID)) this.tracker.register(STAGE_TASK_ID, STAGE_TASK_WEIGHT);
  }

  setRetryHook(hook: () => Promise<unknown>): void {
    this.retryHook = hook;
  }

  async finish(): Promise<void> {
    if (this.finished) return;
    this.setAppHidden(true);
    for (;;) {
      const result = await this.tracker.whenSettled(BOOT_TIMEOUT_MS);
      if (!this.needsRetry(result, this.criticalOk, this.criticalAttempted)) break;
      await this.showRetry();
      await this.rerun();
    }
    const now = performance.now();
    if (now < MIN_BOOT_MS) await sleep(MIN_BOOT_MS - now);
    await this.easeToFull();
    await this.fade();
    setActiveProgress(null);
    this.finished = true;
  }

  private needsRetry(result: LoadSettle, ok: number, attempted: number): boolean {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    return shouldOfferRetry({
      criticalOk: ok,
      criticalAttempted: attempted,
      offline,
      timedOut: result === 'timeout',
    });
  }

  private startJob(id: string): void {
    const job = this.jobs.get(id);
    if (!job) return;
    this.tracker.register(id, job.weight);
    void Promise.resolve()
      .then(() => job.work((fraction) => this.tracker.set(id, fraction)))
      .then(() => this.tracker.done(id))
      .catch(() => this.tracker.fail(id));
  }

  private async rerun(): Promise<void> {
    this.criticalOk = 0;
    this.criticalAttempted = 0;
    const again: string[] = [];
    for (const id of this.jobs.keys()) {
      if (this.tracker.status(id) === 'done') continue;
      this.tracker.reset(id);
      again.push(id);
    }
    if (this.tracker.has(STAGE_TASK_ID) && this.tracker.status(STAGE_TASK_ID) !== 'done') {
      this.tracker.reset(STAGE_TASK_ID);
      if (this.retryHook) void this.retryHook().catch(() => this.tracker.fail(STAGE_TASK_ID));
    }
    for (const id of again) this.startJob(id);
  }

  private async preloadUrls(urls: readonly string[], report: Report): Promise<void> {
    if (urls.length === 0) {
      report(1);
      return;
    }
    let done = 0;
    let ok = 0;
    await mapPool(urls, PRELOAD_LANES, async (url) => {
      const success = await preloadImage(url);
      if (success) ok += 1;
      done += 1;
      report(done / urls.length);
    });
    this.criticalOk += ok;
    this.criticalAttempted += urls.length;
  }

  private async easeToFull(): Promise<void> {
    if (this.prefersReduced()) {
      this.displayed = Math.max(this.displayed, this.tracker.ratio());
      this.paint();
      return;
    }
    const started = performance.now();
    while (this.displayed < 0.985 && performance.now() - started < EASE_CAP_MS) {
      await sleep(32);
    }
  }

  private async fade(): Promise<void> {
    this.setAppHidden(false);
    this.root?.classList.add('is-done');
    this.root?.setAttribute('aria-busy', 'false');
    await sleep(this.prefersReduced() ? 0 : FADE_MS);
    if (this.root) {
      this.root.hidden = true;
      this.root.setAttribute('aria-hidden', 'true');
    }
    this.closed = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.stopFlavor();
  }

  private showRetry(): Promise<void> {
    if (this.statusEl) this.statusEl.hidden = false;
    if (this.flavorEl) this.flavorEl.hidden = true;
    if (this.retryBtn) this.retryBtn.hidden = false;
    this.root?.setAttribute('aria-busy', 'false');
    this.stopFlavor();
    this.retryBtn?.focus();
    return new Promise((resolve) => {
      const button = this.retryBtn;
      if (!button) {
        resolve();
        return;
      }
      button.addEventListener(
        'click',
        () => {
          this.hideRetry();
          this.root?.setAttribute('aria-busy', 'true');
          this.startFlavor();
          resolve();
        },
        { once: true },
      );
    });
  }

  private hideRetry(): void {
    if (this.statusEl) this.statusEl.hidden = true;
    if (this.retryBtn) this.retryBtn.hidden = true;
    if (this.flavorEl) this.flavorEl.hidden = false;
  }

  private startLoop(): void {
    if (this.raf) return;
    this.closed = false;
    this.lastFrame = performance.now();
    const tick = (now: number) => {
      this.raf = 0;
      if (this.closed) return;
      const dt = Math.min(48, now - this.lastFrame);
      this.lastFrame = now;
      this.displayed = advanceDisplayed(this.displayed, this.tracker.ratio(), dt, this.prefersReduced());
      this.paint();
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private paint(): void {
    if (this.fillEl) this.fillEl.style.transform = `scaleX(${this.displayed.toFixed(4)})`;
    const pct = Math.max(0, Math.min(100, Math.round(this.displayed * 100)));
    if (pct === this.pctShown) return;
    this.pctShown = pct;
    if (this.pctEl) this.pctEl.textContent = `${pct}%`;
    this.barEl?.setAttribute('aria-valuenow', String(pct));
  }

  private startFlavor(): void {
    if (this.flavorTimer || this.prefersReduced() || !this.flavorEl) return;
    this.flavorTimer = window.setInterval(() => {
      this.flavorIndex = (this.flavorIndex + 1) % FLAVOR_LINES.length;
      const el = this.flavorEl;
      if (!el) return;
      el.style.opacity = '0';
      window.setTimeout(() => {
        el.textContent = FLAVOR_LINES[this.flavorIndex] ?? '';
        el.style.opacity = '1';
      }, 160);
    }, FLAVOR_MS);
  }

  private stopFlavor(): void {
    if (!this.flavorTimer) return;
    window.clearInterval(this.flavorTimer);
    this.flavorTimer = 0;
  }

  private prefersReduced(): boolean {
    if (typeof window === 'undefined') return true;
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  }

  private setAppHidden(hidden: boolean): void {
    const app = document.getElementById('app');
    if (!app) return;
    if (hidden) app.setAttribute('aria-hidden', 'true');
    else app.removeAttribute('aria-hidden');
  }
}

async function mapPool<T>(items: readonly T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let index = 0;
  const lanes = Math.min(limit, items.length);
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      for (;;) {
        const current = index;
        index += 1;
        if (current >= items.length) return;
        const item = items[current];
        if (item === undefined) return;
        await fn(item);
      }
    }),
  );
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}
