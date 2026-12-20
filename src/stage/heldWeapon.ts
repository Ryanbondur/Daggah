import type { HeroClass, IconPack, Item, WeaponType } from '../data/types';
import { CLASS_WEAPON_PACKS, MELEE_ART, resolveWeaponType, weaponIconPath } from '../data/weapons';
import { HERO_SPRITE_SIZE } from '../ui/portrait';

const ICON_PACKS: IconPack[] = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k'];

/** True when this type+pack has its own file, not the inventory fallback pack. */
export function weaponHasDedicatedArt(type: WeaponType, pack: IconPack): boolean {
  if (type === 'melee') return !!MELEE_ART[pack];
  return CLASS_WEAPON_PACKS[type].includes(pack);
}

/**
 * Packs with no dedicated weapon file. The gear slot still shows fallback art;
 * the character keeps the class default weapon for these.
 */
export function weaponsMissingDedicatedArt(): { type: WeaponType; pack: IconPack }[] {
  const missing: { type: WeaponType; pack: IconPack }[] = [];
  const types: WeaponType[] = ['melee', 'staff', 'bow', 'dagger'];
  for (const type of types) {
    for (const pack of ICON_PACKS) {
      if (!weaponHasDedicatedArt(type, pack)) missing.push({ type, pack });
    }
  }
  return missing;
}

export interface HeldWeaponArt {
  rel: string;
  type: WeaponType;
  pack: IconPack;
}

/**
 * Art to paint on the model. Null means keep the class sprite's baked weapon:
 * empty slot, unknown pack, or no dedicated file for this weapon.
 */
export function heldWeaponArt(
  item: Pick<Item, 'slot' | 'name' | 'weaponType' | 'icon'> | undefined,
): HeldWeaponArt | null {
  if (!item || item.slot !== 'weapon') return null;
  const pack = item.icon;
  if (!ICON_PACKS.includes(pack)) return null;
  const type = resolveWeaponType(item);
  if (!weaponHasDedicatedArt(type, pack)) return null;
  return { rel: weaponIconPath(item), type, pack };
}

export function weaponTextureKey(rel: string): string {
  return `wpn-${rel.replace(/[^a-z0-9]+/gi, '-')}`;
}

export function heldWeaponTextureKey(heroClass: HeroClass, rel: string): string {
  return `held-${heroClass.toLowerCase()}-${rel.replace(/[^a-z0-9]+/gi, '-')}`;
}

export function heldWeaponHeroClass(textureKey: string): HeroClass | null {
  const m = /^held-(warrior|mage|ranger|rogue)-/.exec(textureKey);
  if (!m) return null;
  const cls = m[1]!;
  return (cls.charAt(0).toUpperCase() + cls.slice(1)) as HeroClass;
}

/** Extra canvas around the sprite so an oversized held weapon is not clipped. */
export const HELD_WEAPON_PAD = 28;

export interface HoldPose {
  /** Grip point as a fraction of the hero sprite. */
  x: number;
  y: number;
  /** Radians, canvas space. */
  rot: number;
  /** Drawn icon size as a fraction of sprite height. Icons include transparent padding. */
  scale: number;
}

/**
 * Hold poses sit the weapon outside the torso so the silhouette stays readable
 * at phone size, matching Lootfiend's paperdoll clarity without copying art.
 */
export const HOLD_POSE: Record<HeroClass, HoldPose> = {
  Warrior: { x: 0.42, y: 0.56, rot: -0.15, scale: 0.76 },
  Mage: { x: 0.36, y: 0.54, rot: 0.0, scale: 0.9 },
  Ranger: { x: 0.7, y: 0.5, rot: 0.02, scale: 0.96 },
  Rogue: { x: 0.54, y: 0.78, rot: -0.08, scale: 0.56 },
};

/** Hand boxes stamped back over the weapon so the grip reads as held. Fractions of the sprite. */
export const HOLD_HANDS: Record<HeroClass, ReadonlyArray<readonly [number, number, number, number]>> = {
  Warrior: [[0.32, 0.5, 0.46, 0.66]],
  Mage: [[0.22, 0.48, 0.36, 0.62]],
  Ranger: [
    [0.66, 0.46, 0.8, 0.6],
    [0.38, 0.38, 0.52, 0.52],
  ],
  Rogue: [
    [0.74, 0.5, 0.88, 0.66],
    [0.3, 0.62, 0.44, 0.78],
  ],
};

/** Polygons covering the baked-in class weapon, as fractions of the hero sprite. */
export const DEFAULT_WEAPON_ERASE: Record<HeroClass, ReadonlyArray<ReadonlyArray<readonly [number, number]>>> = {
  Warrior: [
    [
      [0.0, 0.0],
      [0.48, 0.0],
      [0.5, 0.28],
      [0.44, 0.44],
      [0.3, 0.58],
      [0.06, 0.62],
      [0.0, 0.54],
    ],
  ],
  Mage: [
    [
      [0.0, 0.0],
      [0.36, 0.0],
      [0.36, 0.42],
      [0.32, 0.62],
      [0.28, 0.9],
      [0.0, 0.92],
    ],
  ],
  Ranger: [
    [
      [0.46, 0.0],
      [1.0, 0.0],
      [1.0, 0.92],
      [0.5, 0.92],
      [0.48, 0.55],
      [0.62, 0.42],
      [0.5, 0.28],
    ],
    [
      [0.4, 0.4],
      [1.0, 0.4],
      [1.0, 0.56],
      [0.4, 0.56],
    ],
  ],
  Rogue: [
    [
      [0.72, 0.28],
      [1.0, 0.28],
      [1.0, 0.68],
      [0.74, 0.68],
    ],
    [
      [0.26, 0.6],
      [0.66, 0.6],
      [0.66, 0.98],
      [0.26, 0.98],
    ],
  ],
};

export function heldWeaponCanvasSize(heroClass: HeroClass): { w: number; h: number; pad: number } {
  const { w, h } = HERO_SPRITE_SIZE[heroClass];
  const pad = HELD_WEAPON_PAD;
  return { w: w + pad * 2, h: h + pad * 2, pad };
}

type DrawImage = CanvasImageSource;

function erasePolygons(
  ctx: CanvasRenderingContext2D,
  heroClass: HeroClass,
  pad: number,
  spriteW: number,
  spriteH: number,
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000';
  for (const poly of DEFAULT_WEAPON_ERASE[heroClass]) {
    ctx.beginPath();
    poly.forEach(([x, y], i) => {
      const px = pad + x * spriteW;
      const py = pad + y * spriteH;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** Paint the class body with the baked weapon removed and `weapon` held in the class pose. */
export function paintHeldWeapon(
  ctx: CanvasRenderingContext2D,
  heroClass: HeroClass,
  hero: DrawImage,
  weapon: DrawImage,
): void {
  const { w: spriteW, h: spriteH } = HERO_SPRITE_SIZE[heroClass];
  const { w, h, pad } = heldWeaponCanvasSize(heroClass);
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(hero, pad, pad, spriteW, spriteH);
  erasePolygons(ctx, heroClass, pad, spriteW, spriteH);

  const body = ctx.canvas.ownerDocument.createElement('canvas');
  body.width = ctx.canvas.width;
  body.height = ctx.canvas.height;
  const bodyCtx = body.getContext('2d');
  bodyCtx?.drawImage(ctx.canvas, 0, 0);

  const pose = HOLD_POSE[heroClass];
  const size = pose.scale * spriteH;
  ctx.save();
  ctx.translate(pad + pose.x * spriteW, pad + pose.y * spriteH);
  ctx.rotate(pose.rot);
  ctx.drawImage(weapon, -size / 2, -size / 2, size, size);
  ctx.restore();

  // Put the gripping hands back on top of the new weapon.
  if (bodyCtx) {
    for (const [x0, y0, x1, y1] of HOLD_HANDS[heroClass]) {
      const sx = pad + x0 * spriteW;
      const sy = pad + y0 * spriteH;
      const sw = (x1 - x0) * spriteW;
      const sh = (y1 - y0) * spriteH;
      ctx.drawImage(body, sx, sy, sw, sh, sx, sy, sw, sh);
    }
  }
}

/** Phaser origin Y so the hero's feet stay on the ground line after padding. */
export function heldWeaponOriginY(heroClass: HeroClass, spriteFootPad: number): number {
  const { h, pad } = heldWeaponCanvasSize(heroClass);
  const spriteH = HERO_SPRITE_SIZE[heroClass].h;
  const feetFromTop = pad + spriteH * (1 - spriteFootPad);
  return feetFromTop / h;
}

/** Scale a body display height up so the padded composite keeps the same body size. */
export function heldWeaponDisplayHeight(heroClass: HeroClass, bodyH: number): number {
  const { h } = heldWeaponCanvasSize(heroClass);
  const spriteH = HERO_SPRITE_SIZE[heroClass].h;
  return bodyH * (h / spriteH);
}
