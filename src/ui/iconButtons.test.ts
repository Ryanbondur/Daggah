import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLASS_PLAYSTYLES } from '../data/skills';
import { Game } from '../game/game';
import type { Storage } from '../game/state';
import type { UIContext } from './context';
import { renderAdventure, renderCamp, renderSkill } from './panes';
import { ICON } from './svg';

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

function ctx(game: Game): UIContext {
  return {
    game,
    campPane: 'gear',
    adventureDiff: 'normal',
    adventureFocusAct: null,
    skillStyle: CLASS_PLAYSTYLES[game.save.heroClass][0],
    skillBarFocus: null,
  } as UIContext;
}

describe('gear round buttons', () => {
  it('keeps three round buttons: Arsenal, Bag, Shop', () => {
    const html = renderCamp(ctx(new Game(memoryStorage())));
    expect(html).toContain('aria-label="Arsenal"');
    expect(html).toContain('title="Arsenal"');
    expect(html).not.toContain('round-cap');
    expect(html).toContain('ui/anvil.webp');
    expect(html).toContain('aria-label="Bag"');
    expect(html).toContain('title="Bag"');
    expect(html).toContain('ui/bag.webp');
    expect(html).toContain('aria-label="Shop"');
    expect(html).toContain('data-pane="shop"');
    expect(html).toContain('ui/shop.webp');
    expect(html.match(/class="round-btn[ "]/g)).toHaveLength(3);
    expect(html).not.toContain('aria-label="Hero"');
    expect(html).not.toContain('aria-label="Settings"');
    expect(html).not.toContain('aria-label="Last fight"');
  });

  it('puts Hero on the portrait and Settings on the HUD cog', () => {
    const ui = readFileSync(resolve(import.meta.dirname, './index.ts'), 'utf8');
    expect(ui).toMatch(/type="button" class="avatar" data-action="hero"/);
    expect(ui).toMatch(/class="hud-cog" data-action="settings"/);
  });

  it('shows the quest chain step and the camp chest under the gear grid', () => {
    const game = new Game(memoryStorage());
    const html = renderCamp(ctx(game));
    expect(html).toContain('class="quest-strip');
    expect(html).toContain('data-action="quest-hub"');
    expect(html).toContain('data-action="camp-chest"');
    expect(html).toContain('ui/quest-hub.webp');
    expect(html).toContain('ui/chest.webp');
  });

  it('lists Last fight as a row on Adventure and keeps the fight title in the tooltip', () => {
    const game = new Game(memoryStorage());
    game.lastFight = {
      kind: 'stage',
      title: 'Act 1-1 Hollow Road',
      success: true,
      duration: 12,
      deaths: 0,
      dpsBoard: [],
      koOrder: [],
      loot: [],
    };
    const html = renderAdventure(ctx(game));
    expect(html).toContain('data-action="last-fight"');
    expect(html).toContain('title="Last fight: Act 1-1 Hollow Road"');
    expect(html).not.toContain('>Recap<');
    expect(renderCamp(ctx(game))).not.toContain('Last fight');
  });

  it('captions the three Camp round buttons', () => {
    const html = renderCamp(ctx(new Game(memoryStorage())));
    expect(html).toContain('util-cap">Arsenal<');
    expect(html).toContain('util-cap">Bag<');
    expect(html).toContain('util-cap">Shop<');
  });

  it('uses a swap glyph and Kits label when Arsenal is off', () => {
    const game = new Game(memoryStorage());
    game.save.settings.simplifiedMenus = false;
    const html = renderCamp(ctx(game));
    expect(html).toContain('aria-label="Gear kits"');
    expect(html).toContain('title="Gear kits"');
    expect(html).toContain('util-cap">Kits<');
    expect(html).toContain(ICON.swap);
    expect(html).not.toContain('ui/anvil.webp');
  });
});

describe('icon glyphs', () => {
  it('does not reuse the old bag arrows, bar chart, or shield-for-settings', () => {
    expect(ICON.bag).not.toContain('M16 5a11');
    expect(ICON.bag).toContain('rect');
    expect(ICON.settings).toContain('circle');
    expect(ICON.anvil).toContain('path');
    expect(ICON.swords).toContain('rotate');
    expect(ICON.quest).not.toContain('#c4281c');
    expect(ICON.retreat).toContain('M16 5.6');
    expect(ICON.retreat).toContain('<rect');
    expect(ICON.retreat).not.toContain('M22.5');
  });
});

describe('other icon buttons', () => {
  it('names the primary skill star and the Camp Arsenal button', () => {
    const game = new Game(memoryStorage());
    const skills = renderSkill(ctx(game));
    expect(skills).toContain('title="Primary skill"');
    expect(skills).toContain('aria-label="Primary skill"');
    expect(skills).toContain('title="Empty skill slot"');
    expect(renderCamp(ctx(game))).toContain('aria-label="Arsenal"');
  });
});
