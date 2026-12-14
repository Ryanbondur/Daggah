/**
 * Capture AUTO toggle + skill bar HUD shots for the redesign PR.
 * Usage: node scripts/auto-skill-bar-shots.mjs [--url http://127.0.0.1:5173]
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const URL = process.argv.includes('--url')
  ? process.argv[process.argv.indexOf('--url') + 1]
  : 'http://127.0.0.1:5173/';
const OUT =
  process.env.AUTO_SKILL_OUT ||
  '/cursor/stores/bc-01a1d85f-ee9e-75c0-999c-a74d21e1e1a8/media/auto-skill-bar';
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome-stable';

fs.mkdirSync(OUT, { recursive: true });

const VIEWPORTS = [
  { name: 'portrait-390x844', width: 390, height: 844 },
  { name: '844x390', width: 844, height: 390 },
  { name: '667x375', width: 667, height: 375 },
];

async function prep(page) {
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.waitForFunction(() => !!window.__daggahGame, null, { timeout: 60_000 });
  await page.evaluate(() => {
    const g = window.__daggahGame;
    // Skip gates / tutorial noise for clean HUD shots.
    g.save.classPicked = true;
    g.save.heroClass = 'Warrior';
    g.save.level = 12;
    g.save.loadout = ['cleave', 'whirlwind', 'shield-bash', 'iron-skin'];
    g.save.primary = 'whirlwind';
    g.save.settings.autoCast = true;
    g.save.tutorial = { step: 99, everCompleted: true, skipped: true };
    g.save.settings.landscapePhoneUi = true;
    g.changed();
    document.querySelector('#modal-root')?.replaceChildren();
    document.getElementById('boot-screen')?.setAttribute('hidden', '');
  });
  await page.waitForTimeout(500);
}

async function enterFight(page) {
  await page.evaluate(async () => {
    const g = window.__daggahGame;
    if (g.inBattle) g.retreat();
    g.save.settings.autoCast = true;
    g.startStage();
    // Advance into a fight node quickly.
    for (let i = 0; i < 80 && g.battle && g.battle.state !== 'fight'; i++) {
      g.stepSim(0.25);
    }
    if (g.battle) {
      const front = g.battle.alive[0];
      if (front) front.x = 0.35;
      g.battle.hero.energy = g.battle.hero.maxEnergy;
    }
    g.changed();
  });
  await page.waitForTimeout(300);
}

async function shot(page, name) {
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  console.log('wrote', file);
}

async function runViewport(browser, vp) {
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  await prep(page);

  await shot(page, `${vp.name}-camp`);

  await enterFight(page);
  await shot(page, `${vp.name}-auto-on-ready`);

  // Force a cooldown sweep on whirlwind if possible.
  await page.evaluate(() => {
    const g = window.__daggahGame;
    const b = g.battle;
    if (!b) return;
    b.forceCastSkill('whirlwind');
    g.changed();
  });
  await page.waitForTimeout(200);
  await shot(page, `${vp.name}-auto-on-cooldown`);

  await page.evaluate(() => {
    const g = window.__daggahGame;
    if (g.autoCast) g.toggleAutoCast();
    g.changed();
  });
  await page.waitForTimeout(200);
  await shot(page, `${vp.name}-auto-off-ready`);

  await page.evaluate(() => {
    const g = window.__daggahGame;
    const b = g.battle;
    if (!b) return;
    // Put iron-skin on CD for a mixed ready/disabled look.
    b.forceCastSkill('iron-skin');
    g.changed();
  });
  await page.waitForTimeout(200);
  await shot(page, `${vp.name}-auto-off-cooldown`);

  await context.close();
}

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
try {
  for (const vp of VIEWPORTS) {
    await runViewport(browser, vp);
  }
} finally {
  await browser.close();
}
console.log('done', OUT);
