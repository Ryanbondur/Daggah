import { describe, expect, it } from 'vitest';
import {
  ENERGY_ON_BASIC,
  ENERGY_ON_HIT_TAKEN,
  ENERGY_ON_SKILL,
  ENERGY_PASSIVE_PER_S,
} from './energy';
import { SKILLS } from './skills';

describe('ult energy access constants', () => {
  it('keeps passive / hit gains in the retuned band', () => {
    expect(ENERGY_PASSIVE_PER_S).toBe(9.5);
    expect(ENERGY_ON_BASIC).toBe(4);
    expect(ENERGY_ON_SKILL).toBe(4);
    expect(ENERGY_ON_HIT_TAKEN).toBe(2);
  });

  it('cuts ultimate costs ~20–25% and shortens CDs vs the prior sheet', () => {
    const expected: Record<string, { energy: number; cd: number }> = {
      bladestorm: { energy: 360, cd: 15 },
      'executioners-guard': { energy: 155, cd: 16 },
      meteor: { energy: 310, cd: 16 },
      'absolute-zero': { energy: 295, cd: 18 },
      'storm-of-quills': { energy: 325, cd: 16 },
      'kill-shot': { energy: 170, cd: 13 },
      'death-mark': { energy: 350, cd: 18 },
      'cloak-of-shadows': { energy: 155, cd: 15 },
    };
    for (const [id, want] of Object.entries(expected)) {
      const skill = SKILLS.find((s) => s.id === id);
      expect(skill, id).toBeTruthy();
      expect(skill!.ultimate).toBe(true);
      expect(skill!.energy).toBe(want.energy);
      expect(skill!.cd).toBe(want.cd);
    }
  });
});
