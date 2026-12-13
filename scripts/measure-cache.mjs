/**
 * Before/after cache measurement, plus the service-worker lifecycle checks.
 *
 * Serves a production build the way daggah.apps.grok.bot does: no gzip/brotli,
 * `cache-control: public, max-age=0, must-revalidate`, etags so a revalidation
 * can be a 304. /api is a local stub (401, private no-store) so guest boot
 * does not depend on the live host.
 *
 *   node scripts/measure-cache.mjs --root /tmp/daggah-before --out before.json
 *   node scripts/measure-cache.mjs --root /tmp/daggah-a --out after.json --lifecycle --alt /tmp/daggah-b
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
const SLOW_4G = {
  offline: false,
  latency: 150,
  downloadThroughput: (1.6 * 1024 * 1024) / 8,
  uploadThroughput: (750 * 1024) / 8,
};
const NO_THROTTLE = { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 };
const OFFLINE = { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 };

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  if (i === -1) return fallback;
  return process.argv[i + 1];
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createStaticServer(getRoot) {
  const apiHits = [];
  let reachable = true;
  let shaping = { latency: 0, bytesPerSec: Infinity, slots: 64 };
  let activeSlots = 0;
  const slotWaiters = [];
  let bucketAt = Date.now();
  let sent = 0;
  const statusCounts = {};

  function acquireSlot() {
    if (activeSlots < shaping.slots) {
      activeSlots += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => slotWaiters.push(resolve));
  }

  function releaseSlot() {
    const next = slotWaiters.shift();
    if (next) next();
    else activeSlots -= 1;
  }

  function note(code, headers, bodyLength) {
    let headerBytes = 24;
    for (const [key, value] of Object.entries(headers)) headerBytes += key.length + String(value).length + 4;
    sent += headerBytes + bodyLength;
    statusCounts[code] = (statusCounts[code] ?? 0) + 1;
  }

  async function deliver(res, code, headers, body) {
    await acquireSlot();
    try {
      if (shaping.latency) await sleep(shaping.latency);
      const payload = body ?? Buffer.alloc(0);
      if (Number.isFinite(shaping.bytesPerSec) && payload.length > 0) {
        const now = Date.now();
        const start = Math.max(now, bucketAt);
        bucketAt = start + (payload.length / shaping.bytesPerSec) * 1000;
        const wait = start - now;
        if (wait > 0) await sleep(wait);
      }
      if (!reachable) {
        res.destroy();
        return;
      }
      res.writeHead(code, headers);
      res.end(payload);
      note(code, headers, payload.length);
    } finally {
      releaseSlot();
    }
  }

  const server = createServer(async (req, res) => {
    try {
      if (!reachable) {
        res.destroy();
        return;
      }
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname.startsWith('/api')) {
        apiHits.push({ method: req.method, pathname: url.pathname });
        const headers = { 'content-type': 'application/json', 'cache-control': 'private, no-store' };
        const body = Buffer.from(JSON.stringify({ error: 'unauthorized' }));
        await deliver(res, 401, headers, body);
        return;
      }
      const root = getRoot();
      const decoded = decodeURIComponent(url.pathname);
      const rel = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
      const file = normalize(join(root, rel));
      if (file !== root && !file.startsWith(root.endsWith(sep) ? root : root + sep)) {
        res.writeHead(403);
        res.end('forbidden');
        return;
      }
      let info;
      try {
        info = await stat(file);
      } catch {
        res.writeHead(404, { 'cache-control': 'public, max-age=0, must-revalidate' });
        res.end('not found');
        return;
      }
      if (!info.isFile()) {
        res.writeHead(404);
        res.end('not found');
        return;
      }
      const body = await readFile(file);
      const etag = `"${createHash('sha1').update(body).digest('hex')}"`;
      const headers = {
        'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
        'cache-control': 'public, max-age=0, must-revalidate',
        etag,
        vary: 'Origin',
      };
      const inm = req.headers['if-none-match'];
      if (req.method === 'GET' && inm && inm.replace(/^W\//, '') === etag) {
        await deliver(res, 304, headers, Buffer.alloc(0));
        return;
      }
      await deliver(res, 200, headers, req.method === 'HEAD' ? Buffer.alloc(0) : body);
    } catch (error) {
      if (!res.headersSent) {
        res.writeHead(500);
        res.end(String(error));
      }
    }
  });
  return {
    server,
    apiHits,
    sent: () => sent,
    status: () => ({ ...statusCounts }),
    setReachable(next) {
      reachable = next;
    },
    setProfile(profile) {
      shaping = profile === 'mobile'
        ? { latency: 150, bytesPerSec: (1.6 * 1024 * 1024) / 8, slots: 6 }
        : { latency: 0, bytesPerSec: Infinity, slots: 64 };
      bucketAt = Date.now();
    },
  };
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.next = 1;
    this.pending = new Map();
    this.handlers = new Map();
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const pending = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) pending.reject(new Error(JSON.stringify(msg.error)));
        else pending.resolve(msg.result);
      } else if (msg.method) {
        for (const handler of this.handlers.get(msg.method) ?? []) handler(msg.params, msg.sessionId);
      }
    });
  }

  send(method, params = {}, sessionId) {
    const id = this.next++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }

  on(method, handler) {
    const list = this.handlers.get(method) ?? [];
    list.push(handler);
    this.handlers.set(method, list);
  }
}

async function launchChrome(userDir, port) {
  const chrome = spawn(
    'google-chrome',
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-sync',
      '--disable-extensions',
      '--remote-allow-origins=*',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let stderr = '';
  chrome.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
    if (stderr.length > 8000) stderr = stderr.slice(-8000);
  });
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) {
        const version = await res.json();
        return { chrome, version, stderr: () => stderr };
      }
    } catch {
      // Chrome is still starting.
    }
    if (chrome.exitCode != null) throw new Error(`chrome exited ${chrome.exitCode}: ${stderr}`);
    await sleep(100);
  }
  chrome.kill('SIGKILL');
  throw new Error(`chrome debug port did not open: ${stderr}`);
}

function trackNetwork(cdp, sessionId) {
  const requests = new Map();
  const finished = [];
  cdp.on('Network.requestWillBeSent', (params, sid) => {
    if (sid !== sessionId) return;
    requests.set(params.requestId, { url: params.request.url, start: Date.now() });
  });
  cdp.on('Network.responseReceived', (params, sid) => {
    if (sid !== sessionId) return;
    const row = requests.get(params.requestId) ?? { url: params.response?.url, start: Date.now() };
    row.status = params.response?.status;
    row.fromServiceWorker = params.response?.fromServiceWorker === true;
    row.mime = params.response?.mimeType;
    requests.set(params.requestId, row);
  });
  cdp.on('Network.loadingFinished', (params, sid) => {
    if (sid !== sessionId) return;
    const row = requests.get(params.requestId) ?? { url: '', start: Date.now() };
    row.encoded = params.encodedDataLength ?? 0;
    row.done = Date.now();
    finished.push(row);
  });
  cdp.on('Network.loadingFailed', (params, sid) => {
    if (sid !== sessionId) return;
    const row = requests.get(params.requestId) ?? { url: '', start: Date.now() };
    row.failed = params.errorText ?? 'failed';
    row.encoded = 0;
    row.done = Date.now();
    finished.push(row);
  });
  return {
    since(mark) {
      const rows = finished.filter((row) => row.done >= mark);
      const status = {};
      let transfer = 0;
      let sw = 0;
      for (const row of rows) {
        transfer += row.encoded ?? 0;
        if (row.status) status[row.status] = (status[row.status] ?? 0) + 1;
        if (row.fromServiceWorker) sw += 1;
        if (row.failed) status.failed = (status.failed ?? 0) + 1;
      }
      return { requests: rows.length, transfer, status, fromServiceWorker: sw };
    },
    resetMark: () => Date.now(),
  };
}

async function evaluate(cdp, sessionId, expression, awaitPromise = false) {
  const result = await cdp.send(
    'Runtime.evaluate',
    { expression, awaitPromise, returnByValue: true },
    sessionId,
  );
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text ?? 'evaluate failed');
  }
  return result.result?.value;
}

async function waitReady(cdp, sessionId, timeoutMs) {
  const start = Date.now();
  let uiMs = null;
  let stageMs = null;
  let last = null;
  while (Date.now() - start < timeoutMs) {
    last = await evaluate(
      cdp,
      sessionId,
      `(() => {
        const nav = !!document.getElementById('nav');
        const ph = window.__daggah && window.__daggah.phaser;
        const list = ph && ph.textures && ph.textures.list;
        const textures = list ? Object.keys(list).length : 0;
        const controlled = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
        let total = 0;
        let complete = 0;
        let loading = false;
        try {
          const scene = ph && ph.scene && ph.scene.getScenes(true)[0];
          const load = scene && scene.load;
          if (load) {
            total = load.totalToLoad || 0;
            complete = load.totalComplete || 0;
            loading = typeof load.isLoading === 'function' ? load.isLoading() : false;
          }
        } catch (e) {}
        const loaderDone = total >= 20 && !loading && complete >= total;
        return { nav, textures, now: performance.now(), controlled, total, complete, loaderDone };
      })()`,
    );
    if (last?.nav && uiMs == null) uiMs = Math.round(last.now);
    if (last?.loaderDone && last.textures > 15) {
      stageMs = Math.round(last.now);
      break;
    }
    await sleep(300);
  }
  return {
    uiMs,
    stageMs,
    textures: last?.textures ?? 0,
    loaderTotal: last?.total ?? 0,
    loaderComplete: last?.complete ?? 0,
    controlled: !!last?.controlled,
    timedOut: stageMs == null,
  };
}

async function applyProfile(cdp, sessionId, profile) {
  const mobile = profile === 'mobile';
  await cdp.send(
    'Emulation.setDeviceMetricsOverride',
    {
      width: mobile ? 390 : 1440,
      height: mobile ? 844 : 900,
      deviceScaleFactor: mobile ? 2 : 1,
      mobile,
    },
    sessionId,
  );
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: mobile ? 4 : 1 }, sessionId);
  await cdp.send('Network.emulateNetworkConditions', NO_THROTTLE, sessionId);
}

async function shot(cdp, sessionId, file) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
  await writeFile(file, Buffer.from(data, 'base64'));
}

async function openPage(cdp, browserContextId, url) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  await cdp.send('Page.enable', {}, sessionId);
  await cdp.send('Network.enable', {}, sessionId);
  await cdp.send('Runtime.enable', {}, sessionId);
  return { targetId, sessionId };
}

function summarize(net, mark, ready) {
  const until = net.since(mark);
  return {
    uiReadyMs: ready.uiMs,
    stageReadyMs: ready.stageMs,
    textures: ready.textures,
    loaderTotal: ready.loaderTotal,
    loaderComplete: ready.loaderComplete,
    swControlled: ready.controlled,
    timedOut: ready.timedOut,
    requests: until.requests,
    transferUntilReady: until.transfer,
    status: until.status,
    fromServiceWorker: until.fromServiceWorker,
  };
}

function statusDelta(before, after) {
  const out = {};
  for (const [code, count] of Object.entries(after)) {
    const delta = count - (before[code] ?? 0);
    if (delta) out[code] = delta;
  }
  return out;
}

async function measureProfiles(cdp, origin, outDir, label, wire) {
  const profiles = {};
  for (const profile of ['mobile', 'desktop']) {
    const { browserContextId } = await cdp.send('Target.createBrowserContext');
    try {
      const { sessionId, targetId } = await openPage(cdp, browserContextId, 'about:blank');
      await applyProfile(cdp, sessionId, profile);
      wire.setProfile(profile);
      const net = trackNetwork(cdp, sessionId);
      const coldBytes = wire.sent();
      const coldStatus = wire.status();
      const coldMark = net.resetMark();
      await cdp.send('Page.navigate', { url: origin }, sessionId);
      const coldReady = await waitReady(cdp, sessionId, profile === 'mobile' ? 180000 : 60000);
      const cold = summarize(net, coldMark, coldReady);
      cold.cdpTransfer = cold.transferUntilReady;
      cold.transferUntilReady = wire.sent() - coldBytes;
      cold.status = statusDelta(coldStatus, wire.status());
      cold.requests = Object.values(cold.status).reduce((sum, n) => sum + n, 0);
      await sleep(3000);
      cold.transferTail3s = wire.sent() - coldBytes - cold.transferUntilReady;

      wire.setProfile(profile);
      const warmBytes = wire.sent();
      const warmStatus = wire.status();
      const warmMark = net.resetMark();
      await cdp.send('Page.reload', { ignoreCache: false }, sessionId);
      const warmReady = await waitReady(cdp, sessionId, profile === 'mobile' ? 120000 : 45000);
      const warm = summarize(net, warmMark, warmReady);
      warm.cdpTransfer = warm.transferUntilReady;
      warm.transferUntilReady = wire.sent() - warmBytes;
      warm.status = statusDelta(warmStatus, wire.status());
      warm.requests = Object.values(warm.status).reduce((sum, n) => sum + n, 0);
      await sleep(3000);
      warm.transferTail3s = wire.sent() - warmBytes - warm.transferUntilReady;
      if (profile === 'mobile') await shot(cdp, sessionId, join(outDir, `${label}-mobile-warm.png`));
      profiles[profile] = { cold, warm };
      await cdp.send('Target.closeTarget', { targetId });
    } finally {
      await cdp.send('Target.disposeBrowserContext', { browserContextId });
    }
  }
  return profiles;
}

async function swState(cdp, sessionId) {
  return evaluate(
    cdp,
    sessionId,
    `new Promise((resolve) => {
      const ch = new MessageChannel();
      const timer = setTimeout(() => resolve({ error: 'timeout' }), 3000);
      ch.port1.onmessage = (event) => { clearTimeout(timer); resolve(event.data); };
      const controller = navigator.serviceWorker && navigator.serviceWorker.controller;
      if (!controller) { clearTimeout(timer); resolve({ error: 'no-controller' }); return; }
      controller.postMessage({ type: 'VERSION' }, [ch.port2]);
    })`,
    true,
  );
}

async function cacheReport(cdp, sessionId) {
  return evaluate(
    cdp,
    sessionId,
    `(async () => {
      const names = await caches.keys();
      const rows = [];
      let api = 0;
      for (const name of names) {
        const cache = await caches.open(name);
        const keys = await cache.keys();
        for (const req of keys) if (req.url.includes('/api/')) api += 1;
        const paths = keys.map((req) => new URL(req.url).pathname);
        rows.push({ name, count: keys.length, paths });
      }
      return { names, api, rows, paths: rows.flatMap((row) => row.paths) };
    })()`,
    true,
  );
}

async function waitFor(fn, timeoutMs, label) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeoutMs) {
    last = await fn();
    if (last) return last;
    await sleep(250);
  }
  throw new Error(`timed out waiting for ${label}: ${JSON.stringify(last)}`);
}

async function runLifecycle(cdp, origin, apiHits, setReachable) {
  const report = { ok: true, checks: {} };
  const { browserContextId } = await cdp.send('Target.createBrowserContext');
  try {
    const page = await openPage(cdp, browserContextId, 'about:blank');
    await applyProfile(cdp, page.sessionId, 'desktop');
    await cdp.send('Network.emulateNetworkConditions', NO_THROTTLE, page.sessionId);
    await cdp.send('Page.navigate', { url: origin }, page.sessionId);
    const ready = await waitReady(cdp, page.sessionId, 60000);
    report.checks.firstLoad = { stageReadyMs: ready.stageMs, controlled: ready.controlled, textures: ready.textures };
    if (!ready.controlled) throw new Error('first load was not controlled by the service worker');

    await evaluate(
      cdp,
      page.sessionId,
      `(() => {
        const worker = navigator.serviceWorker && navigator.serviceWorker.controller;
        if (!worker) return 'no-controller';
        const paths = performance.getEntriesByType('resource').filter((entry) => entry.responseEnd).map((entry) => {
          try { return new URL(entry.name).pathname; } catch (e) { return ''; }
        }).filter(Boolean);
        worker.postMessage({ type: 'FILL_GAPS', paths });
        return paths.length;
      })()`,
    );
    const precache = await waitFor(async () => {
      const report = await cacheReport(cdp, page.sessionId);
      const paths = report.paths ?? [];
      const js = paths.filter((path) => path.endsWith('.js')).length;
      const css = paths.filter((path) => path.endsWith('.css')).length;
      return js >= 3 && css >= 1 ? report : null;
    }, 30000, 'precache');
    report.checks.precache = { count: precache.paths.length, js: precache.paths.filter((path) => path.endsWith('.js')) };

    const versionA = await swState(cdp, page.sessionId);
    report.checks.versionA = versionA;
    await evaluate(cdp, page.sessionId, `window.__keep = 'session-1'`);

    const apiBefore = apiHits.length;
    await evaluate(
      cdp,
      page.sessionId,
      `(async () => {
        await fetch('/api/daggah-save', { credentials: 'same-origin' });
        await fetch('/api/daggah-auth', { credentials: 'same-origin' });
        await fetch('/api/daggah-save', {
          method: 'PUT',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json', 'x-daggah-session': 'test-token' },
          body: '{}',
        });
        return 'done';
      })()`,
      true,
    );
    const cached = await cacheReport(cdp, page.sessionId);
    report.checks.api = {
      serverHits: apiHits.length - apiBefore,
      cachedApiEntries: cached.api,
    };
    if (report.checks.api.serverHits < 3) throw new Error('API calls did not reach the network');
    if (report.checks.api.cachedApiEntries !== 0) throw new Error('API responses were cached');

    setReachable(false);
    await cdp.send('Network.emulateNetworkConditions', OFFLINE, page.sessionId);
    await evaluate(cdp, page.sessionId, `window.__gen = 'before-offline'`);
    await cdp.send('Page.reload', { ignoreCache: false }, page.sessionId);
    const offline = await waitFor(async () => {
      const view = await evaluate(
        cdp,
        page.sessionId,
        `({ gen: window.__gen || '', nav: !!document.getElementById('nav'), text: document.body ? document.body.innerText.slice(0, 180) : '' })`,
      );
      if (!view || view.gen === 'before-offline') return null;
      return view.nav || String(view.text).includes('missing files') ? view : null;
    }, 20000, 'offline shell');
    report.checks.offlineAfterLoad = offline;
    if (!offline.nav) throw new Error(`offline reload did not render the shell: ${offline.text}`);

    await evaluate(
      cdp,
      page.sessionId,
      `(async () => {
        const names = await caches.keys();
        const cache = await caches.open(names.find((name) => name.startsWith('daggah-')));
        const keys = await cache.keys();
        const doomed = keys.filter((req) => req.url.includes('/assets/') && req.url.endsWith('.js'));
        if (!doomed.length) throw new Error('no hashed js in cache');
        for (const req of doomed) await cache.delete(req);
        return doomed.length;
      })()`,
      true,
    );
    await evaluate(cdp, page.sessionId, `window.__gen = 'before-delete'`);
    await cdp.send('Page.reload', { ignoreCache: false }, page.sessionId);
    const broken = await waitFor(async () => {
      const view = await evaluate(
        cdp,
        page.sessionId,
        `({ gen: window.__gen || '', nav: !!document.getElementById('nav'), text: document.body ? document.body.innerText.slice(0, 200) : '' })`,
      );
      if (!view || view.gen === 'before-delete') return null;
      if (view.nav || String(view.text).includes('missing files')) return view;
      return null;
    }, 15000, 'missing-asset page');
    report.checks.missingAsset = broken;
    if (broken.nav) throw new Error('served a shell after a hashed asset was deleted');
    if (!String(broken.text).includes('missing files')) throw new Error(`expected the missing-files page, got ${broken.text}`);

    setReachable(true);
    await cdp.send('Network.emulateNetworkConditions', NO_THROTTLE, page.sessionId);
    await cdp.send('Page.reload', { ignoreCache: false }, page.sessionId);
    const restored = await waitReady(cdp, page.sessionId, 60000);
    report.checks.onlineAgain = { stageReadyMs: restored.stageMs, textures: restored.textures, timedOut: restored.timedOut };
    if (restored.timedOut) throw new Error('game did not come back after the network returned');
  } finally {
    setReachable(true);
    await cdp.send('Target.disposeBrowserContext', { browserContextId });
  }
  return report;
}

async function runUpdate(cdp, origin, swap) {
  const report = {};
  const { browserContextId } = await cdp.send('Target.createBrowserContext');
  let targetId;
  try {
    const page = await openPage(cdp, browserContextId, 'about:blank');
    targetId = page.targetId;
    await cdp.send('Network.emulateNetworkConditions', NO_THROTTLE, page.sessionId);
    await cdp.send('Page.navigate', { url: origin }, page.sessionId);
    await waitReady(cdp, page.sessionId, 60000);
    await waitFor(async () => {
      const state = await swState(cdp, page.sessionId);
      return state && state.version ? state : null;
    }, 15000, 'version A');
    const before = await swState(cdp, page.sessionId);
    await evaluate(cdp, page.sessionId, `window.__keep = 'playing'`);
    swap();
    const waiting = await evaluate(
      cdp,
      page.sessionId,
      `new Promise((resolve) => {
        navigator.serviceWorker.getRegistration().then((reg) => {
          if (!reg) { resolve('no-reg'); return; }
          const finish = () => resolve(reg.waiting ? 'waiting' : (reg.installing ? 'installing' : 'active-only'));
          reg.update().then(() => {
            if (reg.installing) {
              reg.installing.addEventListener('statechange', finish);
              setTimeout(finish, 8000);
            } else finish();
          }).catch((error) => resolve(String(error)));
        });
      })`,
      true,
    );
    const marker = await evaluate(cdp, page.sessionId, `window.__keep`);
    const during = await swState(cdp, page.sessionId);
    report.whileOpen = { update: waiting, marker, version: during?.version, sameVersion: during?.version === before.version };
    if (marker !== 'playing') throw new Error('the open session was reloaded when an update installed');
    if (during?.version !== before.version) throw new Error('the open session switched workers');
    await cdp.send('Target.closeTarget', { targetId });
    targetId = undefined;
    await sleep(1000);
    const next = await openPage(cdp, browserContextId, 'about:blank');
    targetId = next.targetId;
    await cdp.send('Network.emulateNetworkConditions', NO_THROTTLE, next.sessionId);
    await cdp.send('Page.navigate', { url: `${origin}?next=1` }, next.sessionId);
    await waitReady(cdp, next.sessionId, 60000);
    const after = await waitFor(async () => {
      const state = await swState(cdp, next.sessionId);
      return state && state.version && state.version !== before.version ? state : null;
    }, 15000, 'version B');
    const caches = await cacheReport(cdp, next.sessionId);
    const daggahCaches = (caches.names ?? []).filter((name) => name.startsWith('daggah-'));
    report.afterClose = { version: after.version, caches: daggahCaches };
    if (daggahCaches.length !== 1 || daggahCaches[0] !== after.cache) {
      throw new Error(`old caches were not cleaned up: ${daggahCaches.join(',')}`);
    }
    report.ok = true;
  } finally {
    if (targetId) await cdp.send('Target.closeTarget', { targetId }).catch(() => undefined);
    await cdp.send('Target.disposeBrowserContext', { browserContextId });
  }
  return report;
}

async function main() {
  const root = arg('--root');
  const out = arg('--out');
  const alt = arg('--alt', '');
  const lifecycle = process.argv.includes('--lifecycle');
  const label = arg('--label', lifecycle ? 'after' : 'before');
  if (!root || !out) {
    console.error('usage: measure-cache.mjs --root DIR --out FILE [--label NAME] [--lifecycle --alt DIR]');
    process.exit(2);
  }
  await mkdir(join(out, '..'), { recursive: true });

  let currentRoot = root;
  const wire = createStaticServer(() => currentRoot);
  const { server, apiHits, setReachable } = wire;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const origin = `http://127.0.0.1:${port}/`;
  const userDir = join(tmpdir(), `daggah-cache-${process.pid}`);
  const debugPort = 9300 + (process.pid % 500);
  let chrome;
  try {
    const launched = await launchChrome(userDir, debugPort);
    chrome = launched.chrome;
    const ws = new WebSocket(launched.version.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve);
      ws.addEventListener('error', reject);
    });
    const cdp = new Cdp(ws);
    const profiles = await measureProfiles(cdp, origin, join(out, '..'), label, wire);
    const result = {
      label,
      origin,
      root,
      measuredAt: new Date().toISOString(),
      throttle: {
        mobile: '390x844 dpr 2, cpu 4x, server gate of 6, 1.6Mbps shared, 150ms latency on every response including service-worker fetches',
        desktop: '1440x900 dpr 1, no network throttle, cpu 1x',
      },
      server: 'public, max-age=0, must-revalidate; no content-encoding; etag',
      profiles,
    };
    if (lifecycle) {
      try {
        wire.setProfile('desktop');
        result.lifecycle = await runLifecycle(cdp, origin, apiHits, setReachable);
        if (alt) {
          result.update = await runUpdate(cdp, origin, () => {
            currentRoot = alt;
          });
        }
      } catch (error) {
        result.lifecycleError = String(error && error.stack ? error.stack : error);
        process.exitCode = 1;
      }
    }
    await writeFile(out, JSON.stringify(result, null, 2));
    console.log(JSON.stringify({ out, mobileWarm: profiles.mobile.warm.stageReadyMs, desktopWarm: profiles.desktop.warm.stageReadyMs }, null, 2));
    const failed = ['mobile', 'desktop'].some((profile) => profiles[profile].cold.timedOut || profiles[profile].warm.timedOut);
    ws.close();
    if (failed) process.exitCode = 1;
  } finally {
    server.close();
    if (chrome) chrome.kill('SIGKILL');
    await sleep(400);
    await rm(userDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
