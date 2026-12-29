export type StatKey =
  | 'atk'
  | 'def'
  | 'hp'
  | 'critRate'
  | 'critDmg'
  | 'skillPower'
  | 'haste'
  | 'energyRegen';

export type Stats = Record<StatKey, number>;

export const STAT_KEYS: StatKey[] = [
  'atk',
  'def',
  'hp',
  'critRate',
  'critDmg',
  'skillPower',
  'haste',
  'energyRegen',
];

/** Player-facing labels (MMO / LoL familiar). Keep in sync with gear combat readout. */
export const STAT_LABEL: Record<StatKey, string> = {
  atk: 'Attack',
  def: 'Defense',
  hp: 'Health',
  critRate: 'Crit Chance',
  critDmg: 'Crit Damage',
  skillPower: 'Ability Power',
  haste: 'Attack Speed',
  energyRegen: 'Energy Regen',
};

export const STAT_SUFFIX: Record<StatKey, string> = {
  atk: '',
  def: '',
  hp: '',
  critRate: '%',
  critDmg: '%',
  skillPower: '%',
  haste: '%',
  energyRegen: '/s',
};

/** One-line tips for tap / long-press on gear combat readout (and shared copy). */
export const STAT_HINT: Record<StatKey, string> = {
  atk: 'Attack damage for auto hits and skills.',
  def: 'Defense reduces damage you take.',
  hp: 'Maximum Health.',
  critRate: 'Chance for a critical hit.',
  critDmg: 'Bonus damage on critical hits.',
  skillPower: 'Ability Power boosts skill damage.',
  haste: 'Attack Speed shortens cast time between skills.',
  energyRegen: 'Energy regenerated each second.',
};

export function emptyStats(): Stats {
  return {
    atk: 0,
    def: 0,
    hp: 0,
    critRate: 0,
    critDmg: 0,
    skillPower: 0,
    haste: 0,
    energyRegen: 0,
  };
}

export type HeroClass = 'Warrior' | 'Mage' | 'Ranger' | 'Rogue';

export const HERO_CLASSES: HeroClass[] = ['Warrior', 'Mage', 'Ranger', 'Rogue'];

/**
 * Front → back class order for 4v4 / clan PvP lanes and lineup UI.
 * Warrior (tank) nearest the opposing team; Mage last (furthest back).
 * In-code name is Warrior (player-facing "Knight").
 */
export const PVP_LANE_ORDER: HeroClass[] = ['Warrior', 'Rogue', 'Ranger', 'Mage'];

export type SlotId =
  | 'weapon'
  | 'chest'
  | 'belt'
  | 'helmet'
  | 'gloves'
  | 'bracers'
  | 'shoulders'
  | 'boots'
  | 'amulet'
  | 'medal'
  | 'ring'
  | 'cape';

export type RarityId = 'common' | 'rare' | 'epic' | 'legendary';

export type SetId =
  | 'ember-raider'
  | 'cavern-cleaver'
  | 'cavern-bulwark'
  | 'gravemarch'
  | 'ashen-codex'
  | 'rime-circlet'
  | 'quillstorm'
  | 'deadeye'
  | 'cinderstride'
  | 'nightfang'
  | 'gloomveil'
  | 'cavern-sunder'
  | 'ley-codex'
  | 'trailmark'
  | 'crimson-ledger'
  | 'echoplate'
  | 'voidwoven'
  | 'nightscar-regalia'
  | 'voidscar-vestments'
  | 'eclipse-regalia'
  | 'clanforged';

/** Class-locked unique-effect cape IDs (not set pieces). */
export type CapeId =
  | 'bulwark-mantle'
  | 'bloodhowl-cape'
  | 'warlords-drape'
  | 'ashveil-cloak'
  | 'frostspire-cape'
  | 'arcane-loom'
  | 'quillwind-cape'
  | 'deadeye-shroud'
  | 'hawkflight-mantle'
  | 'nightstalker-cape'
  | 'shadowweave-cloak'
  | 'deathveil-drape'
  /** Clan 4v4 BiS capes (chest-only; never dungeon cape pool). */
  | 'oathscar-mantle'
  | 'aetherloom-veil'
  | 'skybreak-shroud'
  | 'umbracrown-drape';

export type IconPack = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h' | 'i' | 'j' | 'k';

/** Weapon family; decides icon art and base names. Warrior is `melee` (axe/mace/sword/hammer). */
export type WeaponType = 'melee' | 'staff' | 'bow' | 'dagger';

/** Slots that wear class armor (everything except weapon, jewelry and cape). */
export type ArmorSlotId = 'chest' | 'helmet' | 'shoulders' | 'belt' | 'gloves' | 'bracers' | 'boots';

/**
 * Armor family; decides icon art and base names. Warrior is `plate`, Mage `cloth`; Ranger and
 * Rogue are both leather but have visually distinct art (hooded hunter vs fitted, strapped).
 */
export type ArmorType = 'plate' | 'cloth' | 'ranger-leather' | 'rogue-leather';

export interface Item {
  id: string;
  slot: SlotId;
  rarity: RarityId;
  gearLevel: number;
  name: string;
  setId?: SetId;
  /** Present on cape-slot items; mutually exclusive with setId. */
  capeId?: CapeId;
  /** Weapon-slot only. Absent on legacy items; see `resolveWeaponType`. */
  weaponType?: WeaponType;
  /** Armor-slot only (chest/helmet/shoulders/belt/gloves/bracers/boots). Absent on legacy items. */
  armorType?: ArmorType;
  icon: IconPack;
  stats: Partial<Stats>;
  /** Clan 4v4 chest: Rare/Epic set piece received a bonus substat. */
  warforged?: boolean;
}

export type SkillId =
  // Warrior
  | 'cleave'
  | 'whirlwind'
  | 'bladestorm'
  | 'war-banner'
  | 'bulwark'
  | 'shield-bash'
  | 'iron-skin'
  | 'rally'
  | 'executioners-guard'
  | 'breaker'
  | 'maul'
  | 'expose'
  | 'ruination'
  // Mage
  | 'firebolt'
  | 'flame-wave'
  | 'meteor'
  | 'combustion'
  | 'frostbite'
  | 'ice-lance'
  | 'frost-nova'
  | 'glacial-armor'
  | 'absolute-zero'
  | 'attune'
  | 'ley-bolt'
  | 'arc-burst'
  | 'singularity'
  // Ranger
  | 'piercing-shot'
  | 'arrow-rain'
  | 'multishot'
  | 'storm-of-quills'
  | 'deadeye'
  | 'aimed-shot'
  | 'hunters-mark'
  | 'explosive-trap'
  | 'kill-shot'
  | 'scent'
  | 'bait'
  | 'spring'
  | 'wildhunt'
  // Rogue
  | 'backstab'
  | 'garrote'
  | 'ambush'
  | 'death-mark'
  | 'shadow-veil'
  | 'shadowstep'
  | 'smoke-bomb'
  | 'flurry'
  | 'cloak-of-shadows'
  | 'poise'
  | 'jab'
  | 'eviscerate'
  | 'coup';

export type PlaystyleId =
  | 'bladestorm'
  | 'ironclad'
  | 'sunder'
  | 'inferno'
  | 'frostbind'
  | 'leyline'
  | 'volley'
  | 'marksmanship'
  | 'wildhunt'
  | 'assassination'
  | 'shadowdance'
  | 'vendetta';
