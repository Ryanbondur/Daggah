/**
 * Capture Clan 4v4 chest reel screenshots (portrait + landscape).
 *
 *   node scripts/clan-chest-shots.mjs [--url http://127.0.0.1:5173]
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const URL = process.argv.includes('--url')
  ? process.argv[process.argv.indexOf('--url') + 1]
  : 'http://127.0.0.1:5173/';
const OUT =
  process.env.CLAN_CHEST_OUT ||
  '/cursor/stores/bc-01a1d85f-ee9e-75c0-999c-a74d21e1e1a8/media/clan-4v4-chest';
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
      '#modal-root [data-action="close"], #modal-root [data-action="res-ok"], #modal-root [data-action="ceremony-continue"], #modal-root [data-action="whats-new-ok"], #modal-root [data-action="guest"], #modal-root [data-action="tut-go"]',
    );
    if (await btn.count()) {
      await btn.first().click().catch(() => {});
    } else {
      await page.evaluate(() => document.querySelector('#modal-root')?.replaceChildren());
    }
    await page.waitForTimeout(100);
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
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForSelector('#frame', { timeout: 30000 });
  await page.waitForFunction(() => !!window.__daggahGame, null, { timeout: 60000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(800);
  await dismiss(page);
  const pick = page.locator('[data-action="pick-class"][data-id="Warrior"]');
  if (await pick.count()) {
    if (await pick.first().isVisible().catch(() => false)) {
      await pick.first().click();
      await page.waitForTimeout(400);
    }
  }
  await dismiss(page);
  await page.waitForTimeout(400);
}

async function openClanChestModal(page, { legendaryCape = false } = {}) {
  await page.evaluate(async ({ legendaryCape }) => {
    const g = window.__daggahGame;
    const { clanChestReelHtml, mountDungeonChestReel } = await import('/src/ui/dungeonChestReel.ts');
    const { rollClanChest } = await import('/src/game/clanChest.ts');
    const { mulberry32 } = await import('/src/game/rng.ts');
    const { rollCape } = await import('/src/data/gear.ts');

    let prize;
    if (legendaryCape) {
      prize = rollCape(mulberry32(9), {
        gearLevel: 20,
        rarity: 'legendary',
        heroClass: 'Warrior',
        actId: 99,
        capeId: 'oathscar-mantle',
      });
    } else {
      // Force a non-cape Epic by rolling until we get one.
      for (let i = 0; i < 80; i++) {
        const r = rollClanChest(mulberry32(200 + i), {
          heroClass: 'Warrior',
          level: 18,
          actUnlocked: 10,
          nightscarUnlocked: true,
          pity: 0,
        });
        if (!r.capeDropped && r.item.rarity === 'epic') {
          prize = r.item;
          prize.warforged = true;
          break;
        }
      }
      if (!prize) {
        const r = rollClanChest(mulberry32(1), {
          heroClass: 'Warrior',
          level: 18,
          actUnlocked: 10,
          nightscarUnlocked: true,
          pity: 90,
        });
        prize = r.item;
      }
    }

    const root = document.querySelector('#modal-root');
    root.replaceChildren();
    const dim = document.createElement('div');
    dim.className = 'dim';
    dim.innerHTML = `<div class="sheet pvp-sheet"><h2>Clan Victory</h2><div class="body">${clanChestReelHtml(prize)}<div class="row"><span>Clan Tokens</span><b>+25</b></div></div><div class="btns"><button class="btn gold" data-action="close">OK</button></div></div>`;
    root.appendChild(dim);
    const host = dim.querySelector('.dungeon-chest');
    mountDungeonChestReel(host, {
      loot: [prize],
      prize,
      sweep: true,
      instant: true,
      heroClass: g.save.heroClass,
      muted: true,
      haptics: false,
    });
  }, { legendaryCape });
  await page.waitForTimeout(400);
}

async function shot(page, vp, file) {
  await page.setViewportSize({ width: vp.width, height: vp.height });
  await page.waitForTimeout(200);
  const frame = page.locator('#frame');
  await frame.screenshot({ path: file, type: 'jpeg', quality: 88 });
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const context = await browser.newContext({ deviceScaleFactor: 2 });
  const page = await context.newPage();
  await boot(page);

  for (const vp of VIEWPORTS) {
    await openClanChestModal(page, { legendaryCape: false });
    const file = path.join(OUT, `${vp.name}-warforged-epic.jpg`);
    await shot(page, vp, file);
    console.log('wrote', file);
  }

  for (const vp of VIEWPORTS) {
    await openClanChestModal(page, { legendaryCape: true });
    const file = path.join(OUT, `${vp.name}-bis-cape.jpg`);
    await shot(page, vp, file);
    console.log('wrote', file);
  }

  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
