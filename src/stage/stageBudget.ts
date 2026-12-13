import { ACTS, ENEMIES, getAct, type BackgroundId } from '../data/acts';
import { HERO_CLASSES, type HeroClass } from '../data/types';
import { PLAYABLE_STAGES, stageToActStage } from '../game/state';

/**
 * Stage art budget.
 *
 * The boot preload is the camp plate, the player's hero, and the camp prop.
 * Everything else is requested when the view needs it, with one backdrop of
 * lookahead so a stage advance does not flash empty. At most two backdrop
 * sources are in the plan: the one on screen and that single lookahead.
 */

/** Where the backdrop's floor edge sits on the stage. Matches the previous layout. */
export const BG_FLOOR_ANCHOR = 0.86;
/** Floor line inside the authored 1280×720 plates. */
export const BG_GROUND_LINE = 0.765;
export const BG_SRC_W = 1280;
export const BG_SRC_H = 720;

/** Camp render cap. Fights stay at the display refresh. */
export const CAMP_FPS_LIMIT = 30;
export const FIGHT_FPS_LIMIT = 60;

/**
 * Milliseconds between game steps for a Phaser fps limit.
 * One millisecond under the nominal period. Phaser averages the frame delta,
 * and that average sits just under 1000/30, so a bare 30fps limit only steps
 * on every third 60Hz frame (about 20fps). The slack lets two real frames
 * clear the camp cap, and lets a 60Hz frame clear the fight cap.
 */
export function frameLimitPeriod(limit: number): number {
  return Math.max(1, 1000 / limit - 1);
}

/**
 * Canvas backing store, in device pixels per CSS pixel.
 * Phaser sizes the stage canvas to the CSS box. A phone at devicePixelRatio 2
 * or 3 must not multiply that box — fill would jump by 4× or 9×.
 */
export const CANVAS_RESOLUTION = 1;
export const MAX_DEVICE_PIXEL_RATIO = 1;

export const BACKDROP_FILE: Record<BackgroundId, string> = {
  cavern: 'bg/bg-deep-cavern.jpg',
  ember: 'bg/bg-ember-hollow.jpg',
  bone: 'bg/bg-bone-gallery.jpg',
  frost: 'bg/bg-frostvein.jpg',
  mire: 'bg/bg-witchmire.jpg',
  cinder: 'bg/bg-cinderreach.jpg',
  spire: 'bg/bg-ashen-spire.jpg',
  echo: 'bg/bg-echoing-dark.jpg',
  void: 'bg/bg-voidgate.jpg',
  nightscar: 'bg/bg-nightscar-depths.jpg',
  clan: 'bg/bg-clan-arena.jpg',
};

export function stageCanvasResolution(devicePixelRatio: number): number {
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.min(CANVAS_RESOLUTION, MAX_DEVICE_PIXEL_RATIO, dpr);
}

export function backdropTextureKey(id: BackgroundId): string {
  return `bg-${id}`;
}

export function heroTextureKey(heroClass: HeroClass): string {
  return `hero-${heroClass.toLowerCase()}`;
}

export function skillTextureKey(id: string): string {
  return `skill-${id}`;
}

/**
 * A failed load may install the 96px medallion for a sprite that has no
 * texture yet. It must not overwrite a real key, and it must not occupy a
 * backdrop key (that plate would be stretched across the stage).
 */
export function shouldPaintSpriteFallback(key: string, textureAlreadyExists: boolean): boolean {
  if (!key || key.startsWith('bg-') || key.endsWith('-wide')) return false;
  if (textureAlreadyExists) return false;
  return true;
}

export interface MirrorSize {
  w: number;
  h: number;
  /** Share of the 1280×720 plate kept in the mirror. 1 = full source. */
  density: number;
}

/**
 * Wide mirror sized to the stage instead of a full 2560×720 plate.
 * Density tracks how the plate is scaled onto the stage, so the floor line
 * and the scroll speed stay where they were. Never upscales past the source.
 */
export function mirrorCanvasSize(_stageW: number, stageH: number): MirrorSize {
  const h = Math.max(2, stageH);
  const screenScale = (BG_FLOOR_ANCHOR * h) / (BG_GROUND_LINE * BG_SRC_H);
  const density = Math.min(1, Math.max(0.35, screenScale));
  return {
    w: Math.max(2, Math.round(BG_SRC_W * 2 * density)),
    h: Math.max(2, Math.round(BG_SRC_H * density)),
    density,
  };
}

/** Ignore sub-pixel stage jitter so the mirror is not rebuilt every frame. */
export function mirrorNeedsRebuild(prev: MirrorSize | undefined, next: MirrorSize): boolean {
  if (!prev) return true;
  return Math.abs(prev.w - next.w) > 8 || Math.abs(prev.h - next.h) > 8;
}

export interface StageTexturePlanInput {
  heroClass: HeroClass;
  bg: BackgroundId;
  actId: number;
  loadout: readonly string[];
  mode: 'camp' | 'stage' | 'dungeon' | 'pvp';
  inBattle: boolean;
  currentStage: number;
  /** Enemy def ids for the active run. Empty in camp and clan 4v4. */
  enemyIds: readonly string[];
  heroClasses: readonly HeroClass[];
  /** Act 10 is cleared — clan raid can start, so warm those sprites. */
  prefetchRaid: boolean;
}

export interface StageTexturePlan {
  /** Blocking camp paint: one plate, the hero, the camp prop. */
  boot: string[];
  /** Must be resident for the current view. */
  now: string[];
  /** One-step lookahead. Not required to paint the current frame. */
  soon: string[];
}

function clampAct(id: number): number {
  if (!Number.isFinite(id) || id < 1) return 1;
  return Math.min(ACTS.length, Math.floor(id));
}

function uniq(keys: readonly (string | null | undefined)[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const key of keys) {
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

export function enemySpriteKey(defId: string): string | null {
  return ENEMIES[defId]?.sprite ?? null;
}

export function actSpriteKeys(actId: number): string[] {
  const act = getAct(clampAct(actId));
  return uniq([act.elite, act.boss, ...act.trash].map(enemySpriteKey));
}

/** Next act when the following stage leaves this one. Null inside an act. */
export function nextStageActId(currentStage: number): number | null {
  const next = currentStage + 1;
  if (next < 0 || next >= PLAYABLE_STAGES) return null;
  const cur = stageToActStage(Math.max(0, currentStage)).act;
  const nxt = stageToActStage(next).act;
  return nxt !== cur ? nxt : null;
}

function lookaheadBackdrop(input: StageTexturePlanInput): BackgroundId | null {
  // The next stage's plate wins the single lookahead slot, because a clear
  // swaps to it on the same frame. Otherwise keep the clan arena warm so
  // 4v4 and raid don't open on the previous plate.
  if (input.mode === 'stage' || input.mode === 'dungeon') {
    const next = nextStageActId(input.currentStage);
    if (next) {
      const id = getAct(next).bg;
      if (id !== input.bg) return id;
    }
  }
  if (input.bg !== 'clan') return 'clan';
  return null;
}

export function planStageTextures(input: StageTexturePlanInput): StageTexturePlan {
  const act = clampAct(input.actId);
  const boot = uniq([backdropTextureKey(input.bg), heroTextureKey(input.heroClass), 'camp']);
  const now = uniq([
    ...boot,
    ...input.heroClasses.map(heroTextureKey),
    ...(input.inBattle ? input.enemyIds.map(enemySpriteKey) : []),
    ...(input.inBattle ? input.loadout.map(skillTextureKey) : []),
  ]);
  const soonRaw: (string | null)[] = [
    ...HERO_CLASSES.map(heroTextureKey),
    ...input.loadout.map(skillTextureKey),
    ...actSpriteKeys(act),
  ];
  if (input.prefetchRaid) soonRaw.push(...actSpriteKeys(10));
  const look = lookaheadBackdrop(input);
  if (look) soonRaw.push(backdropTextureKey(look));
  if (input.mode === 'stage' || input.mode === 'dungeon') {
    const next = nextStageActId(input.currentStage);
    if (next) soonRaw.push(...actSpriteKeys(next));
  }
  const nowSet = new Set(now);
  const soon = uniq(soonRaw).filter((key) => !nowSet.has(key));
  return { boot, now, soon };
}

export function texturePlanKey(plan: StageTexturePlan): string {
  return `${plan.boot.join(',')}|${plan.now.join(',')}|${plan.soon.join(',')}`;
}

export function backdropKeysInPlan(plan: StageTexturePlan): string[] {
  return uniq([...plan.boot, ...plan.now, ...plan.soon].filter((key) => key.startsWith('bg-')));
}
