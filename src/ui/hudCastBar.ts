import { BAR_SIZE, SKILL_BY_ID } from '../data/skills';
import type { SkillId } from '../data/types';
import type { Battle } from '../game/combat';
import { skillIcon } from './assets';
import { escapeHtml } from './escape';
import { iconFallbackUri, safeImg } from './safeImage';

/** Snapshot used to skip redundant DOM rewrites for the in-fight skill bar. */
export function castSkillBarKey(
  loadout: readonly SkillId[],
  battle: Battle | null,
  primary: SkillId | null,
  cleaning: boolean,
): string {
  if (!battle) return `idle|${loadout.join(',')}`;
  const parts = loadout.map((id) => {
    const def = SKILL_BY_ID[id];
    if (!def || def.passive) return `${id}:pas`;
    const cd = Math.round(battle.cdFraction(id) * 100);
    const ready = battle.canCast(id) ? 1 : 0;
    const clean = cleaning && id === primary ? 1 : 0;
    return `${id}:${cd}:${ready}:${clean}`;
  });
  return `${battle.state}|${parts.join('|')}`;
}

/** Equipped skills as tappable cast buttons (cooldown sweep + ready/clean states). */
export function castSkillBarHtml(
  loadout: readonly SkillId[],
  battle: Battle | null,
  primary: SkillId | null,
  cleaning: boolean,
): string {
  const slots: string[] = [];
  for (let i = 0; i < BAR_SIZE; i++) {
    const id = loadout[i];
    if (!id) {
      slots.push(`<span class="cast-skill empty" aria-hidden="true"></span>`);
      continue;
    }
    const def = SKILL_BY_ID[id];
    if (!def) {
      slots.push(`<span class="cast-skill empty" aria-hidden="true"></span>`);
      continue;
    }
    const passive = !!def.passive;
    const cd = battle && !passive ? battle.cdFraction(id) : 0;
    const can = battle ? battle.canCast(id) : false;
    const isPrimary = primary === id;
    const clean = !!(cleaning && isPrimary && !passive);
    const classes = [
      'cast-skill',
      `ps-${def.playstyle}`,
      def.ultimate ? 'ult' : '',
      passive ? 'pas' : '',
      can ? 'ready' : '',
      clean ? 'clean' : '',
      !passive && battle && !can ? 'disabled' : '',
      isPrimary ? 'primary' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const label = escapeHtml(def.name);
    const cdPct = `${cd * 100}%`;
    const action = passive
      ? ''
      : ` type="button" data-action="cast-skill" data-id="${id}"`;
    const tag = passive ? 'span' : 'button';
    slots.push(
      `<${tag} class="${classes}"${action} aria-label="${label}" title="${label}" style="--cd:${cdPct}">` +
        `${safeImg(skillIcon(id), { alt: def.name, fallback: 'crest', width: 64, height: 64 })}` +
        `<i class="cast-cd" aria-hidden="true"></i>` +
        `</${tag}>`,
    );
  }
  while (slots.length < BAR_SIZE) {
    slots.push(`<span class="cast-skill empty" aria-hidden="true"></span>`);
  }
  return slots.join('');
}

/** Fallback src when a skill icon fails — exported for tests. */
export function castSkillFallback(): string {
  return iconFallbackUri();
}
