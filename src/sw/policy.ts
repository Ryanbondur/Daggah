/**
 * Pure decisions for the production service worker.
 * The published host (daggah.apps.grok.bot) sends
 * `cache-control: public, max-age=0, must-revalidate` on static files and
 * does not gzip or brotli them. API routes can set their own cache headers.
 * This module stays free of service-worker globals so the rules can be tested
 * under node.
 */

export const CACHE_PREFIX = 'daggah-';
export const KILL_STORAGE_KEY = 'daggah.sw';

/** Headers that mean the request is authenticated. Never cache these. */
export const SENSITIVE_HEADERS = [
  'authorization',
  'x-daggah-session',
  'x-daggah-account-code',
  'x-daggah-guest-secret',
] as const;

const HASHED_ASSET = /\/assets\/[^/?#]+-[A-Za-z0-9_-]{8,}\.[A-Za-z0-9]+$/;

/** Vite content-hashed build output, not a public image path. */
export function isHashedBuildAsset(pathname: string): boolean {
  return HASHED_ASSET.test(pathname);
}

/** `/api/...` at the site root or under a Vite `base` such as `/Daggah/api/...`. */
export function isApiPath(pathname: string): boolean {
  return /(?:^|\/)api(?:\/|$)/.test(pathname);
}

export function isAssetPath(pathname: string): boolean {
  return /(?:^|\/)assets(?:\/|$)/.test(pathname);
}

export function isServiceWorkerScript(pathname: string): boolean {
  return /\/sw\.js$/.test(pathname);
}

export function shouldBypassCache(input: {
  method: string;
  pathname: string;
  headers: Iterable<readonly [string, string]>;
}): boolean {
  if (input.method.toUpperCase() !== 'GET') return true;
  if (isApiPath(input.pathname)) return true;
  if (isServiceWorkerScript(input.pathname)) return true;
  for (const [name, value] of input.headers) {
    if (!value) continue;
    const lower = name.toLowerCase();
    if (lower === 'range') return true;
    if ((SENSITIVE_HEADERS as readonly string[]).includes(lower)) return true;
  }
  return false;
}

export function isNavigation(mode: string, destination: string): boolean {
  return mode === 'navigate' || destination === 'document';
}

/** Hashed `/assets/...` URLs referenced by a built index.html. */
export function extractHashedAssetUrls(html: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const re = /(?:src|href)\s*=\s*["']([^"']+)["']/gi;
  for (const match of html.matchAll(re)) {
    const raw = match[1];
    if (!raw) continue;
    const path = raw.split(/[?#]/)[0] ?? raw;
    if (!isHashedBuildAsset(path) || seen.has(path)) continue;
    seen.add(path);
    out.push(path);
  }
  return out;
}

/**
 * A cached index is safe to serve only when every hashed asset it needs is
 * already in the cache. An empty list is not a shell.
 */
export function shellIsServable(needed: readonly string[], cached: ReadonlySet<string>): boolean {
  if (needed.length === 0) return false;
  return needed.every((url) => cached.has(url));
}

export function cacheName(version: string): string {
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(version)) throw new Error('bad cache version');
  return `${CACHE_PREFIX}${version}`;
}

/** Old versioned caches only. Leave every other cache name alone. */
export function cachesToDelete(keys: readonly string[], current: string): string[] {
  return keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== current);
}

export interface RegistrationDecision {
  action: 'wipe' | 'register';
  /** `'off'` persists the kill switch, `null` clears it, `undefined` leaves storage. */
  storage: 'off' | null | undefined;
}

/**
 * Whether this document should register `sw.js`.
 * Vite dev is detected by the caller (the `/src/main.ts` script tag).
 * `?sw=off` sticks until `?sw=on`.
 */
export function registrationDecision(input: {
  isViteDev: boolean;
  search: string;
  stored: string | null;
}): RegistrationDecision {
  const query = input.search.startsWith('?') ? input.search.slice(1) : input.search;
  const flag = new URLSearchParams(query).get('sw');
  if (input.isViteDev) return { action: 'wipe', storage: undefined };
  if (flag === 'off') return { action: 'wipe', storage: 'off' };
  if (flag === 'on') return { action: 'register', storage: null };
  if (input.stored === 'off') return { action: 'wipe', storage: undefined };
  return { action: 'register', storage: undefined };
}
