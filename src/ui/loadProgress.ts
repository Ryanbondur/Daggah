/**
 * Weighted load progress for the cold-boot bar.
 *
 * Stage on-demand texture loads may call {@link reportLoad} while the boot
 * session is active. After boot finishes, the active session is cleared and
 * those calls are no-ops, so Phaser queue work cannot reopen the plate.
 * Weights are relative. A failed task still counts as finished so one broken
 * asset cannot pin the bar, and a timeout skips whatever is still pending.
 */

export const STAGE_TASK_ID = 'stage';
/** Share of the boot bar reserved for the Phaser preload queue. */
export const STAGE_TASK_WEIGHT = 31;

export type LoadSettle = 'ready' | 'degraded' | 'timeout';
export type TaskStatus = 'pending' | 'done' | 'error' | 'skipped';

interface Task {
  id: string;
  weight: number;
  fraction: number;
  status: TaskStatus;
}

export class LoadProgress {
  private tasks = new Map<string, Task>();
  private listeners = new Set<() => void>();

  register(id: string, weight: number): void {
    const safe = Number.isFinite(weight) && weight > 0 ? weight : 0;
    const existing = this.tasks.get(id);
    if (existing) {
      existing.weight = safe;
      this.emit();
      return;
    }
    this.tasks.set(id, { id, weight: safe, fraction: 0, status: 'pending' });
    this.emit();
  }

  has(id: string): boolean {
    return this.tasks.has(id);
  }

  status(id: string): TaskStatus | null {
    return this.tasks.get(id)?.status ?? null;
  }

  /** 0..1 within a pending task. Ignored once the task has settled. */
  set(id: string, fraction: number): void {
    const task = this.tasks.get(id);
    if (!task || task.status !== 'pending') return;
    const next = clamp01(fraction);
    if (next === task.fraction) return;
    task.fraction = next;
    this.emit();
  }

  done(id: string): void {
    this.settle(id, 'done');
  }

  fail(id: string): void {
    this.settle(id, 'error');
  }

  /** Put a settled task back in progress. Used by the Retry button. */
  reset(id: string): void {
    const task = this.tasks.get(id);
    if (!task) return;
    task.status = 'pending';
    task.fraction = 0;
    this.emit();
  }

  skipPending(): void {
    let changed = false;
    for (const task of this.tasks.values()) {
      if (task.status !== 'pending') continue;
      task.status = 'skipped';
      task.fraction = 1;
      changed = true;
    }
    if (changed) this.emit();
  }

  /** Weighted completion. Settled tasks (done, error, skipped) contribute full weight. */
  ratio(): number {
    let total = 0;
    let done = 0;
    for (const task of this.tasks.values()) {
      total += task.weight;
      done += task.weight * (task.status === 'pending' ? task.fraction : 1);
    }
    if (total <= 0) return 1;
    return clamp01(done / total);
  }

  isSettled(): boolean {
    for (const task of this.tasks.values()) {
      if (task.status === 'pending') return false;
    }
    return true;
  }

  hasErrors(): boolean {
    for (const task of this.tasks.values()) {
      if (task.status === 'error') return true;
    }
    return false;
  }

  failedIds(): string[] {
    const ids: string[] = [];
    for (const task of this.tasks.values()) {
      if (task.status === 'error') ids.push(task.id);
    }
    return ids;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Resolves when every task has settled, or when `timeoutMs` elapses.
   * On timeout, pending tasks are skipped so the bar can finish.
   */
  whenSettled(timeoutMs: number): Promise<LoadSettle> {
    if (this.isSettled()) return Promise.resolve(this.outcome());
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value: LoadSettle) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        stop();
        resolve(value);
      };
      const timer = setTimeout(() => {
        finish('timeout');
        this.skipPending();
      }, timeoutMs);
      const stop = this.subscribe(() => {
        if (this.isSettled()) finish(this.outcome());
      });
    });
  }

  private outcome(): LoadSettle {
    return this.hasErrors() ? 'degraded' : 'ready';
  }

  private settle(id: string, status: 'done' | 'error'): void {
    const task = this.tasks.get(id);
    if (!task || task.status !== 'pending') return;
    task.status = status;
    task.fraction = 1;
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}

let active: LoadProgress | null = null;

/** The cold-boot screen. Pass null when boot finishes so later loads stay quiet. */
export function setActiveProgress(progress: LoadProgress | null): void {
  active = progress;
}

export function activeProgress(): LoadProgress | null {
  return active;
}

/**
 * Report into the active session. New ids are registered at `weight`.
 * A fraction of 1 marks the task done. No-op when nothing is listening,
 * so stage code can call this before or after the boot screen exists.
 */
export function reportLoad(id: string, fraction: number, weight = 1): void {
  const session = active;
  if (!session || !id) return;
  if (!session.has(id)) session.register(id, weight);
  const value = clamp01(fraction);
  if (value >= 1) session.done(id);
  else session.set(id, value);
}

/**
 * Shown fill. Never moves backward, so a Phaser retry cannot shrink the bar.
 * Reduced motion snaps to the target.
 */
export function advanceDisplayed(current: number, target: number, dtMs: number, reduceMotion: boolean): number {
  const goal = Math.max(clamp01(current), clamp01(target));
  if (reduceMotion || dtMs <= 0) return goal;
  const delta = goal - current;
  if (delta <= 0.001) return goal;
  const k = 1 - Math.exp(-dtMs / 160);
  return current + delta * k;
}

/**
 * Full-screen Retry is for a dead network, not a single missing icon.
 * One failed asset still falls through to the safeImg fallbacks.
 */
export function shouldOfferRetry(input: {
  criticalOk: number;
  criticalAttempted: number;
  offline: boolean;
  timedOut: boolean;
}): boolean {
  if (input.criticalAttempted <= 0) return false;
  if (input.criticalOk > 0) return false;
  return input.offline || input.timedOut;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}
