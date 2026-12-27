import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { starterGear } from '../data/gear';
import { HERO_CLASSES } from '../data/types';
import { CLASS_WEAPON_TYPE } from '../data/weapons';
import {
  HOLD_POSE,
  heldWeaponArt,
  heldWeaponCanvasSize,
  heldWeaponHeroClass,
  heldWeaponTextureKey,
  weaponHasDedicatedArt,
  weaponTextureKey,
  weaponsMissingDedicatedArt,
} from './heldWeapon';

const PUBLIC = resolve(__dirname, '../../public/assets');

describe('held weapon art', () => {
  it('uses dedicated art for every class starter', () => {
    for (const heroClass of HERO_CLASSES) {
      const art = heldWeaponArt(starterGear(heroClass).weapon);
      expect(art, heroClass).toBeTruthy();
      expect(art!.type).toBe(CLASS_WEAPON_TYPE[heroClass]);
      expect(existsSync(resolve(PUBLIC, art!.rel)), art!.rel).toBe(true);
    }
  });

  it('keeps the class default when the pack has no dedicated file', () => {
    expect(weaponHasDedicatedArt('melee', 'd')).toBe(false);
    expect(weaponHasDedicatedArt('staff', 'b')).toBe(false);
    expect(weaponHasDedicatedArt('bow', 'd')).toBe(false);
    expect(weaponHasDedicatedArt('dagger', 'e')).toBe(false);
    expect(
      heldWeaponArt({
        slot: 'weapon',
        name: 'Ashen Codex Staff',
        weaponType: 'melee',
        icon: 'd',
      }),
    ).toBeNull();
  });

  it('returns null for an empty weapon slot', () => {
    expect(heldWeaponArt(undefined)).toBeNull();
  });

  it('lists every type+pack that has no dedicated file', () => {
    const missing = weaponsMissingDedicatedArt();
    expect(missing).toEqual(
      expect.arrayContaining([
        { type: 'melee', pack: 'd' },
        { type: 'melee', pack: 'e' },
        { type: 'melee', pack: 'g' },
        { type: 'staff', pack: 'b' },
        { type: 'bow', pack: 'b' },
        { type: 'dagger', pack: 'b' },
      ]),
    );
    for (const row of missing) {
      expect(weaponHasDedicatedArt(row.type, row.pack)).toBe(false);
    }
    expect(weaponHasDedicatedArt('melee', 'a')).toBe(true);
    expect(weaponHasDedicatedArt('staff', 'd')).toBe(true);
    expect(weaponHasDedicatedArt('bow', 'e')).toBe(true);
    expect(weaponHasDedicatedArt('dagger', 'g')).toBe(true);
  });

  it('builds a stable texture key per class and art path', () => {
    const key = heldWeaponTextureKey('Warrior', 'icons/gear-c/weapon.webp');
    expect(key).toBe('held-warrior-icons-gear-c-weapon-webp');
    expect(heldWeaponHeroClass(key)).toBe('Warrior');
    expect(heldWeaponHeroClass('hero-warrior')).toBeNull();
    expect(weaponTextureKey('icons/weapons/staff/d.webp')).toBe('wpn-icons-weapons-staff-d-webp');
  });

  it('pads the composite so a large held weapon can sit outside the body', () => {
    for (const heroClass of HERO_CLASSES) {
      const size = heldWeaponCanvasSize(heroClass);
      expect(size.pad).toBeGreaterThan(0);
      expect(size.w).toBeGreaterThan(size.pad * 2);
      expect(HOLD_POSE[heroClass].scale).toBeGreaterThan(0.5);
    }
  });
});
