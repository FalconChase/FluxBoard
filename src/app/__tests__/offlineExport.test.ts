import { describe, expect, it } from 'vitest';
import { audioSlice, frameCount, frameTimeSec, slicesDueBy } from '../offlineExport';
import { isVirtualTime, nowMs, setVirtualNow } from '../timeSource';
import { OverlayClock } from '../overlayClock';

describe('offline export frame plan', () => {
  it('counts whole frames at the chosen rate', () => {
    expect(frameCount(5, 60)).toBe(300);
    expect(frameCount(558.65, 60)).toBe(33_519);
    expect(frameCount(0, 60)).toBe(1);
    expect(frameTimeSec(90, 60)).toBe(1.5);
  });

  it('cuts the sound into slices that cover it exactly', () => {
    const length = 48_000 * 2.5;
    expect(audioSlice(0, length)).toEqual([0, 48_000]);
    expect(audioSlice(2, length)).toEqual([96_000, 120_000]);
    expect(audioSlice(3, length)).toBeNull();
    expect(slicesDueBy(0)).toBe(1);
    expect(slicesDueBy(0.99)).toBe(1);
    expect(slicesDueBy(1)).toBe(2);
  });
});

describe('virtual time', () => {
  it('steps the overlay clock by the virtual time, not the wall clock', () => {
    const clock = new OverlayClock();
    setVirtualNow(1000);
    expect(isVirtualTime()).toBe(true);
    clock.play();
    setVirtualNow(1000 + 1500);
    expect(clock.getElapsedSec()).toBeCloseTo(1.5, 6);
    setVirtualNow(1000 + 3000);
    clock.pause();
    setVirtualNow(null);
    expect(isVirtualTime()).toBe(false);
    expect(clock.getElapsedSec()).toBeCloseTo(3, 6);
    expect(nowMs()).toBeGreaterThan(0);
  });
});
