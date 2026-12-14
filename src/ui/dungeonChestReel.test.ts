/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { rollItem } from '../data/gear';
import { REEL_DURATION_MS } from '../game/dungeonChestReel';
import { mulberry32 } from '../game/rng';
import { clanChestReelHtml, dungeonChestReelHtml, mountDungeonChestReel } from './dungeonChestReel';
import * as safeImage from './safeImage';

describe('dungeonChestReel UI', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('renders Dungeon chest copy and Skip control', () => {
    const prize = rollItem(mulberry32(4), {
      gearLevel: 10,
      rarity: 'legendary',
      slot: 'weapon',
      setId: 'ember-raider',
      heroClass: 'Warrior',
    });
    const html = dungeonChestReelHtml(prize, true);
    expect(html).toContain('Dungeon chest');
    expect(html).toContain('data-action="chest-skip"');
    expect(html).not.toMatch(/case|unbox/i);
    expect(html).toContain('Best find of the run');
  });

  it('renders Clan chest / War spoils copy for 4v4', () => {
    const prize = rollItem(mulberry32(8), {
      gearLevel: 18,
      rarity: 'epic',
      slot: 'helmet',
      setId: 'nightscar-regalia',
      heroClass: 'Warrior',
    });
    prize.warforged = true;
    const html = clanChestReelHtml(prize);
    expect(html).toContain('Clan chest');
    expect(html).toContain('War spoils');
    expect(html).toContain('Warforged');
    expect(html).not.toMatch(/case|unbox/i);
  });

  it('instant / reduced-motion lands on the prize id after preload', async () => {
    vi.spyOn(safeImage, 'preloadImages').mockResolvedValue(undefined);
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockReturnValue({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }),
    );
    const prize = rollItem(mulberry32(5), {
      gearLevel: 10,
      rarity: 'epic',
      slot: 'chest',
      setId: 'ember-raider',
      heroClass: 'Warrior',
    });
    const loot = [
      rollItem(mulberry32(6), { gearLevel: 10, rarity: 'common', slot: 'ring', heroClass: 'Warrior' }),
      prize,
    ];
    document.body.innerHTML = `<div class="dim"><div class="sheet">${dungeonChestReelHtml(prize, false)}</div></div>`;
    const root = document.querySelector('.dungeon-chest') as HTMLElement;
    const handle = mountDungeonChestReel(root, { loot, prize, instant: true, heroClass: 'Warrior' });
    await vi.waitFor(() => expect(handle.landed).toBe(true));
    expect(root.dataset.prizeId).toBe(prize.id);
    expect(root.classList.contains('is-landed')).toBe(true);
    expect(root.querySelector('.dungeon-chest-landed')?.hasAttribute('hidden')).toBe(false);
    handle.destroy();
  });

  it('Skip lands on the correct prize before the spin finishes', async () => {
    vi.spyOn(safeImage, 'preloadImages').mockResolvedValue(undefined);
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockReturnValue({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    );
    const rafCbs: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafCbs.push(cb);
      return rafCbs.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});

    const prize = rollItem(mulberry32(7), {
      gearLevel: 10,
      rarity: 'rare',
      slot: 'helmet',
      setId: 'ember-raider',
      heroClass: 'Warrior',
    });
    const loot = [prize];
    document.body.innerHTML = `<div class="dim"><div class="sheet">${dungeonChestReelHtml(prize, true)}</div></div>`;
    const root = document.querySelector('.dungeon-chest') as HTMLElement;
    let landedId = '';
    const handle = mountDungeonChestReel(root, {
      loot,
      prize,
      sweep: true,
      heroClass: 'Warrior',
      onLanded: (p) => {
        landedId = p.id;
      },
    });
    await vi.waitFor(() => expect(rafCbs.length).toBeGreaterThan(0));
    expect(handle.landed).toBe(false);
    rafCbs[0]?.(performance.now());
    handle.skip();
    expect(handle.landed).toBe(true);
    expect(landedId).toBe(prize.id);
    expect(REEL_DURATION_MS.rare).toBeGreaterThanOrEqual(5000);
    handle.destroy();
  });

  it('respects muted by not throwing on land FX', async () => {
    vi.spyOn(safeImage, 'preloadImages').mockResolvedValue(undefined);
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockReturnValue({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    );
    const prize = rollItem(mulberry32(9), {
      gearLevel: 10,
      rarity: 'legendary',
      slot: 'weapon',
      setId: 'ember-raider',
      heroClass: 'Warrior',
    });
    document.body.innerHTML = `<div class="dim"><div class="sheet">${dungeonChestReelHtml(prize, true)}</div></div>`;
    const root = document.querySelector('.dungeon-chest') as HTMLElement;
    const handle = mountDungeonChestReel(root, {
      loot: [prize],
      prize,
      muted: true,
      haptics: false,
      instant: true,
      heroClass: 'Warrior',
    });
    await vi.waitFor(() => expect(handle.landed).toBe(true));
    handle.destroy();
  });

  it('preloads icon URLs before painting the strip', async () => {
    const preload = vi.spyOn(safeImage, 'preloadImages').mockResolvedValue(undefined);
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockReturnValue({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    );
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const prize = rollItem(mulberry32(8), {
      gearLevel: 10,
      rarity: 'epic',
      slot: 'weapon',
      setId: 'ember-raider',
      heroClass: 'Warrior',
    });
    document.body.innerHTML = `<div class="dim"><div class="sheet">${dungeonChestReelHtml(prize, true)}</div></div>`;
    const root = document.querySelector('.dungeon-chest') as HTMLElement;
    const handle = mountDungeonChestReel(root, {
      loot: [prize],
      prize,
      sweep: true,
      heroClass: 'Warrior',
    });
    expect(preload).toHaveBeenCalled();
    const urls = preload.mock.calls[0]![0] as string[];
    expect(urls.length).toBeGreaterThan(0);
    await vi.waitFor(() => expect(root.querySelectorAll('.dungeon-chest-slot').length).toBeGreaterThan(10));
    handle.destroy();
  });
});
