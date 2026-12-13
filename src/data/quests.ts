export interface QuestProgressInput {
  salvageCount: number;
  stagesCleared: number;
  level: number;
  dungeonClears: number;
  clanWins: number;
  /** Mid-act farm: clears of a specific act dungeon id. */
  dungeonClearsById: Record<string, number>;
}

export type QuestKind = 'onboarding' | 'mid' | 'daily';

export interface QuestDef {
  id: string;
  text: string;
  goal: number;
  kind: QuestKind;
  progress: (s: QuestProgressInput) => number;
  reward: { crystals?: number; dust?: number; keys?: number };
}

/** Onboarding chain; the first quest mirrors the reference screenshots. */
export const QUESTS: QuestDef[] = [
  {
    id: 'salvage-5',
    kind: 'onboarding',
    text: 'Salvage 5 pcs of Gear.',
    goal: 5,
    progress: (s) => s.salvageCount,
    reward: { crystals: 300 },
  },
  {
    id: 'clear-act-1',
    kind: 'onboarding',
    text: 'Clear Act 1: Ember Hollow.',
    goal: 5,
    progress: (s) => Math.min(5, s.stagesCleared),
    reward: { crystals: 200, keys: 2 },
  },
  {
    id: 'hollow-crypt',
    kind: 'onboarding',
    text: 'Clear the Hollow Crypt dungeon.',
    goal: 1,
    progress: (s) => Math.min(1, s.dungeonClears),
    reward: { crystals: 200, dust: 40 },
  },
  {
    id: 'clear-act-2',
    kind: 'onboarding',
    text: 'Clear Act 2: Deep Cavern.',
    goal: 10,
    progress: (s) => Math.min(10, s.stagesCleared),
    reward: { crystals: 300, keys: 2 },
  },
  {
    id: 'reach-7',
    kind: 'onboarding',
    text: 'Reach Level 7 and unlock Bladestorm.',
    goal: 7,
    progress: (s) => Math.min(7, s.level),
    reward: { crystals: 500, keys: 3 },
  },
  {
    id: 'salvage-20',
    kind: 'onboarding',
    text: 'Salvage 20 pcs of Gear.',
    goal: 20,
    progress: (s) => Math.min(20, s.salvageCount),
    reward: { crystals: 400, dust: 100 },
  },
  // ---- Mid-act goals (Acts 5–8) so the campaign is not salvage-only ----
  {
    id: 'clear-act-5',
    kind: 'mid',
    text: 'Clear Act 5: Witchmire.',
    goal: 25,
    progress: (s) => Math.min(25, s.stagesCleared),
    reward: { crystals: 450, keys: 2 },
  },
  {
    id: 'farm-mire-sanctum',
    kind: 'mid',
    text: 'Clear Mire Sanctum 3 times.',
    goal: 3,
    progress: (s) => Math.min(3, s.dungeonClearsById['mire-sanctum'] ?? 0),
    reward: { crystals: 350, dust: 80 },
  },
  {
    id: 'clear-act-6',
    kind: 'mid',
    text: 'Clear Act 6: Cinderreach.',
    goal: 30,
    progress: (s) => Math.min(30, s.stagesCleared),
    reward: { crystals: 500, keys: 2 },
  },
  {
    id: 'reach-12',
    kind: 'mid',
    text: 'Reach Level 12.',
    goal: 12,
    progress: (s) => Math.min(12, s.level),
    reward: { crystals: 400, dust: 60 },
  },
  {
    id: 'clear-act-7',
    kind: 'mid',
    text: 'Clear Act 7: Ashen Spire.',
    goal: 35,
    progress: (s) => Math.min(35, s.stagesCleared),
    reward: { crystals: 550, keys: 3 },
  },
  {
    id: 'farm-spire-forge',
    kind: 'mid',
    text: 'Clear Spire Forge 3 times.',
    goal: 3,
    progress: (s) => Math.min(3, s.dungeonClearsById['spire-forge'] ?? 0),
    reward: { crystals: 400, dust: 100 },
  },
  {
    id: 'clear-act-8',
    kind: 'mid',
    text: 'Clear Act 8: Echoing Dark.',
    goal: 40,
    progress: (s) => Math.min(40, s.stagesCleared),
    reward: { crystals: 600, keys: 3 },
  },
  {
    id: 'clan-wins-3',
    kind: 'mid',
    text: 'Win 3 clan 4v4 battles.',
    goal: 3,
    progress: (s) => Math.min(3, s.clanWins),
    reward: { crystals: 500, dust: 80 },
  },
];

/** Daily rotating goals (beyond salvage). Index by day-of-season % length. */
export const DAILY_QUESTS: QuestDef[] = [
  {
    id: 'daily-stage-3',
    kind: 'daily',
    text: 'Daily: Clear 3 stage nodes (any act).',
    goal: 3,
    progress: (s) => Math.min(3, s.stagesCleared), // overridden by dailyProgress counter
    reward: { crystals: 120, dust: 20 },
  },
  {
    id: 'daily-dungeon-1',
    kind: 'daily',
    text: 'Daily: Complete 1 dungeon run.',
    goal: 1,
    progress: () => 0,
    reward: { crystals: 150, keys: 1 },
  },
  {
    id: 'daily-salvage-8',
    kind: 'daily',
    text: 'Daily: Salvage 8 pcs of Gear.',
    goal: 8,
    progress: () => 0,
    reward: { crystals: 100, dust: 40 },
  },
  {
    id: 'daily-clan-1',
    kind: 'daily',
    text: 'Daily: Fight 1 clan 4v4 battle.',
    goal: 1,
    progress: () => 0,
    reward: { crystals: 140 },
  },
  {
    id: 'daily-skills',
    kind: 'daily',
    text: 'Daily: Equip a full 4-skill playstyle bar.',
    goal: 1,
    progress: () => 0,
    reward: { crystals: 110, dust: 25 },
  },
  {
    id: 'daily-clean-3',
    kind: 'daily',
    text: 'Daily: Land 3 clean casts.',
    goal: 3,
    progress: () => 0,
    reward: { crystals: 120, dust: 20 },
  },
  {
    id: 'daily-brace-2',
    kind: 'daily',
    text: 'Daily: Brace 2 bosses.',
    goal: 2,
    progress: () => 0,
    reward: { crystals: 120, dust: 20 },
  },
];

export type DailyCounterKey =
  | 'stages'
  | 'dungeons'
  | 'salvage'
  | 'clan'
  | 'fullLoadout'
  | 'cleanCasts'
  | 'braces';

/** How many distinct dailies a player has on the board each calendar day. */
export const DAILY_QUEST_COUNT = 3;

/** Crystal cost per paid daily reroll (one quest, not the whole board). */
export const DAILY_REROLL_CRYSTAL_COST = 50;
/**
 * Paid rerolls per calendar day, shared across all three dailies.
 * Same sink as the single-daily board: 50 crystals, twice a day.
 */
export const DAILY_REROLL_LIMIT = 2;

export interface DailyQuestSave {
  dayKey: string;
  /** Active daily ids today. Length is DAILY_QUEST_COUNT after normalize. */
  questIds: string[];
  stages: number;
  dungeons: number;
  salvage: number;
  clan: number;
  fullLoadout: number;
  cleanCasts: number;
  braces: number;
  /** Ids from questIds that have been claimed today. */
  claimedIds: string[];
  rerolls: number;
}

export function dailyQuestById(id: string): QuestDef | undefined {
  return DAILY_QUESTS.find((q) => q.id === id);
}

/** First `count` distinct dailies for a season day, rotating through the pool. */
export function dailyQuestsForDay(dayIndex: number, count = DAILY_QUEST_COUNT): QuestDef[] {
  const n = DAILY_QUESTS.length;
  if (n === 0 || count <= 0) return [];
  const start = ((Math.floor(dayIndex) % n) + n) % n;
  const take = Math.min(count, n);
  return Array.from({ length: take }, (_, i) => DAILY_QUESTS[(start + i) % n]!);
}

/** Lead daily for a season day (first of the day's trio). */
export function dailyQuestForDay(dayIndex: number): QuestDef {
  return dailyQuestsForDay(dayIndex, 1)[0] ?? DAILY_QUESTS[0]!;
}

/** Next daily in the pool after `currentId` (wraps). */
export function nextDailyQuest(currentId: string): QuestDef {
  const i = DAILY_QUESTS.findIndex((q) => q.id === currentId);
  const from = i >= 0 ? i : 0;
  return DAILY_QUESTS[(from + 1) % DAILY_QUESTS.length]!;
}

/** Next pool entry that is not `currentId` and not already on today's board. */
export function nextDailyQuestAvoiding(currentId: string, avoid: readonly string[]): QuestDef {
  const n = DAILY_QUESTS.length;
  const start = DAILY_QUESTS.findIndex((q) => q.id === currentId);
  const from = start >= 0 ? start : 0;
  const blocked = new Set(avoid);
  blocked.add(currentId);
  for (let step = 1; step <= n; step++) {
    const q = DAILY_QUESTS[(from + step) % n]!;
    if (!blocked.has(q.id)) return q;
  }
  return nextDailyQuest(currentId);
}

/** Keep `seed` order, then fill to `count` distinct pool ids. */
export function expandDailyQuestIds(seed: readonly string[], count = DAILY_QUEST_COUNT): string[] {
  const want = Math.min(count, DAILY_QUESTS.length);
  const ids: string[] = [];
  const push = (id: string): void => {
    if (ids.length >= want) return;
    if (!dailyQuestById(id) || ids.includes(id)) return;
    ids.push(id);
  };
  for (const id of seed) push(id);
  const anchor = ids.length ? DAILY_QUESTS.findIndex((q) => q.id === ids[ids.length - 1]) : 0;
  const from = anchor >= 0 ? anchor : 0;
  for (let step = 1; ids.length < want && step <= DAILY_QUESTS.length; step++) {
    push(DAILY_QUESTS[(from + step) % DAILY_QUESTS.length]!.id);
  }
  for (const q of DAILY_QUESTS) {
    if (ids.length >= want) break;
    push(q.id);
  }
  return ids;
}

function nonNegInt(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.floor(n));
}

/**
 * Accept the current trio shape and the legacy single-quest save
 * (`questId` + boolean `claimed`). A claimed legacy daily stays claimed;
 * the two added quests start unclaimed so the new cap applies today.
 */
export function normalizeDailyQuestSave(raw: unknown, fallback: DailyQuestSave): DailyQuestSave {
  const base: DailyQuestSave = {
    ...fallback,
    questIds: [...fallback.questIds],
    claimedIds: [...fallback.claimedIds],
  };
  if (!raw || typeof raw !== 'object') return base;
  const d = raw as Record<string, unknown>;
  const dayKey = typeof d.dayKey === 'string' && d.dayKey ? d.dayKey : base.dayKey;
  let seed: string[] = [];
  if (Array.isArray(d.questIds)) {
    seed = d.questIds.filter((id): id is string => typeof id === 'string');
  } else if (typeof d.questId === 'string') {
    seed = [d.questId];
  }
  const questIds = expandDailyQuestIds(seed.length ? seed : base.questIds);
  let claimedIds: string[] = [];
  if (Array.isArray(d.claimedIds)) {
    claimedIds = d.claimedIds.filter((id): id is string => typeof id === 'string' && questIds.includes(id));
  } else if (d.claimed === true && typeof d.questId === 'string' && questIds.includes(d.questId)) {
    claimedIds = [d.questId];
  }
  return {
    dayKey,
    questIds,
    stages: nonNegInt(d.stages),
    dungeons: nonNegInt(d.dungeons),
    salvage: nonNegInt(d.salvage),
    clan: nonNegInt(d.clan),
    fullLoadout: nonNegInt(d.fullLoadout),
    cleanCasts: nonNegInt(d.cleanCasts),
    braces: nonNegInt(d.braces),
    claimedIds,
    rerolls: nonNegInt(d.rerolls),
  };
}

export function dailyCounterKey(questId: string): DailyCounterKey {
  if (questId.includes('dungeon')) return 'dungeons';
  if (questId.includes('salvage')) return 'salvage';
  if (questId.includes('clan')) return 'clan';
  if (questId.includes('skills') || questId.includes('loadout')) return 'fullLoadout';
  if (questId.includes('clean')) return 'cleanCasts';
  if (questId.includes('brace')) return 'braces';
  return 'stages';
}
