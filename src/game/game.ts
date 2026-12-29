import type { DungeonDef, NodeType } from '../data/acts';
import {
  ACTS,
  STAGE_NODES,
  enemyScale,
  getAct,
  getDungeon,
  stageRecCp,
  stageRecLevel,
  stageTier,
  stageTitle,
} from '../data/acts';
import {
  ASCENDED_NIGHTSCAR,
  ASCENDED_NIGHTSCAR_KEY_COST,
  ASCENDED_NIGHTSCAR_SEAL_COST,
  ASCENDED_SEAL_FRAGMENTS_PER_SEAL,
  ASCENDED_TIER_BUMP,
  formatAscendedEntryCost,
  isAscendedDungeon,
  sealsCraftableFrom,
} from './ascended';
import {
  CLAN_RAID_ALLY_SWING_MUL,
  CLAN_RAID_BOSS_ATK_MUL,
  CLAN_RAID_BOSS_HP_MUL,
  CLAN_RAID_BOSS_TIER_EXTRA,
  CLAN_RAID_DUNGEON,
  CLAN_RAID_ENEMY_ATK_MUL,
  CLAN_RAID_ENEMY_HP_MUL,
  CLAN_RAID_STAGE_FLOOR,
  CLAN_RAID_TIER_BUMP,
  CLAN_RAID_WEEKLY_ATTEMPTS,
  buildClanRaidAllies,
  clanRaidWeekKey,
  formatClanRaidReward,
  isClanRaidDungeon,
  rollClanRaidReward,
} from './clanRaid';
import {
  CLAN_DUNGEON_RAID_DAY_CAP,
  CLAN_DUNGEON_RAID_KEY_COST,
  CLAN_DUNGEON_RAID_STAGE_FLOOR,
  RAID2_SET_ID,
  RAID3_LEGENDARY_GATE,
  applyClanDungeonKeepRolls,
  clanDungeonRaidTierDef,
  clanDungeonRaidTierOf,
  equippedLegendarySetPieces,
  isClanDungeonRaidDungeon,
  keptClanDungeonLoot,
  parseClanDungeonRaidTier,
  raid3LegendaryGateMet,
  type ClanDungeonLootRoll,
  type ClanDungeonRaidTier,
} from './clanDungeonRaid';
import { CAPES, dungeonAllowsCapes } from '../data/capes';
import { pickBestFloorDrop } from './floorLoot';
import type { DropSource } from '../data/gear';
import {
  DROP_SET_IDS,
  RARITIES,
  SETS,
  SET_SLOTS,
  SLOTS,
  capeDropChance,
  cpDelta,
  computeHero,
  filterSetsForClass,
  formatSalvageYield,
  itemAllowedForClass,
  lootCompareHighlight,
  rarityAtMost,
  rarityBelow,
  rollCape,
  rollItem,
  rollRarity,
  salvageValue,
  sellValue,
  setAllowedForClass,
  starterGear,
  unequipWrongClassGear,
} from '../data/gear';
import {
  DAILY_REROLL_CRYSTAL_COST,
  DAILY_REROLL_LIMIT,
  QUESTS,
  dailyCounterKey,
  dailyQuestById,
  dailyQuestsForDay,
  expandDailyQuestIds,
  nextDailyQuestAvoiding,
} from '../data/quests';
import type { QuestDef } from '../data/quests';
import { SEASON_MILESTONES } from '../data/season';
import {
  BAR_SIZE,
  DEFAULT_LOADOUT,
  PLAYSTYLES,
  SKILL_BY_ID,
  isUnlocked,
  playstyleCommitted,
  skillsForClass,
} from '../data/skills';
import {
  TUTORIAL_STEPS,
  currentTutorialStep,
  tutorialActive,
  type TutorialStep,
} from '../data/tutorial';
import { APP_CONTENT_VERSION, shouldShowWhatsNew } from '../data/whatsNew';
import type {
  CapeId,
  HeroClass,
  Item,
  PlaystyleId,
  RarityId,
  SetId,
  SkillId,
  SlotId,
  StatKey,
} from '../data/types';
import { HERO_CLASSES, PVP_LANE_ORDER, STAT_KEYS } from '../data/types';
import { addXp, availableSpeeds, maxEnergy } from '../data/xp';
import type { ClanData, ClanMember, ClanPlayerSnapshot, ClanRole } from './clan';
import {
  buildCapeCraftOffers,
  buildCraftOffers,
  craftDustCost,
  craftRarityForCape,
  craftRarityForSet,
  craftableSetsForClass,
  legendaryCraftUnlocked,
  planCraftMissing,
  refineDustAmount,
  refinePreview,
  type CraftCapeOffer,
  type CraftMissingPlan,
  type CraftPieceOffer,
  type RefinePreview,
} from './craft';
import {
  CLAN_CREATE_COST,
  CLAN_MAX_SIZE,
  CLAN_WEEKLY_DUST,
  CLAN_WEEKLY_TOKENS,
  CLAN_WEEKLY_WINS,
  SEASON_WIN_DAY_CAP,
  TOKEN_DAY_CAP,
  admitRealMember,
  applySeasonWinCap,
  applyTokenCap,
  canApproveJoins,
  canKickAi,
  canPromoteDemote,
  countHumanMembers,
  createClan,
  dayKey,
  fillAiRoster,
  scaleAiRosterToPlayer,
  kickAiMember,
  mergeClanSeasonRecords,
  missingClasses,
  normalizeClanMember,
  candidatesForClass,
  pickQueueRoster,
  readClanSeasonRecord,
  rosterReady,
  sanitizeClanCode,
  sanitizeClanName,
  sanitizeMemberName,
  setMemberRole,
  viewClanForHuman,
  type ClanLeaderboardEntry,
} from './clan';
import {
  applyPlayerResultToLivingClan,
  buildLivingClanLeaderboard,
  claimLivingAiClanByCode,
  findLivingAiClan,
  formatLivingAiActivity,
  livingClanFightCp,
  pickLivingAiOpponent,
  sanitizeLivingAiWorld,
  seedLivingAiClans,
  simulateLivingAiClanActivity,
  type LivingAiActivity,
  type LivingAiClan,
  type LivingAiWorld,
} from './livingAiClans';
import {
  ensureLivingAiRoster,
  ledgerForNewWorld,
  projectLedger,
  restoreLivingAiWorld,
} from './livingAiLedger';
import { mergeLiveWithLivingAi, mergePlayerOntoBoard } from './clanBoardClient';
import { currentGlobalSeason, seasonNow } from './seasonAuthority';
import { seasonDayNumber, seasonRemainingMsAt } from './seasonClock';
import { resetCharacterProgress } from './characterReset';
import { alignSaveToGlobalSeason, rollSeasonProgress } from './seasonReset';
import { sanitizeSeasonLegacy, type SeasonArchive, type SeasonLegacy } from './seasonCeremony';
import {
  CLANFORGED_BANNER_BLURB,
  CLANFORGED_BANNER_LABEL,
  clanBannerAssetPath,
  clanShowsClanforged,
  grantTop3Clanforged,
  sanitizeClanCosmetics,
} from './clanCosmetics';
import type { ClanBracketId } from './clanBrackets';
import {
  BRACKET_TARGET_AVG_CP,
  CLAN_BRACKET_LABEL,
  PRACTICE_MATCH_WAIT_S,
  assignBracket,
  bracketTokenReward,
  challengeUpAvailable,
  clanQueueFloorMessage,
  matchCpBandForQueue,
  meetsClanQueueFloor,
  nextBracket,
  seedNightscarSoftMmr,
  softNightscarMatchAvg,
  teamCpSum,
  updateNightscarSoftMmr,
} from './clanBrackets';
import type { ClanPendingJoin } from './clanHall';
import {
  approvePendingJoin,
  createClanInvite,
  consumeClanInvite,
  denyPendingJoin,
  listPendingJoins,
  lookupClanHall,
  publishClanHall,
  removeMemberFromHall,
  requestClanJoin,
  resolveJoinTarget,
} from './clanHall';
import {
  canUseClanHallCloud,
  cloudCreateHall,
  cloudJoinHall,
  cloudLeaveHall,
  cloudLookupHall,
  cloudPublishHall,
  cloudRecordFight,
  cloudSyncHall,
} from './clanHallCloud';
import {
  claimApiErrorAnnounce,
  friendlyApiError,
  shouldAnnounceApiFailure,
} from '../util/apiErrors';
import type { BattleEvent, HeroInput, RunDef } from './combat';
import { Battle, STEP } from './combat';
import {
  summaryFromAct,
  summaryFromPvp,
  type FightSummary,
} from './fightSummary';
import type { PvpEvent, PvpFighterSnap, PvpResult } from './pvp';
import {
  buildOpponentRoster,
  PVP_PLAYBACK_HOLD_S,
  PVP_PLAYBACK_INTRO_S,
  pvpPlaybackRate,
  pvpSkipReady,
  simulatePvp,
} from './pvp';
import { readAuthSession } from './authSession';
import {
  canClaimClanChest,
  rollClanChest,
} from './clanChest';
import {
  canUseLiveMatchmaking,
  cancelLiveMatch,
  claimClanChest,
  enqueueLiveMatch,
  pollLiveMatch,
  reportLiveMatch,
  type LiveMatchPayload,
  type MatchQueueResult,
} from './matchmakingClient';
import { nextNightscarPity } from './nightscarPity';
import type { Rng } from './rng';
import { defaultRng, mulberry32 } from './rng';
import { flushCloudPush, pushCloudSave, scheduleCloudPush } from './cloudSave';
import { exportSaveCode, importSaveCode } from './saveCode';
import {
  accrueCampChest,
  campChestFillPct,
  campChestGoldForMs,
  claimCampChestGold,
  CAMP_CHEST_CAP_MS,
} from './campChest';
import { applyOfflineProgress, type OfflineSummary } from './offline';
import type { DailyShopOffer } from './shop';
import { buildDailyOffers, hashDayKey } from './shop';
import {
  RAID_DUEL_SHOP_CHEST_DAY_CAP,
  RAID_DUEL_SHOP_CHEST_PRICE,
  canQueueRaidDuel,
  raidDuelEscrowAmount,
  raidDuelUnlocked,
  refreshRaidDuelDay,
} from './raidDuel';
import {
  buyShopClanChest as buyShopClanChestApi,
  canUseRaidDuel,
  raidDuelAccept,
  raidDuelCancel,
  raidDuelEnqueue,
  raidDuelForfeit,
  raidDuelPoll,
  raidDuelReportPhase,
  raidDuelStatus,
  type RaidDuelMatchView,
} from './raidDuelClient';
import { simulateRaidDuelMatch, type RaidDuelKit } from './raidDuelSim';
import {
  GEAR_PRESET_COUNT,
  GEAR_PRESET_NAME_MAX,
  applyGearPreset as resolveGearPresetSwap,
  captureGearPreset,
  defaultGearPresetName,
  gearMatchesPreset,
  summarizeGearPreset,
  type GearPreset,
} from './gearPresets';
import { sanitizePlainText } from '../util/text';
import type { SaveData, Storage } from './state';
import {
  BAG_CAP,
  CRYSTAL_KEY_DAY_CAP,
  DUNGEON_CRYSTAL_COST_PER_KEY,
  KEY_CAP,
  KEY_REGEN_MS,
  dungeonKeyCost,
  formatDungeonKeyCost,
  msUntilNextKey,
  PLAYABLE_STAGES,
  STAGES_PER_ACT,
  SWEEP_UNLOCK_CLEARS,
  autoCastUnlocked,
  canonicalSave,
  clearSave,
  defaultSave,
  loadSave,
  sanitizeItem,
  stageToActStage,
  toPersistedSave,
  writeSave,
} from './state';
export type { OfflineSummary } from './offline';
export { OFFLINE_CAP_MS, OFFLINE_MIN_MS, formatOfflineToast } from './offline';

/** Coalesce kill/node writes. Hide, unload, and an explicit persist() flush sooner. */
export const PERSIST_DEBOUNCE_MS = 1000;

export type Mode = 'camp' | 'stage' | 'dungeon' | 'pvp';

export interface RunResult {
  kind: 'dungeon' | 'actClear' | 'stageFailed' | 'clanRaid' | 'stageClear';
  title: string;
  success: boolean;
  loot: Item[];
  xp: number;
  note?: string;
  /** Stage wipe tension: player CP vs recommended stage CP. */
  yourCp?: number;
  recCp?: number;
  /** Clear “farm gear → retry” nudge after wipe. */
  farmHint?: string;
  /** Clan Raid / seal craft spoils (never gear). */
  ascendedSeals?: number;
  ascendedSealFragments?: number;
  /** Compact last-fight stats (damage, KO order, loot snapshot). */
  fight?: FightSummary;
  /**
   * When true, skip the Dungeon chest reveal (quiet/AFK stamped at emit).
   * Settings skipLootReveal is checked at show time.
   */
  skipChestReveal?: boolean;
  /** Sweep path — Skip control is available immediately on the reel. */
  sweep?: boolean;
  /** Clan Dungeon Raid keep/lose dice (pre-grant). `loot` is kept items only. */
  lootRolls?: ClanDungeonLootRoll[];
}

/** Live fighter state while the Phaser stage replays a resolved 4v4. */
export interface PvpPlaybackFighter extends PvpFighterSnap {
  hp: number;
  dead: boolean;
  hitFlash: number;
  swingAnim: number;
  deathT: number;
}

export interface PvpPlayback {
  result: PvpResult;
  tokens: number;
  /** Sim-time cursor into result.playback. */
  t: number;
  nextIdx: number;
  /** Wall-clock hold after the end event before opening the breakdown. */
  holdT: number;
  /** Wall-clock intro before the first log event so teams are visible. */
  introT: number;
  /**
   * Wall-clock seconds since playback began (intro + body + hold).
   * Drives the delayed "Skip to end" affordance.
   */
  wallT: number;
  /** Sim-seconds advanced per wall-clock second (before game.speed). */
  rate: number;
  fighters: PvpPlaybackFighter[];
  finished: boolean;
}

export type GameEvent =
  | { t: 'change' }
  | { t: 'run' }
  | { t: 'battle'; ev: BattleEvent }
  | { t: 'toast'; text: string; kind: 'good' | 'bad' | 'info' }
  | { t: 'levelUp'; level: number; newSkills: SkillId[] }
  | { t: 'result'; result: RunResult }
  | { t: 'pvpFx'; ev: PvpEvent }
  | { t: 'pvp'; result: PvpResult; tokens: number }
  | { t: 'chat'; text: string }
  | { t: 'season-reset' }
  | { t: 'character-reset' };

/** Clan Armorer catalog (GDD Clanforged). Legendaries are Nightscar-exclusive. */
export const CLAN_VENDOR: {
  slot: SlotId;
  rarity: 'epic' | 'legendary';
  cost: number;
  label: string;
  nightscarOnly?: boolean;
}[] = [
  { slot: 'weapon', rarity: 'epic', cost: 40, label: 'Clanforged Weapon (Epic)' },
  { slot: 'chest', rarity: 'epic', cost: 35, label: 'Clanforged Chest (Epic)' },
  { slot: 'helmet', rarity: 'epic', cost: 30, label: 'Clanforged Helm (Epic)' },
  { slot: 'ring', rarity: 'epic', cost: 30, label: 'Clanforged Ring (Epic)' },
  {
    slot: 'weapon',
    rarity: 'legendary',
    cost: 80,
    label: 'Clanforged Weapon (Legendary)',
    nightscarOnly: true,
  },
  {
    slot: 'medal',
    rarity: 'legendary',
    cost: 70,
    label: 'Clanforged Medal (Legendary)',
    nightscarOnly: true,
  },
  {
    slot: 'amulet',
    rarity: 'legendary',
    cost: 70,
    label: 'Clanforged Amulet (Legendary)',
    nightscarOnly: true,
  },
];

/** How many strongest members the clan inspect sheet lists. */
export const CLAN_INSPECT_TOP_MEMBERS = 3;

/** Strongest hall members by fight CP / GS (same CP used for 4v4 picks). */
export function topMembersByFightCp(
  members: ClanMember[],
  limit = CLAN_INSPECT_TOP_MEMBERS,
): Array<{
  name: string;
  heroClass: string;
  cp: number;
  role: string;
  isPlayer: boolean;
  isAi: boolean;
}> {
  const cap = Math.max(0, Math.floor(limit));
  return [...members]
    .sort((a, b) => b.cp - a.cp || a.name.localeCompare(b.name))
    .slice(0, cap)
    .map((m) => ({
      name: m.name,
      heroClass: m.heroClass,
      cp: m.cp,
      role: m.role,
      isPlayer: !!m.isPlayer,
      isAi: !!m.isAi,
    }));
}

/** Payload for the clan leaderboard inspect sheet. */
export interface ClanInspectView {
  name: string;
  code: string;
  rank: number;
  score: number;
  wins: number;
  losses: number;
  tokens: number;
  memberCount: number;
  humanCount: number;
  isPlayer: boolean;
  isAi: boolean;
  hasClanforged: boolean;
  bannerPath: string;
  blurb: string;
  topMembers: Array<{
    name: string;
    heroClass: string;
    cp: number;
    role: string;
    isPlayer: boolean;
    isAi: boolean;
  }>;
  fightCp?: number;
  source: 'player' | 'living-ai' | 'live' | 'aggregate';
}

export interface ClanBracketStatus {
  teamCp: number;
  bracket: ClanBracketId;
  label: string;
  floorMet: boolean;
  floorMessage: string;
  challengeUpLeft: number;
  canChallengeUp: boolean;
  nextBracket: ClanBracketId | null;
  nextLabel: string | null;
  nightscarShopUnlocked: boolean;
}

type Listener = (e: GameEvent) => void;

interface DungeonCtx {
  dungeon: DungeonDef;
  loot: Item[];
  xp: number;
  /** Floor drops the player clicked into the bag during this run. */
  picked?: Item[];
  /** Ascended Nightscar run (premium seal cost + ascended tables). */
  ascended?: boolean;
  /** Clan Raid boss — seals/fragments only, no gear drops. */
  clanRaid?: boolean;
  /** Clan Dungeon Raid — party of 4, Ascended tables, then keep dice. */
  clanDungeonRaid?: boolean;
  clanDungeonRaidTier?: ClanDungeonRaidTier;
}

export interface CompareInfo {
  current?: Item;
  candidate: Item;
  cpDelta: number;
  statDeltas: Partial<Record<StatKey, number>>;
  levelOk: boolean;
}

export const MAX_LIVES = 5;

export class Game {
  save: SaveData;
  battle: Battle | null = null;
  mode: Mode = 'camp';
  lives = MAX_LIVES;
  paused = false;
  chat: string[] = [];
  /** Authoritative sim result playing out on the Phaser stage before the breakdown modal. */
  pvpPlayback: PvpPlayback | null = null;
  /** Most recent Act / PvP fight summary (runtime; reopen from Camp). */
  lastFight: FightSummary | null = null;
  readonly rng: Rng;
  readonly storage: Storage | undefined;
  /** Last persisted canonical save, so an unchanged 5s tick does not write. */
  private lastCanon: string | null = null;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<Listener>();
  private acc = 0;
  private dungeonCtx: DungeonCtx | null = null;
  /** Gear rolled during the current Act run (for last-fight loot). */
  private fightLoot: Item[] = [];
  /** Hero lives spent during the current Act run. */
  private fightDeaths = 0;
  /** Suppress per-event toasts/chat while applying AFK catch-up. */
  private quiet = false;
  /** Guards season sync against re-entry from publish/render. */
  private seasonSyncing = false;
  /**
   * Scored-win Clan chest armed for the current PvP result — claimed once from the
   * victory sheet auto-roll (~2s), not at match resolve. Live claims wait on report.
   */
  private pendingClanChest: {
    matchId?: string;
    seed: number;
    afterReport?: Promise<unknown>;
  } | null = null;
  /** In-flight / completed claim for this result — shared so re-renders cannot double-claim. */
  private clanChestClaimOnce: Promise<Item | null> | null = null;

  constructor(storage?: Storage, rng: Rng = defaultRng) {
    this.storage = storage;
    this.rng = rng;
    this.save = loadSave(storage);
    this.lastCanon = canonicalSave(this.save);
    this.syncGlobalSeason();
    this.stripWrongClassEquipped();
    this.refreshKeys();
    this.refreshDaily();
    this.refreshShop();
    this.refreshClanTokenDay();
    this.refreshCrystalKeyDay();
    this.refreshClanWeekly();
    this.noteSeasonLogin();
    if (!availableSpeeds(this.save.level).includes(this.save.settings.speed)) {
      this.save.settings.speed = 1;
      this.persist();
    }
    this.bindPersistFlush();
    // Living AI world is seeded lazily on clan board / queue (avoid boot cost).
  }

  /** One mulberry32 seed for a new living-AI world. Stored on the ledger. */
  private mintLivingAiSeed(): number {
    const roll = Math.floor(this.rng.next() * 0x1_0000_0000);
    return (roll ^ (this.save.createdAt >>> 0) ^ Math.imul(this.save.season.seasonId | 0, 0x9e3779b9)) >>> 0 || 1;
  }

  /** Seed / migrate living AI clans for the current global season. */
  ensureLivingAiWorld(now = Date.now()): LivingAiWorld {
    if (!this.seasonSyncing) this.syncGlobalSeason();
    const seasonId = this.save.season.seasonId;
    const seasonDay = this.seasonDay;
    const live = this.save.livingAiWorld;
    if (!live || live.seasonId !== seasonId) {
      const ledger = this.save.livingAiLedger;
      if (ledger && ledger.seasonId === seasonId) {
        this.save.livingAiWorld = restoreLivingAiWorld(ledger, seasonDay, now);
      } else {
        const seedLevel = Math.max(1, this.save.level || 1);
        const seed = this.mintLivingAiSeed();
        const seeded = seedLivingAiClans(mulberry32(seed), seasonId, seedLevel, now, seasonDay);
        this.save.livingAiLedger = ledgerForNewWorld(seed, seeded, {
          seedLevel,
          seededAt: now,
          seedDay: seasonDay,
        });
        this.save.livingAiWorld = seeded;
      }
    }
    const ledger = this.save.livingAiLedger;
    if (ledger && this.save.livingAiWorld && ledger.seasonId === this.save.livingAiWorld.seasonId) {
      const noted = projectLedger(this.save.livingAiWorld, ledger);
      if (noted) this.save.livingAiLedger = noted;
      this.save.livingAiWorld = ensureLivingAiRoster(this.save.livingAiWorld, this.save.livingAiLedger!, now);
    }
    const seedLevel = this.save.livingAiLedger?.seedLevel ?? Math.max(1, this.save.level || 1);
    const world = sanitizeLivingAiWorld(
      this.save.livingAiWorld,
      seasonId,
      seedLevel,
      mulberry32(1),
      now,
      seasonDay,
    );
    this.save.livingAiWorld = world;
    const projected = projectLedger(world, this.save.livingAiLedger);
    if (projected) this.save.livingAiLedger = projected;
    this.queuePersist();
    return world;
  }

  /**
   * Advance CP season curve + off-screen AI-vs-AI 4v4s so the board shows activity.
   * Safe to call from Clan tab / queue; throttled inside the sim helper.
   */
  refreshLivingAiActivity(opts?: { force?: boolean }): LivingAiWorld {
    const world = this.ensureLivingAiWorld();
    const next = simulateLivingAiClanActivity(world, this.rng, Date.now(), {
      ...opts,
      seasonDay: this.seasonDay,
    });
    this.save.livingAiWorld = next;
    const projected = projectLedger(next, this.save.livingAiLedger);
    if (projected) this.save.livingAiLedger = projected;
    this.queuePersist();
    return next;
  }

  /**
   * Hall-bound standings for UI / season board merge.
   * Prefer clan.wins|losses|tokens (survive leave/join) over personal save counters.
   */
  playerClanBoardStanding(): {
    name: string;
    code: string;
    wins: number;
    losses: number;
    tokens: number;
    members: number;
    scoreWins: number;
    humans: number;
  } | null {
    const clan = this.save.clan;
    if (!clan) return null;
    const record = readClanSeasonRecord(clan);
    return {
      name: clan.name,
      code: clan.code,
      wins: record.wins,
      losses: record.losses,
      tokens: record.tokens,
      members: clan.members.length,
      scoreWins: this.save.clanScoreWins,
      humans: countHumanMembers(clan.members),
    };
  }

  /** Local season board entries (living AI clans + player). */
  localLivingClanBoard(): ReturnType<typeof buildLivingClanLeaderboard> {
    const world = this.refreshLivingAiActivity();
    return buildLivingClanLeaderboard(world, this.playerClanBoardStanding());
  }

  /**
   * Season board for UI: live Postgres humans when available, hybrid-filled
   * with living AI dens so a sparse cloud board still scrolls past top 3.
   */
  seasonClanBoard(liveEntries: ClanLeaderboardEntry[] | null | undefined): ClanLeaderboardEntry[] {
    const local = this.localLivingClanBoard();
    if (!liveEntries?.length) return local;
    const liveMerged = mergePlayerOntoBoard(liveEntries, this.playerClanBoardStanding());
    return mergeLiveWithLivingAi(liveMerged, local);
  }

  /** Recent living-AI / played activity for halls & board (simulated chips distinguishable). */
  livingAiActivityFeed(): Array<LivingAiActivity & { text: string; chip: string }> {
    const world = this.refreshLivingAiActivity();
    return (world.activity ?? []).map((row) => {
      const fmt = formatLivingAiActivity(row);
      return { ...row, text: fmt.text, chip: fmt.chip };
    });
  }

  /** Whether a clan should render the Clanforged parchment crest. */
  clanHasClanforgedBanner(opts: {
    code?: string | null;
    rank?: number | null;
    isPlayer?: boolean;
  }): boolean {
    const cosmetics = sanitizeClanCosmetics(this.save.clanCosmetics);
    return clanShowsClanforged({
      code: opts.code,
      rank: opts.rank,
      cosmetics,
      isPlayer: opts.isPlayer,
      playerOwns: cosmetics.ownedBanners.includes('clanforged'),
    });
  }

  /** Asset path under `assets/` for a clan hall / inspect banner. */
  clanBannerPath(opts: {
    code?: string | null;
    rank?: number | null;
    isPlayer?: boolean;
  }): string {
    return clanBannerAssetPath(this.clanHasClanforgedBanner(opts));
  }

  /**
   * Resolve a clan inspect sheet from the local living board (rich roster)
   * or a live board row (aggregates only). Top members = strongest by fight CP
   * when a roster exists (player hall or living AI); never invent names.
   */
  inspectClanFromBoard(
    entry: ClanLeaderboardEntry,
    opts?: { live?: boolean },
  ): ClanInspectView {
    const cosmetics = sanitizeClanCosmetics(this.save.clanCosmetics);
    this.save.clanCosmetics = cosmetics;
    const hasClanforged = this.clanHasClanforgedBanner({
      code: entry.code,
      rank: entry.rank,
      isPlayer: entry.isPlayer,
    });
    const losses = typeof entry.losses === 'number' ? entry.losses : 0;
    const tokens = typeof entry.tokens === 'number' ? entry.tokens : 0;

    if (entry.isPlayer && this.save.clan) {
      const clan = this.save.clan;
      return {
        name: clan.name,
        code: clan.code,
        rank: entry.rank,
        score: entry.score,
        wins: entry.wins,
        losses,
        tokens,
        memberCount: clan.members.length,
        humanCount: countHumanMembers(clan.members),
        isPlayer: true,
        isAi: false,
        hasClanforged,
        bannerPath: clanBannerAssetPath(hasClanforged),
        blurb: hasClanforged
          ? `${CLANFORGED_BANNER_LABEL}. ${CLANFORGED_BANNER_BLURB}`
          : 'Your clan.',
        topMembers: topMembersByFightCp(clan.members),
        fightCp: undefined,
        source: 'player',
      };
    }

    // Prefer living-AI roster whenever we can match — even if the season board
    // row came from live standings (code match only when live, to avoid name collisions).
    const world = this.ensureLivingAiWorld();
    const living = opts?.live
      ? findLivingAiClan(world, { code: entry.code })
      : findLivingAiClan(world, { code: entry.code, name: entry.name });
    if (living) {
      return this.inspectFromLivingAi(living, entry, hasClanforged);
    }

    // Live Postgres rivals / stub aggregates: standings only (no invented roster).
    return {
      name: entry.name,
      code: entry.code ?? '',
      rank: entry.rank,
      score: entry.score,
      wins: entry.wins,
      losses,
      tokens,
      memberCount: entry.members,
      humanCount: entry.humans ?? 0,
      isPlayer: !!entry.isPlayer,
      isAi: !entry.isPlayer,
      hasClanforged,
      bannerPath: clanBannerAssetPath(hasClanforged),
      blurb: opts?.live ? 'Live standings.' : 'Season board.',
      topMembers: [],
      fightCp: undefined,
      source: opts?.live ? 'live' : 'aggregate',
    };
  }

  private inspectFromLivingAi(
    living: LivingAiClan,
    entry: ClanLeaderboardEntry,
    hasClanforged: boolean,
  ): ClanInspectView {
    const losses = typeof entry.losses === 'number' ? entry.losses : living.losses;
    const tokens = typeof entry.tokens === 'number' ? entry.tokens : living.tokens;
    return {
      name: living.name,
      code: living.code,
      rank: entry.rank,
      score: entry.score,
      wins: entry.wins,
      losses,
      tokens,
      memberCount: living.members.length,
      humanCount: countHumanMembers(living.members),
      isPlayer: false,
      isAi: true,
      hasClanforged,
      bannerPath: clanBannerAssetPath(hasClanforged),
      blurb: hasClanforged
        ? `${CLANFORGED_BANNER_LABEL}. ${CLANFORGED_BANNER_BLURB}`
        : 'AI rival.',
      topMembers: topMembersByFightCp(living.members),
      fightCp: livingClanFightCp(living),
      source: 'living-ai',
    };
  }

  /** Grant Clanforged to current top-3 clans (season-end hook). */
  grantSeasonTop3Clanforged(board?: ClanLeaderboardEntry[]): string[] {
    const rows = board ?? this.localLivingClanBoard();
    const { cosmetics, grantedNames } = grantTop3Clanforged(
      rows,
      sanitizeClanCosmetics(this.save.clanCosmetics),
    );
    this.save.clanCosmetics = cosmetics;
    return grantedNames;
  }

  /**
   * Pick a living AI clan near ally CP for practice / AI fallback rivals.
   * Returns null when the world has no usable roster.
   */
  pickLivingAiRival(allyTeamCp: number): {
    clanId: string;
    clanName: string;
    teamCp: number;
    roster: import('./clan').ClanMember[];
  } | null {
    const world = this.ensureLivingAiWorld();
    const hit = pickLivingAiOpponent(world, allyTeamCp, this.rng);
    if (!hit) return null;
    return {
      clanId: hit.clan.id,
      clanName: hit.clan.name,
      teamCp: hit.roster.reduce((s, m) => s + m.cp, 0),
      roster: hit.roster,
    };
  }

  /**
   * Legacy / bad drops may leave wrong-class set pieces equipped.
   * Auto-unequip into bag on load (cannot re-equip); keeps salvage option.
   */
  private stripWrongClassEquipped(): void {
    if (!this.save.classPicked) return;
    const { gear, bag, moved } = unequipWrongClassGear(
      this.save.gear,
      this.save.bag,
      this.save.heroClass,
    );
    if (!moved.length) return;
    this.save.gear = gear;
    this.save.bag = bag;
    this.persist();
  }

  on(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(e: GameEvent): void {
    for (const l of this.listeners) l(e);
  }

  /**
   * Write local storage and schedule a cloud push when the persisted form changed.
   * The 5s boot timer calls this too: an unchanged save does not write or PUT.
   * `pagehide` / `visibilitychange` / `beforeunload` call it so a close flushes.
   */
  persist(): void {
    if (this.persistTimer != null) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    const canon = canonicalSave(this.save);
    if (canon === this.lastCanon) return;
    writeSave(this.storage, this.save);
    this.lastCanon = canonicalSave(this.save);
    scheduleCloudPush(this.storage, this.save);
  }

  /** Mark progress and coalesce disk writes (kills, node clears). */
  private queuePersist(): void {
    if (this.persistTimer != null) return;
    const timer = setTimeout(() => {
      this.persistTimer = null;
      this.persist();
    }, PERSIST_DEBOUNCE_MS);
    this.persistTimer = timer;
    if (typeof timer === 'object' && timer && 'unref' in timer && typeof timer.unref === 'function') {
      timer.unref();
    }
  }

  /** Flush a pending write when the tab is hidden or the page is going away. */
  private bindPersistFlush(): void {
    const g = globalThis as typeof globalThis & {
      window?: Window & { addEventListener?: typeof window.addEventListener };
      document?: Document;
    };
    const target = typeof window !== 'undefined' ? window : g.window;
    const doc = typeof document !== 'undefined' ? document : g.document;
    if (!target || !doc || typeof target.addEventListener !== 'function') return;
    if (typeof doc.addEventListener !== 'function') return;
    const flush = () => this.persist();
    doc.addEventListener('visibilitychange', () => {
      if (doc.hidden) flush();
    });
    target.addEventListener('pagehide', flush);
    target.addEventListener('beforeunload', flush);
    doc.addEventListener('freeze', flush);
  }

  /** Shareable single-line save code (localStorage remains the fast cache). */
  exportSaveCode(): string {
    this.persist();
    return exportSaveCode(toPersistedSave(this.save));
  }

  /**
   * Replace the current save from an Export code.
   * @returns null on success, or an error message.
   */
  importSaveCode(code: string): string | null {
    const result = importSaveCode(code);
    if (!result.ok) return result.error;
    const aligned = alignSaveToGlobalSeason(result.save, seasonNow());
    if (aligned.rolled) {
      this.applySeasonResetRuntime(aligned.save, 'rollover', aligned.grantedNames);
      this.toast('Save imported', 'good');
      return null;
    }
    this.save = aligned.save;
    this.stripWrongClassEquipped();
    this.battle = null;
    this.pvpPlayback = null;
    this.mode = 'camp';
    this.dungeonCtx = null;
    this.lives = MAX_LIVES;
    this.persist();
    this.emit({ t: 'run' });
    this.emit({ t: 'change' });
    this.toast('Save imported', 'good');
    return null;
  }

  changed(): void {
    this.persist();
    this.emit({ t: 'change' });
  }

  toast(text: string, kind: 'good' | 'bad' | 'info' = 'info'): void {
    if (this.quiet) return;
    this.emit({ t: 'toast', text, kind });
  }

  say(text: string): void {
    if (this.quiet) return;
    this.chat.push(text);
    if (this.chat.length > 30) this.chat.shift();
    this.emit({ t: 'chat', text });
  }

  beginQuiet(): void {
    this.quiet = true;
  }

  endQuiet(): void {
    this.quiet = false;
  }

  clearAccumulator(): void {
    this.acc = 0;
  }

  /**
   * Advance battle by one fixed sim step (used by AFK catch-up).
   * Does not apply the rAF dt clamp — callers own the wall-clock budget.
   */
  stepSim(dt: number = STEP): void {
    const b: Battle | null = this.battle;
    if (!b) return;
    b.setSimSpeed(this.speed);
    b.setHandsOff(this.quiet);
    b.setAutoCast(this.autoCast);
    b.update(dt);
    const events = b.drain();
    // Skip per-hit FX during AFK catch-up — resume would flood the scene.
    if (!this.quiet) {
      for (const ev of events) this.emit({ t: 'battle', ev });
    }
    this.processEvents(b, events);
  }

  /**
   * Apply offline / background gains for elapsed wall-clock ms (capped).
   * Campaign chains stages; dungeons finish the current paid run only.
   */
  applyOffline(elapsedMs: number, now = Date.now()): OfflineSummary | null {
    return applyOfflineProgress(this, elapsedMs, now);
  }

  // ---- derived ------------------------------------------------------------

  get totals() {
    return computeHero(this.save.level, this.save.gear, this.save.heroClass, this.save.loadout);
  }

  get cp(): number {
    return this.totals.cp;
  }

  get speed(): number {
    // Clan 4v4 stage playback is locked to 1x (adventure keeps settings.speed).
    if (this.mode === 'pvp') return 1;
    return this.save.settings.speed;
  }

  /** True while a clan 4v4 is on stage — HUD / settings cannot raise battle speed. */
  /** Clan/4v4 stage skip — only after {@link pvpSkipReady} wall time. */
  get canSkipPvpPlayback(): boolean {
    const pb = this.pvpPlayback;
    return !!pb && !pb.finished && pvpSkipReady(pb.wallT);
  }

  get clanFightSpeedLocked(): boolean {
    return this.mode === 'pvp';
  }

  get currentAct(): number {
    return stageToActStage(this.save.currentStage).act;
  }

  get currentStageNo(): number {
    return stageToActStage(this.save.currentStage).stage;
  }

  heroInput(): HeroInput {
    const t = this.totals;
    return {
      level: this.save.level,
      heroClass: this.save.heroClass,
      stats: t.stats,
      effects: t.effects,
      loadout: this.save.loadout.filter((id) => isUnlocked(id, this.save.level)),
      primary: this.save.primary,
    };
  }

  /** Season / new-save class pick. Locked afterward until character reset. */
  pickClass(heroClass: HeroClass): boolean {
    if (this.save.classPicked) return false;
    this.save.heroClass = heroClass;
    this.save.classPicked = true;
    this.save.gear = starterGear(heroClass);
    this.save.loadout = [...DEFAULT_LOADOUT[heroClass]];
    this.save.seenSkills = [...DEFAULT_LOADOUT[heroClass]];
    this.save.primary = null;
    this.say(`${heroClass} chosen. Class is locked until character reset.`);
    this.changed();
    if (this.save.clan) this.syncPlayerClanMember();
    return true;
  }

  /** Nodes shown on the progress track. */
  get trackNodes(): NodeType[] {
    return this.battle ? this.battle.run.nodes.map((n) => n.type) : STAGE_NODES;
  }

  get title(): string {
    if (this.mode === 'pvp') return 'Clan 4v4';
    if (this.mode === 'dungeon' && this.dungeonCtx) {
      if (this.dungeonCtx.clanRaid) return 'Clan Raid';
      if (this.dungeonCtx.clanDungeonRaid) {
        const floor = this.battle ? this.battle.nodeIndex + 1 : 1;
        const maxF = this.dungeonCtx.dungeon.floors;
        return `${this.dungeonCtx.dungeon.name} F${Math.min(maxF, floor)}`;
      }
      const floor = this.battle ? this.battle.nodeIndex + 1 : 1;
      const maxF = this.dungeonCtx.dungeon.floors;
      return `${this.dungeonCtx.dungeon.name} F${Math.min(maxF, floor)}`;
    }
    return stageTitle(this.currentAct, this.currentStageNo);
  }

  get progressPct(): number {
    if (this.battle) return this.battle.progressPct;
    return Math.round((this.save.nodeProgress / STAGE_NODES.length) * 100);
  }

  get currentNodeIndex(): number {
    if (this.battle) return this.battle.nodeIndex;
    return this.save.nodeProgress;
  }

  get inBattle(): boolean {
    return (this.mode !== 'camp' && !!this.battle) || this.mode === 'pvp';
  }

  /**
   * Best unresolved weapon/gear drop to show on the battlefield floor.
   * Dungeon: best of loot gathered this run. Stage: best pending piece from this fight.
   * Clears when the drop is resolved, the player leaves, or the run ends.
   */
  get floorDrop(): Item | null {
    if (this.quiet) return null;
    const ctx = {
      level: this.save.level,
      gear: this.save.gear,
      heroClass: this.save.heroClass,
      loadout: this.save.loadout,
    };
    if (this.mode === 'dungeon' && this.dungeonCtx && !this.dungeonCtx.clanRaid) {
      return pickBestFloorDrop(this.dungeonCtx.loot, ctx);
    }
    if (this.mode === 'stage' && this.battle) {
      return pickBestFloorDrop(this.save.pending, ctx);
    }
    return null;
  }

  /**
   * Click-pickup for the floor drop: bag it immediately with no compare queue.
   * Unclicked loot still uses the existing pending / result-sheet flow.
   */
  pickupFloorDrop(): boolean {
    const item = this.floorDrop;
    if (!item) return false;
    if (this.mode === 'dungeon' && this.dungeonCtx && !this.dungeonCtx.clanRaid) {
      const idx = this.dungeonCtx.loot.findIndex((i) => i.id === item.id);
      if (idx < 0) return false;
      this.dungeonCtx.loot.splice(idx, 1);
      (this.dungeonCtx.picked ??= []).push(item);
      this.storeClickedDrop(item);
      return true;
    }
    if (this.mode === 'stage' && this.save.pending.some((i) => i.id === item.id)) {
      this.save.pending = this.save.pending.filter((i) => i.id !== item.id);
      this.storeClickedDrop(item);
      return true;
    }
    return false;
  }

  /** Bag a clicked floor drop. Full bags salvage, matching Keep in bag. */
  private storeClickedDrop(item: Item): void {
    if (this.save.bag.length >= BAG_CAP) {
      this.applySalvage(item);
      this.toast('Bag full: item salvaged', 'info');
    } else {
      this.save.bag.push(item);
    }
    this.changed();
  }

  private dungeonRunLoot(ctx: DungeonCtx): Item[] {
    return [...(ctx.picked ?? []), ...ctx.loot];
  }

  get bg() {
    if (this.mode === 'pvp') return 'clan';
    if (this.battle) return this.battle.run.bg;
    return getAct(this.currentAct).bg;
  }

  // ---- loop ---------------------------------------------------------------

  tick(dtReal: number): void {
    if (this.mode === 'camp' && !this.battle && !this.paused) {
      this.accrueCampChestNow();
    }
    if (this.mode === 'pvp' && this.pvpPlayback && !this.paused) {
      this.tickPvp(dtReal);
      return;
    }
    if (!this.battle || this.paused) return;
    this.acc += Math.min(dtReal, 0.25) * this.speed;
    let guard = 0;
    while (this.acc >= STEP && guard < 12) {
      this.acc -= STEP;
      guard += 1;
      const b: Battle | null = this.battle;
      if (!b) break;
      b.setSimSpeed(this.speed);
      b.setHandsOff(this.quiet);
      b.setAutoCast(this.autoCast);
      b.update(STEP);
      const events = b.drain();
      for (const ev of events) this.emit({ t: 'battle', ev });
      this.processEvents(b, events);
      if (this.battle !== b) {
        this.acc = 0;
        break;
      }
    }
  }

  private processEvents(b: Battle, events: BattleEvent[]): void {
    for (const ev of events) {
      if (this.battle !== b) return;
      switch (ev.t) {
        case 'kill':
          this.onKill(ev);
          break;
        case 'nodeClear':
          this.onNodeClear(ev.index, ev.type);
          break;
        case 'runClear':
          this.onRunClear();
          return;
        case 'heroDeath':
          this.onHeroDeath();
          return;
        case 'skill':
          if (ev.clean) this.bumpDaily('cleanCasts');
          break;
        case 'brace':
          this.bumpDaily('braces');
          break;
        default:
          break;
      }
    }
  }

  private onKill(ev: Extract<BattleEvent, { t: 'kill' }>): void {
    this.save.gold += ev.gold;
    this.queuePersist();
    if (this.dungeonCtx) this.dungeonCtx.xp += ev.xp;
    this.gainXp(ev.xp);
    if (this.mode === 'stage' && ev.role === 'elite' && this.rng.chance(0.12)) {
      this.dropFromStage('stage-elite');
    }
  }

  private onNodeClear(index: number, type: NodeType): void {
    if (this.mode === 'stage') {
      this.save.nodeProgress = Math.min(index + 1, STAGE_NODES.length - 1);
      this.queuePersist();
    } else if (this.mode === 'dungeon' && this.dungeonCtx && type !== 'camp') {
      const ctx = this.dungeonCtx;
      // Clan Raid: no gear — seals/fragments award on clear only.
      if (!ctx.clanRaid) {
        const source = this.dungeonDropSource(ctx.dungeon, type);
        const drops = type === 'boss' ? 2 : 1;
        for (let i = 0; i < drops; i++) {
          ctx.loot.push(this.rollDungeonItem(ctx.dungeon, index + 1, source));
        }
      }
      this.say(
        ctx.clanRaid
          ? 'Raid boss staggered…'
          : ctx.clanDungeonRaid
            ? `${ctx.dungeon.name} floor ${index + 1} cleared.`
            : `Floor ${index + 1} cleared.`,
      );
    }
  }

  private onHeroDeath(): void {
    const b = this.battle;
    if (!b) return;
    this.lives -= 1;
    this.fightDeaths += 1;
    if (this.lives > 0) {
      const lifeWord = this.lives === 1 ? 'life' : 'lives';
      this.say(`Life spent. ${this.lives} ${lifeWord} left.`);
      if (!this.quiet) this.toast(`Life spent. ${this.lives} ${lifeWord} left`, 'info');
      b.revive();
      this.emit({ t: 'change' });
      return;
    }
    this.say('Out of lives. Returning to camp.');
    if (this.mode === 'dungeon' && this.dungeonCtx) {
      const ctx = this.dungeonCtx;
      this.dungeonCtx = null;
      const clanDice = ctx.clanDungeonRaid ? this.settleClanDungeonLoot(ctx.loot) : null;
      const failLoot = ctx.clanRaid ? [] : clanDice ? clanDice.kept : ctx.loot;
      const fightLoot = ctx.clanRaid ? [] : [...(ctx.picked ?? []), ...failLoot];
      const failNote = ctx.clanRaid
        ? 'Out of lives. No seals this attempt.'
        : ctx.clanDungeonRaid
          ? 'You ran out of lives. Kept loot is yours. Lost rolls are destroyed.'
          : 'You ran out of lives. Loot gathered so far is yours.';
      const fight = this.captureActFight({
        kind: ctx.clanRaid ? 'clanRaid' : 'dungeon',
        title: ctx.clanRaid ? 'Clan Raid - Failed' : `${ctx.dungeon.name} - Failed`,
        success: false,
        loot: fightLoot,
        note: failNote,
      });
      this.endRun();
      if (ctx.clanRaid) {
        this.emit({
          t: 'result',
          result: {
            kind: 'clanRaid',
            title: 'Clan Raid - Failed',
            success: false,
            loot: [],
            xp: ctx.xp,
            note: failNote,
            fight,
          },
        });
      } else {
        this.emit({
          t: 'result',
          result: {
            kind: 'dungeon',
            title: `${ctx.dungeon.name} - Failed`,
            success: false,
            loot: failLoot,
            xp: ctx.xp,
            note: failNote,
            fight,
            lootRolls: clanDice?.rolls,
            // Failed runs never show the Dungeon chest reel.
            skipChestReveal: true,
          },
        });
      }
    } else {
      const act = this.currentAct;
      const stage = this.currentStageNo;
      const title = stageTitle(act, stage);
      const yourCp = this.cp;
      const recCp = stageRecCp(act, stage);
      const underpowered = yourCp < recCp;
      const farmHint = underpowered ? 'CP is under this stage.' : undefined;
      const fight = this.captureActFight({
        kind: 'stage',
        title,
        success: false,
        loot: this.fightLoot,
        note: 'Out of lives. Stage progress is kept.',
      });
      this.endRun();
      this.emit({
        t: 'result',
        result: {
          kind: 'stageFailed',
          title,
          success: false,
          loot: [],
          xp: 0,
          note: 'Out of lives. Stage progress is kept.',
          yourCp,
          recCp,
          farmHint,
          fight,
        },
      });
    }
  }

  private onRunClear(): void {
    if (this.mode === 'stage') this.onStageClear();
    else if (this.mode === 'dungeon') this.onDungeonClear();
  }

  private onStageClear(): void {
    const idx = this.save.currentStage;
    const { act, stage } = stageToActStage(idx);
    const first = idx === this.save.stagesCleared && idx < PLAYABLE_STAGES;
    const title = stageTitle(act, stage);
    this.dropFromStage('stage-boss');
    this.say(`${title} cleared!`);
    this.save.nodeProgress = 0;
    let actCleared = false;
    if (first) {
      this.save.stagesCleared += 1;
      this.save.crystals += 20;
      this.bumpDaily('stages');
      this.toast(`Stage ${act}-${stage} cleared  +20 crystals`, 'good');
      actCleared = this.save.stagesCleared % STAGES_PER_ACT === 0;
    } else {
      this.bumpDaily('stages');
      this.toast(`Stage ${act}-${stage} cleared`, 'good');
    }
    this.save.currentStage = first ? Math.min(this.save.stagesCleared, PLAYABLE_STAGES - 1) : idx;

    const fight = this.captureActFight({
      kind: 'stage',
      title: actCleared ? `Act ${act} Cleared` : title,
      success: true,
      loot: this.fightLoot,
    });

    if (actCleared) {
      const a = getAct(act);
      const nextPlayable = ACTS.some((x) => x.id === act + 1);
      this.say(`${a.name} cleared. ${a.dungeon?.name ?? 'Dungeon'} is open.`);
      this.emit({
        t: 'result',
        result: {
          kind: 'actClear',
          title: `Act ${act} Cleared`,
          success: true,
          loot: [],
          xp: 0,
          note: nextPlayable ? `Act ${act + 1} is open.` : `${a.dungeon?.name ?? 'The dungeon'} is open.`,
          fight,
        },
      });
    } else if (!this.quiet) {
      // Interactive play: compact last-fight sheet. Offline catch-up skips the modal.
      this.emit({
        t: 'result',
        result: {
          kind: 'stageClear',
          title,
          success: true,
          loot: [],
          xp: 0,
          fight,
        },
      });
    }
    this.persist();
    if (this.quiet) {
      this.startStage();
      return;
    }
    if (actCleared) {
      this.endRun();
      return;
    }
    if (this.save.settings.repeatStage) {
      this.save.currentStage = idx;
      this.save.nodeProgress = 0;
      this.startStage();
      return;
    }
    if (!first) {
      const cap = Math.min(this.save.stagesCleared, PLAYABLE_STAGES - 1);
      this.save.currentStage = Math.min(idx + 1, cap);
    }
    this.endRun();
  }

  private onDungeonClear(): void {
    const ctx = this.dungeonCtx;
    if (!ctx) return;
    if (ctx.clanRaid) {
      this.onClanRaidClear(ctx);
      return;
    }
    const rec = this.save.dungeons[ctx.dungeon.id] ?? { cleared: false, clears: 0 };
    rec.cleared = true;
    rec.clears += 1;
    this.save.dungeons[ctx.dungeon.id] = rec;
    this.resolveNightscarPity(ctx.dungeon, this.dungeonRunLoot(ctx));
    this.bumpDaily('dungeons');
    this.advanceTutorial('adventure');
    const clanDice = ctx.clanDungeonRaid ? this.settleClanDungeonLoot(ctx.loot) : null;
    const kept = clanDice ? clanDice.kept : ctx.loot;
    const fightLoot = [...(ctx.picked ?? []), ...kept];
    const note = ctx.clanDungeonRaid
      ? 'Each item rolled 1–100. 51+ kept. 50 and below destroyed.'
      : rec.clears === SWEEP_UNLOCK_CLEARS
        ? `Sweep unlocked: loot instantly for ${
            isAscendedDungeon(ctx.dungeon)
              ? formatAscendedEntryCost()
              : formatDungeonKeyCost(dungeonKeyCost(ctx.dungeon.actId))
          }.`
        : rec.clears < SWEEP_UNLOCK_CLEARS
          ? `Sweep unlocks after ${SWEEP_UNLOCK_CLEARS} clears (${rec.clears}/${SWEEP_UNLOCK_CLEARS}).`
          : undefined;
    const fight = this.captureActFight({
      kind: 'dungeon',
      title: `${ctx.dungeon.name} - Cleared`,
      success: true,
      loot: fightLoot,
      note,
    });
    this.dungeonCtx = null;
    this.endRun();
    this.say(`${ctx.dungeon.name} cleared!`);
    this.emit({
      t: 'result',
      result: {
        kind: 'dungeon',
        title: `${ctx.dungeon.name} - Cleared`,
        success: true,
        loot: kept,
        xp: ctx.xp,
        note,
        fight,
        lootRolls: clanDice?.rolls,
        skipChestReveal: this.quiet || undefined,
      },
    });
    this.changed();
  }

  private onClanRaidClear(ctx: DungeonCtx): void {
    const reward = rollClanRaidReward(this.rng);
    this.save.ascendedSeals += reward.ascendedSeals;
    this.save.ascendedSealFragments += reward.ascendedSealFragments;
    const label = formatClanRaidReward(reward);
    const note = `${label}. Craft fragments into Seals in Adventure (5 → 1).`;
    const fight = this.captureActFight({
      kind: 'clanRaid',
      title: 'Clan Raid - Cleared',
      success: true,
      loot: [],
      note,
    });
    this.dungeonCtx = null;
    this.endRun();
    this.say(`Clan Raid cleared! ${label}.`);
    this.toast(label, 'good');
    this.emit({
      t: 'result',
      result: {
        kind: 'clanRaid',
        title: 'Clan Raid - Cleared',
        success: true,
        loot: [],
        xp: ctx.xp,
        ascendedSeals: reward.ascendedSeals,
        ascendedSealFragments: reward.ascendedSealFragments,
        note,
        fight,
      },
    });
    this.changed();
  }

  private endRun(): void {
    this.battle = null;
    this.mode = 'camp';
    this.acc = 0;
    this.save.campChestAt = Date.now();
    this.changed();
    this.emit({ t: 'run' });
  }

  /** Accrue camp chest from last stamp while idle at camp. */
  accrueCampChestNow(now = Date.now()): void {
    if (this.mode !== 'camp' || this.battle) return;
    const elapsed = Math.max(0, now - (this.save.campChestAt || now));
    if (elapsed <= 0) return;
    const next = accrueCampChest(
      { campChestMs: this.save.campChestMs, campChestAt: this.save.campChestAt },
      elapsed,
      now,
    );
    if (next.campChestMs === this.save.campChestMs && next.campChestAt === this.save.campChestAt) return;
    this.save.campChestMs = next.campChestMs;
    this.save.campChestAt = next.campChestAt;
    this.emit({ t: 'change' });
  }

  get campChestMs(): number {
    return Math.min(CAMP_CHEST_CAP_MS, Math.max(0, this.save.campChestMs));
  }

  get campChestFill(): number {
    return campChestFillPct(this.campChestMs);
  }

  get campChestGoldPreview(): number {
    return campChestGoldForMs(this.campChestMs, this.save.currentStage);
  }

  /** Open the camp chest for gold only. */
  openCampChest(): number {
    this.accrueCampChestNow();
    const { gold, state } = claimCampChestGold(
      { campChestMs: this.save.campChestMs, campChestAt: this.save.campChestAt },
      this.save.currentStage,
    );
    this.save.campChestMs = state.campChestMs;
    this.save.campChestAt = state.campChestAt;
    if (gold > 0) {
      this.save.gold += gold;
      this.toast(`Camp chest. +${gold} gold`, 'good');
      this.say(`Camp chest. +${gold} gold.`);
    }
    this.changed();
    return gold;
  }

  // ---- XP -----------------------------------------------------------------

  gainXp(amount: number): void {
    const before = this.save.level;
    const res = addXp(this.save.level, this.save.xp, amount);
    this.save.level = res.level;
    this.save.xp = res.xp;
    if (res.levelsGained > 0) {
      const newSkills = skillsForClass(this.save.heroClass)
        .map((s) => s.id)
        .filter((id) => SKILL_BY_ID[id].unlockLevel > before && SKILL_BY_ID[id].unlockLevel <= res.level);
      this.refreshBattleHero(true);
      this.say(`Level ${res.level}.`);
      this.emit({ t: 'levelUp', level: res.level, newSkills });
      for (const id of newSkills) this.say(`New skill: ${SKILL_BY_ID[id].name}.`);
      this.persist();
    }
    this.emit({ t: 'change' });
  }

  refreshBattleHero(healFull = false): void {
    const b = this.battle;
    if (!b) return;
    const input = this.heroInput();
    const oldMax = b.hero.maxHp;
    b.heroInput = input;
    b.hero.maxHp = input.stats.hp;
    b.hero.maxEnergy = maxEnergy(input.level);
    b.hero.hp = healFull ? b.hero.maxHp : Math.min(b.hero.maxHp, (b.hero.hp / oldMax) * b.hero.maxHp);
    b.hero.energy = Math.min(b.hero.energy, b.hero.maxEnergy);
  }

  // ---- runs ---------------------------------------------------------------

  buildStageRun(index: number, startNode: number): RunDef {
    const { act, stage } = stageToActStage(index);
    const a = getAct(act);
    const tier = stageTier(act, stage);
    const rec = stageRecLevel(act, stage);
    return {
      kind: 'stage',
      title: stageTitle(act, stage),
      bg: a.bg,
      actId: act,
      nodes: STAGE_NODES.map((type) => ({ type, tier, recLevel: rec })),
      trash: a.trash,
      elite: a.elite,
      boss: a.boss,
      startNode,
      // Full Energy when leaving camp into a stage (was 0.5 by older GDD; Ryan wants full).
      startEnergy: 1,
      walkTime: 2.2,
    };
  }

  buildDungeonRun(d: DungeonDef): RunDef {
    const a = getAct(d.actId);
    const ascended = isAscendedDungeon(d);
    const raid = isClanRaidDungeon(d);
    const clanDungeon = isClanDungeonRaidDungeon(d);
    const bump = ascended ? ASCENDED_TIER_BUMP : raid ? CLAN_RAID_TIER_BUMP : 0;
    const baseTier = stageTier(d.actId, 5) + 0.3 + bump;
    const rec = stageRecLevel(d.actId, 5);
    const nodes = raid
      ? ([{ type: 'boss' as const, tier: baseTier + CLAN_RAID_BOSS_TIER_EXTRA, recLevel: rec }] as const)
      : Array.from({ length: d.floors }, (_, i) => {
          const floor = i + 1;
          const type: NodeType = floor === d.floors ? 'boss' : floor === 5 ? 'miniboss' : 'trash';
          return { type, tier: baseTier + i * 0.12, recLevel: rec };
        });
    return {
      kind: 'dungeon',
      title: d.name,
      bg: raid || clanDungeon ? 'clan' : a.bg,
      actId: d.actId,
      nodes: [...nodes],
      trash: a.trash,
      elite: a.elite,
      boss: a.boss,
      startNode: 0,
      startEnergy: 1,
      walkTime: raid ? 0.8 : 1.3,
    };
  }

  startStage(): void {
    const idx = this.save.currentStage;
    const nodes = STAGE_NODES.length;
    const start = this.save.nodeProgress >= nodes ? 0 : this.save.nodeProgress;
    const run = this.buildStageRun(idx, start);
    this.resetFightTracking();
    this.battle = new Battle(run, this.heroInput(), this.rng);
    this.battle.setAutoCast(this.autoCast);
    this.mode = 'stage';
    this.lives = MAX_LIVES;
    this.acc = 0;
    this.emit({ t: 'run' });
    this.emit({ t: 'change' });
  }

  startBattle(): void {
    this.advanceTutorial('battle');
    if (!this.save.classPicked) {
      this.toast('Pick a class first', 'info');
      return;
    }
    if (this.mode === 'pvp') {
      if (this.canSkipPvpPlayback) this.finishPvpPlayback();
      else this.toast('Skip unlocks after 15s', 'info');
      return;
    }
    if (this.battle && this.mode !== 'camp') return;
    this.startStage();
    this.say(`Entering ${this.title}.`);
  }

  retreat(): void {
    if (this.mode === 'pvp') {
      if (this.canSkipPvpPlayback) this.finishPvpPlayback();
      else this.toast('Skip unlocks after 15s', 'info');
      return;
    }
    if (!this.battle) return;
    this.dungeonCtx = null;
    this.endRun();
    this.say('You retreat to camp.');
  }

  forceCast(): boolean {
    return this.battle?.forceCastPrimary() ?? false;
  }

  /** Manual HUD skill tap (cooldown, energy, and clean-cast rules). */
  castSkill(id: SkillId): boolean {
    return this.battle?.forceCastSkill(id) ?? false;
  }

  /** Tap the brace windup. False when no window is open. */
  brace(): boolean {
    return this.battle?.tryBrace() ?? false;
  }

  /** True once Act 1 is cleared and the AUTO control may be used. */
  get autoCastUnlocked(): boolean {
    return autoCastUnlocked(this.save.stagesCleared);
  }

  /** Persist and apply the AUTO skill-cast toggle (default ON after unlock). */
  toggleAutoCast(): void {
    if (!this.autoCastUnlocked) return;
    this.save.settings.autoCast = !this.save.settings.autoCast;
    this.battle?.setAutoCast(this.autoCast);
    // Persist without a full pane rebuild — updateHud already mirrors auto-on/off
    // every frame, and a mid-tap render was eating touch clicks.
    this.persist();
  }

  /** Effective AUTO: saved preference after Act 1, otherwise forced off. */
  get autoCast(): boolean {
    return this.autoCastUnlocked && this.save.settings.autoCast;
  }

  toggleRepeatStage(): void {
    this.save.settings.repeatStage = !this.save.settings.repeatStage;
    this.changed();
  }

  selectStage(index: number): boolean {
    if (index < 0 || index >= PLAYABLE_STAGES || index > this.save.stagesCleared) return false;
    if (this.mode === 'dungeon') return false;
    this.save.currentStage = index;
    this.save.nodeProgress = 0;
    this.advanceTutorial('adventure');
    if (this.mode === 'stage') this.startStage();
    this.changed();
    return true;
  }

  // ---- dungeons -----------------------------------------------------------

  dungeonUnlocked(d: DungeonDef): boolean {
    return this.save.stagesCleared >= d.actId * STAGES_PER_ACT;
  }

  dungeonCleared(d: DungeonDef): boolean {
    return !!this.save.dungeons[d.id]?.cleared;
  }

  /** Sweep unlocks only after this dungeon has been fully cleared N times. */
  dungeonSweepUnlocked(d: DungeonDef): boolean {
    return (this.save.dungeons[d.id]?.clears ?? 0) >= SWEEP_UNLOCK_CLEARS;
  }

  dungeonClearCount(d: DungeonDef): number {
    return this.save.dungeons[d.id]?.clears ?? 0;
  }

  /** True when the player has enough dungeon keys for this act’s Enter/Sweep cost. */
  canAffordDungeonKeys(actId: number): boolean {
    this.refreshKeys();
    return this.save.keys >= dungeonKeyCost(actId);
  }

  /** How many more keys fit under the pouch cap. */
  dungeonKeyRoom(): number {
    this.refreshKeys();
    return Math.max(0, KEY_CAP - this.save.keys);
  }

  /** Crystal cost to buy `count` dungeon keys (explicit purchase — never a silent bypass). */
  crystalCostForDungeonKeys(count: number): number {
    return Math.max(0, Math.floor(count)) * DUNGEON_CRYSTAL_COST_PER_KEY;
  }

  /**
   * Buy dungeon keys with Crystals. Keys only — does not enter/sweep.
   * Returns an error string, or null on success.
   */
  buyDungeonKeys(count: number, now = Date.now()): string | null {
    this.refreshKeys(now);
    this.refreshCrystalKeyDay(now);
    const n = Math.floor(count);
    if (n < 1) return 'Pick at least 1 Key to buy.';
    const left = CRYSTAL_KEY_DAY_CAP - this.save.crystalKeysBoughtToday;
    if (left <= 0) return `Daily cap (${CRYSTAL_KEY_DAY_CAP}).`;
    if (n > left) return `Daily cap (${left} left).`;
    const room = this.dungeonKeyRoom();
    if (n > room) return `Key pouch full (${this.save.keys}/${KEY_CAP}).`;
    const cost = this.crystalCostForDungeonKeys(n);
    if (this.save.crystals < cost) {
      return `Need ${cost} Crystals (you have ${this.save.crystals}).`;
    }
    this.save.crystals -= cost;
    this.save.keys += n;
    this.save.crystalKeysBoughtToday += n;
    this.toast(`Bought ${formatDungeonKeyCost(n)} for ${cost} Crystals`, 'good');
    this.changed();
    return null;
  }

  /** Ascended Nightscar: seals (keys only if ASCENDED_NIGHTSCAR_KEY_COST > 0). */
  canAffordAscendedEntry(): boolean {
    this.refreshKeys();
    if (this.save.ascendedSeals < ASCENDED_NIGHTSCAR_SEAL_COST) return false;
    if (ASCENDED_NIGHTSCAR_KEY_COST > 0 && this.save.keys < ASCENDED_NIGHTSCAR_KEY_COST) {
      return false;
    }
    return true;
  }

  ascendedUnlocked(): boolean {
    return this.dungeonUnlocked(getDungeon('nightscar-apex'));
  }

  refreshKeys(now = Date.now()): void {
    const s = this.save;
    if (s.keys >= KEY_CAP) {
      s.keysAt = now;
      return;
    }
    const n = Math.floor((now - s.keysAt) / KEY_REGEN_MS);
    if (n > 0) {
      s.keys = Math.min(KEY_CAP, s.keys + n);
      s.keysAt = s.keys >= KEY_CAP ? now : s.keysAt + n * KEY_REGEN_MS;
    }
  }

  nextKeyInMs(now = Date.now()): number {
    return msUntilNextKey(this.save.keys, this.save.keysAt, now);
  }

  /** Spend keys only — crystals never bypass; buy keys via `buyDungeonKeys` first. */
  private payDungeonEntry(actId: number): boolean {
    this.refreshKeys();
    const keysNeeded = dungeonKeyCost(actId);
    if (this.save.keys >= keysNeeded) {
      this.save.keys -= keysNeeded;
      return true;
    }
    this.toast(`Need ${formatDungeonKeyCost(keysNeeded)} to enter or Sweep`, 'bad');
    return false;
  }

  private payAscendedEntry(): boolean {
    this.refreshKeys();
    const cost = formatAscendedEntryCost();
    if (this.save.ascendedSeals < ASCENDED_NIGHTSCAR_SEAL_COST) {
      this.toast(`Need ${cost} (you have ${this.save.ascendedSeals} seals)`, 'bad');
      return false;
    }
    if (ASCENDED_NIGHTSCAR_KEY_COST > 0 && this.save.keys < ASCENDED_NIGHTSCAR_KEY_COST) {
      this.toast(`Need ${cost} (you have ${this.save.keys} keys)`, 'bad');
      return false;
    }
    this.save.ascendedSeals -= ASCENDED_NIGHTSCAR_SEAL_COST;
    if (ASCENDED_NIGHTSCAR_KEY_COST > 0) {
      this.save.keys -= ASCENDED_NIGHTSCAR_KEY_COST;
    }
    return true;
  }

  startDungeon(id: string): boolean {
    if (id === ASCENDED_NIGHTSCAR.id) return this.startAscendedDungeon();
    if (isClanRaidDungeon({ id })) return this.startClanRaid() === null;
    if (isClanDungeonRaidDungeon({ id })) {
      return this.startClanDungeonRaid(clanDungeonRaidTierOf({ id }) ?? 1) === null;
    }
    const d = getDungeon(id);
    if (!this.dungeonUnlocked(d)) {
      this.toast(`Clear Act ${d.actId} to unlock ${d.name}`, 'bad');
      return false;
    }
    if (this.mode === 'dungeon') return false;
    if (!this.payDungeonEntry(d.actId)) return false;
    this.resetFightTracking();
    this.dungeonCtx = { dungeon: d, loot: [], xp: 0 };
    this.battle = new Battle(this.buildDungeonRun(d), this.heroInput(), this.rng);
    this.battle.setAutoCast(this.autoCast);
    this.mode = 'dungeon';
    this.lives = MAX_LIVES;
    this.acc = 0;
    this.advanceTutorial('adventure');
    this.say(`Entering ${d.name}.`);
    this.emit({ t: 'run' });
    this.changed();
    return true;
  }

  /** Ascended Nightscar Enter — 1 Ascended Seal (no key surcharge). */
  startAscendedDungeon(): boolean {
    const d = ASCENDED_NIGHTSCAR;
    if (!this.ascendedUnlocked()) {
      this.toast('Clear Nightscar Depths to unlock Ascended Nightscar', 'bad');
      return false;
    }
    if (this.mode === 'dungeon' || this.mode === 'pvp') return false;
    if (this.battle) {
      this.toast('Retreat to camp first', 'bad');
      return false;
    }
    if (!this.payAscendedEntry()) return false;
    this.resetFightTracking();
    this.dungeonCtx = { dungeon: d, loot: [], xp: 0, ascended: true };
    this.battle = new Battle(this.buildDungeonRun(d), this.heroInput(), this.rng);
    this.battle.setAutoCast(this.autoCast);
    this.mode = 'dungeon';
    this.lives = MAX_LIVES;
    this.acc = 0;
    this.say(`Entering Ascended Nightscar (−${formatAscendedEntryCost()}).`);
    this.emit({ t: 'run' });
    this.changed();
    return true;
  }

  sweepDungeon(id: string): boolean {
    if (id === ASCENDED_NIGHTSCAR.id) return this.sweepAscendedDungeon();
    if (isClanDungeonRaidDungeon({ id }) || isClanRaidDungeon({ id })) {
      this.toast(`${isClanRaidDungeon({ id }) ? 'Clan Raid' : getDungeon(id).name} has no Sweep`, 'bad');
      return false;
    }
    const d = getDungeon(id);
    if (!this.dungeonSweepUnlocked(d)) {
      const n = this.dungeonClearCount(d);
      this.toast(
        `Clear this dungeon ${SWEEP_UNLOCK_CLEARS} times to unlock Sweep (${n}/${SWEEP_UNLOCK_CLEARS})`,
        'bad',
      );
      return false;
    }
    if (this.mode === 'dungeon') return false;
    if (!this.payDungeonEntry(d.actId)) return false;
    const loot: Item[] = [];
    let xp = 0;
    const baseTier = stageTier(d.actId, 5) + 0.3;
    for (let floor = 1; floor <= d.floors; floor++) {
      const type: NodeType = floor === d.floors ? 'boss' : floor === 5 ? 'miniboss' : 'trash';
      const source = this.dungeonDropSource(d, type);
      const drops = type === 'boss' ? 2 : 1;
      for (let i = 0; i < drops; i++) loot.push(this.rollDungeonItem(d, floor, source));
      const tier = baseTier + (floor - 1) * 0.12;
      const sc = (role: 'trash' | 'elite' | 'boss') => enemyScale(tier, role).xp;
      xp +=
        type === 'boss'
          ? sc('boss') + 2 * sc('trash') * 0.8
          : type === 'miniboss'
            ? sc('elite') + 3 * sc('trash')
            : 4 * sc('trash');
    }
    xp = Math.round(xp);
    const dc = this.save.dungeons[d.id];
    if (dc) dc.clears += 1;
    this.resolveNightscarPity(d, loot);
    this.gainXp(xp);
    this.say(`Swept ${d.name}.`);
    const fight = summaryFromAct({
      kind: 'dungeon',
      title: `${d.name} - Sweep`,
      success: true,
      duration: 0,
      accum: {
        damageHero: 0,
        allyDamage: new Map(),
        kills: [],
        allyDowns: [],
        heroDeaths: 0,
        loot,
      },
      heroName: this.heroFightName(),
      heroClass: this.save.heroClass,
      loot,
      note: 'Loot only.',
    });
    this.lastFight = fight;
    this.emit({
      t: 'result',
      result: {
        kind: 'dungeon',
        title: `${d.name} - Sweep`,
        success: true,
        loot,
        xp,
        fight,
        note: 'Loot only.',
        sweep: true,
        skipChestReveal: this.quiet || undefined,
      },
    });
    this.changed();
    return true;
  }

  /** Ascended Nightscar Sweep — same premium cost as Enter. */
  sweepAscendedDungeon(): boolean {
    const d = ASCENDED_NIGHTSCAR;
    if (!this.dungeonSweepUnlocked(d)) {
      const n = this.dungeonClearCount(d);
      this.toast(
        `Clear Ascended Nightscar ${SWEEP_UNLOCK_CLEARS} times to unlock Sweep (${n}/${SWEEP_UNLOCK_CLEARS})`,
        'bad',
      );
      return false;
    }
    if (this.mode === 'dungeon' || this.mode === 'pvp' || this.battle) return false;
    if (!this.payAscendedEntry()) return false;
    const loot: Item[] = [];
    let xp = 0;
    const baseTier = stageTier(d.actId, 5) + 0.3 + ASCENDED_TIER_BUMP;
    for (let floor = 1; floor <= d.floors; floor++) {
      const type: NodeType = floor === d.floors ? 'boss' : floor === 5 ? 'miniboss' : 'trash';
      const source = this.dungeonDropSource(d, type);
      const drops = type === 'boss' ? 2 : 1;
      for (let i = 0; i < drops; i++) loot.push(this.rollDungeonItem(d, floor, source));
      const tier = baseTier + (floor - 1) * 0.12;
      const sc = (role: 'trash' | 'elite' | 'boss') => enemyScale(tier, role).xp;
      xp +=
        type === 'boss'
          ? sc('boss') + 2 * sc('trash') * 0.8
          : type === 'miniboss'
            ? sc('elite') + 3 * sc('trash')
            : 4 * sc('trash');
    }
    xp = Math.round(xp);
    const dc = this.save.dungeons[d.id] ?? { cleared: true, clears: 0 };
    dc.cleared = true;
    dc.clears += 1;
    this.save.dungeons[d.id] = dc;
    this.resolveNightscarPity(d, loot);
    this.gainXp(xp);
    this.say(`Swept Ascended Nightscar.`);
    const fight = summaryFromAct({
      kind: 'dungeon',
      title: `${d.name} - Sweep`,
      success: true,
      duration: 0,
      accum: {
        damageHero: 0,
        allyDamage: new Map(),
        kills: [],
        allyDowns: [],
        heroDeaths: 0,
        loot,
      },
      heroName: this.heroFightName(),
      heroClass: this.save.heroClass,
      loot,
      note: 'Loot only.',
    });
    this.lastFight = fight;
    this.emit({
      t: 'result',
      result: {
        kind: 'dungeon',
        title: `${d.name} - Sweep`,
        success: true,
        loot,
        xp,
        fight,
        note: 'Loot only.',
        sweep: true,
        skipChestReveal: this.quiet || undefined,
      },
    });
    this.changed();
    return true;
  }

  // ---- loot ---------------------------------------------------------------

  private stageGearLevel(): number {
    const { act, stage } = stageToActStage(this.save.currentStage);
    const [lo, hi] = getAct(act).dungeon?.glBand ?? [1, 2];
    return Math.round(lo + ((hi - lo) * (stage - 1)) / (STAGES_PER_ACT - 1));
  }

  private dropFromStage(source: DropSource): void {
    const item = rollItem(this.rng, {
      gearLevel: this.stageGearLevel(),
      rarity: rollRarity(this.rng, source),
      heroClass: this.save.heroClass,
    });
    this.fightLoot.push(item);
    this.queueLoot([item]);
  }

  private resetFightTracking(): void {
    this.fightLoot = [];
    this.fightDeaths = 0;
  }

  private heroFightName(): string {
    const clan = this.save.clan;
    const me = clan?.members.find((m) => m.isPlayer);
    return me?.name?.trim() || 'You';
  }

  /** Snapshot Act/dungeon/raid combat into lastFight + return for RunResult. */
  private captureActFight(opts: {
    kind: 'stage' | 'dungeon' | 'clanRaid';
    title: string;
    success: boolean;
    loot: Item[];
    note?: string;
  }): FightSummary {
    const b = this.battle;
    const duration = b?.time ?? 0;
    const summary = summaryFromAct({
      kind: opts.kind,
      title: opts.title,
      success: opts.success,
      duration,
      accum: {
        damageHero: b?.heroDamageDealt ?? 0,
        allyDamage: new Map(),
        kills: (b?.killLog ?? []).map((k) => ({
          name: k.name,
          side: 'foe' as const,
          role: k.role,
          time: k.time,
        })),
        allyDowns: (b?.allyDownLog ?? []).map((d) => ({
          name: d.name,
          side: 'ally' as const,
          time: d.time,
          isPlayer: d.isPlayer,
        })),
        heroDeaths: this.fightDeaths,
        loot: opts.loot,
      },
      heroName: this.heroFightName(),
      heroClass: this.save.heroClass,
      allies: b?.raidAllies,
      loot: opts.loot,
      note: opts.note,
    });
    this.lastFight = summary;
    return summary;
  }

  private dungeonDropSource(d: DungeonDef, type: NodeType): DropSource {
    if (isClanDungeonRaidDungeon(d)) {
      return type === 'boss'
        ? 'clan-dungeon-boss'
        : type === 'miniboss'
          ? 'clan-dungeon-mini'
          : 'clan-dungeon-floor';
    }
    if (isAscendedDungeon(d)) {
      return type === 'boss' ? 'ascended-boss' : type === 'miniboss' ? 'ascended-mini' : 'ascended-floor';
    }
    if (d.endgame) {
      return type === 'boss' ? 'nightscar-boss' : type === 'miniboss' ? 'nightscar-mini' : 'nightscar-floor';
    }
    return type === 'boss' ? 'dungeon-boss' : type === 'miniboss' ? 'dungeon-mini' : 'dungeon-floor';
  }

  private rollDungeonItem(d: DungeonDef, floor: number, source: DropSource): Item {
    const [lo, hi] = d.glBand;
    const gl = Math.round(lo + ((hi - lo) * (floor - 1)) / Math.max(1, d.floors - 1));
    const pity = isClanDungeonRaidDungeon(d)
      ? this.clanDungeonPityFor(d)
      : isAscendedDungeon(d)
        ? this.save.ascendedPity
        : d.endgame
          ? this.save.nightscarPity
          : 0;
    const rarity = rollRarity(this.rng, source, pity);
    // Late acts / Nightscar / Ascended: chance for a class-locked cape (not a set piece).
    if (dungeonAllowsCapes(d.actId, d.endgame) && this.rng.chance(capeDropChance(source))) {
      const cape = rollCape(this.rng, {
        gearLevel: gl,
        rarity,
        heroClass: this.save.heroClass,
        actId: d.actId,
      });
      if (cape) return cape;
    }
    const setPool = filterSetsForClass(d.sets, this.save.heroClass);
    return rollItem(this.rng, {
      gearLevel: gl,
      rarity,
      // Wrong-class set pools (e.g. Warrior in Quillstorm dungeon) → plain gear.
      setId: setPool.length ? this.rng.pick(setPool) : undefined,
      heroClass: this.save.heroClass,
    });
  }

  /** Soft pity tracks successful Nightscar / Ascended clears/sweeps separately. */
  private resolveNightscarPity(d: DungeonDef, loot: Item[]): void {
    if (isClanDungeonRaidDungeon(d)) {
      this.setClanDungeonPity(d, nextNightscarPity(this.clanDungeonPityFor(d), loot));
      return;
    }
    if (isAscendedDungeon(d)) {
      this.save.ascendedPity = nextNightscarPity(this.save.ascendedPity, loot);
      return;
    }
    if (!d.endgame) return;
    this.save.nightscarPity = nextNightscarPity(this.save.nightscarPity, loot);
  }

  /** Keep dice after a Clan Dungeon Raid clear or wipe. Pity already used pre-dice loot. */
  private settleClanDungeonLoot(loot: Item[]): { rolls: ClanDungeonLootRoll[]; kept: Item[] } {
    const rolls = applyClanDungeonKeepRolls(this.rng, loot);
    return { rolls, kept: keptClanDungeonLoot(rolls) };
  }

  private clanDungeonPityFor(d: DungeonDef): number {
    const tier = clanDungeonRaidTierOf(d) ?? 1;
    if (tier === 2) return this.save.clanDungeonPity2;
    if (tier === 3) return this.save.clanDungeonPity3;
    return this.save.clanDungeonPity;
  }

  private setClanDungeonPity(d: DungeonDef, pity: number): void {
    const tier = clanDungeonRaidTierOf(d) ?? 1;
    if (tier === 2) this.save.clanDungeonPity2 = pity;
    else if (tier === 3) this.save.clanDungeonPity3 = pity;
    else this.save.clanDungeonPity = pity;
  }

  isUpgrade(item: Item): boolean {
    return lootCompareHighlight(
      this.save.level,
      this.save.gear,
      item,
      this.save.heroClass,
      this.save.loadout,
    ).upgrade;
  }

  /** Whether loot should auto-salvage given settings (rarity threshold and/or worse-than-equipped). */
  shouldAutoSalvage(item: Item, salvageNonUpgrades = this.save.settings.autoSalvageWorse): boolean {
    const max = this.save.settings.autoSalvageRarityMax;
    if (max && rarityAtMost(item, max)) return true;
    return salvageNonUpgrades && !this.isUpgrade(item);
  }

  /** Put drops into the pickup queue (or auto-salvage by threshold / non-upgrade rules). */
  queueLoot(items: Item[], salvageNonUpgrades = this.save.settings.autoSalvageWorse): void {
    let salvaged = 0;
    let dust = 0;
    let crystals = 0;
    for (const item of items) {
      if (this.shouldAutoSalvage(item, salvageNonUpgrades)) {
        const v = this.applySalvage(item);
        salvaged += 1;
        dust += v.dust;
        crystals += v.crystals;
      } else {
        this.save.pending.push(item);
      }
    }
    if (salvaged > 0) {
      this.toast(`Auto-salvaged ${salvaged}: ${formatSalvageYield(dust, crystals)}`, 'good');
    }
    const best = items.find((i) => i.rarity === 'legendary') ?? items.find((i) => i.rarity === 'epic');
    if (best) {
      const line = `Found ${RARITIES[best.rarity].label} ${best.name}!`;
      this.say(line);
      // HUD no longer shows the System feed; keep high-rarity finds as a toast.
      this.toast(line, 'good');
    }
    this.changed();
  }

  compareFor(item: Item): CompareInfo {
    const current = this.save.gear[item.slot];
    const statDeltas: Partial<Record<StatKey, number>> = {};
    for (const k of STAT_KEYS) {
      const d = (item.stats[k] ?? 0) - (current?.stats[k] ?? 0);
      if (d !== 0 || item.stats[k] !== undefined) statDeltas[k] = d;
    }
    return {
      current,
      candidate: item,
      cpDelta: cpDelta(this.save.level, this.save.gear, item, this.save.heroClass, this.save.loadout),
      statDeltas,
      levelOk: item.gearLevel <= this.save.level,
    };
  }

  private removeFromQueues(item: Item): void {
    this.save.pending = this.save.pending.filter((i) => i.id !== item.id);
    this.save.bag = this.save.bag.filter((i) => i.id !== item.id);
  }

  private applySalvage(item: Item): { dust: number; crystals: number } {
    const v = salvageValue(item);
    this.save.dust += v.dust;
    this.save.crystals += v.crystals;
    this.save.salvageCount += 1;
    this.bumpDaily('salvage');
    return v;
  }

  salvage(item: Item): void {
    this.removeFromQueues(item);
    const v = this.applySalvage(item);
    this.advanceTutorial('gear');
    this.toast(`Salvaged: ${formatSalvageYield(v.dust, v.crystals)}`, 'good');
    this.changed();
  }

  /** Salvage every bag item strictly below the given rarity ceiling. */
  salvageBagBelow(ceiling: RarityId): number {
    const targets = this.save.bag.filter((i) => rarityBelow(i, ceiling));
    let dust = 0;
    let crystals = 0;
    for (const item of targets) {
      this.removeFromQueues(item);
      const v = this.applySalvage(item);
      dust += v.dust;
      crystals += v.crystals;
    }
    if (targets.length) {
      this.advanceTutorial('gear');
      this.toast(
        `Salvaged ${targets.length} below ${RARITIES[ceiling].label}: ${formatSalvageYield(dust, crystals)}`,
        'good',
      );
      this.changed();
    }
    return targets.length;
  }

  /** Salvage every bag item that is not a CP upgrade (no rarity filter). */
  salvageBagNonUpgrades(): { count: number; dust: number; crystals: number } {
    const targets = this.save.bag.filter((i) => !this.isUpgrade(i));
    let dust = 0;
    let crystals = 0;
    for (const item of targets) {
      this.removeFromQueues(item);
      const v = this.applySalvage(item);
      dust += v.dust;
      crystals += v.crystals;
    }
    if (targets.length) {
      this.advanceTutorial('gear');
      this.toast(
        `Salvaged ${targets.length} non-upgrade${targets.length > 1 ? 's' : ''}: ${formatSalvageYield(dust, crystals)}`,
        'good',
      );
      this.changed();
    }
    return { count: targets.length, dust, crystals };
  }

  /** Sell every bag item strictly below the given rarity for gold (no dust/crystals). */
  sellBagBelow(ceiling: RarityId): { count: number; gold: number } {
    const targets = this.save.bag.filter((i) => rarityBelow(i, ceiling));
    let gold = 0;
    for (const item of targets) {
      gold += sellValue(item);
      this.removeFromQueues(item);
    }
    if (targets.length) {
      this.save.gold += gold;
      this.toast(`Sold ${targets.length} below ${RARITIES[ceiling].label}: +${gold} gold`, 'good');
      this.changed();
    }
    return { count: targets.length, gold };
  }

  equip(item: Item, autoSalvageOld: boolean): boolean {
    if (item.gearLevel > this.save.level) {
      this.toast(`Requires hero Lv.${item.gearLevel}`, 'bad');
      return false;
    }
    if (!itemAllowedForClass(item, this.save.heroClass)) {
      this.toast(item.capeId ? 'Wrong class for this cape' : 'Wrong class for this set', 'bad');
      return false;
    }
    this.removeFromQueues(item);
    const old = this.save.gear[item.slot];
    this.save.gear[item.slot] = item;
    this.save.settings.autoSalvageReplaced = autoSalvageOld;
    if (old) {
      if (autoSalvageOld || this.save.bag.length >= BAG_CAP) {
        this.applySalvage(old);
        if (!autoSalvageOld) this.toast('Bag full: old gear salvaged', 'info');
      } else {
        this.save.bag.push(old);
      }
    }
    this.advanceTutorial('gear');
    this.refreshBattleHero(false);
    this.changed();
    return true;
  }

  /** Close the compare dialog without choosing: the item goes to the bag. */
  keepInBag(item: Item): void {
    const inPending = this.save.pending.some((i) => i.id === item.id);
    if (inPending) {
      this.save.pending = this.save.pending.filter((i) => i.id !== item.id);
      if (this.save.bag.length >= BAG_CAP) {
        this.applySalvage(item);
        this.toast('Bag full: item salvaged', 'info');
      } else {
        this.save.bag.push(item);
      }
      this.changed();
    }
  }

  /** Fixed-length gear loadout presets (null = empty slot). */
  get gearPresets(): (GearPreset | null)[] {
    if (!Array.isArray(this.save.gearPresets) || this.save.gearPresets.length !== GEAR_PRESET_COUNT) {
      this.save.gearPresets = Array.from({ length: GEAR_PRESET_COUNT }, (_, i) =>
        this.save.gearPresets?.[i] ?? null,
      );
    }
    return this.save.gearPresets;
  }

  /** Index of the preset that matches currently equipped gear, or -1. */
  activeGearPresetIndex(): number {
    const list = this.gearPresets;
    for (let i = 0; i < list.length; i++) {
      if (gearMatchesPreset(this.save.gear, list[i])) return i;
    }
    return -1;
  }

  gearPresetSummary(index: number): { pieces: number; ready: number; missing: number } | null {
    const preset = this.gearPresets[index];
    if (!preset) return null;
    return summarizeGearPreset(preset, this.save.gear, this.save.bag);
  }

  /**
   * Overwrite a preset slot with the currently equipped gear.
   * @returns error string or null on success.
   */
  saveGearPreset(index: number, name?: string): string | null {
    if (index < 0 || index >= GEAR_PRESET_COUNT) return 'Invalid loadout slot.';
    const equipped = SLOTS.some((s) => !!this.save.gear[s]);
    if (!equipped) return 'Equip something before saving a loadout.';
    const list = [...this.gearPresets];
    const label =
      (name && name.trim()) ||
      list[index]?.name ||
      defaultGearPresetName(index);
    list[index] = captureGearPreset(this.save.gear, index, label);
    this.save.gearPresets = list;
    this.toast(`Saved “${list[index]!.name}”`, 'good');
    this.changed();
    return null;
  }

  /** Rename a filled preset without changing its gear snapshot. */
  renameGearPreset(index: number, name: string): string | null {
    const list = [...this.gearPresets];
    const preset = list[index];
    if (!preset) return 'That loadout is empty.';
    list[index] = {
      ...preset,
      name: sanitizePlainText(name, GEAR_PRESET_NAME_MAX) || defaultGearPresetName(index),
    };
    this.save.gearPresets = list;
    this.changed();
    return null;
  }

  /** Clear a preset slot. */
  clearGearPreset(index: number): string | null {
    if (index < 0 || index >= GEAR_PRESET_COUNT) return 'Invalid loadout slot.';
    const list = [...this.gearPresets];
    if (!list[index]) return 'That loadout is empty.';
    list[index] = null;
    this.save.gearPresets = list;
    this.toast('Loadout cleared', 'info');
    this.changed();
    return null;
  }

  /**
   * One-tap swap to a saved gear preset (bag ↔ equipped).
   * Preserves class/level rules; never salvages. Refuses on bag overflow.
   */
  applyGearPreset(index: number): string | null {
    const preset = this.gearPresets[index];
    if (!preset) return 'That loadout is empty.';
    const result = resolveGearPresetSwap(
      this.save.gear,
      this.save.bag,
      preset,
      this.save.heroClass,
      this.save.level,
    );
    if (!result.ok) {
      this.toast(result.error, 'bad');
      return result.error;
    }
    if (!result.changed) {
      this.toast(`Already wearing “${preset.name}”`, 'info');
      return null;
    }
    this.save.gear = result.gear;
    this.save.bag = result.bag;
    this.refreshBattleHero(false);
    const notes: string[] = [];
    if (result.missing.length) notes.push(`${result.missing.length} missing`);
    if (result.blocked.length) notes.push(`${result.blocked.length} blocked`);
    this.toast(
      notes.length ? `Equipped “${preset.name}” (${notes.join(', ')})` : `Equipped “${preset.name}”`,
      result.missing.length || result.blocked.length ? 'info' : 'good',
    );
    this.changed();
    return null;
  }

  setAutoSalvageReplaced(v: boolean): void {
    this.save.settings.autoSalvageReplaced = v;
    this.persist();
  }

  // ---- skills -------------------------------------------------------------

  get newSkillsAvailable(): boolean {
    return skillsForClass(this.save.heroClass).some(
      (s) => isUnlocked(s.id, this.save.level) && !this.save.seenSkills.includes(s.id),
    );
  }

  markSkillsSeen(): void {
    const all = skillsForClass(this.save.heroClass)
      .map((s) => s.id)
      .filter((id) => isUnlocked(id, this.save.level));
    if (all.some((id) => !this.save.seenSkills.includes(id))) {
      this.save.seenSkills = [...new Set([...this.save.seenSkills, ...all])];
      this.changed();
    }
  }

  /**
   * Equip / unequip a skill. When the bar is full, pass `replaceIndex` (0..3)
   * to swap into that slot — needed to re-equip passives without a free slot.
   * Equipping a class passive replaces any other equipped passive (one choice).
   */
  toggleSkill(id: SkillId, replaceIndex?: number): string | null {
    if (this.mode !== 'camp') return 'Retreat to camp to change your skill bar.';
    if (PLAYSTYLES[SKILL_BY_ID[id].playstyle].heroClass !== this.save.heroClass) {
      return 'That skill belongs to another class.';
    }
    if (!isUnlocked(id, this.save.level)) return `Unlocks at Lv.${SKILL_BY_ID[id].unlockLevel}`;
    const lo = this.save.loadout;
    const idx = lo.indexOf(id);
    const def = SKILL_BY_ID[id];
    if (idx >= 0) {
      lo.splice(idx, 1);
      if (this.save.primary === id) this.save.primary = null;
    } else if (def.passive) {
      // One passive at a time: swap over the other class passive when present.
      const otherIdx = lo.findIndex((x) => SKILL_BY_ID[x]?.passive);
      if (otherIdx >= 0) {
        lo[otherIdx] = id;
      } else if (lo.length >= BAR_SIZE) {
        if (replaceIndex === undefined || replaceIndex < 0 || replaceIndex >= lo.length) {
          return 'Skill bar is full.';
        }
        const old = lo[replaceIndex]!;
        lo[replaceIndex] = id;
        if (this.save.primary === old) this.save.primary = null;
      } else {
        lo.push(id);
      }
    } else if (lo.length >= BAR_SIZE) {
      if (replaceIndex === undefined || replaceIndex < 0 || replaceIndex >= lo.length) {
        return 'Skill bar is full.';
      }
      const old = lo[replaceIndex]!;
      lo[replaceIndex] = id;
      if (this.save.primary === old) this.save.primary = null;
    } else {
      lo.push(id);
    }
    if (lo.length >= BAR_SIZE) {
      this.bumpDaily('fullLoadout');
      this.advanceTutorial('skills');
    }
    this.changed();
    return null;
  }

  setPrimary(id: SkillId | null): string | null {
    if (this.mode !== 'camp') return 'Retreat to camp to change your skill bar.';
    if (id && SKILL_BY_ID[id].passive) return 'Passive skills cannot be Primary.';
    if (id && !this.save.loadout.includes(id)) return 'Equip the skill first.';
    this.save.primary = id;
    this.changed();
    return null;
  }

  // ---- quests -------------------------------------------------------------

  private questInput() {
    const dungeonClearsById: Record<string, number> = {};
    let dungeonClears = 0;
    for (const [id, d] of Object.entries(this.save.dungeons)) {
      dungeonClearsById[id] = d.clears;
      dungeonClears += d.clears;
    }
    return {
      salvageCount: this.save.salvageCount,
      stagesCleared: this.save.stagesCleared,
      level: this.save.level,
      dungeonClears,
      clanWins: this.save.clanWins,
      dungeonClearsById,
    };
  }

  get quest(): QuestDef | null {
    return QUESTS[this.save.questIndex] ?? null;
  }

  questProgress(): number {
    const q = this.quest;
    if (!q) return 0;
    return Math.min(q.goal, q.progress(this.questInput()));
  }

  questReady(): boolean {
    const q = this.quest;
    return !!q && this.questProgress() >= q.goal;
  }

  claimQuest(): boolean {
    const q = this.quest;
    if (!q || !this.questReady()) return false;
    this.save.crystals += q.reward.crystals ?? 0;
    this.save.dust += q.reward.dust ?? 0;
    this.save.keys += q.reward.keys ?? 0;
    this.save.questIndex += 1;
    const parts = [
      q.reward.crystals ? `${q.reward.crystals} crystals` : '',
      q.reward.keys ? `${q.reward.keys} keys` : '',
      q.reward.dust ? `${q.reward.dust} dust` : '',
    ].filter(Boolean);
    this.toast(`Quest complete: ${parts.join(', ')}`, 'good');
    this.say(`Quest complete: ${q.text}`);
    this.changed();
    return true;
  }

  refreshDaily(now = Date.now()): void {
    const key = dayKey(now);
    if (this.save.daily.dayKey === key) {
      const ids = expandDailyQuestIds(this.save.daily.questIds ?? []);
      const same =
        ids.length === this.save.daily.questIds.length &&
        ids.every((id, i) => id === this.save.daily.questIds[i]);
      if (!same) {
        this.save.daily.questIds = ids;
        this.save.daily.claimedIds = this.save.daily.claimedIds.filter((id) => ids.includes(id));
      }
      return;
    }
    const day = seasonDayNumber(now);
    this.save.daily = {
      dayKey: key,
      questIds: dailyQuestsForDay(day - 1).map((q) => q.id),
      stages: 0,
      dungeons: 0,
      salvage: 0,
      clan: 0,
      fullLoadout: this.save.loadout.length >= BAR_SIZE ? 1 : 0,
      cleanCasts: 0,
      braces: 0,
      claimedIds: [],
      rerolls: 0,
    };
  }

  /** Roll / rotate the Town daily merchant once per calendar day. */
  refreshShop(now = Date.now()): void {
    const key = dayKey(now);
    if (this.save.shop?.dayKey === key && typeof this.save.shop.seed === 'number') return;
    this.save.shop = {
      dayKey: key,
      seed: hashDayKey(key),
      purchased: [],
    };
    this.persist();
  }

  /** Today's merchant slate (refreshes when the calendar day changes). */
  dailyShopOffers(now = Date.now()): DailyShopOffer[] {
    this.refreshShop(now);
    return buildDailyOffers(this.save.shop.seed, {
      level: this.save.level,
      stagesCleared: this.save.stagesCleared,
      heroClass: this.save.heroClass,
      purchased: this.save.shop.purchased,
    });
  }

  /** Buy a daily merchant offer for Gold. Returns error or null. */
  buyDailyShop(index: number, now = Date.now()): string | null {
    const offers = this.dailyShopOffers(now);
    const offer = offers[index];
    if (!offer) return 'Unknown offer.';
    if (offer.purchased || this.save.shop.purchased.includes(index)) return 'Already purchased today.';
    if (!itemAllowedForClass(offer.item, this.save.heroClass)) {
      return offer.item.capeId ? 'Wrong class for this cape.' : 'Wrong class for this set.';
    }
    if (this.save.gold < offer.price) return `Need ${offer.price} gold.`;
    this.save.gold -= offer.price;
    this.save.shop.purchased = [...this.save.shop.purchased, index];
    this.queueLoot([offer.item], false);
    this.toast(`Bought ${offer.item.name} (−${offer.price} gold)`, 'good');
    this.changed();
    return null;
  }

  /** Shop Clan chest availability (separate 2/day from 4v4). */
  shopClanChestStatus(now = Date.now()): {
    price: number;
    boughtToday: number;
    cap: number;
    remaining: number;
    unlocked: boolean;
    canBuy: boolean;
  } {
    const today = dayKey(now);
    const refreshed = refreshRaidDuelDay(
      {
        raidDuelMatchesToday: this.save.raidDuelMatchesToday,
        raidDuelSystemGoldToday: this.save.raidDuelSystemGoldToday,
        raidDuelDayKey: this.save.raidDuelDayKey,
        shopClanChestsToday: this.save.shopClanChestsToday,
        shopClanChestDayKey: this.save.shopClanChestDayKey,
      },
      today,
    );
    this.save.shopClanChestsToday = refreshed.shopClanChestsToday;
    this.save.shopClanChestDayKey = refreshed.shopClanChestDayKey;
    const remaining = Math.max(0, RAID_DUEL_SHOP_CHEST_DAY_CAP - refreshed.shopClanChestsToday);
    const unlocked = raidDuelUnlocked(this.save.stagesCleared);
    return {
      price: RAID_DUEL_SHOP_CHEST_PRICE,
      boughtToday: refreshed.shopClanChestsToday,
      cap: RAID_DUEL_SHOP_CHEST_DAY_CAP,
      remaining,
      unlocked,
      canBuy:
        unlocked &&
        remaining > 0 &&
        this.save.gold >= RAID_DUEL_SHOP_CHEST_PRICE &&
        canUseRaidDuel(this.storage),
    };
  }

  /** Server-authoritative Clan chest purchase from the daily shop. */
  async buyShopClanChest(): Promise<string | null> {
    const status = this.shopClanChestStatus();
    if (!status.unlocked) return 'Clear Act 9 to unlock Clan chests in the shop.';
    if (status.remaining <= 0) return `Shop Clan chest day cap (${status.cap}) reached.`;
    if (!canUseRaidDuel(this.storage)) return 'Sign in to buy the Clan chest.';
    if (this.save.gold < status.price) return `Need ${status.price} gold.`;
    flushCloudPush(this.storage, this.save);
    const bought = await buyShopClanChestApi(this.storage);
    if (!bought.ok) return bought.hint || bought.error;
    this.save.gold = bought.gold;
    this.save.raidGoldSeq = bought.raidGoldSeq;
    this.save.shopClanChestsToday = bought.shopClanChestsToday;
    this.save.shopClanChestDayKey = dayKey();
    this.save.clanCapePity = bought.clanCapePity;
    this.queueLoot([bought.item], false);
    this.toast(`Clan chest (−${status.price} gold)`, 'good');
    this.changed();
    // Ack the post-debit purse so pending_gold_ack does not pin later PvE gold.
    await pushCloudSave(this.save, this.storage).catch(() => undefined);
    return null;
  }

  raidDuelGate(now = Date.now()): ReturnType<typeof canQueueRaidDuel> & {
    stakePreview: number;
    unlocked: boolean;
  } {
    const today = dayKey(now);
    const refreshed = refreshRaidDuelDay(
      {
        raidDuelMatchesToday: this.save.raidDuelMatchesToday,
        raidDuelSystemGoldToday: this.save.raidDuelSystemGoldToday,
        raidDuelDayKey: this.save.raidDuelDayKey,
        shopClanChestsToday: this.save.shopClanChestsToday,
        shopClanChestDayKey: this.save.shopClanChestDayKey,
      },
      today,
    );
    this.save.raidDuelMatchesToday = refreshed.raidDuelMatchesToday;
    this.save.raidDuelSystemGoldToday = refreshed.raidDuelSystemGoldToday;
    this.save.raidDuelDayKey = refreshed.raidDuelDayKey;
    const gate = canQueueRaidDuel({
      stagesCleared: this.save.stagesCleared,
      gold: this.save.gold,
      matchesToday: refreshed.raidDuelMatchesToday,
    });
    return {
      ...gate,
      unlocked: raidDuelUnlocked(this.save.stagesCleared),
      stakePreview: raidDuelEscrowAmount(this.save.gold),
    };
  }

  async queueRaidDuel(): Promise<
    | { ok: true; status: string; match?: RaidDuelMatchView; stakePreview?: number }
    | { ok: false; error: string }
  > {
    const gate = this.raidDuelGate();
    if (!gate.ok) return { ok: false, error: gate.hint };
    if (!canUseRaidDuel(this.storage)) return { ok: false, error: 'Sign in to queue Raid duel.' };
    flushCloudPush(this.storage, this.save);
    const res = await raidDuelEnqueue(this.storage);
    if (!res.ok) return { ok: false, error: res.hint || res.error };
    return {
      ok: true,
      status: res.status,
      match: res.match as RaidDuelMatchView | undefined,
      stakePreview: typeof res.stakePreview === 'number' ? res.stakePreview : gate.stakePreview,
    };
  }

  async pollRaidDuel() {
    return raidDuelPoll(this.storage);
  }

  async cancelRaidDuel() {
    return raidDuelCancel(this.storage);
  }

  /** Apply server-authoritative gold / raidGoldSeq from a raid-duel response. */
  applyRaidDuelEconomy(res: Record<string, unknown>): void {
    let changed = false;
    const gold = res.gold;
    const seq = res.raidGoldSeq;
    if (typeof gold === 'number' && Number.isFinite(gold)) {
      this.save.gold = Math.max(0, Math.floor(gold));
      changed = true;
    }
    if (typeof seq === 'number' && Number.isFinite(seq)) {
      this.save.raidGoldSeq = Math.max(0, Math.floor(seq));
      changed = true;
    }
    if (changed) this.changed();
  }

  async acceptRaidDuel(matchId: string) {
    flushCloudPush(this.storage, this.save);
    const res = await raidDuelAccept(this.storage, matchId);
    if (res.ok) {
      this.applyRaidDuelEconomy(res as Record<string, unknown>);
      await pushCloudSave(this.save, this.storage).catch(() => undefined);
    }
    return res;
  }

  async reportRaidDuelPhase(matchId: string, phase: 'race' | 'raid' | 'forfeit') {
    const res = await raidDuelReportPhase(this.storage, matchId, phase);
    if (res.ok) {
      this.applyRaidDuelEconomy(res as Record<string, unknown>);
      if (res.status === 'settled' || res.status === 'void') {
        await pushCloudSave(this.save, this.storage).catch(() => undefined);
      }
    }
    return res;
  }

  async forfeitRaidDuel(matchId: string) {
    const res = await raidDuelForfeit(this.storage, matchId);
    if (res.ok) {
      this.applyRaidDuelEconomy(res as Record<string, unknown>);
      await pushCloudSave(this.save, this.storage).catch(() => undefined);
    }
    return res;
  }

  async raidDuelStatus(matchId?: string) {
    const res = await raidDuelStatus(this.storage, matchId);
    if (res.ok) this.applyRaidDuelEconomy(res as Record<string, unknown>);
    return res;
  }

  /** Persist server purse after settle so the next PvE save is not pinned. */
  async ackRaidDuelPurse(): Promise<void> {
    await pushCloudSave(this.save, this.storage).catch(() => undefined);
  }

  /** Local playback of the locked match (server still settles). */
  previewRaidDuel(kitA: RaidDuelKit, kitB: RaidDuelKit, seed: number) {
    return simulateRaidDuelMatch(kitA, kitB, seed);
  }

  /** Highest act the hero has unlocked (1–10) from stage clears. */
  craftActUnlocked(): number {
    return Math.max(1, Math.min(10, Math.floor(this.save.stagesCleared / STAGES_PER_ACT) + 1));
  }

  /** Class-allowed drop sets up to the current act unlock. */
  craftableSets(): SetId[] {
    return craftableSetsForClass(this.save.heroClass, this.craftActUnlocked());
  }

  /** Legendary set crafts unlock at Act 8+. */
  legendaryCraftAvailable(): boolean {
    return legendaryCraftUnlocked(this.craftActUnlocked());
  }

  /** Slot offers for one set (Blacksmith). Clanforged excluded. */
  craftOffersForSet(
    setId: SetId,
    missingOnly = false,
    legendary = false,
  ): CraftPieceOffer[] | { error: string } {
    if (SETS[setId] && SETS[setId].act > this.craftActUnlocked()) {
      return { error: `Reach Act ${SETS[setId].act} to craft this set.` };
    }
    if (legendary && !this.legendaryCraftAvailable()) {
      return { error: 'Reach Act 8 to craft Legendary set pieces.' };
    }
    return buildCraftOffers({
      heroClass: this.save.heroClass,
      setId,
      gearLevel: this.save.level,
      dust: this.save.dust,
      gear: this.save.gear,
      bag: this.save.bag,
      missingOnly,
      legendary,
    });
  }

  /** Preview one-tap craft of missing slots for the active set. */
  craftMissingPlan(setId: SetId, legendary = false): CraftMissingPlan | { error: string } {
    if (SETS[setId] && SETS[setId].act > this.craftActUnlocked()) {
      return { error: `Reach Act ${SETS[setId].act} to craft this set.` };
    }
    if (legendary && !this.legendaryCraftAvailable()) {
      return { error: 'Reach Act 8 to craft Legendary set pieces.' };
    }
    if (!setAllowedForClass(setId, this.save.heroClass)) return { error: 'Wrong class for this set.' };
    return planCraftMissing({
      heroClass: this.save.heroClass,
      setId,
      gearLevel: this.save.level,
      dust: this.save.dust,
      gear: this.save.gear,
      bag: this.save.bag,
      legendary,
    });
  }

  /**
   * Spend dust to craft a class set piece into the compare/bag queue.
   * Blocks wrong-class sets, locked acts, and Clanforged. Capes use craftCape.
   */
  craftSetPiece(setId: SetId, slot: SlotId, legendary = false): string | null {
    if (slot === 'cape') return 'Use cape craft for capes.';
    if (!SET_SLOTS.includes(slot as Exclude<SlotId, 'cape'>)) return 'Unknown slot.';
    if (!(DROP_SET_IDS as readonly SetId[]).includes(setId)) return 'That set is not craftable.';
    if (!setAllowedForClass(setId, this.save.heroClass)) return 'Wrong class for this set.';
    if (SETS[setId].act > this.craftActUnlocked()) {
      return `Reach Act ${SETS[setId].act} to craft this set.`;
    }
    if (legendary && !this.legendaryCraftAvailable()) {
      return 'Reach Act 8 to craft Legendary set pieces.';
    }
    const rarity = legendary ? 'legendary' : craftRarityForSet(setId);
    const gearLevel = Math.max(1, Math.min(20, this.save.level));
    const cost = craftDustCost({ rarity, gearLevel, setId });
    if (this.save.dust < cost) return `Need ${cost} dust.`;
    this.save.dust -= cost;
    const item = rollItem(this.rng, {
      gearLevel,
      rarity,
      slot,
      setId,
      icon: SETS[setId].icon,
      heroClass: this.save.heroClass,
    });
    this.queueLoot([item], false);
    this.toast(`Crafted ${item.name} (−${cost} dust)`, 'good');
    this.changed();
    return null;
  }

  /**
   * One-tap: craft every missing piece for a set that dust can afford (slot order).
   * Returns crafted count or an error string.
   */
  craftMissingForSet(setId: SetId, legendary = false): { crafted: number; dustSpent: number } | string {
    const plan = this.craftMissingPlan(setId, legendary);
    if ('error' in plan) return plan.error;
    if (plan.slots.length === 0) return 'You already own every piece of this set.';
    if (plan.affordableSlots.length === 0) {
      return `Need ${plan.totalDust} dust for all missing (${plan.slots.length}).`;
    }
    if (!(DROP_SET_IDS as readonly SetId[]).includes(setId)) return 'That set is not craftable.';
    if (!setAllowedForClass(setId, this.save.heroClass)) return 'Wrong class for this set.';
    const rarity = plan.rarity;
    const gearLevel = plan.gearLevel;
    const items: Item[] = [];
    let dustSpent = 0;
    for (const slot of plan.affordableSlots) {
      const cost = craftDustCost({ rarity, gearLevel, setId });
      if (this.save.dust < cost) break;
      this.save.dust -= cost;
      dustSpent += cost;
      items.push(
        rollItem(this.rng, {
          gearLevel,
          rarity,
          slot,
          setId,
          icon: SETS[setId].icon,
          heroClass: this.save.heroClass,
        }),
      );
    }
    if (items.length === 0) return 'Could not craft any missing pieces.';
    this.queueLoot(items, false);
    const partial =
      items.length < plan.slots.length
        ? ` (${items.length}/${plan.slots.length}, dust ran out)`
        : '';
    this.toast(
      `Crafted ${items.length} missing piece${items.length === 1 ? '' : 's'}${partial} (−${dustSpent} dust)`,
      'good',
    );
    this.changed();
    return { crafted: items.length, dustSpent };
  }

  /** Class cape craft catalog (3 per class). */
  craftCapeOffers(): CraftCapeOffer[] {
    return buildCapeCraftOffers({
      heroClass: this.save.heroClass,
      actUnlocked: this.craftActUnlocked(),
      gearLevel: this.save.level,
      dust: this.save.dust,
      gear: this.save.gear,
      bag: this.save.bag,
    });
  }

  /** Spend dust to craft a class-locked cape into the compare/bag queue. */
  craftCape(capeId: CapeId): string | null {
    const def = CAPES[capeId];
    if (!def) return 'Unknown cape.';
    if (def.heroClass !== this.save.heroClass) return 'Wrong class for this cape.';
    if (def.minAct >= 99) return 'Clan BiS capes drop from 4v4 chests only.';
    if (def.minAct > this.craftActUnlocked()) {
      return `Reach Act ${def.minAct} to craft ${def.name}.`;
    }
    const rarity = craftRarityForCape(capeId);
    const gearLevel = Math.max(1, Math.min(20, this.save.level));
    const cost = craftDustCost({ rarity, gearLevel, cape: true });
    if (this.save.dust < cost) return `Need ${cost} dust.`;
    this.save.dust -= cost;
    const item = rollCape(this.rng, {
      gearLevel,
      rarity,
      heroClass: this.save.heroClass,
      actId: this.craftActUnlocked(),
      capeId,
    });
    if (!item) {
      this.save.dust += cost;
      return 'Could not craft that cape.';
    }
    this.queueLoot([item], false);
    this.toast(`Crafted ${item.name} (−${cost} dust)`, 'good');
    this.changed();
    return null;
  }

  dustRefinePreview(): RefinePreview {
    return refinePreview(this.save.dust);
  }

  /**
   * Soft-cap dust sink: convert excess dust (over 4000) into crystals at a poor rate.
   * Pass crystalsWanted or omit to refine as many as excess allows.
   */
  refineExcessDust(crystalsWanted?: number): { crystals: number; dustSpent: number } | string {
    const preview = refinePreview(this.save.dust);
    const want = crystalsWanted ?? preview.maxCrystals;
    const result = refineDustAmount(this.save.dust, want);
    if ('error' in result) return result.error;
    this.save.dust -= result.dustSpent;
    this.save.crystals += result.crystals;
    this.toast(
      `Refined ${result.dustSpent} dust → ${result.crystals} crystal${result.crystals === 1 ? '' : 's'}`,
      'good',
    );
    this.changed();
    return result;
  }

  noteSeasonLogin(now = Date.now()): void {
    const key = dayKey(now);
    if (!this.save.seasonLoginDays.includes(key)) {
      this.save.seasonLoginDays.push(key);
      this.persist();
    }
  }

  /** Today's three dailies, with progress against the shared counters. */
  dailySlots(): {
    index: number;
    quest: QuestDef;
    progress: number;
    claimed: boolean;
    ready: boolean;
  }[] {
    this.refreshDaily();
    return this.save.daily.questIds.map((id, index) => {
      const quest = dailyQuestById(id) ?? dailyQuestsForDay(Math.max(0, this.seasonDay - 1))[index]!;
      const counter = dailyCounterKey(quest.id);
      const raw = this.save.daily[counter];
      const progress = Math.min(quest.goal, typeof raw === 'number' ? raw : 0);
      const claimed = this.save.daily.claimedIds.includes(quest.id);
      return {
        index,
        quest,
        progress,
        claimed,
        ready: !claimed && progress >= quest.goal,
      };
    });
  }

  /** Lead daily (first of today's three). */
  get dailyQuest(): QuestDef {
    return this.dailySlots()[0]!.quest;
  }

  dailyProgress(questId?: string): number {
    const slots = this.dailySlots();
    const slot = (questId ? slots.find((s) => s.quest.id === questId) : slots[0]) ?? slots[0];
    return slot?.progress ?? 0;
  }

  /** True when any of today's dailies is complete and unclaimed. */
  dailyReady(): boolean {
    return this.dailySlots().some((s) => s.ready);
  }

  /** Remaining paid daily rerolls today. */
  dailyRerollsLeft(): number {
    this.refreshDaily();
    return Math.max(0, DAILY_REROLL_LIMIT - (this.save.daily.rerolls || 0));
  }

  dailyRerollCost(): number {
    return DAILY_REROLL_CRYSTAL_COST;
  }

  /**
   * Swap one of today's dailies for the next pool entry that isn't already active.
   * Cost: DAILY_REROLL_CRYSTAL_COST crystals, up to DAILY_REROLL_LIMIT times per
   * calendar day (shared across the three). Blocked on a claimed slot.
   */
  rerollDaily(index = 0): string | null {
    this.refreshDaily();
    const slots = this.dailySlots();
    const slot = slots[index];
    if (!slot) return 'Unknown daily.';
    if (slot.claimed) return 'Daily already claimed.';
    if (this.dailyRerollsLeft() <= 0) return `Reroll limit (${DAILY_REROLL_LIMIT}/day) reached.`;
    const cost = this.dailyRerollCost();
    if (this.save.crystals < cost) return `Need ${cost} crystals to reroll.`;
    const avoid = this.save.daily.questIds.filter((_, i) => i !== index);
    const next = nextDailyQuestAvoiding(slot.quest.id, avoid);
    if (next.id === slot.quest.id || avoid.includes(next.id)) return 'No other daily to roll.';
    this.save.crystals -= cost;
    const questIds = [...this.save.daily.questIds];
    questIds[index] = next.id;
    this.save.daily.questIds = questIds;
    this.save.daily.rerolls = (this.save.daily.rerolls || 0) + 1;
    this.toast(`Daily rerolled (−${cost} crystals)`, 'info');
    this.changed();
    return null;
  }

  /** Claim one completed daily. Omit questId to claim the first one that is ready. */
  claimDaily(questId?: string): boolean {
    this.refreshDaily();
    const slots = this.dailySlots();
    const slot = questId ? slots.find((s) => s.quest.id === questId) : slots.find((s) => s.ready);
    if (!slot || slot.claimed || slot.progress < slot.quest.goal) return false;
    const q = slot.quest;
    this.save.crystals += q.reward.crystals ?? 0;
    this.save.dust += q.reward.dust ?? 0;
    this.save.keys += q.reward.keys ?? 0;
    this.save.daily.claimedIds = [...this.save.daily.claimedIds, q.id];
    this.toast(`Daily complete: ${q.text}`, 'good');
    this.changed();
    return true;
  }

  private bumpDaily(key: 'stages' | 'dungeons' | 'salvage' | 'clan' | 'fullLoadout' | 'cleanCasts' | 'braces'): void {
    this.refreshDaily();
    this.save.daily[key] += 1;
  }

  // ---- tutorial -----------------------------------------------------------

  get tutorialStep(): TutorialStep | null {
    return currentTutorialStep(this.save.tutorial);
  }

  get tutorialIsActive(): boolean {
    return tutorialActive(this.save.tutorial);
  }

  canSkipTutorial(): boolean {
    return this.tutorialIsActive;
  }

  skipTutorial(): void {
    if (!this.canSkipTutorial()) return;
    this.save.tutorial.skipped = true;
    this.save.tutorial.everCompleted = true;
    this.save.tutorial.step = TUTORIAL_STEPS.length;
    this.changed();
  }

  advanceTutorial(stepId: string): void {
    const cur = this.tutorialStep;
    if (!cur || cur.id !== stepId) return;
    this.save.tutorial.step += 1;
    if (this.save.tutorial.step >= TUTORIAL_STEPS.length) {
      this.save.tutorial.everCompleted = true;
      this.toast('Camp is yours.', 'good');
    }
    this.changed();
  }

  // ---- what's new ---------------------------------------------------------

  shouldShowWhatsNew(): boolean {
    // First-run coach takes priority; notes are for returning players after a bump.
    if (this.tutorialIsActive) return false;
    return shouldShowWhatsNew(this.save.lastSeenContentVersion);
  }

  dismissWhatsNew(): void {
    this.save.lastSeenContentVersion = APP_CONTENT_VERSION;
    this.changed();
  }

  // ---- season milestones --------------------------------------------------

  seasonProgressInput() {
    const dungeonClears = Object.values(this.save.dungeons).reduce((n, d) => n + d.clears, 0);
    return {
      seasonDay: this.seasonDay,
      stagesCleared: this.save.stagesCleared,
      clanWins: this.save.clanWins,
      dungeonClears,
      loginDays: this.save.seasonLoginDays.length,
    };
  }

  claimSeasonMilestone(id: string): string | null {
    const def = SEASON_MILESTONES.find((m) => m.id === id);
    if (!def) return 'Unknown milestone.';
    if (this.save.seasonClaimed.includes(id)) return 'Already claimed.';
    const prog = def.progress(this.seasonProgressInput());
    if (prog < def.goal) return `Progress ${prog}/${def.goal}.`;
    this.save.seasonClaimed.push(id);
    this.save.crystals += def.reward.crystals ?? 0;
    this.save.dust += def.reward.dust ?? 0;
    const legacy = sanitizeSeasonLegacy(this.save.seasonLegacy);
    const titles = [...legacy.titles];
    if (def.title && !titles.includes(def.id)) titles.push(def.id);
    this.save.seasonLegacy = {
      ...legacy,
      marks: legacy.marks + (def.reward.seasonMarks ?? 0),
      titles,
    };
    this.toast(`Season: ${def.text}`, 'good');
    this.changed();
    return null;
  }

  get seasonLegacy(): SeasonLegacy {
    return sanitizeSeasonLegacy(this.save.seasonLegacy);
  }

  pendingSeasonCeremony(): SeasonArchive | null {
    return this.seasonLegacy.pending;
  }

  /** Close the season-end ceremony. Marks, titles, and the hall of fame stay. */
  dismissSeasonCeremony(): void {
    const legacy = sanitizeSeasonLegacy(this.save.seasonLegacy);
    if (!legacy.pending) return;
    this.save.seasonLegacy = { ...legacy, pending: null };
    this.changed();
  }

  /** True when equipped set bonuses are gated by a committed playstyle. */
  playstyleSetActive(style: PlaystyleId): boolean {
    return playstyleCommitted(this.save.loadout, style);
  }

  recommendPlaystyleSet(): PlaystyleId | null {
    const styles = Object.keys(PLAYSTYLES) as PlaystyleId[];
    for (const s of styles) {
      if (PLAYSTYLES[s].heroClass !== this.save.heroClass) continue;
      if (playstyleCommitted(this.save.loadout, s)) return s;
    }
    return null;
  }

  // ---- clan / season / PvP -----------------------------------------------

  refreshClanTokenDay(now = Date.now()): void {
    const key = dayKey(now);
    if (this.save.clanTokensDayKey !== key) {
      this.save.clanTokensDayKey = key;
      this.save.clanTokensEarnedToday = 0;
    }
    if (this.save.clanScoreWinsDayKey !== key) {
      this.save.clanScoreWinsDayKey = key;
      this.save.clanScoreWinsToday = 0;
    }
    if (this.save.clanChestDayKey !== key) {
      this.save.clanChestDayKey = key;
      this.save.clanChestsToday = 0;
    }
    this.refreshClanDungeonRaidDay(now);
  }

  refreshClanDungeonRaidDay(now = Date.now()): void {
    const key = dayKey(now);
    if (this.save.clanDungeonRaidDayKey !== key) {
      this.save.clanDungeonRaidDayKey = key;
      this.save.clanDungeonRaidsToday = 0;
    }
  }

  refreshCrystalKeyDay(now = Date.now()): void {
    const key = dayKey(now);
    if (this.save.crystalKeysDayKey !== key) {
      this.save.crystalKeysDayKey = key;
      this.save.crystalKeysBoughtToday = 0;
    }
  }

  refreshClanWeekly(now = Date.now()): void {
    const week = clanRaidWeekKey(now);
    if (this.save.clanWeeklyWeekKey !== week) {
      this.save.clanWeeklyWeekKey = week;
      this.save.clanWeeklyWins = 0;
      this.save.clanWeeklyClaimed = false;
    }
  }

  clanWeeklyUnlocked(): boolean {
    return meetsClanQueueFloor(this.save.stagesCleared, this.cp);
  }

  clanWeeklyStatus(now = Date.now()): {
    unlocked: boolean;
    wins: number;
    goal: number;
    claimed: boolean;
    ready: boolean;
    dust: number;
    tokens: number;
    text: string;
  } {
    this.refreshClanWeekly(now);
    const unlocked = this.clanWeeklyUnlocked();
    const wins = this.save.clanWeeklyWins;
    const claimed = this.save.clanWeeklyClaimed;
    return {
      unlocked,
      wins: Math.min(CLAN_WEEKLY_WINS, wins),
      goal: CLAN_WEEKLY_WINS,
      claimed,
      ready: unlocked && !claimed && wins >= CLAN_WEEKLY_WINS,
      dust: CLAN_WEEKLY_DUST,
      tokens: CLAN_WEEKLY_TOKENS,
      text: `Win ${CLAN_WEEKLY_WINS} clan battles.`,
    };
  }

  /** Claim the weekly clan goal. Dust plus tokens inside the day cap. */
  claimClanWeekly(now = Date.now()): string | null {
    const status = this.clanWeeklyStatus(now);
    if (!status.unlocked) return 'Act 3.';
    if (status.claimed) return 'Already claimed.';
    if (!status.ready) return `${status.wins}/${status.goal}`;
    this.save.clanWeeklyClaimed = true;
    this.save.dust += CLAN_WEEKLY_DUST;
    this.refreshClanTokenDay(now);
    const { awarded, earnedToday } = applyTokenCap(this.save.clanTokensEarnedToday, CLAN_WEEKLY_TOKENS);
    this.save.clanTokensEarnedToday = earnedToday;
    this.save.clanTokens += awarded;
    if (this.save.clan) {
      const prev = readClanSeasonRecord(this.save.clan);
      this.save.clan = { ...this.save.clan, tokens: prev.tokens + awarded };
    }
    const tokenNote = awarded > 0 ? `, +${awarded} tokens` : '';
    this.toast(`Week: +${CLAN_WEEKLY_DUST} dust${tokenNote}`, 'good');
    this.changed();
    return null;
  }

  private noteClanWeeklyWin(now = Date.now()): void {
    if (!this.clanWeeklyUnlocked()) return;
    this.refreshClanWeekly(now);
    this.save.clanWeeklyWins += 1;
  }

  get clan(): ClanData | null {
    return this.save.clan;
  }

  /** Global season number (shared by every player at this instant). */
  get seasonNumber(): number {
    return currentGlobalSeason().seasonId;
  }

  get seasonDay(): number {
    return seasonDayNumber(seasonNow());
  }

  get seasonRemainingMs(): number {
    return seasonRemainingMsAt(seasonNow());
  }

  /**
   * Snap the save onto the global season. Wipes progression once when the
   * stored season id is behind. Same id with a personal start only rewrites
   * the window. Returns true when a rollover wipe ran.
   */
  syncGlobalSeason(now = seasonNow()): boolean {
    if (this.seasonSyncing) return false;
    const stored =
      typeof this.save.season?.seasonId === 'number' && Number.isFinite(this.save.season.seasonId)
        ? Math.floor(this.save.season.seasonId)
        : 0;
    const current = currentGlobalSeason(now).seasonId;
    if (
      stored >= 1 &&
      stored < current &&
      !this.save.livingAiWorld?.clans?.length &&
      this.save.livingAiLedger &&
      this.save.livingAiLedger.seasonId === stored
    ) {
      this.save.livingAiWorld = restoreLivingAiWorld(this.save.livingAiLedger, seasonDayNumber(now), now);
    }
    this.seasonSyncing = true;
    try {
      const result = alignSaveToGlobalSeason(this.save, now);
      if (result.rolled) {
        this.applySeasonResetRuntime(result.save, 'rollover', result.grantedNames);
        return true;
      }
      if (result.patched) {
        this.save = result.save;
        this.persist();
      }
      return false;
    } finally {
      this.seasonSyncing = false;
    }
  }

  /** Replace the in-memory save (cloud pull). Class unpicked → reopen class pick. */
  replaceSave(save: SaveData): void {
    const rolled = this.save.classPicked && !save.classPicked;
    this.save = save;
    if (rolled) {
      this.battle = null;
      this.pvpPlayback = null;
      this.mode = 'camp';
      this.dungeonCtx = null;
      this.lives = MAX_LIVES;
      this.say(`Season ${save.season.seasonId} begins. Re-pick your class.`);
      this.emit({ t: 'season-reset' });
    }
    this.persist();
    this.emit({ t: 'change' });
  }

  /** Stable human id for shared clan halls (auth userId when signed in). */
  ensureClanHumanId(): string {
    if (this.save.clanHumanId) return this.save.clanHumanId;
    const session = readAuthSession(this.storage);
    const id = session?.userId
      ? `human_${session.userId}`
      : `human_${Math.floor(this.rng.next() * 1e9).toString(36)}`;
    this.save.clanHumanId = id;
    return id;
  }

  clanDisplayName(): string {
    const session = readAuthSession(this.storage);
    if (session?.username) return sanitizeMemberName(session.username);
    return 'You';
  }

  private playerClanSnapshot(): ClanPlayerSnapshot {
    return {
      heroClass: this.save.heroClass,
      level: this.save.level,
      cp: this.cp,
      loadout: this.save.loadout,
      primary: this.save.primary,
      humanId: this.ensureClanHumanId(),
      name: this.clanDisplayName(),
    };
  }

  /** Min gap between render-triggered cloud syncs (avoids sync→changed→render loops). */
  private static readonly CLOUD_SYNC_MIN_MS = 15_000;
  private lastCloudSyncAt = 0;
  private cloudSyncInFlight = false;

  /** Pull latest shared hall into this save (other reals may have joined). */
  syncClanFromHall(): void {
    const clan = this.save.clan;
    if (!clan) return;
    this.syncClanFromLocalHall();
    if (canUseClanHallCloud(this.storage)) {
      void this.syncClanFromCloudHall();
    }
  }

  private syncClanFromLocalHall(): void {
    const clan = this.save.clan;
    if (!clan) return;
    const hall = lookupClanHall(this.storage, clan.code);
    if (!hall) {
      publishClanHall(this.storage, clan);
      return;
    }
    const humanId = this.ensureClanHumanId();
    const record = mergeClanSeasonRecords(clan, hall);
    if (!hall.members.some((m) => m.id === humanId)) {
      const admitted = admitRealMember({ ...hall, ...record }, this.playerClanSnapshot());
      if (admitted.ok) {
        this.save.clan = viewClanForHuman({ ...admitted.clan, ...record }, humanId);
        publishClanHall(this.storage, this.save.clan);
        return;
      }
    }
    this.save.clan = viewClanForHuman({ ...hall, ...record }, humanId);
  }

  private toastClanApiFailure(
    result: { error: string; status: number; retryAfterSec?: number },
    key: string,
  ): void {
    if (!shouldAnnounceApiFailure({ error: result.error, status: result.status })) return;
    if (!claimApiErrorAnnounce(key)) return;
    this.toast(
      friendlyApiError({
        error: result.error,
        status: result.status,
        retryAfterSec: result.retryAfterSec,
        surface: 'clan',
      }),
      'bad',
    );
  }

  private clanRosterKey(clan: { members: { id: string; cp: number; level: number; role: string; heroClass: string }[] }): string {
    return clan.members
      .map((m) => `${m.id}:${m.role}:${m.heroClass}:${m.level}:${m.cp}`)
      .join('|');
  }

  private async syncClanFromCloudHall(): Promise<void> {
    const clan = this.save.clan;
    if (!clan || !canUseClanHallCloud(this.storage)) return;
    const now = Date.now();
    if (this.cloudSyncInFlight || now - this.lastCloudSyncAt < Game.CLOUD_SYNC_MIN_MS) return;
    this.cloudSyncInFlight = true;
    this.lastCloudSyncAt = now;
    try {
      const beforeKey = this.clanRosterKey(clan);
      const result = await cloudSyncHall(this.storage, clan.code, this.playerClanSnapshot());
      if (!result.ok) {
        if (result.fallback) this.syncClanFromLocalHall();
        else this.toastClanApiFailure(result, 'clan-sync');
        return;
      }
      const humanId = this.ensureClanHumanId();
      const record = mergeClanSeasonRecords(clan, result.clan);
      const next = viewClanForHuman({ ...result.clan, ...record }, humanId);
      this.save.clan = next;
      publishClanHall(this.storage, next);
      // Skip changed() when nothing moved — otherwise hall render → sync → render loops.
      if (this.clanRosterKey(next) !== beforeKey) this.changed();
    } finally {
      this.cloudSyncInFlight = false;
    }
  }

  private publishHall(): void {
    if (!this.seasonSyncing) this.syncGlobalSeason();
    if (!this.save.clan) return;
    const seasonId = currentGlobalSeason().seasonId;
    if (this.save.clan.seasonId !== seasonId) {
      this.save.clan = { ...this.save.clan, seasonId };
    }
    publishClanHall(this.storage, this.save.clan);
    if (canUseClanHallCloud(this.storage)) {
      void cloudPublishHall(this.storage, this.save.clan).then((result) => {
        if (!result.ok) this.toastClanApiFailure(result, 'clan-publish');
      });
    }
  }

  syncPlayerClanMember(): void {
    const clan = this.save.clan;
    if (!clan) return;
    const humanId = this.ensureClanHumanId();
    let me = clan.members.find((m) => m.id === humanId) ?? clan.members.find((m) => m.isPlayer);
    if (!me) return;
    me.id = humanId;
    me.name = this.clanDisplayName();
    me.heroClass = this.save.heroClass;
    me.level = this.save.level;
    me.cp = this.cp;
    me.loadout = [...this.save.loadout];
    me.primary = this.save.primary;
    me.isPlayer = true;
    me.isAi = false;
    this.publishHall();
  }

  async createClan(name: string): Promise<string | null> {
    if (this.save.clan) return 'Already in a clan.';
    if (!this.save.classPicked) return 'Pick a class first.';
    if (this.save.crystals < CLAN_CREATE_COST) return `Need ${CLAN_CREATE_COST} crystals to found a clan.`;
    this.save.crystals -= CLAN_CREATE_COST;
    const local = createClan(this.rng, sanitizeClanName(name), this.playerClanSnapshot());
    this.save.clan = await this.bindJoinedClanStanding(local);

    if (canUseClanHallCloud(this.storage)) {
      const cloud = await cloudCreateHall(this.storage, local.name, this.playerClanSnapshot(), {
        clanId: local.id,
        code: local.code,
      });
      if (cloud.ok) {
        const bound = await this.bindJoinedClanStanding(cloud.clan);
        this.save.clan = viewClanForHuman(bound, this.ensureClanHumanId());
        publishClanHall(this.storage, this.save.clan);
      } else if (cloud.fallback) {
        publishClanHall(this.storage, this.save.clan);
        this.toast('Clan cloud offline. Hall saved on this device.', 'info');
      } else {
        this.save.clan = null;
        this.save.crystals += CLAN_CREATE_COST;
        return friendlyApiError({
          error: cloud.error,
          status: cloud.status,
          retryAfterSec: cloud.retryAfterSec,
          surface: 'clan',
        });
      }
    } else {
      publishClanHall(this.storage, this.save.clan);
    }

    this.say(
      `Clan ${this.save.clan.name} founded. Code ${this.save.clan.code}.`,
    );
    this.toast(`Clan founded (−${CLAN_CREATE_COST} crystals)`, 'good');
    this.advanceTutorial('clan');
    this.changed();
    return null;
  }

  /** Local player's clan role (member if missing). */
  myClanRole(): ClanRole {
    const clan = this.save.clan;
    if (!clan) return 'member';
    const humanId = this.ensureClanHumanId();
    const me = clan.members.find((m) => m.id === humanId) ?? clan.members.find((m) => m.isPlayer);
    return me?.role ?? 'member';
  }

  /**
   * Join an existing published clan by permanent code OR one-time officer invite token.
   * Replaces class-priority AI when AI remain; never kicks real players.
   * Living AI dens codes (shown on board inspect) materialize into a joinable hall.
   * Signed-in players use the cross-device API for permanent codes; guests/local-dev fall back to same-origin storage.
   */
  async joinClan(code: string): Promise<string | null> {
    if (this.save.clan) return 'Already in a clan.';
    if (!this.save.classPicked) return 'Pick a class first.';
    if (!code.trim()) return 'Enter a clan code or invite link.';
    const target = resolveJoinTarget(this.storage, code);
    if (target.kind === 'error') return target.error;
    const humanId = this.ensureClanHumanId();
    let swap = '';
    let via = '';

    if (target.kind === 'invite') {
      const hall = lookupClanHall(this.storage, target.code);
      if (!hall) return 'Invite points to a missing hall.';
      const result = admitRealMember(hall, this.playerClanSnapshot());
      if (!result.ok) return result.error;
      consumeClanInvite(this.storage, target.invite.token);
      this.save.clan = viewClanForHuman(result.clan, humanId);
      this.publishHall();
      swap = result.replacedAi
        ? ` Replaced AI ${result.replacedAi.name} (${result.replacedAi.heroClass}, ${result.replacedAi.cp} CP).`
        : '';
      via = ' via invite link';
    } else {
      const clean = target.code;
      let joined = false;
      if (canUseClanHallCloud(this.storage)) {
        const cloud = await cloudJoinHall(this.storage, clean, this.playerClanSnapshot());
        if (cloud.ok) {
          this.save.clan = viewClanForHuman(cloud.clan, humanId);
          publishClanHall(this.storage, cloud.clan);
          const replaced = cloud.meta?.replacedAi as
            | { name?: string; cp?: number; heroClass?: string }
            | null
            | undefined;
          if (replaced?.name) {
            const klass = replaced.heroClass ? `${replaced.heroClass}, ` : '';
            swap = ` Replaced AI ${replaced.name}${typeof replaced.cp === 'number' ? ` (${klass}${replaced.cp} CP)` : ''}.`;
          }
          joined = true;
        } else if (cloud.fallback) {
          const hall = lookupClanHall(this.storage, clean);
          if (hall) {
            const result = admitRealMember(hall, this.playerClanSnapshot());
            if (!result.ok) return result.error;
            this.save.clan = viewClanForHuman(result.clan, humanId);
            this.publishHall();
            swap = result.replacedAi
              ? ` Replaced AI ${result.replacedAi.name} (${result.replacedAi.heroClass}, ${result.replacedAi.cp} CP).`
              : '';
            joined = true;
          } else {
            const lookup = await cloudLookupHall(clean);
            if (lookup.ok) {
              const result = admitRealMember(lookup.clan, this.playerClanSnapshot());
              if (!result.ok) return result.error;
              this.save.clan = viewClanForHuman(result.clan, humanId);
              publishClanHall(this.storage, result.clan);
              swap = result.replacedAi
                ? ` Replaced AI ${result.replacedAi.name} (${result.replacedAi.heroClass}, ${result.replacedAi.cp} CP).`
                : '';
              joined = true;
            } else if (!lookup.fallback) {
              return friendlyApiError({
                error: lookup.error,
                status: lookup.status,
                surface: 'clan',
              });
            }
            // else: cloud offline + no local hall → try living dens below
          }
        } else if (cloud.error !== 'not_found') {
          return friendlyApiError({
            error: cloud.error,
            status: cloud.status,
            retryAfterSec: cloud.retryAfterSec,
            surface: 'clan',
          });
        }
        // not_found → try living dens below
      } else {
        const hall = lookupClanHall(this.storage, clean);
        if (hall) {
          const result = admitRealMember(hall, this.playerClanSnapshot());
          if (!result.ok) return result.error;
          this.save.clan = viewClanForHuman(result.clan, humanId);
          this.publishHall();
          swap = result.replacedAi
            ? ` Replaced AI ${result.replacedAi.name} (${result.replacedAi.heroClass}, ${result.replacedAi.cp} CP).`
            : '';
          joined = true;
        }
      }

      if (!joined) {
        const dens = await this.claimLivingAiDensHall(clean);
        if (dens.kind === 'error') return dens.error;
        if (dens.kind === 'miss') {
          return 'No clan with that code. Ask an officer for an invite.';
        }
        this.save.clan = viewClanForHuman(dens.clan, humanId);
        swap = dens.swap;
        via = ' (living dens)';
      }
    }

    // Rebind W/L/tokens to the joined hall (never keep the previous clan's record).
    const bound = await this.bindJoinedClanStanding(this.save.clan!);
    this.save.clan = viewClanForHuman(bound, humanId);
    this.publishHall();

    this.say(`Joined ${this.save.clan!.name} (${this.save.clan!.code})${via}.${swap}`);
    this.toast(`Joined ${this.save.clan!.name}`, 'good');
    this.advanceTutorial('clan');
    this.changed();
    return null;
  }

  /**
   * When a join code is missing from local/cloud halls, try materializing a living AI dens.
   * Registers the dens as a real hall (local + cloud when signed in) and removes it from the AI world.
   */
  private async claimLivingAiDensHall(
    clean: string,
  ): Promise<
    | { kind: 'claimed'; clan: ClanData; swap: string }
    | { kind: 'miss' }
    | { kind: 'error'; error: string }
  > {
    const world = this.ensureLivingAiWorld();
    const claim = claimLivingAiClanByCode(world, clean, this.playerClanSnapshot());
    if (!claim.ok) {
      if (/no living ai dens/i.test(claim.error)) return { kind: 'miss' };
      return { kind: 'error', error: claim.error };
    }

    this.save.livingAiWorld = claim.world;
    let clan = claim.clan;

    if (canUseClanHallCloud(this.storage)) {
      const created = await cloudCreateHall(this.storage, clan.name, this.playerClanSnapshot(), {
        clanId: clan.id,
        code: clan.code,
      });
      if (created.ok) {
        const published = await cloudPublishHall(this.storage, clan);
        if (published.ok) clan = published.clan;
        publishClanHall(this.storage, clan);
      } else if (created.error === 'code_taken') {
        // Rare collision with a human hall that appeared between join+create — join that instead.
        const join = await cloudJoinHall(this.storage, clan.code, this.playerClanSnapshot());
        if (join.ok) {
          clan = join.clan;
          publishClanHall(this.storage, clan);
        } else {
          publishClanHall(this.storage, clan);
        }
      } else if (created.fallback) {
        publishClanHall(this.storage, clan);
      } else {
        // Still materialize locally so dens codes work; cloud can catch up on later publish.
        publishClanHall(this.storage, clan);
      }
    } else {
      publishClanHall(this.storage, clan);
    }

    const swap = claim.replacedAi
      ? ` Replaced AI ${claim.replacedAi.name} (${claim.replacedAi.heroClass}, ${claim.replacedAi.cp} CP).`
      : '';
    return { kind: 'claimed', clan, swap };
  }

  /** Request join (pending officer/leader approval). Does not admit yet. */
  requestClanJoin(code: string): string | null {
    if (this.save.clan) return 'Already in a clan.';
    if (!this.save.classPicked) return 'Pick a class first.';
    const clean = sanitizeClanCode(code);
    if (!clean) return 'Enter a clan code.';
    const res = requestClanJoin(this.storage, clean, this.playerClanSnapshot());
    if (!res.ok) return res.error;
    this.toast('Join request sent. Waiting on an officer.', 'info');
    this.say(`Requested to join clan ${clean}.`);
    this.changed();
    return null;
  }

  /** Officer/leader: mint a one-time invite link (expires in 24h). */
  createOfficerInvite(ttlMs?: number): { token: string; expiresAt: number } | string {
    if (!this.save.clan) return 'Join or create a clan first.';
    if (!canApproveJoins(this.myClanRole())) return 'Officers and leaders can mint invite links.';
    this.syncClanFromHall();
    this.publishHall();
    const res = createClanInvite(
      this.storage,
      this.save.clan.code,
      this.ensureClanHumanId(),
      this.rng,
      ttlMs != null ? { ttlMs } : undefined,
    );
    if (!res.ok) return res.error;
    this.toast('One-time invite link created', 'good');
    this.changed();
    return { token: res.invite.token, expiresAt: res.invite.expiresAt };
  }

  listPendingClanJoins(): ClanPendingJoin[] {
    if (!this.save.clan) return [];
    return listPendingJoins(this.storage, this.save.clan.code);
  }

  /** Officer/leader: approve a pending join request. */
  approveClanJoin(humanId: string): string | null {
    if (!this.save.clan) return 'Not in a clan.';
    if (!canApproveJoins(this.myClanRole())) return 'Officers and leaders can approve joins.';
    const res = approvePendingJoin(this.storage, this.save.clan.code, humanId);
    if (!res.ok) return res.error;
    this.save.clan = viewClanForHuman(res.clan, this.ensureClanHumanId());
    this.publishHall();
    const note = res.replacedAiName ? ` (replaced AI ${res.replacedAiName})` : '';
    this.toast(`Approved join${note}`, 'good');
    this.say(`Approved a pending join${note}.`);
    this.changed();
    return null;
  }

  denyClanJoin(humanId: string): string | null {
    if (!this.save.clan) return 'Not in a clan.';
    if (!canApproveJoins(this.myClanRole())) return 'Officers and leaders can deny joins.';
    const res = denyPendingJoin(this.storage, this.save.clan.code, humanId);
    if (!res.ok) return res.error;
    this.toast('Denied join request', 'info');
    this.changed();
    return null;
  }

  /** Officer/leader: kick an AI filler from the roster. */
  kickClanAi(memberId: string): string | null {
    if (!this.save.clan) return 'Not in a clan.';
    if (!canKickAi(this.myClanRole())) return 'Officers and leaders can kick AI fillers.';
    this.syncClanFromHall();
    const res = kickAiMember(this.save.clan, memberId);
    if (!res.ok) return res.error;
    this.save.clan = viewClanForHuman(res.clan, this.ensureClanHumanId());
    this.publishHall();
    this.toast('AI filler removed', 'good');
    this.changed();
    return null;
  }

  /** Leader only: promote member → officer or demote officer → member. */
  setClanMemberRole(memberId: string, role: 'officer' | 'member'): string | null {
    if (!this.save.clan) return 'Not in a clan.';
    if (!canPromoteDemote(this.myClanRole())) return 'Only the leader can promote or demote.';
    this.syncClanFromHall();
    const res = setMemberRole(this.save.clan, memberId, role);
    if (!res.ok) return res.error;
    this.save.clan = viewClanForHuman(res.clan, this.ensureClanHumanId());
    this.publishHall();
    this.toast(role === 'officer' ? 'Promoted to officer' : 'Demoted to member', 'good');
    this.changed();
    return null;
  }

  async leaveClan(): Promise<string | null> {
    if (!this.save.clan) return 'Not in a clan.';
    const name = this.save.clan.name;
    const code = this.save.clan.code;
    const humanId = this.ensureClanHumanId();
    // Remove seat only — hall season record stays for remaining members.
    removeMemberFromHall(this.storage, code, humanId);
    if (canUseClanHallCloud(this.storage)) {
      const cloud = await cloudLeaveHall(this.storage);
      if (!cloud.ok && !cloud.fallback && cloud.status !== 404) {
        // Re-publish local seat so leave can retry; keep save cleared only after soft fail.
        this.toast(
          friendlyApiError({
            error: cloud.error,
            status: cloud.status,
            retryAfterSec: cloud.retryAfterSec,
            surface: 'clan',
          }),
          'bad',
        );
      }
    }
    // Clear membership binding. Personal quest counters (clanWins) stay; hall UI
    // reads clan.wins which is gone with save.clan. Do not wipe clan_results.
    this.save.clan = null;
    this.say(`Left ${name}.`);
    this.changed();
    return null;
  }

  /**
   * After create/join, bind the local view to the hall's season record and
   * optionally hydrate from the live clan board when the hall payload is empty.
   */
  private async bindJoinedClanStanding(clan: ClanData): Promise<ClanData> {
    let next = { ...clan, ...readClanSeasonRecord(clan) };
    const empty =
      (next.wins ?? 0) === 0 && (next.losses ?? 0) === 0 && (next.tokens ?? 0) === 0;
    if (empty && next.code) {
      try {
        const { fetchLiveClanBoard } = await import('./clanBoardClient');
        const live = await fetchLiveClanBoard(this.save.season.seasonId, next.code);
        if (live.ok) {
          const hit = live.entries.find(
            (e) => (e.code || '').toUpperCase() === next.code.toUpperCase(),
          );
          if (hit) {
            next = {
              ...next,
              ...mergeClanSeasonRecords(next, {
                wins: hit.wins,
                losses: hit.losses ?? 0,
                tokens: hit.tokens ?? 0,
              }),
            };
          }
        }
      } catch {
        /* offline / stub */
      }
    }
    return next;
  }

  /**
   * Fill missing AI seats up to {@link CLAN_MAX_SIZE}, scaled to the player.
   * Also raises existing AI fillers that have fallen behind the player's level.
   * A full bench that is already at level is a no-op.
   */
  fillAiClanRoster(): string | null {
    if (!this.save.clan) return 'Join or create a clan first.';
    this.syncClanFromHall();
    this.save.clan.members = this.save.clan.members.map(normalizeClanMember);
    const scaled = scaleAiRosterToPlayer(this.save.clan.members, this.rng, this.save.level);
    this.save.clan.members = scaled.members;
    const added =
      this.save.clan.members.length >= CLAN_MAX_SIZE
        ? []
        : fillAiRoster(this.save.clan, this.rng, this.save.level, 'scaled');
    if (!added.length && scaled.scaled === 0) {
      return `Clan is already full (${CLAN_MAX_SIZE}/${CLAN_MAX_SIZE}).`;
    }
    if (added.length) this.save.clan.members.push(...added);
    this.publishHall();
    const total = this.save.clan.members.length;
    if (added.length && scaled.scaled) this.toast(`AI ${total}/${CLAN_MAX_SIZE} · scaled`, 'good');
    else if (added.length) this.toast(`AI filled to ${total}/${CLAN_MAX_SIZE}`, 'good');
    else this.toast(`AI scaled to Lv ${this.save.level}`, 'good');
    this.changed();
    return null;
  }

  /** @deprecated Prefer fillAiClanRoster — same behavior (mock recruit alias). */
  recruitClanRoster(): string | null {
    return this.fillAiClanRoster();
  }

  clanRosterReady(): boolean {
    return !!this.save.clan && rosterReady(this.save.clan.members);
  }

  clanMissingClasses(): HeroClass[] {
    return this.save.clan ? missingClasses(this.save.clan.members) : [...HERO_CLASSES];
  }

  /** Current roster team CP + Scout/Veteran/Nightscar status for Clan Hall UI. */
  clanBracketStatus(now = Date.now()): ClanBracketStatus {
    this.syncPlayerClanMember();
    const roster =
      this.save.clan && this.clanRosterReady()
        ? pickQueueRoster(this.save.clan.members, this.save.heroClass, this.save.queueSeats)
        : null;
    const teamCp = roster ? teamCpSum(roster) : this.cp * 4;
    const bracket = assignBracket(teamCp);
    const floorMet = meetsClanQueueFloor(this.save.stagesCleared, this.cp);
    const today = dayKey(now);
    const challengeLeft = challengeUpAvailable(this.save.clanChallengeUpDayKey, today) ? 1 : 0;
    const nxt = nextBracket(bracket);
    return {
      teamCp,
      bracket,
      label: CLAN_BRACKET_LABEL[bracket],
      floorMet,
      floorMessage: clanQueueFloorMessage(),
      challengeUpLeft: challengeLeft,
      canChallengeUp: floorMet && !!roster && challengeLeft > 0 && !!nxt,
      nextBracket: nxt,
      nextLabel: nxt ? CLAN_BRACKET_LABEL[nxt] : null,
      nightscarShopUnlocked: this.save.clanNightscarUnlocked,
    };
  }

  /**
   * Ensure a free Practice Hall + AI fillers exist (playtest / AI practice queue).
   * Does not start a fight — used by the queue wait sheet to show lineup early.
   */
  ensurePracticeClanRoster(): string | null {
    if (!this.save.classPicked) return 'Pick a class first.';
    if (!this.save.clan) {
      this.save.clan = createClan(this.rng, 'Practice Hall', this.playerClanSnapshot());
      this.publishHall();
      this.say(`Practice Hall opened. Code ${this.save.clan.code}.`);
      this.changed();
    }
    const fillErr = this.fillAiClanRoster();
    if (fillErr && !this.clanRosterReady()) return fillErr;
    return null;
  }

  /**
   * Playtest helper: ensure a clan exists, fill AI teammates, queue 4v4 vs AI rivals.
   * Creates a free "Practice Hall" clan when the player is not in one.
   * Soft floor still applies (same as ranked queue) so solo test mirrors live rules.
   */
  queuePractice4v4(opts?: {
    challengeUp?: boolean;
    waitS?: number;
    /** Pre-seeded rivals from the match-found sheet (keeps preview = fight). */
    enemyRoster?: ClanMember[];
    livingAiClanId?: string;
    livingAiClanName?: string;
  }): string | null {
    if (this.mode === 'pvp') return 'Clan fight in progress.';
    if (this.mode !== 'camp' || this.battle) return 'Retreat to camp before queuing.';
    const warm = this.ensurePracticeClanRoster();
    if (warm) return warm;
    this.advanceTutorial('clan');
    return this.queueClanPvp(opts);
  }

  // ---- Ascended Seals / Clan Raid -----------------------------------------

  refreshClanRaidWeek(now = Date.now()): void {
    const week = clanRaidWeekKey(now);
    if (this.save.clanRaidWeekKey !== week) {
      this.save.clanRaidWeekKey = week;
      this.save.clanRaidAttemptsUsed = 0;
    }
  }

  clanRaidAttemptsLeft(now = Date.now()): number {
    this.refreshClanRaidWeek(now);
    return Math.max(0, CLAN_RAID_WEEKLY_ATTEMPTS - this.save.clanRaidAttemptsUsed);
  }

  clanRaidUnlocked(): boolean {
    return !!this.save.clan && this.save.stagesCleared >= CLAN_RAID_STAGE_FLOOR;
  }

  clanRaidStatus(now = Date.now()): {
    unlocked: boolean;
    attemptsLeft: number;
    attemptsMax: number;
    seals: number;
    fragments: number;
    weekKey: string;
  } {
    this.refreshClanRaidWeek(now);
    return {
      unlocked: this.clanRaidUnlocked(),
      attemptsLeft: this.clanRaidAttemptsLeft(now),
      attemptsMax: CLAN_RAID_WEEKLY_ATTEMPTS,
      seals: this.save.ascendedSeals,
      fragments: this.save.ascendedSealFragments,
      weekKey: this.save.clanRaidWeekKey,
    };
  }

  /**
   * Start weekly Clan Raid boss on the Phaser stage.
   * Rewards: Ascended Seal or Fragments only (no marks / chests / bracket bonus).
   * Shared multiplayer HP is stubbed — party of 4 (you + 3 AI) vs boss.
   */
  startClanRaid(): string | null {
    if (this.mode === 'pvp' || this.mode === 'dungeon') return 'Finish your current fight first.';
    if (this.battle) return 'Retreat to camp before starting Clan Raid.';
    if (!this.save.clan) return 'Join a clan first.';
    if (this.save.stagesCleared < CLAN_RAID_STAGE_FLOOR) {
      return 'Clear Nightscar Depths (Act 10) to unlock Clan Raid.';
    }
    this.refreshClanRaidWeek();
    if (this.save.clanRaidAttemptsUsed >= CLAN_RAID_WEEKLY_ATTEMPTS) {
      return `No Clan Raid attempts left this week (${CLAN_RAID_WEEKLY_ATTEMPTS}/${CLAN_RAID_WEEKLY_ATTEMPTS}).`;
    }
    // Ensure AI fillers so the stage always shows a full 4-hero party.
    this.fillAiClanRoster();
    const input = this.heroInput();
    const allies = buildClanRaidAllies(
      this.save.clan,
      this.save.heroClass,
      this.save.level,
      {
        atk: input.stats.atk,
        def: input.stats.def,
        hp: input.stats.hp,
        haste: input.stats.haste,
      },
      this.rng,
    );
    this.save.clanRaidAttemptsUsed += 1;
    const d = CLAN_RAID_DUNGEON;
    this.resetFightTracking();
    this.dungeonCtx = { dungeon: d, loot: [], xp: 0, clanRaid: true };
    this.battle = new Battle(this.buildDungeonRun(d), input, this.rng, {
      raidAllies: allies,
      raidEnemyHpMul: CLAN_RAID_ENEMY_HP_MUL,
      raidEnemyAtkMul: CLAN_RAID_ENEMY_ATK_MUL,
      raidBossHpMul: CLAN_RAID_BOSS_HP_MUL,
      raidBossAtkMul: CLAN_RAID_BOSS_ATK_MUL,
      allySwingMul: CLAN_RAID_ALLY_SWING_MUL,
    });
    this.battle.setAutoCast(this.autoCast);
    this.mode = 'dungeon';
    this.lives = MAX_LIVES;
    this.acc = 0;
    this.say(
      `Clan Raid. Party of ${allies.length} (${this.clanRaidAttemptsLeft()}/${CLAN_RAID_WEEKLY_ATTEMPTS} left). Seals and fragments only.`,
    );
    this.emit({ t: 'run' });
    this.changed();
    return null;
  }

  clanDungeonRaidUnlocked(tier: ClanDungeonRaidTier = 1): boolean {
    if (!this.save.clan || this.save.stagesCleared < CLAN_DUNGEON_RAID_STAGE_FLOOR) return false;
    if (tier === 1) return true;
    const prev = clanDungeonRaidTierDef((tier - 1) as ClanDungeonRaidTier).dungeon.id;
    return !!this.save.dungeons[prev]?.cleared;
  }

  clanDungeonRaidsLeft(now = Date.now()): number {
    this.refreshClanDungeonRaidDay(now);
    return Math.max(0, CLAN_DUNGEON_RAID_DAY_CAP - this.save.clanDungeonRaidsToday);
  }

  clanDungeonRaidStatus(now = Date.now(), tier: ClanDungeonRaidTier = 1): {
    unlocked: boolean;
    raidsLeft: number;
    raidsMax: number;
    keyCost: number;
    tier: ClanDungeonRaidTier;
    name: string;
    legendaryGate: number;
    legendaryHave: number;
    gateMet: boolean;
  } {
    this.refreshClanDungeonRaidDay(now);
    this.refreshKeys(now);
    const def = clanDungeonRaidTierDef(tier);
    const legendaryHave = equippedLegendarySetPieces(this.save.gear, RAID2_SET_ID);
    return {
      unlocked: this.clanDungeonRaidUnlocked(tier),
      raidsLeft: this.clanDungeonRaidsLeft(now),
      raidsMax: CLAN_DUNGEON_RAID_DAY_CAP,
      keyCost: CLAN_DUNGEON_RAID_KEY_COST,
      tier,
      name: def.dungeon.name,
      legendaryGate: tier === 3 ? RAID3_LEGENDARY_GATE : 0,
      legendaryHave,
      gateMet: tier !== 3 || raid3LegendaryGateMet(this.save.gear),
    };
  }

  /**
   * Start a Clan Dungeon Raid tier: 10 floors, party of 4, 4 keys, 1/day across tiers.
   * Gear uses Ascended tables, then each item rolls 1–100 (51+ keep).
   */
  startClanDungeonRaid(tierRaw: ClanDungeonRaidTier | number = 1): string | null {
    const tier = parseClanDungeonRaidTier(tierRaw);
    const def = clanDungeonRaidTierDef(tier);
    const name = def.dungeon.name;
    if (this.mode === 'pvp' || this.mode === 'dungeon') return 'Finish your current fight first.';
    if (this.battle) return `Retreat to camp before starting ${name}.`;
    if (!this.save.clan) return 'Join a clan first.';
    if (this.save.stagesCleared < CLAN_DUNGEON_RAID_STAGE_FLOOR) {
      return 'Clear Nightscar Depths (Act 10) to unlock Clan Dungeon Raid.';
    }
    if (tier === 2 && !this.clanDungeonRaidUnlocked(2)) {
      return 'Clear Clan Dungeon Raid to unlock Clan Dungeon Raid 2.';
    }
    if (tier === 3 && !this.clanDungeonRaidUnlocked(3)) {
      return 'Clear Clan Dungeon Raid 2 to unlock Clan Dungeon Raid 3.';
    }
    if (tier === 3 && !raid3LegendaryGateMet(this.save.gear)) {
      const have = equippedLegendarySetPieces(this.save.gear, RAID2_SET_ID);
      return `Need ${RAID3_LEGENDARY_GATE} Legendary ${SETS[RAID2_SET_ID].name} pieces equipped (${have}/${RAID3_LEGENDARY_GATE}).`;
    }
    this.refreshClanDungeonRaidDay();
    if (this.save.clanDungeonRaidsToday >= CLAN_DUNGEON_RAID_DAY_CAP) {
      return 'Clan Dungeon Raid already used today (1/day).';
    }
    this.refreshKeys();
    if (this.save.keys < CLAN_DUNGEON_RAID_KEY_COST) {
      return `Need ${CLAN_DUNGEON_RAID_KEY_COST} Keys to enter ${name}.`;
    }
    this.fillAiClanRoster();
    const input = this.heroInput();
    const allies = buildClanRaidAllies(
      this.save.clan,
      this.save.heroClass,
      this.save.level,
      {
        atk: input.stats.atk,
        def: input.stats.def,
        hp: input.stats.hp,
        haste: input.stats.haste,
      },
      this.rng,
    );
    this.save.keys -= CLAN_DUNGEON_RAID_KEY_COST;
    this.save.clanDungeonRaidsToday += 1;
    const d = def.dungeon;
    this.resetFightTracking();
    this.dungeonCtx = { dungeon: d, loot: [], xp: 0, clanDungeonRaid: true, clanDungeonRaidTier: tier };
    this.battle = new Battle(this.buildDungeonRun(d), input, this.rng, {
      raidAllies: allies,
      raidEnemyHpMul: def.enemyHpMul,
      raidEnemyAtkMul: def.enemyAtkMul,
      raidBossHpMul: def.bossHpMul,
      raidBossAtkMul: def.bossAtkMul,
      allySwingMul: def.allySwingMul,
    });
    this.battle.setAutoCast(this.save.settings.autoCast);
    this.mode = 'dungeon';
    this.lives = MAX_LIVES;
    this.acc = 0;
    this.say(
      `${name}. Party of ${allies.length} (−${CLAN_DUNGEON_RAID_KEY_COST} Keys). ${this.clanDungeonRaidsLeft()}/${CLAN_DUNGEON_RAID_DAY_CAP} left today.`,
    );
    this.emit({ t: 'run' });
    this.changed();
    return null;
  }

  /** Craft Ascended Seals from fragments (inventory). Returns seals crafted or error. */
  craftAscendedSeals(count = 1): string | null {
    const n = Math.max(1, Math.floor(count));
    const need = n * ASCENDED_SEAL_FRAGMENTS_PER_SEAL;
    if (this.save.ascendedSealFragments < need) {
      const have = this.save.ascendedSealFragments;
      return `Need ${need} fragments (have ${have}). ${ASCENDED_SEAL_FRAGMENTS_PER_SEAL} → 1 Seal.`;
    }
    this.save.ascendedSealFragments -= need;
    this.save.ascendedSeals += n;
    this.toast(`Crafted ${n} Ascended Seal${n > 1 ? 's' : ''}`, 'good');
    this.changed();
    return null;
  }

  /** Craft as many seals as fragments allow. */
  craftAllAscendedSeals(): string | null {
    const n = sealsCraftableFrom(this.save.ascendedSealFragments);
    if (n <= 0) {
      return `Need ${ASCENDED_SEAL_FRAGMENTS_PER_SEAL} fragments per Seal (have ${this.save.ascendedSealFragments}).`;
    }
    return this.craftAscendedSeals(n);
  }

  /**
   * Snapshot the 4v4 queue roster with gear locked for matchmaking / peer sims.
   * Player uses live save gear; AI / real teammates keep their stored gear.
   */
  /**
   * Seat the chosen member for a class when two clanmates share it.
   * Passing the current pick or an unknown id clears the override.
   */
  setQueueSeat(heroClass: HeroClass, memberId: string): string | null {
    if (!this.save.clan) return 'Join a clan first.';
    if (heroClass === this.save.heroClass) return 'Your class seat is locked.';
    const pool = candidatesForClass(this.save.clan.members, heroClass);
    if (pool.length < 2) return 'No alternate for that seat.';
    const pick = pool.find((m) => m.id === memberId);
    if (!pick) return 'Unknown clanmate.';
    const strongest = pool[0]!;
    const next = { ...this.save.queueSeats };
    if (pick.id === strongest.id) delete next[heroClass];
    else next[heroClass] = pick.id;
    this.save.queueSeats = next;
    this.changed();
    return null;
  }

  /** Classes with 2+ candidates (for the queue seat UI). */
  queueSeatChoices(): { heroClass: HeroClass; picked: ClanMember; alts: ClanMember[] }[] {
    if (!this.save.clan) return [];
    const out: { heroClass: HeroClass; picked: ClanMember; alts: ClanMember[] }[] = [];
    for (const cls of PVP_LANE_ORDER) {
      if (cls === this.save.heroClass) continue;
      const pool = candidatesForClass(this.save.clan.members, cls);
      if (pool.length < 2) continue;
      const overrideId = this.save.queueSeats[cls];
      const picked = (overrideId && pool.find((m) => m.id === overrideId)) || pool[0]!;
      out.push({ heroClass: cls, picked, alts: pool.filter((m) => m.id !== picked.id) });
    }
    return out;
  }

  buildLiveQueueRoster():
    | {
        roster: ClanMember[];
        teamCp: number;
        avgCp: number;
        natural: ClanBracketId;
        matchBracket: ClanBracketId;
        usedChallenge: boolean;
        atTop: boolean;
      }
    | { error: string } {
    if (!this.save.clan) return { error: 'Join a clan first.' };
    if (!meetsClanQueueFloor(this.save.stagesCleared, this.cp)) {
      return { error: clanQueueFloorMessage() };
    }
    this.syncClanFromHall();
    this.save.clan.members = this.save.clan.members.map(normalizeClanMember);
    this.syncPlayerClanMember();
    const picked = pickQueueRoster(this.save.clan.members, this.save.heroClass, this.save.queueSeats);
    if (!picked) return { error: 'Need 4 members with one of each class ready.' };
    const roster = picked.map((m) =>
      m.isPlayer
        ? { ...m, gear: this.save.gear, level: this.save.level, cp: this.cp, isAi: false }
        : { ...m },
    );
    const teamCp = teamCpSum(roster);
    const natural = assignBracket(teamCp);
    return {
      roster,
      teamCp,
      avgCp: teamCp / roster.length,
      natural,
      matchBracket: natural,
      usedChallenge: false,
      atTop: natural === 'nightscar',
    };
  }

  /** True when signed in and live matchmaking API can be attempted. */
  canQueueLiveMatchmaking(): boolean {
    return canUseLiveMatchmaking(this.storage);
  }

  async enqueueLivePvp(opts?: {
    challengeUp?: boolean;
  }): Promise<MatchQueueResult | { ok: false; error: string; status: number; fallback: boolean }> {
    const built = this.buildLiveQueueRoster();
    if ('error' in built) {
      return { ok: false, error: built.error, status: 400, fallback: false };
    }
    let matchBracket = built.natural;
    let usedChallenge = false;
    if (opts?.challengeUp) {
      const nxt = nextBracket(built.natural);
      if (!nxt) return { ok: false, error: 'Already Nightscar.', status: 400, fallback: false };
      const today = dayKey();
      if (!challengeUpAvailable(this.save.clanChallengeUpDayKey, today)) {
        return { ok: false, error: 'Challenge-up already used today.', status: 400, fallback: false };
      }
      matchBracket = nxt;
      usedChallenge = true;
    }
    // The server derives the clan from this account's stored save. Push first
    // so a just-founded clan is what the queue checks, and refuse a stale cloud copy.
    this.persist();
    const pushed = await pushCloudSave(this.save, this.storage);
    if (pushed.status === 'conflict') {
      return {
        ok: false,
        error: 'Cloud save is newer. Sync before queueing.',
        status: 409,
        fallback: false,
      };
    }
    const clan = this.save.clan!;
    return enqueueLiveMatch(this.storage, {
      clanCode: clan.code,
      clanName: clan.name,
      teamCp: built.teamCp,
      avgCp: Math.round(built.avgCp),
      bracket: matchBracket,
      challengeUp: usedChallenge,
      atTop: built.atTop || matchBracket === 'nightscar',
      roster: built.roster,
      seasonId: this.save.season.seasonId,
    });
  }

  pollLivePvp(): Promise<MatchQueueResult> {
    return pollLiveMatch(this.storage);
  }

  cancelLivePvp(): Promise<MatchQueueResult> {
    return cancelLiveMatch(this.storage);
  }

  /**
   * Queue 4v4 auto-battle.
   * Local AI practice (default) or a live peer match from matchmaking.
   * Sim + rewards resolve immediately; Phaser stage plays the log, then emits `pvp`.
   * Pass `waitS` from the live queue meter (defaults to practice tight band).
   */
  queueClanPvp(opts?: {
    challengeUp?: boolean;
    waitS?: number;
    liveMatch?: LiveMatchPayload;
    /** Explicit AI practice label (no peers / guest / DB down). */
    practiceFallback?: boolean;
    /** Pre-seeded AI rivals (match-found preview). Ignored when liveMatch is set. */
    enemyRoster?: ClanMember[];
    /** Living AI clan id when rivals came from the seeded world. */
    livingAiClanId?: string;
    /** Display name for living AI rivals. */
    livingAiClanName?: string;
  }): string | null {
    if (this.mode === 'pvp') return 'Clan fight in progress.';
    if (this.mode !== 'camp' || this.battle) return 'Retreat to camp before queuing.';
    if (!this.save.clan) return 'Join a clan first.';
    if (!meetsClanQueueFloor(this.save.stagesCleared, this.cp)) {
      return clanQueueFloorMessage();
    }
    this.syncClanFromHall();
    this.save.clan.members = this.save.clan.members.map(normalizeClanMember);
    this.syncPlayerClanMember();
    const roster = pickQueueRoster(this.save.clan.members, this.save.heroClass, this.save.queueSeats);
    if (!roster) return 'Need 4 members with one of each class ready.';
    const teamCp = teamCpSum(roster);
    const natural = assignBracket(teamCp);
    let matchBracket: ClanBracketId = natural;
    let usedChallenge = false;
    const live = opts?.liveMatch;
    if (live) {
      matchBracket = live.bracket;
      // Challenge-up was already validated at enqueue; mark used if bracket > natural.
      if (live.bracket !== natural) {
        usedChallenge = true;
      }
    } else if (opts?.challengeUp) {
      const nxt = nextBracket(natural);
      if (!nxt) return 'Already Nightscar.';
      const today = dayKey();
      if (!challengeUpAvailable(this.save.clanChallengeUpDayKey, today)) {
        return 'Challenge-up already used today.';
      }
      matchBracket = nxt;
      usedChallenge = true;
    }
    const avgCp = teamCp / roster.length;
    let matchAvg = usedChallenge ? BRACKET_TARGET_AVG_CP[matchBracket] : avgCp;
    // Soft MMR within Nightscar: pull rival target so BiS stacks don't always stomp fresh peers.
    if (natural === 'nightscar' && !usedChallenge && !live) {
      if (!this.save.clanNightscarMmr) {
        this.save.clanNightscarMmr = seedNightscarSoftMmr(teamCp);
      }
      matchAvg = softNightscarMatchAvg(avgCp, this.save.clanNightscarMmr);
    }
    const atTop = natural === 'nightscar';
    const waitS = opts?.waitS ?? PRACTICE_MATCH_WAIT_S;
    const band = matchCpBandForQueue(waitS, { atTopOfLadder: atTop });
    let livingClanId = opts?.livingAiClanId;
    let livingClanName = opts?.livingAiClanName;
    let enemies = live
      ? live.enemy.roster.map((m) => normalizeClanMember({ ...m, isPlayer: false }))
      : opts?.enemyRoster && opts.enemyRoster.length === 4
        ? opts.enemyRoster.map((m) => normalizeClanMember({ ...m, isPlayer: false }))
        : null;
    if (!enemies && !live) {
      this.refreshLivingAiActivity();
      const living = this.pickLivingAiRival(matchAvg * 4);
      if (living) {
        enemies = living.roster.map((m) => normalizeClanMember({ ...m, isPlayer: false }));
        livingClanId = living.clanId;
        livingClanName = living.clanName;
      } else {
        enemies = buildOpponentRoster(this.rng, roster, matchAvg, { bandPct: band.pct });
      }
    }
    if (!enemies) enemies = buildOpponentRoster(this.rng, roster, matchAvg, { bandPct: band.pct });
    // Seeded RNG keeps practice/live sims + scored-win chest rolls deterministic.
    const seed = live ? live.seed : (Math.floor(this.rng.next() * 0xffffffff) >>> 0);
    const simRng = mulberry32(seed);
    const matchBandLabel = live?.bandLabel || band.label;
    const result = simulatePvp(roster, enemies, this.save.gear, this.save.level, simRng, {
      bracket: matchBracket,
      challengeUp: usedChallenge,
      teamCp,
      matchBandLabel,
      liveMatch: !!live,
    });
    this.refreshClanTokenDay();
    const scoreWin = applySeasonWinCap(this.save.clanScoreWinsToday, result.won);
    this.save.clanScoreWinsToday = scoreWin.countedToday;
    if (scoreWin.counted) this.save.clanScoreWins += 1;
    if (usedChallenge) this.save.clanChallengeUpDayKey = dayKey();
    if (matchBracket === 'nightscar') {
      this.save.clanNightscarUnlocked = true;
      this.save.clanNightscarMmr = updateNightscarSoftMmr(
        this.save.clanNightscarMmr || seedNightscarSoftMmr(teamCp),
        result.won,
        teamCp,
      );
    }
    const base = bracketTokenReward(matchBracket, result.won);
    const tokenPct = this.totals.effects.tokenGainPct;
    const gain = Math.round(base * (1 + tokenPct / 100));
    const { awarded, earnedToday } = applyTokenCap(this.save.clanTokensEarnedToday, gain);
    this.save.clanTokensEarnedToday = earnedToday;
    this.save.clanTokens += awarded;
    // Personal quest counters (milestones / dailies). AI and live share this path.
    if (result.won) {
      this.save.clanWins += 1;
      this.noteClanWeeklyWin();
    } else this.save.clanLosses += 1;
    // Hall-bound season record — what leave/join and the board bind to.
    // Cloud halls take increments via record-fight; publish no longer merges max W/L.
    if (this.save.clan) {
      const prev = readClanSeasonRecord(this.save.clan);
      this.save.clan = {
        ...this.save.clan,
        wins: prev.wins + (result.won ? 1 : 0),
        losses: prev.losses + (result.won ? 0 : 1),
        tokens: prev.tokens + awarded,
      };
      this.publishHall();
      if (canUseClanHallCloud(this.storage)) {
        void cloudRecordFight(this.storage, { won: result.won, tokenDelta: awarded }).then(
          (recorded) => {
            if (!recorded.ok) this.toastClanApiFailure(recorded, 'clan-fight');
            else if (this.save.clan) {
              const next = readClanSeasonRecord(recorded.clan);
              this.save.clan = { ...this.save.clan, ...next };
              publishClanHall(this.storage, this.save.clan);
            }
          },
        );
      }
    }
    if (livingClanId && this.save.livingAiWorld) {
      this.save.livingAiWorld = applyPlayerResultToLivingClan(
        this.save.livingAiWorld,
        livingClanId,
        result.won,
        {
          playerClanName: this.save.clan.name,
          seasonDay: this.seasonDay,
        },
      );
    }
    this.bumpDaily('clan');
    this.advanceTutorial('clan');
    const tierNote = ` [${CLAN_BRACKET_LABEL[matchBracket]}${usedChallenge ? '↑' : ''}]`;
    const capNote =
      awarded < gain ? ` (day cap ${TOKEN_DAY_CAP}; +${awarded})` : ` (+${awarded} tokens)`;
    const scoreNote =
      result.won && !scoreWin.counted ? ` (score ${SEASON_WIN_DAY_CAP}/day)` : '';
    const modeNote = live
      ? ` vs ${live.enemy.clanName}`
      : livingClanName
        ? ` vs ${livingClanName}`
        : result.practiceAi || opts?.practiceFallback
          ? ' (AI practice)'
          : '';
    this.say(`Clan 4v4 ${result.won ? 'WIN' : 'LOSS'}${tierNote}${capNote}${scoreNote}${modeNote}.`);
    this.toast(
      `${result.won ? 'Victory' : 'Defeat'}${tierNote}${capNote}${scoreNote}`,
      result.won ? 'good' : 'bad',
    );
    if (live) {
      const reported = reportLiveMatch(this.storage, {
        matchId: live.matchId,
        won: result.won,
        seasonId: this.save.season.seasonId,
        clanCode: this.save.clan!.code,
        clanName: this.save.clan!.name,
        wins: this.save.clanWins,
        losses: this.save.clanLosses,
        tokens: this.save.clanTokens,
        members: this.save.clan!.members.length,
        humans: countHumanMembers(this.save.clan!.members),
      });
      // Arm only — claim runs once from the victory sheet auto-roll after report settles.
      this.armPendingClanChest({
        scored: scoreWin.counted,
        matchId: live.matchId,
        seed: live.seed,
        afterReport: reported,
      });
    } else {
      this.armPendingClanChest({ scored: scoreWin.counted, seed });
    }
    this.beginPvpPlayback(result, awarded);
    this.changed();
    return null;
  }

  /** True when a scored-win chest is still armed and has not started claiming. */
  hasPendingClanChest(): boolean {
    return this.pendingClanChest != null;
  }

  /**
   * Claim the armed Clan chest exactly once for the current PvP result.
   * Safe across re-renders / reconnect retries — later calls share the same promise.
   * Returns null when nothing was armed, cap reached, or claim failed.
   */
  claimPendingClanChest(): Promise<Item | null> {
    if (this.clanChestClaimOnce) return this.clanChestClaimOnce;
    const pending = this.pendingClanChest;
    this.pendingClanChest = null;
    if (!pending) {
      this.clanChestClaimOnce = Promise.resolve(null);
      return this.clanChestClaimOnce;
    }
    this.clanChestClaimOnce = (async () => {
      if (pending.afterReport) await pending.afterReport;
      return this.claimClanChestAuthoritative({
        matchId: pending.matchId,
        seed: pending.seed,
      });
    })();
    return this.clanChestClaimOnce;
  }

  /** @deprecated Prefer {@link claimPendingClanChest}; kept for call-site compatibility. */
  takePvpChest(): Promise<Item | null> {
    return this.claimPendingClanChest();
  }

  /** Arm (or clear) the post-victory auto-roll claim. Resets the once-guard for a new result. */
  private armPendingClanChest(opts: {
    scored: boolean;
    matchId?: string;
    seed: number;
    afterReport?: Promise<unknown>;
  }): void {
    this.clanChestClaimOnce = null;
    this.pendingClanChest = opts.scored
      ? { matchId: opts.matchId, seed: opts.seed, afterReport: opts.afterReport }
      : null;
  }

  private async claimClanChestAuthoritative(opts: {
    matchId?: string;
    seed: number;
  }): Promise<Item | null> {
    this.refreshClanTokenDay();
    const today = dayKey();
    if (
      !canClaimClanChest(
        {
          clanChestsToday: this.save.clanChestsToday,
          clanChestDayKey: this.save.clanChestDayKey,
          clanCapePity: this.save.clanCapePity,
          clanScoreWinsToday: this.save.clanScoreWinsToday,
          clanScoreWinsDayKey: this.save.clanScoreWinsDayKey,
        },
        today,
      )
    ) {
      return null;
    }

    if (canUseLiveMatchmaking(this.storage)) {
      this.persist();
      const pushed = await pushCloudSave(this.save, this.storage);
      if (pushed.status !== 'conflict') {
        // Live claims need matchId after report; practice claims omit it.
        const claimed = await claimClanChest(this.storage, {
          matchId: opts.matchId,
        });
        if (claimed.ok) {
          this.save.clanChestsToday = claimed.clanChestsToday;
          this.save.clanChestDayKey = claimed.clanChestDayKey || today;
          this.save.clanCapePity = claimed.clanCapePity;
          if (opts.matchId) {
            const ids = this.save.clanChestClaimIds.filter((id) => id !== opts.matchId);
            ids.push(opts.matchId);
            this.save.clanChestClaimIds = ids.slice(-32);
          }
          // Drop server-injected pending copy if cloud merge already carried it.
          this.save.pending = this.save.pending.filter((it) => it.id !== claimed.item.id);
          this.persist();
          return sanitizeItem(claimed.item, this.save.heroClass);
        }
        if (!claimed.fallback) {
          this.toast(claimed.error || 'Clan chest unavailable', 'info');
          return null;
        }
      }
    }

    return this.grantClanChestLocal(opts.seed);
  }

  /** Offline / test / DB-down path — same pure table as the server. */
  grantClanChestLocal(seed: number): Item | null {
    this.refreshClanTokenDay();
    const today = dayKey();
    if (
      !canClaimClanChest(
        {
          clanChestsToday: this.save.clanChestsToday,
          clanChestDayKey: this.save.clanChestDayKey,
          clanCapePity: this.save.clanCapePity,
          clanScoreWinsToday: this.save.clanScoreWinsToday,
          clanScoreWinsDayKey: this.save.clanScoreWinsDayKey,
        },
        today,
      )
    ) {
      return null;
    }
    const apex = this.save.dungeons['nightscar-apex'];
    const nightscarUnlocked = !!this.save.clanNightscarUnlocked || !!apex?.cleared;
    const rng = mulberry32((seed >>> 0) ^ 0xc1a4c4e5);
    const rolled = rollClanChest(rng, {
      heroClass: this.save.heroClass,
      level: this.save.level,
      actUnlocked: this.craftActUnlocked(),
      nightscarUnlocked,
      pity: this.save.clanCapePity,
    });
    this.save.clanChestsToday += 1;
    this.save.clanChestDayKey = today;
    this.save.clanCapePity = rolled.nextPity;
    this.persist();
    return rolled.item;
  }

  /**
   * Skip remaining stage playback and open the existing PvP breakdown modal.
   * UI should gate on {@link canSkipPvpPlayback}; tests/force-end may pass `force`.
   */
  finishPvpPlayback(opts?: { force?: boolean }): void {
    const pb = this.pvpPlayback;
    if (!pb || pb.finished) return;
    if (!opts?.force && !pvpSkipReady(pb.wallT)) return;
    // Snap fighters to final HP from the authoritative result.
    for (const f of pb.fighters) {
      const final =
        f.team === 'ally'
          ? pb.result.allyTeam.find((t) => t.name === f.name)
          : pb.result.enemyTeam.find((t) => t.name === f.name);
      if (final) {
        f.hp = final.hp;
        f.dead = final.hp <= 0;
        if (f.dead && f.deathT <= 0) f.deathT = 0.7;
      }
    }
    pb.nextIdx = pb.result.playback.length;
    pb.t = pb.result.duration;
    pb.holdT = 99;
    this.emitPvpResult(pb);
  }

  private beginPvpPlayback(result: PvpResult, tokens: number): void {
    // Clan/4v4 only: stretch sim log into a weighty AFK-Arena-like watch (~20–45s body).
    // Adventure Battle uses its own tick loop and is not affected.
    this.pvpPlayback = {
      result,
      tokens,
      t: 0,
      nextIdx: 0,
      holdT: 0,
      introT: PVP_PLAYBACK_INTRO_S,
      wallT: 0,
      rate: pvpPlaybackRate(result.duration),
      finished: false,
      fighters: result.fighters.map((f) => ({
        ...f,
        hp: f.maxHp,
        dead: false,
        hitFlash: 0,
        swingAnim: 0,
        deathT: 0,
      })),
    };
    this.mode = 'pvp';
    this.battle = null;
    this.emit({ t: 'run' });
  }

  private tickPvp(dtReal: number): void {
    const pb = this.pvpPlayback;
    if (!pb || pb.finished) return;
    // game.speed is forced to 1 while mode === 'pvp' (clanFightSpeedLocked).
    const dt = Math.min(dtReal, 0.25) * this.speed;
    pb.wallT += dt;
    for (const f of pb.fighters) {
      if (f.hitFlash > 0) f.hitFlash = Math.max(0, f.hitFlash - dt);
      if (f.swingAnim > 0) f.swingAnim = Math.max(0, f.swingAnim - dt);
      if (f.dead && f.deathT < 0.7) f.deathT = Math.min(0.7, f.deathT + dt);
    }

    if (pb.introT > 0) {
      pb.introT = Math.max(0, pb.introT - dt);
      return;
    }

    if (pb.nextIdx >= pb.result.playback.length) {
      pb.holdT += dt;
      if (pb.holdT >= PVP_PLAYBACK_HOLD_S) this.emitPvpResult(pb);
      return;
    }

    pb.t += dt * pb.rate;
    const log = pb.result.playback;
    while (pb.nextIdx < log.length && log[pb.nextIdx]!.time <= pb.t) {
      const ev = log[pb.nextIdx]!;
      pb.nextIdx += 1;
      this.applyPvpFx(pb, ev);
      this.emit({ t: 'pvpFx', ev });
    }
  }

  private applyPvpFx(pb: PvpPlayback, ev: PvpEvent): void {
    const find = (name: string | undefined, team: 'ally' | 'enemy' | undefined) => {
      if (!name) return undefined;
      return pb.fighters.find((f) => f.name === name && (!team || f.team === team));
    };
    if (ev.t === 'skill' || ev.t === 'hit') {
      const actor = find(ev.actor, ev.team);
      const target = find(ev.target, ev.targetTeam);
      // Longer beats so lunge + hit flash stay readable at the slower playback rate.
      if (actor) actor.swingAnim = 0.45;
      if (target && ev.dmg != null) {
        target.hp = Math.max(0, target.hp - ev.dmg);
        target.hitFlash = 0.2;
        if (target.hp <= 0) {
          target.dead = true;
          if (target.deathT <= 0) target.deathT = 0.01;
        }
      }
    } else if (ev.t === 'kill') {
      const target = find(ev.target, ev.targetTeam);
      if (target) {
        target.hp = 0;
        target.dead = true;
        if (target.deathT <= 0) target.deathT = 0.01;
      }
    }
  }

  private emitPvpResult(pb: PvpPlayback): void {
    if (pb.finished) return;
    pb.finished = true;
    const { result, tokens } = pb;
    this.pvpPlayback = null;
    this.mode = 'camp';
    this.lastFight = summaryFromPvp(result, tokens);
    this.emit({ t: 'pvp', result, tokens });
    this.emit({ t: 'run' });
    this.emit({ t: 'change' });
  }

  buyClanVendor(index: number, now = Date.now()): string | null {
    const offer = CLAN_VENDOR[index];
    if (!offer) return 'Unknown offer.';
    const key = dayKey(now);
    if (this.save.clanArmorerBoughtDayKey === key) return 'Already bought today.';
    if (offer.nightscarOnly && !this.save.clanNightscarUnlocked) {
      return 'Needs a Nightscar-bracket match.';
    }
    if (this.save.clanTokens < offer.cost) return `Need ${offer.cost} clan tokens.`;
    this.save.clanTokens -= offer.cost;
    this.save.clanArmorerBoughtDayKey = key;
    const gl = Math.max(18, Math.min(20, this.save.level));
    const item = rollItem(this.rng, {
      gearLevel: gl,
      rarity: offer.rarity,
      slot: offer.slot,
      setId: 'clanforged',
      icon: 'k',
      heroClass: this.save.heroClass,
    });
    this.queueLoot([item], false);
    this.toast(`Bought ${item.name}`, 'good');
    this.changed();
    return null;
  }

  /**
   * Playtest / test helper: wipe onto the current global season (true season roll).
   * Not exposed in UI — character reset is the player-facing control.
   * A save already behind the clock takes the normal one-time rollover instead.
   */
  resetSeasonLocal(): void {
    const now = seasonNow();
    const stored = this.save.season?.seasonId ?? 0;
    if (stored >= 1 && stored < currentGlobalSeason(now).seasonId) {
      this.syncGlobalSeason(now);
      return;
    }
    this.ensureLivingAiWorld();
    const rolled = rollSeasonProgress(this.save, now);
    this.seasonSyncing = true;
    try {
      this.applySeasonResetRuntime(rolled.save, 'playtest', rolled.grantedNames);
    } finally {
      this.seasonSyncing = false;
    }
  }

  /**
   * Character reset for a new class: level, gear, gold, acts, skills → class pick.
   * Keeps account, clan membership + hall record, season timer/standing, season points,
   * crystals/dust/seals, and lifetime cosmetics. Does not advance or wipe the season.
   */
  resetCharacterLocal(): void {
    const next = resetCharacterProgress(this.save, seasonNow());
    this.save = next;
    this.battle = null;
    this.pvpPlayback = null;
    this.mode = 'camp';
    this.dungeonCtx = null;
    this.lives = MAX_LIVES;
    this.say('Character reset. Pick a new class.');
    this.emit({ t: 'run' });
    this.emit({ t: 'character-reset' });
    this.changed();
    // Publish only after soft player-row update — never zero clan W/L/tokens.
    if (this.save.clan) this.publishHall();
    flushCloudPush(this.storage, this.save);
  }

  /** Shared runtime half of a season wipe (battle cleared, class pick, cloud push). */
  private applySeasonResetRuntime(
    next: SaveData,
    kind: 'rollover' | 'playtest',
    grantedNames: string[],
  ): void {
    this.save = next;
    this.battle = null;
    this.pvpPlayback = null;
    this.mode = 'camp';
    this.dungeonCtx = null;
    this.lives = MAX_LIVES;
    const crestNote =
      grantedNames.length > 0
        ? ` Clanforged crest awarded to ${grantedNames.slice(0, 3).join(', ')}.`
        : '';
    const seasonId = next.season.seasonId;
    this.say(
      kind === 'rollover'
        ? `Season ${seasonId} begins. Re-pick your class.${crestNote}`
        : `Season ${seasonId} progress reset. Re-pick your class.${crestNote}`,
    );
    this.emit({ t: 'run' });
    this.emit({ t: 'season-reset' });
    this.changed();
    if (this.save.clan) this.publishHall();
    flushCloudPush(this.storage, this.save);
  }

  /** Zero stage / act / dungeon unlock progress so a new run starts locked. */
  private wipeActProgress(): void {
    this.save.stagesCleared = 0;
    this.save.currentStage = 0;
    this.save.nodeProgress = 0;
    this.save.dungeons = {};
    this.save.questIndex = 0;
    this.save.nightscarPity = 0;
    this.save.ascendedPity = 0;
    this.save.ascendedSeals = 0;
    this.save.ascendedSealFragments = 0;
    this.save.clanRaidAttemptsUsed = 0;
    this.save.clanRaidWeekKey = clanRaidWeekKey();
    this.save.clanDungeonRaidsToday = 0;
    this.save.clanDungeonRaidDayKey = dayKey();
    this.save.clanDungeonPity = 0;
    this.save.clanDungeonPity2 = 0;
    this.save.clanDungeonPity3 = 0;
  }

  // ---- settings & dev -----------------------------------------------------

  setSpeed(speed: number): void {
    if (this.clanFightSpeedLocked) return;
    if (!availableSpeeds(this.save.level).includes(speed)) return;
    this.save.settings.speed = speed;
    this.changed();
  }

  cycleSpeed(): void {
    if (this.clanFightSpeedLocked) return;
    const speeds = availableSpeeds(this.save.level);
    const i = speeds.indexOf(this.save.settings.speed);
    this.setSpeed(speeds[(i + 1) % speeds.length]);
  }

  setAutoSalvageWorse(v: boolean): void {
    this.save.settings.autoSalvageWorse = v;
    this.changed();
  }

  setAutoSalvageRarityMax(v: RarityId | null): void {
    this.save.settings.autoSalvageRarityMax = v;
    this.changed();
  }

  setMuted(v: boolean): void {
    this.save.settings.muted = v;
    this.persist();
    this.emit({ t: 'change' });
  }

  get muted(): boolean {
    return !!this.save.settings.muted;
  }

  setSkipLootReveal(v: boolean): void {
    this.save.settings.skipLootReveal = !!v;
    this.persist();
    this.emit({ t: 'change' });
  }

  get skipLootReveal(): boolean {
    return !!this.save.settings.skipLootReveal;
  }

  setHaptics(v: boolean): void {
    this.save.settings.haptics = !!v;
    this.persist();
    this.emit({ t: 'change' });
  }

  get haptics(): boolean {
    return !!this.save.settings.haptics;
  }

  /** Condensed menus shell (Settings → Simplified menus). */
  setSimplifiedMenus(v: boolean): void {
    this.save.settings.simplifiedMenus = !!v;
    this.persist();
    this.emit({ t: 'change' });
  }

  get simplifiedMenus(): boolean {
    return this.save.settings.simplifiedMenus !== false;
  }

  /** Phone landscape reflow (Settings → Landscape phone layout). */
  setLandscapePhoneUi(v: boolean): void {
    this.save.settings.landscapePhoneUi = !!v;
    this.persist();
    this.emit({ t: 'change' });
  }

  get landscapePhoneUi(): boolean {
    return this.save.settings.landscapePhoneUi !== false;
  }

  /** CP vs recommended for the currently selected stage (adventure / push tension). */
  stagePowerReadout(stageIndex = this.save.currentStage): { yourCp: number; recCp: number; underpowered: boolean } {
    const { act, stage } = stageToActStage(stageIndex);
    const yourCp = this.cp;
    const recCp = stageRecCp(act, stage);
    return { yourCp, recCp, underpowered: yourCp < recCp };
  }

  devGrantXp(n: number): void {
    this.gainXp(n);
    this.changed();
  }

  devGrantResources(): void {
    this.save.keys = Math.min(KEY_CAP, this.save.keys + 5);
    this.save.crystals += 500;
    this.save.dust += 200;
    this.save.gold += 1000;
    this.save.clanTokens += 100;
    this.save.ascendedSeals += 3;
    this.save.ascendedSealFragments += 5;
    this.changed();
  }

  devUnlockActs(): void {
    this.save.stagesCleared = PLAYABLE_STAGES;
    this.save.currentStage = PLAYABLE_STAGES - 1;
    this.save.nodeProgress = 0;
    if (this.mode === 'stage') this.startStage();
    this.changed();
  }

  /** Unlock through Act N (5 stages each). */
  devUnlockThroughAct(actId: number): void {
    const cleared = Math.min(PLAYABLE_STAGES, actId * STAGES_PER_ACT);
    this.save.stagesCleared = cleared;
    this.save.currentStage = Math.max(0, cleared - 1);
    this.save.nodeProgress = 0;
    this.changed();
  }

  devRollLoot(count = 5): void {
    const items: Item[] = [];
    const setPool = filterSetsForClass(DROP_SET_IDS, this.save.heroClass);
    for (let i = 0; i < count; i++) {
      items.push(
        rollItem(this.rng, {
          gearLevel: Math.max(1, Math.min(this.save.level, this.rng.int(1, 8))),
          rarity: rollRarity(this.rng, 'dungeon-floor'),
          setId: setPool.length ? this.rng.pick(setPool) : undefined,
          heroClass: this.save.heroClass,
        }),
      );
    }
    this.queueLoot(items, false);
  }

  resetSave(): void {
    clearSave(this.storage);
    this.save = defaultSave();
    this.wipeActProgress();
    this.battle = null;
    this.pvpPlayback = null;
    this.mode = 'camp';
    this.dungeonCtx = null;
    this.lives = MAX_LIVES;
    this.emit({ t: 'run' });
    this.changed();
    flushCloudPush(this.storage, this.save);
  }
}
