import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommitScheduler } from '../commitScheduler';

describe('commit scheduler', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('does nothing until an edit-ending input happens', () => {
    const commit = vi.fn();
    createCommitScheduler(commit, 400);
    vi.advanceTimersByTime(60_000);
    expect(commit).not.toHaveBeenCalled();
  });

  it('never commits mid-drag, then once after release', () => {
    const commit = vi.fn();
    const s = createCommitScheduler(commit, 400);
    s.hold();
    s.touch();
    vi.advanceTimersByTime(5000);
    expect(commit).not.toHaveBeenCalled();
    s.release();
    s.touch(); // the click that follows pointerup
    vi.advanceTimersByTime(400);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('folds a burst of typing into one commit', () => {
    const commit = vi.fn();
    const s = createCommitScheduler(commit, 400);
    for (let i = 0; i < 10; i++) {
      s.touch();
      vi.advanceTimersByTime(100);
    }
    vi.advanceTimersByTime(400);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('flush commits a pending edit immediately and only once', () => {
    const commit = vi.fn();
    const s = createCommitScheduler(commit, 400);
    s.flush();
    expect(commit).not.toHaveBeenCalled();
    s.touch();
    s.flush();
    vi.advanceTimersByTime(1000);
    expect(commit).toHaveBeenCalledTimes(1);
  });
});
