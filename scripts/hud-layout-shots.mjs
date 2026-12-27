/**
 * Capture HUD layout verification shots for quest/chest cluster, DPS, and tutorial hide.
 *
 *   node scripts/hud-layout-shots.mjs [--url http://127.0.0.1:5173] [--phase after]
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const PHASE = process.argv.includes('--phase')
  ? process.argv[process.argv.indexOf('--phase') + 1]
  : 'after';
const URL = process.argv.includes('--url')
  ? process.argv[process.argv.indexOf('--url') + 1]
  : 'http://127.0.0.1:5173/';
const OUT =
  process.env.HUD_LAYOUT_OUT ||
  '/cursor/stores/bc-01a1d85f-ee9e-75c0-999c-a74d21e1e1a8/media/hud-layout-fixes';
const ARTIFACTS = '/opt/cursor/artifacts';
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome-stable';

const VIEWPORTS = [
  { name: 'portrait-390x844', width: 390, height: 844 },
  { name: 'landscape-844x390', width: 844, height: 390 },
  { name: 'small-phone-360x640', width: 360, height: 640 },
  { name: 'small-landscape-640x360', width: 640, height: 360 },
];

fs.mkdirSync(path.join(OUT, PHASE), { recursive: true });
fs.mkdirSync(ARTIFACTS, { recursive: true });

async function dismiss(page) {
  for (let i = 0; i < 6; i++) {
    const open = await page.locator('#modal-root .dim').count();
    if (!open) break;
    const btn = page.locator(
      '#modal-root [data-action="close"], #modal-root [data-action="res-ok"], #modal-root [data-action="ceremony-continue"], #modal-root [data-action="whats-new-ok"], #modal-root [data-action="guest"], #modal-root [data-action="tut-skip"]',
    );
    if (await btn.count()) {
      await btn.first().click().catch(() => {});
    } else {
      break;
    }
    await page.waitForTimeout(120);
  }
  await page.evaluate(() => {
    document.querySelectorAll('#toasts .toast, .levelup').forEach((n) => n.remove());
  });
}

async function bootToCamp(page, { tutorial = false, simplified = true } = {}) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('daggah.guestPlay', '1');
    } catch {
      /* ignore */
    }
  });
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.waitForSelector('#frame', { timeout: 20_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(200);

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

  if (tutorial) {
    await page.waitForSelector('#tut-coach, [data-action="tut-go"]', { timeout: 8000 }).catch(() => {});
  } else {
    for (let i = 0; i < 8; i++) {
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
        await page.waitForTimeout(120);
      }
    }
  }

  await page.evaluate(
    ({ tutorial, simplified }) => {
      const g = window.__daggahGame;
      if (!g) return;
      if (g.inBattle) g.retreat();
      g.save.level = 8;
      g.save.gold = 500;
      g.save.crystals = 60;
      g.save.loadout = ['cleave', 'shield-bash', 'iron-skin', 'whirlwind'];
      g.save.primary = 'cleave';
      g.save.settings.autoCast = true;
      g.save.settings.landscapePhoneUi = true;
      g.save.settings.simplifiedMenus = simplified;
      g.save.campChestMs = 60 * 60 * 1000;
      g.save.campChestAt = Date.now();
      if (tutorial) {
        g.save.tutorial = { step: 0, everCompleted: false, skipped: false };
      } else {
        g.save.tutorial = { step: 99, everCompleted: true, skipped: true };
      }
      g.muted = true;
      g.changed();
    },
    { tutorial, simplified },
  );
  await page.waitForTimeout(350);
  if (!tutorial) await dismiss(page);
  await page.locator('#nav [data-tab="camp"]').click().catch(() => {});
  await page.waitForTimeout(200);
}

async function enterFight(page) {
  await dismiss(page);
  await page.evaluate(() => {
    const g = window.__daggahGame;
    if (g.inBattle) g.retreat();
    g.save.settings.autoCast = true;
    g.startStage();
    for (let i = 0; i < 100 && g.battle && g.battle.state !== 'fight'; i++) {
      g.stepSim(0.25);
    }
    if (g.battle) {
      const front = g.battle.alive[0];
      if (front) front.x = 0.35;
      g.battle.hero.energy = g.battle.hero.maxEnergy;
    }
    g.changed();
  });
  await page.waitForTimeout(400);
}

async function retreatToCamp(page) {
  await page.evaluate(() => {
    const g = window.__daggahGame;
    if (g.inBattle) g.retreat();
    g.changed();
  });
  await page.waitForTimeout(250);
  await page.locator('#nav [data-tab="camp"]').click().catch(() => {});
  await page.waitForTimeout(150);
}

async function shot(page, name) {
  const file = path.join(OUT, PHASE, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  const art = path.join(ARTIFACTS, `hud-layout-${PHASE}-${name}.png`);
  fs.copyFileSync(file, art);
  console.log('wrote', file);
}

async function measureCluster(page) {
  return page.evaluate(() => {
    const fab = document.querySelector('#quest-fab');
    const chest = document.querySelector('#camp-chest-fab');
    const dps = document.querySelector('#hud-dps');
    const coach = document.querySelector('#tut-coach');
    const frame = document.querySelector('#frame');
    const hits = (a, b, pad = 2) =>
      !(a.bottom + pad <= b.top || a.top >= b.bottom + pad || a.right + pad <= b.left || a.left >= b.right + pad);
    const rect = (el) => (el && !el.hidden ? el.getBoundingClientRect() : null);
    const qr = rect(fab);
    const cr = rect(chest);
    const clear = [];
    for (const sel of ['.nav-btn', '.orb', '.hud-btn', '#battle-btn', '.cast-skillbar', '.xpbar', '.crystal-wallet']) {
      for (const el of document.querySelectorAll(sel)) {
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        if (qr && qr.width > 2 && hits(qr, r)) clear.push(`quest×${sel}`);
        if (cr && cr.width > 2 && hits(cr, r)) clear.push(`chest×${sel}`);
        const dr = dps && !dps.hidden ? dps.getBoundingClientRect() : null;
        if (dr && dr.width > 2 && hits(dr, r)) clear.push(`dps×${sel}`);
      }
    }
    return {
      landscapeCss: !!(frame && getComputedStyle(frame).getPropertyValue('--ls-stage-pct').trim()),
      questHidden: !!fab?.hidden,
      chestHidden: !!chest?.hidden,
      clusterGap: qr && cr && qr.width > 2 && cr.width > 2 ? Math.round(cr.left - qr.right) : null,
      clusterDy: qr && cr && qr.width > 2 && cr.width > 2 ? Math.round(cr.top - qr.top) : null,
      coachVisible: !!coach,
      overlaps: [...new Set(clear)],
    };
  });
}

async function runViewport(browser, vp) {
  const report = [];
  for (const simplified of [true, false]) {
    const tag = simplified ? 'simp-on' : 'simp-off';
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: 2,
      hasTouch: true,
    });
    const page = await context.newPage();

    await bootToCamp(page, { tutorial: true, simplified });
    await shot(page, `${vp.name}-camp-tutorial-${tag}`);
    report.push({ vp: vp.name, screen: `camp-tutorial-${tag}`, ...(await measureCluster(page)) });

    await enterFight(page);
    await shot(page, `${vp.name}-fight-tutorial-${tag}`);
    report.push({ vp: vp.name, screen: `fight-tutorial-${tag}`, ...(await measureCluster(page)) });

    await context.close();

    const context2 = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: 2,
      hasTouch: true,
    });
    const page2 = await context2.newPage();
    await bootToCamp(page2, { tutorial: false, simplified });
    await shot(page2, `${vp.name}-camp-${tag}`);
    report.push({ vp: vp.name, screen: `camp-${tag}`, ...(await measureCluster(page2)) });

    await enterFight(page2);
    await shot(page2, `${vp.name}-fight-${tag}`);
    report.push({ vp: vp.name, screen: `fight-${tag}`, ...(await measureCluster(page2)) });

    await retreatToCamp(page2);
    await shot(page2, `${vp.name}-camp-after-fight-${tag}`);
    report.push({ vp: vp.name, screen: `camp-after-fight-${tag}`, ...(await measureCluster(page2)) });

    await context2.close();
  }
  return report;
}

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const all = [];
try {
  for (const vp of VIEWPORTS) {
    all.push(...(await runViewport(browser, vp)));
  }
} finally {
  await browser.close();
}

const summary = path.join(OUT, PHASE, 'measure.json');
fs.writeFileSync(summary, JSON.stringify(all, null, 2));
console.log('wrote', summary);

const bad = all.filter((r) => {
  if (r.overlaps.length) return true;
  if (r.screen.includes('camp') && !r.screen.includes('fight') && r.questHidden) return true;
  if (r.screen.includes('camp') && !r.screen.includes('fight') && r.clusterGap != null && (r.clusterGap < -2 || r.clusterGap > 24))
    return true;
  if (r.screen.includes('fight-tutorial') && r.coachVisible) return true;
  if (r.screen.includes('camp-tutorial') && !r.coachVisible) return true;
  return false;
});
if (bad.length) {
  console.error('layout check failures', JSON.stringify(bad, null, 2));
  process.exit(1);
}
console.log('hud-layout shots ok', all.length);
