import { formatStat, setCounts, type Gear, type HeroTotals } from '../data/gear';
import { STAT_HINT, type StatKey } from '../data/types';
import { escapeHtml } from './escape';
import { fmt } from './context';

const PRIMARY: StatKey[] = ['atk', 'def', 'hp', 'energyRegen'];

/**
 * Compact plaque labels: clear for MMO / LoL players, short enough for 667-wide
 * landscape. Full names live on the Hero sheet via STAT_LABEL.
 */
/** Compact plaque: short but LoL/MMO-familiar. Full names on Hero sheet + tips. */
const PANEL_LABEL: Record<StatKey, string> = {
  atk: 'Attack',
  def: 'Defense',
  hp: 'Health',
  critRate: 'Crit',
  critDmg: 'Crit Dmg',
  skillPower: 'AP',
  haste: 'Atk Speed',
  energyRegen: 'Energy',
};

const POWER_HINT = 'Combat Power summary from your Attack, Defense, Health, and secondary stats.';
const SET_HINT = 'Highest set pieces equipped. Bonuses unlock at 2, 4, and 6.';
const CDR_HINT = 'Cooldown Reduction shortens skill cooldowns.';

type SecRow =
  | { kind: 'stat'; key: StatKey }
  | { kind: 'cdr' }
  | { kind: 'set' };

/** Ranked for MMO / LoL players. No invented armor pen; lifesteal is cape-only, not listed. */
const SECONDARY: SecRow[] = [
  { kind: 'stat', key: 'critRate' },
  { kind: 'stat', key: 'critDmg' },
  { kind: 'stat', key: 'haste' },
  { kind: 'cdr' },
  { kind: 'stat', key: 'skillPower' },
  { kind: 'set' },
];

function tipAttr(text: string): string {
  return `data-action="stat-tip" data-tip="${escapeHtml(text)}" role="button" tabindex="0"`;
}

function cell(opts: {
  className: string;
  label: string;
  value: string;
  tip: string;
}): string {
  return `<button type="button" class="${opts.className}" ${tipAttr(opts.tip)} aria-label="${escapeHtml(opts.label)}: ${escapeHtml(opts.value)}. ${escapeHtml(opts.tip)}"><span class="gcr-k">${escapeHtml(opts.label)}</span><b class="gcr-v">${escapeHtml(opts.value)}</b></button>`;
}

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
  /** Camp plaque: Combat Power only. Full stats stay on the Hero sheet. */
  compact?: boolean;
}

/**
 * Gear-tab combat readout from {@link computeHero}.
 * Camp uses `{ compact: true }` and shows Combat Power only.
 * The full primary + secondary grid stays available for tests and the Hero sheet.
 */
export function gearCombatReadoutHtml(totals: HeroTotals, opts: GearCombatReadoutOpts = {}): string {
  const power = cell({
    className: 'gcr-power',
    label: 'Combat Power',
    value: fmt(totals.cp),
    tip: POWER_HINT,
  });
  if (opts.compact) {
    return `<div class="gear-combat-readout compact" role="group" aria-label="Combat Power">
    ${power}
  </div>`;
  }

  const primary = PRIMARY.map((key) =>
    cell({
      className: 'gcr-stat',
      label: PANEL_LABEL[key],
      value: compactStat(key, totals.stats[key]),
      tip: STAT_HINT[key],
    }),
  ).join('');

  const setPieces = bestSetPieceCount(opts.gear ?? {});
  const cdr = totals.effects.globalCdPct;
  const secondary = SECONDARY.map((row) => {
    if (row.kind === 'stat') {
      return cell({
        className: 'gcr-sec',
        label: PANEL_LABEL[row.key],
        value: compactStat(row.key, totals.stats[row.key]),
        tip: STAT_HINT[row.key],
      });
    }
    if (row.kind === 'cdr') {
      return cell({
        className: 'gcr-sec',
        label: 'CDR',
        value: pctLabel(cdr),
        tip: CDR_HINT,
      });
    }
    return cell({
      className: 'gcr-sec',
      label: 'Set',
      value: `${setPieces}/6`,
      tip: SET_HINT,
    });
  }).join('');

  return `<div class="gear-combat-readout" role="group" aria-label="Combat power and key stats">
    ${power}
    <div class="gcr-stats">${primary}</div>
    <div class="gcr-secondary">${secondary}</div>
  </div>`;
}
