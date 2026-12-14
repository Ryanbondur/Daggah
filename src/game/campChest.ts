import { goldFromKill } from './shop';

/** Max idle fill while at camp. */
export const CAMP_CHEST_CAP_MS = 8 * 60 * 60 * 1000;
/** Ignore tiny blips when accruing. */
export const CAMP_CHEST_MIN_MS = 1500;
/**
 * Fraction of estimated stage gold/hour paid by the chest.
 * Kept under an active stage's gold for the same wall time.
 */
export const CAMP_CHEST_GOLD_FRAC = 0.35;

export interface CampChestState {
  /** Accrued wall ms toward the cap (0..CAMP_CHEST_CAP_MS). */
  campChestMs: number;
  /** Last wall time accrual was applied. */
  campChestAt: number;
}

/** Rough gold from one stage clear at the player's current frontier. */
export function estimateStageGold(stageIndex: number): number {
  const tier = Math.max(0, stageIndex);
  // STAGE_NODES: trash×3 + elite + boss (camp pays 0).
  const trash = 3 * 4 * goldFromKill(tier, 'trash'); // ~4 trash per pack
  const elite = goldFromKill(tier, 'elite') + 2 * goldFromKill(tier, 'trash');
  const boss = goldFromKill(tier, 'boss');
  return trash + elite + boss;
}

/** Assumed wall minutes for one stage at 1x (keeps chest under stage gold/time). */
export const STAGE_GOLD_MINUTES = 2.5;

export function campChestGoldPerMs(stageIndex: number): number {
  const stageGold = estimateStageGold(stageIndex);
  const stageMs = STAGE_GOLD_MINUTES * 60 * 1000;
  return (stageGold / stageMs) * CAMP_CHEST_GOLD_FRAC;
}

export function campChestGoldForMs(ms: number, stageIndex: number): number {
  const capped = Math.max(0, Math.min(CAMP_CHEST_CAP_MS, ms));
  return Math.max(0, Math.floor(capped * campChestGoldPerMs(stageIndex)));
}

/** Accrue idle ms while at camp. Caps at 8 hours. */
export function accrueCampChest(state: CampChestState, elapsedMs: number, now = Date.now()): CampChestState {
  const apply = Math.max(0, elapsedMs);
  if (apply < CAMP_CHEST_MIN_MS) return state;
  const next = Math.min(CAMP_CHEST_CAP_MS, state.campChestMs + apply);
  return { campChestMs: next, campChestAt: now };
}

export function claimCampChestGold(state: CampChestState, stageIndex: number): {
  gold: number;
  state: CampChestState;
} {
  const gold = campChestGoldForMs(state.campChestMs, stageIndex);
  return {
    gold,
    state: { campChestMs: 0, campChestAt: Date.now() },
  };
}

export function campChestFillPct(ms: number): number {
  return Math.max(0, Math.min(1, ms / CAMP_CHEST_CAP_MS));
}
