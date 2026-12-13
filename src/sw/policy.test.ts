import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  KILL_STORAGE_KEY,
  cacheName,
  cachesToDelete,
  extractHashedAssetUrls,
  isApiPath,
  isHashedBuildAsset,
  registrationDecision,
  shellIsServable,
  shouldBypassCache,
} from './policy';

// Image filenames are split so the asset audit does not treat these fixtures as shipped art.
const plainSprite = '/assets/sprites/' + 'hero-mage.webp';
const hashedJpeg = '/assets/' + 'tex-parchment-DM87MdSb.jpg';
const shell = `
  <script type="module" crossorigin src="/assets/index-BT4gBx3L.js"></script>
  <link rel="stylesheet" crossorigin href="/assets/index-DiqQsn4Z.css">
  <img src="${plainSprite}">
  <img src="${hashedJpeg}?retry=1">
`;

describe('cache policy', () => {
  it('treats Vite hashed files as immutable build output', () => {
    expect(isHashedBuildAsset('/assets/index-BT4gBx3L.js')).toBe(true);
    expect(isHashedBuildAsset('/assets/phaser-DGgJZIaw.js')).toBe(true);
    expect(isHashedBuildAsset(hashedJpeg)).toBe(true);
    expect(isHashedBuildAsset('/Daggah/assets/index-BT4gBx3L.js')).toBe(true);
    expect(isHashedBuildAsset(plainSprite)).toBe(false);
    expect(isHashedBuildAsset('/assets/ui/' + 'tex-parchment.jpg')).toBe(false);
  });

  it('recognises API paths under the site root and a project-pages base', () => {
    expect(isApiPath('/api/daggah-save')).toBe(true);
    expect(isApiPath('/api/daggah-auth')).toBe(true);
    expect(isApiPath('/Daggah/api/daggah-season')).toBe(true);
    expect(isApiPath('/assets/' + 'api-icon.webp')).toBe(false);
  });

  it('never caches API calls, auth headers, partial responses, or the worker script', () => {
    expect(shouldBypassCache({ method: 'GET', pathname: '/assets/phaser-DGgJZIaw.js', headers: [] })).toBe(false);
    expect(shouldBypassCache({ method: 'GET', pathname: '/api/daggah-save', headers: [] })).toBe(true);
    expect(shouldBypassCache({ method: 'PUT', pathname: '/api/daggah-save', headers: [] })).toBe(true);
    expect(shouldBypassCache({ method: 'POST', pathname: '/api/daggah-auth', headers: [] })).toBe(true);
    expect(shouldBypassCache({ method: 'GET', pathname: '/api/daggah-auth', headers: [] })).toBe(true);
    expect(
      shouldBypassCache({
        method: 'GET',
        pathname: '/assets/index-BT4gBx3L.js',
        headers: [['Authorization', 'Bearer secret']],
      }),
    ).toBe(true);
    expect(
      shouldBypassCache({
        method: 'GET',
        pathname: '/assets/index-BT4gBx3L.js',
        headers: [['X-Daggah-Session', 'token']],
      }),
    ).toBe(true);
    expect(
      shouldBypassCache({
        method: 'GET',
        pathname: '/assets/index-BT4gBx3L.js',
        headers: [['x-daggah-guest-secret', 'secret']],
      }),
    ).toBe(true);
    expect(
      shouldBypassCache({
        method: 'GET',
        pathname: '/assets/' + 'hero.webp',
        headers: [['Range', 'bytes=0-10']],
      }),
    ).toBe(true);
    expect(shouldBypassCache({ method: 'GET', pathname: '/sw.js', headers: [] })).toBe(true);
  });

  it('reads hashed assets out of a built index and ignores plain images', () => {
    expect(extractHashedAssetUrls(shell)).toEqual([
      '/assets/index-BT4gBx3L.js',
      '/assets/index-DiqQsn4Z.css',
      hashedJpeg,
    ]);
  });

  it('refuses a shell whose hashed assets are not all cached', () => {
    const needed = ['/assets/index-BT4gBx3L.js', '/assets/phaser-DGgJZIaw.js'];
    expect(shellIsServable(needed, new Set(['/assets/index-BT4gBx3L.js']))).toBe(false);
    expect(shellIsServable(needed, new Set(needed))).toBe(true);
    expect(shellIsServable([], new Set(['/assets/index-BT4gBx3L.js']))).toBe(false);
  });

  it('names caches by version and only deletes older daggah caches', () => {
    expect(cacheName('ab12cd34')).toBe('daggah-ab12cd34');
    expect(() => cacheName('../x')).toThrow(/bad cache version/);
    expect(cachesToDelete(['daggah-old', 'daggah-new', 'workbox-precache'], 'daggah-new')).toEqual([
      'daggah-old',
    ]);
  });

  it('keeps the kill switch off the dev server and sticky across loads', () => {
    expect(KILL_STORAGE_KEY).toBe('daggah.sw');
    expect(registrationDecision({ isViteDev: true, search: '', stored: null })).toEqual({
      action: 'wipe',
      storage: undefined,
    });
    expect(registrationDecision({ isViteDev: false, search: '?sw=off', stored: null })).toEqual({
      action: 'wipe',
      storage: 'off',
    });
    expect(registrationDecision({ isViteDev: false, search: '', stored: 'off' })).toEqual({
      action: 'wipe',
      storage: undefined,
    });
    expect(registrationDecision({ isViteDev: false, search: '?sw=on', stored: 'off' })).toEqual({
      action: 'register',
      storage: null,
    });
    expect(registrationDecision({ isViteDev: false, search: '', stored: null })).toEqual({
      action: 'register',
      storage: undefined,
    });
  });

  it('registers from index.html after the dev module tag, with a kill switch', () => {
    const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
    const moduleAt = html.indexOf('src="/src/main.ts"');
    const registerAt = html.indexOf("register('sw.js'");
    expect(moduleAt).toBeGreaterThan(-1);
    expect(registerAt).toBeGreaterThan(moduleAt);
    expect(html).toContain("localStorage.getItem('daggah.sw')");
    expect(html).toContain("postMessage({ type: 'KILL' })");
    expect(html).toContain('/src/main.ts');
  });
});
