/**
 * In-fight Camp pane: equipped skills replace the gear grid.
 * Cooldown / ready patch in place so combat ticks do not rebuild buttons.
 */

import { BAR_SIZE, SKILL_BY_ID, defaultPrimary, isUnlocked } from '../data/skills';
import type { SkillId } from '../data/types';
import type { Battle } from '../game/combat';
import { skillIcon } from './assets';
import type { UIContext } from './context';
import { escapeHtml } from './escape';
import { safeImg } from './safeImage';
import { ICON } from './svg';

function autoButtonInner(autoLocked: boolean): string {
  return autoLocked ? `<span class="auto-lock">${ICON.lock}</span>AUTO` : 'AUTO';
}

export function battleSkillsStructureKey(
  loadout: readonly SkillId[],
  primary: SkillId | null,
): string {
  return `${loadout.join(',')}|${primary ?? ''}`;
}

function lockedSlotHtml(index: number): string {
  return (
    `<span class="cast-skill empty locked" aria-label="Locked skill slot ${index + 1}" title="Locked">` +
    `<span class="lk">${ICON.lock}</span>` +
    `</span>`
  );
}

/** Skills the player can cast, with locked empty / gated slots. */
export function battleSkillsHtml(
  loadout: readonly SkillId[],
  battle: Battle | null,
  primary: SkillId | null,
  cleaning: boolean,
  level: number,
): string {
  const slots: string[] = [];
  for (let i = 0; i < BAR_SIZE; i++) {
    const id = loadout[i];
    if (!id || !isUnlocked(id, level) || !SKILL_BY_ID[id]) {
      slots.push(lockedSlotHtml(i));
      continue;
    }
    const def = SKILL_BY_ID[id]!;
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
    const action = passive ? '' : ` type="button" data-action="cast-skill" data-id="${id}"`;
    const tag = passive ? 'span' : 'button';
    slots.push(
      `<${tag} class="${classes}"${action} aria-label="${label}" title="${label}" style="--cd:${cdPct}">` +
        `${safeImg(skillIcon(id), { alt: def.name, fallback: 'crest', width: 64, height: 64 })}` +
        `<i class="cast-cd" aria-hidden="true"></i>` +
        `</${tag}>`,
    );
  }
  return slots.join('');
}

export function renderBattleSkillsPanel(ctx: UIContext): string {
  const g = ctx.game;
  const loadout = g.heroInput().loadout;
  const primary =
    g.save.primary && loadout.includes(g.save.primary) ? g.save.primary : defaultPrimary(loadout);
  const battle = g.battle;
  const cleaning = !!(battle && battle.cleanSecondsLeft > 0 && !battle.bracing);
  const autoLocked = !g.autoCastUnlocked;
  const autoOn = g.autoCast;
  const autoLabel = autoLocked ? 'AUTO locked' : autoOn ? 'AUTO on' : 'AUTO off';
  const speedLocked = g.clanFightSpeedLocked;
  const speedLabel = speedLocked ? 'Clan 4v4 locked to 1x' : `Battle speed ${g.speed}x`;
  return `<div class="pane-inner battle-skills-pane">
    <div class="tab-title">Skills in use</div>
    <div class="battle-skills" id="battle-skills" data-structure="${battleSkillsStructureKey(loadout, primary)}" aria-label="Skills in use">
      ${battleSkillsHtml(loadout, battle, primary, cleaning, g.save.level)}
    </div>
    <div class="battle-skills-controls">
      <button type="button" class="battle-speed${speedLocked ? ' locked' : ''}" data-action="speed" aria-label="${escapeHtml(speedLabel)}" title="${escapeHtml(speedLabel)}" aria-disabled="${speedLocked ? 'true' : 'false'}">${g.speed}x</button>
      <button type="button" class="battle-auto${autoLocked ? ' locked' : autoOn ? ' on' : ' off'}" data-action="toggle-auto" aria-label="${autoLabel}" title="${autoLabel}" aria-disabled="${autoLocked ? 'true' : 'false'}" ${autoLocked ? 'disabled' : ''}>${autoButtonInner(autoLocked)}</button>
    </div>
  </div>`;
}

export function patchBattleSkillsPanel(
  root: HTMLElement,
  loadout: readonly SkillId[],
  battle: Battle,
  primary: SkillId | null,
  cleaning: boolean,
  level: number,
): void {
  const structure = battleSkillsStructureKey(loadout, primary);
  if (root.dataset.structure !== structure || root.childElementCount === 0) {
    root.innerHTML = battleSkillsHtml(loadout, battle, primary, cleaning, level);
    root.dataset.structure = structure;
    return;
  }
  const children = root.children;
  for (let i = 0; i < BAR_SIZE; i++) {
    const id = loadout[i];
    const el = children[i] as HTMLElement | undefined;
    if (!el || !id || !isUnlocked(id, level)) continue;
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
    el.classList.toggle('ready', can);
    el.classList.toggle('disabled', !can);
    el.classList.toggle('clean', clean);
    el.classList.toggle('primary', isPrimary);
  }
}

export function patchBattleSkillsControls(
  pane: HTMLElement,
  opts: {
    speed: number;
    speedLocked: boolean;
    autoOn: boolean;
    autoLocked: boolean;
  },
): void {
  const speedBtn = pane.querySelector('.battle-speed');
  if (speedBtn instanceof HTMLElement) {
    const text = `${opts.speed}x`;
    if (speedBtn.textContent !== text) speedBtn.textContent = text;
    speedBtn.classList.toggle('locked', opts.speedLocked);
    const speedLabel = opts.speedLocked ? 'Clan 4v4 locked to 1x' : `Battle speed ${opts.speed}x`;
    if (speedBtn.getAttribute('aria-label') !== speedLabel) {
      speedBtn.setAttribute('aria-label', speedLabel);
      speedBtn.title = speedLabel;
    }
    speedBtn.setAttribute('aria-disabled', opts.speedLocked ? 'true' : 'false');
  }
  const autoBtn = pane.querySelector('.battle-auto');
  if (autoBtn instanceof HTMLButtonElement) {
    autoBtn.classList.toggle('on', opts.autoOn && !opts.autoLocked);
    autoBtn.classList.toggle('off', !opts.autoOn && !opts.autoLocked);
    autoBtn.classList.toggle('locked', opts.autoLocked);
    autoBtn.disabled = opts.autoLocked;
    autoBtn.setAttribute('aria-disabled', opts.autoLocked ? 'true' : 'false');
    const autoLabel = opts.autoLocked ? 'AUTO locked' : opts.autoOn ? 'AUTO on' : 'AUTO off';
    if (autoBtn.getAttribute('aria-label') !== autoLabel) {
      autoBtn.setAttribute('aria-label', autoLabel);
      autoBtn.title = autoLabel;
    }
    const inner = autoButtonInner(opts.autoLocked);
    if (autoBtn.innerHTML !== inner) autoBtn.innerHTML = inner;
  }
}
