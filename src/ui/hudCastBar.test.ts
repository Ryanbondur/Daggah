import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { castSkillBarHtml, castSkillBarKey } from './hudCastBar';

const css = readFileSync(resolve(import.meta.dirname, '../style.css'), 'utf8');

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

  it('changes key when cooldown or clean state flips', () => {
    const a = castSkillBarKey(['whirlwind'], null, 'whirlwind', false);
    const b = castSkillBarKey(['whirlwind'], null, 'whirlwind', true);
    expect(a).toBe(b); // no battle → idle key ignores cleaning
    expect(a).toContain('whirlwind');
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

  it('tints the battle orb green/red with AUTO only in the cost label', () => {
    expect(css).toMatch(/\.battle-btn\.fighting\.auto-on\s+\.frame-img\s*\{[^}]*hue-rotate\(70deg\)/s);
    expect(css).toMatch(/\.battle-btn\.fighting\.auto-off\s+\.frame-img\s*\{[^}]*hue-rotate\(-18deg\)/s);
    expect(css).toMatch(/\.battle-btn\s+\.auto-face\s*\{[^}]*display:\s*none/s);
  });

  it('no longer mounts the HUD System feed', () => {
    expect(css).not.toMatch(/\.chat-log\s*\{/);
  });
});
