import { describe, expect, it } from 'vitest';
import { PVP_LANE_ORDER } from '../data/types';
import { buildAiMember, type ClanMember } from './clan';
import {
  PVP_CALL_PRIMARY_BONUS,
  PVP_SKIP_AFTER_WALL_S,
  simulatePvp,
} from './pvp';
import { Game } from './game';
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

describe('4v4 target call', () => {
  it('exports an 8% primary call bonus and a 15s watch lock', () => {
    expect(PVP_CALL_PRIMARY_BONUS).toBe(0.08);
    expect(PVP_SKIP_AFTER_WALL_S).toBe(15);
  });

  it('logs Called and prefers the named foe on ally primaries', () => {
    const seed = 42;
    const ally = four(mulberry32(seed), 'Ally');
    const enemy = four(mulberry32(seed + 1), 'Foe');
    const target = enemy[3]!.name;
    const base = simulatePvp(ally, enemy, ally[0]!.gear!, 18, mulberry32(seed), {
      bracket: 'veteran',
      challengeUp: false,
      teamCp: 4000,
    });
    const called = simulatePvp(ally, enemy, ally[0]!.gear!, 18, mulberry32(seed), {
      bracket: 'veteran',
      challengeUp: false,
      teamCp: 4000,
      callTargetName: target,
    });
    expect(called.playback.some((e) => e.t === 'call' && e.text === `Called ${target}.`)).toBe(true);
    const callSkills = called.playback.filter(
      (e) => e.t === 'skill' && e.team === 'ally' && e.target === target && e.text.includes('(call)'),
    );
    expect(callSkills.length).toBeGreaterThan(0);
    expect(callSkills.length).toBeLessThanOrEqual(4);
    // Same seed without a call has no call marker.
    expect(base.playback.some((e) => e.t === 'call')).toBe(false);
  });

  it('re-sims from the watch window and locks further calls after skip time', () => {
    const game = new Game(memoryStorage(), mulberry32(9));
    game.pickClass('Warrior');
    game.save.stagesCleared = 15;
    expect(game.queuePractice4v4()).toBeNull();
    expect(game.mode).toBe('pvp');
    expect(game.canCallPvpTarget).toBe(true);
    const foe = game.pvpPlayback!.result.enemyTeam[0]!.name;
    expect(game.callPvpTarget(foe)).toBe(true);
    expect(game.pvpPlayback!.callTarget).toBe(foe);
    expect(game.canCallPvpTarget).toBe(false);
    expect(game.pvpPlayback!.result.playback.some((e) => e.t === 'call')).toBe(true);

    // After skip unlock, no new call.
    game.pvpPlayback!.wallT = PVP_SKIP_AFTER_WALL_S;
    expect(game.canCallPvpTarget).toBe(false);
    expect(game.callPvpTarget(foe)).toBe(false);
  });
});
