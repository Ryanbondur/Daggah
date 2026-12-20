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
      /#frame\.landscape-phone\s+\.pane-inner\.scroll\s*\{[^}]*padding-bottom:\s*max\(28px,\s*7cqh\)/s,
    );
    expect(css).toMatch(/\.adventure-tab\.pane-inner\.scroll\s*\{[^}]*padding-bottom:\s*max\(72px,\s*18cqw\)/s);
    expect(css).toMatch(/#frame\.landscape-phone\s+\.clan-secs\s*\{[^}]*repeat\(4,\s*minmax\(0,\s*1fr\)\)/s);
    expect(css).toMatch(/\.clan-join-actions\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+minmax\(0,\s*1fr\)/s);
    expect(css).toMatch(/\.clan-tab\.pane-inner\.scroll\s*\{[^}]*padding-bottom:\s*max\(72px,\s*18cqw\)/s);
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

  it('gives Skill, Adventure, and Clan a taller sheet than Camp', () => {
    expect(css).toMatch(/@media \(orientation: portrait\)\s*\{\s*#frame\.idle:has\(#pane\.wide\)\s*\{[^}]*--band-stage:\s*40%/s);
    expect(css).toMatch(/@media \(orientation: portrait\)\s*\{\s*#frame\.idle:has\(#pane\.wide\)\s*\{[^}]*--band-pane:\s*49%/s);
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
