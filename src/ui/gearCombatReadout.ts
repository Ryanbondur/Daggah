import { formatStat, type HeroTotals } from '../data/gear';
import type { StatKey } from '../data/types';
import { fmt } from './context';

const PRIMARY: { key: StatKey; label: string; title: string }[] = [
  { key: 'atk', label: 'ATK', title: 'Attack' },
  { key: 'def', label: 'DEF', title: 'Defense' },
  { key: 'hp', label: 'HP', title: 'Hit Points' },
  { key: 'energyRegen', label: 'EN', title: 'Energy Regen' },
];

function compactStat(key: StatKey, value: number): string {
  return formatStat(key, Math.round(value * 10) / 10);
}

/**
 * Compact Gear-tab combat readout: CP + primary combat stats from {@link computeHero}.
 * Display-only — fills the parchment hole left of the round utility buttons.
 */
export function gearCombatReadoutHtml(totals: HeroTotals): string {
  const stats = PRIMARY.map(
    ({ key, label, title }) =>
      `<span class="gcr-stat" title="${title}"><span class="gcr-k">${label}</span><b class="gcr-v">${compactStat(key, totals.stats[key])}</b></span>`,
  ).join('');
  return `<div class="gear-combat-readout" role="group" aria-label="Combat power and key stats">
    <div class="gcr-power" title="Combat Power"><span class="gcr-k">CP</span><b class="gcr-v">${fmt(totals.cp)}</b></div>
    <div class="gcr-stats">${stats}</div>
  </div>`;
}
