/** Camp prep for the next stage push only. Dungeons and 4v4 ignore rites. */

export type CampRiteId = 'whetstone' | 'banner' | 'salve';

export const CAMP_RITE_IDS: CampRiteId[] = ['whetstone', 'banner', 'salve'];

export const CAMP_RITE_LABEL: Record<CampRiteId, string> = {
  whetstone: 'Whetstone',
  banner: 'Banner',
  salve: 'Salve',
};

/** Default stage start Energy (fraction of max). */
export const RITE_BASE_ENERGY = 0.5;
/** Whetstone: start the stage at 75% Energy. */
export const RITE_WHETSTONE_ENERGY = 0.75;
/** Banner: +8% haste for that stage (off the CP sheet). */
export const RITE_BANNER_HASTE = 0.08;

export function isCampRiteId(v: unknown): v is CampRiteId {
  return v === 'whetstone' || v === 'banner' || v === 'salve';
}

/** Salve matches today's stage start (50% Energy, full HP on revive). */
export function normalizeCampRite(v: unknown): CampRiteId {
  return isCampRiteId(v) ? v : 'salve';
}

/** Stage start Energy for the lit rite. Dungeons keep their own full Energy. */
export function riteStartEnergy(rite: CampRiteId): number {
  return rite === 'whetstone' ? RITE_WHETSTONE_ENERGY : RITE_BASE_ENERGY;
}
