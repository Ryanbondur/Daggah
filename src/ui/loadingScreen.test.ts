import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STAGE_TASK_WEIGHT } from './loadProgress';
import { BOOT_WEIGHT, FLAVOR_LINES, campUrls, classArtUrls, criticalUiUrls, heavySceneUrls } from './loadingScreen';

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
