import { BAR_SIZE, SKILL_BY_ID } from '../data/skills';
import type { SkillId } from '../data/types';
import type { Battle } from '../game/combat';
import { skillIcon } from './assets';
import { escapeHtml } from './escape';
import { iconFallbackUri, safeImg } from './safeImage';

/**
 * Stable key for the skill bar shell (loadout + primary only).
 * Must NOT include cooldown / ready / clean — those patch in place.
 */
export function castSkillBarStructureKey(
  loadout: readonly SkillId[],
  primary: SkillId | null,
): string {
  return `${loadout.join(',')}|${primary ?? ''}`;
}

/** @deprecated Prefer {@link castSkillBarStructureKey}; kept for call-site clarity in tests. */
export function castSkillBarKey(
  loadout: readonly SkillId[],
  _battle: Battle | null,
  primary: SkillId | null,
  _cleaning: boolean,
): string {
  return castSkillBarStructureKey(loadout, primary);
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

export interface PatchCastSkillBarResult {
  /** True only when the bar shell was rebuilt (loadout/primary change or empty). */
  replaced: boolean;
}

/**
 * Keep skill button nodes stable across combat ticks.
 * Rebuilds only when the equipped set / primary changes; otherwise patches
 * `--cd` and ready/disabled/clean classes in place (no img recreation).
 */
export function patchCastSkillBar(
  root: HTMLElement,
  loadout: readonly SkillId[],
  battle: Battle,
  primary: SkillId | null,
  cleaning: boolean,
): PatchCastSkillBarResult {
  const structure = castSkillBarStructureKey(loadout, primary);
  if (root.dataset.structure !== structure || root.childElementCount === 0) {
    root.innerHTML = castSkillBarHtml(loadout, battle, primary, cleaning);
    root.dataset.structure = structure;
    return { replaced: true };
  }

  const children = root.children;
  for (let i = 0; i < BAR_SIZE; i++) {
    const id = loadout[i];
    const el = children[i] as HTMLElement | undefined;
    if (!el || !id) continue;
    const def = SKILL_BY_ID[id];
    if (!def || def.passive) continue;

    const cd = battle.cdFraction(id);
    const can = battle.canCast(id);
    const isPrimary = primary === id;
    const clean = !!(cleaning && isPrimary);

    const cdPct = `${cd * 100}%`;
    if (el.style.getPropertyValue('--cd') !== cdPct) {
      el.style.setProperty('--cd', cdPct);
    }
    // classList.toggle with the same boolean does not restart CSS animations.
    el.classList.toggle('ready', can);
    el.classList.toggle('disabled', !can);
    el.classList.toggle('clean', clean);
    el.classList.toggle('primary', isPrimary);
  }
  return { replaced: false };
}

/** Clear the bar and forget its structure key (fight ended). */
export function clearCastSkillBar(root: HTMLElement): void {
  if (root.childElementCount === 0 && !root.dataset.structure) return;
  root.innerHTML = '';
  delete root.dataset.structure;
}

/** Fallback src when a skill icon fails — exported for tests. */
export function castSkillFallback(): string {
  return iconFallbackUri();
}
