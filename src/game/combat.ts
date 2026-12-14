import type { BackgroundId, EnemyDef, EnemyRole, NodeType } from '../data/acts';
import { ENEMIES, enemyScale } from '../data/acts';
import {
  ENERGY_ON_BASIC,
  ENERGY_ON_HIT_TAKEN,
  ENERGY_ON_SKILL,
  ENERGY_PASSIVE_PER_S,
} from '../data/energy';
import type { SetEffects } from '../data/gear';
import { SKILL_BY_ID, defaultPrimary } from '../data/skills';
import {
  TUNE,
  arcBurstMul,
  coupMul,
  eviscerateMul,
  exposeHitMul,
  leyBoltMul,
  ruinHitMul,
  singularityMul,
  springMul,
  wildhuntMul,
} from '../data/skillTuning';
import type { HeroClass, SkillId, Stats } from '../data/types';
import { maxEnergy } from '../data/xp';
import {
  BRACE_ADDS_S,
  BRACE_HIT_MUL,
  BRACE_SPIKE_S,
  CLEAN_WINDOW_S,
  FOCUS_DURATION_S,
  bracedAddCount,
  cleanCastMul,
  playstyleOf,
  spikeAtkMul,
  stackIsFull,
  stackPipLabel,
  type StackSnap,
} from './engagement';
import type { CampRiteId } from './campRite';
import { RITE_BANNER_HASTE } from './campRite';
import { goldFromKill } from './shop';
import type { Rng } from './rng';

export const HERO_X = 0.24;
export const STEP = 0.05;
/** Engage line for Clan Raid boss so a 4-hero party fits on the left. */
export const RAID_BOSS_LINE = 0.58;
/**
 * Act / dungeon pack spawn X (east of the hero). Trash packs stagger by +0.07.
 * Walk-in moves west toward {@link HERO_X}; left-facing enemy art must stay unflipped.
 */
export const ENEMY_APPROACH_SPAWN_X = 1.08;

export interface HeroInput {
  level: number;
  heroClass: HeroClass;
  stats: Stats;
  effects: SetEffects;
  loadout: SkillId[];
  primary: SkillId | null;
}

/** Clan Raid AI/player party member (visual + auto-swing DPS). */
export interface RaidAlly {
  id: string;
  name: string;
  heroClass: HeroClass;
  isPlayer: boolean;
  isAi: boolean;
  x: number;
  hp: number;
  maxHp: number;
  atk: number;
  defense: number;
  haste: number;
  swingT: number;
  swingAnim: number;
  hitFlash: number;
  dead: boolean;
  deathT: number;
  /** Cumulative damage dealt this run (post-fight summary). */
  damageDealt: number;
}

export interface BattleOpts {
  /** Clan Raid party (you + 3 AI). When set, stage uses 4v4-style lanes. */
  raidAllies?: RaidAlly[];
  /** Extra HP mul applied to boss spawns (Clan Raid). */
  /** HP/ATK multiplier on every raid enemy (boss and adds); keeps the raid tuned independent of the stage curve. */
  raidEnemyHpMul?: number;
  raidEnemyAtkMul?: number;
  raidBossHpMul?: number;
  /** Extra ATK mul applied to boss spawns (Clan Raid). */
  raidBossAtkMul?: number;
  /** AI ally auto-swing damage factor. */
  allySwingMul?: number;
  /** Camp rite for this stage push only. Dungeons omit this. */
  stageRite?: CampRiteId;
}

export interface RunNode {
  type: NodeType;
  tier: number;
  recLevel: number;
}

export interface RunDef {
  kind: 'stage' | 'dungeon';
  title: string;
  bg: BackgroundId;
  actId: number;
  nodes: RunNode[];
  trash: string[];
  elite: string;
  boss: string;
  startNode: number;
  startEnergy: number;
  walkTime: number;
}

export type BattleEvent =
  | { t: 'swing' }
  | { t: 'hit'; enemyId: number; dmg: number; crit: boolean; skill?: SkillId; aoe?: boolean }
  | { t: 'heroHit'; dmg: number; enemyId: number; absorbed: boolean }
  | { t: 'skill'; id: SkillId; name: string; ultimate: boolean; clean?: boolean }
  | { t: 'brace' }
  | { t: 'kill'; enemyId: number; role: EnemyRole; xp: number; gold: number; defId: string }
  | { t: 'nodeClear'; index: number; type: NodeType }
  | { t: 'runClear' }
  | { t: 'heroDeath' }
  | { t: 'heal'; amount: number }
  | { t: 'energy'; amount: number }
  | { t: 'blocked'; enemyId: number }
  | { t: 'stun'; enemyId: number }
  | { t: 'shout'; text: string }
  | { t: 'spawn'; enemyId: number };

export type BattleState = 'rest' | 'walk' | 'fight' | 'cleared' | 'defeat';

export interface Enemy {
  id: number;
  def: EnemyDef;
  hp: number;
  maxHp: number;
  atk: number;
  defense: number;
  xp: number;
  x: number;
  atkT: number;
  stunT: number;
  shredT: number;
  slowT: number;
  slowMul: number;
  rootT: number;
  burn: number;
  burnT: number;
  bleedT: number;
  bleedDps: number;
  markT: number;
  vulnT: number;
  /** Sunder stacks (Breaker / Maul). */
  sunder: number;
  sunderT: number;
  /** Expose damage-taken amp (fraction, e.g. 0.2). */
  exposeT: number;
  exposeAmp: number;
  /** Hunt marks (Scent / Bait). Spring and Wildhunt spend them. */
  hunt: number;
  huntT: number;
  hitFlash: number;
  attackAnim: number;
  dead: boolean;
  deathT: number;
  phaseDone: boolean;
  /** Extra raid phase shouts (75% / 25%) beyond the default 50% adds. */
  raidPhase75: boolean;
  raidPhase25: boolean;
  /** Boss is in a brace windup pose. */
  windup: boolean;
  /** Next attack from this enemy deals this fraction (1 = today). */
  phaseHitMul: number;
  tier: number;
  engaged: boolean;
}

interface Buffs {
  bannerT: number;
  shield: number;
  shieldT: number;
  glacial: boolean;
  rallyT: number;
  rallyRate: number;
  guardT: number;
  spinT: number;
  spinTick: number;
  spinMul: number;
  spinSkill: SkillId | null;
  cleaveStacks: number;
  cleaveT: number;
  meteorT: number;
  meteorMul: number;
  trapT: number;
  trapMul: number;
  hasteT: number;
  hasteBonus: number;
  immuneT: number;
  smokeT: number;
  veilT: number;
  stealthT: number;
  ambushReady: boolean;
  firstSwing: boolean;
  critBonus: number;
  critBonusT: number;
  shadowCharges: number;
  postUltT: number;
  ley: number;
  leyT: number;
  combo: number;
  comboT: number;
  /** Spring's killing window (seconds). */
  huntWindowT: number;
}

function freshBuffs(): Buffs {
  return {
    bannerT: 0,
    shield: 0,
    shieldT: 0,
    glacial: false,
    rallyT: 0,
    rallyRate: 0,
    guardT: 0,
    spinT: 0,
    spinTick: 0,
    spinMul: 1,
    spinSkill: null,
    cleaveStacks: 0,
    cleaveT: 0,
    meteorT: 0,
    meteorMul: 1,
    trapT: 0,
    trapMul: 1,
    hasteT: 0,
    hasteBonus: 0,
    immuneT: 0,
    smokeT: 0,
    veilT: 0,
    stealthT: 0,
    ambushReady: false,
    firstSwing: true,
    critBonus: 0,
    critBonusT: 0,
    shadowCharges: 1,
    postUltT: 0,
    ley: 0,
    leyT: 0,
    combo: 0,
    comboT: 0,
    huntWindowT: 0,
  };
}

const REST_TIME = 1.6;
const AI_INTERVAL = 0.25;
const CAST_LOCK = 0.5;

type BraceKind = 'adds50' | 'spike75' | 'spike25';

interface BracePending {
  enemyId: number;
  kind: BraceKind;
  left: number;
}

export class Battle {
  readonly run: RunDef;
  state: BattleState;
  nodeIndex: number;
  stateT = 0;
  time = 0;
  scroll = 0;
  enemies: Enemy[] = [];
  events: BattleEvent[] = [];
  /** Clan Raid party — empty outside raids. */
  raidAllies: RaidAlly[] = [];
  readonly raidEnemyHpMul: number;
  readonly raidEnemyAtkMul: number;
  readonly raidBossHpMul: number;
  readonly raidBossAtkMul: number;

  hero: { hp: number; maxHp: number; energy: number; maxEnergy: number };
  heroInput: HeroInput;
  buffs: Buffs = freshBuffs();
  cds: Partial<Record<SkillId, number>> = {};
  heroSwingAnim = 0;
  heroHitFlash = 0;
  /** Cumulative hero damage dealt this run (post-fight summary / DPS). */
  heroDamageDealt = 0;
  /**
   * Encounter epoch for HUD DPS. Bumps each time a fight node starts
   * (trash pack, elite, boss, dungeon room).
   */
  encounterId = 0;
  /** Sim time when the current encounter began. */
  private encounterStartT = 0;
  /** heroDamageDealt at encounter start (so room DPS ignores prior rooms). */
  private encounterBaseDmg = 0;
  /** Enemy KO order for the last-fight strip. */
  killLog: { name: string; role: EnemyRole; time: number }[] = [];
  /** Ally downs (Clan Raid) for the KO strip. */
  allyDownLog: { name: string; time: number; isPlayer: boolean }[] = [];

  private autoT = 0.4;
  private lockT = 0;
  private aiT = 0;
  private nextEnemyId = 1;
  private rng: Rng;
  /** Ally swing damage factor (Clan Raid). */
  private allySwingMul: number;
  /** Sim seconds per wall second. 2x must not shrink tap windows. */
  private simSpeed = 1;
  /** Offline catch-up: no tap windows. Miss path resolves on today's frame. */
  private handsOff = false;
  /**
   * When true (default), the skill AI casts for the player.
   * Offline/quiet catch-up always auto-casts regardless of this flag.
   */
  private autoCast = true;
  /** Wall seconds left on the clean-cast pulse. */
  private cleanLeft = 0;
  /** Pulse already offered for this ready period. */
  private cleanLatched = false;
  /** Multiplier riding the skill that was tapped clean, including delayed hits. */
  private cleanMul = 1;
  private cleanSkill: SkillId | null = null;
  private brace: BracePending | null = null;
  private braceQueue: BracePending[] = [];
/** Tapped foe id. Autos and single-target skills prefer them in reach. */
  private focusId: number | null = null;
  /** Sim seconds left on the focus ring. */
  private focusLeft = 0;
  /** Camp rite locked for this stage (dungeons leave this null). */
  private stageRite: CampRiteId | null = null;

  constructor(run: RunDef, hero: HeroInput, rng: Rng, opts: BattleOpts = {}) {
    this.run = run;
    this.rng = rng;
    this.heroInput = hero;
    this.raidAllies = opts.raidAllies
      ? opts.raidAllies.map((a) => ({ ...a, damageDealt: a.damageDealt ?? 0 }))
      : [];
    this.raidEnemyHpMul = opts.raidEnemyHpMul ?? 1;
    this.raidEnemyAtkMul = opts.raidEnemyAtkMul ?? 1;
    this.raidBossHpMul = opts.raidBossHpMul ?? 1;
    this.raidBossAtkMul = opts.raidBossAtkMul ?? 1;
    this.allySwingMul = opts.allySwingMul ?? 0.78;
    this.stageRite = opts.stageRite ?? null;
    const maxHp = hero.stats.hp;
    const maxEn = maxEnergy(hero.level);
    this.hero = { hp: maxHp, maxHp, energy: maxEn * run.startEnergy, maxEnergy: maxEn };
    this.buffs.shadowCharges = 1 + (hero.effects.shadowstepCharges ?? 0);
    this.applyStageRiteBuffs();
    if (run.startNode === 0 && run.nodes[0]?.type === 'camp') {
      this.state = 'rest';
      this.nodeIndex = 0;
    } else {
      this.state = 'walk';
      this.nodeIndex = run.startNode;
    }
  }

  get activeStageRite(): CampRiteId | null {
    return this.stageRite;
  }

  private applyStageRiteBuffs(): void {
    if (this.stageRite !== 'banner') return;
    this.buffs.hasteBonus = Math.max(this.buffs.hasteBonus, RITE_BANNER_HASTE);
    // Stage-long: do not expire with hasteT ticks.
    this.buffs.hasteT = Number.POSITIVE_INFINITY;
  }

  get isClanRaid(): boolean {
    return this.raidAllies.length > 0;
  }

  /** Battle speed. Tap windows count wall time, so 2x does not halve them. */
  setSimSpeed(speed: number): void {
    this.simSpeed = speed >= 1 ? speed : 1;
  }

  /**
   * Quiet catch-up. Pending braces resolve as a miss immediately so the
   * offline chain matches today's phase, and clean pulses do not hold casts.
   */
  setHandsOff(on: boolean): void {
    this.handsOff = on;
    if (!on) return;
    this.cleanLeft = 0;
    this.cleanLatched = false;
    while (this.brace) this.finishBrace(false);
  }

  /** Toggle skill auto-cast. Offline catch-up ignores this and always casts. */
  setAutoCast(on: boolean): void {
    this.autoCast = on;
  }

  get autoCastOn(): boolean {
    return this.autoCast;
  }

  /** True when the skill AI may fire (setting on, or quiet/offline catch-up). */
  private skillAutoEnabled(): boolean {
    return this.autoCast || this.handsOff;
  }

  get cleanSecondsLeft(): number {
    return this.cleanLeft;
  }

  get bracing(): boolean {
    return this.brace != null;
  }

  get braceSecondsLeft(): number {
    return this.brace?.left ?? 0;
  }

  /** `adds` is the 50% reinforcement. `spike` is a Clan Raid 75% or 25% beat. */
  get braceKind(): 'adds' | 'spike' | null {
    if (!this.brace) return null;
    return this.brace.kind === 'adds50' ? 'adds' : 'spike';
  }

  get stackLabel(): string | null {
    return stackPipLabel(this.stackSnap());
  }

  /** Living foe under the focus ring, if any. */
  get focusEnemyId(): number | null {
    if (this.focusId == null || this.focusLeft <= 0) return null;
    const e = this.enemies.find((x) => x.id === this.focusId && !x.dead);
    return e ? e.id : null;
  }

  get focusSecondsLeft(): number {
    return this.focusEnemyId != null ? this.focusLeft : 0;
  }

  /**
   * Prefer a living foe in auto reach. No damage bonus.
   * Spawns still walking in cannot be tagged.
   */
  setFocusTarget(enemyId: number): boolean {
    if (this.state !== 'fight' || this.hero.hp <= 0) return false;
    const e = this.enemies.find((x) => x.id === enemyId && !x.dead);
    if (!e) return false;
    if (e.x > HERO_X + this.reach) return false;
    this.focusId = e.id;
    this.focusLeft = FOCUS_DURATION_S;
    return true;
  }

  clearFocus(): void {
    this.focusId = null;
    this.focusLeft = 0;
  }

  /** Sync player RaidAlly HP with Battle.hero (skills/UI). */
  private syncPlayerAlly(): void {
    const me = this.raidAllies.find((a) => a.isPlayer);
    if (!me || me.dead) return;
    me.hp = this.hero.hp;
    me.maxHp = this.hero.maxHp;
    me.hitFlash = Math.max(me.hitFlash, this.heroHitFlash);
    me.swingAnim = Math.max(me.swingAnim, this.heroSwingAnim);
  }

  get node(): RunNode {
    return this.run.nodes[this.nodeIndex];
  }

  get primaryId(): SkillId | null {
    const p = this.heroInput.primary;
    if (p && this.heroInput.loadout.includes(p)) return p;
    return defaultPrimary(this.heroInput.loadout);
  }

  get reach(): number {
    const c = this.heroInput.heroClass;
    return c === 'Mage' || c === 'Ranger' ? 0.55 : 0.4;
  }

  skillCost(id: SkillId): number {
    const def = SKILL_BY_ID[id];
    const pct = this.heroInput.effects.skillCostPct[id] ?? 0;
    const ultPct = def.ultimate ? this.heroInput.effects.ultimateCostPct : 0;
    return Math.round(def.energy * (1 - pct / 100) * (1 - ultPct / 100));
  }

  skillCd(id: SkillId): number {
    const minus = this.heroInput.effects.skillCdMinus[id] ?? 0;
    const base = Math.max(1, SKILL_BY_ID[id].cd - minus);
    const pct = this.heroInput.effects.globalCdPct;
    return pct > 0 ? Math.max(1, base * (1 - pct / 100)) : base;
  }

  cdFraction(id: SkillId): number {
    const left = this.cds[id] ?? 0;
    return left <= 0 ? 0 : Math.min(1, left / this.skillCd(id));
  }

  get alive(): Enemy[] {
    return this.enemies.filter((e) => !e.dead);
  }

  drain(): BattleEvent[] {
    const ev = this.events;
    this.events = [];
    return ev;
  }

  /** Attribute outgoing damage to the hero (and player raid ally mirror). */
  private creditHeroDamage(amount: number): void {
    const n = Math.max(0, amount);
    if (n <= 0) return;
    this.heroDamageDealt += n;
    const me = this.raidAllies.find((a) => a.isPlayer);
    if (me) me.damageDealt += n;
  }

  update(dt: number): void {
    this.time += dt;
    this.heroSwingAnim = Math.max(0, this.heroSwingAnim - dt);
    this.heroHitFlash = Math.max(0, this.heroHitFlash - dt);
    for (const a of this.raidAllies) {
      a.hitFlash = Math.max(0, a.hitFlash - dt);
      a.swingAnim = Math.max(0, a.swingAnim - dt);
      if (a.dead) a.deathT += dt;
    }
    for (const e of this.enemies) {
      e.hitFlash = Math.max(0, e.hitFlash - dt);
      e.attackAnim = Math.max(0, e.attackAnim - dt);
      if (e.dead) e.deathT += dt;
    }
    this.enemies = this.enemies.filter((e) => !e.dead || e.deathT < 0.7);

    if (this.state === 'defeat' || this.state === 'cleared') return;

    this.regenEnergy(dt);
    this.tickBuffs(dt);
    if (this.hero.hp <= 0) return;

    switch (this.state) {
      case 'rest':
        this.stateT += dt;
        this.hero.hp = Math.min(this.hero.maxHp, this.hero.hp + this.hero.maxHp * 0.6 * dt);
        this.syncPlayerAlly();
        if (this.stateT >= REST_TIME) {
          this.events.push({ t: 'nodeClear', index: this.nodeIndex, type: 'camp' });
          this.nodeIndex += 1;
          this.setState('walk');
        }
        break;
      case 'walk':
        this.stateT += dt;
        this.scroll += dt;
        this.hero.hp = Math.min(this.hero.maxHp, this.hero.hp + this.hero.maxHp * 0.04 * dt);
        this.syncPlayerAlly();
        if (this.stateT >= this.run.walkTime) this.spawnNode();
        break;
      case 'fight':
        this.updateFight(dt);
        break;
    }
  }

  private setState(s: BattleState): void {
    this.state = s;
    this.stateT = 0;
  }

  private regenEnergy(dt: number): void {
    const fx = this.heroInput.effects;
    const rate = (ENERGY_PASSIVE_PER_S + this.heroInput.stats.energyRegen) * (1 + fx.energyRegenPct / 100);
    this.gainEnergy(rate * dt, false);
  }

  private gainEnergy(n: number, announce: boolean): void {
    const before = this.hero.energy;
    this.hero.energy = Math.min(this.hero.maxEnergy, this.hero.energy + n);
    const gained = Math.round(this.hero.energy - before);
    if (announce && gained > 0) this.events.push({ t: 'energy', amount: gained });
  }

  private tickBuffs(dt: number): void {
    const b = this.buffs;
    b.bannerT = Math.max(0, b.bannerT - dt);
    b.immuneT = Math.max(0, b.immuneT - dt);
    b.smokeT = Math.max(0, b.smokeT - dt);
    b.veilT = Math.max(0, b.veilT - dt);
    b.stealthT = Math.max(0, b.stealthT - dt);
    b.postUltT = Math.max(0, b.postUltT - dt);
    if (b.critBonusT > 0) {
      b.critBonusT -= dt;
      if (b.critBonusT <= 0) b.critBonus = 0;
    }
    if (b.hasteT > 0) {
      b.hasteT -= dt;
      if (b.hasteT <= 0) b.hasteBonus = 0;
    }
    if (b.shieldT > 0) {
      b.shieldT -= dt;
      if (b.shieldT <= 0) {
        b.shield = 0;
        b.glacial = false;
      }
    }
    b.guardT = Math.max(0, b.guardT - dt);
    if (b.cleaveT > 0) {
      b.cleaveT -= dt;
      if (b.cleaveT <= 0) b.cleaveStacks = 0;
    }
    if (b.leyT > 0) {
      b.leyT -= dt;
      if (b.leyT <= 0) b.ley = 0;
    }
    if (b.comboT > 0) {
      b.comboT -= dt;
      if (b.comboT <= 0) b.combo = 0;
    }
    if (b.huntWindowT > 0) b.huntWindowT = Math.max(0, b.huntWindowT - dt);
    if (b.rallyT > 0) {
      const slice = Math.min(dt, b.rallyT);
      b.rallyT -= dt;
      const heal = b.rallyRate * slice;
      this.hero.hp = Math.min(this.hero.maxHp, this.hero.hp + heal);
    }
    if (b.meteorT > 0) {
      b.meteorT -= dt;
      if (b.meteorT <= 0) {
        this.heroAoe(2.8 * b.meteorMul, 'meteor');
        this.gainEnergy(ENERGY_ON_SKILL, false);
        if (this.cleanSkill === 'meteor') this.clearClean();
      }
    }
    if (b.trapT > 0) {
      b.trapT -= dt;
      if (b.trapT <= 0) {
        for (const e of this.alive) {
          this.hitEnemy(e, 2.2 * b.trapMul, { skill: 'explosive-trap', aoe: true, sp: true });
          if (!e.dead) this.applySlow(e, 3, 0.7);
        }
        if (this.cleanSkill === 'explosive-trap') this.clearClean();
      }
    }
    for (const e of this.alive) {
      if (e.burnT > 0 && e.burn > 0) {
        const tick = this.heroInput.stats.atk * 0.12 * e.burn * (1 + this.heroInput.effects.burnPct / 100) * dt;
        const before = Math.max(0, e.hp);
        e.hp -= tick;
        this.creditHeroDamage(Math.min(tick, before));
        e.burnT -= dt;
        if (e.burnT <= 0) e.burn = 0;
        if (e.hp <= 0) this.killEnemy(e);
      }
      if (e.bleedT > 0) {
        const tick = e.bleedDps * dt;
        const before = Math.max(0, e.hp);
        e.hp -= tick;
        this.creditHeroDamage(Math.min(tick, before));
        e.bleedT -= dt;
        if (e.hp <= 0) this.killEnemy(e);
      }
    }
    for (const id of Object.keys(this.cds) as SkillId[]) {
      const before = this.cds[id] ?? 0;
      this.cds[id] = Math.max(0, before - dt);
      if (
        id === 'shadowstep' &&
        before > 0 &&
        (this.cds[id] ?? 0) <= 0 &&
        this.buffs.shadowCharges <= 0
      ) {
        this.buffs.shadowCharges = 1 + (this.heroInput.effects.shadowstepCharges ?? 0);
      }
    }
    this.lockT = Math.max(0, this.lockT - dt);
  }

  private spawnNode(): void {
    const node = this.node;
    const run = this.run;
    const ids: { id: string; hpMul?: number }[] = [];
    const trash = () => this.rng.pick(run.trash);
    switch (node.type) {
      case 'trash': {
        const n = this.rng.int(3, 5);
        for (let i = 0; i < n; i++) ids.push({ id: trash() });
        break;
      }
      case 'elite': {
        ids.push({ id: run.elite });
        ids.push({ id: trash() }, { id: trash() });
        break;
      }
      case 'miniboss': {
        ids.push({ id: run.elite });
        ids.push({ id: trash() }, { id: trash() }, { id: trash() });
        break;
      }
      case 'boss':
        ids.push({ id: run.boss });
        break;
      default:
        break;
    }
    ids.forEach((spec, i) =>
      this.spawnEnemy(spec.id, node.tier, ENEMY_APPROACH_SPAWN_X + i * 0.07, spec.hpMul ?? 1),
    );
    this.setState('fight');
    this.beginEncounter();
    this.autoT = Math.min(this.autoT, 0.5);
    this.aiT = 0.1;
    this.buffs.firstSwing = true;
    if (node.type === 'boss') this.events.push({ t: 'shout', text: ENEMIES[run.boss].name });
  }

  /** Start a fresh HUD DPS encounter (new pack / room / boss). */
  private beginEncounter(): void {
    this.encounterId += 1;
    this.encounterStartT = this.time;
    this.encounterBaseDmg = this.heroDamageDealt;
  }

  /** Sim seconds since the current fight node began. */
  get encounterElapsed(): number {
    if (this.state !== 'fight') return 0;
    return Math.max(0, this.time - this.encounterStartT);
  }

  /** Hero damage dealt in the current fight node only. */
  get encounterDamage(): number {
    return Math.max(0, this.heroDamageDealt - this.encounterBaseDmg);
  }

  private spawnEnemy(defId: string, tier: number, x: number, hpMul: number): Enemy {
    const def = ENEMIES[defId];
    const sc = enemyScale(tier, def.role);
    const raidBoss = this.isClanRaid && def.role === 'boss';
    const hpExtra = (this.isClanRaid ? this.raidEnemyHpMul : 1) * (raidBoss ? this.raidBossHpMul : 1);
    const atkExtra = (this.isClanRaid ? this.raidEnemyAtkMul : 1) * (raidBoss ? this.raidBossAtkMul : 1);
    const hp = Math.round(sc.hp * def.hpMul * hpMul * hpExtra);
    const enemy: Enemy = {
      id: this.nextEnemyId++,
      def,
      hp,
      maxHp: hp,
      atk: sc.atk * def.atkMul * atkExtra,
      defense: sc.def * (raidBoss ? 1.15 : 1),
      xp: sc.xp,
      x: raidBoss ? Math.max(x, 1.15) : x,
      atkT: def.atkInterval * this.rng.range(0.6, 1),
      stunT: 0,
      shredT: 0,
      slowT: 0,
      slowMul: 1,
      rootT: 0,
      burn: 0,
      burnT: 0,
      bleedT: 0,
      bleedDps: 0,
      markT: 0,
      vulnT: 0,
      sunder: 0,
      sunderT: 0,
      exposeT: 0,
      exposeAmp: 0,
      hunt: 0,
      huntT: 0,
      hitFlash: 0,
      attackAnim: 0,
      dead: false,
      deathT: 0,
      phaseDone: false,
      raidPhase75: false,
      raidPhase25: false,
      windup: false,
      phaseHitMul: 1,
      tier,
      engaged: false,
    };
    this.enemies.push(enemy);
    this.events.push({ t: 'spawn', enemyId: enemy.id });
    return enemy;
  }

  private updateFight(dt: number): void {
    const wall = dt / this.simSpeed;
    this.tickBrace(wall);
    this.syncClean(wall);
    this.tickFocus(dt);
    this.updateEnemies(dt);
    if (this.hero.hp <= 0) return;
    this.updateHero(dt);
    this.updateRaidAllies(dt);
    this.syncPlayerAlly();
    if (this.alive.length === 0) this.finishNode();
  }

  private tickFocus(dt: number): void {
    if (this.focusId == null || this.focusLeft <= 0) return;
    const e = this.enemies.find((x) => x.id === this.focusId && !x.dead);
    if (!e) {
      this.clearFocus();
      return;
    }
    this.focusLeft = Math.max(0, this.focusLeft - dt);
    if (this.focusLeft <= 0) this.clearFocus();
  }

  private updateRaidAllies(dt: number): void {
    if (!this.raidAllies.length) return;
    const boss = this.alive.find((e) => e.def.role === 'boss') ?? this.frontEnemy();
    if (!boss) return;
    for (const a of this.raidAllies) {
      if (a.dead || a.isPlayer) continue;
      a.swingT -= dt;
      if (a.swingT > 0) continue;
      const interval = Math.max(0.55, 1.15 * (1 - a.haste / 200));
      a.swingT = interval * this.rng.range(0.9, 1.1);
      a.swingAnim = 0.28;
      // Simplified auto-swings — skills stay on the human player.
      let dmg = a.atk * this.allySwingMul * this.rng.range(0.92, 1.08);
      dmg *= 100 / (100 + boss.defense * 1.5);
      const final = Math.max(1, Math.round(dmg));
      boss.hp -= final;
      boss.hitFlash = 0.12;
      a.damageDealt += final;
      this.events.push({ t: 'hit', enemyId: boss.id, dmg: final, crit: false });
      if (boss.hp <= 0) this.killEnemy(boss);
      else this.checkRaidPhases(boss);
    }
  }

  private finishNode(): void {
    this.events.push({ t: 'nodeClear', index: this.nodeIndex, type: this.node.type });
    this.buffs.guardT = 0;
    if (this.nodeIndex >= this.run.nodes.length - 1) {
      this.setState('cleared');
      this.events.push({ t: 'runClear' });
      return;
    }
    this.nodeIndex += 1;
    this.setState('walk');
  }

  private frontEnemy(): Enemy | undefined {
    const focused = this.focusedInReach();
    if (focused) return focused;
    let best: Enemy | undefined;
    for (const e of this.enemies) {
      if (e.dead) continue;
      if (!best || e.x < best.x) best = e;
    }
    return best;
  }

  /** Focused foe only when still alive and inside auto reach. */
  private focusedInReach(): Enemy | undefined {
    if (this.focusId == null || this.focusLeft <= 0) return undefined;
    const e = this.enemies.find((x) => x.id === this.focusId && !x.dead);
    if (!e) {
      this.clearFocus();
      return undefined;
    }
    if (e.x > HERO_X + this.reach) return undefined;
    return e;
  }

  private applySlow(e: Enemy, dur: number, mul: number): void {
    const potency = 1 + this.heroInput.effects.slowPct / 100;
    const slowed = Math.max(0.35, 1 - (1 - mul) * potency);
    e.slowT = Math.max(e.slowT, dur);
    e.slowMul = Math.min(e.slowMul, slowed);
  }

  private applyBurn(e: Enemy, stacks = 1): void {
    e.burn = Math.min(5, e.burn + stacks);
    e.burnT = 4;
  }

  private applySunder(e: Enemy, stacks = 1): void {
    e.sunder = Math.min(TUNE.sunderMax, e.sunder + stacks);
    e.sunderT = TUNE.sunderDur;
  }

  private addLey(n = 1): void {
    this.buffs.ley = Math.min(TUNE.leyMax, this.buffs.ley + n);
    this.buffs.leyT = TUNE.leyDur;
  }

  private addCombo(n = 1): void {
    this.buffs.combo = Math.min(TUNE.comboMax, this.buffs.combo + n);
    this.buffs.comboT = TUNE.comboDur;
  }

  private applyHunt(e: Enemy, stacks = 1): void {
    e.hunt = Math.min(TUNE.huntMax, e.hunt + stacks);
    e.huntT = TUNE.huntDur;
  }

  private updateEnemies(dt: number): void {
    const alive = this.enemies.filter((e) => !e.dead).sort((a, b) => a.x - b.x);
    let offset = 0;
    const raid = this.isClanRaid;
    alive.forEach((e) => {
      const gap = e.def.role === 'boss' ? 0.12 : e.def.role === 'elite' ? 0.085 : 0.062;
      const baseLine = raid && e.def.role === 'boss' ? RAID_BOSS_LINE : HERO_X + 0.13;
      const targetX = baseLine + offset + gap * 0.5;
      offset += gap;
      e.rootT = Math.max(0, e.rootT - dt);
      e.slowT = Math.max(0, e.slowT - dt);
      if (e.slowT <= 0) e.slowMul = 1;
      e.markT = Math.max(0, e.markT - dt);
      e.vulnT = Math.max(0, e.vulnT - dt);
      e.sunderT = Math.max(0, e.sunderT - dt);
      if (e.sunderT <= 0) e.sunder = 0;
      e.exposeT = Math.max(0, e.exposeT - dt);
      if (e.exposeT <= 0) e.exposeAmp = 0;
      e.huntT = Math.max(0, e.huntT - dt);
      if (e.huntT <= 0) e.hunt = 0;
      const frozen = e.stunT > 0 || e.rootT > 0;
      if (e.stunT > 0) {
        e.stunT -= dt;
      } else if (!frozen && e.x > targetX) {
        e.x = Math.max(targetX, e.x - e.def.speed * e.slowMul * dt);
      }
      e.shredT = Math.max(0, e.shredT - dt);
      e.engaged = e.x <= targetX + 0.02;
      if (!frozen && e.engaged) {
        e.atkT -= dt;
        if (e.atkT <= 0) {
          e.atkT = e.def.atkInterval * this.rng.range(0.9, 1.1);
          this.enemyAttack(e);
        }
      }
    });
  }

  private enemyAttack(e: Enemy): void {
    e.attackAnim = 0.25;
    // Clan Raid: sometimes batter an AI ally instead of the player.
    if (this.isClanRaid && this.rng.chance(0.55)) {
      const livingAi = this.raidAllies.filter((a) => !a.dead && !a.isPlayer);
      if (livingAi.length) {
        const target = this.rng.pick(livingAi);
        this.hitRaidAlly(e, target);
        return;
      }
    }
    const b = this.buffs;
    if (b.immuneT > 0) return;
    if (b.smokeT > 0 && this.rng.chance(0.45)) {
      this.events.push({ t: 'blocked', enemyId: e.id });
      return;
    }
    if (b.veilT > 0 && this.rng.chance(0.25)) {
      this.events.push({ t: 'blocked', enemyId: e.id });
      return;
    }
    if (b.guardT > 0) {
      b.guardT = 0;
      this.events.push({ t: 'blocked', enemyId: e.id });
      this.hitEnemy(e, 3.0, { skill: 'executioners-guard', sp: true });
      e.stunT = Math.max(e.stunT, e.def.role === 'trash' ? 1.2 : 0.7);
      this.events.push({ t: 'stun', enemyId: e.id });
      this.gainEnergy(ENERGY_ON_HIT_TAKEN, false);
      return;
    }
    const def = this.heroInput.stats.def;
    const mitigation = 1 - def / (def + 90);
    const node = this.node;
    const soft = this.heroInput.level <= node.recLevel - 3 ? 1.5 : 1;
    let dmg = Math.max(1, Math.round(e.atk * this.rng.range(0.9, 1.1) * mitigation * soft));
    const dr = this.heroInput.effects.dmgTakenReductionPct;
    if (dr > 0) dmg = Math.max(1, Math.round(dmg * (1 - dr / 100)));
    if (e.phaseHitMul > 0 && e.phaseHitMul < 1) {
      dmg = Math.max(1, Math.round(dmg * e.phaseHitMul));
      e.phaseHitMul = 1;
    }
    let absorbed = false;
    if (b.shield > 0) {
      absorbed = true;
      const soak = Math.min(b.shield, dmg);
      b.shield -= soak;
      dmg -= soak;
      if (b.glacial) this.applySlow(e, 2, 0.6);
      if (b.shield <= 0) {
        b.shieldT = 0;
        b.glacial = false;
      }
    }
    this.hero.hp -= dmg;
    this.heroHitFlash = 0.15;
    this.gainEnergy(ENERGY_ON_HIT_TAKEN, false);
    this.events.push({ t: 'heroHit', dmg, enemyId: e.id, absorbed });
    this.syncPlayerAlly();
    if (this.hero.hp <= 0) {
      this.hero.hp = 0;
      const me = this.raidAllies.find((a) => a.isPlayer);
      if (me) {
        me.hp = 0;
        me.dead = true;
        me.deathT = 0;
      }
      this.setState('defeat');
      this.events.push({ t: 'heroDeath' });
    }
  }

  private hitRaidAlly(e: Enemy, ally: RaidAlly): void {
    const mitigation = 1 - ally.defense / (ally.defense + 90);
    let dmg = Math.max(1, Math.round(e.atk * this.rng.range(0.85, 1.05) * mitigation * 0.85));
    if (e.phaseHitMul > 0 && e.phaseHitMul < 1) {
      dmg = Math.max(1, Math.round(dmg * e.phaseHitMul));
      e.phaseHitMul = 1;
    }
    ally.hp -= dmg;
    ally.hitFlash = 0.15;
    this.events.push({ t: 'heroHit', dmg, enemyId: e.id, absorbed: false });
    if (ally.hp <= 0) {
      ally.hp = 0;
      ally.dead = true;
      ally.deathT = 0;
      this.allyDownLog.push({ name: ally.name, time: this.time, isPlayer: !!ally.isPlayer });
      this.events.push({ t: 'shout', text: `${ally.name} down!` });
    }
  }

  private updateHero(dt: number): void {
    const b = this.buffs;
    if (b.spinT > 0) {
      b.spinT -= dt;
      b.spinTick -= dt;
      if (b.spinTick <= 0) {
        b.spinTick += 0.4;
        const skill = b.spinSkill ?? 'bladestorm';
        this.heroAoe(0.9 * b.spinMul, skill);
        this.gainEnergy(ENERGY_ON_SKILL, false);
      }
      if (b.spinT <= 0 && this.cleanSkill === (b.spinSkill ?? 'bladestorm')) this.clearClean();
      return;
    }
    // Hold the primary the AI was about to cast so a tap in the pulse lands first.
    // Other skills still fire when the primary rule would not have taken the tick.
    // Manual mode skips the AI entirely; the player taps the HUD skill bar.
    if (this.skillAutoEnabled()) {
      if (this.cleanLeft > 0 && this.wantsPrimary()) return;

      this.aiT -= dt;
      if (this.aiT <= 0 && this.lockT <= 0) {
        this.aiT = AI_INTERVAL;
        const pick = this.pickSkill();
        if (pick) {
          this.cast(pick);
          return;
        }
      }
    }

    this.autoT -= dt;
    if (this.autoT <= 0 && this.lockT <= 0) {
      const front = this.frontEnemy();
      if (front && front.x <= HERO_X + this.reach) {
        this.autoAttack(front);
      }
    }
  }

  private autoInterval(): number {
    const haste =
      this.heroInput.stats.haste / 100 +
      (this.buffs.bannerT > 0 ? 0.15 : 0) +
      this.buffs.hasteBonus;
    return 1.2 / (1 + haste);
  }

  private autoAttack(front: Enemy): void {
    this.autoT = this.autoInterval();
    this.heroSwingAnim = 0.22;
    this.events.push({ t: 'swing' });
    const load = this.heroInput.loadout;
    let mult = 1;
    let forceCrit = false;
    if (load.includes('backstab') && (this.buffs.firstSwing || this.buffs.stealthT > 0 || this.buffs.ambushReady)) {
      mult = 1.9;
      forceCrit = true;
      this.buffs.ambushReady = false;
      this.buffs.stealthT = 0;
    }
    this.buffs.firstSwing = false;
    const critBonus = load.includes('deadeye') ? 0.15 : 0;
    this.hitEnemy(front, mult, { forceCrit, critBonus });
    if (load.includes('cleave')) {
      const others = this.alive
        .filter((e) => e !== front)
        .sort((a, b) => a.x - b.x)
        .slice(0, 2);
      for (const o of others) this.hitEnemy(o, 0.6, { aoe: true });
      this.buffs.cleaveStacks = Math.min(5, this.buffs.cleaveStacks + 1);
      this.buffs.cleaveT = 6;
    }
    if (load.includes('firebolt')) this.applyBurn(front, 1);
    if (load.includes('frostbite')) this.applySlow(front, 2.5, 0.75);
    if (load.includes('piercing-shot')) {
      const rest = this.alive.filter((e) => e !== front).sort((a, b) => a.x - b.x);
      for (const o of rest) this.hitEnemy(o, 0.7, { aoe: true });
    }
    if (load.includes('bulwark')) {
      const b = this.buffs;
      const tick = Math.round(this.hero.maxHp * 0.015);
      const cap = Math.round(this.hero.maxHp * 0.12);
      b.shield = Math.min(cap, b.shield + tick);
      b.shieldT = Math.max(b.shieldT, 3);
    }
    if (load.includes('shadow-veil')) {
      this.buffs.veilT = Math.max(this.buffs.veilT, 1.2);
    }
    if (load.includes('breaker')) this.applySunder(front, 1);
    if (load.includes('attune')) this.addLey(1);
    if (load.includes('scent')) this.applyHunt(front, 1);
    if (load.includes('poise')) this.addCombo(1);
    this.gainEnergy(ENERGY_ON_BASIC, true);
  }

  private hitEnemy(
    e: Enemy,
    mult: number,
    opts: {
      skill?: SkillId;
      aoe?: boolean;
      sp?: boolean;
      noEnergy?: boolean;
      forceCrit?: boolean;
      critBonus?: number;
    },
  ): number {
    if (e.dead) return 0;
    const inp = this.heroInput;
    const atk = inp.stats.atk * (this.buffs.bannerT > 0 ? 1.25 : 1);
    let dmg = atk * mult * this.rng.range(0.95, 1.05);
    if (opts.aoe) dmg *= 1 + inp.effects.aoePct / 100;
    if (opts.sp) dmg *= 1 + inp.stats.skillPower / 100;
    if (opts.skill) {
      const skillBonus = inp.effects.skillDmgPct[opts.skill] ?? 0;
      if (skillBonus) dmg *= 1 + skillBonus / 100;
      if (opts.skill === this.cleanSkill && this.cleanMul > 1) dmg *= this.cleanMul;
      if (SKILL_BY_ID[opts.skill]?.ultimate && inp.effects.ultimateDmgPct > 0) {
        dmg *= 1 + inp.effects.ultimateDmgPct / 100;
      }
    }
    if (this.buffs.postUltT > 0 && inp.effects.postUltDmgPct > 0) {
      dmg *= 1 + inp.effects.postUltDmgPct / 100;
    }
    if (e.shredT > 0) dmg *= 1.2;
    if (e.markT > 0) dmg *= 1.2;
    if (e.vulnT > 0) dmg *= 1.25;
    if (e.exposeT > 0) dmg *= 1 + e.exposeAmp;
    if (this.buffs.huntWindowT > 0) dmg *= 1 + TUNE.springWindowAmp;
    if (e.hunt > 0 && opts.skill !== 'spring' && opts.skill !== 'wildhunt') {
      dmg *= 1 + TUNE.huntHitAmp * e.hunt;
    }
    if (
      opts.skill &&
      e.sunder > 0 &&
      inp.loadout.includes('breaker') &&
      opts.skill !== 'expose' &&
      opts.skill !== 'ruination'
    ) {
      dmg *= 1 + TUNE.sunderSkillAmp * e.sunder;
    }
    if (e.burn > 0 && (opts.skill === 'flame-wave' || opts.skill === 'meteor')) {
      dmg *= 1 + 0.04 * e.burn;
    }
    const critChance =
      inp.stats.critRate / 100 + (opts.critBonus ?? 0) + this.buffs.critBonus;
    const crit = opts.forceCrit || this.rng.chance(critChance);
    if (crit) dmg *= 1.5 + inp.stats.critDmg / 100;
    dmg *= 100 / (100 + e.defense * 1.5);
    const final = Math.max(1, Math.round(dmg));
    const before = Math.max(0, e.hp);
    e.hp -= final;
    e.hitFlash = 0.12;
    // Credit applied HP only — overkill does not inflate fight / HUD DPS.
    this.creditHeroDamage(Math.min(final, before));
    this.events.push({ t: 'hit', enemyId: e.id, dmg: final, crit, skill: opts.skill, aoe: opts.aoe });
    this.checkRaidPhases(e);
    if (crit && inp.effects.onCritHealPct > 0) {
      const amount = Math.max(1, Math.round(this.hero.maxHp * (inp.effects.onCritHealPct / 100)));
      this.hero.hp = Math.min(this.hero.maxHp, this.hero.hp + amount);
      this.events.push({ t: 'heal', amount });
    }
    if (e.def.role === 'boss' && !e.phaseDone && e.hp > 0 && e.hp <= e.maxHp * 0.5) {
      e.phaseDone = true;
      this.queueBrace({ enemyId: e.id, kind: 'adds50', left: BRACE_ADDS_S });
    }
    if (e.hp <= 0) this.killEnemy(e);
    return final;
  }

  /** Extra Clan Raid phase beats at 75% / 25% HP. */
  private checkRaidPhases(e: Enemy): void {
    if (!this.isClanRaid || e.def.role !== 'boss' || e.hp <= 0) return;
    if (!e.raidPhase75 && e.hp <= e.maxHp * 0.75) {
      e.raidPhase75 = true;
      this.queueBrace({ enemyId: e.id, kind: 'spike75', left: BRACE_SPIKE_S });
    }
    if (!e.raidPhase25 && e.hp <= e.maxHp * 0.25) {
      e.raidPhase25 = true;
      this.queueBrace({ enemyId: e.id, kind: 'spike25', left: BRACE_SPIKE_S });
    }
  }

  private killEnemy(e: Enemy): void {
    e.hp = 0;
    e.dead = true;
    e.deathT = 0;
    const xp = Math.max(1, Math.round(e.xp));
    const gold = goldFromKill(e.tier, e.def.role);
    this.killLog.push({ name: e.def.name, role: e.def.role, time: this.time });
    this.events.push({ t: 'kill', enemyId: e.id, role: e.def.role, xp, gold, defId: e.def.id });
    const healPct = this.heroInput.effects.onKillHealPct;
    if (healPct > 0) {
      const amount = Math.round(this.hero.maxHp * (healPct / 100));
      this.hero.hp = Math.min(this.hero.maxHp, this.hero.hp + amount);
      this.events.push({ t: 'heal', amount });
    }
  }

  private heroAoe(mult: number, skill: SkillId): void {
    if (skill === 'arrow-rain' && this.heroInput.effects.arrowRainWidth > 0) {
      mult *= 1 + this.heroInput.effects.arrowRainWidth / 100;
    }
    for (const e of this.alive) this.hitEnemy(e, mult, { skill, aoe: true, sp: true });
  }

  // ---- skills -------------------------------------------------------------

  canCast(id: SkillId): boolean {
    if (!this.heroInput.loadout.includes(id)) return false;
    if (SKILL_BY_ID[id].passive) return false;
    if (this.state !== 'fight' || this.hero.hp <= 0) return false;
    if (this.buffs.spinT > 0 || this.lockT > 0) return false;
    if ((this.cds[id] ?? 0) > 0) return false;
    return this.hero.energy >= this.skillCost(id);
  }

  forceCastPrimary(): boolean {
    const id = this.primaryId;
    if (!id) return false;
    return this.forceCastSkill(id);
  }

  /**
   * Manual HUD tap. Clean-cast bonus applies only when tapping the primary
   * during the pulse window (same +10% / +20% as before).
   */
  forceCastSkill(id: SkillId): boolean {
    if (!this.canCast(id)) return false;
    if (this.alive.length === 0) return false;
    const isPrimary = id === this.primaryId;
    const clean = isPrimary && this.cleanLeft > 0;
    const mul = clean ? cleanCastMul(stackIsFull(this.stackSnap())) : 1;
    if (isPrimary) this.cleanLeft = 0;
    this.cast(id, mul);
    return true;
  }

  /** Tap during a brace windup. A miss leaves the phase for the timer. */
  tryBrace(): boolean {
    if (!this.brace) return false;
    this.finishBrace(true);
    return true;
  }

  private pickSkill(): SkillId | null {
    const alive = this.alive;
    if (alive.length === 0) return null;
    const n = alive.length;
    const hasBoss = alive.some((e) => e.def.role === 'boss');
    const hasElite = alive.some((e) => e.def.role !== 'trash');
    const hpPct = this.hero.hp / this.hero.maxHp;
    const b = this.buffs;
    const front = this.frontEnemy();
    const inReach = !!front && front.x <= HERO_X + this.reach;
    const execThresh = this.heroInput.effects.executeThreshold;
    const lowTarget = alive.find((e) => e.hp / e.maxHp <= execThresh);

    const primary = this.primaryId;
    if (primary && this.canCast(primary) && inReach && (n >= 3 || hasBoss)) return primary;

    const order: SkillId[] = [
      'rally',
      'cloak-of-shadows',
      'executioners-guard',
      'iron-skin',
      'glacial-armor',
      'shadowstep',
      'war-banner',
      'hunters-mark',
      'kill-shot',
      'death-mark',
      'absolute-zero',
      'meteor',
      'storm-of-quills',
      'bladestorm',
      'combustion',
      'ambush',
      'whirlwind',
      'flame-wave',
      'arrow-rain',
      'multishot',
      'frost-nova',
      'explosive-trap',
      'flurry',
      'garrote',
      'smoke-bomb',
      'aimed-shot',
      'ice-lance',
      'shield-bash',
      'ruination',
      'singularity',
      'wildhunt',
      'coup',
      'expose',
      'arc-burst',
      'eviscerate',
      'spring',
      'maul',
      'ley-bolt',
      'bait',
      'jab',
    ];
    for (const id of order) {
      if (!this.canCast(id)) continue;
      switch (id) {
        case 'rally':
          if (hpPct < 0.55) return id;
          break;
        case 'cloak-of-shadows':
          if (hpPct < 0.4 && b.immuneT <= 0) return id;
          break;
        case 'executioners-guard':
          if ((hasElite || hpPct < 0.6) && b.guardT <= 0 && inReach) return id;
          break;
        case 'iron-skin':
        case 'glacial-armor':
          if (b.shield <= 0 && inReach && (n >= 2 || hasElite)) return id;
          break;
        case 'shadowstep':
          if (b.immuneT <= 0 && inReach) return id;
          break;
        case 'war-banner':
          if (b.bannerT <= 0 && inReach && (n >= 3 || hasBoss)) return id;
          break;
        case 'hunters-mark':
          if (front && front.markT <= 0 && inReach) return id;
          break;
        case 'kill-shot':
          if (lowTarget && inReach) return id;
          break;
        case 'death-mark':
          if (inReach && (lowTarget || hasBoss || hasElite)) return id;
          break;
        case 'absolute-zero':
        case 'meteor':
        case 'storm-of-quills':
        case 'bladestorm':
          if (inReach && (n >= 2 || hasBoss)) return id;
          break;
        case 'combustion':
          if (inReach && alive.some((e) => e.burn >= 2)) return id;
          break;
        case 'ambush':
          if (inReach && (hasElite || n >= 2)) return id;
          break;
        case 'whirlwind':
        case 'flame-wave':
        case 'arrow-rain':
        case 'multishot':
        case 'frost-nova':
          if (inReach && n >= 2) return id;
          break;
        case 'explosive-trap':
          if (inReach && n >= 2) return id;
          break;
        case 'flurry':
        case 'garrote':
        case 'aimed-shot':
        case 'ice-lance':
        case 'shield-bash':
          if (inReach && front && (hasElite || n >= 2 || front.stunT <= 0)) return id;
          break;
        case 'ruination':
          if (inReach && front && (front.sunder >= 2 || hasBoss || hasElite)) return id;
          break;
        case 'singularity':
          if (inReach && (b.ley >= TUNE.singChargeNeed || n >= 2 || hasBoss)) return id;
          break;
        case 'wildhunt':
          if (inReach && ((front?.hunt ?? 0) >= 1 || hasBoss || n >= 2)) return id;
          break;
        case 'coup':
          if (inReach && front && b.combo >= TUNE.coupStunNeed) return id;
          break;
        case 'expose':
          if (inReach && front && front.sunder >= 2 && front.exposeT <= 0) return id;
          break;
        case 'arc-burst':
          if (inReach && b.ley >= 2 && n >= 2) return id;
          break;
        case 'eviscerate':
          if (inReach && front && b.combo >= TUNE.evisRated) return id;
          break;
        case 'spring':
          if (
            inReach &&
            front &&
            front.hunt >= 1 &&
            (front.hunt >= TUNE.springRated || n >= 2)
          )
            return id;
          break;
        case 'maul':
        case 'ley-bolt':
        case 'bait':
          if (inReach && front) return id;
          break;
        case 'jab':
          if (inReach && front && b.combo < TUNE.comboMax) return id;
          break;
        case 'smoke-bomb':
          if (b.smokeT <= 0 && inReach && (n >= 3 || hpPct < 0.6)) return id;
          break;
        default:
          break;
      }
    }
    return null;
  }

  private cast(id: SkillId, cleanMul = 1): void {
    const def = SKILL_BY_ID[id];
    this.cleanMul = cleanMul;
    this.cleanSkill = cleanMul > 1 ? id : null;
    this.hero.energy -= this.skillCost(id);
    this.gainEnergy(ENERGY_ON_SKILL, false);
    const refund = this.heroInput.effects.skillEnergyRefund;
    if (refund > 0) this.gainEnergy(refund, false);
    if (id === 'shadowstep' && this.buffs.shadowCharges > 1) {
      this.buffs.shadowCharges -= 1;
      this.cds[id] = 1;
    } else {
      this.cds[id] = this.skillCd(id);
      if (id === 'shadowstep') this.buffs.shadowCharges = 0;
    }
    this.lockT = CAST_LOCK;
    this.heroSwingAnim = 0.3;
    this.events.push({ t: 'skill', id, name: def.name, ultimate: !!def.ultimate, clean: cleanMul > 1 });
    if (def.ultimate && this.heroInput.effects.postUltDmgPct > 0) {
      this.buffs.postUltT = Math.max(this.buffs.postUltT, this.heroInput.effects.postUltDuration);
    }
    const b = this.buffs;
    const front = this.frontEnemy();
    switch (id) {
      case 'whirlwind': {
        const stacks = b.cleaveStacks;
        this.heroAoe(1.6 * (1 + 0.04 * stacks), id);
        this.gainEnergy(6 * stacks, false);
        b.cleaveStacks = 0;
        break;
      }
      case 'bladestorm': {
        b.spinT = 2.4;
        b.spinTick = 0;
        b.spinMul = 1 + 0.06 * b.cleaveStacks;
        b.spinSkill = 'bladestorm';
        b.cleaveStacks = 0;
        break;
      }
      case 'war-banner':
        b.bannerT = 8;
        break;
      case 'shield-bash': {
        if (front) {
          this.hitEnemy(front, 1.3, { skill: id, sp: true });
          front.stunT = front.def.role === 'trash' ? 1.5 : 0.8;
          front.shredT = 5;
          this.events.push({ t: 'stun', enemyId: front.id });
        }
        break;
      }
      case 'iron-skin': {
        b.shield = Math.round(
          this.hero.maxHp * 0.3 * (1 + this.heroInput.effects.absorbPct / 100),
        );
        b.shieldT = 8;
        b.glacial = false;
        break;
      }
      case 'rally': {
        b.rallyT = 4;
        b.rallyRate = (this.hero.maxHp * 0.3 * (1 + this.heroInput.effects.healPct / 100)) / 4;
        this.events.push({ t: 'heal', amount: Math.round(b.rallyRate * 4) });
        break;
      }
      case 'executioners-guard':
        b.guardT = 5;
        break;
      case 'flame-wave': {
        for (const e of this.alive) {
          this.hitEnemy(e, 1.5, { skill: id, aoe: true, sp: true });
          if (!e.dead) this.applyBurn(e, 1);
        }
        break;
      }
      case 'meteor': {
        let burnBonus = 0;
        for (const e of this.alive) burnBonus = Math.max(burnBonus, e.burn);
        b.meteorT = 0.6;
        b.meteorMul = 1 + 0.05 * burnBonus;
        break;
      }
      case 'combustion': {
        const mul = 1 + this.heroInput.effects.combustPct / 100;
        for (const e of [...this.alive]) {
          if (e.burn <= 0) continue;
          this.hitEnemy(e, 0.7 * e.burn * mul, { skill: id, sp: true });
          e.burn = 0;
          e.burnT = 0;
        }
        break;
      }
      case 'ice-lance': {
        if (front) {
          this.hitEnemy(front, 1.7, { skill: id, sp: true });
          this.applySlow(front, 4, 0.6);
        }
        break;
      }
      case 'frost-nova': {
        for (const e of this.alive) {
          this.hitEnemy(e, 1.1, { skill: id, aoe: true, sp: true });
          if (!e.dead) e.rootT = Math.max(e.rootT, 2);
        }
        break;
      }
      case 'glacial-armor': {
        b.shield = Math.round(this.hero.maxHp * 0.25);
        b.shieldT = 8;
        b.glacial = true;
        break;
      }
      case 'absolute-zero': {
        const freeze = 2.5 + this.heroInput.effects.freezeBonus;
        for (const e of this.alive) {
          e.stunT = Math.max(e.stunT, freeze);
          e.vulnT = Math.max(e.vulnT, 6);
          this.events.push({ t: 'stun', enemyId: e.id });
        }
        break;
      }
      case 'arrow-rain':
        this.heroAoe(1.4, id);
        break;
      case 'multishot': {
        const targets = this.alive.sort((a, c) => a.x - c.x).slice(0, 4);
        for (const e of targets) this.hitEnemy(e, 1.3, { skill: id, aoe: true, sp: true });
        break;
      }
      case 'storm-of-quills': {
        b.spinT = 2.0;
        b.spinTick = 0;
        b.spinMul = 0.8 / 0.9;
        b.spinSkill = 'storm-of-quills';
        break;
      }
      case 'aimed-shot': {
        if (front) {
          const bonus = front.markT > 0 ? 0.15 : 0;
          this.hitEnemy(front, 2.0 * (1 + bonus), { skill: id, sp: true, critBonus: 0.25 });
        }
        break;
      }
      case 'hunters-mark': {
        if (front) front.markT = 8 + this.heroInput.effects.markDurationBonus;
        break;
      }
      case 'explosive-trap':
        b.trapT = 0.8;
        b.trapMul = 1;
        break;
      case 'kill-shot': {
        const target =
          this.alive.find((e) => e.hp / e.maxHp <= this.heroInput.effects.executeThreshold) ??
          front;
        if (target) this.hitEnemy(target, 3.5, { skill: id, sp: true, forceCrit: true });
        break;
      }
      case 'garrote': {
        if (front) {
          this.hitEnemy(front, 1.0, { skill: id, sp: true });
          front.bleedT = 6;
          front.bleedDps = this.heroInput.stats.atk * 0.5;
        }
        break;
      }
      case 'ambush': {
        b.stealthT = 1.5;
        b.immuneT = Math.max(b.immuneT, 0.4);
        b.ambushReady = true;
        b.critBonus = 0.4;
        b.critBonusT = 1.5;
        if (front) this.hitEnemy(front, 2.6, { skill: id, sp: true, critBonus: 0.4 });
        break;
      }
      case 'death-mark': {
        if (front) {
          let mul = 3.4;
          if (front.hp / front.maxHp < 0.35) mul *= 1.5;
          if (front.bleedT > 0) {
            mul += 0.9;
            front.bleedT = 0;
          }
          this.hitEnemy(front, mul, { skill: id, sp: true });
        }
        break;
      }
      case 'shadowstep':
        b.immuneT = Math.max(b.immuneT, 0.6);
        b.hasteT = 3;
        b.hasteBonus = 0.35;
        if (front) this.hitEnemy(front, 1.3, { skill: id, sp: true });
        break;
      case 'smoke-bomb':
        b.smokeT = 4;
        break;
      case 'flurry': {
        if (front) {
          for (let i = 0; i < 4; i++) this.hitEnemy(front, 0.85, { skill: id, sp: true });
        }
        break;
      }
      case 'cloak-of-shadows': {
        b.immuneT = Math.max(b.immuneT, 2 + this.heroInput.effects.cloakDurationBonus);
        const heal = Math.round(this.hero.maxHp * 0.1);
        this.hero.hp = Math.min(this.hero.maxHp, this.hero.hp + heal);
        this.events.push({ t: 'heal', amount: heal });
        break;
      }
      case 'maul': {
        if (front) {
          const already = front.sunder;
          this.hitEnemy(front, TUNE.maulMul, { skill: id, sp: true });
          if (!front.dead) {
            this.applySunder(front, 1);
            if (already >= TUNE.maulStunNeed) {
              front.stunT = Math.max(
                front.stunT,
                front.def.role === 'trash' ? TUNE.maulStunTrash : TUNE.maulStunOther,
              );
              this.events.push({ t: 'stun', enemyId: front.id });
            }
          }
        }
        break;
      }
      case 'expose': {
        if (front) {
          const stacks = front.sunder;
          this.hitEnemy(front, exposeHitMul(stacks), { skill: id, sp: true });
          if (!front.dead) {
            front.exposeAmp = Math.min(TUNE.exposeVulnCap, TUNE.exposeVulnPer * Math.max(1, stacks));
            front.exposeT = TUNE.exposeVulnDur;
            front.sunder = 0;
            front.sunderT = 0;
          }
        }
        break;
      }
      case 'ruination': {
        if (front) {
          const stacks = front.sunder;
          this.hitEnemy(front, ruinHitMul(stacks), { skill: id, sp: true });
          front.sunder = 0;
          front.sunderT = 0;
        }
        break;
      }
      case 'ley-bolt': {
        if (front) this.hitEnemy(front, leyBoltMul(b.ley), { skill: id, sp: true });
        this.addLey(1);
        break;
      }
      case 'arc-burst': {
        const mul = arcBurstMul(b.ley);
        b.ley = 0;
        b.leyT = 0;
        for (const e of this.alive) this.hitEnemy(e, mul, { skill: id, aoe: true, sp: true });
        break;
      }
      case 'singularity': {
        const charged = b.ley >= TUNE.singChargeNeed;
        const mul = singularityMul(b.ley);
        b.ley = 0;
        b.leyT = 0;
        for (const e of this.alive) {
          this.hitEnemy(e, mul, { skill: id, aoe: true, sp: true });
          if (!e.dead && charged) {
            e.stunT = Math.max(e.stunT, e.def.role === 'trash' ? TUNE.singStunTrash : TUNE.singStunOther);
            this.events.push({ t: 'stun', enemyId: e.id });
          }
        }
        break;
      }
      case 'bait': {
        if (front) {
          this.hitEnemy(front, TUNE.baitMul, { skill: id, sp: true });
          if (!front.dead) this.applyHunt(front, 1);
        }
        break;
      }
      case 'spring': {
        const marks = front?.hunt ?? 0;
        const mul = springMul(marks);
        for (const e of this.alive) this.hitEnemy(e, mul, { skill: id, aoe: true, sp: true });
        if (front && !front.dead) {
          front.hunt = 0;
          front.huntT = 0;
        }
        if (marks >= TUNE.springWindowNeed) this.buffs.huntWindowT = TUNE.springWindowDur;
        break;
      }
      case 'wildhunt': {
        const marks = front?.hunt ?? 0;
        const mul = wildhuntMul(marks);
        for (const e of this.alive) {
          this.hitEnemy(e, mul, { skill: id, aoe: true, sp: true });
          if (!e.dead && e.def.role === 'trash') {
            e.stunT = Math.max(e.stunT, TUNE.wildStunTrash);
            this.events.push({ t: 'stun', enemyId: e.id });
          }
        }
        if (front) {
          front.hunt = 0;
          front.huntT = 0;
        }
        break;
      }
      case 'jab': {
        if (front) this.hitEnemy(front, TUNE.jabMul, { skill: id, sp: true });
        this.addCombo(1);
        break;
      }
      case 'eviscerate': {
        if (front) {
          const points = b.combo;
          this.hitEnemy(front, eviscerateMul(points), {
            skill: id,
            sp: true,
            critBonus: points >= TUNE.evisCritAt ? TUNE.evisCrit : 0,
          });
        }
        b.combo = 0;
        b.comboT = 0;
        break;
      }
      case 'coup': {
        if (front) {
          const points = b.combo;
          this.hitEnemy(front, coupMul(points), { skill: id, sp: true });
          if (!front.dead && points >= TUNE.coupStunNeed) {
            front.stunT = Math.max(
              front.stunT,
              front.def.role === 'trash' ? TUNE.coupStunTrash : TUNE.coupStunOther,
            );
            this.events.push({ t: 'stun', enemyId: front.id });
          }
        }
        b.combo = 0;
        b.comboT = 0;
        break;
      }
      default:
        break;
    }
    if (this.buffs.spinT <= 0 && this.buffs.meteorT <= 0 && this.buffs.trapT <= 0) this.clearClean();
  }

  private clearClean(): void {
    this.cleanMul = 1;
    this.cleanSkill = null;
  }

  private stackSnap(): StackSnap {
    const primary = this.primaryId;
    let burn = 0;
    let hunt = 0;
    for (const e of this.alive) {
      if (e.burn > burn) burn = e.burn;
      if (e.hunt > hunt) hunt = e.hunt;
    }
    return {
      playstyle: playstyleOf(primary),
      primary,
      cleave: this.buffs.cleaveStacks,
      burn,
      hunt,
      ley: this.buffs.ley,
      combo: this.buffs.combo,
    };
  }

  /** Primary cast the AI would take on this tick (pack of 3, or a boss, in reach). */
  private wantsPrimary(): boolean {
    const primary = this.primaryId;
    if (!primary || !this.canCast(primary)) return false;
    const alive = this.alive;
    if (alive.length === 0) return false;
    const hasBoss = alive.some((e) => e.def.role === 'boss');
    const front = this.frontEnemy();
    const inReach = !!front && front.x <= HERO_X + this.reach;
    return inReach && (alive.length >= 3 || hasBoss);
  }

  private syncClean(wallDt: number): void {
    const id = this.primaryId;
    const ready = !!id && this.canCast(id);
    if (!ready || this.handsOff) {
      this.cleanLeft = 0;
      this.cleanLatched = false;
      return;
    }
    if (!this.cleanLatched) {
      this.cleanLatched = true;
      this.cleanLeft = CLEAN_WINDOW_S;
    }
    if (this.cleanLeft > 0) this.cleanLeft = Math.max(0, this.cleanLeft - wallDt);
  }

  private queueBrace(pending: BracePending): void {
    if (this.handsOff) {
      this.applyBrace(pending, false);
      return;
    }
    if (this.brace) this.braceQueue.push(pending);
    else this.startBrace(pending);
  }

  private startBrace(pending: BracePending): void {
    const e = this.enemies.find((x) => x.id === pending.enemyId);
    if (!e || e.dead || e.hp <= 0) {
      const next = this.braceQueue.shift();
      if (next) this.startBrace(next);
      return;
    }
    e.windup = true;
    this.brace = pending;
  }

  private tickBrace(wallDt: number): void {
    if (!this.brace) return;
    const e = this.enemies.find((x) => x.id === this.brace!.enemyId);
    if (!e || e.dead || e.hp <= 0) {
      this.finishBrace(false);
      return;
    }
    this.brace.left -= wallDt;
    if (this.brace.left <= 0) this.finishBrace(false);
  }

  private finishBrace(tapped: boolean): void {
    const pending = this.brace;
    if (!pending) return;
    this.brace = null;
    const e = this.enemies.find((x) => x.id === pending.enemyId);
    if (e) e.windup = false;
    if (e && !e.dead && e.hp > 0) this.applyBrace(pending, tapped);
    const next = this.braceQueue.shift();
    if (next) this.startBrace(next);
  }

  private applyBrace(pending: BracePending, tapped: boolean): void {
    const e = this.enemies.find((x) => x.id === pending.enemyId);
    if (!e || e.dead || e.hp <= 0) return;
    if (pending.kind === 'adds50') {
      if (tapped) e.phaseHitMul = BRACE_HIT_MUL;
      this.events.push({ t: 'shout', text: tapped ? 'Braced.' : 'Reinforcements!' });
      const full = this.isClanRaid ? 3 : 2;
      this.spawnAdds(bracedAddCount(full, tapped), e.tier, this.isClanRaid ? 1.1 : 0.8, -0.03);
    } else if (pending.kind === 'spike75') {
      e.atk *= spikeAtkMul(1.12, tapped);
      this.events.push({ t: 'shout', text: tapped ? 'Braced.' : 'The Hungering stirs…' });
    } else {
      e.atk *= spikeAtkMul(1.18, tapped);
      this.events.push({ t: 'shout', text: tapped ? 'Braced.' : 'Final hunger!' });
      this.spawnAdds(bracedAddCount(2, tapped), e.tier + 0.4, 1.25, 0);
    }
    if (tapped) this.events.push({ t: 'brace' });
  }

  private spawnAdds(count: number, tier: number, hpMul: number, xShift: number): void {
    const alive = this.alive.length;
    for (let i = 0; i < count; i++) {
      const id = this.rng.pick(this.run.trash);
      this.spawnEnemy(id, tier, ENEMY_APPROACH_SPAWN_X + xShift + (alive + i) * 0.07, hpMul);
    }
  }

  /** After a defeat with lives left: restart the current node at full health. */
  revive(): void {
    // Salve (and today's default): full HP. Banner haste is re-applied below.
    this.hero.hp = this.hero.maxHp;
    this.hero.energy = this.hero.maxEnergy * 0.5;
    this.buffs = freshBuffs();
    this.buffs.shadowCharges = 1 + (this.heroInput.effects.shadowstepCharges ?? 0);
    this.applyStageRiteBuffs();
    this.cds = {};
    this.enemies = [];
    this.brace = null;
    this.braceQueue = [];
    this.cleanLeft = 0;
    this.cleanLatched = false;
    this.clearFocus();
    this.clearClean();
    this.setState('walk');
    this.stateT = this.run.walkTime - 0.8;
  }

  get progressPct(): number {
    const total = this.run.nodes.length;
    if (this.state === 'cleared') return 100;
    return Math.round((this.nodeIndex / total) * 100);
  }
}
