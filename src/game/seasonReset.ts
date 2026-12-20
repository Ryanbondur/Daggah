/**
 * Apply the global season to a save.
 * Same season id → correct the window only (no wipe).
 * Season id behind → one rollover onto the current window (never once per skipped season).
 */
import { DEFAULT_LOADOUT } from '../data/skills';
import { TUTORIAL_STEPS } from '../data/tutorial';
import type { HeroClass } from '../data/types';
import { normalizeClanMember, scaleAiMemberToLevel, type ClanData, type ClanLeaderboardEntry, type ClanMember } from './clan';
import { grantTop3Clanforged, sanitizeClanCosmetics, type ClanCosmeticState } from './clanCosmetics';
import { buildLivingClanLeaderboard } from './livingAiClans';
import {
  bankSeasonMilestones,
  buildSeasonArchive,
  pushHallOfFame,
  sanitizeSeasonLegacy,
  seasonProgressFromSave,
} from './seasonCeremony';
import { globalSeasonAt } from './seasonClock';
import { defaultSave, type SaveData } from './state';

export interface SeasonAlignResult {
  save: SaveData;
  /** Progression wipe ran because the stored season id was behind the global season. */
  rolled: boolean;
  /** Season window and/or clan season stamp changed. */
  patched: boolean;
  grantedNames: string[];
}

function windowFor(now: number): SaveData['season'] {
  const w = globalSeasonAt(now);
  return { seasonId: w.seasonId, startedAt: w.startedAt, endsAt: w.endsAt };
}

function resetRosterMember(m: ClanMember): ClanMember {
  if (m.isPlayer) {
    return normalizeClanMember({
      ...m,
      level: 1,
      cp: 0,
      loadout: [...(DEFAULT_LOADOUT[m.heroClass as HeroClass] ?? DEFAULT_LOADOUT.Warrior)],
      primary: null,
      isAi: false,
    });
  }
  if (m.isAi) return scaleAiMemberToLevel(m, 1);
  return normalizeClanMember(m);
}

function stampClanSeason(clan: ClanData, seasonId: number, zeroRecord: boolean): ClanData {
  return {
    ...clan,
    seasonId,
    wins: zeroRecord ? 0 : clan.wins ?? 0,
    losses: zeroRecord ? 0 : clan.losses ?? 0,
    tokens: zeroRecord ? 0 : clan.tokens ?? 0,
    members: zeroRecord ? clan.members.map(resetRosterMember) : clan.members,
  };
}

/** Board frozen at rollover. Empty when this save has no living season world. */
function endingBoard(prev: SaveData): ClanLeaderboardEntry[] {
  const world = prev.livingAiWorld;
  if (!world || !Array.isArray(world.clans) || world.clans.length < 2) return [];
  try {
    const clan = prev.clan;
    const player = clan
      ? {
          name: clan.name,
          wins: clan.wins ?? prev.clanWins ?? 0,
          losses: clan.losses ?? prev.clanLosses ?? 0,
          tokens: clan.tokens ?? prev.clanTokens ?? 0,
          members: clan.members.length,
          code: clan.code,
        }
      : null;
    return buildLivingClanLeaderboard(world, player);
  } catch {
    return [];
  }
}

function grantEndingSeasonCosmetics(
  prev: SaveData,
  board: ClanLeaderboardEntry[],
): { cosmetics: ClanCosmeticState; grantedNames: string[] } {
  const cosmetics = sanitizeClanCosmetics(prev.clanCosmetics);
  if (board.length < 2) return { cosmetics, grantedNames: [] };
  return grantTop3Clanforged(board, cosmetics);
}

/**
 * Fresh seasonal save: progression and seasonal stats wiped, clan seat kept.
 * `now` selects the global window to stamp (current season, or a test clock).
 */
export function rollSeasonProgress(prev: SaveData, now: number): { save: SaveData; grantedNames: string[] } {
  const season = windowFor(now);
  const board = endingBoard(prev);
  const { cosmetics, grantedNames } = grantEndingSeasonCosmetics(prev, board);
  const legacyIn = sanitizeSeasonLegacy(prev.seasonLegacy);
  const banked = bankSeasonMilestones(legacyIn, seasonProgressFromSave(prev), prev.seasonClaimed ?? []);
  const endedSeasonId =
    typeof prev.season?.seasonId === 'number' && prev.season.seasonId >= 1
      ? Math.floor(prev.season.seasonId)
      : season.seasonId;
  const dungeonClears = Object.values(prev.dungeons ?? {}).reduce((n, d) => n + (d?.clears ?? 0), 0);
  const archive = buildSeasonArchive({
    seasonId: endedSeasonId,
    endedAt: now,
    board,
    personal: {
      level: prev.level || 1,
      heroClass: prev.heroClass,
      loginDays: prev.seasonLoginDays?.length ?? 0,
      stagesCleared: prev.stagesCleared ?? 0,
      clanWins: prev.clanWins ?? 0,
      clanLosses: prev.clanLosses ?? 0,
      dungeonClears,
      marksEarned: banked.marksEarned,
      marksTotal: banked.legacy.marks,
      titlesEarned: banked.titlesEarned,
    },
    clan: prev.clan
      ? {
          name: prev.clan.name,
          code: prev.clan.code,
          wins: prev.clan.wins ?? prev.clanWins ?? 0,
          losses: prev.clan.losses ?? prev.clanLosses ?? 0,
          tokens: prev.clan.tokens ?? prev.clanTokens ?? 0,
          members: prev.clan.members.length,
        }
      : null,
  });
  const seasonLegacy = pushHallOfFame(banked.legacy, archive);
  const next = defaultSave(now);
  const everTut = prev.tutorial?.everCompleted ?? false;
  next.tutorial = {
    everCompleted: everTut,
    step: everTut ? TUTORIAL_STEPS.length : 0,
    skipped: false,
  };
  next.lastSeenContentVersion = prev.lastSeenContentVersion ?? '';
  next.clanCosmetics = cosmetics;
  next.seasonLegacy = seasonLegacy;
  next.clanHumanId = prev.clanHumanId ?? '';
  next.createdAt = prev.createdAt || next.createdAt;
  next.settings = { ...prev.settings };
  next.season = season;
  next.clan = prev.clan ? stampClanSeason(prev.clan, season.seasonId, true) : null;
  next.livingAiWorld = null;
  next.classPicked = false;
  next.clanTokens = 0;
  next.clanWins = 0;
  next.clanLosses = 0;
  next.clanChestsToday = 0;
  next.clanChestDayKey = new Date(now).toISOString().slice(0, 10);
  next.clanCapePity = 0;
  next.clanChestClaimIds = [];
  next.shopClanChestsToday = 0;
  next.shopClanChestDayKey = new Date(now).toISOString().slice(0, 10);
  next.raidDuelMatchesToday = 0;
  next.raidDuelSystemGoldToday = 0;
  next.raidDuelDayKey = new Date(now).toISOString().slice(0, 10);
  return { save: next, grantedNames };
}

export function alignSaveToGlobalSeason(save: SaveData, now = Date.now()): SeasonAlignResult {
  const season = windowFor(now);
  const storedId =
    typeof save.season?.seasonId === 'number' && Number.isFinite(save.season.seasonId)
      ? Math.floor(save.season.seasonId)
      : 0;

  if (storedId >= 1 && storedId < season.seasonId) {
    const rolled = rollSeasonProgress(save, now);
    return { save: rolled.save, rolled: true, patched: true, grantedNames: rolled.grantedNames };
  }

  const clanNeedsStamp = !!save.clan && save.clan.seasonId !== season.seasonId;
  const seasonMatches =
    save.season?.seasonId === season.seasonId &&
    save.season?.startedAt === season.startedAt &&
    save.season?.endsAt === season.endsAt;
  if (seasonMatches && !clanNeedsStamp) {
    return { save, rolled: false, patched: false, grantedNames: [] };
  }

  return {
    save: {
      ...save,
      season,
      clan: save.clan ? stampClanSeason(save.clan, season.seasonId, false) : save.clan,
    },
    rolled: false,
    patched: true,
    grantedNames: [],
  };
}
