/**
 * Deterministic Raid Duel combat — shared by client playback and server settle.
 * Phase A: both race the same Ascended-tier 3-node gauntlet (shared seed).
 * Phase B: each raids the opponent's locked kit as a solo boss (HP mul).
 * Do not trust client-reported outcomes; re-run this on the server.
 */
import { ENERGY_ON_BASIC, ENERGY_ON_SKILL, ENERGY_PASSIVE_PER_S } from '../data/energy';
import { computeHero, emptySetEffects, type Gear, type SetEffects } from '../data/gear';
import { DEFAULT_LOADOUT, SKILL_BY_ID, defaultPrimary } from '../data/skills';
import type { HeroClass, SkillId, Stats } from '../data/types';
import { maxEnergy } from '../data/xp';
import { mulberry32, type Rng } from './rng';
import { systemGoldForMargin, type RaidDuelSystemBand } from './raidDuel';

export const RAID_DUEL_BOSS_HP_MUL = 3.2;
export const RAID_DUEL_FIGHTER_HP_MUL = 2.0;
export const RAID_DUEL_DMG_MUL = 0.55;
export const RAID_DUEL_TIMEOUT_S = 90;
export const RAID_DUEL_SWING_S = 1.85;
export const RAID_DUEL_GAUNTLET_NODES = 3;

export type RaidDuelKit = {
  userId: string;
  name: string;
  heroClass: HeroClass;
  level: number;
  cp: number;
  loadout: SkillId[];
  primary: SkillId | null;
  gear: Gear;
  /** Optional clan code for collusion checks (not used in sim). */
  clanCode?: string;
};

type Fighter = {
  id: string;
  name: string;
  heroClass: HeroClass;
  stats: Stats;
  effects: SetEffects;
  loadout: SkillId[];
  primary: SkillId | null;
  hp: number;
  maxHp: number;
  energy: number;
  maxEnergy: number;
  cd: Partial<Record<SkillId, number>>;
  swingT: number;
  dead: boolean;
  damageDealt: number;
  cp: number;
};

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

function fighterFromKit(kit: RaidDuelKit, id: string, hpMul: number, rng: Rng): Fighter {
  const loadout = (kit.loadout.length ? kit.loadout : DEFAULT_LOADOUT[kit.heroClass]).slice(0, 4);
  const totals = computeHero(kit.level, kit.gear, kit.heroClass, loadout);
  const primary =
    kit.primary && loadout.includes(kit.primary) ? kit.primary : defaultPrimary(loadout);
  const maxEn = maxEnergy(kit.level);
  const maxHp = Math.round(totals.stats.hp * hpMul);
  return {
    id,
    name: kit.name,
    heroClass: kit.heroClass,
    stats: totals.stats,
    effects: totals.effects,
    loadout,
    primary,
    hp: maxHp,
    maxHp,
    energy: maxEn * 0.65,
    maxEnergy: maxEn,
    cd: {},
    swingT: 0.25 + rng.next() * 0.4,
    dead: false,
    damageDealt: 0,
    cp: totals.cp || kit.cp,
  };
}

/** Ascended-tier gauntlet node as a scaled dummy (shared seed → same foes for both). */
function gauntletFoe(node: number, seed: number, rng: Rng): Fighter {
  const tier = 48 + node; // Ascended-ish
  const baseHp = 2_400 + tier * 85;
  const baseAtk = 180 + tier * 6;
  const baseDef = 90 + tier * 3;
  const cls: HeroClass = (['Warrior', 'Rogue', 'Mage'] as const)[node % 3]!;
  const maxHp = Math.round(baseHp * (0.92 + rng.next() * 0.16));
  return {
    id: `gauntlet_${seed}_${node}`,
    name: `Gauntlet ${node + 1}`,
    heroClass: cls,
    stats: {
      atk: baseAtk,
      def: baseDef,
      hp: maxHp,
      critRate: 8,
      critDmg: 150,
      skillPower: 10,
      haste: 5,
      energyRegen: 2,
    },
    effects: emptySetEffects(),
    loadout: [],
    primary: null,
    hp: maxHp,
    maxHp,
    energy: 40,
    maxEnergy: 100,
    cd: {},
    swingT: 0.4 + rng.next() * 0.3,
    dead: false,
    damageDealt: 0,
    cp: 0,
  };
}

function skillCost(_f: Fighter, id: SkillId): number {
  const def = SKILL_BY_ID[id];
  if (!def || def.passive) return 9999;
  return Math.max(0, def.energy ?? 0);
}

function skillCd(_f: Fighter, id: SkillId): number {
  const def = SKILL_BY_ID[id];
  if (!def) return 8;
  return Math.max(1, (def.cd ?? 6) * 1.15);
}

function skillMul(id: SkillId): number {
  const def = SKILL_BY_ID[id];
  if (!def) return 1;
  if (def.ultimate) return 2.0;
  return 1.35;
}

function dealDamage(attacker: Fighter, defender: Fighter, mul: number, rng: Rng): number {
  const atk = attacker.stats.atk * (1 + attacker.effects.atkPct / 100);
  const def = defender.stats.def * (1 + defender.effects.defPct / 100);
  const base = Math.max(1, atk * mul * RAID_DUEL_DMG_MUL - def * 0.35);
  const critChance = Math.min(75, attacker.stats.critRate + attacker.effects.critRatePct);
  const crit = rng.next() * 100 < critChance;
  const critMul = crit ? (attacker.stats.critDmg + attacker.effects.critDmgPct) / 100 : 1;
  const takenMul = Math.max(0.2, 1 - defender.effects.dmgTakenReductionPct / 100);
  const dmg = Math.max(1, Math.round(base * critMul * takenMul));
  defender.hp -= dmg;
  attacker.damageDealt += dmg;
  if (attacker.effects.onCritHealPct > 0 && crit) {
    attacker.hp = Math.min(
      attacker.maxHp,
      attacker.hp + attacker.maxHp * (attacker.effects.onCritHealPct / 100),
    );
  }
  return dmg;
}

/** 1v1 until death or timeout. Returns score favoring faster clears + remaining HP. */
function duel1v1(
  attacker: Fighter,
  defender: Fighter,
  rng: Rng,
): { won: boolean; time: number; score: number; dmg: number } {
  const a = attacker;
  const d = defender;
  let time = 0;
  const dt = 0.2;
  while (time < RAID_DUEL_TIMEOUT_S && !a.dead && !d.dead) {
    time += dt;
    for (const f of [a, d]) {
      if (f.dead) continue;
      f.energy = Math.min(
        f.maxEnergy,
        f.energy +
          (ENERGY_PASSIVE_PER_S + f.stats.energyRegen) *
            (1 + (f.effects.energyRegenPct ?? 0) / 100) *
            dt,
      );
      for (const id of Object.keys(f.cd) as SkillId[]) {
        f.cd[id] = Math.max(0, (f.cd[id] ?? 0) - dt);
      }
      f.swingT -= dt * (1 + f.stats.haste / 100 + (f.effects.hastePct ?? 0) / 100);
      const foe = f === a ? d : a;
      if (foe.dead) continue;

      let cast: SkillId | null = null;
      if (f.loadout.length) {
        const prim = f.primary;
        if (prim && SKILL_BY_ID[prim] && !SKILL_BY_ID[prim].passive) {
          if ((f.cd[prim] ?? 0) <= 0 && f.energy >= skillCost(f, prim)) cast = prim;
        }
        if (!cast) {
          for (const id of f.loadout) {
            const def = SKILL_BY_ID[id];
            if (!def || def.passive) continue;
            if ((f.cd[id] ?? 0) > 0) continue;
            if (f.energy < skillCost(f, id)) continue;
            cast = id;
            break;
          }
        }
      }
      if (cast) {
        f.energy -= skillCost(f, cast);
        f.energy = Math.min(f.maxEnergy, f.energy + ENERGY_ON_SKILL);
        f.cd[cast] = skillCd(f, cast);
        dealDamage(f, foe, skillMul(cast), rng);
        if (foe.hp <= 0) {
          foe.hp = 0;
          foe.dead = true;
        }
        continue;
      }
      if (f.swingT <= 0) {
        f.swingT = RAID_DUEL_SWING_S;
        f.energy = Math.min(f.maxEnergy, f.energy + ENERGY_ON_BASIC);
        dealDamage(f, foe, 1, rng);
        if (foe.hp <= 0) {
          foe.hp = 0;
          foe.dead = true;
        }
      }
    }
  }
  const won = d.dead && !a.dead;
  const hpFrac = a.maxHp > 0 ? a.hp / a.maxHp : 0;
  const timeScore = Math.max(0, RAID_DUEL_TIMEOUT_S - time) * 12;
  const clearBonus = won ? 2_500 : Math.round(a.damageDealt * 0.15);
  const score = Math.round(clearBonus + timeScore + hpFrac * 800 + a.damageDealt * 0.05);
  return { won, time: Math.round(time * 10) / 10, score, dmg: a.damageDealt };
}

/** Phase A — race three shared gauntlet nodes. */
export function simulateRaidRace(kit: RaidDuelKit, matchSeed: number): {
  score: number;
  clearTime: number;
  nodesCleared: number;
} {
  const rng = mulberry32(hashSeed(matchSeed, 'race', kit.userId) ^ matchSeed);
  // Shared foe stream: seed only from match (not user) so both face the same nodes.
  const foeRng = mulberry32(hashSeed(matchSeed, 'gauntlet'));
  const hero = fighterFromKit(kit, `race_${kit.userId}`, RAID_DUEL_FIGHTER_HP_MUL, rng);
  let score = 0;
  let clearTime = 0;
  let nodesCleared = 0;
  for (let n = 0; n < RAID_DUEL_GAUNTLET_NODES; n++) {
    if (hero.dead) break;
    // Reset hero energy between nodes; keep HP (race attrition).
    hero.energy = hero.maxEnergy * 0.65;
    hero.swingT = 0.3;
    hero.cd = {};
    const foe = gauntletFoe(n, matchSeed, foeRng);
    const r = duel1v1(hero, foe, rng);
    clearTime += r.time;
    score += r.score;
    if (r.won) nodesCleared += 1;
    else break;
  }
  return { score, clearTime: Math.round(clearTime * 10) / 10, nodesCleared };
}

/** Phase B — raid opponent kit as boss. */
export function simulateRaidBoss(attacker: RaidDuelKit, defender: RaidDuelKit, matchSeed: number): {
  score: number;
  won: boolean;
  time: number;
} {
  const rng = mulberry32(hashSeed(matchSeed, 'raid', attacker.userId, defender.userId));
  const a = fighterFromKit(attacker, `atk_${attacker.userId}`, RAID_DUEL_FIGHTER_HP_MUL, rng);
  const d = fighterFromKit(defender, `boss_${defender.userId}`, RAID_DUEL_BOSS_HP_MUL, rng);
  const r = duel1v1(a, d, rng);
  return { score: r.score, won: r.won, time: r.time };
}

export type RaidDuelSimResult = {
  seed: number;
  aScore: number;
  bScore: number;
  aRace: number;
  bRace: number;
  aRaid: number;
  bRaid: number;
  /** 'a' | 'b' | 'tie' */
  winner: 'a' | 'b' | 'tie';
  margin: number;
  band: RaidDuelSystemBand;
  systemGold: number;
};

/**
 * Full match resolve from locked kits + seed.
 * Winner = higher (race + raid) score; tie → refund path.
 */
export function simulateRaidDuelMatch(
  kitA: RaidDuelKit,
  kitB: RaidDuelKit,
  matchSeed: number,
): RaidDuelSimResult {
  const seed = matchSeed >>> 0 || 1;
  const raceA = simulateRaidRace(kitA, seed);
  const raceB = simulateRaidRace(kitB, seed);
  const raidA = simulateRaidBoss(kitA, kitB, seed);
  const raidB = simulateRaidBoss(kitB, kitA, seed);
  const aScore = raceA.score + raidA.score;
  const bScore = raceB.score + raidB.score;
  let winner: 'a' | 'b' | 'tie' = 'tie';
  if (aScore > bScore) winner = 'a';
  else if (bScore > aScore) winner = 'b';
  const top = Math.max(aScore, bScore);
  const bot = Math.min(aScore, bScore);
  const margin = top <= 0 ? 0 : (top - bot) / top;
  const perf = systemGoldForMargin(margin, false);
  return {
    seed,
    aScore,
    bScore,
    aRace: raceA.score,
    bRace: raceB.score,
    aRaid: raidA.score,
    bRaid: raidB.score,
    winner,
    margin,
    band: winner === 'tie' ? 'floor' : perf.band,
    systemGold: winner === 'tie' ? 0 : perf.systemGold,
  };
}
