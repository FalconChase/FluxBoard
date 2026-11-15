import { describe, it, expect } from 'vitest';
import { NodeIconAnimator, activitySignature, isBlocked, WORKING_WINDOW_MS } from '../iconAnimator';

describe('activitySignature', () => {
  it('changes when counters or queue length change', () => {
    const a = activitySignature({ convertedCount: 1, queue: [1] });
    expect(activitySignature({ convertedCount: 2, queue: [1] })).not.toBe(a);
    expect(activitySignature({ convertedCount: 1, queue: [1, 2] })).not.toBe(a);
    expect(activitySignature({ convertedCount: 1, queue: [7] })).toBe(a);
  });

  it('ignores continuously ticking timers', () => {
    expect(activitySignature({ cooldownRemaining: 5, count: 1 })).toBe(
      activitySignature({ cooldownRemaining: 4, count: 1 }),
    );
  });
});

describe('isBlocked', () => {
  it('is true only when refused items are held', () => {
    expect(isBlocked({})).toBe(false);
    expect(isBlocked({ stuckReturned: [] })).toBe(false);
    expect(isBlocked({ stuckReturned: [1] })).toBe(true);
    expect(isBlocked({ returned: [1] })).toBe(true);
  });
});

describe('NodeIconAnimator.triggered', () => {
  it('starts idle, works after a state change, then goes idle again', () => {
    const an = new NodeIconAnimator();
    expect(an.triggered('n', { count: 0 }, 0).clip).toBe('idle');
    const working = an.triggered('n', { count: 1 }, 100);
    expect(working.clip).toBe('working');
    expect(an.triggered('n', { count: 1 }, 100 + WORKING_WINDOW_MS - 1).clip).toBe('working');
    expect(an.triggered('n', { count: 1 }, 100 + WORKING_WINDOW_MS + 50).clip).toBe('idle');
  });

  it('only advances the phase while working, and holds it when idle', () => {
    const an = new NodeIconAnimator();
    an.triggered('n', { count: 0 }, 0);
    an.triggered('n', { count: 1 }, 100);
    const mid = an.triggered('n', { count: 1 }, 600);
    expect(mid.phaseMs).toBeGreaterThan(0);
    const idle1 = an.triggered('n', { count: 1 }, 5000);
    const idle2 = an.triggered('n', { count: 1 }, 9000);
    expect(idle2.clip).toBe('idle');
    expect(idle2.phaseMs).toBe(idle1.phaseMs);
  });

  it('shows blocked when the node holds refused items, and holds the phase', () => {
    const an = new NodeIconAnimator();
    an.triggered('n', { count: 0 }, 0);
    const before = an.triggered('n', { count: 1 }, 200);
    const blocked = an.triggered('n', { count: 2, stuckReturned: [1] }, 400);
    expect(blocked.clip).toBe('blocked');
    expect(blocked.phaseMs).toBe(before.phaseMs);
  });

  it('tracks nodes independently and resets when the clock goes backwards', () => {
    const an = new NodeIconAnimator();
    an.triggered('a', { count: 0 }, 0);
    an.triggered('b', { count: 0 }, 0);
    expect(an.triggered('a', { count: 1 }, 100).clip).toBe('working');
    expect(an.triggered('b', { count: 0 }, 100).clip).toBe('idle');
    const reset = an.triggered('a', { count: 1 }, 10);
    expect(reset.clip).toBe('idle');
    expect(reset.phaseMs).toBe(0);
  });
});

describe('NodeIconAnimator.continuous', () => {
  it('always plays regardless of state', () => {
    const an = new NodeIconAnimator();
    expect(an.continuous(1234)).toEqual({ timeMs: 1234, phaseMs: 1234, clip: 'working' });
  });
});
