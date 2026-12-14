import { formatStat, setCounts, type Gear, type HeroTotals } from '../data/gear';
import type { StatKey } from '../data/types';
import { fmt } from './context';

const PRIMARY: { key: StatKey; label: string; title: string }[] = [
  { key: 'atk', label: 'ATK', title: 'Attack' },
  { key: 'def', label: 'DEF', title: 'Defense' },
  { key: 'hp', label: 'HP', title: 'Hit Points' },
  { key: 'energyRegen', label: 'EN', title: 'Energy Regen' },
];

/** Ranked by combat usefulness: crit → haste → skill → set progress → CDR. */
const SECONDARY_STAT: {
  key: StatKey;
  label: string;
  title: string;
}[] = [
  { key: 'critRate', label: 'CRT', title: 'Crit Rate' },
  { key: 'critDmg', label: 'CDMG', title: 'Crit Damage' },
  { key: 'haste', label: 'HST', title: 'Haste' },
  { key: 'skillPower', label: 'SKL', title: 'Skill Power' },
];

function compactStat(key: StatKey, value: number): string {
  return formatStat(key, Math.round(value * 10) / 10);
}

function pctLabel(value: number): string {
  const v = Math.round(value * 10) / 10;
  return Number.isInteger(v) ? `${v}%` : `${v.toFixed(1)}%`;
}

/** Highest equipped set piece count (0 when none). Capes are not set pieces. */
export function bestSetPieceCount(gear: Gear): number {
  const counts = setCounts(gear);
  let best = 0;
  for (const n of Object.values(counts)) {
    if ((n ?? 0) > best) best = n ?? 0;
  }
  return best;
}

export interface GearCombatReadoutOpts {
  /** Equipped gear; used for set-piece count. Defaults to empty. */
  gear?: Gear;
}

/**
 * Compact Gear-tab combat readout: CP + primary combat stats + secondary grid
 * from {@link computeHero}. Display-only — fills the parchment hole left of the
 * round utility buttons.
 */
export function gearCombatReadoutHtml(totals: HeroTotals, opts: GearCombatReadoutOpts = {}): string {
  const primary = PRIMARY.map(
    ({ key, label, title }) =>
      `<span class="gcr-stat" title="${title}"><span class="gcr-k">${label}</span><b class="gcr-v">${compactStat(key, totals.stats[key])}</b></span>`,
  ).join('');

  const secondaryStats = SECONDARY_STAT.map(
    ({ key, label, title }) =>
      `<span class="gcr-sec" title="${title}"><span class="gcr-k">${label}</span><b class="gcr-v">${compactStat(key, totals.stats[key])}</b></span>`,
  ).join('');

  const setPieces = bestSetPieceCount(opts.gear ?? {});
  const cdr = totals.effects.globalCdPct;
  const derived = [
    `<span class="gcr-sec" title="Best set pieces"><span class="gcr-k">SET</span><b class="gcr-v">${setPieces}/6</b></span>`,
    `<span class="gcr-sec" title="Cooldown reduction"><span class="gcr-k">CDR</span><b class="gcr-v">${pctLabel(cdr)}</b></span>`,
  ].join('');

  return `<div class="gear-combat-readout" role="group" aria-label="Combat power and key stats">
    <div class="gcr-power" title="Combat Power"><span class="gcr-k">CP</span><b class="gcr-v">${fmt(totals.cp)}</b></div>
    <div class="gcr-stats">${primary}</div>
    <div class="gcr-secondary">${secondaryStats}${derived}</div>
  </div>`;
}
