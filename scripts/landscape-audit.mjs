/**
 * Landscape UI audit: real-browser screenshots and overflow checks.
 *
 *   node scripts/landscape-audit.mjs --phase before|after [--check] [--url http://127.0.0.1:5173]
 *
 * Screenshots land in LANDSCAPE_OUT (default: the project media/landscape-fix folder).
 * --check exits 1 when key controls overflow, clip, or sit under 40px.
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const PHASE = process.argv.includes('--phase')
  ? process.argv[process.argv.indexOf('--phase') + 1]
  : 'before';
const CHECK = process.argv.includes('--check');
const URL = process.argv.includes('--url')
  ? process.argv[process.argv.indexOf('--url') + 1]
  : 'http://127.0.0.1:5173/';
const OUT =
  process.env.LANDSCAPE_OUT ||
  '/cursor/stores/bc-01a1d85f-ee9e-75c0-999c-a74d21e1e1a8/media/landscape-fix';

const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome-stable';

const PHONES = [
  { name: '844x390', width: 844, height: 390 },
  { name: '932x430', width: 932, height: 430 },
  { name: '812x375', width: 812, height: 375 },
  { name: '667x375', width: 667, height: 375 },
  { name: '740x360', width: 740, height: 360 },
  { name: '800x360', width: 800, height: 360 },
];
const EXTRA = [
  { name: '1024x768', width: 1024, height: 768 },
  { name: '1280x800', width: 1280, height: 800 },
  { name: 'portrait-390x844', width: 390, height: 844 },
];

const ONLY = (process.env.LANDSCAPE_VIEWPORTS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

/** Screens taken at every phone width, plus tablet/desktop/portrait. */
const KEY_SCREENS = ['camp', 'skill', 'clan-overview', 'compare', 'result', 'toasts', 'settings'];
/** Full catalog — primary phone, and the narrowest phone so short layouts are proven. */
const FULL_VIEWPORTS = new Set(['844x390', '667x375']);

function archive() {
  const top = (rank, name, ai) => ({
    rank,
    name,
    code: 'VOID',
    wins: 40 - rank,
    losses: rank,
    tokens: 100,
    members: 8,
    score: 900 - rank * 10,
    isPlayer: rank === 2,
    isAi: ai,
  });
  const personal = {
    level: 20,
    heroClass: 'Warrior',
    loginDays: 12,
    stagesCleared: 40,
    clanWins: 6,
    clanLosses: 2,
    dungeonClears: 4,
    marksEarned: 80,
    marksTotal: 80,
    titlesEarned: ['Nightscar'],
  };
  const clan = {
    name: 'Void Lark Cohort',
    code: 'VOID',
    rank: 2,
    wins: 18,
    losses: 4,
    tokens: 240,
    members: 8,
    score: 880,
    crest: true,
  };
  const entry = {
    seasonId: 3,
    endedAt: Date.now(),
    top3: [top(1, 'Ash Choir', true), top(2, 'Void Lark Cohort', false), top(3, 'Rime Hall', true)],
    personal,
    clan,
  };
  return entry;
}

async function shot(page, dir, name) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}.png`);
  if (name === 'toasts') {
    await page.addStyleTag({
      content: '#frame .toast{opacity:1 !important;animation:none !important;transform:none !important}',
    });
  }
  let lastErr;
  for (let i = 0; i < 3; i++) {
    try {
      await page.screenshot({ path: file });
      return file;
    } catch (err) {
      lastErr = err;
      await page.waitForTimeout(200);
    }
  }
  throw lastErr;
}

async function boot(page, { stopAt } = {}) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('daggah.guestPlay', '1');
    } catch {
      /* ignore */
    }
  });
  if (stopAt === 'login') {
    await page.addInitScript(() => {
      try {
        localStorage.removeItem('daggah.guestPlay');
      } catch {
        /* ignore */
      }
    });
  }
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('#frame', { timeout: 20000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);

  if (stopAt === 'login') {
    await page.waitForSelector('.login-sheet', { timeout: 8000 });
    return;
  }

  const guest = page.locator('[data-action="guest"]');
  if (await guest.count()) {
    if (await guest.first().isVisible().catch(() => false)) {
      await guest.first().click();
      await page.waitForTimeout(200);
    }
  }

  if (stopAt === 'class') {
    await page.waitForSelector('[data-action="pick-class"]', { timeout: 8000 });
    return;
  }

  const pick = page.locator('[data-action="pick-class"][data-id="Warrior"]');
  if (await pick.count()) {
    if (await pick.first().isVisible().catch(() => false)) {
      await pick.first().click();
      await page.waitForTimeout(500);
    }
  }

  if (stopAt === 'tutorial') {
    await page.waitForSelector('[data-action="tut-go"]', { timeout: 8000 });
    return;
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
    g.save.level = 20;
    g.save.gold = 8000;
    g.save.crystals = 3991;
    g.save.dust = 420;
    g.save.tutorial.step = 99;
    g.save.tutorial.everCompleted = true;
    g.save.tutorial.skipped = true;
    g.muted = true;
    try {
      g.ensurePracticeClanRoster();
    } catch {
      /* clan optional */
    }
    g.changed();
  });
  await page.waitForTimeout(250);
  await dismiss(page);
}

async function dismiss(page) {
  for (let i = 0; i < 4; i++) {
    const open = await page.locator('#modal-root .dim').count();
    if (!open) break;
    const btn = page.locator(
      '#modal-root [data-action="close"]:visible, #modal-root [data-action="bag-close"]:visible, #modal-root [data-action="res-ok"], #modal-root [data-action="ceremony-continue"], #modal-root [data-action="cmp-keep"], #modal-root [data-action="guest"]',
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
    document.querySelectorAll('#toasts .toast, .levelup').forEach((n) => n.remove());
  });
}

async function goTab(page, tab) {
  await dismiss(page);
  await page.locator(`#nav [data-tab="${tab}"]`).click();
  await page.waitForTimeout(180);
}

async function openCompare(page) {
  await dismiss(page);
  await page.evaluate(() => {
    const g = window.__daggahGame;
    const w = g.save.gear.weapon;
    const item = JSON.parse(JSON.stringify(w));
    item.id = 'landscape-cmp-item';
    item.name = 'Hungering Edge';
    item.rarity = 'epic';
    const s = item.stats || {};
    s.hp = Math.round((w.stats?.hp || 240) * 0.66);
    s.critRate = (w.stats?.critRate || 0.15) * 0.66;
    s.critDmg = Math.max(0, (w.stats?.critDmg || 0.49) - 0.49);
    s.skillPower = (w.stats?.skillPower || 0.49) * 0.66;
    s.haste = 0;
    s.energyRegen = Math.round(((w.stats?.energyRegen || 16) * 0.65) * 10) / 10;
    item.stats = s;
    g.save.pending = [item];
    g.changed();
  });
  await page.waitForSelector('.cmp .card', { timeout: 4000 });
  await page.waitForTimeout(150);
}

async function openResult(page) {
  await dismiss(page);
  await page.evaluate(() => {
    const g = window.__daggahGame;
    g.lastFight = {
      kind: 'dungeon',
      title: '[Normal] Nightscar Depths 10-5',
      success: true,
      duration: 5.5,
      deaths: 0,
      dpsBoard: [],
      loot: [],
      koOrder: [
        { name: 'Daggah, the Hungering', side: 'foe', role: 'boss', time: 4.6 },
        { name: 'Abyss Crawler', side: 'foe', role: 'fallen', time: 5.5 },
        { name: 'Abyss Bat', side: 'foe', role: 'fallen', time: 5.5 },
      ],
    };
    g.emit({
      t: 'result',
      result: {
        kind: 'stageClear',
        title: '[Normal] Nightscar Depths 10-5',
        success: true,
        loot: [],
        xp: 120,
        fight: g.lastFight,
      },
    });
  });
  await page.waitForSelector('.fight-sheet', { timeout: 4000 });
  await page.waitForTimeout(150);
}

async function openToasts(page) {
  await dismiss(page);
  await goTab(page, 'camp');
  await page.evaluate(() => {
    const g = window.__daggahGame;
    g.toast('Primary skill not ready', 'bad');
    g.toast('Primary skill not ready', 'info');
  });
  await page.waitForSelector('.toast', { timeout: 2000 });
  await page.waitForTimeout(80);
}

async function openSettings(page) {
  await dismiss(page);
  await goTab(page, 'camp');
  await page.locator('[data-action="settings"]').first().click();
  await page.waitForSelector('.sheet', { timeout: 4000 });
}

async function openChat(page) {
  await dismiss(page);
  await page.locator('#battle-btn').click();
  await page.waitForTimeout(400);
  await page.locator('[data-action="chat"]').first().click();
  await page.waitForSelector('.sheet', { timeout: 4000 });
}

async function openQuest(page) {
  await dismiss(page);
  await goTab(page, 'camp');
  await page.locator('#pane [data-action="quest-hub"]').first().click();
  await page.waitForSelector('.sheet', { timeout: 4000 });
}

async function openItem(page) {
  await dismiss(page);
  await goTab(page, 'camp');
  await page.locator('.slot[data-slot="weapon"]').click();
  await page.waitForSelector('.card', { timeout: 4000 });
}

async function openClan(page, section) {
  await dismiss(page);
  await goTab(page, 'clan');
  await page.waitForSelector('.hub-list, .clan-empty, .clan-sec, .clan-sub', { timeout: 4000 });
  if (section && section !== 'overview') {
    await page
      .locator(`.hub-list [data-action="clan-section"][data-section="${section}"], .clan-sec[data-section="${section}"]`)
      .first()
      .click();
    await page.waitForTimeout(150);
  }
}

async function openServices(page) {
  await openClan(page, 'overview');
  await page.locator('.hub-list [data-action="clan-pane"][data-pane="town"], .clan-sub[data-pane="town"]').first().click();
  await page.waitForTimeout(200);
}

async function openSeason(page) {
  await openServices(page);
  await page.locator('[data-action="season-board"]').first().click();
  await page.waitForSelector('.sheet', { timeout: 4000 });
}

async function openArsenal(page) {
  await dismiss(page);
  await goTab(page, 'camp');
  await page.locator('[data-action="gear-hub"]').first().click();
  await page.waitForSelector('.sheet, .gear-hub-tab', { timeout: 4000 });
}

async function openShop(page) {
  await dismiss(page);
  await goTab(page, 'camp');
  await page.locator('[data-action="camp-pane"][data-pane="shop"]').click();
  await page.waitForTimeout(200);
}

async function openSignup(page) {
  await page.locator('[data-action="mode-register"]').click();
  await page.waitForTimeout(150);
}

async function openHof(page) {
  await dismiss(page);
  await page.evaluate((entry) => {
    const g = window.__daggahGame;
    g.save.seasonLegacy = g.save.seasonLegacy || { marks: 0, titles: [], hallOfFame: [], pending: null };
    g.save.seasonLegacy.pending = entry;
    g.save.seasonLegacy.hallOfFame = [entry];
    g.emit({ t: 'season-reset' });
  }, archive());
  await page.waitForSelector('.season-end', { timeout: 4000 });
  await page.waitForTimeout(150);
}

async function openVictory(page) {
  await dismiss(page);
  await page.evaluate(() => {
    const g = window.__daggahGame;
    const mvp = {
      id: 'you',
      name: 'You',
      heroClass: 'Warrior',
      team: 'ally',
      isPlayer: true,
      isAi: false,
      damage: 1200,
      dps: 218,
      rank: 1,
      cp: 2400,
    };
    const rival = {
      id: 'rival',
      name: 'Rime Warden',
      heroClass: 'Mage',
      team: 'enemy',
      isPlayer: false,
      isAi: true,
      damage: 800,
      dps: 145,
      rank: 2,
      cp: 2100,
    };
    g.lastFight = {
      kind: 'pvp',
      title: 'Clan Victory',
      success: true,
      duration: 18,
      deaths: 1,
      tokens: 12,
      dpsBoard: [mvp, rival],
      loot: [],
      koOrder: [
        { name: 'Rime Warden', side: 'foe', time: 12 },
        { name: 'Ash Blade', side: 'foe', time: 16 },
      ],
    };
    g.emit({
      t: 'pvp',
      tokens: 12,
      result: {
        won: true,
        allyKills: 4,
        enemyKills: 1,
        duration: 18,
        timedOut: false,
        log: [],
        playback: [],
        fighters: [],
        allyHpLeft: 300,
        enemyHpLeft: 0,
        allyTeam: [{ name: 'You', heroClass: 'Warrior', hp: 80, maxHp: 120, isAi: false }],
        enemyTeam: [{ name: 'Rime Warden', heroClass: 'Mage', hp: 0, maxHp: 100, isAi: true }],
        practiceAi: true,
        bracket: 'silver',
        challengeUp: false,
        teamCp: 2400,
        dpsBoard: [mvp, rival],
        mvp,
        enemyMvp: rival,
        matchBandLabel: '±8% CP',
      },
    });
  });
  await page.waitForSelector('.pvp-sheet, .sheet', { timeout: 8000 });
  await page.waitForTimeout(200);
}

const SCREENS = {
  login: async (page) => {
    await boot(page, { stopAt: 'login' });
  },
  signup: async (page) => {
    await boot(page, { stopAt: 'login' });
    await openSignup(page);
  },
  'class-pick': async (page) => {
    await boot(page, { stopAt: 'class' });
  },
  tutorial: async (page) => {
    await boot(page, { stopAt: 'tutorial' });
  },
  camp: async (page) => {
    await boot(page);
    await goTab(page, 'camp');
  },
  shop: async (page) => {
    await boot(page);
    await openShop(page);
  },
  skill: async (page) => {
    await boot(page);
    await goTab(page, 'skill');
  },
  adventure: async (page) => {
    await boot(page);
    await goTab(page, 'adventure');
  },
  'clan-overview': async (page) => {
    await boot(page);
    await openClan(page, 'overview');
  },
  'clan-battle': async (page) => {
    await boot(page);
    await openClan(page, 'battle');
  },
  'clan-roster': async (page) => {
    await boot(page);
    await openClan(page, 'roster');
  },
  'clan-season': async (page) => {
    await boot(page);
    await openClan(page, 'season');
  },
  'clan-services': async (page) => {
    await boot(page);
    await openServices(page);
  },
  settings: async (page) => {
    await boot(page);
    await openSettings(page);
  },
  chat: async (page) => {
    await boot(page);
    await openChat(page);
  },
  'quest-hub': async (page) => {
    await boot(page);
    await openQuest(page);
  },
  'season-board': async (page) => {
    await boot(page);
    await openSeason(page);
  },
  arsenal: async (page) => {
    await boot(page);
    await openArsenal(page);
  },
  compare: async (page) => {
    await boot(page);
    await openCompare(page);
  },
  'item-popup': async (page) => {
    await boot(page);
    await openItem(page);
  },
  result: async (page) => {
    await boot(page);
    await openResult(page);
  },
  victory: async (page) => {
    await boot(page);
    await openVictory(page);
  },
  toasts: async (page) => {
    await boot(page);
    await openToasts(page);
  },
  'hall-of-fame': async (page) => {
    await boot(page);
    await openHof(page);
  },
};

async function measure(page) {
  return page.evaluate(() => {
    const frame = document.querySelector('#frame');
    if (!frame) return [{ kind: 'missing-frame' }];
    const fr = frame.getBoundingClientRect();
    const problems = [];
    const tabs = '.clan-sec, .clan-sub, .gear-hub-tab, .tabs .tb, .nav-btn, .login-tabs .chip';
    const buttons = 'button.btn, .round-btn, .hud-btn, .close-x, .speed-btn, .quest-fab, .sheet-back, .clan-sec, .clan-sub, .gear-hub-tab, .tabs .tb, .nav-btn, .pane-back, .act-arrow, .pick-row, .skill-row, .stage-row, .hud-cog, .quest-strip, .chest-chip';
    const see = (el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || r.width < 2 || r.height < 2) return null;
      return { r, cs };
    };
    // Content inside a scrollport that itself sits in the frame is reachable, not clipped.
    const scrollportInside = (el) => {
      let n = el.parentElement;
      while (n && n !== frame) {
        const s = getComputedStyle(n);
        const scrolls = ['auto', 'scroll'].includes(s.overflowY) || ['auto', 'scroll'].includes(s.overflowX);
        if (scrolls && n.scrollHeight > n.clientHeight + 2) {
          const nr = n.getBoundingClientRect();
          return nr.top >= fr.top - 2 && nr.bottom <= fr.bottom + 2 && nr.left >= fr.left - 2 && nr.right <= fr.right + 2;
        }
        n = n.parentElement;
      }
      return false;
    };
    const visibleRect = (el) => {
      let top = el.getBoundingClientRect().top;
      let left = el.getBoundingClientRect().left;
      let bottom = el.getBoundingClientRect().bottom;
      let right = el.getBoundingClientRect().right;
      let n = el.parentElement;
      while (n) {
        const s = getComputedStyle(n);
        if (s.overflowX !== 'visible' || s.overflowY !== 'visible') {
          const nr = n.getBoundingClientRect();
          top = Math.max(top, nr.top);
          left = Math.max(left, nr.left);
          bottom = Math.min(bottom, nr.bottom);
          right = Math.min(right, nr.right);
          if (right - left < 1 || bottom - top < 1) return null;
        }
        n = n.parentElement;
      }
      return { top, left, bottom, right, width: right - left, height: bottom - top };
    };
    const clippedUnscrollable = (el) => {
      const r = el.getBoundingClientRect();
      let n = el.parentElement;
      while (n && n !== frame) {
        const s = getComputedStyle(n);
        const scrolls = ['auto', 'scroll'].includes(s.overflowY) || ['auto', 'scroll'].includes(s.overflowX);
        if (scrolls && n.scrollHeight > n.clientHeight + 2) return false;
        if (s.overflowY === 'hidden' || s.overflowX === 'hidden') {
          const nr = n.getBoundingClientRect();
          if (r.bottom > nr.bottom + 2 || r.right > nr.right + 2 || r.top < nr.top - 2 || r.left < nr.left - 2) return true;
        }
        n = n.parentElement;
      }
      return false;
    };
    const label = (el) => (el.innerText || el.textContent || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 48);

    for (const el of document.querySelectorAll(tabs)) {
      const box = see(el);
      if (!box) continue;
      const over = el.scrollWidth > el.clientWidth + 2;
      if (over) problems.push({ kind: 'tab-overflow', text: label(el), w: Math.round(box.r.width), sw: el.scrollWidth });
    }
    for (const el of document.querySelectorAll(buttons)) {
      const box = see(el);
      if (!box) continue;
      if (box.r.height < 39.5) {
        problems.push({ kind: 'touch', text: label(el), h: Math.round(box.r.height) });
      }
    }
    for (const el of document.querySelectorAll('.card .st')) {
      const box = see(el);
      if (!box) continue;
      const line = parseFloat(box.cs.lineHeight) || 16;
      if (el.scrollHeight > line * 1.55) {
        problems.push({ kind: 'stat-wrap', text: label(el), sh: el.scrollHeight, line });
      }
    }
    for (const el of document.querySelectorAll('#modal-root .sheet, #modal-root .card, #modal-root .cmp-wrap')) {
      const box = see(el);
      if (!box) continue;
      if (clippedUnscrollable(el)) {
        problems.push({ kind: 'offscreen', text: el.className.toString().slice(0, 40), bottom: Math.round(box.r.bottom), frameBottom: Math.round(fr.bottom) });
        continue;
      }
      if (scrollportInside(el)) continue;
      const vis = visibleRect(el);
      if (!vis) continue;
      if (vis.bottom > fr.bottom + 2 || vis.right > fr.right + 2 || vis.top < fr.top - 2 || vis.left < fr.left - 2) {
        problems.push({
          kind: 'offscreen',
          text: el.className.toString().slice(0, 40),
          bottom: Math.round(vis.bottom),
          frameBottom: Math.round(fr.bottom),
          right: Math.round(vis.right),
          frameRight: Math.round(fr.right),
        });
      }
    }
    const cont = document.querySelector('.sheet .btns, .cmp-btns');
    for (const chip of document.querySelectorAll('.replay-chip')) {
      const box = see(chip);
      if (!box) continue;
      const vis = visibleRect(chip);
      if (vis && (vis.right > fr.right + 2 || vis.bottom > fr.bottom + 2 || vis.left < fr.left - 2)) {
        problems.push({ kind: 'ko-clip', text: label(chip) });
      }
      if (cont && vis) {
        const br = visibleRect(cont) || cont.getBoundingClientRect();
        const overlap = !(vis.bottom <= br.top + 1 || vis.top >= br.bottom - 1 || vis.right <= br.left + 1 || vis.left >= br.right - 1);
        if (overlap && br.height > 10) problems.push({ kind: 'button-overlap', text: label(chip) });
      }
    }
    for (const el of document.querySelectorAll('.toast')) {
      const box = see(el);
      if (!box) continue;
      if (box.r.height > 52 || box.r.width > Math.min(300, fr.width * 0.55)) {
        problems.push({ kind: 'toast-huge', text: label(el), h: Math.round(box.r.height), w: Math.round(box.r.width) });
      }
    }
    // Quest/chest FAB cluster + DPS must stay clear of Camp/nav, orbs, level, crystals, and fight chrome.
    if (frame.classList.contains('landscape-phone')) {
      const pad = 3;
      const hits = (a, b) =>
        !(a.bottom + pad <= b.top || a.top >= b.bottom + pad || a.right + pad <= b.left || a.left >= b.right + pad);
      const subjects = [];
      const stack = document.querySelector('#quest-stack');
      const fab = document.querySelector('#quest-fab');
      const chest = document.querySelector('#camp-chest-fab');
      const dps = document.querySelector('#hud-dps');
      if (stack && see(stack)) subjects.push({ name: 'quest-stack', r: stack.getBoundingClientRect() });
      if (fab && see(fab)) subjects.push({ name: 'quest-fab', r: fab.getBoundingClientRect() });
      if (chest && see(chest)) subjects.push({ name: 'camp-chest-fab', r: chest.getBoundingClientRect() });
      if (dps && see(dps)) subjects.push({ name: 'hud-dps', r: dps.getBoundingClientRect() });
      const keepClear = document.querySelectorAll(
        '.nav-btn, .hud-btn, .lvl-badge, .crystal-wallet, .orb, .orb .val, .speed-btn, #battle-btn, .xpbar',
      );
      for (const sub of subjects) {
        for (const el of keepClear) {
          const box = see(el);
          if (!box) continue;
          if (hits(sub.r, box.r)) {
            problems.push({
              kind: 'quest-overlap',
              text: `${sub.name}×${el.id || el.className.toString().split(/\s+/).slice(0, 2).join('.') || label(el)}`,
            });
          }
        }
      }
      // Chest must sit beside quest (same cluster), not mirrored stage-right.
      if (fab && chest && see(fab) && see(chest)) {
        const qr = fab.getBoundingClientRect();
        const cr = chest.getBoundingClientRect();
        const gap = cr.left - qr.right;
        if (gap < -2 || gap > 24 || Math.abs(cr.top - qr.top) > 8) {
          problems.push({
            kind: 'chest-cluster',
            text: `gap=${Math.round(gap)} dy=${Math.round(cr.top - qr.top)}`,
          });
        }
      }
    }
    return problems;
  });
}

const SCREEN_FILTER = (process.env.LANDSCAPE_SCREENS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

function screensFor(viewportName) {
  const all =
    FULL_VIEWPORTS.has(viewportName) || viewportName.endsWith('-notch')
      ? Object.keys(SCREENS)
      : KEY_SCREENS;
  if (!SCREEN_FILTER.length) return all;
  return all.filter((name) => SCREEN_FILTER.includes(name));
}

async function runViewport(browser, vp, { notch = false, enforce = false } = {}) {
  const name = notch ? `${vp.name}-notch` : vp.name;
  const dir = path.join(OUT, PHASE, name);
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 1,
    hasTouch: true,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  if (notch) {
    await page.addInitScript(() => {
      const apply = () => {
        const s = document.createElement('style');
        s.id = 'notch-sim';
        s.textContent = '#app{padding-left:47px !important;padding-right:21px !important;padding-top:0 !important;padding-bottom:0 !important;}';
        document.documentElement.appendChild(s);
      };
      if (document.documentElement) apply();
      else document.addEventListener('DOMContentLoaded', apply);
    });
  }
  const failures = [];
  const files = [];
  for (const screen of screensFor(name)) {
    try {
      await SCREENS[screen](page);
      const file = await shot(page, dir, screen);
      files.push(file);
      if (CHECK && enforce && (KEY_SCREENS.includes(screen) || FULL_VIEWPORTS.has(name) || notch)) {
        const problems = await measure(page);
        for (const p of problems) failures.push({ viewport: name, screen, ...p });
      }
    } catch (err) {
      failures.push({ viewport: name, screen, kind: 'error', text: String(err).slice(0, 300) });
      try {
        await shot(page, dir, `${screen}-ERROR`);
      } catch {
        /* ignore */
      }
    }
  }
  await context.close();
  return { files, failures };
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--hide-scrollbars', '--disable-dev-shm-usage', '--no-sandbox'],
  });
  const allFailures = [];
  const viewports = [...PHONES, ...EXTRA].filter((vp) => !ONLY.length || ONLY.includes(vp.name));
  const doNotch = !ONLY.length || ONLY.includes('notch');
  try {
    for (const vp of viewports) {
      process.stdout.write(`\n== ${vp.name} ==\n`);
      const enforce = vp.height <= 520 && vp.width > vp.height;
      const result = await runViewport(browser, vp, { enforce });
      allFailures.push(...result.failures);
      process.stdout.write(`  shots ${result.files.length}, issues ${result.failures.length}\n`);
    }
    if (doNotch) {
      const notchBase = PHONES[0];
      process.stdout.write(`\n== ${notchBase.name} notch ==\n`);
      const notch = await runViewport(browser, notchBase, { notch: true, enforce: true });
      allFailures.push(...notch.failures);
      process.stdout.write(`  shots ${notch.files.length}, issues ${notch.failures.length}\n`);
    }
  } finally {
    await browser.close();
  }
  const report = path.join(OUT, `${PHASE}-issues.json`);
  fs.writeFileSync(report, JSON.stringify(allFailures, null, 2));
  process.stdout.write(`\n${allFailures.length} issues → ${report}\n`);
  if (CHECK && allFailures.length) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
