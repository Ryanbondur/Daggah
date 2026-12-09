import { describe, expect, it } from 'vitest';
import { isAoeSkill, SKILLS } from '../data/skills';
import type { HeroClass, SkillId } from '../data/types';
import { PVP_LANE_ORDER } from '../data/types';
import { buildAiMember, type ClanMember } from './clan';
import {
  PVP_AOE_SPLASH_FALLOFF,
  pvpAoeSplashMul,
  pvpLaneDistance,
  pvpLaneIndex,
  simulatePvp,
} from './pvp';
import { mulberry32 } from './rng';

function memberWithLoadout(
  base: ClanMember,
  loadout: SkillId[],
  primary: SkillId,
  name: string,
): ClanMember {
  return {
    ...base,
    name,
    loadout,
    primary,
  };
}

function fourOfEach(rng: ReturnType<typeof mulberry32>, level = 18): ClanMember[] {
  return PVP_LANE_ORDER.map((cls, i) => {
    const m = buildAiMember(rng, cls, level, 'member', 'endgame');
    return { ...m, name: `Ally ${cls}`, id: `ally_${i}_${cls}` };
  });
}

describe('4v4 AoE splash falloff', () => {
  it('maps lane distance Knight→Mage as 0..3 steps', () => {
    expect(pvpLaneIndex('Warrior')).toBe(0);
    expect(pvpLaneIndex('Rogue')).toBe(1);
    expect(pvpLaneIndex('Ranger')).toBe(2);
    expect(pvpLaneIndex('Mage')).toBe(3);
    expect(pvpLaneDistance('Warrior', 'Rogue')).toBe(1);
    expect(pvpLaneDistance('Warrior', 'Ranger')).toBe(2);
    expect(pvpLaneDistance('Warrior', 'Mage')).toBe(3);
    expect(pvpLaneDistance('Mage', 'Warrior')).toBe(3);
    expect(pvpLaneDistance('Rogue', 'Ranger')).toBe(1);
  });

  it('uses the locked splash table (100 / 55 / 30 / 15)', () => {
    expect([...PVP_AOE_SPLASH_FALLOFF]).toEqual([1, 0.55, 0.3, 0.15]);
    expect(pvpAoeSplashMul(0)).toBe(1);
    expect(pvpAoeSplashMul(1)).toBe(0.55);
    expect(pvpAoeSplashMul(2)).toBe(0.3);
    expect(pvpAoeSplashMul(3)).toBe(0.15);
    expect(pvpAoeSplashMul(9)).toBe(0.15);
  });

  it('tags damaging multi-target skills as AoE and leaves ST unmarked', () => {
    const aoeIds = SKILLS.filter((s) => s.aoe).map((s) => s.id).sort();
    expect(aoeIds).toEqual(
      [
        'arc-burst',
        'arrow-rain',
        'bladestorm',
        'caltrops',
        'explosive-trap',
        'flame-wave',
        'frost-nova',
        'killzone',
        'meteor',
        'multishot',
        'singularity',
        'storm-of-quills',
        'whirlwind',
      ].sort(),
    );
    expect(isAoeSkill('whirlwind')).toBe(true);
    expect(isAoeSkill('flame-wave')).toBe(true);
    expect(isAoeSkill('arrow-rain')).toBe(true);
    expect(isAoeSkill('shield-bash')).toBe(false);
    expect(isAoeSkill('aimed-shot')).toBe(false);
    expect(isAoeSkill('ice-lance')).toBe(false);
    expect(isAoeSkill('garrote')).toBe(false);
    expect(isAoeSkill('war-banner')).toBe(false);
  });

  it('AoE skills splash other living foes by lane distance; ST skills do not', () => {
    const rng = mulberry32(77);
    const allies = fourOfEach(rng).map((m) => {
      if (m.heroClass === 'Warrior') {
        return memberWithLoadout(m, ['cleave', 'whirlwind', 'bladestorm', 'war-banner'], 'whirlwind', 'Ally Knight');
      }
      if (m.heroClass === 'Mage') {
        return memberWithLoadout(m, ['firebolt', 'flame-wave', 'meteor', 'combustion'], 'flame-wave', 'Ally Mage');
      }
      // ST-heavy bar so we can assert no splash from these casts.
      if (m.heroClass === 'Ranger') {
        return memberWithLoadout(m, ['deadeye', 'aimed-shot', 'hunters-mark', 'kill-shot'], 'aimed-shot', 'Ally Archer');
      }
      return memberWithLoadout(m, ['backstab', 'garrote', 'ambush', 'death-mark'], 'garrote', 'Ally Rogue');
    });

    const stByClass: Record<HeroClass, { loadout: SkillId[]; primary: SkillId }> = {
      Warrior: { loadout: ['bulwark', 'shield-bash', 'iron-skin', 'rally'], primary: 'shield-bash' },
      Rogue: { loadout: ['backstab', 'garrote', 'ambush', 'death-mark'], primary: 'garrote' },
      Ranger: { loadout: ['deadeye', 'aimed-shot', 'hunters-mark', 'kill-shot'], primary: 'aimed-shot' },
      Mage: { loadout: ['frostbite', 'ice-lance', 'glacial-armor', 'absolute-zero'], primary: 'ice-lance' },
    };
    const enemies = fourOfEach(mulberry32(99)).map((m, i) => {
      const kit = stByClass[m.heroClass];
      return {
        ...m,
        name: `Foe ${m.heroClass}`,
        id: `foe_${i}_${m.heroClass}`,
        loadout: kit.loadout,
        primary: kit.primary,
      };
    });

    const playerGear = allies.find((m) => m.heroClass === 'Warrior')!.gear!;
    const result = simulatePvp(allies, enemies, playerGear, 18, rng);

    const aoeCasts = result.playback.filter(
      (e) => e.t === 'skill' && e.skillId && isAoeSkill(e.skillId) && e.team === 'ally',
    );
    expect(aoeCasts.length).toBeGreaterThan(0);

    const focusClass = (name: string | undefined) =>
      result.fighters.find((f) => f.name === name)?.heroClass;

    const splashHits = result.playback.filter(
      (e) => e.t === 'hit' && e.skillId && isAoeSkill(e.skillId) && e.team === 'ally' && e.text?.includes('splash'),
    );
    // At least one early AoE while the enemy line still has multiple living.
    expect(splashHits.length).toBeGreaterThan(0);

    for (const cast of aoeCasts) {
      const sameTickHits = result.playback.filter(
        (e) =>
          e.t === 'hit' &&
          e.time === cast.time &&
          e.actor === cast.actor &&
          e.team === cast.team &&
          e.skillId === cast.skillId &&
          e.text?.includes('splash'),
      );
      expect(sameTickHits.length).toBeLessThanOrEqual(3);
      if (!sameTickHits.length) continue; // last living foe: no splash targets
      const focus = focusClass(cast.target);
      expect(focus).toBeTruthy();
      for (const hit of sameTickHits) {
        expect(hit.targetTeam).toBe(cast.targetTeam);
        expect(hit.target).not.toBe(cast.target);
        expect(hit.dmg!).toBeGreaterThan(0);
        const other = focusClass(hit.target);
        expect(other).toBeTruthy();
        const pct = Math.round(pvpAoeSplashMul(pvpLaneDistance(focus!, other!)) * 100);
        expect(hit.text).toContain(`(${pct}%)`);
        expect(pct).toBeLessThan(100);
      }
    }

    const stCasts = result.playback.filter(
      (e) => e.t === 'skill' && e.skillId && !isAoeSkill(e.skillId),
    );
    expect(stCasts.length).toBeGreaterThan(0);
    for (const cast of stCasts) {
      const splash = result.playback.filter(
        (e) =>
          e.t === 'hit' &&
          e.time === cast.time &&
          e.actor === cast.actor &&
          e.skillId === cast.skillId,
      );
      expect(splash).toEqual([]);
    }

    // No friendly fire: splash/skill damage never targets the caster's team.
    for (const ev of result.playback) {
      if ((ev.t === 'skill' || ev.t === 'hit') && ev.team && ev.targetTeam) {
        expect(ev.targetTeam).not.toBe(ev.team);
      }
    }
  });
});
