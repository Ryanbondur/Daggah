/**
 * Shared combat energy economy (adventure Battle + clan/4v4 simulatePvp).
 * Tuned so ultimates land more often without spam-ulters dominating.
 */
/** Passive energy per second before gear `energyRegen` / set %. Was 8. */
export const ENERGY_PASSIVE_PER_S = 9.5;

/** Energy gained on a basic auto-attack hit. Was 3 (adventure only). */
export const ENERGY_ON_BASIC = 4;

/**
 * Energy gained when a skill connects (adventure AoE casts; 4v4 skill casts).
 * Was 3 on adventure AoE only.
 */
export const ENERGY_ON_SKILL = 4;

/** Energy gained when the hero takes a hit (adventure only). Unchanged. */
export const ENERGY_ON_HIT_TAKEN = 2;
