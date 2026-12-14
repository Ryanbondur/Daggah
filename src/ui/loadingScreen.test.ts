import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as safeImage from './safeImage';
import { STAGE_TASK_WEIGHT, activeProgress, reportLoad, setActiveProgress } from './loadProgress';
import {
  BOOT_WEIGHT,
  FLAVOR_LINES,
  bootScreenFinished,
  campUrls,
  classArtUrls,
  criticalUiUrls,
  heavySceneUrls,
  openBootScreen,
  prefetchHeavyScene,
  resetBootScreenForTests,
} from './loadingScreen';

afterEach(() => {
  resetBootScreenForTests();
  setActiveProgress(null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('boot copy and weights', () => {
  it('keeps flavor to one short line without dashes', () => {
    expect(FLAVOR_LINES.length).toBeGreaterThan(6);
    for (const line of FLAVOR_LINES) {
      expect(line).not.toMatch(/[—–]/);
      const words = line.split(/\s+/).filter(Boolean);
      expect(words.length).toBeLessThanOrEqual(12);
      expect(words.length).toBeGreaterThan(3);
    }
  });

  it('weights fonts, UI, class art, camp, save, cloud, and the stage preload', () => {
    expect(Object.values(BOOT_WEIGHT).reduce((sum, weight) => sum + weight, 0)).toBe(100);
    expect(BOOT_WEIGHT.stage).toBe(STAGE_TASK_WEIGHT);
    expect(criticalUiUrls().some((url) => url.includes('gargoyle'))).toBe(true);
    expect(classArtUrls()).toHaveLength(4);
    expect(campUrls()[0]).toContain('camp-tent-fire');
  });

  it('names the textures clan, raid, and dungeon entry actually show', () => {
    expect(heavySceneUrls('clan').join(' ')).toContain('bg-clan-arena.jpg');
    const raid = heavySceneUrls('raid').join(' ');
    expect(raid).toContain('bg-clan-arena.jpg');
    expect(raid).toContain('boss-daggah-hungering');
    const apex = heavySceneUrls('dungeon', 'nightscar-apex').join(' ');
    expect(apex).toContain('bg-nightscar-depths.jpg');
    expect(apex).toContain('boss-daggah-hungering');
    expect(heavySceneUrls('dungeon', 'missing-dungeon').some((url) => url.includes('hero-rogue'))).toBe(true);
  });
});

describe('boot screen markup', () => {
  const html = readFileSync(resolve(import.meta.dirname, '../../index.html'), 'utf8');
  const css = readFileSync(resolve(import.meta.dirname, 'loadingScreen.css'), 'utf8');

  it('is in the document before the module script, with a real progressbar', () => {
    expect(html.indexOf('id="boot-screen"')).toBeLessThan(html.indexOf('/src/main.ts'));
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="0"');
    expect(html).toContain('aria-valuemin="0"');
    expect(html).toContain('aria-valuemax="100"');
    expect(html).toContain('boot-port-1x.webp 1x');
    expect(html).toContain('boot-port-3x.webp 3x');
    expect(html).toContain('boot-land-1x.webp 1x');
    expect(html).toContain('boot-land-3x.webp 3x');
  });

  it('scales from the short side and honors safe area and reduced motion', () => {
    expect(css).toMatch(/svmin/);
    expect(css).toMatch(/safe-area-inset-bottom/);
    expect(css).toMatch(/prefers-reduced-motion:\s*reduce/);
    expect(css).toContain('#boot-screen[hidden]');
  });
});

describe('boot plate stays cold-boot only', () => {
  const uiIndex = readFileSync(resolve(import.meta.dirname, 'index.ts'), 'utf8');
  const loadingSrc = readFileSync(resolve(import.meta.dirname, 'loadingScreen.ts'), 'utf8');
  const mainSrc = readFileSync(resolve(import.meta.dirname, '../main.ts'), 'utf8');

  it('opens the plate from main cold boot only', () => {
    expect(mainSrc).toContain('openBootScreen()');
    expect(mainSrc).toContain('await screen.finish()');
    expect(uiIndex).not.toContain('openBootScreen');
    expect(uiIndex).not.toContain('ensureHeavyScene');
  });

  it('prefetches dungeon, raid, and clan textures without awaiting a plate', () => {
    expect(uiIndex).toContain("prefetchHeavyScene('dungeon'");
    expect(uiIndex).toContain("prefetchHeavyScene('raid')");
    expect(uiIndex).toContain("prefetchHeavyScene('clan')");
    expect(uiIndex).not.toMatch(/await\s+prefetchHeavyScene/);
    expect(uiIndex).not.toMatch(/prefetchHeavyScene\([^)]*\)\.then/);
    expect(uiIndex).not.toMatch(/prefetchHeavyScene\([^)]*\)\.finally/);
    expect(loadingSrc).not.toContain('ensureHeavy(');
    expect(loadingSrc).not.toContain('runScene(');
    expect(loadingSrc).not.toContain('private reveal(');
    expect(loadingSrc).not.toContain('SCENE_REVEAL_MS');
  });

  it('finish clears the active progress session so later reportLoad is quiet', async () => {
    const root = {
      hidden: false,
      classList: { add: vi.fn(), remove: vi.fn() },
      setAttribute: vi.fn(),
      removeAttribute: vi.fn(),
      querySelector: (sel: string) => {
        if (sel === '.boot-bar-fill') return { style: { transform: '' } };
        if (sel === '.boot-pct') return { textContent: '0%' };
        if (sel === '.boot-bar') return { setAttribute: vi.fn() };
        return null;
      },
    };
    const flavor = { hidden: false, textContent: '', style: { opacity: '1' } };
    const status = { hidden: true };
    const retry = { hidden: true, focus: vi.fn(), addEventListener: vi.fn() };
    const app = { setAttribute: vi.fn(), removeAttribute: vi.fn() };
    let raf = 0;

    const matchMedia = () => ({ matches: true });
    const setTimeoutStub = ((fn: TimerHandler) => {
      if (typeof fn === 'function') queueMicrotask(() => (fn as () => void)());
      return 1;
    }) as typeof setTimeout;
    const requestAnimationFrameStub = (cb: FrameRequestCallback) => {
      raf += 1;
      queueMicrotask(() => cb(10_000));
      return raf;
    };
    vi.stubGlobal('document', {
      getElementById: (id: string) => {
        if (id === 'boot-screen') return root;
        if (id === 'boot-flavor') return flavor;
        if (id === 'boot-status') return status;
        if (id === 'boot-retry') return retry;
        if (id === 'app') return app;
        return null;
      },
      fonts: undefined,
    });
    vi.stubGlobal('performance', { now: () => 10_000 });
    vi.stubGlobal('requestAnimationFrame', requestAnimationFrameStub);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal('matchMedia', matchMedia);
    vi.stubGlobal('setTimeout', setTimeoutStub);
    vi.stubGlobal('clearTimeout', vi.fn());
    vi.stubGlobal('setInterval', () => 1);
    vi.stubGlobal('clearInterval', vi.fn());
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('window', {
      matchMedia,
      setTimeout: setTimeoutStub,
      clearTimeout: vi.fn(),
      setInterval: () => 1,
      clearInterval: vi.fn(),
      requestAnimationFrame: requestAnimationFrameStub,
      cancelAnimationFrame: vi.fn(),
      performance: { now: () => 10_000 },
      navigator: { onLine: true },
    });

    expect(bootScreenFinished()).toBe(false);
    const screen = openBootScreen();
    expect(activeProgress()).not.toBeNull();
    for (const id of ['save', 'session', 'cloud', 'season', 'fonts', 'ui', 'classes', 'camp', 'stage']) {
      screen.settle(id, 1);
    }

    await screen.finish();

    expect(bootScreenFinished()).toBe(true);
    expect(root.hidden).toBe(true);
    expect(activeProgress()).toBeNull();
    reportLoad('stage', 0.5, 4);
    expect(activeProgress()).toBeNull();
  });

  it('prefetchHeavyScene kicks image preloads without revealing the plate', () => {
    const spy = vi.spyOn(safeImage, 'preloadImage').mockResolvedValue(true);
    const root = {
      hidden: true,
      setAttribute: vi.fn(),
      classList: { add: vi.fn(), remove: vi.fn() },
    };
    vi.stubGlobal('document', {
      getElementById: (id: string) => (id === 'boot-screen' ? root : null),
    });

    prefetchHeavyScene('clan');
    expect(spy.mock.calls.length).toBeGreaterThan(0);
    expect(root.hidden).toBe(true);
    expect(bootScreenFinished()).toBe(false);
  });
});
