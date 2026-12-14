import { SKILL_BY_ID } from '../data/skills';
import { TUNE } from '../data/skillTuning';
import type { PlaystyleId, SkillId } from '../data/types';

/** Wall-clock pulse after the primary becomes ready. */
export const CLEAN_WINDOW_S = 1.2;
/** Bonus on a clean tap. Full playstyle stacks use the higher rate. */
export const CLEAN_BONUS = 0.1;
export const CLEAN_FULL_BONUS = 0.2;

/** Wall-clock windup before boss adds. Speed does not shrink this. */
export const BRACE_ADDS_S = 1.4;
/** Shorter windup on Clan Raid attack spikes (75% and 25%). */
export const BRACE_SPIKE_S = 0.8;
/** Incoming phase hit after a brace: 40% less. */
export const BRACE_HIT_MUL = 0.6;

/**
 * Sim-seconds a tapped foe stays preferred for autos and single-target skills.
 * Out of reach falls back to nearest; no damage bonus.
 */
export const FOCUS_DURATION_S = 8;
/** Wall-clock pause after a fall before a life is spent for you. */
export const LIFE_PROMPT_S = 3;

export interface StackSnap {
  playstyle: PlaystyleId | null;
  primary: SkillId | null;
  cleave: number;
  burn: number;
  hunt: number;
  ley: number;
  combo: number;
}

export function playstyleOf(id: SkillId | null): PlaystyleId | null {
  if (!id) return null;
  return SKILL_BY_ID[id]?.playstyle ?? null;
}

/**
 * Full builder for the marked primary.
 * Cleave 5, burn ready to detonate, Hunt ready for Spring,
 * Ley or Combo at the spend threshold.
 */
export function stackIsFull(s: StackSnap): boolean {
  switch (s.playstyle) {
    case 'bladestorm':
      return s.cleave >= 5;
    case 'inferno':
      return s.burn >= 2;
    case 'wildhunt':
      return s.hunt >= TUNE.springRated;
    case 'leyline':
      if (s.primary === 'arc-burst') return s.ley >= TUNE.arcRatedLey;
      return s.ley >= TUNE.singChargeNeed;
    case 'vendetta':
      if (s.primary === 'coup') return s.combo >= TUNE.coupStunNeed;
      return s.combo >= TUNE.evisRated;
    default:
      return false;
  }
}

/** Damage multiplier for one clean cast. A miss stays at 1. */
export function cleanCastMul(full: boolean): number {
  return 1 + (full ? CLEAN_FULL_BONUS : CLEAN_BONUS);
}

/** Pip under the Energy orb. Empty when the bar has no builder stacks. */
export function stackPipLabel(s: StackSnap): string | null {
  switch (s.playstyle) {
    case 'bladestorm':
      return s.cleave > 0 ? `Cleave ${s.cleave}` : null;
    case 'inferno':
      return s.burn > 0 ? `Burn ${s.burn}` : null;
    case 'wildhunt':
      return s.hunt > 0 ? `Hunt ${s.hunt}` : null;
    case 'leyline':
      return s.ley > 0 ? `Ley ${s.ley}` : null;
    case 'vendetta':
      return s.combo > 0 ? `Combo ${s.combo}` : null;
    default:
      return null;
  }
}

/** Attack multiplier after a raid spike. A brace cuts the bonus by 40%. */
export function spikeAtkMul(fullMul: number, braced: boolean): number {
  if (!braced) return fullMul;
  const bonus = fullMul - 1;
  return 1 + bonus * BRACE_HIT_MUL;
}

export function bracedAddCount(full: number, braced: boolean): number {
  return Math.max(0, full - (braced ? 1 : 0));
}
