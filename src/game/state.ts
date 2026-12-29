import { CAPES } from '../data/capes';
import type { Gear } from '../data/gear';
import { cpFromStats, SETS, SLOTS, starterGear } from '../data/gear';
import { isArmorSlot, isArmorType, migrateLegacyArmor } from '../data/armor';
import { isWeaponType, migrateLegacyWeapon } from '../data/weapons';
import { BAR_SIZE, DEFAULT_LOADOUT, migrateSkillId, skillsForClass } from '../data/skills';
import { defaultTutorial, TUTORIAL_STEPS, type TutorialState } from '../data/tutorial';
import { APP_CONTENT_VERSION } from '../data/whatsNew';
import type { CapeId, HeroClass, IconPack, Item, RarityId, SetId, SkillId, SlotId, Stats } from '../data/types';
import { emptyStats, HERO_CLASSES, STAT_KEYS } from '../data/types';
import { sanitizeDomId, sanitizePlainText } from '../util/text';
import type { ClanData, SeasonData } from './clan';
import {
  SEASON_WIN_DAY_CAP,
  defaultSeason,
  normalizeClanMember,
  sanitizeClanCode,
  sanitizeClanName,
} from './clan';
import type { LivingAiWorld } from './livingAiClans';
import {
  ledgerFromLegacyWorld,
  normalizeLivingAiLedger,
  projectLedger,
  type LivingAiLedger,
} from './livingAiLedger';
import { normalizeNonNegInt } from './ascended';
import {
  defaultClanCosmetics,
  sanitizeClanCosmetics,
  type ClanCosmeticState,
} from './clanCosmetics';
import { defaultSeasonLegacy, sanitizeSeasonLegacy, type SeasonLegacy } from './seasonCeremony';
import { clanRaidWeekKey } from './clanRaid';
import { normalizeNightscarPity } from './nightscarPity';
import type { GearPreset } from './gearPresets';
import { sanitizeGearPresets } from './gearPresets';
import type { DailyQuestSave } from '../data/quests';
import { dailyQuestsForDay, normalizeDailyQuestSave } from '../data/quests';
import type { DailyShopSave } from './shop';
import { defaultDailyShop, normalizeDailyShop } from './shop';
/**
 * Stable localStorage key (not versioned).
 * Version bumps used to orphan progress on republish when migration missed a key;
 * schema version lives inside the JSON (`SaveData.version`) instead.
 */
export const SAVE_KEY = 'daggah.save';
/** Older keys still read + migrated on load. */
export const LEGACY_SAVE_KEYS = ['daggah.save.v3', 'daggah.save.v2', 'daggah.save.v1'] as const;
export const SAVE_BACKUP_KEY = 'daggah.save.bak';
/** v4: collapsed legacy `legs` + `boots` into a single Boots slot. */
export const SAVE_VERSION = 4;
/** Pre-v4 footwear slot that maps onto `boots`. */
export const LEGACY_LEGS_SLOT = 'legs';
export const BAG_CAP = 24;
export const KEY_CAP = 8;
export const KEY_REGEN_MS = 30 * 60 * 1000;
/** Crystal buy-in per dungeon key (act-scaled total = keys × this). */
export const DUNGEON_CRYSTAL_COST_PER_KEY = 50;
/**
 * Crystal key buys per calendar day. Regen stays 1 / 30 min (cap 8).
 * Four buys is one extra Nightscar run — a catch-up, not a second clock.
 */
export const CRYSTAL_KEY_DAY_CAP = 4;
/** @deprecated Prefer `dungeonCrystalCost(actId)`. Early-act (1 key) crystal buy-in. */
export const DUNGEON_CRYSTAL_COST = DUNGEON_CRYSTAL_COST_PER_KEY;

/**
 * Dungeon Key entry cost by act tier (Enter and Sweep).
 * Acts 1–3: 1 · 4–6: 2 · 7–9: 3 · Nightscar Apex (10): 4.
 */
export function dungeonKeyCost(actId: number): number {
  if (actId <= 3) return 1;
  if (actId <= 6) return 2;
  if (actId <= 9) return 3;
  return 4;
}

/** Crystal buy-in if the player is out of keys (same tier scaling). */
export function dungeonCrystalCost(actId: number): number {
  return dungeonKeyCost(actId) * DUNGEON_CRYSTAL_COST_PER_KEY;
}

/** Adventure Enter/Sweep button label. */
export function formatDungeonKeyCost(keys: number): string {
  return keys === 1 ? '1 Key' : `${keys} Keys`;
}

/** Full clears of a dungeon required before Sweep unlocks. */
export const SWEEP_UNLOCK_CLEARS = 5;

/** Ms until the next dungeon key regenerates; 0 when already at cap. */
export function msUntilNextKey(keys: number, keysAt: number, now: number): number {
  if (keys >= KEY_CAP) return 0;
  return Math.max(0, KEY_REGEN_MS - (now - keysAt));
}

/** Adventure HUD label: "next key in Xm" or "full" at cap. */
export function formatKeyRegenLabel(keys: number, remainingMs: number): string {
  if (keys >= KEY_CAP) return 'full';
  const minutes = Math.max(1, Math.ceil(remainingMs / 60_000));
  return `next key in ${minutes}m`;
}
export const STAGES_PER_ACT = 5;
export const PLAYABLE_STAGES = 50;
/**
 * AUTO skill-cast unlocks after Act 1 is cleared.
 * No earlier unlock existed in data, so the cutoff is the start of the game
 * through Act 1 (`stagesCleared < STAGES_PER_ACT`).
 */
export const AUTO_CAST_UNLOCK_CLEARS = STAGES_PER_ACT;

/** True once AUTO may be turned on (Act 1 cleared). */
export function autoCastUnlocked(stagesCleared: number): boolean {
  return stagesCleared >= AUTO_CAST_UNLOCK_CLEARS;
}

export interface Settings {
  autoSalvageReplaced: boolean;
  autoSalvageWorse: boolean;
  /**
   * Auto-salvage loot at or below this rarity (inclusive).
   * `null` = off (only `autoSalvageWorse` / bag-full rules apply).
   */
  autoSalvageRarityMax: RarityId | null;
  /** Persist mute for combat SFX. */
  muted: boolean;
  speed: number;
  /**
   * Condensed Camp / Adventure / Clan menus (Arsenal hub, act accordion, Hall|Services).
   * Default ON — turn off in Settings to restore the legacy menu layout without a code revert.
   */
  simplifiedMenus: boolean;
  /**
   * Phone landscape reflow (side-by-side stage|menus when short + landscape).
   * Default ON — turn off in Settings to keep the portrait 9:16 column in landscape.
   */
  landscapePhoneUi: boolean;
  /**
   * Foreground farm: chain the stage you just cleared.
   * Off (default): a clear waits at camp with the next stage selected.
   * Offline catch-up ignores this and keeps advancing.
   */
  repeatStage: boolean;
  /**
   * Skip the Dungeon chest reveal and go straight to Spoils.
   * Quiet / AFK catch-up always skips the reveal regardless of this flag.
   */
  skipLootReveal: boolean;
  /**
   * Optional vibration on chest reel ticks / Legendary land (default off).
   */
  haptics: boolean;
  /**
   * Auto-cast equipped skills in combat (default ON).
   * Off: skills wait for a tap on the HUD skill bar; basic swings still auto.
   */
  autoCast: boolean;
}

export interface SaveData {
  version: number;
  heroClass: HeroClass;
  /** False until the player picks a class on a new save / season. */
  classPicked: boolean;
  level: number;
  xp: number;
  gear: Gear;
  bag: Item[];
  pending: Item[];
  crystals: number;
  dust: number;
  gold: number;
  keys: number;
  keysAt: number;
  /** Number of normal stages cleared (0..PLAYABLE_STAGES). */
  stagesCleared: number;
  /** Currently selected stage index (0-based: act 1 stage 1 = 0). */
  currentStage: number;
  /** Next node to play in the current stage (progress kept after retreat/defeat). */
  nodeProgress: number;
  dungeons: Record<string, { cleared: boolean; clears: number }>;
  loadout: SkillId[];
  primary: SkillId | null;
  seenSkills: SkillId[];
  questIndex: number;
  salvageCount: number;
  settings: Settings;
  createdAt: number;
  /** Clan PvP currency. */
  clanTokens: number;
  clanTokensEarnedToday: number;
  clanTokensDayKey: string;
  clanWins: number;
  clanLosses: number;
  /** Season wins that have counted toward score (daily cap applied). */
  clanScoreWins: number;
  clanScoreWinsToday: number;
  clanScoreWinsDayKey: string;
  /** Crystal dungeon-key purchases on crystalKeysDayKey. */
  crystalKeysBoughtToday: number;
  crystalKeysDayKey: string;
  /** Calendar day the Clan Armorer sale was used. Empty = not bought today. */
  clanArmorerBoughtDayKey: string;
  /** ISO week for the pre-Act-10 weekly clan goal. */
  clanWeeklyWeekKey: string;
  clanWeeklyWins: number;
  clanWeeklyClaimed: boolean;
  /** Calendar day key when the free challenge-up was spent (empty = unused). */
  clanChallengeUpDayKey: string;
  /** Unlocks Nightscar-exclusive Clan Armorer legendaries after a Nightscar match. */
  clanNightscarUnlocked: boolean;
  /**
   * Soft MMR within Nightscar bracket (team-scale). 0 = uninitialized → seed from team CP.
   * Compresses BiS vs fresh Nightscar matchups; Scout/Veteran ignore it.
   */
  clanNightscarMmr: number;
  /** Clan 4v4 scored-win chests granted today (cap shares SEASON_WIN_DAY_CAP). */
  clanChestsToday: number;
  clanChestDayKey: string;
  /** Dry Clan chest opens toward BiS cape soft pity (resets on drop / season). */
  clanCapePity: number;
  /** Recent live matchIds that already claimed a Clan chest (dedupe). */
  clanChestClaimIds: string[];
  /** Gold-bought Clan chests today (Raid duel shop; separate from 4v4 8/day). */
  shopClanChestsToday: number;
  shopClanChestDayKey: string;
  /** Raid duel matches completed today. */
  raidDuelMatchesToday: number;
  /** System gold earned from Raid duel wins today. */
  raidDuelSystemGoldToday: number;
  raidDuelDayKey: string;
  /**
   * Server wallet gold sequence mirrored into the save blob.
   * Cloud PUT merges gold/day caps when this lags raid_duel_wallet.gold_seq.
   */
  raidGoldSeq: number;
  clan: ClanData | null;
  /**
   * Stable id for this save's human in shared clan halls.
   * Empty until first create/join; then persisted across sessions.
   */
  clanHumanId: string;
  /**
   * Seeded AI clans that fight off-screen and appear on the local season board.
   * Runtime only. {@link writeSave} stores {@link livingAiLedger} instead of this blob.
   */
  livingAiWorld: LivingAiWorld | null;
  /**
   * Seed + played fight record for the living-AI world.
   * Null until the world is minted or an older blob is migrated.
   */
  livingAiLedger: LivingAiLedger | null;
  season: SeasonData;
  /** First-run tutorial coach. */
  tutorial: TutorialState;
  /**
   * Last dismissed What’s new content version (`APP_CONTENT_VERSION`).
   * Fresh saves seed to the current version (skip notes on first play).
   * Missing on legacy saves → empty string so notes show once after migrate.
   */
  lastSeenContentVersion: string;
  /** Claimed season milestone ids. */
  seasonClaimed: string[];
  /** Distinct calendar days played this season (for Recruit tier). */
  seasonLoginDays: string[];
  /** Daily quest board (three quests) and progress counters. Resets each calendar day. */
  daily: DailyQuestSave;
  /** Town/Camp daily merchant slate (seed + purchased indices). */
  shop: DailyShopSave;
  /** Last successful persist timestamp (local or import). */
  savedAt: number;
  /**
   * Consecutive dry Nightscar Apex clears/sweeps (no Epic/Legendary loot).
   * Soft-ramps endgame drop odds; resets on high-tier success. Cap 8.
   */
  nightscarPity: number;
  /**
   * Consecutive dry Ascended Nightscar clears/sweeps (no Epic/Legendary).
   * Soft-ramps ascended drop odds independently of normal Apex pity.
   */
  ascendedPity: number;
  /** Full Ascended Seals — premium entry for Ascended Nightscar. */
  ascendedSeals: number;
  /** Fragments craft into Ascended Seals (see ASCENDED_SEAL_FRAGMENTS_PER_SEAL). */
  ascendedSealFragments: number;
  /** ISO week key when clan raid attempts were last spent. */
  clanRaidWeekKey: string;
  /** Clan Raid attempts used in the current week. */
  clanRaidAttemptsUsed: number;
  /** Clan Dungeon Raid attempts used on clanDungeonRaidDayKey. */
  clanDungeonRaidsToday: number;
  clanDungeonRaidDayKey: string;
  /**
   * Consecutive dry Clan Dungeon Raid clears (pre-dice loot with no Epic/Legendary).
   * Separate from Apex / Ascended pity. Cap 8.
   */
  clanDungeonPity: number;
  /** Dry Clan Dungeon Raid 2 clears (pre-dice). Cap 8. */
  clanDungeonPity2: number;
  /** Dry Clan Dungeon Raid 3 clears (pre-dice). Cap 8. */
  clanDungeonPity3: number;
  /**
   * Named gear loadout presets (2–3 slots). Null entries are empty.
   * Stores item ids by slot; apply swaps from bag without salvaging.
   */
  gearPresets: (GearPreset | null)[];
  /** Accrued camp-chest idle ms (gold only; cap 8h). */
  campChestMs: number;
  /** Last wall time camp chest accrual was updated. */
  campChestAt: number;
  /**
   * Optional class-seat overrides for 4v4 queue (member id by hero class).
   * Empty / missing = strongest of that class (today's pickQueueRoster).
   */
  queueSeats: Partial<Record<HeroClass, string>>;
  /**
   * Account cosmetics that persist across seasons (Clanforged crest, etc.).
   * Season rollover and character reset keep this block.
   */
  clanCosmetics: ClanCosmeticState;
  /**
   * Season Marks, milestone titles, and the hall of fame.
   * Kept across the seasonal wipe. `pending` is the ceremony still to show.
   */
  seasonLegacy: SeasonLegacy;
}

export function defaultSave(now = Date.now()): SaveData {
  return {
    version: SAVE_VERSION,
    heroClass: 'Warrior',
    classPicked: false,
    level: 1,
    xp: 0,
    gear: starterGear('Warrior'),
    bag: [],
    pending: [],
    crystals: 0,
    dust: 0,
    gold: 0,
    keys: 3,
    keysAt: now,
    stagesCleared: 0,
    currentStage: 0,
    nodeProgress: 0,
    dungeons: {},
    loadout: [...DEFAULT_LOADOUT.Warrior],
    primary: null,
    seenSkills: [...DEFAULT_LOADOUT.Warrior],
    questIndex: 0,
    salvageCount: 0,
    settings: {
      autoSalvageReplaced: true,
      autoSalvageWorse: false,
      autoSalvageRarityMax: 'common',
      muted: false,
      speed: 1,
      simplifiedMenus: true,
      landscapePhoneUi: true,
      repeatStage: false,
      skipLootReveal: false,
      haptics: false,
      autoCast: true,
    },
    createdAt: now,
    clanTokens: 0,
    clanTokensEarnedToday: 0,
    clanTokensDayKey: new Date(now).toISOString().slice(0, 10),
    clanWins: 0,
    clanLosses: 0,
    clanScoreWins: 0,
    clanScoreWinsToday: 0,
    clanScoreWinsDayKey: new Date(now).toISOString().slice(0, 10),
    crystalKeysBoughtToday: 0,
    crystalKeysDayKey: new Date(now).toISOString().slice(0, 10),
    clanArmorerBoughtDayKey: '',
    clanWeeklyWeekKey: clanRaidWeekKey(now),
    clanWeeklyWins: 0,
    clanWeeklyClaimed: false,
    clanChallengeUpDayKey: '',
    clanNightscarUnlocked: false,
    clanNightscarMmr: 0,
    clanChestsToday: 0,
    clanChestDayKey: new Date(now).toISOString().slice(0, 10),
    clanCapePity: 0,
    clanChestClaimIds: [],
    shopClanChestsToday: 0,
    shopClanChestDayKey: new Date(now).toISOString().slice(0, 10),
    raidDuelMatchesToday: 0,
    raidDuelSystemGoldToday: 0,
    raidDuelDayKey: new Date(now).toISOString().slice(0, 10),
    raidGoldSeq: 0,
    clan: null,
    clanHumanId: '',
    livingAiWorld: null,
    livingAiLedger: null,
    season: defaultSeason(now),
    tutorial: defaultTutorial(),
    lastSeenContentVersion: APP_CONTENT_VERSION,
    seasonClaimed: [],
    seasonLoginDays: [new Date(now).toISOString().slice(0, 10)],
    daily: {
      dayKey: new Date(now).toISOString().slice(0, 10),
      questIds: dailyQuestsForDay(0).map((q) => q.id),
      stages: 0,
      dungeons: 0,
      salvage: 0,
      clan: 0,
      fullLoadout: 0,
      cleanCasts: 0,
      braces: 0,
      claimedIds: [],
      rerolls: 0,
    },
    shop: defaultDailyShop(now),
    savedAt: now,
    nightscarPity: 0,
    ascendedPity: 0,
    ascendedSeals: 0,
    ascendedSealFragments: 0,
    clanRaidWeekKey: clanRaidWeekKey(now),
    clanRaidAttemptsUsed: 0,
    clanDungeonRaidsToday: 0,
    clanDungeonRaidDayKey: new Date(now).toISOString().slice(0, 10),
    clanDungeonPity: 0,
    clanDungeonPity2: 0,
    clanDungeonPity3: 0,
    gearPresets: [null, null, null],
    queueSeats: {},
    campChestMs: 0,
    campChestAt: now,
    clanCosmetics: defaultClanCosmetics(),
    seasonLegacy: defaultSeasonLegacy(),
  };
}

export interface Storage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function isHeroClass(v: unknown): v is HeroClass {
  return typeof v === 'string' && (HERO_CLASSES as string[]).includes(v);
}

const RARITY_IDS: RarityId[] = ['common', 'rare', 'epic', 'legendary'];

function isRarityId(v: unknown): v is RarityId {
  return typeof v === 'string' && (RARITY_IDS as string[]).includes(v);
}

function isSlotId(v: unknown): v is SlotId {
  return typeof v === 'string' && (SLOTS as string[]).includes(v);
}

/** Map legacy `legs` → `boots`; unknown slots fall back to weapon. */
export function coerceSlotId(v: unknown): SlotId {
  if (v === LEGACY_LEGS_SLOT) return 'boots';
  if (isSlotId(v)) return v;
  return 'weapon';
}

/** Item-only CP used when picking which footwear piece to keep equipped. */
export function itemPieceCp(item: Pick<Item, 'stats'>): number {
  const s: Stats = emptyStats();
  for (const k of STAT_KEYS) {
    const v = item.stats?.[k];
    if (typeof v === 'number') s[k] += v;
  }
  return cpFromStats(s);
}

function asItemRecord(value: unknown): Item | undefined {
  if (!value || typeof value !== 'object') return undefined;
  return value as Item;
}

/**
 * Collapse legacy `legs` into `boots`. When both are filled, keep the higher-CP
 * piece equipped and push the other into `bag` (remapped to boots).
 */
export function collapseLegsIntoBoots(
  gearIn: Record<string, unknown> | Gear | undefined,
  bagIn: unknown[] | Item[] | undefined,
): { gear: Record<string, unknown>; bag: unknown[] } {
  const gear: Record<string, unknown> = { ...(gearIn ?? {}) };
  const bag: unknown[] = Array.isArray(bagIn) ? [...bagIn] : [];
  const legs = asItemRecord(gear[LEGACY_LEGS_SLOT]);
  const boots = asItemRecord(gear.boots);
  delete gear[LEGACY_LEGS_SLOT];

  if (legs) {
    const legsAsBoots: Item = { ...legs, slot: 'boots' };
    if (boots) {
      if (itemPieceCp(legsAsBoots) > itemPieceCp(boots)) {
        bag.push({ ...boots, slot: 'boots' });
        gear.boots = legsAsBoots;
      } else {
        bag.push(legsAsBoots);
      }
    } else {
      gear.boots = legsAsBoots;
    }
  }

  for (let i = 0; i < bag.length; i++) {
    const it = asItemRecord(bag[i]);
    if (it && (it.slot as string) === LEGACY_LEGS_SLOT) {
      bag[i] = { ...it, slot: 'boots' };
    }
  }

  return { gear, bag };
}

function isCapeId(v: unknown): v is CapeId {
  return typeof v === 'string' && v in CAPES;
}

const ICON_PACKS: readonly IconPack[] = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k'];

function sanitizeIconPack(v: unknown): IconPack {
  return ICON_PACKS.includes(v as IconPack) ? (v as IconPack) : 'a';
}

function sanitizeItemStats(raw: unknown): Partial<Stats> {
  const out: Partial<Stats> = {};
  if (!raw || typeof raw !== 'object') return out;
  const src = raw as Record<string, unknown>;
  for (const k of STAT_KEYS) {
    const v = src[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.max(-1e6, Math.min(1e6, v));
  }
  return out;
}

/** Harden item display strings / ids from save or import blobs. */
export function sanitizeItem(item: Item, heroClass: HeroClass | null = null): Item {
  const slot = coerceSlotId(item.slot);
  const gl = typeof item.gearLevel === 'number' && Number.isFinite(item.gearLevel) ? item.gearLevel : 1;
  const next: Item = {
    id: sanitizeDomId(typeof item.id === 'string' ? item.id : 'id', 80),
    name: sanitizePlainText(typeof item.name === 'string' ? item.name : '', 64) || 'Unknown Item',
    slot,
    rarity: isRarityId(item.rarity) ? item.rarity : 'common',
    gearLevel: Math.max(1, Math.min(99, Math.floor(gl))),
    icon: sanitizeIconPack(item.icon),
    stats: sanitizeItemStats(item.stats),
  };
  if (typeof item.setId === 'string' && Object.prototype.hasOwnProperty.call(SETS, item.setId)) {
    next.setId = item.setId as SetId;
  }
  if (next.setId === 'trailmark' && next.name.startsWith('Trailmark ')) {
    next.name = `Springjaw ${next.name.slice('Trailmark '.length)}`;
  }
  if (slot === 'cape') {
    if (isCapeId(item.capeId)) next.capeId = item.capeId;
    else delete next.capeId;
    delete next.setId;
  } else if (item.capeId) {
    delete next.capeId;
  }
  if (item.warforged === true && slot !== 'cape') next.warforged = true;
  if (slot === 'weapon') {
    return migrateLegacyWeapon(isWeaponType(item.weaponType) ? { ...next, weaponType: item.weaponType } : next);
  }
  if (isArmorSlot(slot)) {
    return migrateLegacyArmor(isArmorType(item.armorType) ? { ...next, armorType: item.armorType } : next, heroClass);
  }
  return next;
}

function sanitizeItemList(list: Item[] | undefined, heroClass: HeroClass | null = null): Item[] {
  if (!Array.isArray(list)) return [];
  return list.filter((i) => i && typeof i === 'object').map((i) => sanitizeItem(i as Item, heroClass));
}

function sanitizeGear(gear: Gear | undefined, fallback: Gear, heroClass: HeroClass | null = null): Gear {
  const collapsed = collapseLegsIntoBoots(gear as Record<string, unknown> | undefined, []);
  const base = { ...fallback, ...(collapsed.gear as Gear) };
  const out: Gear = {};
  for (const slot of SLOTS) {
    const piece = base[slot];
    if (piece) out[slot] = sanitizeItem(piece, heroClass);
  }
  return out;
}

function asClanStat(n: unknown, fallback = 0): number {
  const v = typeof n === 'number' ? n : Number(n);
  return Number.isFinite(v) ? Math.max(0, Math.floor(v)) : fallback;
}

/**
 * Normalize hall season standings. Legacy saves only had personal clanWins —
 * seed the hall record from those once so the current clan does not flash 0W
 * after this migrate. Leave/join then rebinds from the hall, not personal W/L.
 */
function sanitizeClan(
  clan: ClanData,
  personal?: { wins?: unknown; losses?: unknown; tokens?: unknown },
): ClanData {
  const hasHallRecord =
    typeof clan.wins === 'number' || typeof clan.losses === 'number' || typeof clan.tokens === 'number';
  const wins = hasHallRecord
    ? asClanStat(clan.wins)
    : asClanStat(personal?.wins);
  const losses = hasHallRecord
    ? asClanStat(clan.losses)
    : asClanStat(personal?.losses);
  const tokens = hasHallRecord
    ? asClanStat(clan.tokens)
    : asClanStat(personal?.tokens);
  return {
    ...clan,
    id: sanitizeDomId(typeof clan.id === 'string' ? clan.id : 'clan', 48),
    name: sanitizeClanName(typeof clan.name === 'string' ? clan.name : ''),
    code: sanitizeClanCode(typeof clan.code === 'string' ? clan.code : '') || 'UNKNOWN',
    wins,
    losses,
    tokens,
    members: (clan.members ?? []).map((m) => {
      const member = normalizeClanMember(m);
      const gear = member.gear ? sanitizeGear(member.gear, {}, isHeroClass(member.heroClass) ? member.heroClass : null) : undefined;
      return gear ? { ...member, gear } : member;
    }),
  };
}

function normalizeSettings(
  parsed: Partial<Settings> | undefined,
  fresh: Settings,
): Settings {
  const merged = { ...fresh, ...(parsed ?? {}) };
  if (parsed && 'autoSalvageRarityMax' in parsed) {
    const max = parsed.autoSalvageRarityMax;
    merged.autoSalvageRarityMax = max === null ? null : isRarityId(max) ? max : fresh.autoSalvageRarityMax;
  } else {
    merged.autoSalvageRarityMax = fresh.autoSalvageRarityMax;
  }
  merged.muted = !!merged.muted;
  merged.autoSalvageReplaced = !!merged.autoSalvageReplaced;
  merged.autoSalvageWorse = !!merged.autoSalvageWorse;
  merged.speed = typeof merged.speed === 'number' ? merged.speed : fresh.speed;
  // Missing key → ON so existing saves pick up the condensed shell until opted out.
  merged.simplifiedMenus =
    parsed && 'simplifiedMenus' in parsed ? !!parsed.simplifiedMenus : fresh.simplifiedMenus;
  // Missing key → ON so phones get landscape reflow until opted out.
  merged.landscapePhoneUi =
    parsed && 'landscapePhoneUi' in parsed ? !!parsed.landscapePhoneUi : fresh.landscapePhoneUi;
  // Missing key stays off so a clear still waits for Push.
  merged.repeatStage = parsed && 'repeatStage' in parsed ? !!parsed.repeatStage : false;
  // Missing key → off (show the chest); opt in to skip.
  merged.skipLootReveal =
    parsed && 'skipLootReveal' in parsed ? !!parsed.skipLootReveal : false;
  // Missing key → off until the player opts in.
  merged.haptics = parsed && 'haptics' in parsed ? !!parsed.haptics : false;
  // Missing key → ON so existing players keep auto-cast.
  merged.autoCast = parsed && 'autoCast' in parsed ? !!parsed.autoCast : fresh.autoCast;
  return merged;
}

/** Keep only known class → member-id seat overrides. */
export function sanitizeQueueSeats(raw: unknown): Partial<Record<HeroClass, string>> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Partial<Record<HeroClass, string>> = {};
  for (const cls of HERO_CLASSES) {
    const id = (raw as Record<string, unknown>)[cls];
    if (typeof id === 'string' && id.trim()) out[cls] = id.trim();
  }
  return out;
}

/** Cloud cap is 256 KB. Persisted saves should stay under this with room to spare. */
export const PERSISTED_SAVE_HEADROOM_BYTES = 200_000;

function resolveLivingAiLedger(parsed: Partial<SaveData>, now: number): LivingAiLedger | null {
  const stored = normalizeLivingAiLedger(parsed.livingAiLedger);
  if (stored) return stored;
  return ledgerFromLegacyWorld(parsed.livingAiWorld, {
    createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : now,
    level: typeof parsed.level === 'number' ? parsed.level : 1,
  });
}

function migrateClanFields(parsed: Partial<SaveData>, fresh: SaveData, now: number): Pick<
  SaveData,
  | 'clanTokens'
  | 'clanTokensEarnedToday'
  | 'clanTokensDayKey'
  | 'clanWins'
  | 'clanLosses'
  | 'clanScoreWins'
  | 'clanScoreWinsToday'
  | 'clanScoreWinsDayKey'
  | 'crystalKeysBoughtToday'
  | 'crystalKeysDayKey'
  | 'clanArmorerBoughtDayKey'
  | 'clanWeeklyWeekKey'
  | 'clanWeeklyWins'
  | 'clanWeeklyClaimed'
  | 'clanChallengeUpDayKey'
  | 'clanNightscarUnlocked'
  | 'clanNightscarMmr'
  | 'clanChestsToday'
  | 'clanChestDayKey'
  | 'clanCapePity'
  | 'clanChestClaimIds'
  | 'shopClanChestsToday'
  | 'shopClanChestDayKey'
  | 'raidDuelMatchesToday'
  | 'raidDuelSystemGoldToday'
  | 'raidDuelDayKey'
  | 'raidGoldSeq'
  | 'clan'
  | 'clanHumanId'
  | 'livingAiWorld'
  | 'livingAiLedger'
  | 'season'
  | 'tutorial'
  | 'lastSeenContentVersion'
  | 'seasonClaimed'
  | 'seasonLoginDays'
  | 'daily'
  | 'shop'
  | 'ascendedPity'
  | 'ascendedSeals'
  | 'ascendedSealFragments'
  | 'clanRaidWeekKey'
  | 'clanRaidAttemptsUsed'
  | 'clanDungeonRaidsToday'
  | 'clanDungeonRaidDayKey'
  | 'clanDungeonPity'
  | 'clanDungeonPity2'
  | 'clanDungeonPity3'
  | 'gearPresets'
  | 'queueSeats'
  | 'campChestMs'
  | 'campChestAt'
  | 'clanCosmetics'
  | 'seasonLegacy'
> {
  const day = new Date(now).toISOString().slice(0, 10);
  const clan = parsed.clan
    ? sanitizeClan(parsed.clan, {
        wins: parsed.clanWins,
        losses: parsed.clanLosses,
        tokens: parsed.clanTokens,
      })
    : null;
  const legacyScoreWins = clan
    ? (clan.wins ?? 0)
    : typeof parsed.clanWins === 'number' && Number.isFinite(parsed.clanWins)
      ? Math.max(0, Math.floor(parsed.clanWins))
      : 0;
  const tut = parsed.tutorial;
  let tutorial: TutorialState;
  if (tut && typeof tut.step === 'number') {
    const everCompleted = !!tut.everCompleted;
    // Completing an older shorter coach should not reopen when we add steps.
    const step = everCompleted ? Math.max(tut.step, TUTORIAL_STEPS.length) : tut.step;
    tutorial = { step, everCompleted, skipped: !!tut.skipped };
  } else {
    tutorial = fresh.tutorial;
  }
  // Legacy saves omit the field → '' so What’s new shows once for returning players.
  const lastSeenContentVersion =
    typeof parsed.lastSeenContentVersion === 'string' ? parsed.lastSeenContentVersion : '';
  return {
    clanTokens: typeof parsed.clanTokens === 'number' ? parsed.clanTokens : 0,
    clanTokensEarnedToday: typeof parsed.clanTokensEarnedToday === 'number' ? parsed.clanTokensEarnedToday : 0,
    clanTokensDayKey:
      typeof parsed.clanTokensDayKey === 'string' ? parsed.clanTokensDayKey : fresh.clanTokensDayKey,
    clanWins: typeof parsed.clanWins === 'number' ? parsed.clanWins : 0,
    clanLosses: typeof parsed.clanLosses === 'number' ? parsed.clanLosses : 0,
    clanScoreWins:
      typeof parsed.clanScoreWins === 'number' && Number.isFinite(parsed.clanScoreWins)
        ? Math.max(0, Math.floor(parsed.clanScoreWins))
        : legacyScoreWins,
    clanScoreWinsToday: normalizeNonNegInt(parsed.clanScoreWinsToday, SEASON_WIN_DAY_CAP),
    clanScoreWinsDayKey:
      typeof parsed.clanScoreWinsDayKey === 'string' && parsed.clanScoreWinsDayKey
        ? parsed.clanScoreWinsDayKey
        : day,
    crystalKeysBoughtToday: normalizeNonNegInt(parsed.crystalKeysBoughtToday, CRYSTAL_KEY_DAY_CAP),
    crystalKeysDayKey:
      typeof parsed.crystalKeysDayKey === 'string' && parsed.crystalKeysDayKey
        ? parsed.crystalKeysDayKey
        : day,
    clanArmorerBoughtDayKey:
      typeof parsed.clanArmorerBoughtDayKey === 'string' ? parsed.clanArmorerBoughtDayKey : '',
    clanWeeklyWeekKey:
      typeof parsed.clanWeeklyWeekKey === 'string' && parsed.clanWeeklyWeekKey
        ? parsed.clanWeeklyWeekKey
        : clanRaidWeekKey(now),
    clanWeeklyWins: normalizeNonNegInt(parsed.clanWeeklyWins, 99),
    clanWeeklyClaimed: !!parsed.clanWeeklyClaimed,
    clanChallengeUpDayKey:
      typeof parsed.clanChallengeUpDayKey === 'string' ? parsed.clanChallengeUpDayKey : '',
    clanNightscarUnlocked: !!parsed.clanNightscarUnlocked,
    clanNightscarMmr:
      typeof parsed.clanNightscarMmr === 'number' && Number.isFinite(parsed.clanNightscarMmr)
        ? Math.max(0, Math.round(parsed.clanNightscarMmr))
        : 0,
    clanChestsToday: normalizeNonNegInt(parsed.clanChestsToday, SEASON_WIN_DAY_CAP),
    clanChestDayKey:
      typeof parsed.clanChestDayKey === 'string' && parsed.clanChestDayKey
        ? parsed.clanChestDayKey
        : day,
    clanCapePity: normalizeNonNegInt(parsed.clanCapePity, 999),
    clanChestClaimIds: Array.isArray(parsed.clanChestClaimIds)
      ? parsed.clanChestClaimIds
          .filter((x): x is string => typeof x === 'string' && !!x.trim())
          .map((x) => x.trim().slice(0, 48))
          .slice(-32)
      : [],
    shopClanChestsToday: normalizeNonNegInt(parsed.shopClanChestsToday, 2),
    shopClanChestDayKey:
      typeof parsed.shopClanChestDayKey === 'string' && parsed.shopClanChestDayKey
        ? parsed.shopClanChestDayKey
        : day,
    raidDuelMatchesToday: normalizeNonNegInt(parsed.raidDuelMatchesToday, 5),
    raidDuelSystemGoldToday: normalizeNonNegInt(parsed.raidDuelSystemGoldToday, 40_000),
    raidDuelDayKey:
      typeof parsed.raidDuelDayKey === 'string' && parsed.raidDuelDayKey
        ? parsed.raidDuelDayKey
        : day,
    raidGoldSeq: normalizeNonNegInt(parsed.raidGoldSeq, 1_000_000_000),
    clan,
    clanHumanId:
      typeof parsed.clanHumanId === 'string' && parsed.clanHumanId.trim()
        ? sanitizeDomId(parsed.clanHumanId, 48)
        : '',
    // Members stay off disk. A stored ledger wins; an old blob is folded into one.
    livingAiWorld: null,
    livingAiLedger: resolveLivingAiLedger(parsed, now),
    season: parsed.season?.startedAt ? parsed.season : defaultSeason(parsed.createdAt ?? now),
    tutorial,
    lastSeenContentVersion,
    seasonClaimed: Array.isArray(parsed.seasonClaimed) ? parsed.seasonClaimed.filter((x) => typeof x === 'string') : [],
    seasonLoginDays: Array.isArray(parsed.seasonLoginDays)
      ? parsed.seasonLoginDays.filter((x) => typeof x === 'string')
      : [day],
    daily: normalizeDailyQuestSave(parsed.daily, { ...fresh.daily, dayKey: day }),
    shop: normalizeDailyShop(parsed.shop, fresh.shop),
    ascendedPity: normalizeNightscarPity(parsed.ascendedPity),
    ascendedSeals: normalizeNonNegInt(parsed.ascendedSeals),
    ascendedSealFragments: normalizeNonNegInt(parsed.ascendedSealFragments),
    clanRaidWeekKey:
      typeof parsed.clanRaidWeekKey === 'string' && parsed.clanRaidWeekKey
        ? parsed.clanRaidWeekKey
        : clanRaidWeekKey(now),
    clanRaidAttemptsUsed: normalizeNonNegInt(parsed.clanRaidAttemptsUsed, 99),
    clanDungeonRaidsToday: normalizeNonNegInt(parsed.clanDungeonRaidsToday, 1),
    clanDungeonRaidDayKey:
      typeof parsed.clanDungeonRaidDayKey === 'string' && parsed.clanDungeonRaidDayKey
        ? parsed.clanDungeonRaidDayKey
        : day,
    clanDungeonPity: normalizeNightscarPity(parsed.clanDungeonPity),
    clanDungeonPity2: normalizeNightscarPity(parsed.clanDungeonPity2),
    clanDungeonPity3: normalizeNightscarPity(parsed.clanDungeonPity3),
    gearPresets: sanitizeGearPresets(
      (parsed as Partial<SaveData> & { gearPresets?: unknown }).gearPresets,
    ),
    queueSeats: sanitizeQueueSeats(
      (parsed as Partial<SaveData> & { queueSeats?: unknown }).queueSeats,
    ),
    campChestMs: Math.min(
      8 * 60 * 60 * 1000,
      normalizeNonNegInt((parsed as Partial<SaveData>).campChestMs),
    ),
    campChestAt:
      typeof (parsed as Partial<SaveData>).campChestAt === 'number' &&
      Number.isFinite((parsed as Partial<SaveData>).campChestAt)
        ? Math.max(0, Math.floor((parsed as Partial<SaveData>).campChestAt!))
        : now,
    clanCosmetics: sanitizeClanCosmetics(
      (parsed as Partial<SaveData> & { clanCosmetics?: unknown }).clanCosmetics,
    ),
    seasonLegacy: sanitizeSeasonLegacy(
      (parsed as Partial<SaveData> & { seasonLegacy?: unknown }).seasonLegacy,
      Array.isArray(parsed.seasonClaimed) ? parsed.seasonClaimed.filter((x) => typeof x === 'string') : [],
    ),
  };
}

/** Collapse legs→boots on gear/bag/pending before sanitize. */
function migrateFootwearSlots(parsed: Partial<SaveData>, heroClass: HeroClass | null): {
  gear: Gear;
  bag: Item[];
  pending: Item[];
} {
  const pendingRaw = Array.isArray(parsed.pending) ? [...parsed.pending] : [];
  for (let i = 0; i < pendingRaw.length; i++) {
    const it = asItemRecord(pendingRaw[i]);
    if (it && (it.slot as string) === LEGACY_LEGS_SLOT) {
      pendingRaw[i] = { ...it, slot: 'boots' };
    }
  }
  const collapsed = collapseLegsIntoBoots(
    parsed.gear as Record<string, unknown> | undefined,
    parsed.bag,
  );
  return {
    gear: collapsed.gear as Gear,
    bag: sanitizeItemList(collapsed.bag as Item[], heroClass),
    pending: sanitizeItemList(pendingRaw as Item[], heroClass),
  };
}

function allowedSkillIds(heroClass: HeroClass): Set<string> {
  return new Set(skillsForClass(heroClass).map((s) => s.id));
}

/** Keep known skills for this class. Drop ids the catalog no longer has. Empty loadouts fall back. */
function sanitizeLoadout(raw: unknown, heroClass: HeroClass, fallback: SkillId[]): SkillId[] {
  const allowed = allowedSkillIds(heroClass);
  const out: SkillId[] = [];
  if (Array.isArray(raw)) {
    for (const id of raw) {
      if (typeof id !== 'string') continue;
      const next = migrateSkillId(id);
      if (!allowed.has(next) || out.includes(next as SkillId)) continue;
      out.push(next as SkillId);
      if (out.length >= BAR_SIZE) break;
    }
  }
  return out.length ? out : [...fallback];
}

function sanitizeSeen(raw: unknown, heroClass: HeroClass): SkillId[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const allowed = allowedSkillIds(heroClass);
  const out: SkillId[] = [];
  for (const id of raw) {
    if (typeof id !== 'string') continue;
    const next = migrateSkillId(id);
    if (!allowed.has(next) || out.includes(next as SkillId)) continue;
    out.push(next as SkillId);
  }
  return out;
}

function sanitizePrimary(raw: unknown, loadout: SkillId[]): SkillId | null {
  if (typeof raw !== 'string') return null;
  const id = migrateSkillId(raw) as SkillId;
  return loadout.includes(id) ? id : null;
}

/** Drop removed campRite so older saves do not keep writing it. */
function stripLegacyCampRite(save: SaveData): SaveData {
  delete (save as SaveData & { campRite?: unknown }).campRite;
  return save;
}

/** Normalize a parsed partial save blob, or null if unusable. */
export function normalizeParsedSave(
  parsed: Partial<SaveData> & { version?: number },
  now = Date.now(),
): SaveData | null {
  const fresh = defaultSave(now);
  if (!parsed) return null;

  // Warrior-only v1 era.
  if (parsed.version === 1 && parsed.heroClass === 'Warrior') {
    const footwear = migrateFootwearSlots(parsed, 'Warrior');
    const loadout = sanitizeLoadout(parsed.loadout, 'Warrior', fresh.loadout);
    return stripLegacyCampRite({
      ...fresh,
      ...parsed,
      version: SAVE_VERSION,
      heroClass: 'Warrior',
      classPicked: true,
      gear: sanitizeGear({ ...fresh.gear, ...footwear.gear }, fresh.gear, 'Warrior'),
      settings: normalizeSettings(parsed.settings, fresh.settings),
      dungeons: parsed.dungeons ?? {},
      bag: footwear.bag,
      pending: footwear.pending,
      loadout,
      primary: sanitizePrimary(parsed.primary, loadout),
      seenSkills: sanitizeSeen(parsed.seenSkills, 'Warrior') ?? fresh.seenSkills,
      ...migrateClanFields(parsed, fresh, now),
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : now,
      nightscarPity: normalizeNightscarPity(parsed.nightscarPity),
    });
  }

  // Accept current + future schema versions with a known class (forward-compatible).
  // Unknown fields are dropped by the explicit shape; missing fields fill from fresh.
  if (typeof parsed.version === 'number' && parsed.version >= 2 && isHeroClass(parsed.heroClass)) {
    const footwear = migrateFootwearSlots(parsed, parsed.heroClass);
    const classStarter = starterGear(parsed.heroClass);
    const loadout = sanitizeLoadout(parsed.loadout, parsed.heroClass, [
      ...DEFAULT_LOADOUT[parsed.heroClass],
    ]);
    return stripLegacyCampRite({
      ...fresh,
      ...parsed,
      version: SAVE_VERSION,
      heroClass: parsed.heroClass,
      classPicked: parsed.classPicked !== false,
      gear: sanitizeGear({ ...classStarter, ...footwear.gear }, classStarter, parsed.heroClass),
      settings: normalizeSettings(parsed.settings, fresh.settings),
      dungeons: parsed.dungeons ?? {},
      bag: footwear.bag,
      pending: footwear.pending,
      loadout,
      primary: sanitizePrimary(parsed.primary, loadout),
      seenSkills: sanitizeSeen(parsed.seenSkills, parsed.heroClass) ?? [
        ...DEFAULT_LOADOUT[parsed.heroClass],
      ],
      ...migrateClanFields(parsed, fresh, now),
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : now,
      nightscarPity: normalizeNightscarPity(parsed.nightscarPity),
    });
  }

  return null;
}

/** Parse raw JSON text into SaveData (shared by localStorage + import codes). */
export function loadSaveFromRaw(raw: string, now = Date.now()): SaveData | null {
  try {
    const parsed = JSON.parse(raw) as Partial<SaveData> & { version?: number };
    return normalizeParsedSave(parsed, now);
  } catch {
    return null;
  }
}

function readRawSave(storage: Storage): { raw: string; fromKey: string } | null {
  const primary = storage.getItem(SAVE_KEY);
  if (primary) return { raw: primary, fromKey: SAVE_KEY };
  for (const key of LEGACY_SAVE_KEYS) {
    const raw = storage.getItem(key);
    if (raw) return { raw, fromKey: key };
  }
  return null;
}

function clearLegacyKeys(storage: Storage): void {
  for (const key of LEGACY_SAVE_KEYS) storage.removeItem(key);
}

export function loadSave(storage: Storage | undefined, now = Date.now()): SaveData {
  const fresh = defaultSave(now);
  if (!storage) return fresh;
  const found = readRawSave(storage);
  if (!found) return fresh;

  const migrated = loadSaveFromRaw(found.raw, now);
  if (!migrated) {
    // Keep corrupt blob recoverable; do not clobber until a real persist succeeds.
    try {
      storage.setItem(SAVE_BACKUP_KEY, found.raw);
    } catch {
      /* ignore */
    }
    return fresh;
  }

  // Legacy versioned keys, schema backfill, or a living-AI member blob → rewrite once.
  if (found.fromKey !== SAVE_KEY || saveNeedsRewrite(found.raw)) {
    writeSave(storage, migrated);
  }
  return migrated;
}

/** True when the stored JSON should be rewritten onto the slim ledger. */
function saveNeedsRewrite(raw: string): boolean {
  if (/"livingAiWorld"\s*:\s*\{/.test(raw)) return true;
  try {
    const peek = JSON.parse(raw) as { version?: number; savedAt?: number };
    return peek.version !== SAVE_VERSION || typeof peek.savedAt !== 'number';
  } catch {
    return true;
  }
}

/**
 * Save written to localStorage and the cloud.
 * `livingAiWorld` is nulled; the ledger is refreshed from the live world when one is in memory.
 */
export function toPersistedSave(save: SaveData): SaveData {
  return {
    ...save,
    livingAiWorld: null,
    livingAiLedger: projectLedger(save.livingAiWorld, save.livingAiLedger),
  };
}

/** Identity of a persisted save, ignoring `savedAt`, for the dirty check. */
export function canonicalSave(save: SaveData): string {
  const persisted = toPersistedSave(save);
  persisted.savedAt = 0;
  return JSON.stringify(persisted);
}

export function writeSave(storage: Storage | undefined, save: SaveData, now = Date.now()): void {
  if (!storage) return;
  try {
    save.savedAt = now;
    const persisted = toPersistedSave(save);
    persisted.savedAt = now;
    save.livingAiLedger = persisted.livingAiLedger;
    storage.setItem(SAVE_KEY, JSON.stringify(persisted));
    clearLegacyKeys(storage);
  } catch {
    /* storage full or unavailable */
  }
}

export function clearSave(storage: Storage | undefined): void {
  if (!storage) return;
  storage.removeItem(SAVE_KEY);
  storage.removeItem(SAVE_BACKUP_KEY);
  clearLegacyKeys(storage);
}

export function stageToActStage(index: number): { act: number; stage: number } {
  return { act: Math.floor(index / STAGES_PER_ACT) + 1, stage: (index % STAGES_PER_ACT) + 1 };
}

export function actStageToIndex(act: number, stage: number): number {
  return (act - 1) * STAGES_PER_ACT + (stage - 1);
}
