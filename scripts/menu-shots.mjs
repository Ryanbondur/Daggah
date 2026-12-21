#!/usr/bin/env node
/**
 * Re-shoots every menu in both phone viewports against a running dev server.
 *
 *   node scripts/menu-shots.mjs <out-dir> [base-url]
 *
 * Writes <out-dir>/portrait-390x844/<screen>.png and <out-dir>/landscape-844x390/<screen>.png.
 * Needs playwright-core and a Chrome at /usr/bin/google-chrome-stable (override with CHROME_PATH).
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const out = process.argv[2];
const base = process.argv[3] ?? 'http://127.0.0.1:5173/';
if (!out) {
  console.error('usage: node scripts/menu-shots.mjs <out-dir> [base-url]');
  process.exit(1);
}

const VIEWPORTS = [
  { w: 390, h: 844, dir: 'portrait-390x844' },
  { w: 844, h: 390, dir: 'landscape-844x390' },
];

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome-stable',
  args: ['--no-sandbox'],
});

async function boot(page) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('daggah.guestPlay', '1');
    } catch {}
  });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  const guest = page.locator('[data-action="guest"]');
  if ((await guest.count()) && (await guest.first().isVisible().catch(() => false))) await guest.first().click();
  await page.waitForTimeout(250);
  const pick = page.locator('[data-action="pick-class"][data-id="Warrior"]');
  if ((await pick.count()) && (await pick.first().isVisible().catch(() => false))) await pick.first().click();
  await page.waitForTimeout(350);
  const skip = page.locator('[data-action="tut-skip"]');
  if ((await skip.count()) && (await skip.first().isVisible().catch(() => false))) await skip.first().click();
  await page.waitForTimeout(250);
}

async function closeSheet(page) {
  const x = page.locator('#modal-root [data-action="close"]:visible').first();
  if (await x.count()) await x.click();
  else await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
}

mkdirSync(out, { recursive: true });
writeFileSync(`${out}/italic-audit.txt`, '');
writeFileSync(`${out}/visibility-audit.txt`, '');
let visibilityFailures = 0;

for (const vp of VIEWPORTS) {
  const dir = `${out}/${vp.dir}`;
  mkdirSync(dir, { recursive: true });
  const page = await browser.newPage({ viewport: { width: vp.w, height: vp.h }, deviceScaleFactor: 2 });
  await boot(page);
  /** Every selector's first match (or first N) must sit fully inside the viewport and be the topmost hit. */
  const mustSee = async (name, selectors) => {
    const bad = await page.evaluate((sels) => {
      const out = [];
      for (const [sel, n = 1] of sels) {
        const els = [...document.querySelectorAll(sel)].slice(0, n);
        if (!els.length) out.push(`${sel} missing`);
        for (const el of els) {
          const r = el.getBoundingClientRect();
          const inside = r.left >= -0.5 && r.top >= -0.5 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5;
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          const below = document.elementFromPoint(r.left + r.width / 2, r.bottom - 2);
          const top = !!hit && (el === hit || el.contains(hit)) && !!below && (el === below || el.contains(below));
          if (!inside || !top || r.width < 8 || r.height < 8) {
            out.push(`${sel} ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)} ${inside ? '' : 'OFFSCREEN '}${top ? '' : 'COVERED'}`);
          }
        }
      }
      return out;
    }, selectors);
    visibilityFailures += bad.length;
    appendFileSync(`${out}/visibility-audit.txt`, `${vp.dir} ${name}: ${bad.length ? JSON.stringify(bad) : 'ok'}\n`);
    if (bad.length) console.log(vp.dir, name, 'NOT VISIBLE', bad);
  };
  const shot = async (name) => {
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${dir}/${name}.png` });
    const italics = await page.evaluate(() =>
      [...document.querySelectorAll('#pane *, #modal-root *')]
        .filter((el) => getComputedStyle(el).fontStyle === 'italic' && (el.textContent ?? '').trim())
        .map((el) => (el.textContent ?? '').trim().slice(0, 60)),
    );
    appendFileSync(`${out}/italic-audit.txt`, `${vp.dir} ${name}: ${italics.length ? JSON.stringify(italics) : 'none'}\n`);
    console.log(vp.dir, name, italics.length ? `ITALIC ${italics.length}` : '');
  };

  await page.locator('.nav-btn[data-tab="camp"]').click();
  await shot('camp');
  await mustSee('camp', [['.quest-strip'], ['.chest-chip'], ['.round-btn[data-action="gear-hub"]'], ['.round-btn.bag'], ['.shop-btn'], ['.util-cap', 3], ['.gear-combat-readout'], ['.hud-cog'], ['.plate .avatar'], ['.wallet-plus', 2], ['.gear-grid']]);

  await page.locator('[data-action="camp-pane"][data-pane="shop"]').click();
  await shot('camp-shop');
  await mustSee('camp-shop', [['.pane-back'], ['.shop-offer-name', 4], ['.shop-offer-price', 4]]);
  await page.locator('[data-action="camp-pane"][data-pane="gear"]').click();
  await page.waitForTimeout(200);

  await page.locator('[data-action="gear-hub"]').first().click();
  await shot('arsenal');
  await mustSee('arsenal', [['#modal-root .close-x'], ['#modal-root .gear-hub-tab', 3]]);
  await closeSheet(page);

  await page.locator('.round-btn[data-action="bag"]').click();
  await shot('bag');
  await mustSee('bag', [['#modal-root .close-x']]);
  await closeSheet(page);

  await page.locator('.quest-strip').click();
  await shot('quest-hub');
  await mustSee('quest-hub', [['#modal-root .close-x'], ['#modal-root .qh-tab', 2]]);
  await closeSheet(page);

  await page.locator('.plate .avatar').click();
  await shot('hero');
  await mustSee('hero', [['#modal-root .close-x']]);
  await closeSheet(page);

  await page.locator('.hud-cog').click();
  await shot('settings');
  await mustSee('settings', [['#modal-root .close-x']]);
  await closeSheet(page);

  await page.locator('.nav-btn[data-tab="skill"]').click();
  await shot('skill');
  await mustSee('skill', [['.sb-slot', 4], ['.pick-row'], ['.skill-row'], ['.sheet-primary']]);

  await page.locator('.nav-btn[data-tab="adventure"]').click();
  await shot('adventure');
  await mustSee('adventure', [['.diff-row .chip', 2], ['.act-switch'], ['.stage-row', vp.w > vp.h ? 2 : 5]]);

  await page.locator('.nav-btn[data-tab="clan"]').click();
  await shot('clan');
  await mustSee('clan', [['[data-action="clan-join"]'], ['[data-action="clan-request"]'], ['[data-action="clan-create-toggle"]']]);
  await page.locator('[data-action="clan-create-toggle"]').click();
  await shot('clan-create');
  await mustSee('clan-create', [['[data-action="clan-create"]'], ['#clan-name']]);
  await page.locator('[data-action="clan-create-toggle"]').click();
  await page.locator('.hub-list [data-action="clan-pane"][data-pane="town"]').click();
  await shot('clan-services');
  await mustSee('clan-services', [['.page-head .pane-back'], ['.svc-tile', 2]]);
  await page.locator('[data-action="clan-back"]').click();

  await page.locator('.nav-btn[data-tab="camp"]').click();
  await page.waitForTimeout(200);
  await page.locator('#battle-btn').click();
  await page.waitForTimeout(3500);
  await shot('combat');
  await mustSee('combat', [['.quest-strip'], ['.round-btn.bag'], ['#battle-btn'], ['.hud-btn.chat'], ['#fight-toggle'], ['#speed'], ['.hud-cog']]);

  await page.close();

  // Joined clan: Hall sections (the create/join form is the first Clan shot).
  const hall = await browser.newPage({ viewport: { width: vp.w, height: vp.h }, deviceScaleFactor: 2 });
  await boot(hall);
  await hall.evaluate(async () => {
    const g = window.__daggahGame;
    g.save.crystals = 2000;
    g.save.stagesCleared = 15;
    await g.createClan('Nightscar Wolves');
    g.fillAiClanRoster();
  });
  await hall.locator('.nav-btn[data-tab="clan"]').click();
  await hall.waitForTimeout(400);
  await hall.screenshot({ path: `${dir}/clan-hall-overview.png` });
  console.log(vp.dir, 'clan-hall-overview');
  for (const section of ['battle', 'roster', 'season', 'manage']) {
    await hall.locator(`.hub-list [data-action="clan-section"][data-section="${section}"]`).click();
    await hall.waitForTimeout(500);
    await hall.screenshot({ path: `${dir}/clan-hall-${section}.png` });
    const hidden = await hall.evaluate(() => {
      const back = document.querySelector('.page-head .pane-back');
      if (!back) return 'no back arrow';
      const r = back.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return back === hit || back.contains(hit) ? '' : 'back arrow covered';
    });
    if (hidden) {
      visibilityFailures += 1;
      appendFileSync(`${out}/visibility-audit.txt`, `${vp.dir} clan-hall-${section}: ${hidden}\n`);
      console.log(vp.dir, `clan-hall-${section}`, hidden);
    }
    console.log(vp.dir, `clan-hall-${section}`);
    await hall.locator('[data-action="clan-back"]').click();
    await hall.waitForTimeout(250);
  }
  await hall.close();

  // Boss fight: name and HP bar replace the stage title and track.
  const boss = await browser.newPage({ viewport: { width: vp.w, height: vp.h }, deviceScaleFactor: 2 });
  await boot(boss);
  await boss.evaluate(() => {
    const g = window.__daggahGame;
    g.save.level = 20;
    g.save.stagesCleared = 30;
    g.save.currentStage = 0;
  });
  await boss.locator('#battle-btn').click();
  await boss.evaluate(() => {
    const g = window.__daggahGame;
    g.cycleSpeed();
    g.cycleSpeed();
  });
  let found = false;
  for (let i = 0; i < 240 && !found; i++) {
    await boss.waitForTimeout(500);
    found = await boss.evaluate(() => document.querySelector('#frame').classList.contains('boss-fight'));
  }
  await boss.waitForTimeout(1500);
  await boss.screenshot({ path: `${dir}/combat-boss.png` });
  console.log(vp.dir, 'combat-boss', found ? '' : 'NO BOSS REACHED');
  await boss.close();
}
await browser.close();
console.log(visibilityFailures ? `visibility failures: ${visibilityFailures}` : 'visibility: all primary controls fully visible');
