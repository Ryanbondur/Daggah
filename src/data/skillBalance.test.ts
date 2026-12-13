import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SETS, computeHero, rollItem, starterGear } from './gear';
import {
  CLASS_PLAYSTYLES,
  PLAYSTYLES,
  SKILLS,
  SKILL_BY_ID,
  migrateSkillBar,
  migrateSkillId,
  skillsForPlaystyle,
} from './skills';
import { peakCastMul, ratedCastMul, springMul, wildhuntMul } from './skillTuning';
import type { HeroClass, PlaystyleId, SkillId } from './types';
import { HERO_CLASSES } from './types';
import { PVP_ULT_MUL } from '../game/pvp';
import { loadoutForLevel, buildAiMember, normalizeClanMember } from '../game/clan';
import { Game } from '../game/game';
import { mulberry32 } from '../game/rng';
import { sanitizeItem, defaultSave, loadSave, type Storage } from '../game/state';

/**
 * One-target cast multipliers already in combat.ts for the original kits.
 * DoT and channels are totaled (Garrote 1.0 + 0.5×6, Bladestorm 6×0.9, Storm 5×0.8, Flurry 4×0.85).
 * Utility casts with no direct hit are omitted.
 */
const PEER_MUL: Partial<Record<SkillId, number>> = {
  whirlwind: 1.6,
  'shield-bash': 1.3,
  bladestorm: 5.4,
  'executioners-guard': 3.0,
  'flame-wave': 1.5,
  meteor: 2.8,
  'ice-lance': 1.7,
  'frost-nova': 1.1,
  'arrow-rain': 1.4,
  multishot: 1.3,
  'storm-of-quills': 4.0,
  'aimed-shot': 2.0,
  'explosive-trap': 2.2,
  'kill-shot': 3.5,
  garrote: 4.0,
  ambush: 2.6,
  'death-mark': 3.4,
  shadowstep: 1.3,
  flurry: 3.4,
};

const NEW_STYLES: PlaystyleId[] = ['sunder', 'leyline', 'wildhunt', 'vendetta'];
const TOLERANCE = 0.35;

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

type Bucket = 'st' | 'aoe' | 'ult';

function bucket(id: SkillId): Bucket | null {
  const def = SKILL_BY_ID[id];
  if (def.passive) return null;
  if (def.ultimate) return 'ult';
  if (def.aoe) return 'aoe';
  return 'st';
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

function pvpMul(id: SkillId): number {
  const def = SKILL_BY_ID[id];
  if (def.passive) return 1;
  if (def.ultimate) return PVP_ULT_MUL;
  return 1.28 + Math.min(1.05, def.energy / 420);
}

describe('third playstyle balance', () => {
  const peers = SKILLS.filter((s) => !NEW_STYLES.includes(s.playstyle));
  const fresh = SKILLS.filter((s) => NEW_STYLES.includes(s.playstyle));

  it('gives each new playstyle four skills on the short-kit curve', () => {
    for (const style of NEW_STYLES) {
      const skills = skillsForPlaystyle(style);
      expect(skills.map((s) => s.unlockLevel)).toEqual([1, 3, 8, 14]);
      expect(skills.filter((s) => s.passive)).toHaveLength(1);
      expect(skills.filter((s) => s.ultimate)).toHaveLength(1);
      expect(PLAYSTYLES[style].heroClass).toBeTruthy();
    }
    for (const cls of HERO_CLASSES) {
      expect(CLASS_PLAYSTYLES[cls]).toHaveLength(3);
    }
  });

  it('keeps new cast output within 35% of the peer median', () => {
    const peerByBucket: Record<Bucket, number[]> = { st: [], aoe: [], ult: [] };
    for (const [id, mul] of Object.entries(PEER_MUL) as [SkillId, number][]) {
      const b = bucket(id);
      if (b) peerByBucket[b].push(mul);
    }
    for (const skill of fresh) {
      if (skill.passive) {
        expect(skill.energy).toBe(0);
        expect(skill.cd).toBe(0);
        continue;
      }
      const b = bucket(skill.id)!;
      const rated = ratedCastMul(skill.id);
      const peak = peakCastMul(skill.id);
      expect(rated, skill.id).not.toBeNull();
      expect(peak, skill.id).not.toBeNull();
      const mid = median(peerByBucket[b]);
      const lo = mid * (1 - TOLERANCE);
      const hi = mid * (1 + TOLERANCE);
      expect(rated!, `${skill.id} rated ${rated} vs median ${mid}`).toBeGreaterThanOrEqual(lo);
      expect(rated!, `${skill.id} rated ${rated} vs median ${mid}`).toBeLessThanOrEqual(hi);
      const peerMax = Math.max(...peerByBucket[b]);
      expect(peak!, `${skill.id} peak`).toBeLessThanOrEqual(peerMax);
    }
  });

  it('keeps new energy and cooldown inside the existing bucket', () => {
    const band: Record<Bucket, { energy: number[]; cd: number[] }> = {
      st: { energy: [], cd: [] },
      aoe: { energy: [], cd: [] },
      ult: { energy: [], cd: [] },
    };
    for (const skill of peers) {
      const b = bucket(skill.id);
      if (!b) continue;
      band[b].energy.push(skill.energy);
      band[b].cd.push(skill.cd);
    }
    for (const skill of fresh) {
      const b = bucket(skill.id);
      if (!b) continue;
      const e = band[b].energy;
      const c = band[b].cd;
      expect(skill.energy, skill.id).toBeGreaterThanOrEqual(Math.min(...e));
      expect(skill.energy, skill.id).toBeLessThanOrEqual(Math.max(...e));
      expect(skill.cd, skill.id).toBeGreaterThanOrEqual(Math.min(...c));
      expect(skill.cd, skill.id).toBeLessThanOrEqual(Math.max(...c));
      const mids = peers.filter((p) => bucket(p.id) === b).map((p) => pvpMul(p.id));
      const mid = median(mids);
      const got = pvpMul(skill.id);
      expect(got, skill.id).toBeGreaterThanOrEqual(mid * 0.85);
      expect(got, skill.id).toBeLessThanOrEqual(mid * 1.15);
    }
  });

  it('keys one gear set to every playstyle, with 4/6 gated on the bar', () => {
    const byStyle = new Map<PlaystyleId, string[]>();
    for (const set of Object.values(SETS)) {
      if (!set.favorsPlaystyle) continue;
      const list = byStyle.get(set.favorsPlaystyle) ?? [];
      list.push(set.id);
      byStyle.set(set.favorsPlaystyle, list);
    }
    for (const style of Object.keys(PLAYSTYLES) as PlaystyleId[]) {
      expect(byStyle.get(style), style).toHaveLength(1);
    }

    const gear = starterGear('Warrior');
    const rng = mulberry32(4);
    for (const slot of ['weapon', 'chest', 'belt', 'helmet', 'gloves', 'bracers'] as const) {
      gear[slot] = rollItem(rng, { gearLevel: 8, rarity: 'rare', slot, setId: 'cavern-sunder' });
    }
    const mixed = computeHero(14, gear, 'Warrior', ['cleave', 'whirlwind', 'breaker']).effects;
    expect(mixed.atkPct).toBe(8);
    expect(mixed.skillPowerPct).toBe(0);
    expect(mixed.skillCdMinus.maul ?? 0).toBe(0);
    expect(mixed.skillDmgPct.ruination ?? 0).toBe(0);
    const committed = computeHero(14, gear, 'Warrior', ['breaker', 'maul', 'expose', 'ruination']).effects;
    expect(committed.skillPowerPct).toBe(10);
    expect(committed.skillCdMinus.maul).toBe(2);
    expect(committed.skillDmgPct.maul).toBe(20);
    expect(committed.skillDmgPct.ruination).toBe(20);
    expect(committed.skillCostPct.ruination).toBe(15);
    expect(committed.ultimateDmgPct).toBe(0);
    const cleaver = starterGear('Warrior');
    for (const slot of ['weapon', 'chest', 'belt', 'helmet', 'gloves', 'bracers'] as const) {
      cleaver[slot] = rollItem(rng, { gearLevel: 8, rarity: 'rare', slot, setId: 'cavern-cleaver' });
    }
    const cleaverAtk = computeHero(14, cleaver, 'Warrior', ['cleave', 'whirlwind', 'bladestorm', 'war-banner']).effects
      .atkPct;
    expect(cleaverAtk).toBeGreaterThan(committed.atkPct);
  });

  it('ships an icon for every new skill', () => {
    for (const skill of fresh) {
      const path = resolve(import.meta.dirname, '../../public/assets/icons/skills', `${skill.id}.webp`);
      expect(existsSync(path), path).toBe(true);
    }
  });
});

describe('third playstyle in saves and AI', () => {
  it('keeps an old loadout and lets the new passive be equipped', () => {
    const store = memoryStorage();
    const save = defaultSave();
    save.classPicked = true;
    save.heroClass = 'Warrior';
    save.level = 14;
    save.loadout = ['cleave', 'whirlwind', 'bladestorm', 'war-banner'];
    save.primary = 'bladestorm';
    store.setItem('daggah.save', JSON.stringify(save));
    const loaded = loadSave(store);
    expect(loaded.loadout).toEqual(save.loadout);
    expect(loaded.primary).toBe('bladestorm');
    expect(loaded.loadout).not.toContain('breaker');

    const game = new Game(store, mulberry32(2));
    expect(game.toggleSkill('breaker')).toBeNull();
    expect(game.save.loadout).toContain('breaker');
    expect(game.save.loadout).not.toContain('cleave');
    expect(game.save.loadout).toHaveLength(4);
  });

  it('drops unknown skill ids without wiping a real bar', () => {
    const store = memoryStorage();
    const save = defaultSave();
    save.version = 4;
    save.classPicked = true;
    save.heroClass = 'Mage';
    save.level = 8;
    save.loadout = ['frostbite', 'not-a-skill', 'ice-lance'] as typeof save.loadout;
    store.setItem('daggah.save', JSON.stringify(save));
    const loaded = loadSave(store);
    expect(loaded.loadout).toEqual(['frostbite', 'ice-lance']);
    expect(loaded.heroClass).toBe('Mage');
  });

  it('offers the third style to den and raid AI', () => {
    for (const cls of HERO_CLASSES) {
      const third = CLASS_PLAYSTYLES[cls][2]!;
      const bar = loadoutForLevel(cls, 20, 2);
      expect(bar.every((id) => SKILL_BY_ID[id].playstyle === third)).toBe(true);
    }
    const seen = new Set<string>();
    const rng = mulberry32(9);
    for (let i = 0; i < 40; i++) {
      const m = buildAiMember(rng, 'Warrior', 18, 'member', 'endgame');
      const style = SKILL_BY_ID[m.loadout[0]!]?.playstyle;
      if (style) seen.add(style);
    }
    expect(seen.has('bladestorm')).toBe(true);
    expect(seen.has('ironclad')).toBe(true);
    expect(seen.has('sunder')).toBe(true);
  });

  it('migrates a Trailcraft bar and Springjaw item names', () => {
    expect(migrateSkillId('snare')).toBe('scent');
    expect(migrateSkillId('killzone')).toBe('wildhunt');
    expect(migrateSkillBar(['snare', 'caltrops', 'pin', 'killzone'])).toEqual([
      'scent',
      'bait',
      'spring',
      'wildhunt',
    ]);
    expect(springMul(2)).toBeCloseTo(1.8, 5);
    expect(springMul(3)).toBeCloseTo(2.2, 5);
    expect(wildhuntMul(2)).toBeCloseTo(3.9, 5);
    expect(wildhuntMul(3)).toBeCloseTo(4.55, 5);

    const store = memoryStorage();
    const save = defaultSave();
    save.classPicked = true;
    save.heroClass = 'Ranger';
    save.level = 14;
    save.loadout = ['snare', 'caltrops', 'pin', 'killzone'] as unknown as typeof save.loadout;
    save.primary = 'killzone' as unknown as typeof save.primary;
    save.seenSkills = ['snare', 'piercing-shot'] as unknown as typeof save.seenSkills;
    store.setItem('daggah.save', JSON.stringify(save));
    const loaded = loadSave(store);
    expect(loaded.loadout).toEqual(['scent', 'bait', 'spring', 'wildhunt']);
    expect(loaded.primary).toBe('wildhunt');
    expect(loaded.seenSkills).toContain('scent');
    expect(loaded.seenSkills).not.toContain('snare');

    const renamed = sanitizeItem(
      {
        id: 'it_old',
        name: 'Trailmark Longbow',
        slot: 'weapon',
        rarity: 'rare',
        gearLevel: 5,
        icon: 'e',
        stats: { atk: 12 },
        setId: 'trailmark',
        weaponType: 'bow',
      },
      'Ranger',
    );
    expect(renamed.name.startsWith('Springjaw ')).toBe(true);
    expect(renamed.setId).toBe('trailmark');

    const member = normalizeClanMember({
      id: 'ai_r',
      name: 'Rival',
      heroClass: 'Ranger',
      role: 'member',
      isPlayer: false,
      isAi: true,
      level: 14,
      cp: 100,
      loadout: ['snare', 'caltrops', 'pin', 'killzone'] as unknown as SkillId[],
      primary: 'pin' as unknown as SkillId,
    });
    expect(member.loadout).toEqual(['scent', 'bait', 'spring', 'wildhunt']);
    expect(member.primary).toBe('spring');
  });

  it('keys Springjaw to Wildhunt and stays under Quillstorm', () => {
    expect(SETS.trailmark.name).toBe('Springjaw');
    expect(SETS.trailmark.favorsPlaystyle).toBe('wildhunt');
    const gear = starterGear('Ranger');
    const rng = mulberry32(4);
    for (const slot of ['weapon', 'chest', 'belt', 'helmet', 'gloves', 'bracers'] as const) {
      gear[slot] = rollItem(rng, { gearLevel: 8, rarity: 'rare', slot, setId: 'trailmark', heroClass: 'Ranger' });
    }
    const mixed = computeHero(14, gear, 'Ranger', ['piercing-shot', 'arrow-rain', 'scent']).effects;
    expect(mixed.atkPct).toBe(8);
    expect(mixed.skillPowerPct).toBe(0);
    expect(mixed.skillCdMinus.spring ?? 0).toBe(0);
    expect(mixed.skillDmgPct.wildhunt ?? 0).toBe(0);
    expect(mixed.slowPct).toBe(0);
    const committed = computeHero(14, gear, 'Ranger', ['scent', 'bait', 'spring', 'wildhunt']).effects;
    expect(committed.skillPowerPct).toBe(8);
    expect(committed.skillCdMinus.spring).toBe(2);
    expect(committed.skillDmgPct.spring).toBe(15);
    expect(committed.skillDmgPct.wildhunt).toBe(25);
    expect(committed.ultimateDmgPct).toBe(0);
    const quill = starterGear('Ranger');
    for (const slot of ['weapon', 'chest', 'belt', 'helmet', 'gloves', 'bracers'] as const) {
      quill[slot] = rollItem(rng, { gearLevel: 8, rarity: 'rare', slot, setId: 'quillstorm', heroClass: 'Ranger' });
    }
    const quillAtk = computeHero(14, quill, 'Ranger', ['piercing-shot', 'arrow-rain', 'multishot', 'storm-of-quills'])
      .effects.atkPct;
    expect(quillAtk).toBeGreaterThan(committed.atkPct);
  });

  it('casts the new bars in a stage fight', () => {
    const kits: Record<HeroClass, { loadout: SkillId[]; primary: SkillId }> = {
      Warrior: { loadout: ['breaker', 'maul', 'expose', 'ruination'], primary: 'maul' },
      Mage: { loadout: ['attune', 'ley-bolt', 'arc-burst', 'singularity'], primary: 'ley-bolt' },
      Ranger: { loadout: ['scent', 'bait', 'spring', 'wildhunt'], primary: 'bait' },
      Rogue: { loadout: ['poise', 'jab', 'eviscerate', 'coup'], primary: 'jab' },
    };
    for (const cls of HERO_CLASSES) {
      const game = new Game(memoryStorage(), mulberry32(cls.length));
      game.pickClass(cls);
      game.save.level = 20;
      game.save.loadout = [...kits[cls].loadout];
      game.save.primary = kits[cls].primary;
      game.startBattle();
      let dealt = 0;
      for (let i = 0; i < 80 && dealt <= 0; i++) {
        game.tick(0.25);
        dealt = Math.max(dealt, game.battle?.heroDamageDealt ?? 0);
      }
      expect(dealt, cls).toBeGreaterThan(0);
    }
  });

  it('keeps Wildhunt stage damage in range of the other Ranger styles', () => {
    const styles: { name: string; loadout: SkillId[]; primary: SkillId }[] = [
      {
        name: 'volley',
        loadout: ['piercing-shot', 'arrow-rain', 'multishot', 'storm-of-quills'],
        primary: 'arrow-rain',
      },
      {
        name: 'marksmanship',
        loadout: ['deadeye', 'aimed-shot', 'hunters-mark', 'explosive-trap'],
        primary: 'aimed-shot',
      },
      {
        name: 'wildhunt',
        loadout: ['scent', 'bait', 'spring', 'wildhunt'],
        primary: 'bait',
      },
    ];
    const totals: Record<string, number> = {};
    for (const style of styles) {
      let sum = 0;
      for (const seed of [3, 11, 19]) {
        const game = new Game(memoryStorage(), mulberry32(seed));
        game.pickClass('Ranger');
        game.save.level = 20;
        game.save.currentStage = 4;
        game.save.stagesCleared = 10;
        game.save.loadout = [...style.loadout];
        game.save.primary = style.primary;
        game.save.settings.repeatStage = true;
        game.startBattle();
        let dealt = 0;
        for (let i = 0; i < 900 && game.battle && game.battle.state !== 'defeat'; i++) {
          game.tick(0.25);
          dealt = Math.max(dealt, game.battle?.heroDamageDealt ?? 0);
        }
        sum += dealt;
      }
      totals[style.name] = sum / 3;
    }
    const peers = (totals.volley! + totals.marksmanship!) / 2;
    expect(totals.wildhunt, JSON.stringify(totals)).toBeGreaterThan(peers * 0.7);
    expect(totals.wildhunt, JSON.stringify(totals)).toBeLessThan(peers * 1.25);
  });
});
