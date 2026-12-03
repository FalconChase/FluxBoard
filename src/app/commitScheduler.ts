/**
 * Decides WHEN to check whether an edit has finished (undo snapshots).
 * Nothing runs while the app is idle or the cursor merely moves: a check is
 * scheduled by the input that can end an edit (pointer release, key
 * release, field change, click, drop), waits for a short quiet spell so a
 * burst of typing is one step, and never fires while a button is held.
 */
export interface CommitScheduler {
  /** A pointer went down: a drag may be in progress. */
  hold(): void;
  /** The pointer came up: the gesture is complete. */
  release(): void;
  /** Some other edit-ending input happened. */
  touch(): void;
  /** Commits a pending check right now (before undo/redo). */
  flush(): void;
  cancel(): void;
  /** True while a pointer button is down. */
  isHeld(): boolean;
}

export function createCommitScheduler(commit: () => void, delayMs: number): CommitScheduler {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let held = false;
  let pending = false;
  const clear = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const run = (): void => {
    clear();
    pending = false;
    commit();
  };
  const arm = (): void => {
    pending = true;
    clear();
    if (!held) timer = setTimeout(run, delayMs);
  };
  return {
    hold() {
      held = true;
      clear();
    },
    release() {
      held = false;
      arm();
    },
    touch: arm,
    flush() {
      if (pending) run();
    },
    cancel() {
      clear();
      pending = false;
      held = false;
    },
    isHeld: () => held,
  };
}
