import { describe, expect, it } from 'vitest';
import { ChamferedRoutePath, buildChamferedPolyline } from '../chamferedPath';

describe('buildChamferedPolyline', () => {
  it('leaves a 2-point (no-corner) route untouched', () => {
    const waypoints = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
    expect(buildChamferedPolyline(waypoints)).toEqual(waypoints);
  });

  it('cuts a 90-degree corner into two diagonal points when there is room', () => {
    const waypoints = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }];
    const polyline = buildChamferedPolyline(waypoints, 10, 5);
    // start, cut-in, cut-out, end -- the sharp corner itself is gone
    expect(polyline).toHaveLength(4);
    expect(polyline[0]).toEqual({ x: 0, y: 0 });
    expect(polyline[3]).toEqual({ x: 50, y: 50 });
    expect(polyline[1]).not.toEqual({ x: 50, y: 0 });
    expect(polyline[2]).not.toEqual({ x: 50, y: 0 });
    // the cut points sit exactly chamferRadius=10 back along each leg
    expect(polyline[1]).toEqual({ x: 40, y: 0 });
    expect(polyline[2]).toEqual({ x: 50, y: 10 });
  });

  it('falls back to a sharp corner when the segment is too short for the breakout stub', () => {
    // first leg is only 5 long, but the stub needs at least 8 of it
    const waypoints = [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 50 }];
    const polyline = buildChamferedPolyline(waypoints, 10, 8);
    expect(polyline).toEqual(waypoints); // no room -- corner left sharp
  });

  it('never lets a cut eat into the breakout stub on the first or last leg', () => {
    const waypoints = [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 40, y: 20 }];
    const polyline = buildChamferedPolyline(waypoints, 10, 15);
    // first leg is 20 long, stub reserves 15, so the cut can reach back
    // at most 5 from the first corner -- never past x=15
    const firstCut = polyline[1]!;
    expect(firstCut.x).toBeGreaterThanOrEqual(15);
  });
});

describe('ChamferedRoutePath', () => {
  it('starts and ends at the first and last waypoint', () => {
    const route = new ChamferedRoutePath([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }], 10, 5);
    const start = route.getPointAtProgress(0);
    const end = route.getPointAtProgress(1);
    expect(start.x).toBeCloseTo(0);
    expect(start.y).toBeCloseTo(0);
    expect(end.x).toBeCloseTo(50);
    expect(end.y).toBeCloseTo(50);
  });

  it('is shorter than the uncut polyline but no shorter than the direct distance (corner-cutting shortens, never lengthens, and never undershoots a straight line)', () => {
    const waypoints = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }];
    const uncutLength =
      Math.hypot(50 - 0, 0 - 0) + Math.hypot(50 - 50, 50 - 0);
    const directDistance = Math.hypot(50 - 0, 50 - 0);
    const route = new ChamferedRoutePath(waypoints, 10, 5);
    expect(route.totalLength).toBeLessThan(uncutLength);
    expect(route.totalLength).toBeGreaterThan(directDistance);
  });

  it('moves monotonically further from the start as progress increases', () => {
    const route = new ChamferedRoutePath(
      [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 40 }, { x: 80, y: 40 }],
      10,
      5,
    );
    const p0 = route.getPointAtProgress(0);
    let lastDist = 0;
    for (let progress = 0.1; progress <= 1; progress += 0.1) {
      const point = route.getPointAtProgress(progress);
      const d = Math.hypot(point.x - p0.x, point.y - p0.y);
      expect(d).toBeGreaterThanOrEqual(lastDist - 1e-9);
      lastDist = d;
    }
  });

  it('clamps out-of-range progress', () => {
    const route = new ChamferedRoutePath([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], 3, 1);
    expect(route.getPointAtProgress(-1)).toEqual(route.getPointAtProgress(0));
    expect(route.getPointAtProgress(2)).toEqual(route.getPointAtProgress(1));
  });

  it('degenerates gracefully with fewer than 2 waypoints instead of throwing', () => {
    expect(() => new ChamferedRoutePath([{ x: 5, y: 5 }])).not.toThrow();
    expect(() => new ChamferedRoutePath([])).not.toThrow();
  });
});
