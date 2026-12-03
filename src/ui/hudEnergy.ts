import { maxEnergy } from '../data/xp';

/**
 * HUD Energy orb values.
 * Camp / idle rests at full Energy (mirrors HP). Live battle / PvP use fight state.
 * Stage runs still begin at 50% via RunDef.startEnergy — that is battle start, not camp display.
 */
export function hudEnergyValues(opts: {
  battle?: { energy: number; maxEnergy: number } | null;
  pvp?: { energy: number; maxEnergy: number } | null;
  level: number;
}): { energy: number; maxEnergy: number } {
  if (opts.battle) {
    return { energy: opts.battle.energy, maxEnergy: opts.battle.maxEnergy };
  }
  if (opts.pvp) {
    return { energy: Math.max(0, opts.pvp.energy), maxEnergy: opts.pvp.maxEnergy };
  }
  const max = maxEnergy(opts.level);
  return { energy: max, maxEnergy: max };
}
