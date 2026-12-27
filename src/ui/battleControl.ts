/**
 * Center battle / AUTO control: stable event binding so HUD patches cannot
 * swallow taps between pointerdown and click (esp. touch / iOS).
 */

export type BattleControlKind =
  | 'start'
  | 'toggle-auto'
  | 'auto-locked'
  | 'brace'
  | 'pvp-skip'
  | 'pvp-locked';

export interface BattleControlState {
  mode: 'pvp' | 'battle' | 'idle';
  bracing: boolean;
  canSkipPvp: boolean;
  /** Early-stage lock: AUTO cannot be turned on. */
  autoLocked?: boolean;
}

/** Decide what a tap on the center battle control should do. */
export function battleControlKind(state: BattleControlState): BattleControlKind {
  if (state.mode === 'pvp') return state.canSkipPvp ? 'pvp-skip' : 'pvp-locked';
  if (state.mode === 'battle') {
    if (state.bracing) return 'brace';
    if (state.autoLocked) return 'auto-locked';
    return 'toggle-auto';
  }
  return 'start';
}

export interface BindBattleControlOpts {
  /** Root that is never rebuilt per combat tick (e.g. #frame or #nav). */
  host: Element;
  /** Resolve whether the event target is the battle control. */
  isBattleTarget(target: EventTarget | null): boolean;
  /** Run the control action once. */
  activate(): void;
}

export interface BoundBattleControl {
  disconnect(): void;
}

/**
 * Fire on pointerup (primary button / touch / pen). Suppress the following
 * synthetic click so we never double-toggle. Falls back to click when the
 * environment does not emit pointer events (rare / old).
 */
export function bindBattleControl(opts: BindBattleControlOpts): BoundBattleControl {
  const { host, isBattleTarget, activate } = opts;
  let suppressClick = false;
  let pointerDownOnBattle = false;

  const onPointerDown = (ev: Event) => {
    const e = ev as PointerEvent;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pointerDownOnBattle = isBattleTarget(e.target);
  };

  const onPointerUp = (ev: Event) => {
    const e = ev as PointerEvent;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const onBattle = isBattleTarget(e.target);
    const armed = pointerDownOnBattle && onBattle;
    pointerDownOnBattle = false;
    if (!armed) return;
    suppressClick = true;
    activate();
  };

  const onPointerCancel = () => {
    pointerDownOnBattle = false;
  };

  const onClick = (ev: Event) => {
    if (!isBattleTarget(ev.target)) return;
    if (suppressClick) {
      suppressClick = false;
      ev.preventDefault();
      ev.stopPropagation();
      return;
    }
    // Fallback when pointerup did not run (non-PointerEvent environments).
    activate();
    ev.stopPropagation();
  };

  host.addEventListener('pointerdown', onPointerDown);
  host.addEventListener('pointerup', onPointerUp);
  host.addEventListener('pointercancel', onPointerCancel);
  host.addEventListener('click', onClick, true);

  return {
    disconnect() {
      host.removeEventListener('pointerdown', onPointerDown);
      host.removeEventListener('pointerup', onPointerUp);
      host.removeEventListener('pointercancel', onPointerCancel);
      host.removeEventListener('click', onClick, true);
    },
  };
}
