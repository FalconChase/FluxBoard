import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAutosave, type AutosaveOptions } from '../autosave';

function setup(overrides: Partial<AutosaveOptions> = {}) {
  const state = { busy: false, running: false, ok: true };
  const save = vi.fn(async () => state.ok);
  const autosave = createAutosave({
    save,
    isBusy: () => state.busy,
    isSimRunning: () => state.running,
    requestIdle: (task) => {
      const t = setTimeout(task, 0);
      return () => clearTimeout(t);
    },
    ...overrides,
  });
  return { autosave, save, state };
}

describe('createAutosave', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('never saves a clean project', async () => {
    const { autosave, save } = setup();
    for (let i = 0; i < 120; i++) {
      autosave.poll();
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(save).not.toHaveBeenCalled();
  });

  it('saves once after a quiet spell, however many changes came in', async () => {
    const { autosave, save } = setup();
    for (let i = 0; i < 5; i++) {
      autosave.markDirty();
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1100);
    expect(save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(autosave.isDirty()).toBe(false);
  });

  it('does not let steady editing postpone the save forever', async () => {
    const { autosave, save } = setup();
    for (let i = 0; i < 25; i++) {
      autosave.markDirty();
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('waits out recording or playback, then saves', async () => {
    const { autosave, save, state } = setup();
    state.busy = true;
    autosave.markDirty();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(save).not.toHaveBeenCalled();
    state.busy = false;
    await vi.advanceTimersByTimeAsync(1100);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('holds back if playback starts while waiting for idle time', async () => {
    let idleTask: (() => void) | undefined;
    const { autosave, save, state } = setup({
      requestIdle: (task) => {
        idleTask = task;
        return () => {};
      },
    });
    autosave.markDirty();
    await vi.advanceTimersByTimeAsync(1500);
    state.busy = true;
    idleTask?.();
    expect(save).not.toHaveBeenCalled();
    expect(autosave.isDirty()).toBe(true);
  });

  it('checkpoints a running simulation occasionally', async () => {
    const { autosave, save, state } = setup();
    state.running = true;
    for (let i = 0; i < 130; i++) {
      autosave.poll();
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('stays dirty after a failed write and retries slowly', async () => {
    const { autosave, save, state } = setup();
    state.ok = false;
    autosave.markDirty();
    await vi.advanceTimersByTimeAsync(1600);
    expect(save).toHaveBeenCalledTimes(1);
    expect(autosave.isDirty()).toBe(true);
    await vi.advanceTimersByTimeAsync(9000);
    expect(save).toHaveBeenCalledTimes(1);
    state.ok = true;
    await vi.advanceTimersByTimeAsync(1100);
    expect(save).toHaveBeenCalledTimes(2);
    expect(autosave.isDirty()).toBe(false);
  });

  it('keeps a change made during a write for the next save', async () => {
    let finish: (ok: boolean) => void = () => {};
    const save = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)));
    const { autosave } = setup({ save });
    autosave.markDirty();
    await vi.advanceTimersByTimeAsync(1600);
    autosave.markDirty();
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(1); // no overlapping writes
    finish(true);
    await vi.advanceTimersByTimeAsync(1100);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('saveNow writes immediately and reset forgets pending changes', async () => {
    const { autosave, save } = setup();
    await expect(autosave.saveNow()).resolves.toBe(true);
    autosave.markDirty();
    autosave.reset();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(save).toHaveBeenCalledTimes(1);
  });
});
