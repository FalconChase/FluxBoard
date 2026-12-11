import { describe, expect, it } from 'vitest';
import { edgeBow, elementPose, layoutAt, normalizeLayout, pruneLayout, settled, unpose, withElement, withoutElement, type LayoutSpan } from '../sceneLayout';

const rest = { x: 100, y: 50 };
const spans: LayoutSpan[] = [
  { startSec: 0, endSec: 2, transitionSec: 0.5 },
  { startSec: 2, endSec: 4, transitionSec: 1, layout: { elements: { n1: { x: 300, scale: 2 } }, edges: { e1: { bow: 0.4 } } } },
  { startSec: 4, endSec: 6, transitionSec: 1 },
];

describe('scene layouts', () => {
  it('leaves boards with no layouts alone', () => {
    expect(layoutAt([{ startSec: 0, endSec: 2, transitionSec: 1 }], 0.5)).toBeUndefined();
    expect(layoutAt([], 3)).toBeUndefined();
  });

  it('is at rest in a scene without overrides', () => {
    expect(layoutAt(spans, 1)).toBeUndefined();
  });

  it('moves into a scene over its transition, and back out of it', () => {
    const half = layoutAt(spans, 2.5)!;
    expect(elementPose(half, 'n1', rest)).toEqual({ x: 200, y: 50, scale: 1.5, rotation: 0, opacity: 1 });
    expect(edgeBow(half, 'e1', 0)).toBeCloseTo(0.2);
    expect(elementPose(layoutAt(spans, 3.9)!, 'n1', rest)!.x).toBe(300);
    expect(elementPose(layoutAt(spans, 4.5)!, 'n1', rest)!.x).toBe(200);
    expect(layoutAt(spans, 5.5)).toBeUndefined();
  });

  it('gives the same answer for the same time', () => {
    expect(layoutAt(spans, 2.37)).toEqual(layoutAt(spans, 2.37));
  });

  it('holds the last scene after the end', () => {
    const last = layoutAt(spans.slice(0, 2), 99)!;
    expect(elementPose(last, 'n1', rest)!.x).toBe(300);
  });

  it('ignores elements it does not mention', () => {
    expect(elementPose(settled(spans[1]!.layout), 'other', rest)).toBeUndefined();
    expect(edgeBow(settled(spans[1]!.layout), 'other', 0.1)).toBeUndefined();
  });

  it('edits, prunes and reads layouts', () => {
    const layout = withElement(undefined, 'n1', { x: 1 });
    expect(withElement(layout, 'n1', { y: 2 }).elements!.n1).toEqual({ x: 1, y: 2 });
    expect(withoutElement(layout, 'n1')).toBeUndefined();
    expect(pruneLayout(layout, () => true, () => true)).toBe(layout);
    expect(pruneLayout(layout, () => false, () => true)).toBeUndefined();
    expect(normalizeLayout({ elements: { n1: { x: 'a', scale: 99, opacity: -1 } }, edges: { e1: {} } })).toEqual({ elements: { n1: { scale: 8, opacity: 0 } } });
  });

  it('takes a point back through scale and rotation', () => {
    const p = unpose({ x: 10, y: 20 }, { x: 10, y: 0, scale: 2, rotation: 90 });
    expect(p.x).toBeCloseTo(20);
    expect(p.y).toBeCloseTo(0);
  });
});
