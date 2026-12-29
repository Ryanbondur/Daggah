/**
 * Character-only reset: re-pick class without touching season timer/standing or clan record.
 */
import { starterGear } from '../data/gear';
import { DEFAULT_LOADOUT } from '../data/skills';
import { TUTORIAL_STEPS } from '../data/tutorial';
import type { HeroClass } from '../data/types';
import { normalizeClanMember, type ClanData, type ClanMember } from './clan';
import { GEAR_PRESET_COUNT } from './gearPresets';
import type { SaveData } from './state';

function resetPlayerRosterSlot(m: ClanMember): ClanMember {
  if (!m.isPlayer) return normalizeClanMember(m);
  const heroClass = (m.heroClass as HeroClass) || 'Warrior';
  return normalizeClanMember({
    ...m,
    level: 1,
    cp: 0,
    loadout: [...(DEFAULT_LOADOUT[heroClass] ?? DEFAULT_LOADOUT.Warrior)],
    primary: null,
    isAi: false,
  });
}

/** Keep clan seat + W/L/tokens; only soft-reset the player's roster row. */
function keepClanWithSoftPlayer(clan: ClanData): ClanData {
  return {
    ...clan,
    members: clan.members.map(resetPlayerRosterSlot),
  };
}

/**
 * Wipe character progression so the player can choose a new class.
 * Preserves account, clan membership/record, season window/timer, season standing,
 * per-player season points (tokens, score wins, claimed milestones, login days),
 * season legacy/marks, and lifetime clan cosmetics.
 */
export function resetCharacterProgress(prev: SaveData, now = Date.now()): SaveData {
  const heroClass = prev.heroClass || 'Warrior';
  const everTut = prev.tutorial?.everCompleted ?? false;
  const next: SaveData = {
    ...prev,
    heroClass,
    classPicked: false,
    level: 1,
    xp: 0,
    gear: starterGear(heroClass),
    bag: [],
    pending: [],
    gold: 0,
    keys: 3,
    keysAt: now,
    stagesCleared: 0,
    currentStage: 0,
    nodeProgress: 0,
    dungeons: {},
    loadout: [...DEFAULT_LOADOUT[heroClass]],
    primary: null,
    seenSkills: [...DEFAULT_LOADOUT[heroClass]],
    questIndex: 0,
    salvageCount: 0,
    nightscarPity: 0,
    ascendedPity: 0,
    clanRaidAttemptsUsed: 0,
    clanDungeonRaidsToday: 0,
    clanDungeonPity: 0,
    clanDungeonPity2: 0,
    clanDungeonPity3: 0,
    gearPresets: Array.from({ length: GEAR_PRESET_COUNT }, () => null),
    tutorial: {
      everCompleted: everTut,
      step: everTut ? TUTORIAL_STEPS.length : 0,
      skipped: false,
    },
    clan: prev.clan ? keepClanWithSoftPlayer(prev.clan) : null,
  };
  return next;
}
