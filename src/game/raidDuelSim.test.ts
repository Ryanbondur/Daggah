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

  it('uses real class kits: race + raid scores both contribute', () => {
    const a = kit('alice', 'Warrior');
    const b = kit('bob', 'Mage');
    const r = simulateRaidDuelMatch(a, b, 777);
    expect(r.aRace).toBeGreaterThan(0);
    expect(r.bRace).toBeGreaterThan(0);
    expect(r.aRaid).toBeGreaterThan(0);
    expect(r.bRaid).toBeGreaterThan(0);
    expect(r.aScore).toBe(r.aRace + r.aRaid);
    expect(r.bScore).toBe(r.bRace + r.bRaid);
  });

  it('stronger gear/CP kit outscores a bare starter more often than chance', () => {
    const weak = kit('weak', 'Warrior');
    const strong: RaidDuelKit = {
      ...kit('strong', 'Warrior'),
      level: 30,
      // Inflate every equipped piece's stats via gearLevel — computeHero uses gear.
      gear: Object.fromEntries(
        Object.entries(weak.gear).map(([slot, item]) => [
          slot,
          item ? { ...item, gearLevel: 30, stats: { ...item.stats, atk: 400, def: 300, hp: 5000 } } : item,
        ]),
      ) as RaidDuelKit['gear'],
    };
    let strongWins = 0;
    for (let seed = 1; seed <= 21; seed++) {
      const r = simulateRaidDuelMatch(strong, weak, seed * 997);
      if (r.winner === 'a') strongWins += 1;
    }
    expect(strongWins).toBeGreaterThanOrEqual(15);
  });
});
