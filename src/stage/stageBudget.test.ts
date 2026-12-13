import { describe, expect, it } from 'vitest';
import type { HeroClass } from '../data/types';
import {
  BG_SRC_H,
  BG_SRC_W,
  CAMP_FPS_LIMIT,
  FIGHT_FPS_LIMIT,
  frameLimitPeriod,
  backdropKeysInPlan,
  mirrorCanvasSize,
  mirrorNeedsRebuild,
  planStageTextures,
  shouldPaintSpriteFallback,
  stageCanvasResolution,
  type StageTexturePlanInput,
} from './stageBudget';

function plan(over: Partial<StageTexturePlanInput> = {}) {
  const base: StageTexturePlanInput = {
    heroClass: 'Warrior',
    bg: 'ember',
    actId: 1,
    loadout: ['cleave', 'whirlwind'],
    mode: 'camp',
    inBattle: false,
    currentStage: 0,
    enemyIds: [],
    heroClasses: ['Warrior'],
    prefetchRaid: false,
  };
  return planStageTextures({ ...base, ...over });
}

describe('stage canvas resolution', () => {
  it('stays at 1 even when the phone reports a high devicePixelRatio', () => {
    expect(stageCanvasResolution(1)).toBe(1);
    expect(stageCanvasResolution(2)).toBe(1);
    expect(stageCanvasResolution(3)).toBe(1);
    expect(stageCanvasResolution(0)).toBe(1);
    expect(stageCanvasResolution(Number.NaN)).toBe(1);
  });
});

describe('camp frame cap', () => {
  it('limits camp and leaves fights at 60', () => {
    expect(CAMP_FPS_LIMIT).toBeLessThanOrEqual(30);
    expect(CAMP_FPS_LIMIT).toBeGreaterThanOrEqual(20);
    expect(FIGHT_FPS_LIMIT).toBe(60);
    expect(CAMP_FPS_LIMIT).toBeLessThan(FIGHT_FPS_LIMIT);
  });

  it('lets two 60Hz frames clear the camp cap and one frame clear a fight', () => {
    const camp = frameLimitPeriod(CAMP_FPS_LIMIT);
    const fight = frameLimitPeriod(FIGHT_FPS_LIMIT);
    const frame = 1000 / 60;
    expect(frame).toBeLessThan(camp);
    expect(frame * 2).toBeGreaterThanOrEqual(camp);
    expect(frame).toBeGreaterThanOrEqual(fight);
  });
});

describe('sprite fallback', () => {
  it('never paints a placeholder under a backdrop key or a key that already has art', () => {
    expect(shouldPaintSpriteFallback('bg-clan', false)).toBe(false);
    expect(shouldPaintSpriteFallback('bg-ember-wide', false)).toBe(false);
    expect(shouldPaintSpriteFallback('enemy-ember-imp', true)).toBe(false);
    expect(shouldPaintSpriteFallback('hero-warrior', true)).toBe(false);
    expect(shouldPaintSpriteFallback('enemy-ember-imp', false)).toBe(true);
    expect(shouldPaintSpriteFallback('', false)).toBe(false);
  });
});

describe('mirror size', () => {
  it('shrinks the 2560×720 plate on a 390×286 phone stage', () => {
    const size = mirrorCanvasSize(390, 286);
    expect(size.w).toBeLessThan(BG_SRC_W * 2);
    expect(size.h).toBeLessThan(BG_SRC_H);
    expect(size.w * size.h).toBeLessThan((BG_SRC_W * 2 * BG_SRC_H) / 3);
    expect(size.density).toBeGreaterThan(0.35);
    expect(size.density).toBeLessThan(1);
  });

  it('does not upscale past the source when the stage is large', () => {
    const size = mirrorCanvasSize(2000, 1200);
    expect(size.w).toBe(BG_SRC_W * 2);
    expect(size.h).toBe(BG_SRC_H);
    expect(size.density).toBe(1);
  });

  it('ignores a one-pixel stage jitter', () => {
    const a = mirrorCanvasSize(390, 286);
    const b = mirrorCanvasSize(391, 286);
    expect(mirrorNeedsRebuild(undefined, a)).toBe(true);
    expect(mirrorNeedsRebuild(a, b)).toBe(false);
    expect(mirrorNeedsRebuild(a, mirrorCanvasSize(390, 400))).toBe(true);
  });
});

describe('texture plan', () => {
  it('boots camp with one backdrop, the hero, and the camp prop', () => {
    const p = plan();
    expect(p.boot).toEqual(['bg-ember', 'hero-warrior', 'camp']);
    expect(p.boot.some((key) => key.startsWith('enemy-') || key.startsWith('boss-'))).toBe(false);
    expect(p.boot.some((key) => key.startsWith('skill-'))).toBe(false);
  });

  it('keeps at most the visible plate and one lookahead backdrop', () => {
    const camp = plan();
    expect(backdropKeysInPlan(camp)).toEqual(['bg-ember', 'bg-clan']);
    const midAct = plan({
      mode: 'stage',
      inBattle: true,
      currentStage: 1,
      enemyIds: ['ember-imp', 'cinder-brute', 'hollow-king'],
    });
    expect(backdropKeysInPlan(midAct)).toEqual(['bg-ember', 'bg-clan']);
    const actEdge = plan({
      mode: 'stage',
      inBattle: true,
      currentStage: 4,
      enemyIds: ['ember-imp', 'cinder-brute', 'hollow-king'],
    });
    expect(backdropKeysInPlan(actEdge)).toEqual(['bg-ember', 'bg-cavern']);
    expect(actEdge.soon).toContain('enemy-goat-demon');
    expect(actEdge.soon).toContain('boss-deep-warden');
  });

  it('loads the current act roster on demand and not the whole bestiary', () => {
    const p = plan();
    const keys = new Set([...p.boot, ...p.now, ...p.soon]);
    const foes = [...keys].filter((key) => key.startsWith('enemy-') || key.startsWith('boss-'));
    expect(foes).toContain('enemy-ember-imp');
    expect(foes).toContain('boss-hollow-king');
    expect(foes).not.toContain('enemy-frost-wisp');
    expect(foes.length).toBeLessThan(12);
    expect(keys.has('skill-cleave')).toBe(true);
    expect(keys.has('skill-meteor')).toBe(false);
  });

  it('includes every hero so clan 4v4 does not pop in', () => {
    const p = plan();
    for (const cls of ['warrior', 'mage', 'ranger', 'rogue'] as const) {
      expect([...p.now, ...p.soon]).toContain(`hero-${cls}`);
    }
  });

  it('warms nightscar sprites only once raid is reachable', () => {
    const early = plan({ prefetchRaid: false });
    expect([...early.now, ...early.soon]).not.toContain('boss-daggah-hungering');
    const ready = plan({ prefetchRaid: true });
    expect([...ready.now, ...ready.soon]).toContain('boss-daggah-hungering');
    expect([...ready.now, ...ready.soon]).toContain('enemy-nightscar-shade');
  });

  it('puts the fighters and the clan plate in the 4v4 plan', () => {
    const classes: HeroClass[] = ['Warrior', 'Mage', 'Ranger', 'Rogue'];
    const p = plan({
      mode: 'pvp',
      bg: 'clan',
      inBattle: true,
      heroClasses: classes,
    });
    expect(p.now).toContain('bg-clan');
    for (const cls of classes) expect(p.now).toContain(`hero-${cls.toLowerCase()}`);
    expect(backdropKeysInPlan(p)).toEqual(['bg-clan']);
  });
});
