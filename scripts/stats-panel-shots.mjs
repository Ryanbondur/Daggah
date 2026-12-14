/**
 * Capture Gear pane stats plaque screenshots (portrait + landscape phones).
 *
 *   node scripts/stats-panel-shots.mjs --phase before|after [--url http://127.0.0.1:5173]
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const PHASE = process.argv.includes('--phase')
  ? process.argv[process.argv.indexOf('--phase') + 1]
  : 'before';
const URL = process.argv.includes('--url')
  ? process.argv[process.argv.indexOf('--url') + 1]
  : 'http://127.0.0.1:5173/';
const OUT =
  process.env.STATS_PANEL_OUT ||
  '/cursor/stores/bc-01a1d85f-ee9e-75c0-999c-a74d21e1e1a8/media/stats-panel';
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome-stable';

const VIEWPORTS = [
  { name: 'portrait-390x844', width: 390, height: 844, isMobile: true },
  { name: 'landscape-844x390', width: 844, height: 390, isMobile: true },
  { name: 'landscape-667x375', width: 667, height: 375, isMobile: true },
];

async function dismiss(page) {
  for (let i = 0; i < 4; i++) {
    const open = await page.locator('#modal-root .dim').count();
    if (!open) break;
    const btn = page.locator(
      '#modal-root [data-action="close"], #modal-root [data-action="res-ok"], #modal-root [data-action="ceremony-continue"], #modal-root [data-action="whats-new-ok"], #modal-root [data-action="guest"]',
    );
    if (await btn.count()) {
      await btn.first().click().catch(() => {});
    } else {
      await page.evaluate(() => {
        document.querySelector('#modal-root')?.replaceChildren();
      });
    }
    await page.waitForTimeout(120);
  }
  await page.evaluate(() => {
    document.querySelectorAll('#toasts .toast, .levelup, #tut-coach').forEach((n) => n.remove());
  });
}

async function boot(page) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('daggah.guestPlay', '1');
    } catch {
      /* ignore */
    }
  });
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('#frame', { timeout: 20000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);

  const guest = page.locator('[data-action="guest"]');
  if (await guest.count()) {
    if (await guest.first().isVisible().catch(() => false)) {
      await guest.first().click();
      await page.waitForTimeout(200);
    }
  }

  const pick = page.locator('[data-action="pick-class"][data-id="Warrior"]');
  if (await pick.count()) {
    if (await pick.first().isVisible().catch(() => false)) {
      await pick.first().click();
      await page.waitForTimeout(500);
    }
  }

  for (let i = 0; i < 8; i++) {
    const go = page.locator('[data-action="tut-go"]');
    if (!(await go.count())) break;
    if (!(await go.first().isVisible().catch(() => false))) break;
    await go.first().click();
    await page.waitForTimeout(180);
  }
  const news = page.locator('[data-action="whats-new-ok"]');
  if (await news.count()) {
    if (await news.first().isVisible().catch(() => false)) {
      await news.first().click();
      await page.waitForTimeout(150);
    }
  }

  await page.evaluate(() => {
    const g = window.__daggahGame;
    if (!g) return;
    g.save.level = 4;
    g.save.gold = 8000;
    g.save.crystals = 120;
    g.save.dust = 40;
    g.save.tutorial.step = 99;
    g.save.tutorial.everCompleted = true;
    g.save.tutorial.skipped = true;
    g.muted = true;
    g.changed();
  });
  await page.waitForTimeout(250);
  await dismiss(page);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: 2,
      isMobile: vp.isMobile,
      hasTouch: true,
    });
    const page = await context.newPage();
    await boot(page);
    await page.locator('#nav [data-tab="camp"]').click();
    await page.waitForTimeout(200);
    await page.locator('[data-action="camp-pane"][data-pane="gear"]').click().catch(() => {});
    await page.waitForSelector('.gear-combat-readout', { timeout: 8000 });
    await page.waitForTimeout(200);

    const full = path.join(OUT, `${PHASE}-${vp.name}.png`);
    await page.screenshot({ path: full });

    const plaque = page.locator('.gear-combat-readout');
    const box = await plaque.boundingBox();
    if (box) {
      const pad = 12;
      await page.screenshot({
        path: path.join(OUT, `${PHASE}-${vp.name}-plaque.png`),
        clip: {
          x: Math.max(0, box.x - pad),
          y: Math.max(0, box.y - pad),
          width: Math.min(vp.width - Math.max(0, box.x - pad), box.width + pad * 2),
          height: Math.min(vp.height - Math.max(0, box.y - pad), box.height + pad * 2),
        },
      });
    }

    // Pane crop: parchment with tabs + gear + stats
    const pane = page.locator('.pane-inner');
    const paneBox = await pane.boundingBox();
    if (paneBox) {
      await page.screenshot({
        path: path.join(OUT, `${PHASE}-${vp.name}-pane.png`),
        clip: {
          x: paneBox.x,
          y: paneBox.y,
          width: paneBox.width,
          height: paneBox.height,
        },
      });
    }

    console.log(`wrote ${PHASE} ${vp.name}`);
    await context.close();
  }

  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
