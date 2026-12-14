import { describe, expect, it } from 'vitest';
import { PVP_LANE_ORDER } from '../data/types';
import { buildAiMember, type ClanMember } from './clan';
import { Game } from './game';
import { simulatePvp } from './pvp';
import { mulberry32 } from './rng';
import type { Storage } from './state';

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

function four(rng: ReturnType<typeof mulberry32>, prefix: string): ClanMember[] {
  return PVP_LANE_ORDER.map((cls, i) => {
    const m = buildAiMember(rng, cls, 18, 'member', 'endgame');
    return { ...m, name: `${prefix} ${cls}`, id: `${prefix}_${i}_${cls}`, isPlayer: i === 0 };
  });
}

describe('4v4 nearest front-to-back targeting', () => {
  it('opens on the nearest enemy Warrior, then the next lane after that death', () => {
    const seed = 42;
    const ally = four(mulberry32(seed), 'Ally');
    const enemy = four(mulberry32(seed + 1), 'Foe');
    const result = simulatePvp(ally, enemy, ally[0]!.gear!, 18, mulberry32(seed), {
      bracket: 'veteran',
      challengeUp: false,
      teamCp: 4000,
    });

    const allySkills = result.playback.filter((e) => e.t === 'skill' && e.team === 'ally');
    expect(allySkills.length).toBeGreaterThan(0);
    expect(allySkills[0]!.target).toBe('Foe Warrior');

    const killOrder = result.playback
      .filter((e) => e.t === 'kill' && e.targetTeam === 'enemy')
      .map((e) => e.target);
    expect(killOrder[0]).toBe('Foe Warrior');

    // After the front tank falls, the next skill from allies prefers the new nearest foe.
    const afterFirstKill = result.playback.findIndex(
      (e) => e.t === 'kill' && e.target === 'Foe Warrior',
    );
    expect(afterFirstKill).toBeGreaterThanOrEqual(0);
    const nextAllySkill = result.playback
      .slice(afterFirstKill + 1)
      .find((e) => e.t === 'skill' && e.team === 'ally');
    expect(nextAllySkill?.target).toBeTruthy();
    expect(nextAllySkill!.target).not.toBe('Foe Warrior');

    // Enemy side also opens on the ally front tank.
    const enemySkills = result.playback.filter((e) => e.t === 'skill' && e.team === 'enemy');
    expect(enemySkills[0]!.target).toBe('Ally Warrior');
  });

  it('queues practice 4v4 without a watch-window call surface', () => {
    const game = new Game(memoryStorage(), mulberry32(9));
    game.pickClass('Warrior');
    game.save.stagesCleared = 15;
    expect(game.queuePractice4v4()).toBeNull();
    expect(game.mode).toBe('pvp');
    expect(game.pvpPlayback).toBeTruthy();
    expect('canCallPvpTarget' in game).toBe(false);
    expect('callPvpTarget' in game).toBe(false);
    expect(game.pvpPlayback).not.toHaveProperty('callTarget');
  });
});
