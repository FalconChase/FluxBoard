import { describe, expect, it } from 'vitest';
import { sceneTextAnimState, textAnimProgress, textAnimStateAt } from '../textAnimation';

describe('text animation maths', () => {
  const base = { sceneIds: ['s1'], animDurationMs: 1000 };
  it('is plainly visible when idle or unassigned', () => {
    expect(sceneTextAnimState({ ...base, animIn: 'fade' }, null, 0).alpha).toBe(1);
    expect(sceneTextAnimState({ animIn: 'fade' }, {}, 0).alpha).toBe(1);
  });
  it('hides before entry and honours the delay', () => {
    expect(textAnimProgress(base, {}, 5000)).toBe(0);
    const a = { ...base, animDelayMs: 500 };
    expect(textAnimProgress(a, { enterMs: 1000 }, 1400)).toBe(0);
    expect(textAnimProgress(a, { enterMs: 1000 }, 2000)).toBeCloseTo(0.5);
    expect(textAnimProgress(a, { enterMs: 1000 }, 9000)).toBe(1);
  });
  it('handles each exit mode', () => {
    const run = { enterMs: 0, exitMs: 5000 };
    expect(textAnimProgress({ ...base, animExit: 'stay' }, run, 9000)).toBe(1);
    expect(textAnimProgress({ ...base, animExit: 'cut' }, run, 5001)).toBe(0);
    expect(textAnimProgress({ ...base, animExit: 'animate' }, run, 5500)).toBeCloseTo(0.5);
    expect(textAnimProgress({ ...base, animExit: 'animate' }, run, 7000)).toBe(0);
  });
  it('zero duration is instant', () => {
    expect(textAnimProgress({ sceneIds: ['s1'], animDurationMs: 0 }, { enterMs: 0 }, 0)).toBe(1);
  });
  it('shapes each kind', () => {
    expect(textAnimStateAt('fade', 0).alpha).toBe(0);
    expect(textAnimStateAt('fade', 1).alpha).toBe(1);
    expect(textAnimStateAt('typewriter', 0.5).chars).toBe(0.5);
    expect(textAnimStateAt('typewriter', 0).alpha).toBe(0);
    const s0 = textAnimStateAt('slide', 0);
    expect(s0.dyEm).toBeGreaterThan(0);
    expect(textAnimStateAt('slide', 1).dyEm).toBe(0);
    expect(textAnimStateAt('pop', 0).scale).toBe(0);
    expect(textAnimStateAt('pop', 1).scale).toBeCloseTo(1);
    expect(textAnimStateAt('pop', 1).alpha).toBe(1);
  });
});
