/**
 * Decides WHEN the active project is written to disk. Serializing a whole
 * project is the expensive part, so nothing happens unless something is
 * unsaved; the write then waits for a quiet spell, stays out of the way of
 * recording/playback/dragging, and runs in the browser's idle time.
 */
export interface Autosave {
  /** Something that goes into the project file has changed. */
  markDirty(): void;
  isDirty(): boolean;
  /** Writes right now, dirty or not: Save button, project switch, window
   * hidden or closing. Resolves true only if the file was written. */
  saveNow(): Promise<boolean>;
  /** The project on screen was just loaded from disk: nothing to save. */
  reset(): void;
  /** Call about once a second. A running simulation moves on without any
   * edit, so its progress gets an occasional checkpoint. */
  poll(): void;
  dispose(): void;
}

export interface AutosaveOptions {
  /** Must serialize synchronously, before its first await. */
  save(): Promise<boolean>;
  /** True while a save could cause a visible hitch. */
  isBusy(): boolean;
  isSimRunning(): boolean;
  /** Quiet spell after the last change before saving. */
  quietMs?: number;
  /** Longest a steady stream of changes can postpone the save. */
  maxWaitMs?: number;
  busyRetryMs?: number;
  failureRetryMs?: number;
  simCheckpointMs?: number;
  /** Runs `task` when the main thread is free; returns a canceller. */
  requestIdle?(task: () => void): () => void;
}

const IDLE_TIMEOUT_MS = 2000;

function browserIdle(task: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const handle = requestIdleCallback(() => task(), { timeout: IDLE_TIMEOUT_MS });
    return () => cancelIdleCallback(handle);
  }
  const timer = setTimeout(task, 0);
  return () => clearTimeout(timer);
}

export function createAutosave(options: AutosaveOptions): Autosave {
  const {
    save,
    isBusy,
    isSimRunning,
    quietMs = 1500,
    maxWaitMs = 10_000,
    busyRetryMs = 1000,
    failureRetryMs = 10_000,
    simCheckpointMs = 60_000,
    requestIdle = browserIdle,
  } = options;

  let dirty = false;
  let dirtySince = 0;
  let lastSaveAt = Date.now();
  let writing = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancelIdle: (() => void) | undefined;

  function unschedule(): void {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    cancelIdle?.();
    cancelIdle = undefined;
  }

  function schedule(delayMs: number): void {
    unschedule();
    timer = setTimeout(onTimer, delayMs);
  }

  function onTimer(): void {
    timer = undefined;
    if (!dirty) return;
    if (writing || isBusy()) {
      schedule(busyRetryMs);
      return;
    }
    cancelIdle = requestIdle(() => {
      cancelIdle = undefined;
      if (!dirty) return;
      // Playback may have started while waiting for idle time.
      if (writing || isBusy()) schedule(busyRetryMs);
      else void saveNow();
    });
  }

  function setDirty(): void {
    if (dirty) return;
    dirty = true;
    dirtySince = Date.now();
  }

  async function saveNow(): Promise<boolean> {
    unschedule();
    // Cleared first: a change made while the file is being written must
    // leave the project dirty again.
    dirty = false;
    lastSaveAt = Date.now();
    writing = true;
    let ok = false;
    try {
      ok = await save();
    } catch (err) {
      console.error('FluxBoard: autosave failed', err);
    } finally {
      writing = false;
    }
    if (!ok) {
      setDirty();
      if (timer === undefined && cancelIdle === undefined) schedule(failureRetryMs);
    }
    return ok;
  }

  function markDirty(): void {
    setDirty();
    schedule(Math.max(0, Math.min(quietMs, dirtySince + maxWaitMs - Date.now())));
  }

  return {
    markDirty,
    isDirty: () => dirty,
    saveNow,
    reset() {
      unschedule();
      dirty = false;
      lastSaveAt = Date.now();
    },
    poll() {
      if (!dirty && !writing && isSimRunning() && Date.now() - lastSaveAt >= simCheckpointMs) markDirty();
    },
    dispose: unschedule,
  };
}
