import { describe, expect, it } from 'vitest';
import { arcBetween, BezierPath } from '../bezier';
import { FloorLayout } from '../floorLayout';

const peak = (to: { x: number; y: number }, bow = 0) => new BezierPath(arcBetween({ x: 0, y: 0 }, to, bow)).getPointAtProgress(0.5);

describe('map arc', () => {
  it('bulges upward whichever way it travels, lower on the way back', () => {
    expect(peak({ x: 400, y: 0 }).y).toBeCloseTo(-100, 0);
    expect(peak({ x: -400, y: 0 }).y).toBeCloseTo(-56, 0);
    expect(peak({ x: 300, y: 300 }).y).toBeLessThan(150);
    expect(peak({ x: -300, y: 300 }).y).toBeLessThan(150);
    expect(peak({ x: 400, y: 0 }, -0.2).y).toBeCloseTo(80, 0);
  });

  it('runs from node center to node center and follows a moved node', () => {
    const layout = new FloorLayout();
    layout.setNodePosition('a', { x: 0, y: 0 });
    layout.setNodePosition('b', { x: 300, y: 100 });
    layout.setEdgeCurve('e', 'a', 'b');
    layout.setEdgeRouteKind('e', 'arc');
    expect(layout.getEdgeCurve('e')!.getPointAtProgress(0)).toEqual({ x: 0, y: 0 });
    layout.setNodePosition('b', { x: -200, y: -50 });
    layout.recomputeEdgeCurve('e', 'a', 'b');
    const end = layout.getEdgeCurve('e')!.getPointAtProgress(1);
    expect(end.x).toBeCloseTo(-200);
    expect(end.y).toBeCloseTo(-50);
    expect(layout.getEdgeRouteKind('e')).toBe('arc');
  });
});
