/**
 * Production service worker. Emitted as `/sw.js` by vite-plugin-sw.
 *
 * The host cannot set a long cache or compress static files, so repeat
 * visits read the hashed build from the Cache API. An open tab keeps its
 * current worker until it closes; the next visit activates the new one.
 * API, auth, and the worker script itself are never cached. A cached
 * index is served only when every precached file is present.
 */
import {
  CACHE_PREFIX,
  cacheName,
  cachesToDelete,
  extractHashedAssetUrls,
  isApiPath,
  isAssetPath,
  isHashedBuildAsset,
  isNavigation,
  shellIsServable,
  shouldBypassCache,
} from './policy';

declare const __DAGGAH_SW_VERSION__: string;
declare const __DAGGAH_SW_PRECACHE__: readonly string[];
declare const __DAGGAH_SW_INDEX__: string;

const VERSION = __DAGGAH_SW_VERSION__;
const CACHE = cacheName(VERSION);
const PRECACHE = __DAGGAH_SW_PRECACHE__;
const INDEX_HTML = __DAGGAH_SW_INDEX__;

interface WorkerScope {
  location: { origin: string };
  registration: { active: unknown; unregister(): Promise<boolean> };
  skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void> };
  addEventListener(type: string, listener: (event: WorkerEvent) => void): void;
}

interface WorkerPort {
  postMessage(message: unknown): void;
}

interface WorkerEvent {
  request?: Request;
  data?: unknown;
  ports?: ReadonlyArray<WorkerPort>;
  source?: WorkerPort | null;
  waitUntil(promise: Promise<unknown>): void;
  respondWith(response: Promise<Response> | Response): void;
}

const scope = self as unknown as WorkerScope;
const filling = new Map<string, Promise<void>>();
const revalidateQueue: Array<() => void> = [];
let revalidateActive = 0;

function absolute(path: string): string {
  return new URL(path, scope.location.origin).href;
}

function htmlResponse(html: string, status: number): Response {
  return new Response(html, {
    status,
    headers: { 'content-type': status === 200 ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function offlineMissing(): Response {
  return htmlResponse('Offline, and this cached page is missing files. Reconnect to play.', 503);
}

async function offlineShell(): Promise<Response> {
  const cache = await caches.open(CACHE);
  const needed = [...new Set([...extractHashedAssetUrls(INDEX_HTML), ...PRECACHE])].filter((path) =>
    /\.(?:js|css)$/i.test(path),
  );
  const hits = new Set<string>();
  for (const path of needed) {
    if (await cache.match(absolute(path))) hits.add(path);
  }
  if (!shellIsServable(needed, hits)) return offlineMissing();
  return htmlResponse(INDEX_HTML, 200);
}

async function networkFirstNavigation(request: Request): Promise<Response> {
  try {
    const fresh = await fetch(request);
    if (fresh.ok) return fresh;
  } catch {
    // Offline or a dropped connection. Fall through to the precached shell.
  }
  return offlineShell();
}

function enqueueRevalidate(task: () => Promise<void>): void {
  const run = (): void => {
    revalidateActive += 1;
    task()
      .catch(() => undefined)
      .finally(() => {
        revalidateActive -= 1;
        const next = revalidateQueue.shift();
        if (next) next();
      });
  };
  if (revalidateActive < 2) run();
  else revalidateQueue.push(run);
}

function immutableScript(pathname: string): boolean {
  return isHashedBuildAsset(pathname) && /\.(?:js|css)$/i.test(pathname);
}

async function staleWhileRevalidate(request: Request, pathname: string): Promise<Response> {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreVary: true });
  // Hashed JS and CSS cannot change at this URL. Skip the background
  // revalidation so a warm load does not open a hundred connections.
  if (cached && immutableScript(pathname)) return cached;

  const refresh = async (): Promise<Response | undefined> => {
    const headers = new Headers();
    const etag = cached?.headers.get('etag');
    if (etag) headers.set('if-none-match', etag);
    const fresh = await fetch(request.url, { method: 'GET', headers, credentials: 'same-origin', cache: 'no-cache' });
    if (fresh.status === 304) return cached;
    if (fresh.ok && fresh.type === 'basic' && fresh.status !== 206) {
      await cache.put(request, fresh.clone());
    }
    return fresh;
  };

  if (cached) {
    enqueueRevalidate(async () => {
      await refresh();
    });
    return cached;
  }

  try {
    const fresh = await refresh();
    if (fresh) return fresh;
  } catch {
    // Network failed and there was nothing cached.
  }
  return new Response('Offline', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
}

async function fillOne(cache: Cache, path: string): Promise<void> {
  const url = absolute(path);
  const existing = filling.get(url);
  if (existing) return existing;
  const task = (async () => {
    if (await cache.match(url)) return;
    await cache.add(url);
  })().finally(() => {
    filling.delete(url);
  });
  filling.set(url, task);
  return task;
}

async function fillGaps(paths: readonly string[]): Promise<void> {
  const wanted = new Set(PRECACHE);
  const cache = await caches.open(CACHE);
  for (const path of paths) {
    if (!wanted.has(path)) continue;
    try {
      await fillOne(cache, path);
    } catch {
      // The file is not on the network yet. A later quiet period retries.
    }
  }
}

scope.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const updating = scope.registration.active != null;
    if (updating) {
      // A playing session still has the previous worker. Download the new
      // hashed build into this version's cache without taking the page over.
      const cache = await caches.open(CACHE);
      await cache.addAll(PRECACHE.map(absolute));
      return;
    }
    await scope.skipWaiting();
  })());
});

scope.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(cachesToDelete(keys, CACHE).map((key) => caches.delete(key)));
    await scope.clients.claim();
  })());
});

scope.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  const message = data as { type?: string; paths?: unknown };
  if (message.type === 'KILL') {
    event.waitUntil((async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX)).map((key) => caches.delete(key)));
      await scope.registration.unregister();
    })());
    return;
  }
  if (message.type === 'VERSION') {
    const port = event.ports?.[0] ?? event.source;
    port?.postMessage({ type: 'VERSION', version: VERSION, cache: CACHE });
    return;
  }
  if (message.type === 'FILL_GAPS' && Array.isArray(message.paths)) {
    const paths = message.paths.filter((path): path is string => typeof path === 'string');
    event.waitUntil(fillGaps(paths));
  }
});

scope.addEventListener('fetch', (event) => {
  const request = event.request;
  if (!request) return;
  const url = new URL(request.url);
  if (url.origin !== scope.location.origin) return;
  if (shouldBypassCache({ method: request.method, pathname: url.pathname, headers: request.headers })) return;
  if (isApiPath(url.pathname)) return;
  if (isNavigation(request.mode, request.destination)) {
    event.respondWith(networkFirstNavigation(request));
    return;
  }
  if (!isAssetPath(url.pathname)) return;
  event.respondWith(staleWhileRevalidate(request, url.pathname));
});
