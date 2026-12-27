export type TutorialStepId = 'camp' | 'battle' | 'skills' | 'gear' | 'adventure' | 'clan';

/** What the gold ring sits on. The line does not name the control. */
export type TutorialTarget = 'camp' | 'battle' | 'skill' | 'arsenal' | 'adventure' | 'clan';

export type TutorialHomeTab = 'camp' | 'skill' | 'adventure' | 'clan';

export interface TutorialStep {
  id: TutorialStepId;
  /** One line. The ring does the pointing. */
  line: string;
  target: TutorialTarget;
}

/**
 * First-run coach. Camp, Battle, Skills, Gear, Adventure, Clan.
 * Skip is always available. Doing the step's action also advances.
 */
export const TUTORIAL_STEPS: TutorialStep[] = [
  { id: 'camp', line: 'Your steel is at camp.', target: 'camp' },
  { id: 'battle', line: 'Hit Battle, then tap skills.', target: 'battle' },
  { id: 'skills', line: 'Four marks. Tap them in a fight.', target: 'skill' },
  { id: 'gear', line: 'The anvil keeps your kits.', target: 'arsenal' },
  { id: 'adventure', line: 'Ember Hollow. Act 1.', target: 'adventure' },
  { id: 'clan', line: 'Banners outlast thirty days.', target: 'clan' },
];

export interface TutorialState {
  /** Current step index (0..length). Equals length when finished this run. */
  step: number;
  /** True after the player finishes or skips (survives season reset). */
  everCompleted: boolean;
  /** Player skipped. */
  skipped: boolean;
}

export function defaultTutorial(): TutorialState {
  return { step: 0, everCompleted: false, skipped: false };
}

export function tutorialActive(t: TutorialState): boolean {
  if (t.skipped) return false;
  if (t.everCompleted && t.step >= TUTORIAL_STEPS.length) return false;
  return t.step < TUTORIAL_STEPS.length;
}

export function currentTutorialStep(t: TutorialState): TutorialStep | null {
  if (!tutorialActive(t)) return null;
  return TUTORIAL_STEPS[t.step] ?? null;
}

/** Screen the step shows once, when it starts. Later tab changes are the player's. */
export function tutorialHomeTab(step: TutorialStep): TutorialHomeTab {
  if (step.target === 'skill') return 'skill';
  if (step.target === 'adventure') return 'adventure';
  if (step.target === 'clan') return 'clan';
  return 'camp';
}

export function tutorialTargetSelector(target: TutorialTarget): string {
  switch (target) {
    case 'camp':
      return '.nav-btn[data-tab="camp"]';
    case 'battle':
      return '#battle-btn';
    case 'skill':
      return '.nav-btn[data-tab="skill"]';
    case 'arsenal':
      return '[data-action="gear-hub"], [data-action="gear-loadouts"]';
    case 'adventure':
      return '.nav-btn[data-tab="adventure"]';
    case 'clan':
      return '.nav-btn[data-tab="clan"]';
  }
}
