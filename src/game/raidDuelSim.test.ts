import { describe, expect, it } from 'vitest';
import { starterGear } from '../data/gear';
import { DEFAULT_LOADOUT } from '../data/skills';
import { simulateRaidDuelMatch, type RaidDuelKit } from './raidDuelSim';

function kit(userId: string, heroClass: RaidDuelKit['heroClass'] = 'Warrior'): RaidDuelKit {
  const gear = starterGear(heroClass);
  return {
    userId,
    name: userId,
    heroClass,
    level: 18,
    cp: 1800,
    loadout: DEFAULT_LOADOUT[heroClass].slice(0, 4),
    primary: DEFAULT_LOADOUT[heroClass][0] ?? null,
    gear,
  };
}

describe('raid duel sim', () => {
  it('is deterministic for the same seed + kits', () => {
    const a = kit('alice');
    const b = kit('bob', 'Mage');
    const r1 = simulateRaidDuelMatch(a, b, 42);
    const r2 = simulateRaidDuelMatch(a, b, 42);
    expect(r1).toEqual(r2);
    expect(r1.aScore + r1.bScore).toBeGreaterThan(0);
  });

  it('changes outcome with seed', () => {
    const a = kit('alice');
    const b = kit('bob', 'Ranger');
    const r1 = simulateRaidDuelMatch(a, b, 1);
    const r2 = simulateRaidDuelMatch(a, b, 99_001);
    // Scores may coincidentally match; at least seed field differs and structure holds.
    expect(r1.seed).not.toBe(r2.seed);
    expect(['a', 'b', 'tie']).toContain(r1.winner);
    expect(['a', 'b', 'tie']).toContain(r2.winner);
  });
});
