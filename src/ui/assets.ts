import type { HeroClass, Item, SkillId } from '../data/types';
import { armorIconPath, isArmorSlot } from '../data/armor';
import { weaponIconPath } from '../data/weapons';

const BASE = import.meta.env.BASE_URL;

export const asset = (path: string): string => `${BASE}assets/${path}`;

export const itemIcon = (
  item: Pick<Item, 'icon' | 'slot' | 'capeId'> & Partial<Pick<Item, 'name' | 'weaponType' | 'armorType'>>,
): string => {
  if (item.slot === 'cape' && item.capeId) {
    return asset(`icons/capes/${item.capeId}.webp`);
  }
  const icon = /^[a-k]$/.test(String(item.icon)) ? item.icon : 'a';
  if (item.slot === 'weapon') {
    return asset(weaponIconPath({ name: item.name ?? '', weaponType: item.weaponType, icon }));
  }
  if (isArmorSlot(item.slot)) {
    return asset(armorIconPath({ name: item.name ?? '', slot: item.slot, armorType: item.armorType, icon }));
  }
  return asset(`icons/gear-${icon}/${item.slot}.webp`);
};

export const skillIcon = (id: SkillId): string => asset(`icons/skills/${id}.webp`);

export const navIcon = (
  name: 'camp' | 'skill' | 'adventure' | 'town' | 'clan' | 'crystal' | 'key' | 'gold',
): string => (name === 'clan' ? asset('ui/clan-hall.webp') : asset(`icons/nav/${name}.webp`));

export const heroSprite = (heroClass: HeroClass): string =>
  asset(`sprites/hero-${heroClass.toLowerCase()}.webp`);

export const ENEMY_SPRITES = [
  'enemy-goat-demon',
  'enemy-skeleton',
  'enemy-ember-imp',
  'enemy-cinder-brute',
  'enemy-horned-overseer',
  'boss-hollow-king',
  'boss-deep-warden',
  'enemy-bone-soldier',
  'enemy-bone-archer',
  'enemy-ossuary-captain',
  'boss-ossuary-lord',
  'enemy-frost-wisp',
  'enemy-ice-hound',
  'enemy-rime-brute',
  'boss-rime-queen',
  'enemy-spore-tick',
  'enemy-mire-slug',
  'enemy-witchmire-hag',
  'boss-bog-hydra',
  'enemy-magma-scarab',
  'enemy-ash-walker',
  'enemy-cinder-knight',
  'boss-forge-colossus',
  'enemy-ash-bat',
  'enemy-slag-imp',
  'enemy-magma-knight',
  'boss-spire-tyrant',
  'enemy-echo-wisp',
  'enemy-crystal-mite',
  'enemy-crystal-golem',
  'boss-resonance-queen',
  'enemy-void-larva',
  'enemy-rift-shade',
  'enemy-gate-warden',
  'boss-void-herald',
  'enemy-nightscar-shade',
  'enemy-abyss-crawler',
  'enemy-nightscar-champion',
  'boss-daggah-hungering',
];

export const SKILL_IDS: SkillId[] = [
  'cleave',
  'whirlwind',
  'bladestorm',
  'war-banner',
  'bulwark',
  'shield-bash',
  'iron-skin',
  'rally',
  'executioners-guard',
  'breaker',
  'maul',
  'expose',
  'ruination',
  'firebolt',
  'flame-wave',
  'meteor',
  'combustion',
  'frostbite',
  'ice-lance',
  'frost-nova',
  'glacial-armor',
  'absolute-zero',
  'attune',
  'ley-bolt',
  'arc-burst',
  'singularity',
  'piercing-shot',
  'arrow-rain',
  'multishot',
  'storm-of-quills',
  'deadeye',
  'aimed-shot',
  'hunters-mark',
  'explosive-trap',
  'kill-shot',
  'snare',
  'caltrops',
  'pin',
  'killzone',
  'backstab',
  'garrote',
  'ambush',
  'death-mark',
  'shadow-veil',
  'shadowstep',
  'smoke-bomb',
  'flurry',
  'cloak-of-shadows',
  'poise',
  'jab',
  'eviscerate',
  'coup',
];
