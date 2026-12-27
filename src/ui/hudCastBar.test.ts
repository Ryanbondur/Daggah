/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ACTS } from '../data/acts';
import { emptySetEffects } from '../data/gear';
import type { SkillId, Stats } from '../data/types';
import { Battle, type HeroInput, type RunDef } from '../game/combat';
import { mulberry32 } from '../game/rng';
import {
  castSkillBarHtml,
  castSkillBarKey,
  castSkillBarStructureKey,
  clearCastSkillBar,
  patchCastSkillBar,
} from './hudCastBar';

const css = readFileSync(resolve(import.meta.dirname, '../style.css'), 'utf8');

const stats = (): Stats => ({
  atk: 40,
  def: 20,
  hp: 500,
  critRate: 0,
  critDmg: 0,
  skillPower: 0,
  haste: 0,
  energyRegen: 0,
});

function heroInput(loadout: SkillId[] = ['cleave', 'whirlwind'], primary: SkillId = 'whirlwind'): HeroInput {
  return {
    level: 10,
    heroClass: 'Warrior',
    stats: stats(),
    effects: emptySetEffects(),
    loadout,
    primary,
  };
}

function bossRun(): RunDef {
  const act = ACTS[0]!;
  return {
    kind: 'stage',
    title: 'Test',
    bg: act.bg,
    actId: 1,
    nodes: [{ type: 'boss', tier: 1, recLevel: 1 }],
    trash: [...act.trash],
    elite: act.elite,
    boss: act.boss,
    startNode: 0,
    startEnergy: 1,
    walkTime: 0.1,
  };
}

describe('cast skill bar HTML', () => {
  it('renders equipped skills with cast actions and playstyle classes', () => {
    const html = castSkillBarHtml(['cleave', 'whirlwind', 'shield-bash'], null, 'whirlwind', false);
    expect(html).toContain('data-action="cast-skill"');
    expect(html).toContain('data-id="whirlwind"');
    expect(html).toContain('ps-bladestorm');
    expect(html).toContain('primary');
    expect(html).toContain('cast-skill empty');
  });

  it('marks passives as non-interactive', () => {
    const html = castSkillBarHtml(['cleave'], null, null, false);
    expect(html).toMatch(/class="[^"]*pas/);
    expect(html).not.toContain('data-action="cast-skill"');
    expect(html).toContain('Cleave');
  });

  it('structure key ignores cooldown and clean state', () => {
    const loadout: SkillId[] = ['whirlwind'];
    expect(castSkillBarStructureKey(loadout, 'whirlwind')).toBe(
      castSkillBarKey(loadout, null, 'whirlwind', true),
    );
    expect(castSkillBarStructureKey(loadout, 'whirlwind')).toBe('whirlwind|whirlwind');
  });
});

describe('cast skill bar in-place patching', () => {
  it('does not replace skill button or img nodes across cooldown ticks', () => {
    const battle = new Battle(bossRun(), heroInput(), mulberry32(3));
    battle.update(0.25);
    const root = document.createElement('div');
    const first = patchCastSkillBar(root, ['cleave', 'whirlwind'], battle, 'whirlwind', false);
    expect(first.replaced).toBe(true);

    const buttons = [...root.querySelectorAll('.cast-skill')];
    const imgs = [...root.querySelectorAll('img')];
    expect(buttons.length).toBeGreaterThan(0);
    expect(imgs.length).toBeGreaterThan(0);

    // Simulate many HUD ticks while CD / ready flip.
    let replacements = 0;
    for (let i = 0; i < 40; i++) {
      battle.update(0.05);
      const result = patchCastSkillBar(root, ['cleave', 'whirlwind'], battle, 'whirlwind', i % 7 === 0);
      if (result.replaced) replacements += 1;
    }
    expect(replacements).toBe(0);
    expect([...root.querySelectorAll('.cast-skill')]).toEqual(buttons);
    expect([...root.querySelectorAll('img')]).toEqual(imgs);
  });

  it('rebuilds only when the loadout structure changes', () => {
    const battle = new Battle(bossRun(), heroInput(['cleave', 'whirlwind']), mulberry32(5));
    const root = document.createElement('div');
    patchCastSkillBar(root, ['cleave', 'whirlwind'], battle, 'whirlwind', false);
    const before = root.querySelector('[data-id="whirlwind"]');
    expect(before).toBeTruthy();

    const swapped = patchCastSkillBar(root, ['cleave', 'shield-bash'], battle, 'shield-bash', false);
    expect(swapped.replaced).toBe(true);
    expect(root.contains(before!)).toBe(false);
    expect(root.querySelector('[data-id="shield-bash"]')).toBeTruthy();
  });

  it('updates --cd without rewriting innerHTML', () => {
    const battle = new Battle(bossRun(), heroInput(['whirlwind']), mulberry32(8));
    let guard = 0;
    while (battle.state !== 'fight' && guard < 40) {
      battle.update(0.25);
      guard += 1;
    }
    expect(battle.state).toBe('fight');
    battle.hero.energy = battle.hero.maxEnergy;
    const root = document.createElement('div');
    patchCastSkillBar(root, ['whirlwind'], battle, 'whirlwind', false);
    const btn = root.querySelector('[data-id="whirlwind"]') as HTMLElement;
    expect(btn).toBeTruthy();
    const img = btn.querySelector('img');
    expect(battle.forceCastSkill('whirlwind')).toBe(true);
    const after = patchCastSkillBar(root, ['whirlwind'], battle, 'whirlwind', false);
    expect(after.replaced).toBe(false);
    expect(btn.querySelector('img')).toBe(img);
    const cd = btn.style.getPropertyValue('--cd');
    expect(cd).toMatch(/%$/);
    expect(parseFloat(cd)).toBeGreaterThan(0);
  });

  it('clearCastSkillBar drops nodes and the structure key', () => {
    const battle = new Battle(bossRun(), heroInput(), mulberry32(1));
    const root = document.createElement('div');
    patchCastSkillBar(root, ['cleave', 'whirlwind'], battle, 'whirlwind', false);
    expect(root.childElementCount).toBeGreaterThan(0);
    clearCastSkillBar(root);
    expect(root.childElementCount).toBe(0);
    expect(root.dataset.structure).toBeUndefined();
  });
});

describe('cast skill bar CSS', () => {
  it('keeps portrait touch targets at least 44px', () => {
    expect(css).toMatch(/\.cast-skill\s*\{[^}]*min-width:\s*44px/s);
    expect(css).toMatch(/\.cast-skill\s*\{[^}]*min-height:\s*44px/s);
  });

  it('uses --ls-touch for landscape skill buttons', () => {
    expect(css).toMatch(
      /#frame\.landscape-phone\s+\.cast-skill\s*\{[^}]*min-width:\s*var\(--ls-touch\)/s,
    );
    expect(css).toMatch(
      /#frame\.landscape-phone\s+\.cast-skill\s*\{[^}]*min-height:\s*var\(--ls-touch\)/s,
    );
  });

  it('keeps a landscape center well so AUTO is not covered by skill hits', () => {
    expect(css).toMatch(
      /#frame\.landscape-phone\s+\.cast-skillbar\s+\.cast-skill:nth-child\(2\)\s*\{[^}]*margin-right:/s,
    );
    expect(css).toMatch(/\.battle-btn\s*\{[^}]*z-index:\s*14/s);
  });

  it('recolors the original battle icon green/red with AUTO only in the cost label', () => {
    expect(css).toMatch(/\.battle-btn\.fighting\.auto-on \.frame-img\s*\{[^}]*hue-rotate\(62deg\)/s);
    expect(css).toMatch(/\.battle-btn\.fighting\.auto-off \.frame-img\s*\{[^}]*hue-rotate\(-35deg\)/s);
    expect(css).not.toMatch(/mix-blend-mode:\s*color/);
    expect(css).not.toMatch(/\.auto-face/);
  });

  it('no longer mounts the HUD System feed', () => {
    expect(css).not.toMatch(/\.chat-log\s*\{/);
  });
});
