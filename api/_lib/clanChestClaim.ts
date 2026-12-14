/**
 * Server-authoritative Clan 4v4 chest claim.
 * Client never invents the prize — this module rolls and persists counters on the cloud save.
 */
import type { HeroClass, Item } from '../../src/data/types';
import { HERO_CLASSES } from '../../src/data/types';
import {
  CLAN_CHEST_DAY_CAP,
  canClaimClanChest,
  refreshClanChestDay,
  rollClanChest,
  type ClanChestRollResult,
} from '../../src/game/clanChest';
import { mulberry32 } from '../../src/game/rng';
import { STAGES_PER_ACT } from '../../src/game/state';
import { getSave, parseStoredPayload, upsertSave } from './saves';

function dayKey(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

function isHeroClass(v: unknown): v is HeroClass {
  return typeof v === 'string' && (HERO_CLASSES as readonly string[]).includes(v);
}

function asInt(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : fallback;
}

function hashSeed(...parts: Array<string | number>): number {
  let h = 2166136261;
  for (const p of parts) {
    const s = String(p);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
  }
  return h >>> 0;
}

export type ClanChestClaimOk = {
  ok: true;
  item: Item;
  capeDropped: boolean;
  clanChestsToday: number;
  clanCapePity: number;
  clanChestDayKey: string;
};

export type ClanChestClaimErr = {
  ok: false;
  error: string;
  hint?: string;
  status: number;
};

export type ClanChestClaimResult = ClanChestClaimOk | ClanChestClaimErr;

/**
 * Claim one Clan chest for an authenticated owner.
 * Requires cloud save with scored wins ahead of chests today.
 * When `matchId` is set, dedupes against save.clanChestClaimIds.
 */
export async function claimClanChestForOwner(opts: {
  ownerKey: string;
  userId: string;
  matchId?: string | null;
  /** Live match seed when available (deterministic). */
  matchSeed?: number | null;
  now?: number;
}): Promise<ClanChestClaimResult> {
  const now = opts.now ?? Date.now();
  const today = dayKey(now);
  const row = await getSave(opts.ownerKey);
  if (!row) {
    return {
      ok: false,
      error: 'missing_save',
      hint: 'Sync your save, then claim the Clan chest.',
      status: 400,
    };
  }
  const parsed = parseStoredPayload(row.payload);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'bad_save', status: 400 };
  }
  const save = parsed as Record<string, unknown>;
  if (!isHeroClass(save.heroClass)) {
    return { ok: false, error: 'bad_class', status: 400 };
  }

  const matchId =
    typeof opts.matchId === 'string' && opts.matchId.trim()
      ? opts.matchId.trim().slice(0, 48)
      : '';
  const claimIds = Array.isArray(save.clanChestClaimIds)
    ? save.clanChestClaimIds.filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, 48))
    : [];
  if (matchId && claimIds.includes(matchId)) {
    return {
      ok: false,
      error: 'already_claimed',
      hint: 'This match already granted a Clan chest.',
      status: 409,
    };
  }

  let scoreWinsToday = asInt(save.clanScoreWinsToday);
  let scoreDay =
    typeof save.clanScoreWinsDayKey === 'string' && save.clanScoreWinsDayKey
      ? save.clanScoreWinsDayKey
      : today;
  if (scoreDay !== today) {
    scoreWinsToday = 0;
    scoreDay = today;
  }

  let chestsToday = asInt(save.clanChestsToday);
  let chestDay =
    typeof save.clanChestDayKey === 'string' && save.clanChestDayKey
      ? save.clanChestDayKey
      : today;
  const refreshed = refreshClanChestDay(
    {
      clanChestsToday: chestsToday,
      clanChestDayKey: chestDay,
      clanCapePity: asInt(save.clanCapePity),
      clanScoreWinsToday: scoreWinsToday,
      clanScoreWinsDayKey: scoreDay,
    },
    today,
  );
  chestsToday = refreshed.clanChestsToday;
  chestDay = refreshed.clanChestDayKey;
  const pity = refreshed.clanCapePity;

  if (
    !canClaimClanChest(
      {
        clanChestsToday: chestsToday,
        clanChestDayKey: chestDay,
        clanCapePity: pity,
        clanScoreWinsToday: scoreWinsToday,
        clanScoreWinsDayKey: scoreDay,
      },
      today,
    )
  ) {
    return {
      ok: false,
      error: 'not_eligible',
      hint:
        chestsToday >= CLAN_CHEST_DAY_CAP
          ? `Clan chest day cap (${CLAN_CHEST_DAY_CAP}) reached.`
          : 'Need a scored win that has not claimed a chest yet.',
      status: 400,
    };
  }

  const stagesCleared = asInt(save.stagesCleared);
  const actUnlocked = Math.max(1, Math.min(10, Math.floor(stagesCleared / STAGES_PER_ACT) + 1));
  const nightscarUnlocked =
    save.clanNightscarUnlocked === true ||
    !!(save.dungeons && typeof save.dungeons === 'object' && (save.dungeons as Record<string, unknown>)['nightscar-apex']);

  const seedBase =
    typeof opts.matchSeed === 'number' && Number.isFinite(opts.matchSeed)
      ? opts.matchSeed >>> 0
      : hashSeed(opts.userId, today, chestsToday, pity, matchId || 'practice');
  const rng = mulberry32(seedBase ^ hashSeed('clan-chest', opts.userId));

  const rolled: ClanChestRollResult = rollClanChest(rng, {
    heroClass: save.heroClass,
    level: Math.max(1, asInt(save.level, 1)),
    actUnlocked,
    nightscarUnlocked,
    pity,
  });

  const nextChests = chestsToday + 1;
  const nextPity = rolled.nextPity;
  const nextClaims = matchId ? [...claimIds, matchId].slice(-32) : claimIds;

  // Persist counters on the cloud save so the client cannot invent another roll.
  const pending = Array.isArray(save.pending) ? [...save.pending] : [];
  pending.push(rolled.item);
  const nextSave = {
    ...save,
    clanScoreWinsToday: scoreWinsToday,
    clanScoreWinsDayKey: scoreDay,
    clanChestsToday: nextChests,
    clanChestDayKey: today,
    clanCapePity: nextPity,
    clanChestClaimIds: nextClaims,
    pending,
    savedAt: now,
  };
  let payload: string;
  try {
    payload = JSON.stringify(nextSave);
  } catch {
    return { ok: false, error: 'serialize_failed', status: 500 };
  }
  await upsertSave(opts.ownerKey, payload, asInt(save.version, 1) || 1);

  return {
    ok: true,
    item: rolled.item,
    capeDropped: rolled.capeDropped,
    clanChestsToday: nextChests,
    clanCapePity: nextPity,
    clanChestDayKey: today,
  };
}
