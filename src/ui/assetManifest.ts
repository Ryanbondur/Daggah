/**
 * Every image URL the UI and Phaser stage can request.
 * Static asset() string literals are collected separately by the audit test;
 * this list is the dynamic keys (class, skill, enemy, gear pack, cape, banner).
 */
import { ARMOR_SLOTS, ARMOR_TYPES, CLASS_ARMOR_PACKS, armorIconPath } from '../data/armor';
import { CAPES } from '../data/capes';
import type { CapeId, IconPack } from '../data/types';
import { HERO_CLASSES } from '../data/types';
import { WEAPON_TYPES, CLASS_WEAPON_PACKS, weaponIconPath } from '../data/weapons';
import { clanBannerAssetPath } from '../game/clanCosmetics';
import { ENEMY_SPRITES, SKILL_IDS, asset, heroSprite, itemIcon, navIcon, skillIcon } from './assets';

const ICON_PACKS: IconPack[] = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k'];
const JEWELRY = ['amulet', 'medal', 'ring'] as const;
const NAV = ['camp', 'skill', 'adventure', 'town', 'clan', 'crystal', 'key', 'gold'] as const;

/** Strip `BASE/assets/` so the path is relative to `public/assets` (or `src/assets`). */
export function assetRelFromUrl(url: string): string {
  const clean = url.split('?')[0] ?? url;
  const marker = 'assets/';
  const i = clean.indexOf(marker);
  if (i === -1) throw new Error(`not an asset url: ${url}`);
  return clean.slice(i + marker.length);
}

/** Relative paths under `assets/` for every generated image key. */
export function referencedAssetRels(): string[] {
  const rels = new Set<string>();
  const add = (url: string) => rels.add(assetRelFromUrl(url));

  for (const heroClass of HERO_CLASSES) add(heroSprite(heroClass));
  for (const id of SKILL_IDS) add(skillIcon(id));
  for (const name of NAV) add(navIcon(name));
  for (const key of ENEMY_SPRITES) add(asset(`sprites/${key}.webp`));
  add(asset('sprites/camp-tent-fire.webp'));

  for (const type of ARMOR_TYPES) {
    const packs = type === 'plate' ? ICON_PACKS : CLASS_ARMOR_PACKS[type];
    for (const pack of packs) {
      for (const slot of ARMOR_SLOTS) {
        add(asset(armorIconPath({ name: '', slot, armorType: type, icon: pack })));
      }
    }
  }
  for (const type of WEAPON_TYPES) {
    const packs = type === 'melee' ? ICON_PACKS : CLASS_WEAPON_PACKS[type];
    for (const pack of packs) {
      add(asset(weaponIconPath({ name: '', weaponType: type, icon: pack })));
    }
  }
  for (const pack of ICON_PACKS) {
    for (const slot of JEWELRY) add(itemIcon({ slot, icon: pack }));
  }
  for (const id of Object.keys(CAPES) as CapeId[]) {
    add(itemIcon({ slot: 'cape', capeId: id, icon: CAPES[id].icon }));
  }
  add(asset(clanBannerAssetPath(true)));
  add(asset(clanBannerAssetPath(false)));

  return [...rels];
}
