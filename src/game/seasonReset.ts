/**
 * Apply the global season to a save.
 * Same season id → correct the window only (no wipe).
 * Season id behind → one rollover onto the current window (never once per skipped season).
 */
import { DEFAULT_LOADOUT } from '../data/skills';
import { TUTORIAL_STEPS } from '../data/tutorial';
import type { HeroClass } from '../data/types';
import { normalizeClanMember, type ClanData } from './clan';
import { grantTop3Clanforged, sanitizeClanCosmetics, type ClanCosmeticState } from './clanCosmetics';
import { buildLivingClanLeaderboard } from './livingAiClans';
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

function stampClanSeason(clan: ClanData, seasonId: number, zeroRecord: boolean): ClanData {
  return {
    ...clan,
    seasonId,
    wins: zeroRecord ? 0 : clan.wins ?? 0,
    losses: zeroRecord ? 0 : clan.losses ?? 0,
    tokens: zeroRecord ? 0 : clan.tokens ?? 0,
    members: zeroRecord
      ? clan.members.map((m) =>
          normalizeClanMember(
            m.isPlayer
              ? {
                  ...m,
                  level: 1,
                  cp: 0,
                  loadout: [...(DEFAULT_LOADOUT[m.heroClass as HeroClass] ?? DEFAULT_LOADOUT.Warrior)],
                  primary: null,
                  isAi: false,
                }
              : m,
          ),
        )
      : clan.members,
  };
}

function grantEndingSeasonCosmetics(prev: SaveData): { cosmetics: ClanCosmeticState; grantedNames: string[] } {
  const cosmetics = sanitizeClanCosmetics(prev.clanCosmetics);
  const world = prev.livingAiWorld;
  if (!world || !Array.isArray(world.clans) || world.clans.length < 2) {
    return { cosmetics, grantedNames: [] };
  }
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
    const board = buildLivingClanLeaderboard(world, player);
    return grantTop3Clanforged(board, cosmetics);
  } catch {
    return { cosmetics, grantedNames: [] };
  }
}

/**
 * Fresh seasonal save: progression and seasonal stats wiped, clan seat kept.
 * `now` selects the global window to stamp (current season, or a test clock).
 */
export function rollSeasonProgress(prev: SaveData, now: number): { save: SaveData; grantedNames: string[] } {
  const season = windowFor(now);
  const { cosmetics, grantedNames } = grantEndingSeasonCosmetics(prev);
  const next = defaultSave(now);
  const everTut = prev.tutorial?.everCompleted ?? false;
  next.tutorial = {
    everCompleted: everTut,
    step: everTut ? TUTORIAL_STEPS.length : 0,
    skipped: false,
  };
  next.lastSeenContentVersion = prev.lastSeenContentVersion ?? '';
  next.clanCosmetics = cosmetics;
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
