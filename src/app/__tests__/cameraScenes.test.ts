import { describe, it, expect } from 'vitest';
import { frameRefScale, zoomForViewport } from '../cameraScenes';

describe('frameRefScale', () => {
  it('uses the frame width for a fixed ratio (height-bound for a tall Short)', () => {
    expect(frameRefScale(1000, 800, 9 / 16)).toBeCloseTo(450);
  });
  it('is width-bound when the canvas is too narrow for the ratio', () => {
    expect(frameRefScale(600, 800, 16 / 9)).toBe(600);
  });
  it('uses the canvas height with no fixed ratio', () => {
    expect(frameRefScale(1000, 800)).toBe(800);
  });
});

describe('zoomForViewport', () => {
  it('scales zoom with the frame when the canvas gets shorter (Short)', () => {
    const z = zoomForViewport(2, { w: 1300, h: 730 }, { w: 1300, h: 540 }, 9 / 16);
    expect(z).toBeCloseTo((2 * 540) / 730);
  });
  it('is the identity when the size is unchanged', () => {
    expect(zoomForViewport(1.7, { w: 900, h: 700 }, { w: 900, h: 700 }, 16 / 9)).toBe(1.7);
  });
  it('round-trips (open then close the timeline)', () => {
    const a = { w: 1300, h: 730 };
    const b = { w: 1300, h: 540 };
    const down = zoomForViewport(1.5, a, b, 9 / 16);
    expect(zoomForViewport(down, b, a, 9 / 16)).toBeCloseTo(1.5);
  });
  it('leaves zoom alone for an unusable size', () => {
    expect(zoomForViewport(2, { w: 0, h: 0 }, { w: 500, h: 400 }, 9 / 16)).toBe(2);
  });
});

import { cameraSceneTimings } from '../cameraScenes';
describe('cameraSceneTimings', () => {
  it('lays scenes end to end using transition + hold', () => {
    const mk = (id: string, kind: 'instant' | 'smooth', delayMs: number) =>
      ({ id, name: id, x: 0, y: 0, zoom: 1, transitionKind: kind, transitionSpeed: 'normal', delayMs }) as import('../cameraScenes').CameraScene;
    const t = cameraSceneTimings([mk('a', 'instant', 1000), mk('b', 'instant', 2500)]);
    expect(t.map((x) => [x.startSec, x.endSec])).toEqual([[0, 1], [1, 3.5]]);
  });
});
