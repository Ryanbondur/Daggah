/**
 * Capture gear-compare cards per slot (portrait + landscape) and measure icon/salvage layout.
 *
 *   node scripts/gear-icon-centering-shots.mjs [--url http://127.0.0.1:5173] [--phase before|after]
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const URL = process.argv.includes('--url')
  ? process.argv[process.argv.indexOf('--url') + 1]
  : 'http://127.0.0.1:5173/';
const PHASE = process.argv.includes('--phase')
  ? process.argv[process.argv.indexOf('--phase') + 1]
  : 'after';
const OUT =
  process.env.GEAR_ICON_OUT ||
  '/cursor/stores/bc-01a1d85f-ee9e-75c0-999c-a74d21e1e1a8/media/gear-icon-centering';
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome-stable';

const SLOTS = [
  'weapon',
  'chest',
  'helmet',
  'shoulders',
  'gloves',
  'bracers',
  'belt',
  'boots',
  'amulet',
  'medal',
  'ring',
];

const VIEWPORTS = [
  { name: 'portrait', width: 390, height: 844, isMobile: true },
  { name: 'landscape', width: 844, height: 390, isMobile: true },
];

const RARITIES = ['common', 'rare', 'epic', 'legendary'];

const LONG_NAMES = {
  weapon: 'Ascended Nightscar Staff',
  chest: 'Gravemarch Hauberk',
  helmet: 'Gravemarch Cowl',
  shoulders: 'Gravemarch Shoulderwraps',
  gloves: 'Gravemarch Handwraps',
  bracers: 'Gravemarch Wristwraps',
  belt: 'Gravemarch Cord',
  boots: 'Gravemarch Slippers',
  amulet: 'Gravemarch Amulet',
  medal: 'Gravemarch Medal',
  ring: 'Gravemarch Signet',
};

async function dismiss(page) {
  for (let i = 0; i < 8; i++) {
    const open = await page.locator('#modal-root .dim').count();
    if (!open) break;
    const keep = page.locator('#modal-root [data-action="cmp-keep"]');
    if (await keep.count()) {
      await keep.first().click().catch(() => {});
    } else {
      const btn = page.locator(
        '#modal-root [data-action="close"], #modal-root [data-action="whats-new-ok"], #modal-root [data-action="tut-skip"]',
      );
      if (await btn.count()) {
        await btn.first().click().catch(() => {});
      } else {
        // Fall back: click dim dismiss path used by openModal.
        await page.locator('#modal-root .dim').first().click({ position: { x: 4, y: 4 } }).catch(() => {});
      }
    }
    await page.waitForTimeout(100);
  }
  await page.evaluate(() => {
    const g = window.__daggahGame;
    if (g) {
      g.save.pending = [];
      g.changed();
    }
    document.querySelectorAll('#toasts .toast, .levelup, #tut-coach').forEach((n) => n.remove());
  });
  // Ensure modal root is empty if UI still thinks a sheet is up.
  for (let i = 0; i < 4; i++) {
    if (!(await page.locator('#modal-root .dim').count())) break;
    await page.evaluate(() => document.querySelector('#modal-root')?.replaceChildren());
    await page.waitForTimeout(80);
  }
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
  await page.waitForTimeout(150);

  const guest = page.locator('[data-action="guest"]');
  if (await guest.count()) {
    if (await guest.first().isVisible().catch(() => false)) {
      await guest.first().click();
      await page.waitForTimeout(150);
    }
  }

  const pick = page.locator('[data-action="pick-class"][data-id="Mage"]');
  if (await pick.count()) {
    if (await pick.first().isVisible().catch(() => false)) {
      await pick.first().click();
      await page.waitForTimeout(350);
    }
  }

  for (let i = 0; i < 10; i++) {
    const skip = page.locator('[data-action="tut-skip"]');
    if (await skip.count()) {
      if (await skip.first().isVisible().catch(() => false)) {
        await skip.first().click();
        await page.waitForTimeout(100);
        break;
      }
    }
    const go = page.locator('[data-action="tut-go"]');
    if (!(await go.count())) break;
    if (!(await go.first().isVisible().catch(() => false))) break;
    await go.first().click();
    await page.waitForTimeout(100);
  }
  const news = page.locator('[data-action="whats-new-ok"]');
  if (await news.count()) {
    if (await news.first().isVisible().catch(() => false)) {
      await news.first().click();
      await page.waitForTimeout(100);
    }
  }

  await page.evaluate(() => {
    const g = window.__daggahGame;
    if (!g) return;
    g.save.level = 20;
    g.save.gold = 2000;
    g.save.dust = 50;
    g.save.crystals = 20;
    g.save.tutorial.step = 99;
    g.save.tutorial.everCompleted = true;
    g.save.tutorial.skipped = true;
    g.save.settings.autoSalvageWorse = false;
    g.save.settings.autoSalvageReplaced = false;
    g.muted = true;
    g.changed();
  });
  await page.waitForTimeout(120);
  await dismiss(page);
}

async function openCompare(page, slot, rarity) {
  await dismiss(page);
  await page.evaluate(
    ({ slot, rarity, name }) => {
      const g = window.__daggahGame;
      const armorSlots = ['chest', 'helmet', 'shoulders', 'gloves', 'bracers', 'belt', 'boots'];
      const cur = g.save.gear[slot] || Object.values(g.save.gear).find(Boolean);
      const drop = {
        id: `shot_${slot}_${rarity}_${Date.now()}`,
        slot,
        rarity,
        gearLevel: 8,
        name,
        icon: slot === 'shoulders' || slot === 'chest' ? 'c' : 'a',
        armorType: armorSlots.includes(slot) ? 'cloth' : undefined,
        weaponType: slot === 'weapon' ? 'staff' : undefined,
        stats: { ...(cur?.stats ?? { atk: 12, def: 4, hp: 40 }), atk: 40, def: 8, hp: 120 },
      };
      g.save.pending = [drop];
      g.save.bag = [];
      g.changed();
    },
    { slot, rarity, name: LONG_NAMES[slot] || `Test ${slot}` },
  );
  await page.waitForSelector('#modal-root .card .ic img', { timeout: 8000 });
  await page.waitForTimeout(200);
  await page.evaluate(async () => {
    const imgs = [...document.querySelectorAll('#modal-root .card .ic img')];
    await Promise.all(
      imgs.map((img) =>
        img.complete && img.naturalWidth
          ? Promise.resolve()
          : new Promise((res) => {
              img.onload = () => res();
              img.onerror = () => res();
              setTimeout(res, 1200);
            }),
      ),
    );
  });
}

async function measureCompare(page) {
  return page.evaluate(() => {
    const cards = [...document.querySelectorAll('#modal-root .card')];
    return cards.map((card) => {
      const ic = card.querySelector('.ic');
      const img = ic?.querySelector('img');
      const cardRect = card.getBoundingClientRect();
      const icRect = ic?.getBoundingClientRect();
      const imgRect = img?.getBoundingClientRect();
      const salvageBtn = card.querySelector('[data-action="cmp-salvage"]');
      const salvageChips = salvageBtn ? [...salvageBtn.querySelectorAll('.chip')] : [];
      let chipOverlap = false;
      for (let i = 0; i < salvageChips.length; i++) {
        for (let j = i + 1; j < salvageChips.length; j++) {
          const a = salvageChips[i].getBoundingClientRect();
          const b = salvageChips[j].getBoundingClientRect();
          if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) {
            chipOverlap = true;
          }
        }
      }
      const rightGap = icRect ? cardRect.right - icRect.right : null;
      return {
        name: card.querySelector('.nm')?.textContent ?? '',
        rightGap: rightGap != null ? +rightGap.toFixed(1) : null,
        clipped: rightGap != null && rightGap < 2,
        icCenterDx:
          icRect && imgRect
            ? +((imgRect.left + imgRect.right) / 2 - (icRect.left + icRect.right) / 2).toFixed(2)
            : null,
        salvageChipOverlap: chipOverlap,
        salvageChipCount: salvageChips.length,
      };
    });
  });
}

fs.mkdirSync(OUT, { recursive: true });
const metrics = [];

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

try {
  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: 2,
      isMobile: vp.isMobile,
      hasTouch: true,
    });
    const page = await context.newPage();
    await boot(page);

    const jobs = [
      ...SLOTS.map((slot) => ({ slot, rarity: 'epic' })),
      ...RARITIES.filter((r) => r !== 'epic').map((rarity) => ({ slot: 'shoulders', rarity })),
    ];

    for (const job of jobs) {
      await openCompare(page, job.slot, job.rarity);
      const cards = await measureCompare(page);
      metrics.push({ phase: PHASE, viewport: vp.name, ...job, cards });

      const file = path.join(OUT, `${PHASE}-${vp.name}-${job.slot}-${job.rarity}.png`);
      const wrap = page.locator('#modal-root .cmp-wrap').first();
      if (await wrap.count()) {
        await wrap.screenshot({ path: file });
      } else {
        await page.screenshot({ path: file });
      }

      const bad = cards.filter((c) => c.clipped || c.salvageChipOverlap || Math.abs(c.icCenterDx ?? 0) > 6);
      console.log(
        `${PHASE} ${vp.name} ${job.slot}/${job.rarity}`,
        cards.map((c) => ({ name: c.name, rightGap: c.rightGap, overlap: c.salvageChipOverlap })),
        bad.length ? 'SUSPECT' : 'ok',
      );
    }

    await context.close();
  }
} finally {
  await browser.close();
}

const metricsPath = path.join(OUT, `${PHASE}-metrics.json`);
fs.writeFileSync(metricsPath, JSON.stringify(metrics, null, 2));
const suspects = metrics.filter((m) =>
  m.cards?.some((c) => c.clipped || c.salvageChipOverlap || Math.abs(c.icCenterDx ?? 0) > 6),
);
console.log('wrote', metricsPath, 'suspects', suspects.length);
if (suspects.length) process.exitCode = 1;
