/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { rollItem } from '../data/gear';
import { REEL_DURATION_MS } from '../game/dungeonChestReel';
import { mulberry32 } from '../game/rng';
import { dungeonChestReelHtml, mountDungeonChestReel } from './dungeonChestReel';

describe('dungeonChestReel UI', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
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

  it('instant / reduced-motion lands on the prize id', () => {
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
    const handle = mountDungeonChestReel(root, { loot, prize, instant: true });
    expect(handle.landed).toBe(true);
    expect(root.dataset.prizeId).toBe(prize.id);
    expect(root.classList.contains('is-landed')).toBe(true);
    expect(root.querySelector('.dungeon-chest-landed')?.hasAttribute('hidden')).toBe(false);
    handle.destroy();
  });

  it('Skip lands on the correct prize before the spin finishes', () => {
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
      onLanded: (p) => {
        landedId = p.id;
      },
    });
    expect(handle.landed).toBe(false);
    // One frame so the spin is "running", then Skip.
    rafCbs[0]?.(performance.now());
    handle.skip();
    expect(handle.landed).toBe(true);
    expect(landedId).toBe(prize.id);
    expect(REEL_DURATION_MS.rare).toBeGreaterThan(0);
    handle.destroy();
  });
});
