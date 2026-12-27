import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Game } from '../game/game';
import { mulberry32 } from '../game/rng';
import type { Storage } from '../game/state';
import type { UIContext } from './context';
import { renderAdventure, renderCamp, renderClan, renderSkill } from './panes';

const css = readFileSync(resolve(import.meta.dirname, '../style.css'), 'utf8');

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

function ctx(game: Game, extra: Partial<UIContext> = {}): UIContext {
  return {
    game,
    campPane: 'gear',
    skillStyle: 'bladestorm',
    skillBarFocus: null,
    clanPane: 'town',
    clanBoardLive: null,
    clanBoardSource: 'local',
    clanBoardSeasonId: null,
    clanBoardError: null,
    refreshClanBoard() {},
    ...extra,
  } as UIContext;
}

describe('menu layout pass', () => {
  it('drops italic how-to blurbs from Skill and Clan Services', () => {
    const game = new Game(memoryStorage(), mulberry32(9));
    game.pickClass('Warrior');
    const skill = renderSkill(ctx(game));
    expect(skill).toContain('Skills');
    expect(skill).toContain('Cleave');
    expect(skill).not.toContain('AoE cleave');
    expect(skill).not.toContain('retreat to camp to swap skills');
    expect(skill).not.toContain('modifies autos');
    expect(skill).not.toContain('Playstyle locked');
    expect(skill).not.toContain('class="sd"');
    expect(skill).toContain('Passive');

    const town = renderClan(ctx(game));
    expect(town).toContain('Daily Shop');
    expect(town).not.toContain('Class locked:');
    expect(town).not.toContain('class="tagline"');
  });

  it('opens the Daily Merchant from a round Shop button and returns with a back arrow', () => {
    const game = new Game(memoryStorage(), mulberry32(3));
    game.pickClass('Warrior');
    const gear = renderCamp(ctx(game, { campPane: 'gear' }));
    expect(gear).toContain('data-action="camp-pane" data-pane="shop"');
    expect(gear).not.toContain('class="camp-subs"');
    expect(gear).toContain('gear-combat-readout compact');
    expect(gear).toContain('>Combat Power</span>');
    expect(gear).not.toContain('gcr-secondary');
    expect(gear).not.toContain('>Attack</span>');
    const shop = renderCamp(ctx(game, { campPane: 'shop' }));
    expect(shop).toContain('Daily Merchant');
    expect(shop).toContain('class="pane-back"');
    expect(shop).toContain('data-pane="gear"');
    expect(shop).not.toContain('currency-strip');
    expect(shop).not.toContain('resets midnight');
    expect(shop).toContain('shop-offer-name');
    expect(shop).not.toMatch(/shop-offer-name" style="color:/);
    expect(css).toMatch(/\.shop-offer-name\s*\{[^}]*color:\s*#1a1612/s);
    expect(css).toMatch(/\.shop-offer-name\s*\{[^}]*white-space:\s*nowrap/s);
    expect(css).toMatch(/\.shop-offer-price\s*\{[^}]*color:\s*#2a1608/s);
    expect(css).not.toMatch(/\.shop-offer\.is-dim\s*\{[^}]*opacity:\s*0\.55/s);
  });

  it('lists only keys, seals, and dust on sheets because the HUD wallets hold Gold and Crystals', () => {
    const game = new Game(memoryStorage(), mulberry32(3));
    game.pickClass('Warrior');
    const html = renderAdventure(ctx(game));
    expect(html).toContain('currency-strip');
    expect(html).not.toMatch(/currency-strip[\s\S]{0,400}icons\/nav\/gold\.webp/);
    const ui = readFileSync(resolve(import.meta.dirname, './index.ts'), 'utf8');
    expect(ui).toContain('id="crystal-val"');
    expect(ui).toContain('id="gold-val"');
    expect(ui).toContain('data-action="wallet-gold"');
    expect(ui).toContain('data-action="wallet-crystals"');
  });

  it('gives scrolling panes room above the raised battle control', () => {
    expect(css).toMatch(/\.pane-inner\.scroll\s*\{[^}]*padding-bottom:\s*max\(56px,\s*14cqw\)/s);
    expect(css).toMatch(
      /#frame\.landscape-phone\s+\.pane-inner\.scroll\s*\{[^}]*padding-bottom:\s*max\(40px,\s*10cqh\)/s,
    );
    expect(css).toMatch(/\.adventure-tab\.pane-inner\.scroll\s*\{[^}]*padding-bottom:\s*max\(84px,\s*20cqw\)/s);
    expect(css).toMatch(/#frame\.landscape-phone\s+\.clan-secs\s*\{[^}]*repeat\(4,\s*minmax\(0,\s*1fr\)\)/s);
    expect(css).toMatch(/\.clan-join-actions\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+minmax\(0,\s*1fr\)/s);
    expect(css).toMatch(/\.clan-tab\.pane-inner\.scroll\s*\{[^}]*padding-bottom:\s*max\(84px,\s*20cqw\)/s);
  });

  it('keeps sheet footers from shrinking under the scrolling body', () => {
    expect(css).toMatch(/\.sheet h2\s*\{[^}]*flex:\s*none/s);
    expect(css).toMatch(/\.sheet \.btns\s*\{[^}]*flex:\s*none/s);
    expect(css).toMatch(/#frame\.landscape-phone\s+\.sheet\s*\{[^}]*overflow:\s*hidden/s);
  });

  it('keeps landscape camp utilities on the 40px touch floor', () => {
    expect(css).toMatch(/#frame\.landscape-phone\s+\.gear-actions\s*\{[^}]*--gear-btn:\s*40px/s);
  });

  it('gives the portrait stage the largest middle band', () => {
    expect(css).toMatch(/--band-stage:\s*42%/);
    expect(css).toMatch(/--band-hud:\s*13%/);
    expect(css).toMatch(/--band-pane:\s*34%/);
    expect(css).toMatch(/#frame\.idle\s*\{[^}]*--band-hud:\s*0%/s);
  });

  it('makes Skill a loadout page: tray, one playstyle entry, one list, one primary action', () => {
    const game = new Game(memoryStorage(), mulberry32(3));
    game.pickClass('Warrior');
    const skill = renderSkill(ctx(game));
    expect(skill).toContain('pane-skill');
    expect(skill).toContain('Skills in use');
    expect(skill).toContain('data-action="style-toggle"');
    expect(skill).not.toContain('data-action="style"');
    expect(skill).not.toContain('class="tabs');
    expect(skill).toContain('data-action="skill-select"');
    expect(skill.match(/class="btn [^"]*sheet-primary"/g)).toHaveLength(1);
    expect(skill.match(/aria-pressed="true"/g)).toHaveLength(1);
    const open = renderSkill(ctx(game, { skillStyleOpen: true }));
    expect(open.match(/data-action="style" data-id=/g)).toHaveLength(3);
  });

  it('makes Adventure a stage select: act switcher and one row per stage', () => {
    const game = new Game(memoryStorage(), mulberry32(3));
    game.pickClass('Warrior');
    const html = renderAdventure(ctx(game));
    expect(html).toContain('class="act-switch"');
    expect(html.match(/class="stage-row/g)).toHaveLength(5);
    expect(html.match(/class="stage-row sel/g)).toHaveLength(1);
    expect(html).toContain('sr-pill go">Fight');
    expect(html).not.toContain('class="stg ');
    expect(html).not.toContain('act-collapsed');
  });

  it('gives Skill, Adventure, and Clan a taller sheet than Camp', () => {
    expect(css).toMatch(/@media \(orientation: portrait\)\s*\{\s*#frame\.idle:has\(#pane\.wide\)\s*\{[^}]*--band-stage:\s*34%/s);
    expect(css).toMatch(/@media \(orientation: portrait\)\s*\{\s*#frame\.idle:has\(#pane\.wide\)\s*\{[^}]*--band-pane:\s*55%/s);
    expect(css).toMatch(/\.btn\.sheet-primary,\s*\.sheet-primary\s*\{[^}]*flex:\s*none/s);
    expect(css).toMatch(/\.pane-inner\.pane-skill\s*\{[^}]*padding-bottom:\s*max\(12px,\s*3cqw\)/s);
    expect(css).toMatch(/\.hub-list\s+\.svc-tile\.btn\s*\{[^}]*min-height:\s*50px/s);
    expect(css).toMatch(/#frame\.landscape-phone\s+\.hub-list\s+\.svc-tile\.btn\s*\{[^}]*min-height:\s*40px/s);
    expect(css).toMatch(/#frame\.landscape-phone\s+\.pane-skill\s+\.skill-row\s*\{[^}]*min-height:\s*40px/s);
    expect(css).toMatch(/#frame\.landscape-phone\s+\.clan-page\s+\.btn\s*\{[^}]*min-height:\s*40px/s);
    expect(css).toMatch(/#frame\.landscape-phone\s+\.adventure-tab\s+\.act-arrow\s*\{[^}]*height:\s*40px/s);
    expect(css).toMatch(/\.clan-empty:has\(\.clan-create-form\)\s+\+\s+\.hub-list\s+\.svc-tile:nth-child\(2\)\s*\{[^}]*margin-top:\s*28px/s);
    expect(css).toMatch(/\.clan-page\s+\.clan-kits-kicker\s*\{[^}]*margin-top:\s*76px/s);
    expect(css).toMatch(/\.clan-page\s+\.clan-roster\s*\{[^}]*max-height:\s*198px/s);
    expect(css).toMatch(/#frame\.landscape-phone\s+\.clan-page\s+\.clan-roster\s*\{[^}]*max-height:\s*123px/s);
    expect(css).toMatch(/#frame\.landscape-phone\s+\.bag-grid\s+\.slot,[\s\S]*?height:\s*68px/s);
    expect(css).toMatch(/\.settings-sheet\s+\.body\s+\.account-code-head\s*\{[^}]*margin-top:\s*36px/s);
    expect(css).toMatch(/#frame\.landscape-phone\s+\.qh-daily-list\s+\.qh-card\.daily:nth-child\(3\)\s*\{[^}]*margin-top:\s*16px/s);
    expect(css).toMatch(/\.sheet\s+\.campaign-chain-head\s*\{[^}]*margin-top:\s*64px/s);
    expect(css).toMatch(/#frame\.landscape-phone\s+\.milestone-list\s+\.milestone:first-child\s*\{[^}]*margin-top:\s*62px/s);
  });

  it('moves quests and the camp chest onto the Camp sheet', () => {
    const game = new Game(memoryStorage(), mulberry32(3));
    game.pickClass('Warrior');
    const gear = renderCamp(ctx(game, { campPane: 'gear' }));
    expect(gear).toContain('data-action="quest-hub"');
    expect(gear).toContain('data-action="camp-chest"');
    const ui = readFileSync(resolve(import.meta.dirname, './index.ts'), 'utf8');
    expect(ui).toContain('const hideQuestFab = true');
    expect(ui).toContain("frame.classList.toggle('idle', !inBattle)");
  });

  it('does not treat Arsenal or Quest Hub sheet tabs as bottom-nav tabs', () => {
    const ui = readFileSync(resolve(import.meta.dirname, './index.ts'), 'utf8');
    expect(ui).toContain("target.closest('.nav-btn[data-tab]')");
    expect(ui).not.toMatch(/target\.closest\('\[data-tab\]'\)/);
  });
});
