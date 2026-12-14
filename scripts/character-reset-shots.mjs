/**
 * Capture Settings → Character reset + confirm dialog (portrait + landscape).
 *
 *   node scripts/character-reset-shots.mjs [--url http://127.0.0.1:4173]
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const URL = process.argv.includes('--url')
  ? process.argv[process.argv.indexOf('--url') + 1]
  : 'http://127.0.0.1:4173/';
const OUT =
  process.env.CHARACTER_RESET_OUT ||
  '/cursor/stores/bc-01a1d85f-ee9e-75c0-999c-a74d21e1e1a8/media/character-reset';
const ARTIFACTS = '/opt/cursor/artifacts';
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome-stable';

const VIEWPORTS = [
  { name: 'portrait-390x844', width: 390, height: 844, isMobile: true },
  { name: 'landscape-844x390', width: 844, height: 390, isMobile: true },
];

async function dismiss(page) {
  for (let i = 0; i < 6; i++) {
    const open = await page.locator('#modal-root .dim').count();
    if (!open) break;
    const btn = page.locator(
      '#modal-root [data-action="close"], #modal-root [data-action="res-ok"], #modal-root [data-action="ceremony-continue"], #modal-root [data-action="whats-new-ok"], #modal-root [data-action="guest"], #modal-root [data-action="tut-skip"], #modal-root [data-action="tut-go"]',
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
      await page.waitForTimeout(400);
    }
  }

  for (let i = 0; i < 10; i++) {
    const skip = page.locator('[data-action="tut-skip"]');
    if (await skip.count()) {
      if (await skip.first().isVisible().catch(() => false)) {
        await skip.first().click();
        await page.waitForTimeout(150);
        break;
      }
    }
    const go = page.locator('[data-action="tut-go"]');
    if (!(await go.count())) break;
    if (!(await go.first().isVisible().catch(() => false))) break;
    await go.first().click();
    await page.waitForTimeout(150);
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
    g.save.level = 8;
    g.save.gold = 1200;
    g.save.tutorial.step = 99;
    g.save.tutorial.everCompleted = true;
    g.save.tutorial.skipped = true;
    g.muted = true;
    g.changed();
  });
  await page.waitForTimeout(200);
  await dismiss(page);
}

async function openSettingsCharacter(page) {
  // Camp tab hosts the Settings chip
  const camp = page.locator('[data-tab="camp"], [data-action="tab-camp"], #nav-camp, button.nav-camp');
  if (await camp.count()) {
    if (await camp.first().isVisible().catch(() => false)) {
      await camp.first().click().catch(() => {});
      await page.waitForTimeout(150);
    }
  }
  const campNav = page.locator('.nav-btn[data-tab="camp"]');
  if (await campNav.count()) await campNav.first().click().catch(() => {});
  await page.waitForTimeout(200);

  const settings = page.locator('[data-action="settings"]');
  if (await settings.count()) {
    await settings.first().click();
  } else {
    throw new Error('Settings chip not found');
  }
  await page.waitForSelector('#modal-root [data-action="character-reset"]', { timeout: 5000 });
  await page.evaluate(() => {
    document.querySelector('#modal-root [data-action="character-reset"]')?.scrollIntoView({
      block: 'center',
    });
  });
  await page.waitForTimeout(150);
}

async function shot(page, file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await page.screenshot({ path: file, type: 'png' });
  console.log('wrote', file);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(ARTIFACTS, { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      isMobile: vp.isMobile,
      deviceScaleFactor: 2,
      hasTouch: true,
    });
    const page = await context.newPage();
    await boot(page);
    await openSettingsCharacter(page);

    const sheetPath = path.join(OUT, `settings-character-${vp.name}.png`);
    const artSheet = path.join(ARTIFACTS, `character-reset-settings-${vp.name}.png`);
    await shot(page, sheetPath);
    await shot(page, artSheet);

    const resetBtn = page.locator('#modal-root [data-action="character-reset"]');
    await resetBtn.click();
    await page.waitForTimeout(250);
    await page.waitForSelector('#char-reset-title', { timeout: 5000 });

    const confirmPath = path.join(OUT, `confirm-${vp.name}.png`);
    const artConfirm = path.join(ARTIFACTS, `character-reset-confirm-${vp.name}.png`);
    await shot(page, confirmPath);
    await shot(page, artConfirm);

    // Season board: wipe button must be gone (Clan → Town services tile)
    await page.evaluate(() => {
      document.querySelector('#modal-root')?.replaceChildren();
    });
    await page.waitForTimeout(100);
    const clanTab = page.locator('.nav-btn[data-tab="clan"]');
    if (!(await clanTab.count())) throw new Error(`clan tab missing (${vp.name})`);
    await clanTab.first().click();
    await page.waitForTimeout(300);
    const town = page.locator('[data-action="clan-pane"][data-pane="town"]');
    if (await town.count()) {
      await town.first().click();
      await page.waitForTimeout(300);
    }
    const seasonBtn = page.locator('[data-action="season-board"]');
    if (!(await seasonBtn.count())) {
      throw new Error(`season-board tile missing (${vp.name})`);
    }
    await seasonBtn.first().click();
    await page.waitForSelector('#modal-root .season-hero', { timeout: 5000 });
    await page.waitForTimeout(200);
    const wipe = await page.locator('#modal-root [data-action="season-reset"]').count();
    const seasonPath = path.join(OUT, `season-board-${vp.name}.png`);
    const artSeason = path.join(ARTIFACTS, `character-reset-season-board-${vp.name}.png`);
    await shot(page, seasonPath);
    await shot(page, artSeason);
    if (wipe > 0) {
      throw new Error(`season-reset still present on Season Board (${vp.name})`);
    }

    await context.close();
  }

  await browser.close();
  console.log('done', OUT);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
