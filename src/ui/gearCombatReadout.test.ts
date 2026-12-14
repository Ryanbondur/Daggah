import { describe, expect, it } from 'vitest';
import { computeHero, formatStat, rollCape, rollItem, starterGear, type Gear } from '../data/gear';
import { STAT_HINT, STAT_LABEL } from '../data/types';
import { mulberry32 } from '../game/rng';
import { bestSetPieceCount, gearCombatReadoutHtml } from './gearCombatReadout';

describe('gearCombatReadoutHtml', () => {
  it('shows Combat Power plus readable primary and secondary labels', () => {
    const gear = starterGear('Warrior');
    const totals = computeHero(5, gear, 'Warrior');
    const html = gearCombatReadoutHtml(totals, { gear });
    expect(html).toContain('gear-combat-readout');
    expect(html).toContain('aria-label="Combat power and key stats"');
    expect(html).toContain('>Combat Power</span>');
    expect(html).toContain(totals.cp.toLocaleString('en-US'));
    expect(html).toContain('>Attack</span>');
    expect(html).toContain('>Defense</span>');
    expect(html).toContain('>Health</span>');
    expect(html).toContain('>Energy</span>');
    expect(html).toContain(formatStat('energyRegen', Math.round(totals.stats.energyRegen * 10) / 10));
    expect(html).toContain('gcr-secondary');
    expect(html).toContain('>Crit</span>');
    expect(html).toContain('>Crit Dmg</span>');
    expect(html).toContain('>Atk Speed</span>');
    expect(html).toContain('>CDR</span>');
    expect(html).toContain('>AP</span>');
    expect(html).toContain('>Set</span>');
    expect(html).toContain(STAT_HINT.critRate);
    expect(html).toContain(STAT_HINT.skillPower);
    expect(html).toContain(`${bestSetPieceCount(gear)}/6`);
    expect(html).toContain('data-action="stat-tip"');
    expect(html).toContain(`data-tip="${STAT_HINT.atk}"`);
    expect(html).toContain(formatExpect(totals.stats.critRate, true));
  });

  it('updates when gear raises Combat Power', () => {
    const base = computeHero(8, starterGear('Ranger'), 'Ranger');
    const upgraded = { ...starterGear('Ranger') };
    const weapon = upgraded.weapon!;
    upgraded.weapon = {
      ...weapon,
      stats: { ...weapon.stats, atk: (weapon.stats.atk ?? 0) + 200 },
    };
    const next = computeHero(8, upgraded, 'Ranger');
    expect(next.cp).toBeGreaterThan(base.cp);
    const html = gearCombatReadoutHtml(next, { gear: upgraded });
    expect(html).toContain(next.cp.toLocaleString('en-US'));
    expect(html).not.toContain(`>${base.cp.toLocaleString('en-US')}</b>`);
  });

  it('reflects set piece count and Cooldown from set bonuses', () => {
    const rng = mulberry32(42);
    const gear: Gear = {};
    for (const slot of ['weapon', 'chest', 'helmet', 'shoulders', 'gloves', 'boots'] as const) {
      gear[slot] = rollItem(rng, {
        gearLevel: 10,
        rarity: 'epic',
        slot,
        setId: 'cinderstride',
        heroClass: 'Rogue',
      });
    }
    const totals = computeHero(12, gear, 'Rogue');
    expect(bestSetPieceCount(gear)).toBe(6);
    expect(totals.effects.globalCdPct).toBe(5);
    const html = gearCombatReadoutHtml(totals, { gear });
    expect(html).toContain('>6/6</b>');
    expect(html).toContain('>5%</b>');
  });

  it('shows cape Attack Speed and Cooldown in the secondary grid', () => {
    const gear = starterGear('Ranger');
    const cape = rollCape(mulberry32(7), {
      gearLevel: 12,
      rarity: 'legendary',
      heroClass: 'Ranger',
      actId: 9,
      capeId: 'hawkflight-mantle',
    });
    expect(cape).toBeTruthy();
    gear.cape = cape!;
    const without = computeHero(12, { ...gear, cape: undefined }, 'Ranger');
    const withCape = computeHero(12, gear, 'Ranger');
    expect(withCape.stats.haste).toBeGreaterThan(without.stats.haste);
    expect(withCape.effects.globalCdPct).toBeGreaterThan(without.effects.globalCdPct);
    const html = gearCombatReadoutHtml(withCape, { gear });
    expect(html).toContain(formatExpect(withCape.stats.haste, true));
    expect(html).toContain(`>${Math.round(withCape.effects.globalCdPct * 10) / 10}%</b>`);
  });
});

describe('bestSetPieceCount', () => {
  it('returns 0 for starter non-set gear', () => {
    expect(bestSetPieceCount(starterGear('Mage'))).toBe(0);
  });
});

describe('shared STAT_LABEL', () => {
  it('uses MMO / LoL familiar names for hero and compare sheets', () => {
    expect(STAT_LABEL.atk).toBe('Attack');
    expect(STAT_LABEL.def).toBe('Defense');
    expect(STAT_LABEL.hp).toBe('Health');
    expect(STAT_LABEL.critRate).toBe('Crit Chance');
    expect(STAT_LABEL.critDmg).toBe('Crit Damage');
    expect(STAT_LABEL.haste).toBe('Attack Speed');
    expect(STAT_LABEL.skillPower).toBe('Ability Power');
    expect(STAT_LABEL.energyRegen).toBe('Energy Regen');
    expect(formatStat('energyRegen', 0.9)).toBe('0.9/s');
    expect(formatStat('critRate', 6.5)).toBe('6.5%');
  });
});

function formatExpect(value: number, pct: boolean): string {
  const v = Math.round(value * 10) / 10;
  const body = Number.isInteger(v) ? String(v) : v.toFixed(1);
  return pct ? `${body}%` : body;
}
