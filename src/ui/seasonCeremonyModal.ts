import { CLASS_PLAYSTYLES } from '../data/skills';
import type { SeasonArchive, SeasonBoardSnap } from '../game/seasonCeremony';
import { milestoneTitleNames } from '../game/seasonCeremony';
import type { UIContext } from './context';
import { fmt } from './context';
import { escapeHtml } from './escape';

function row(label: string, value: string): string {
  return `<div class="row"><span>${escapeHtml(label)}</span><b>${value}</b></div>`;
}

function topRow(snap: SeasonBoardSnap): string {
  const ai = snap.isAi ? ' <span class="ai-pill">AI</span>' : '';
  const name = `${escapeHtml(snap.name)}${ai}`;
  return row(`#${snap.rank}`, `${name} · ${fmt(snap.wins)}W`);
}

export function hallOfFameHtml(entries: readonly SeasonArchive[]): string {
  if (!entries.length) return '';
  const blocks = entries
    .map((entry) => {
      const rows = entry.top3.length
        ? entry.top3.map(topRow).join('')
        : row('Top 3', '—');
      return `<div class="hof-season">Season ${entry.seasonId}</div><div class="hof-list">${rows}</div>`;
    })
    .join('');
  return `<h3>Hall of fame</h3>${blocks}`;
}

export function seasonCeremonyBodyHtml(pending: SeasonArchive, hall: readonly SeasonArchive[]): string {
  const you = pending.personal;
  const titles = you.titlesEarned.length ? escapeHtml(you.titlesEarned.join(' · ')) : '—';
  const clan = pending.clan;
  const clanBlock = clan
    ? `${row('Name', escapeHtml(clan.name))}
      ${row('Rank', clan.rank ? `#${clan.rank}` : '—')}
      ${row('Record', `${fmt(clan.wins)}W / ${fmt(clan.losses)}L`)}
      ${row('Tokens', fmt(clan.tokens))}
      ${row('Members', fmt(clan.members))}
      ${row('Crest', clan.crest ? 'Clanforged' : '—')}`
    : row('Clan', '—');
  return `<h3>You</h3>
    ${row('Level', fmt(you.level))}
    ${row('Days', fmt(you.loginDays))}
    ${row('Stages', fmt(you.stagesCleared))}
    ${row('Record', `${fmt(you.clanWins)}W / ${fmt(you.clanLosses)}L`)}
    ${row('Dungeons', fmt(you.dungeonClears))}
    ${row('Marks', fmt(you.marksEarned))}
    ${row('Total', fmt(you.marksTotal))}
    ${row('Titles', titles)}
    <h3>Clan</h3>
    ${clanBlock}
    ${hallOfFameHtml(hall)}`;
}

export function seasonTitleLabel(ids: readonly string[]): string {
  const names = milestoneTitleNames(ids);
  return names.length ? names.join(' · ') : '—';
}

export function showSeasonCeremony(ctx: UIContext): void {
  const pending = ctx.game.pendingSeasonCeremony();
  if (!pending) return;
  const hall = ctx.game.seasonLegacy.hallOfFame;
  const el = ctx.openModal(
    `<div class="sheet season-end">
      <h2>Season ${pending.seasonId}</h2>
      <div class="body">${seasonCeremonyBodyHtml(pending, hall)}</div>
      <div class="btns"><button type="button" class="btn gold" data-action="ceremony-continue">Continue</button></div>
    </div>`,
    {
      onDismiss: () => finish(ctx),
    },
  );
  el.addEventListener('click', (ev) => {
    const t = (ev.target as HTMLElement).closest('[data-action="ceremony-continue"]');
    if (!t) return;
    finish(ctx);
  });
}

function finish(ctx: UIContext): void {
  const g = ctx.game;
  g.dismissSeasonCeremony();
  ctx.closeModal();
  if (!g.save.classPicked) {
    ctx.skillStyle = CLASS_PLAYSTYLES[g.save.heroClass][0];
    ctx.showClassPick();
  }
}
