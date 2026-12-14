import { computeHero, rollItem, starterGear, type Gear } from '../data/gear';
import type { RarityId, SetId, SlotId } from '../data/types';
import {
  DEFAULT_LOADOUT,
  SKILL_BY_ID,
  defaultPrimary,
  skillsForPlaystyle,
  CLASS_PLAYSTYLES,
  isUnlocked,
  migrateSkillBar,
  migrateSkillId,
} from '../data/skills';
import type { HeroClass, SkillId } from '../data/types';
import { HERO_CLASSES, PVP_LANE_ORDER } from '../data/types';
import { mulberry32, type Rng } from './rng';
import { globalSeasonAt } from './seasonClock';
import type { ClanData as AdmitClanData, ClanMember as AdmitClanMember, ClanRole } from './clanAdmit';
import {
  CLAN_MAX_SIZE,
  admitRealMember as admitRealMemberCore,
  buildHumanMember as buildHumanMemberCore,
  findWeakestAiMember as findWeakestAiMemberCore,
  normalizeClanMember as normalizeClanMemberCore,
  sanitizeClanCode,
  sanitizeClanName,
  sanitizeMemberName,
  viewClanForHuman as viewClanForHumanCore,
  type AdmitRealResult,
  type ClanPlayerSnapshot,
} from './clanAdmit';

export const CLAN_CREATE_COST = 500;
export const CLAN_MIN_SIZE = 4;
/** Soft roster cap (UI + AI fill + local leaderboard rivals). */
export { CLAN_MAX_SIZE };
export const TOKEN_WIN = 20;
export const TOKEN_LOSS = 5;
export const TOKEN_DAY_CAP = 200;
/**
 * Wins per calendar day that add to season score.
 * Matches a Nightscar token-cap day (200 tokens / 25 per win).
 * Queue vs AI and live fights share this cap.
 */
export const SEASON_WIN_DAY_CAP = 8;
/** Weekly clan goal from the Act 3 queue floor. Dust + tokens, no crystals. */
export const CLAN_WEEKLY_WINS = 3;
export const CLAN_WEEKLY_DUST = 80;
export const CLAN_WEEKLY_TOKENS = 40;
export const SEASON_DAYS = 30;
export const SEASON_MS = SEASON_DAYS * 86_400_000;
/** Season board / leaderboard view — top N clans (no fake empty rows below). */
export const CLAN_BOARD_TOP_N = 100;

export type { ClanRole, ClanPlayerSnapshot, AdmitRealResult };
export {
  sanitizeMemberName,
  sanitizeClanName,
  sanitizeClanCode,
};
/** AI gear quality for solo playtests until live multiplayer. */
export type AiGearTier = 'scaled' | 'endgame';

export interface ClanMember {
  id: string;
  name: string;
  heroClass: HeroClass;
  role: ClanRole;
  isPlayer: boolean;
  /** True for bot/AI fillers and rivals (not human multiplayer). */
  isAi: boolean;
  level: number;
  /** Snapshot CP for UI / matchmaking display. */
  cp: number;
  loadout: SkillId[];
  primary: SkillId | null;
  /** AI members keep a gear snapshot for PvP; player uses live save gear. */
  gear?: Gear;
}

export interface ClanData {
  id: string;
  name: string;
  code: string;
  members: ClanMember[];
  /** Hall-bound season standings — see clanAdmit.ClanData. */
  wins?: number;
  losses?: number;
  tokens?: number;
  /** Global season these W/L belong to. Missing on legacy halls. */
  seasonId?: number;
}

export {
  readClanSeasonRecord,
  mergeClanSeasonRecords,
  canPublishHall,
} from './clanAdmit';

function asAdmitClan(clan: ClanData): AdmitClanData {
  return clan as unknown as AdmitClanData;
}

function fromAdmitClan(clan: AdmitClanData): ClanData {
  return clan as unknown as ClanData;
}

function asAdmitMember(m: ClanMember): AdmitClanMember {
  return m as unknown as AdmitClanMember;
}

function fromAdmitMember(m: AdmitClanMember): ClanMember {
  return m as unknown as ClanMember;
}

export interface SeasonData {
  seasonId: number;
  startedAt: number;
  /** Global season end. Omitted on saves written before the shared clock. */
  endsAt?: number;
}

/** Current global season window — not the player's first-login timestamp. */
export function defaultSeason(now = Date.now()): SeasonData {
  const w = globalSeasonAt(now);
  return { seasonId: w.seasonId, startedAt: w.startedAt, endsAt: w.endsAt };
}

export function seasonDay(season: SeasonData, now = Date.now()): number {
  if (now < season.startedAt) return 1;
  const elapsed = now - season.startedAt;
  return Math.min(SEASON_DAYS, Math.floor(elapsed / 86_400_000) + 1);
}

export function seasonRemainingMs(season: SeasonData, now = Date.now()): number {
  const end = season.endsAt ?? season.startedAt + SEASON_MS;
  return Math.max(0, end - now);
}

export function dayKey(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

const AI_NAMES = [
  'Ashen Blade',
  'Rime Whisper',
  'Quillmark',
  'Nightveil',
  'Cinder Fox',
  'Bone Warden',
  'Echo Step',
  'Void Lark',
  'Spire Hawk',
  'Mire Fang',
];

function makeCode(rng: Rng): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += alphabet[Math.floor(rng.next() * alphabet.length)];
  return s;
}

export function loadoutForLevel(heroClass: HeroClass, level: number, preferStyle = 0): SkillId[] {
  const styles = CLASS_PLAYSTYLES[heroClass];
  const style = styles[preferStyle % styles.length];
  const unlocked = skillsForPlaystyle(style)
    .filter((s) => isUnlocked(s.id, level))
    .map((s) => s.id);
  if (unlocked.length >= 4) return unlocked.slice(0, 4);
  const fallback = DEFAULT_LOADOUT[heroClass].filter((id) => isUnlocked(id, level));
  const merged = [...new Set([...unlocked, ...fallback])];
  return merged.slice(0, 4);
}

function pickAiRarity(rng: Rng, tier: AiGearTier): RarityId {
  const r = rng.next();
  if (tier === 'endgame') {
    return r > 0.55 ? 'legendary' : 'epic';
  }
  if (r > 0.88) return 'legendary';
  if (r > 0.55) return 'epic';
  if (r > 0.2) return 'rare';
  return 'common';
}

function pickAiSet(rng: Rng, tier: AiGearTier, slot: SlotId): SetId | undefined {
  if (tier === 'endgame') {
    // Mix Nightscar + Clanforged so AI rivals exercise PvP set bonuses in playtests.
    if (rng.next() > 0.45) return 'clanforged';
    return 'nightscar-regalia';
  }
  if (rng.next() > 0.65) return undefined;
  // Light set presence when scaled to the player.
  void slot;
  return rng.next() > 0.5 ? 'nightscar-regalia' : undefined;
}

/** Build AI gear: `scaled` tracks player level; `endgame` uses high GL + sets for practice. */
export function aiGearFor(
  rng: Rng,
  level: number,
  heroClass: HeroClass,
  tier: AiGearTier = 'scaled',
): Gear {
  const gear = starterGear(heroClass);
  const gl =
    tier === 'endgame'
      ? Math.max(18, Math.min(20, Math.max(level, 18)))
      : Math.max(1, Math.min(20, level));
  const slots = Object.keys(gear) as SlotId[];
  for (const slot of slots) {
    const rarity = pickAiRarity(rng, tier);
    const setId = pickAiSet(rng, tier, slot);
    gear[slot] = rollItem(rng, {
      gearLevel: gl,
      rarity,
      slot,
      setId,
      icon: setId === 'clanforged' ? 'k' : setId === 'nightscar-regalia' ? 'j' : undefined,
      heroClass,
    });
  }
  return gear;
}

/** @deprecated Prefer aiGearFor — kept for call-site compatibility. */
export function mockGearFor(rng: Rng, level: number, heroClass: HeroClass): Gear {
  return aiGearFor(rng, level, heroClass, 'scaled');
}

export function buildAiMember(
  rng: Rng,
  heroClass: HeroClass,
  level: number,
  role: ClanRole = 'member',
  tier: AiGearTier = 'scaled',
): ClanMember {
  const gear = aiGearFor(rng, level, heroClass, tier);
  const loadout = loadoutForLevel(
    heroClass,
    Math.max(level, tier === 'endgame' ? 18 : level),
    Math.floor(rng.next() * CLASS_PLAYSTYLES[heroClass].length),
  );
  const totals = computeHero(level, gear, heroClass, loadout);
  return {
    id: `ai_${heroClass.toLowerCase()}_${Math.floor(rng.next() * 1e9).toString(36)}`,
    name: rng.pick(AI_NAMES),
    heroClass,
    role,
    isPlayer: false,
    isAi: true,
    level,
    cp: totals.cp,
    loadout,
    primary: defaultPrimary(loadout),
    gear,
  };
}

/** @deprecated Prefer buildAiMember. */
export function buildMockMember(
  rng: Rng,
  heroClass: HeroClass,
  level: number,
  role: ClanRole = 'member',
): ClanMember {
  return buildAiMember(rng, heroClass, level, role, 'scaled');
}

/** Normalize older saves that lack `isAi`; sanitize display strings. Remap retired skill ids. */
export function normalizeClanMember(m: ClanMember): ClanMember {
  const n = fromAdmitMember(normalizeClanMemberCore(asAdmitMember(m)));
  const loadout = migrateSkillBar(n.loadout).filter((id) => !!SKILL_BY_ID[id]);
  const primary = n.primary ? (migrateSkillId(n.primary) as SkillId) : null;
  return {
    ...n,
    loadout,
    primary: primary && SKILL_BY_ID[primary] ? primary : null,
  };
}

function aiRescaleSeed(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) || 1;
}

/**
 * Rebuild an AI teammate at the post-reset level band.
 * Identity (id, name, class, role) stays. Gear, loadout, and CP match `level`.
 */
export function scaleAiMemberToLevel(member: ClanMember, level: number): ClanMember {
  const lvl = Math.max(1, Math.min(20, Math.floor(level) || 1));
  const role = member.role === 'leader' || member.role === 'officer' ? member.role : 'member';
  const rebuilt = buildAiMember(mulberry32(aiRescaleSeed(member.id)), member.heroClass, lvl, role, 'scaled');
  return normalizeClanMember({
    ...rebuilt,
    id: member.id,
    name: member.name,
    role: member.role,
    isAi: true,
    isPlayer: false,
  });
}

/** Build a real (non-AI) clan member. `isPlayer` is set by the local save view. */
export function buildHumanMember(
  player: ClanPlayerSnapshot,
  role: ClanRole = 'member',
  isPlayer = false,
): ClanMember {
  return fromAdmitMember(buildHumanMemberCore(player, role, isPlayer));
}

/** Sort AI candidates: lowest CP, then lowest level, then id. */
function sortAiWeakestFirst(ais: ClanMember[]): ClanMember[] {
  return [...ais].sort((a, b) => a.cp - b.cp || a.level - b.level || a.id.localeCompare(b.id));
}

/**
 * Weakest AI for real-player replacement: lowest CP, then lowest level, then id.
 * Never returns a real (non-AI) member.
 */
export function findWeakestAiMember(members: ClanMember[]): ClanMember | null {
  const found = findWeakestAiMemberCore(members.map(asAdmitMember));
  return found ? fromAdmitMember(found) : null;
}

/**
 * Pick an AI seat to replace on real join.
 * Prefer redundant-class AI (joiner's class first, then any class with 2+ seats)
 * before falling back to lowest CP — keeps 4v4 class coverage without an extra Fill.
 * Never returns a real (non-AI) member.
 */
export function findAiToReplace(members: ClanMember[], joinerClass: HeroClass): ClanMember | null {
  const ais = members.filter((m) => m.isAi && !m.isPlayer);
  if (!ais.length) return null;

  const sameClass = sortAiWeakestFirst(ais.filter((a) => a.heroClass === joinerClass));
  if (sameClass.length) return sameClass[0]!;

  const classCounts = new Map<HeroClass, number>();
  for (const m of members) {
    classCounts.set(m.heroClass, (classCounts.get(m.heroClass) ?? 0) + 1);
  }
  const redundant = sortAiWeakestFirst(
    ais.filter((a) => (classCounts.get(a.heroClass) ?? 0) > 1),
  );
  if (redundant.length) return redundant[0]!;

  return sortAiWeakestFirst(ais)[0] ?? null;
}

/** Officers + leaders can kick AI and approve pending joins. */
export function canKickAi(role: ClanRole): boolean {
  return role === 'leader' || role === 'officer';
}

/** Officers + leaders mint invite links / approve pending joins. */
export function canApproveJoins(role: ClanRole): boolean {
  return role === 'leader' || role === 'officer';
}

/** Leaders only: promote / demote roster roles. */
export function canPromoteDemote(role: ClanRole): boolean {
  return role === 'leader';
}

/**
 * Admit a real player into an existing clan hall.
 * - If any AI remain: replace class-priority AI (redundant class → lowest CP). Never kicks reals.
 * - Else if under CLAN_MAX_SIZE: append.
 * - Else: clan full.
 */
export function admitRealMember(clan: ClanData, player: ClanPlayerSnapshot): AdmitRealResult {
  const result = admitRealMemberCore(asAdmitClan(clan), player);
  if (!result.ok) return result;
  return {
    ok: true,
    clan: fromAdmitClan(result.clan),
    replacedAi: result.replacedAi ? fromAdmitMember(result.replacedAi) : null,
    added: fromAdmitMember(result.added),
  };
}

/** Remove an AI member by id. Never removes real humans. */
export function kickAiMember(clan: ClanData, aiId: string): { ok: true; clan: ClanData } | { ok: false; error: string } {
  const members = clan.members.map(normalizeClanMember);
  const target = members.find((m) => m.id === aiId);
  if (!target) return { ok: false, error: 'Member not found.' };
  if (!target.isAi || target.isPlayer) return { ok: false, error: 'Can only kick AI fillers.' };
  const next = members.filter((m) => m.id !== aiId);
  if (!next.some((m) => m.role === 'leader')) {
    const promote = next.find((m) => !m.isAi) ?? next[0];
    if (promote) promote.role = 'leader';
  }
  return { ok: true, clan: { ...clan, members: next } };
}

/**
 * Leader promote/demote.
 * - promote: member → officer
 * - demote: officer → member
 * Cannot change the sole leader; cannot promote to leader via this path.
 */
export function setMemberRole(
  clan: ClanData,
  memberId: string,
  role: Exclude<ClanRole, 'leader'>,
): { ok: true; clan: ClanData } | { ok: false; error: string } {
  const members = clan.members.map(normalizeClanMember);
  const idx = members.findIndex((m) => m.id === memberId);
  if (idx < 0) return { ok: false, error: 'Member not found.' };
  const target = members[idx]!;
  if (target.isAi) return { ok: false, error: 'AI fillers have no rank.' };
  if (target.role === 'leader') return { ok: false, error: 'Cannot demote the clan leader here.' };
  if (role === 'officer' && target.role === 'officer') {
    return { ok: true, clan: { ...clan, members } };
  }
  if (role === 'member' && target.role === 'member') {
    return { ok: true, clan: { ...clan, members } };
  }
  const next = members.map((m, i) => (i === idx ? { ...m, role } : m));
  return { ok: true, clan: { ...clan, members: next } };
}

/** Mark which member is the local player for this save view. */
export function viewClanForHuman(clan: ClanData, humanId: string): ClanData {
  return fromAdmitClan(viewClanForHumanCore(asAdmitClan(clan), humanId));
}

export function createClan(
  rng: Rng,
  name: string,
  player: ClanPlayerSnapshot,
): ClanData {
  const trimmed = sanitizeClanName(name);
  const playerMember = buildHumanMember(player, 'leader', true);
  return {
    id: `clan_${Math.floor(rng.next() * 1e9).toString(36)}`,
    name: trimmed,
    code: makeCode(rng),
    wins: 0,
    losses: 0,
    tokens: 0,
    seasonId: globalSeasonAt().seasonId,
    members: [playerMember],
  };
}

/**
 * @deprecated Prefer joining a published hall via admitRealMember.
 * Kept for tests that invent a solo mock hall with an AI leader.
 */
export function joinClanByCode(
  rng: Rng,
  code: string,
  player: ClanPlayerSnapshot,
): ClanData {
  const clean = sanitizeClanCode(code) || makeCode(rng);
  const clan = createClan(rng, `Clan ${clean.slice(0, 4)}`, player);
  clan.code = clean;
  clan.members[0]!.role = 'member';
  const other = HERO_CLASSES.find((c) => c !== player.heroClass) ?? 'Warrior';
  const leader = buildAiMember(rng, other, Math.max(1, player.level - 1), 'leader', 'scaled');
  leader.name = 'Hall Warden';
  clan.members.unshift(leader);
  return clan;
}

export function missingClasses(members: ClanMember[]): HeroClass[] {
  const have = new Set(members.map((m) => m.heroClass));
  return HERO_CLASSES.filter((c) => !have.has(c));
}

export function rosterReady(members: ClanMember[]): boolean {
  if (members.length < CLAN_MIN_SIZE) return false;
  return missingClasses(members).length === 0;
}

/**
 * Auto-fill the clan with AI teammates up to {@link CLAN_MAX_SIZE} (25).
 * Ensures every class is present first, then pads with a balanced class mix.
 * Player class seats stay human — AI never replaces the local player.
 */
export function fillAiRoster(
  clan: ClanData,
  rng: Rng,
  playerLevel: number,
  tier: AiGearTier = 'scaled',
): ClanMember[] {
  const added: ClanMember[] = [];
  const missing = missingClasses(clan.members);
  for (const cls of missing) {
    if (clan.members.length + added.length >= CLAN_MAX_SIZE) break;
    const lvl = Math.max(1, playerLevel + Math.floor(rng.next() * 3) - 1);
    added.push(buildAiMember(rng, cls, lvl, 'member', tier));
  }
  while (clan.members.length + added.length < CLAN_MIN_SIZE) {
    const free = HERO_CLASSES.filter((c) => ![...clan.members, ...added].some((m) => m.heroClass === c));
    if (!free.length) break;
    added.push(buildAiMember(rng, free[0]!, playerLevel, 'member', tier));
  }
  // Pad to full hall capacity so the clan feels populated (best-of-class queue can pick).
  let guard = 0;
  while (clan.members.length + added.length < CLAN_MAX_SIZE && guard < CLAN_MAX_SIZE) {
    guard += 1;
    const present = [...clan.members, ...added];
    const counts = HERO_CLASSES.map(
      (c) => [c, present.filter((m) => m.heroClass === c).length] as const,
    );
    counts.sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
    const cls = counts[0]![0];
    const lvl = Math.max(1, playerLevel + Math.floor(rng.next() * 5) - 2);
    added.push(buildAiMember(rng, cls, lvl, 'member', tier));
  }
  return added;
}

/** @deprecated Prefer fillAiRoster. */
export function recruitForRoster(clan: ClanData, rng: Rng, playerLevel: number): ClanMember[] {
  return fillAiRoster(clan, rng, playerLevel, 'scaled');
}

/**
 * Seat candidates for a class. Prefers the real-human pool when any exist,
 * else AI. Player seat is excluded by default.
 */
export function candidatesForClass(
  members: ClanMember[],
  heroClass: HeroClass,
  opts?: { excludePlayer?: boolean },
): ClanMember[] {
  const excludePlayer = opts?.excludePlayer !== false;
  const candidates = members.filter(
    (m) => m.heroClass === heroClass && (!excludePlayer || !m.isPlayer),
  );
  if (!candidates.length) return [];
  const reals = candidates.filter((m) => !m.isAi);
  const pool = reals.length ? reals : candidates;
  return [...pool].sort((a, b) => b.cp - a.cp || a.name.localeCompare(b.name));
}

/**
 * Strongest member of a class for 4v4 queue picks.
 * Prefers real humans over AI, then highest CP within that pool.
 */
export function pickStrongestForClass(
  members: ClanMember[],
  heroClass: HeroClass,
  opts?: { excludePlayer?: boolean },
): ClanMember | null {
  const pool = candidatesForClass(members, heroClass, opts);
  if (!pool.length) return null;
  return pool.reduce((best, m) => (m.cp > best.cp ? m : best));
}

/**
 * Pick one of each class for the 4v4 queue.
 * Player always included; other seats = strongest real of that class, else strongest AI.
 * Optional `seats` maps a class to a member id when two clanmates share that class.
 */
export function pickQueueRoster(
  members: ClanMember[],
  playerClass: HeroClass,
  seats?: Partial<Record<HeroClass, string>> | null,
): ClanMember[] | null {
  if (!rosterReady(members)) return null;
  const player = members.find((m) => m.isPlayer);
  if (!player || player.heroClass !== playerClass) return null;
  const team: ClanMember[] = [player];
  for (const cls of PVP_LANE_ORDER) {
    if (cls === playerClass) continue;
    const pool = candidatesForClass(members, cls);
    if (!pool.length) return null;
    const overrideId = seats?.[cls];
    const pick =
      (overrideId ? pool.find((m) => m.id === overrideId) : null) ??
      pickStrongestForClass(members, cls);
    if (!pick) return null;
    team.push(pick);
  }
  // Stable front→back class order for UI + sim (Warrior tank first).
  return PVP_LANE_ORDER.map((c) => team.find((m) => m.heroClass === c)!);
}

export function applyTokenCap(earnedToday: number, gain: number): { awarded: number; earnedToday: number } {
  const room = Math.max(0, TOKEN_DAY_CAP - earnedToday);
  const awarded = Math.min(room, gain);
  return { awarded, earnedToday: earnedToday + awarded };
}

/**
 * First {@link SEASON_WIN_DAY_CAP} wins each day count toward season score.
 * Losses do not spend the cap. Further wins still update the W/L record.
 * AI fights and live fights share this cap.
 */
export function applySeasonWinCap(
  countedToday: number,
  won: boolean,
): { counted: boolean; countedToday: number } {
  const today = Math.max(0, Math.floor(countedToday) || 0);
  if (!won || today >= SEASON_WIN_DAY_CAP) return { counted: false, countedToday: today };
  return { counted: true, countedToday: today + 1 };
}

/** Wins that feed {@link clanSeasonScore}. Omit scoreWins to count every recorded win. */
export function countedSeasonWins(wins: number, scoreWins?: number): number {
  if (typeof scoreWins === 'number' && Number.isFinite(scoreWins)) {
    return Math.max(0, Math.floor(scoreWins));
  }
  return Math.max(0, Math.floor(wins) || 0);
}

/**
 * Points per human seat on the season board.
 * Roster size still adds a little (`members * 8`); humans are the growth term.
 * Keep in sync with `api/_lib/clanBoard.ts`.
 */
export const CLAN_SCORE_PER_HUMAN = 40;

/** Real players on a roster. AI fillers do not count. */
export function countHumanMembers(
  members: Array<{ isAi?: boolean; isPlayer?: boolean }>,
): number {
  return members.reduce((n, m) => (m.isPlayer || m.isAi === false ? n + 1 : n), 0);
}

/**
 * Raise AI fillers that are behind the player up to the player's level.
 * Keeps id, name, role, and class. Does not lower anyone already ahead.
 */
export function scaleAiRosterToPlayer(
  members: ClanMember[],
  rng: Rng,
  playerLevel: number,
): { members: ClanMember[]; scaled: number } {
  const level = Math.max(1, Math.min(20, Math.floor(playerLevel) || 1));
  let scaled = 0;
  const next = members.map((m) => {
    if (!m.isAi || m.isPlayer || m.level >= level) return m;
    scaled += 1;
    const rebuilt = buildAiMember(rng, m.heroClass, level, m.role, 'scaled');
    return { ...rebuilt, id: m.id, name: m.name, role: m.role };
  });
  return { members: next, scaled };
}

/** Season ranking score shared by live board + local stub rivals. */
export function clanSeasonScore(
  wins: number,
  losses: number,
  tokens: number,
  members: number,
  humans = 0,
): number {
  const people = Math.max(0, Math.floor(humans));
  return Math.max(0, wins * 100 + tokens + members * 8 + people * CLAN_SCORE_PER_HUMAN - losses * 12);
}

export interface ClanLeaderboardEntry {
  rank: number;
  name: string;
  score: number;
  wins: number;
  members: number;
  /** Human seats. Omitted on older rows; treat as 0. */
  humans?: number;
  isPlayer: boolean;
  /** Present on live board rows (clan invite code). */
  code?: string;
  losses?: number;
  tokens?: number;
}

const RIVAL_CLANS = [
  'Ashen Pact',
  'Rime Circle',
  'Nightscar Legion',
  'Quillmark Guild',
  'Bone Choir',
  'Spire Hawks',
  'Mire Fang',
  'Void Lark Cohort',
  'Cinder Foxes',
  'Echo Step',
];

/** Deterministic local rival board for the current season + optional player clan. */
export function buildClanLeaderboard(
  seasonId: number,
  player: {
    name: string;
    wins: number;
    losses: number;
    tokens: number;
    members: number;
    /** Wins that count in the score. Defaults to `wins`. */
    scoreWins?: number;
    humans?: number;
  } | null,
): ClanLeaderboardEntry[] {
  const rivals: ClanLeaderboardEntry[] = RIVAL_CLANS.map((name, i) => {
    const seed = (seasonId * 97 + i * 13) % 1000;
    const wins = 2 + ((seed * 7) % 18);
    const losses = 1 + ((seed * 3) % 12);
    const tokens = 40 + ((seed * 11) % 220);
    const members = CLAN_MIN_SIZE + ((seed * 5) % (CLAN_MAX_SIZE - CLAN_MIN_SIZE + 1));
    return {
      rank: 0,
      name,
      score: clanSeasonScore(wins, losses, tokens, members, 0),
      wins,
      members,
      humans: 0,
      isPlayer: false,
    };
  });
  if (player) {
    const humans = player.humans ?? 0;
    rivals.push({
      rank: 0,
      name: player.name,
      score: clanSeasonScore(
        countedSeasonWins(player.wins, player.scoreWins),
        player.losses,
        player.tokens,
        player.members,
        humans,
      ),
      wins: player.wins,
      members: player.members,
      humans,
      isPlayer: true,
    });
  }
  rivals.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return rivals.map((e, i) => ({ ...e, rank: i + 1 }));
}
