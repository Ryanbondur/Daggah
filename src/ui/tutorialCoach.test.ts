import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  TUTORIAL_STEPS,
  tutorialHomeTab,
  tutorialTargetSelector,
} from '../data/tutorial';
import { tutorialCoachHtml } from './tutorialCoach';

const BANNED =
  /welcome to|let's get started|journey|embark|unlock your potential|here you can|don't forget|got it|hint:/i;

describe('tutorial coach copy', () => {
  it('keeps six concrete steps in camp-to-clan order', () => {
    expect(TUTORIAL_STEPS.map((s) => s.id)).toEqual([
      'camp',
      'battle',
      'skills',
      'gear',
      'adventure',
      'clan',
    ]);
    expect(TUTORIAL_STEPS.map((s) => s.target)).toEqual([
      'camp',
      'battle',
      'skill',
      'arsenal',
      'adventure',
      'clan',
    ]);
  });

  it('uses one short line and no coach filler', () => {
    for (const step of TUTORIAL_STEPS) {
      expect(step.line.length).toBeGreaterThan(0);
      expect(step.line.length).toBeLessThanOrEqual(42);
      expect(step.line).not.toMatch(BANNED);
      expect(step.line).not.toContain('—');
      expect(step.line).not.toContain('\n');
      expect(step.line.split(',').length).toBeLessThan(3);
    }
  });

  it('renders skip, a tappable line, and one dot per step', () => {
    const html = tutorialCoachHtml(TUTORIAL_STEPS[2]!, 2);
    expect(html).toContain('data-tut-step="skills"');
    expect(html).toContain('data-action="tut-skip"');
    expect(html).toContain('>Skip<');
    expect(html).toContain('data-action="tut-go"');
    expect(html).toContain('Four marks. Tap them in a fight.');
    expect(html.match(/<i class="tut-dot/g)?.length).toBe(TUTORIAL_STEPS.length);
    expect(html).toContain('tut-dot on');
    expect(html).not.toMatch(BANNED);
    expect(html).not.toContain('<img');
  });

  it('points each step at a real control and a home tab', () => {
    expect(tutorialTargetSelector('camp')).toBe('.nav-btn[data-tab="camp"]');
    expect(tutorialTargetSelector('battle')).toBe('#battle-btn');
    expect(tutorialTargetSelector('skill')).toBe('.nav-btn[data-tab="skill"]');
    expect(tutorialTargetSelector('arsenal')).toContain('gear-hub');
    expect(tutorialTargetSelector('adventure')).toBe('.nav-btn[data-tab="adventure"]');
    expect(tutorialTargetSelector('clan')).toBe('.nav-btn[data-tab="clan"]');
    expect(tutorialHomeTab(TUTORIAL_STEPS[0]!)).toBe('camp');
    expect(tutorialHomeTab(TUTORIAL_STEPS[2]!)).toBe('skill');
    expect(tutorialHomeTab(TUTORIAL_STEPS[3]!)).toBe('camp');
    expect(tutorialHomeTab(TUTORIAL_STEPS[4]!)).toBe('adventure');
    expect(tutorialHomeTab(TUTORIAL_STEPS[5]!)).toBe('clan');
  });
});

describe('tutorial coach layout', () => {
  const css = readFileSync(resolve(import.meta.dirname, '../style.css'), 'utf8');

  it('docks the plaque in the pane and keeps it off the nav', () => {
    const ui = readFileSync(resolve(import.meta.dirname, 'index.ts'), 'utf8');
    expect(ui).toContain("pane.insertAdjacentHTML('afterbegin', tutorialCoachHtml");
    expect(css).toMatch(/\.tut-coach\s*\{[^}]*position:\s*absolute/s);
    expect(css).toMatch(/\.tut-coach\s*\{[^}]*z-index:\s*5/s);
    expect(css).toMatch(/#frame\.tut-on\s+\.pane-inner\s*\{[^}]*padding-top:/s);
    expect(css).toMatch(/\.nav-btn\.tut-spot/);
    expect(css).toMatch(/#battle-btn\.tut-spot/);
    expect(css).toMatch(/\.round-btn\.tut-spot/);
  });

  it('keeps the landscape plaque inside the menu pane', () => {
    expect(css).toMatch(/#frame\.landscape-phone\s+\.tut-coach\s*\{[^}]*left:\s*1\.2cqw/s);
    expect(css).not.toMatch(/#frame\.landscape-phone\s+\.tut-coach\s*\{[^}]*--ls-stage-pct/s);
    expect(css).toMatch(/#frame\.landscape-phone\.tut-on\s+\.pane-inner\s*\{[^}]*padding-top:/s);
  });

  it('hides the plaque while a fight or PvP match is live', () => {
    const ui = readFileSync(resolve(import.meta.dirname, 'index.ts'), 'utf8');
    expect(ui).toMatch(
      /function paintTutorialCoach\(\): void \{[\s\S]*?const fighting = game\.inBattle \|\| game\.mode === 'pvp'/,
    );
    expect(ui).toMatch(
      /!modalEl && !fighting \? game\.tutorialStep : null/,
    );
  });
});
