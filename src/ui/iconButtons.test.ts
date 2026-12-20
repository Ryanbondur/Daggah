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
  it('names Arsenal, Bag, Hero, and Settings', () => {
    const html = renderCamp(ctx(new Game(memoryStorage())));
    expect(html).toContain('aria-label="Arsenal"');
    expect(html).toContain('title="Arsenal"');
    expect(html).not.toContain('round-cap');
    expect(html).toContain('ui/anvil.webp');
    expect(html).toContain('aria-label="Bag"');
    expect(html).toContain('title="Bag"');
    expect(html).toContain('ui/bag.webp');
    expect(html).toContain('aria-label="Hero"');
    expect(html).toContain('ui/hero.webp');
    expect(html).toContain('aria-label="Settings"');
    expect(html).toContain('ui/settings.webp');
    expect(html).toContain('ui/quest-hub.webp');
    expect(html).toContain('ui/chest.webp');
    expect(html).not.toContain('aria-label="Last fight"');
  });

  it('labels the last-fight button and keeps the fight title in the tooltip', () => {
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
    const html = renderCamp(ctx(game));
    expect(html).toContain('aria-label="Last fight"');
    expect(html).toContain('title="Last fight: Act 1-1 Hollow Road"');
    expect(html).not.toContain('>Recap<');
    expect(html).toContain('ui/swords.webp');
  });

  it('uses a swap glyph and Kits label when Arsenal is off', () => {
    const game = new Game(memoryStorage());
    game.save.settings.simplifiedMenus = false;
    const html = renderCamp(ctx(game));
    expect(html).toContain('aria-label="Gear kits"');
    expect(html).toContain('title="Gear kits"');
    expect(html).not.toContain('>Kits<');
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
  it('names the primary skill star and the Arsenal chip', () => {
    const game = new Game(memoryStorage());
    const skills = renderSkill(ctx(game));
    expect(skills).toContain('title="Primary skill"');
    expect(skills).toContain('aria-label="Primary skill"');
    expect(skills).toContain('title="Empty skill slot"');
    const adventure = renderAdventure(ctx(game));
    expect(adventure).toContain('aria-label="Arsenal"');
    expect(adventure).toContain('ui/anvil.webp');
  });
});
