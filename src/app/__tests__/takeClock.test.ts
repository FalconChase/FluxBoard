import { describe, expect, it } from 'vitest';
import { takeClock } from '../timeSource';

/** What the sim driver does with frame times: sums the gaps, and ticks. */
function play(startedAtMs: number, fps: number): number[] {
  const frameAt = takeClock(startedAtMs);
  let last = frameAt(0);
  let sum = 0;
  return Array.from({ length: 20 * fps }, (_, i) => {
    const now = frameAt((i + 1) / fps);
    sum += now - last;
    last = now;
    while (sum >= 500) sum -= 500;
    return sum;
  });
}

describe('takeClock', () => {
  it('gives every take the same gaps between frames', () => {
    for (const fps of [24, 30, 60]) {
      const first = play(0, fps);
      for (const start of [1234.5678, 98765.4321, 3_600_000.1, 86_400_000 * 7 + 0.9]) expect(play(start, fps)).toEqual(first);
    }
  });

  it('keeps to the frame rate', () => {
    const frameAt = takeClock(5000.75);
    expect(frameAt(600) - frameAt(0)).toBe(600_000);
    expect(frameAt(1 / 60) - frameAt(0)).toBeCloseTo(1000 / 60, 2);
  });
});
