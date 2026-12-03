import { describe, expect, it } from 'vitest';
import { maxEnergy } from '../data/xp';
import { hudEnergyValues } from './hudEnergy';

describe('hudEnergyValues', () => {
  it('shows full Energy at camp (rested) for any level', () => {
    for (const level of [1, 10, 20]) {
      const max = maxEnergy(level);
      expect(hudEnergyValues({ level })).toEqual({ energy: max, maxEnergy: max });
    }
  });

  it('uses live battle Energy while fighting', () => {
    expect(
      hudEnergyValues({
        level: 20,
        battle: { energy: 120, maxEnergy: 700 },
      }),
    ).toEqual({ energy: 120, maxEnergy: 700 });
  });

  it('uses PvP fighter Energy when no adventure battle', () => {
    expect(
      hudEnergyValues({
        level: 20,
        pvp: { energy: 210, maxEnergy: 700 },
      }),
    ).toEqual({ energy: 210, maxEnergy: 700 });
  });

  it('prefers adventure battle over PvP snapshot', () => {
    expect(
      hudEnergyValues({
        level: 20,
        battle: { energy: 50, maxEnergy: 700 },
        pvp: { energy: 210, maxEnergy: 700 },
      }),
    ).toEqual({ energy: 50, maxEnergy: 700 });
  });
});
