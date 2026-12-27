/**
 * Safe `<img>` loading.
 *
 * Root cause of the broken-image icon (Clan Victory AI portrait, and the same
 * pattern in other menus): portraits and icons are raw `<img>` tags with no
 * error path. The player's class sprite is already decoded for the HUD, so it
 * paints. The opponent's class is often requested for the first time when a
 * sheet is inserted — or re-requested after a previous load was aborted
 * (class-pick close, queue sheet rewrite, Phaser preload restart). Chromium
 * can remember that cancelled URL as a failed image, and WebKit then paints
 * its blue question-mark icon. Nothing retried, and nothing stood in for the
 * missing pixels.
 *
 * Every shipped asset path resolves (see assetAudit.test.ts). This helper
 * still assumes a load can fail: hide the element until it decodes (so the
 * browser icon never shows), retry the URL once with a stable cache-buster,
 * then show an in-theme class silhouette or crest.
 */
import type { HeroClass } from '../data/types';
import { escapeHtml } from './escape';
import { heroSprite } from './assets';
import { HERO_SPRITE_SIZE, portraitImgStyle } from './portrait';

const RETRY_QUERY = 'retry=1';

/** Clean URLs whose first fetch failed; later tags start on the retry URL. */
const needsRetry = new Set<string>();
/** Clean URLs that failed even after the one retry. */
const failedUrls = new Set<string>();

let installed = false;

export function cleanImageUrl(url: string): string {
  const i = url.indexOf('?');
  return i === -1 ? url : url.slice(0, i);
}

export function retryImageUrl(url: string): string {
  return `${cleanImageUrl(url)}?${RETRY_QUERY}`;
}

/** URL to put in `src`. Uses the retry form once a clean URL has already failed. */
export function preferredImageSrc(url: string): string {
  const clean = cleanImageUrl(url);
  if (!clean || clean.startsWith('data:')) return clean;
  return needsRetry.has(clean) ? retryImageUrl(clean) : clean;
}

export function imageUrlFailed(url: string): boolean {
  return failedUrls.has(cleanImageUrl(url));
}

/** CSS `background-image` value. `none` after a confirmed load failure. */
export function cssImageUrl(url: string): string {
  if (imageUrlFailed(url)) return 'none';
  return `url('${cleanImageUrl(url).replace(/'/g, '')}')`;
}

function svgUri(body: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${body}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const BUST =
  '<circle cx="32" cy="26" r="10" fill="#1a140c"/><path d="M14 58c2-14 8-20 18-20s16 6 18 20" fill="#1a140c"/>';

/** Class bust on the same brown ground as the round portrait frames. */
export function portraitFallbackUri(heroClass: HeroClass): string {
  const hood = `${BUST}<path d="M32 8c-10 2-16 10-16 18 0 3 3 5 6 5v3c0 6 4 10 10 10s10-4 10-10v-3c3 0 6-2 6-5 0-8-6-16-16-18z" fill="#14110e"/>`;
  const eyes = '<circle cx="27" cy="27" r="1.7" fill="#f4e6c8"/><circle cx="37" cy="27" r="1.7" fill="#f4e6c8"/>';
  if (heroClass === 'Warrior') {
    return svgUri(
      `<rect width="64" height="64" fill="#3a2a22"/>${hood}<path d="M18 20h28l-2 8H20z" fill="#d8b45a"/><rect x="24" y="24" width="16" height="3" fill="#1a140c"/>${eyes}<path d="M10 46h12l4-8h12l4 8h12v8H10z" fill="#4a4034"/>`,
    );
  }
  if (heroClass === 'Mage') {
    return svgUri(
      `<rect width="64" height="64" fill="#3a2a22"/>${hood}<path d="M32 4l10 16H22z" fill="#6a4a98"/><circle cx="32" cy="6" r="2" fill="#d8b45a"/>${eyes}<rect x="46" y="18" width="3" height="28" fill="#cbb896"/><circle cx="47.5" cy="16" r="4" fill="#9a4bd0"/>`,
    );
  }
  if (heroClass === 'Ranger') {
    return svgUri(
      `<rect width="64" height="64" fill="#3a2a22"/>${hood}<path d="M16 18c8-6 24-6 32 0" fill="none" stroke="#6a8f4a" stroke-width="3"/>${eyes}<path d="M8 40c10-8 14 2 18 2" fill="none" stroke="#cbb896" stroke-width="2"/><path d="M8 40c6 10 10 12 12 8" fill="none" stroke="#cbb896" stroke-width="2"/>`,
    );
  }
  return svgUri(
    `<rect width="64" height="64" fill="#3a2a22"/>${hood}${eyes}<path d="M44 34l10 14" stroke="#d8b45a" stroke-width="2"/><path d="M20 34l-10 14" stroke="#d8b45a" stroke-width="2"/>`,
  );
}

/** Parchment shield used when a banner or plate image cannot load. */
export function crestFallbackUri(): string {
  return svgUri(
    '<rect width="64" height="64" fill="#3a2a22"/><path d="M32 6l20 8v16c0 12-8 20-20 26C20 50 12 42 12 30V14z" fill="#e6d3a8" stroke="#8a6a3c" stroke-width="2"/><path d="M32 16l4 10h10l-8 6 3 10-9-6-9 6 3-10-8-6h10z" fill="#8a1e1e"/>',
  );
}

/** Small medallion for gear, skill, and nav icons. */
export function iconFallbackUri(): string {
  return svgUri(
    '<rect width="64" height="64" rx="10" fill="#2a2420"/><circle cx="32" cy="32" r="18" fill="none" stroke="#d8b45a" stroke-width="3"/><path d="M32 18l8 14-8 14-8-14z" fill="#d8b45a"/>',
  );
}

export type SafeImgFallback = 'icon' | 'crest';

export interface SafeImgOptions {
  heroClass?: HeroClass;
  fallback?: SafeImgFallback;
  className?: string;
  id?: string;
  alt?: string;
  style?: string;
  /** Reserved box. CSS may override; the ratio holds the layout before decode. */
  width?: number;
  height?: number;
  fetchPriority?: 'high' | 'low' | 'auto';
}

function fallbackUri(opts: SafeImgOptions): string {
  if (opts.heroClass) return portraitFallbackUri(opts.heroClass);
  if (opts.fallback === 'crest') return crestFallbackUri();
  return iconFallbackUri();
}

/**
 * `<img>` that cannot show the browser broken-image icon.
 * Install {@link installSafeImageHandler} once before any of these are parsed.
 */
export function safeImg(src: string, opts: SafeImgOptions = {}): string {
  const clean = cleanImageUrl(src);
  const fallback = fallbackUri(opts);
  const width = opts.width ?? 64;
  const height = opts.height ?? 64;
  const cls = ['safe-img', opts.className].filter(Boolean).join(' ');
  const id = opts.id ? ` id="${escapeHtml(opts.id)}"` : '';
  const style = opts.style ? ` style="${escapeHtml(opts.style)}"` : '';
  const priority = opts.fetchPriority ? ` fetchpriority="${opts.fetchPriority}"` : '';
  // Start the decode on a retained Image before any DOM node can abort it.
  if (clean && !clean.startsWith('data:')) void preloadOne(clean);
  const knownFail = !!clean && !clean.startsWith('data:') && failedUrls.has(clean);
  const initial = knownFail
    ? fallback
    : !clean || clean.startsWith('data:') || ready.has(clean)
      ? preferredImageSrc(clean)
      : '';
  const srcAttr = initial ? ` src="${escapeHtml(initial)}"` : '';
  const retry = initial && initial !== clean && !knownFail ? ' data-retry="1"' : '';
  const gaveUp = knownFail ? ' data-gave-up="1"' : '';
  // Cached / fallback art can paint immediately. Waiting for load hid every icon
  // whenever a pane had to rebuild, which read as camp gear blinking out.
  const already = !!initial && (knownFail || !clean || clean.startsWith('data:') || ready.has(clean));
  const ok = already ? ' data-ok="1"' : '';
  return `<img class="${escapeHtml(cls)}"${id}${srcAttr} data-src="${escapeHtml(clean)}" data-fallback="${escapeHtml(fallback)}"${retry}${gaveUp}${ok} width="${width}" height="${height}" alt="${escapeHtml(opts.alt ?? '')}"${style}${priority} draggable="false" onload="this.dataset.ok='1'" />`;
}

/** Circular class portrait: head-framed sprite, reserved aspect, class silhouette behind it. */
export function portraitImg(heroClass: HeroClass, opts?: { id?: string; className?: string }): string {
  const size = HERO_SPRITE_SIZE[heroClass];
  return safeImg(heroSprite(heroClass), {
    heroClass,
    id: opts?.id,
    className: opts?.className,
    // height:auto lets the width/height attributes supply aspect-ratio only.
    style: `${portraitImgStyle(heroClass)};height:auto`,
    width: size.w,
    height: size.h,
    fetchPriority: 'high',
  });
}

/** Inline style so a round frame shows the class bust while the photo is hidden. */
export function portraitFallbackStyle(heroClass: HeroClass): string {
  return `--portrait-fallback:url('${portraitFallbackUri(heroClass)}')`;
}

function applyImgFallback(img: HTMLImageElement): void {
  const fallback = img.dataset.fallback || crestFallbackUri();
  img.dataset.gaveUp = '1';
  img.onerror = null;
  if ((img.currentSrc || img.src) !== fallback) {
    delete img.dataset.ok;
    img.src = fallback;
  }
}

export function handleSafeImgError(img: HTMLImageElement): void {
  // A re-render removes the node mid-fetch. That abort is not a missing file,
  // and recording it poisons the URL for every later portrait and item icon.
  if (img.isConnected === false) return;
  if (img.dataset.gaveUp === '1') return;
  const clean = img.dataset.src || cleanImageUrl(img.currentSrc || img.src);
  if (img.dataset.retry !== '1' && clean && !clean.startsWith('data:')) {
    img.dataset.retry = '1';
    needsRetry.add(clean);
    ready.delete(clean);
    delete img.dataset.ok;
    img.src = retryImageUrl(clean);
    return;
  }
  if (clean && !clean.startsWith('data:')) {
    failedUrls.add(clean);
    ready.delete(clean);
  }
  applyImgFallback(img);
}

/** Capture load/error for every `.safe-img`, including ones parsed before a listener on the node. */
export function installSafeImageHandler(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  document.addEventListener(
    'error',
    (ev) => {
      const t = ev.target;
      if (t instanceof HTMLImageElement && t.classList.contains('safe-img')) handleSafeImgError(t);
    },
    true,
  );
  document.addEventListener(
    'load',
    (ev) => {
      const t = ev.target;
      if (!(t instanceof HTMLImageElement) || !t.classList.contains('safe-img')) return;
      const clean = t.dataset.src || '';
      const shown = t.currentSrc || t.src;
      if (clean && !clean.startsWith('data:') && !shown.startsWith('data:') && t.naturalWidth > 0) {
        ready.add(clean);
        failedUrls.delete(clean);
      }
      t.dataset.ok = '1';
    },
    true,
  );
  const mo = new MutationObserver((records) => {
    for (const rec of records) {
      rec.addedNodes.forEach((node) => {
        if (node instanceof HTMLImageElement) hydrateSafeImg(node);
        else if (node instanceof Element) node.querySelectorAll('img.safe-img').forEach((img) => hydrateSafeImg(img as HTMLImageElement));
      });
    }
  });
  mo.observe(document.documentElement, { childList: true, subtree: true });
  document.querySelectorAll('img.safe-img').forEach((img) => hydrateSafeImg(img as HTMLImageElement));
}

/** Point an existing safe image at a new URL without restarting a load that already settled. */
export function assignSafeSrc(img: HTMLImageElement, src: string, fallback: string): void {
  const clean = cleanImageUrl(src);
  if (
    img.dataset.src === clean &&
    (img.dataset.ok === '1' || img.dataset.hydrating === '1' || img.dataset.gaveUp === '1')
  ) {
    return;
  }
  img.dataset.src = clean;
  img.dataset.fallback = fallback;
  delete img.dataset.retry;
  delete img.dataset.ok;
  delete img.dataset.gaveUp;
  delete img.dataset.hydrating;
  if (!clean || clean.startsWith('data:') || ready.has(clean)) {
    img.src = preferredImageSrc(clean);
    return;
  }
  if (failedUrls.has(clean)) {
    applyImgFallback(img);
    return;
  }
  img.removeAttribute('src');
  hydrateSafeImg(img);
}

const ready = new Set<string>();
const inflight = new Map<string, Promise<void>>();

function preloadOne(url: string): Promise<void> {
  const clean = cleanImageUrl(url);
  if (!clean || clean.startsWith('data:') || ready.has(clean) || failedUrls.has(clean)) return Promise.resolve();
  const existing = inflight.get(clean);
  if (existing) return existing;
  const promise = new Promise<void>((resolve) => {
    if (typeof Image === 'undefined') {
      resolve();
      return;
    }
    const img = new Image();
    let retried = false;
    const finish = (ok: boolean) => {
      if (ok) {
        ready.add(clean);
        failedUrls.delete(clean);
      } else failedUrls.add(clean);
      inflight.delete(clean);
      resolve();
    };
    img.onload = () => finish(true);
    img.onerror = () => {
      if (!retried) {
        retried = true;
        needsRetry.add(clean);
        img.src = retryImageUrl(clean);
        return;
      }
      finish(false);
    };
    img.src = preferredImageSrc(clean);
  });
  inflight.set(clean, promise);
  return promise;
}

/**
 * Decode images before a screen opens. Holds the `Image` until it settles so a
 * DOM node removed mid-fetch cannot abort the only request for that URL.
 * Resolves even when a URL fails — the safe `<img>` still has a fallback.
 */
/** Drop session load state. Tests only. */
export function clearImageLoadState(): void {
  needsRetry.clear();
  failedUrls.clear();
  ready.clear();
  inflight.clear();
}

function hydrateSafeImg(img: HTMLImageElement): void {
  if (!img.classList.contains('safe-img')) return;
  if (img.dataset.ok === '1' || img.dataset.gaveUp === '1' || img.dataset.hydrating === '1') return;
  if (img.getAttribute('src')) return;
  const clean = img.dataset.src || '';
  if (!clean || clean.startsWith('data:')) return;
  img.dataset.hydrating = '1';
  void preloadOne(clean).then(() => {
    delete img.dataset.hydrating;
    if (img.isConnected === false || img.dataset.src !== clean) return;
    if (img.getAttribute('src')) return;
    if (failedUrls.has(clean)) {
      applyImgFallback(img);
      return;
    }
    img.src = preferredImageSrc(clean);
  });
}

export function preloadImages(urls: Iterable<string>): Promise<void> {
  return Promise.all([...urls].map((url) => preloadOne(url))).then(() => undefined);
}

/** True once a URL has decoded. Data URLs and empty strings are not tracked. */
export function imageUrlReady(url: string): boolean {
  const clean = cleanImageUrl(url);
  return !!clean && !clean.startsWith('data:') && ready.has(clean);
}

/**
 * Decode one URL the same way as {@link preloadImages}, including the single retry.
 * A previous hard failure is cleared so a Retry click can try the network again.
 */
export function preloadImage(url: string): Promise<boolean> {
  const clean = cleanImageUrl(url);
  if (!clean || clean.startsWith('data:')) return Promise.resolve(true);
  if (failedUrls.has(clean)) {
    failedUrls.delete(clean);
    needsRetry.delete(clean);
    inflight.delete(clean);
  }
  return preloadOne(clean).then(() => ready.has(clean));
}

export function battleResultImageUrls(classes: Iterable<HeroClass>, arena: string): string[] {
  const urls = new Set<string>();
  for (const heroClass of classes) urls.add(heroSprite(heroClass));
  if (arena) urls.add(arena);
  return [...urls];
}
