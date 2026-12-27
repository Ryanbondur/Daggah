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
          const nav = document.querySelector('#nav');
          const navTop = nav?.getBoundingClientRect().top ?? innerHeight;
          const modalOpen = !!document.querySelector('#modal-root .dim');
          const inNav = !!(nav && nav.contains(el));
          const floor = modalOpen || inNav ? innerHeight : Math.min(innerHeight, navTop);
          const inside = r.left >= -0.5 && r.top >= -0.5 && r.right <= innerWidth + 0.5 && r.bottom <= floor + 0.5;
          const inert = getComputedStyle(el).pointerEvents === 'none' || el.classList.contains('disabled');
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          const below = document.elementFromPoint(r.left + r.width / 2, r.bottom - 2);
          const top = inert
            ? true
            : !!hit && (el === hit || el.contains(hit)) && !!below && (el === below || el.contains(below));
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
  const waitForSheet = async (target = page) => {
    await target.waitForTimeout(80);
    const open = await target.evaluate(() => !!document.querySelector('#modal-root .dim'));
    if (!open) return;
    await target.waitForFunction(() => {
      const dim = document.querySelector('#modal-root .dim');
      if (!dim) return true;
      return Number(getComputedStyle(dim).opacity) >= 0.99;
    }, { timeout: 2000 }).catch(() => {});
    await target.waitForTimeout(80);
  };
  const shot = async (name) => {
    await waitForSheet();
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
  const shopSlice = await page.evaluate(() => {
    const list = document.querySelector('.shop-list');
    const navTop = document.querySelector('#nav')?.getBoundingClientRect().top ?? innerHeight;
    const paneBottom = document.querySelector('#pane .pane-inner')?.getBoundingClientRect().bottom ?? navTop;
    const floor = Math.min(navTop, paneBottom, list?.getBoundingClientRect().bottom ?? navTop);
    for (const el of document.querySelectorAll('.shop-offer')) {
      const r = el.getBoundingClientRect();
      if (r.height < 8) continue;
      if (r.top < floor - 0.5 && r.bottom > floor + 0.5) return `${(el.textContent || '').trim().slice(0, 40)} sliced`;
    }
    for (const el of document.querySelectorAll('.shop-offer-name, .shop-offer-meta')) {
      if (el.scrollWidth > el.clientWidth + 1) return `${(el.textContent || '').trim().slice(0, 40)} truncated`;
    }
    return '';
  });
  if (shopSlice) {
    visibilityFailures += 1;
    appendFileSync(`${out}/visibility-audit.txt`, `${vp.dir} camp-shop-slice: ${shopSlice}\n`);
    console.log(vp.dir, 'camp-shop-slice', shopSlice);
  }
  await page.locator('[data-action="camp-pane"][data-pane="gear"]').click();
  await page.waitForTimeout(200);

  await page.locator('[data-action="gear-hub"]').first().click();
  await shot('arsenal');
  await mustSee('arsenal', [['#modal-root .close-x'], ['#modal-root .gear-hub-tab', 3]]);
  const arsenalSlice = await page.evaluate(() => {
    const body = document.querySelector('#modal-root .sheet .body');
    if (!body) return 'arsenal body missing';
    const floor = body.getBoundingClientRect().bottom;
    for (const el of body.querySelectorAll('.loadout-row, .vendor-row')) {
      const r = el.getBoundingClientRect();
      if (r.height < 8) continue;
      if (r.top < floor - 0.5 && r.bottom > floor + 0.5) return `${(el.textContent || '').trim().slice(0, 40)} sliced`;
    }
    return '';
  });
  if (arsenalSlice) {
    visibilityFailures += 1;
    appendFileSync(`${out}/visibility-audit.txt`, `${vp.dir} arsenal-slice: ${arsenalSlice}\n`);
    console.log(vp.dir, 'arsenal-slice', arsenalSlice);
  }
  await closeSheet(page);

  await page.locator('.round-btn[data-action="bag"]').click();
  await shot('bag');
  await mustSee('bag', [['#modal-root .close-x']]);
  const bagSlice = await page.evaluate(() => {
    const body = document.querySelector('#modal-root .sheet .body');
    if (!body) return 'bag body missing';
    const floor = body.getBoundingClientRect().bottom;
    for (const el of body.querySelectorAll('.bag-grid .slot, .bag-grid .bag-empty')) {
      const r = el.getBoundingClientRect();
      if (r.height < 8) continue;
      if (r.top < floor - 0.5 && r.bottom > floor + 0.5) return 'bag slot sliced';
    }
    return '';
  });
  if (bagSlice) {
    visibilityFailures += 1;
    appendFileSync(`${out}/visibility-audit.txt`, `${vp.dir} bag-slice: ${bagSlice}\n`);
    console.log(vp.dir, 'bag-slice', bagSlice);
  }
  await closeSheet(page);

  await page.locator('.quest-strip').click();
  await shot('quest-hub');
  await mustSee('quest-hub', [['#modal-root .close-x'], ['#modal-root .qh-tab', 2]]);
  const questSlice = await page.evaluate(() => {
    const sheet = document.querySelector('#modal-root .sheet');
    const body = document.querySelector('#modal-root .sheet .body');
    if (!sheet || !body) return 'quest body missing';
    const torn = matchMedia('(orientation: portrait)').matches ? 18 : 4;
    const floor = Math.min(body.getBoundingClientRect().bottom, sheet.getBoundingClientRect().bottom - torn);
    for (const el of body.querySelectorAll('.qh-card, .qh-card .btn, .milestone, .qh-chain .row, h3')) {
      const r = el.getBoundingClientRect();
      if (r.height < 8) continue;
      if (r.top < floor - 0.5 && r.bottom > floor + 0.5) return `${(el.textContent || '').trim().slice(0, 40)} sliced`;
    }
    return '';
  });
  if (questSlice) {
    visibilityFailures += 1;
    appendFileSync(`${out}/visibility-audit.txt`, `${vp.dir} quest-slice: ${questSlice}\n`);
    console.log(vp.dir, 'quest-slice', questSlice);
  }
  await page.locator('[data-action="qh-tab"][data-tab="season"]').click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${dir}/quest-hub-season.png` });
  const questSeasonSlice = await page.evaluate(() => {
    const sheet = document.querySelector('#modal-root .sheet');
    const body = document.querySelector('#modal-root .sheet .body');
    if (!sheet || !body) return 'quest season body missing';
    const torn = matchMedia('(orientation: portrait)').matches ? 18 : 4;
    const floor = Math.min(body.getBoundingClientRect().bottom, sheet.getBoundingClientRect().bottom - torn);
    for (const el of body.querySelectorAll('.qh-card, .qh-card .btn, .milestone, .qh-chain .row, h3')) {
      const r = el.getBoundingClientRect();
      if (r.height < 8) continue;
      if (r.top < floor - 0.5 && r.bottom > floor + 0.5) return `${(el.textContent || '').trim().slice(0, 40)} sliced`;
    }
    return '';
  });
  if (questSeasonSlice) {
    visibilityFailures += 1;
    appendFileSync(`${out}/visibility-audit.txt`, `${vp.dir} quest-season-slice: ${questSeasonSlice}\n`);
    console.log(vp.dir, 'quest-season-slice', questSeasonSlice);
  }
  await closeSheet(page);

  await page.locator('.plate .avatar').click();
  await shot('hero');
  await mustSee('hero', [['#modal-root .close-x']]);
  const heroSlice = await page.evaluate(() => {
    const body = document.querySelector('#modal-root .sheet .body');
    if (!body) return 'hero body missing';
    const floor = body.getBoundingClientRect().bottom;
    for (const el of body.querySelectorAll('.row, button')) {
      const r = el.getBoundingClientRect();
      if (r.top < floor - 0.5 && r.bottom > floor + 0.5) return `${(el.textContent || '').trim().slice(0, 40)} sliced`;
    }
    return '';
  });
  if (heroSlice) {
    visibilityFailures += 1;
    appendFileSync(`${out}/visibility-audit.txt`, `${vp.dir} hero-slice: ${heroSlice}\n`);
    console.log(vp.dir, 'hero-slice', heroSlice);
  }
  await closeSheet(page);

  await page.locator('.hud-cog').click();
  await shot('settings');
  await mustSee('settings', [['#modal-root .close-x']]);
  const settingsSlice = await page.evaluate(() => {
    const sheet = document.querySelector('#modal-root .sheet');
    const body = document.querySelector('#modal-root .sheet .body');
    if (!sheet || !body) return 'settings body missing';
    const torn = matchMedia('(orientation: portrait)').matches ? 18 : 4;
    const floor = Math.min(body.getBoundingClientRect().bottom, sheet.getBoundingClientRect().bottom - torn);
    for (const el of body.querySelectorAll('.row, .toggle, .btns .btn, .chip, h3, p')) {
      const r = el.getBoundingClientRect();
      if (r.height < 8) continue;
      if (r.top < floor - 0.5 && r.bottom > floor + 0.5) return `${(el.textContent || '').trim().slice(0, 40)} sliced`;
    }
    return '';
  });
  if (settingsSlice) {
    visibilityFailures += 1;
    appendFileSync(`${out}/visibility-audit.txt`, `${vp.dir} settings-slice: ${settingsSlice}\n`);
    console.log(vp.dir, 'settings-slice', settingsSlice);
  }
  await closeSheet(page);

  await page.locator('.nav-btn[data-tab="skill"]').click();
  await shot('skill');
  await mustSee('skill', [['.sb-slot', 4], ['.pick-row'], ['.skill-row', 4], ['.sheet-primary']]);
  const skillSlice = await page.evaluate(() => {
    const list = document.querySelector('.skill-list');
    const navTop = document.querySelector('#nav')?.getBoundingClientRect().top ?? innerHeight;
    const floor = Math.min(navTop, list?.getBoundingClientRect().bottom ?? navTop);
    for (const el of document.querySelectorAll('.skill-row, .sheet-primary')) {
      const r = el.getBoundingClientRect();
      if (r.top < floor - 0.5 && r.bottom > floor + 0.5) return `${(el.textContent || '').trim().slice(0, 40)} sliced`;
    }
    return '';
  });
  if (skillSlice) {
    visibilityFailures += 1;
    appendFileSync(`${out}/visibility-audit.txt`, `${vp.dir} skill-slice: ${skillSlice}\n`);
    console.log(vp.dir, 'skill-slice', skillSlice);
  }

  await page.locator('.nav-btn[data-tab="adventure"]').click();
  await shot('adventure');
  await mustSee('adventure', [['.diff-row .chip', 2], ['.act-switch'], ['.stage-row', 5]]);
  const stageSlice = await page.evaluate(() => {
    const navTop = document.querySelector('#nav')?.getBoundingClientRect().top ?? innerHeight;
    const paneBottom = document.querySelector('#pane .pane-inner')?.getBoundingClientRect().bottom ?? navTop;
    const floor = Math.min(navTop, paneBottom);
    for (const el of document.querySelectorAll('.stage-row, .repeat-switch, .currency-strip, .act-card')) {
      const r = el.getBoundingClientRect();
      if (r.height < 8) continue;
      if (r.top < floor - 0.5 && r.bottom > floor + 0.5) return `${(el.textContent || '').trim().slice(0, 40)} sliced`;
    }
    return '';
  });
  if (stageSlice) {
    visibilityFailures += 1;
    appendFileSync(`${out}/visibility-audit.txt`, `${vp.dir} adventure-slice: ${stageSlice}\n`);
    console.log(vp.dir, 'adventure-slice', stageSlice);
  }
  const repeatState = await page.evaluate(() => {
    const el = document.querySelector('.repeat-switch');
    if (!el) return 'missing';
    const r = el.getBoundingClientRect();
    const navTop = document.querySelector('#nav')?.getBoundingClientRect().top ?? innerHeight;
    const paneBottom = document.querySelector('#pane .pane-inner')?.getBoundingClientRect().bottom ?? navTop;
    const floor = Math.min(navTop, paneBottom);
    const fullyAbove = r.bottom <= floor + 0.5 && r.top >= -0.5;
    const fullyBelow = r.top >= floor - 0.5;
    if (fullyAbove) {
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      const below = document.elementFromPoint(r.left + r.width / 2, r.bottom - 2);
      const top = !!hit && (el === hit || el.contains(hit)) && !!below && (el === below || el.contains(below));
      return top ? '' : 'Repeat this stage covered';
    }
    if (fullyBelow) return '';
    return `Repeat this stage sliced ${Math.round(r.top)}-${Math.round(r.bottom)} floor ${Math.round(floor)}`;
  });
  if (repeatState) {
    visibilityFailures += 1;
    appendFileSync(`${out}/visibility-audit.txt`, `${vp.dir} adventure-repeat: ${repeatState}\n`);
    console.log(vp.dir, 'adventure-repeat', repeatState);
  }

  await page.locator('.nav-btn[data-tab="clan"]').click();
  await shot('clan');
  await mustSee('clan', [['[data-action="clan-join"]'], ['[data-action="clan-request"]'], ['[data-action="clan-create-toggle"]']]);
  const clanEmptySlice = await page.evaluate(() => {
    const navTop = document.querySelector('#nav')?.getBoundingClientRect().top ?? innerHeight;
    for (const el of document.querySelectorAll('.svc-tile, .pick-row, .sheet-primary')) {
      const r = el.getBoundingClientRect();
      if (r.top < navTop - 0.5 && r.bottom > navTop + 0.5) return `${(el.textContent || '').trim().slice(0, 40)} sliced`;
    }
    return '';
  });
  if (clanEmptySlice) {
    visibilityFailures += 1;
    appendFileSync(`${out}/visibility-audit.txt`, `${vp.dir} clan-empty-slice: ${clanEmptySlice}\n`);
    console.log(vp.dir, 'clan-empty-slice', clanEmptySlice);
  }
  await page.locator('[data-action="clan-create-toggle"]').click();
  await shot('clan-create');
  await mustSee('clan-create', [['[data-action="clan-create"]'], ['#clan-name']]);
  const clanCreateSlice = await page.evaluate(() => {
    const navTop = document.querySelector('#nav')?.getBoundingClientRect().top ?? innerHeight;
    for (const el of document.querySelectorAll('.svc-tile, .pick-row, .sheet-primary, .btn')) {
      const r = el.getBoundingClientRect();
      if (r.height < 8) continue;
      if (r.top < navTop - 0.5 && r.bottom > navTop + 0.5) return `${(el.textContent || '').trim().slice(0, 40)} sliced`;
    }
    return '';
  });
  if (clanCreateSlice) {
    visibilityFailures += 1;
    appendFileSync(`${out}/visibility-audit.txt`, `${vp.dir} clan-create-slice: ${clanCreateSlice}\n`);
    console.log(vp.dir, 'clan-create-slice', clanCreateSlice);
  }
  await page.locator('[data-action="clan-create-toggle"]').click();
  await page.locator('.hub-list [data-action="clan-pane"][data-pane="town"]').click();
  await shot('clan-services');
  await mustSee('clan-services', [['.page-head .pane-back'], ['.svc-tile', 6], ['[data-action="clan-pane"][data-pane="board"]']]);
  const clanServicesSlice = await page.evaluate(() => {
    const navTop = document.querySelector('#nav')?.getBoundingClientRect().top ?? innerHeight;
    for (const el of document.querySelectorAll('.svc-tile')) {
      const r = el.getBoundingClientRect();
      if (r.height < 8) continue;
      if (r.top < navTop - 0.5 && r.bottom > navTop + 0.5) return `${(el.textContent || '').trim().slice(0, 40)} sliced`;
    }
    return '';
  });
  if (clanServicesSlice) {
    visibilityFailures += 1;
    appendFileSync(`${out}/visibility-audit.txt`, `${vp.dir} clan-services-slice: ${clanServicesSlice}\n`);
    console.log(vp.dir, 'clan-services-slice', clanServicesSlice);
  }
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
  const overviewHidden = await hall.evaluate(() => {
    const navTop = document.querySelector('#nav')?.getBoundingClientRect().top ?? innerHeight;
    const tiles = [...document.querySelectorAll('.hub-list .svc-tile')];
    if (tiles.length < 5) return 'hall rows missing';
    for (const el of tiles) {
      const r = el.getBoundingClientRect();
      const sliced = r.top < navTop - 0.5 && r.bottom > navTop + 0.5;
      if (sliced) return `${(el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40)} sliced`;
      if (r.bottom <= navTop + 0.5 && r.top >= -0.5) {
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!(hit && (el === hit || el.contains(hit)))) return `${(el.textContent || '').trim().slice(0, 40)} covered`;
      }
    }
    const last = tiles.at(-1);
    const pane = document.querySelector('#pane .pane-inner');
    if (pane) pane.scrollTop = pane.scrollHeight;
    const lr = last.getBoundingClientRect();
    if (lr.bottom > navTop + 0.5 || lr.top < 0) return 'Clan options still cut off after scroll';
    if (pane) pane.scrollTop = 0;
    return '';
  });
  if (overviewHidden) {
    visibilityFailures += 1;
    appendFileSync(`${out}/visibility-audit.txt`, `${vp.dir} clan-hall-overview: ${overviewHidden}\n`);
    console.log(vp.dir, 'clan-hall-overview', overviewHidden);
  }
  console.log(vp.dir, 'clan-hall-overview');
  for (const section of ['battle', 'roster', 'season', 'manage']) {
    await hall.locator(`.hub-list [data-action="clan-section"][data-section="${section}"]`).click();
    await hall.waitForTimeout(500);
    await hall.screenshot({ path: `${dir}/clan-hall-${section}.png` });
    const hidden = await hall.evaluate((sectionName) => {
      const back = document.querySelector('.page-head .pane-back');
      if (!back) return 'no back arrow';
      const r = back.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!(back === hit || back.contains(hit))) return 'back arrow covered';
      const navTop = document.querySelector('#nav')?.getBoundingClientRect().top ?? innerHeight;
      const need = sectionName === 'battle'
        ? [...document.querySelectorAll('#pane button')].filter((el) => /Challenge up|Queue 4v4|Start Clan Raid/.test(el.textContent || ''))
        : [];
      for (const el of need) {
        const b = el.getBoundingClientRect();
        if (b.bottom > navTop + 0.5 || b.top < 0) return `${(el.textContent || '').trim()} cut off`;
        const inert = getComputedStyle(el).pointerEvents === 'none' || el.classList.contains('disabled');
        if (inert) continue;
        const mid = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        if (!(el === mid || el.contains(mid))) return `${(el.textContent || '').trim()} covered`;
      }
      const sliceSel = sectionName === 'roster'
        ? '.clan-member, .clan-fill-ai'
        : sectionName === 'season'
          ? '.lb-row, .lb-activity, .menu-note'
          : sectionName === 'battle'
            ? '#pane button, .loadout-bar, .clan-kicker'
            : '';
      if (sliceSel) {
        const rows = document.querySelector('.lb-rows');
        const roster = document.querySelector('.clan-roster');
        const paneBottom = document.querySelector('#pane .pane-inner')?.getBoundingClientRect().bottom ?? navTop;
        const clip = rows && sectionName === 'season'
          ? Math.min(navTop, paneBottom, rows.getBoundingClientRect().bottom)
          : roster && sectionName === 'roster'
            ? Math.min(navTop, paneBottom, roster.getBoundingClientRect().bottom)
            : Math.min(navTop, paneBottom);
        for (const el of document.querySelectorAll(sliceSel)) {
          const b = el.getBoundingClientRect();
          if (b.height < 8) continue;
          // A row that crosses the fold is sliced even when a scroll box clips the paint.
          if (b.top < clip - 0.5 && b.bottom > clip + 0.5) return `${(el.textContent || '').trim().slice(0, 40)} sliced`;
        }
      }
      return '';
    }, section);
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
  await boss.waitForTimeout(400);
  const bossModal = await boss.evaluate(() => !!document.querySelector('#modal-root .dim'));
  if (bossModal) {
    await boss.waitForFunction(() => {
      const dim = document.querySelector('#modal-root .dim');
      if (!dim) return true;
      return Number(getComputedStyle(dim).opacity) >= 0.99;
    }, { timeout: 2000 }).catch(() => {});
    await boss.waitForTimeout(120);
  }
  await boss.screenshot({ path: `${dir}/combat-boss.png` });
  console.log(vp.dir, 'combat-boss', found ? (bossModal ? 'result-sheet' : '') : 'NO BOSS REACHED');
  await boss.close();
}
await browser.close();
console.log(visibilityFailures ? `visibility failures: ${visibilityFailures}` : 'visibility: all primary controls fully visible');
