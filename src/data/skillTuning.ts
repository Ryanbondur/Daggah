import type { SkillId } from './types';

/**
 * Cast numbers for the third playstyle of each class.
 * combat.ts and the balance test both read this so the two cannot drift.
 * Rated points are the normal press (built resource). Peaks are the full stack.
 */
export const TUNE = {
  sunderMax: 4,
  sunderDur: 8,
  sunderSkillAmp: 0.05,
  maulMul: 1.55,
  maulStunNeed: 2,
  maulStunTrash: 0.8,
  maulStunOther: 0.4,
  exposePerStack: 0.75,
  exposeFloor: 0.9,
  exposeRatedStacks: 2,
  exposeVulnPer: 0.1,
  exposeVulnCap: 0.3,
  exposeVulnDur: 6,
  ruinBase: 2.8,
  ruinPerStack: 0.1,
  ruinRatedStacks: 2,
  leyMax: 4,
  leyDur: 6,
  leyBoltBase: 1.6,
  leyBoltPer: 0.06,
  arcBase: 1.0,
  arcPer: 0.28,
  arcRatedLey: 2,
  singBase: 2.7,
  singChargedMul: 1.18,
  singChargeNeed: 3,
  singStunTrash: 1.2,
  singStunOther: 0.6,
  huntMax: 3,
  huntDur: 8,
  /** Extra damage per Hunt on shots that are not the detonate or the ult. */
  huntHitAmp: 0.06,
  baitMul: 2,
  springBase: 100,
  springPer: 40,
  springRated: 2,
  springWindowNeed: 2,
  springWindowDur: 5,
  springWindowAmp: 0.12,
  wildBase: 2.6,
  wildPer: 0.25,
  wildRated: 2,
  wildStunTrash: 0.6,
  comboMax: 5,
  comboDur: 8,
  jabMul: 1.4,
  evisPer: 0.58,
  evisFloor: 0.7,
  evisRated: 3,
  evisCritAt: 5,
  evisCrit: 0.25,
  coupBase: 2.5,
  coupPer: 0.28,
  coupRated: 3,
  coupStunNeed: 3,
  coupStunTrash: 1.0,
  coupStunOther: 0.5,
} as const;

export function exposeHitMul(stacks: number): number {
  return Math.max(TUNE.exposeFloor, TUNE.exposePerStack * Math.max(0, stacks));
}

export function ruinHitMul(stacks: number): number {
  return TUNE.ruinBase * (1 + TUNE.ruinPerStack * Math.max(0, stacks));
}

export function leyBoltMul(ley: number): number {
  return TUNE.leyBoltBase * (1 + TUNE.leyBoltPer * Math.max(0, ley));
}

export function arcBurstMul(ley: number): number {
  return TUNE.arcBase + TUNE.arcPer * Math.max(0, ley);
}

export function singularityMul(ley: number): number {
  return TUNE.singBase * (ley >= TUNE.singChargeNeed ? TUNE.singChargedMul : 1);
}

/** 100% + 40% per Hunt. Rated at 2 Hunt (180%). Peak at 3 is 220%. */
export function springMul(hunt: number): number {
  return (TUNE.springBase + TUNE.springPer * Math.max(0, hunt)) / 100;
}

/** 260% ATK, +25% of that hit per Hunt. Rated at 2 Hunt (390%). Peak at 3 is 455%. */
export function wildhuntMul(hunt: number): number {
  return TUNE.wildBase * (1 + TUNE.wildPer * Math.max(0, hunt));
}

export function eviscerateMul(combo: number): number {
  return Math.max(TUNE.evisFloor, TUNE.evisPer * Math.max(0, combo));
}

export function coupMul(combo: number): number {
  return TUNE.coupBase + TUNE.coupPer * Math.max(0, combo);
}

/** One-target ATK multiplier at the kit's normal operating point. Null for passives and older skills. */
export function ratedCastMul(id: SkillId): number | null {
  switch (id) {
    case 'maul':
      return TUNE.maulMul;
    case 'expose':
      return exposeHitMul(TUNE.exposeRatedStacks);
    case 'ruination':
      return ruinHitMul(TUNE.ruinRatedStacks);
    case 'ley-bolt':
      return leyBoltMul(0);
    case 'arc-burst':
      return arcBurstMul(TUNE.arcRatedLey);
    case 'singularity':
      return singularityMul(TUNE.singChargeNeed);
    case 'bait':
      return TUNE.baitMul;
    case 'spring':
      return springMul(TUNE.springRated);
    case 'wildhunt':
      return wildhuntMul(TUNE.wildRated);
    case 'jab':
      return TUNE.jabMul;
    case 'eviscerate':
      return eviscerateMul(TUNE.evisRated);
    case 'coup':
      return coupMul(TUNE.coupRated);
    default:
      return null;
  }
}

/** Same cast at full stacks. Used to keep combo ceilings inside the existing peer max. */
export function peakCastMul(id: SkillId): number | null {
  switch (id) {
    case 'maul':
      return TUNE.maulMul;
    case 'expose':
      return exposeHitMul(TUNE.sunderMax);
    case 'ruination':
      return ruinHitMul(TUNE.sunderMax);
    case 'ley-bolt':
      return leyBoltMul(TUNE.leyMax);
    case 'arc-burst':
      return arcBurstMul(TUNE.leyMax);
    case 'singularity':
      return singularityMul(TUNE.leyMax);
    case 'bait':
      return TUNE.baitMul;
    case 'spring':
      return springMul(TUNE.huntMax);
    case 'wildhunt':
      return wildhuntMul(TUNE.huntMax);
    case 'jab':
      return TUNE.jabMul;
    case 'eviscerate':
      return eviscerateMul(TUNE.comboMax);
    case 'coup':
      return coupMul(TUNE.comboMax);
    default:
      return null;
  }
}
