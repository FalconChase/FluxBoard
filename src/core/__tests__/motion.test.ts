import { describe, expect, it } from 'vitest';
import { DEFAULT_MOTION, motionAt } from '../motion';

describe('living motion', () => {
  it('is off by default', () => {
    expect(motionAt(undefined, 1, 'a')).toBeUndefined();
    expect(motionAt(DEFAULT_MOTION, 1, 'a')).toBeUndefined();
  });

  it('gives the same answer for the same time', () => {
    for (const mode of ['breathe', 'beat', 'sway', 'float'] as const) {
      expect(motionAt({ mode }, 2.37, 'n1')).toEqual(motionAt({ mode }, 2.37, 'n1'));
    }
  });

  it('stays subtle', () => {
    for (let sec = 0; sec < 8; sec += 0.05) {
      expect(Math.abs(motionAt({ mode: 'breathe' }, sec, 'x')!.scale - 1)).toBeLessThanOrEqual(0.04 + 1e-9);
      expect(Math.abs(motionAt({ mode: 'sway' }, sec, 'x')!.rotation)).toBeLessThanOrEqual(3 + 1e-9);
      expect(Math.abs(motionAt({ mode: 'float' }, sec, 'x')!.dy)).toBeLessThanOrEqual(3 + 1e-9);
    }
  });

  it('pops on every beat and decays fast', () => {
    const beat = { mode: 'beat' as const, bpm: 120, offsetSec: 0.25 };
    expect(motionAt(beat, 0, 'x')!.scale).toBe(1);
    expect(motionAt(beat, 0.25, 'x')!.scale).toBeCloseTo(1.1);
    expect(motionAt(beat, 0.75, 'x')!.scale).toBeCloseTo(1.1);
    expect(motionAt(beat, 0.7, 'x')!.scale).toBeLessThan(1.01);
  });

  it('floats a node by 2 to 4 units', () => {
    const peak = (intensity: number) => Math.max(...Array.from({ length: 400 }, (_, i) => Math.abs(motionAt({ mode: 'float', intensity }, 1 + i / 50, 'n')!.dy)));
    expect(peak(0.1)).toBeCloseTo(2.2, 1);
    expect(peak(1)).toBeCloseTo(4, 1);
  });
});
