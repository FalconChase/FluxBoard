import { describe, expect, it, vi } from 'vitest';
import { BezierPath, curveBetween } from '../bezier';
import { Camera } from '../camera';
import { samplePoints } from '../pathSamples';
import { ZoomEase } from '../zoomEase';

const path = () => new BezierPath(curveBetween({ x: 0, y: 0 }, { x: 100, y: 0 }, 0));

describe('arc length lookup', () => {
  it('stays evenly spaced along a straight path', () => {
    for (const p of [0, 0.01, 0.25, 0.5, 0.999, 1]) expect(path().getPointAtProgress(p).x).toBeCloseTo(p * 100, 1);
  });
});

describe('samplePoints', () => {
  it('samples a path once and reuses the result', () => {
    const p = path();
    const spy = vi.spyOn(p, 'getPointAtProgress');
    const first = samplePoints(p, 10);
    expect(samplePoints(p, 10)).toBe(first);
    expect(first).toHaveLength(11);
    expect(spy).toHaveBeenCalledTimes(11);
  });
});

describe('ZoomEase', () => {
  const viewport = { width: 800, height: 600 };
  const anchor = { x: 600, y: 150 };

  it('approaches the target over several frames with the cursor point fixed', () => {
    const camera = new Camera();
    const ease = new ZoomEase();
    const under = camera.screenToWorld(anchor, viewport);
    ease.wheel(camera, anchor, 2);
    ease.step(camera, viewport, 16);
    expect(camera.zoom).toBeGreaterThan(1);
    expect(camera.zoom).toBeLessThan(1.5);
    for (let i = 0; i < 100; i++) ease.step(camera, viewport, 16);
    expect(camera.zoom).toBeCloseTo(2, 6);
    expect(ease.isActive()).toBe(false);
    const after = camera.screenToWorld(anchor, viewport);
    expect(after.x).toBeCloseTo(under.x, 6);
    expect(after.y).toBeCloseTo(under.y, 6);
  });

  it('adds up quick notches and respects the zoom limit', () => {
    const camera = new Camera();
    const ease = new ZoomEase();
    ease.wheel(camera, anchor, 4);
    ease.wheel(camera, anchor, 4);
    for (let i = 0; i < 200; i++) ease.step(camera, viewport, 16);
    expect(camera.zoom).toBeCloseTo(8, 6);
  });
});
