import { describe, expect, it } from 'vitest';
import { computeHero, starterGear } from '../data/gear';
import { gearCombatReadoutHtml } from './gearCombatReadout';

describe('gearCombatReadoutHtml', () => {
  it('shows CP plus ATK/DEF/HP/EN from computeHero totals', () => {
    const totals = computeHero(5, starterGear('Warrior'), 'Warrior');
    const html = gearCombatReadoutHtml(totals);
    expect(html).toContain('gear-combat-readout');
    expect(html).toContain('aria-label="Combat power and key stats"');
    expect(html).toContain('>CP</span>');
    expect(html).toContain(totals.cp.toLocaleString('en-US'));
    expect(html).toContain('>ATK</span>');
    expect(html).toContain('>DEF</span>');
    expect(html).toContain('>HP</span>');
    expect(html).toContain('>EN</span>');
    expect(html).toContain('title="Energy Regen"');
  });

  it('updates when gear raises CP', () => {
    const base = computeHero(8, starterGear('Ranger'), 'Ranger');
    const upgraded = { ...starterGear('Ranger') };
    const weapon = upgraded.weapon!;
    upgraded.weapon = {
      ...weapon,
      stats: { ...weapon.stats, atk: (weapon.stats.atk ?? 0) + 200 },
    };
    const next = computeHero(8, upgraded, 'Ranger');
    expect(next.cp).toBeGreaterThan(base.cp);
    const html = gearCombatReadoutHtml(next);
    expect(html).toContain(next.cp.toLocaleString('en-US'));
    expect(html).not.toContain(`>${base.cp.toLocaleString('en-US')}</b>`);
  });
});
