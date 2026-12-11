import { describe, expect, it } from 'vitest';
import { GraphModel } from '../../core/GraphModel';
import { SimEngine } from '../../core/SimEngine';
import { InterpolatedSimDriver } from '../../floor/interpolatedSim';
import { cameraSceneTimings, focusSettings, followSettings, glideSettings, normalizeCameraScenes, sceneMode, type CameraScene } from '../cameraScenes';
import { ItemTracker, ONWARD_WAIT_MS, PATH_END_HOLD_MS, SceneDirector, frameSize, framePose, glidePose, glideTowards, savedPose, springStep, type DirectorWorld, type Spring, type TrackedItem } from '../sceneDirector';

const scene = (extra: Partial<CameraScene> = {}): CameraScene => ({ id: 's', name: 's', x: 100, y: 50, zoom: 2, transitionKind: 'instant', transitionSpeed: 'normal', delayMs: 4000, ...extra });
const wide = { w: 1600, h: 900, ratio: 16 / 9 };
const tall = { w: 1600, h: 900, ratio: 9 / 16 };

/** source -e1-> hub -e2-> end, 100 units per path. */
function world(items: TrackedItem[], produced: Record<string, string[]> = {}): DirectorWorld {
  const ends: Record<string, { source: string; target: string }> = { e1: { source: 'a', target: 'hub' }, e2: { source: 'hub', target: 'z' } };
  return {
    nodeBox: (id) => ({ a: { x: -20, y: -20, w: 40, h: 40 }, z: { x: 380, y: 180, w: 40, h: 40 } })[id],
    outEdges: (id) => Object.keys(ends).filter((e) => ends[e]!.source === id),
    edgeEnds: (id) => ends[id],
    edgeStart: (id) => ({ x: id === 'e1' ? 0 : 100, y: 0 }),
    items: () => items,
    producedFrom: (id) => produced[id] ?? [],
  };
}
const item = (id: string, edgeId: string, progress: number): TrackedItem => ({ id, edgeId, progress, at: { x: (edgeId === 'e1' ? 0 : 100) + progress * 100, y: 0 } });

describe('scene modes', () => {
  it('treats older scenes as static, with their timing unchanged', () => {
    const [old] = normalizeCameraScenes([{ id: 'o', name: 'o', x: 0, y: 0, zoom: 1 } as CameraScene]);
    expect(sceneMode(old!)).toBe('static');
    expect(cameraSceneTimings([old!])[0]!.endSec).toBe(1);
  });

  it('fills in defaults and keeps values in range', () => {
    expect(glideSettings(scene())).toEqual({ zoomPct: 10, panXPct: 0, panYPct: 0 });
    expect(glideSettings(scene({ glide: { zoomPct: 9999 } })).zoomPct).toBe(150);
    expect(focusSettings(scene())).toMatchObject({ nodeIds: [], spotlight: false, maxZoom: 2 });
    expect(followSettings(scene())).toEqual({ source: null, smoothing: 'smooth', rideOn: true });
  });
});

describe('glide', () => {
  const push = scene({ mode: 'glide', glide: { zoomPct: 10, panXPct: 20 } });

  it('runs from the saved view to a closer, drifted one', () => {
    expect(glidePose(push, wide, 0)).toEqual(savedPose(push, wide));
    const end = glidePose(push, wide, 1);
    expect(end.zoom).toBeCloseTo(2.2);
    expect(end.x).toBeCloseTo(100 + 0.2 * (1600 / 2));
    expect(end.y).toBe(50);
    expect(glidePose(push, wide, 5)).toEqual(end);
  });

  it('only ever moves forward', () => {
    let last = 0;
    for (let i = 0; i <= 20; i++) {
      const { zoom } = glidePose(push, wide, i / 20);
      expect(zoom).toBeGreaterThanOrEqual(last);
      last = zoom;
    }
  });

  it('can be set from where the camera should end up', () => {
    const end = { x: 180, y: 20, zoom: 2.5 };
    const set = scene({ mode: 'glide', glide: glideTowards(scene(), wide, end) });
    const got = glidePose(set, wide, 1);
    expect(got.x).toBeCloseTo(end.x, 0);
    expect(got.y).toBeCloseTo(end.y, 0);
    expect(got.zoom).toBeCloseTo(end.zoom, 2);
  });
});

describe('framing nodes', () => {
  const box = { x: 0, y: 0, w: 400, h: 100 };

  it('fits the box inside the export frame, wide or tall', () => {
    for (const view of [wide, tall, { w: 800, h: 700 }]) {
      const pose = framePose(box, view, 0.2, 8);
      const frame = frameSize(view);
      expect(pose).toMatchObject({ x: 200, y: 50 });
      expect(box.w * pose.zoom).toBeLessThanOrEqual(frame.w / 1.2 + 1e-6);
      expect(box.h * pose.zoom).toBeLessThanOrEqual(frame.h / 1.2 + 1e-6);
    }
    expect(framePose(box, tall, 0.2, 8).zoom).toBeLessThan(framePose(box, wide, 0.2, 8).zoom);
  });

  it('never zooms closer than the limit', () => {
    expect(framePose({ x: 0, y: 0, w: 4, h: 4 }, wide, 0, 2).zoom).toBe(2);
  });

  it('frames the chosen nodes and lights them, ignoring deleted ones', () => {
    const director = new SceneDirector();
    director.start('s', { from: { x: 0, y: 0, zoom: 1 }, blend: false });
    const out = director.step(scene({ mode: 'focus', focus: { nodeIds: ['a', 'z', 'gone'], spotlight: true } }), world([]), wide, 0)!;
    expect(out.pose).toMatchObject({ x: 200, y: 100 });
    expect(out.spotlight!.nodeIds).toEqual(['a', 'z']);
  });

  it('keeps the saved view when there is nothing to frame', () => {
    const director = new SceneDirector();
    director.start('s', { from: { x: 0, y: 0, zoom: 1 }, blend: false });
    expect(director.step(scene({ mode: 'focus' }), world([]), wide, 0)).toEqual({ pose: { x: 100, y: 50, zoom: 2 } });
  });
});

describe('the director', () => {
  it('eases in from where the camera was, on the timeline’s clock', () => {
    let sec = 0;
    const smooth = scene({ mode: 'glide', transitionKind: 'smooth', transitionSpeed: 'slow' });
    const director = new SceneDirector();
    director.start('s', { from: { x: -500, y: 0, zoom: 1 }, blend: true, clock: () => sec });
    expect(director.step(smooth, world([]), wide, 0)!.pose).toMatchObject({ x: -500, zoom: 1 });
    sec = 0.9;
    expect(director.step(smooth, world([]), wide, 16)!.pose.x).toBeCloseTo(100);
    sec = 99;
    expect(director.step(smooth, world([]), wide, 32)!.pose.zoom).toBeCloseTo(2.2);
  });

  it('lets go when released', () => {
    const director = new SceneDirector();
    director.start('s', { from: { x: 0, y: 0, zoom: 1 }, blend: false });
    director.release();
    expect(director.step(scene(), world([]), wide, 0)).toBeNull();
  });
});

describe('the follow spring', () => {
  it('closes on the target without overshooting, at any frame rate', () => {
    for (const dt of [1 / 120, 1 / 30, 0.1]) {
      let s: Spring = { value: 0, velocity: 0 };
      for (let t = 0; t < 3; t += dt) {
        s = springStep(s, 100, dt, 0.4);
        expect(s.value).toBeLessThanOrEqual(100 + 1e-6);
      }
      expect(s.value).toBeCloseTo(100, 1);
    }
  });
});

describe('choosing what to follow', () => {
  const onPath = { kind: 'edge' as const, id: 'e1' };

  it('picks the newest item on the path and stays with it', () => {
    const tracker = new ItemTracker();
    tracker.step(world([item('old', 'e1', 0.8), item('new', 'e1', 0.1)]), onPath, true, 0);
    expect(tracker.watching()).toBe('new');
    expect(tracker.step(world([item('newer', 'e1', 0), item('new', 'e1', 0.6)]), onPath, true, 100)).toEqual({ x: 60, y: 0 });
    expect(tracker.step(world([item('new', 'e2', 0.5)]), onPath, true, 200)).toEqual({ x: 150, y: 0 });
  });

  it('ignores items still queued behind the start', () => {
    const tracker = new ItemTracker();
    expect(tracker.step(world([item('q', 'e1', -0.4)]), onPath, true, 0)).toBeUndefined();
  });

  it('rides onto what a node makes out of the item', () => {
    const tracker = new ItemTracker();
    tracker.step(world([item('in', 'e1', 0.9)], { in: ['out'] }), onPath, true, 0);
    tracker.step(world([item('out', 'e2', 0.1)]), onPath, true, 50);
    expect(tracker.watching()).toBe('out');
  });

  it('waits at a node for the next thing it sends on', () => {
    const tracker = new ItemTracker();
    const already = item('already', 'e2', 0.7);
    tracker.step(world([item('pay', 'e1', 0.9), already]), onPath, true, 0);
    expect(tracker.step(world([already]), onPath, true, 100)).toEqual({ x: 90, y: 0 });
    tracker.step(world([already, item('rent', 'e2', 0.05)]), onPath, true, 900);
    expect(tracker.watching()).toBe('rent');
  });

  it('goes back to the start once nothing is sent on', () => {
    const tracker = new ItemTracker();
    tracker.step(world([item('a', 'e1', 0.9)]), onPath, true, 0);
    tracker.step(world([item('b', 'e1', 0.2)]), onPath, true, 10);
    expect(tracker.watching()).toBe('a');
    tracker.step(world([item('b', 'e1', 0.4)]), onPath, true, 10 + ONWARD_WAIT_MS);
    expect(tracker.watching()).toBe('b');
  });

  it('stays on the one path when riding onward is off', () => {
    const tracker = new ItemTracker();
    tracker.step(world([item('a', 'e1', 0.9)]), onPath, false, 0);
    expect(tracker.step(world([item('a', 'e2', 0.2)]), onPath, false, 100)).toEqual({ x: 90, y: 0 });
    tracker.step(world([item('b', 'e1', 0.1)]), onPath, false, 100 + PATH_END_HOLD_MS);
    expect(tracker.watching()).toBe('b');
  });

  it('watches whatever leaves a chosen node', () => {
    const tracker = new ItemTracker();
    tracker.step(world([item('x', 'e1', 0.1), item('y', 'e2', 0.3)]), { kind: 'node', id: 'hub' }, true, 0);
    expect(tracker.watching()).toBe('y');
  });

  it('can ask the running sim about an item’s arrival', () => {
    const driver = new InterpolatedSimDriver(new SimEngine(new GraphModel()), 100);
    expect(driver.getArrival('none')).toBeUndefined();
  });
});

describe('glide defaults', () => {
  it('start subtle for a new glide but keep the older fallback for saved scenes', async () => {
    const { GLIDE_DEFAULTS, GLIDE_PRESETS } = await import('../cameraScenes');
    expect(GLIDE_DEFAULTS).toEqual({ zoomPct: 1, panXPct: 0, panYPct: 0 });
    expect(GLIDE_PRESETS.map((p) => p.glide.zoomPct)).toEqual([1, -1]);
    expect(glideSettings(scene({ mode: 'glide' })).zoomPct).toBe(10);
  });
});

describe('following a graph playhead', () => {
  const at = (x: number): DirectorWorld => ({ ...world([]), playhead: (id) => (id === 'g' ? { x, y: 40 } : undefined) });
  const follow = scene({ mode: 'follow', follow: { source: { kind: 'playhead', id: 'g' }, smoothing: 'tight' } });

  it('keeps the settings and rides along as the playhead moves right', () => {
    expect(followSettings(follow).source).toEqual({ kind: 'playhead', id: 'g' });
    const director = new SceneDirector();
    director.start('s', { from: { x: 0, y: 0, zoom: 2 }, blend: false });
    let frame = director.step(follow, at(100), wide, 0)!;
    expect(frame.pose.x).toBeCloseTo(100);
    for (let t = 16; t <= 2000; t += 16) frame = director.step(follow, at(100 + t), wide, t)!;
    expect(frame.pose.x).toBeGreaterThan(1500);
    expect(frame.pose.y).toBeCloseTo(40, 0);
    expect(frame.pose.zoom).toBeCloseTo(2);
  });

  it('holds the saved view when the graph has no playhead', () => {
    const director = new SceneDirector();
    director.start('s', { from: { x: 0, y: 0, zoom: 2 }, blend: false });
    const frame = director.step(follow, world([]), wide, 0)!;
    expect(frame.pose).toEqual(savedPose(follow, wide));
  });
});
