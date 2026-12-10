import { TUTORIAL_STEPS, type TutorialStep } from '../data/tutorial';
import { escapeHtml } from './escape';

/** Stone plaque: one line, skip, progress dots. No parchment essay. */
export function tutorialCoachHtml(step: TutorialStep, index: number): string {
  const dots = TUTORIAL_STEPS.map((_, i) => {
    const cls = i === index ? ' on' : i < index ? ' done' : '';
    return `<i class="tut-dot${cls}"></i>`;
  }).join('');
  return `<div id="tut-coach" class="tut-coach" data-tut-step="${step.id}" role="region" aria-label="Tutorial">
    <div class="tut-row">
      <button type="button" class="tut-line" data-action="tut-go"><span>${escapeHtml(step.line)}</span><i class="tut-next" aria-hidden="true"></i></button>
      <button type="button" class="tut-skip" data-action="tut-skip">Skip</button>
    </div>
    <div class="tut-dots" aria-hidden="true">${dots}</div>
  </div>`;
}
