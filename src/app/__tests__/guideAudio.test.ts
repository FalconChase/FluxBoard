import { describe, it, expect } from 'vitest';
import { computePeaks, appendStartSec, clampClipStart, resolveOverlaps } from '../guideAudio';

describe('computePeaks', () => {
  it('returns one bucket per 1/bucketsPerSec seconds, normalized to 1', () => {
    // 1 second at 100 Hz, 10 buckets/sec -> 10 samples per bucket
    const samples = new Float32Array(100);
    samples[5] = 0.25; // bucket 0
    samples[47] = -0.5; // bucket 4 (loudest)
    const peaks = computePeaks([samples], 100, 10);
    expect(peaks).toHaveLength(10);
    expect(peaks[4]).toBe(1);
    expect(peaks[0]).toBeCloseTo(0.5);
    expect(peaks[9]).toBe(0);
  });
  it('takes the loudest channel per bucket', () => {
    const left = new Float32Array(20);
    const right = new Float32Array(20);
    left[2] = 0.2;
    right[2] = 0.8;
    const peaks = computePeaks([left, right], 20, 2);
    expect(peaks[0]).toBe(1);
  });
  it('keeps silence at zero and handles empty input', () => {
    expect(computePeaks([new Float32Array(50)], 100, 10).every((p) => p === 0)).toBe(true);
    expect(computePeaks([], 100, 10)).toEqual([]);
    expect(computePeaks([new Float32Array(0)], 100, 10)).toEqual([]);
  });
});

describe('guide audio line (blocks never overlap)', () => {
  const a = { startSec: 0, durationSec: 10 };
  const b = { startSec: 20, durationSec: 5 };

  it('appends a new block right after the last one', () => {
    expect(appendStartSec([])).toBe(0);
    expect(appendStartSec([a, b])).toBe(25);
  });

  it('keeps a dragged block between its neighbours', () => {
    // moving a 5s block that sits at 12..17 between a (ends 10) and b (starts 20)
    const others = [a, b];
    expect(clampClipStart(others, 12, 14, 5)).toBe(14); // free movement
    expect(clampClipStart(others, 12, 3, 5)).toBe(10); // can't go into a
    expect(clampClipStart(others, 12, 30, 5)).toBe(15); // can't go into b (20 - 5)
  });

  it('snaps to a neighbour edge or 0:00 when close', () => {
    expect(clampClipStart([a, b], 12, 10.2, 5)).toBe(10);
    expect(clampClipStart([a, b], 12, 14.8, 5)).toBe(15);
    expect(clampClipStart([a], 12, 0.1, 5)).toBe(10);
    expect(clampClipStart([], 4, 0.2, 5)).toBe(0);
  });

  it('pushes overlapping blocks to the right and sorts by start', () => {
    const clips = [
      { startSec: 8, durationSec: 4 },
      { startSec: 0, durationSec: 10 },
    ];
    resolveOverlaps(clips);
    expect(clips[0]).toEqual({ startSec: 0, durationSec: 10 });
    expect(clips[1]).toEqual({ startSec: 10, durationSec: 4 });
  });
});
