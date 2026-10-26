import { describe, expect, it } from 'vitest';
import { settleRoutes } from '../routeSettle';
import { DEFAULT_LANE_SPACING } from '../pcbRouter';
import type { Point } from '../bezier';
import type { EdgeId } from '../../core/types';

/** Same octilinearity contract pcbRouter.test.ts checks -- a settle
 * pass is only allowed to insert/shift points along a segment's own
 * perpendicular axis and re-bridge, both of which are proven
 * octilinear-preserving operations, but this is the end-to-end
 * guarantee that actually matters to a caller. */
function isOctilinear(a: Point, b: Point): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return true;
  return Math.abs(dx) < 1e-6 || Math.abs(dy) < 1e-6 || Math.abs(Math.abs(dx) - Math.abs(dy)) < 1e-6;
}

function expectAllOctilinear(points: Point[]) {
  for (let i = 0; i < points.length - 1; i++) {
    expect(isOctilinear(points[i]!, points[i + 1]!)).toBe(true);
  }
}

function segPointDist(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 1e-9 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = a.x + dx * t;
  const cy = a.y + dy * t;
  return Math.hypot(p.x - cx, p.y - cy);
}

/** Minimum distance between two polylines, by segment-pair check --
 * exact (not sampled), so this is a true "how close do these routes
 * actually get" measurement, not an approximation. */
function minRouteDistance(a: Point[], b: Point[]): number {
  let best = Infinity;
  for (let i = 0; i < a.length - 1; i++) {
    for (let j = 0; j < b.length - 1; j++) {
      // segment-segment distance via both endpoints-to-other-segment,
      // which is exact for the axis-aligned/45deg segments this
      // module only ever produces (no need for the general skew-line
      // case pcbRouter's own tests don't need either).
      const d = Math.min(
        segPointDist(a[i]!, b[j]!, b[j + 1]!),
        segPointDist(a[i + 1]!, b[j]!, b[j + 1]!),
        segPointDist(b[j]!, a[i]!, a[i + 1]!),
        segPointDist(b[j + 1]!, a[i]!, a[i + 1]!),
      );
      if (d < best) best = d;
    }
  }
  return best;
}

describe('settleRoutes', () => {
  it('is a no-op when no two edges run close together', () => {
    const routes = new Map<EdgeId, Point[]>([
      ['a', [{ x: 0, y: 0 }, { x: 100, y: 0 }]],
      ['b', [{ x: 0, y: 200 }, { x: 100, y: 200 }]],
    ]);
    const settled = settleRoutes(routes);
    expect(settled.get('a')).toEqual(routes.get('a'));
    expect(settled.get('b')).toEqual(routes.get('b'));
  });

  it('separates two distinct edges that run coincident along the same line for a real stretch', () => {
    // A genuine corridor: both routes travel the same horizontal line
    // y=0 over an overlapping span -- exactly the "edges to different
    // destinations happening to bundle" case Falcon reported
    // (distinct from a momentary crossing, which this module does not
    // claim to fix -- see routeSettle.ts's own scope note).
    const routes = new Map<EdgeId, Point[]>([
      ['a', [{ x: 0, y: 0 }, { x: 100, y: 0 }]],
      ['b', [{ x: 20, y: 0 }, { x: 150, y: 0 }]],
    ]);
    const before = minRouteDistance(routes.get('a')!, routes.get('b')!);
    expect(before).toBe(0); // truly coincident before settling

    const settled = settleRoutes(routes);
    const a = settled.get('a')!;
    const b = settled.get('b')!;

    // Endpoints -- where a route actually plugs into a port -- never move.
    expect(a[0]).toEqual({ x: 0, y: 0 });
    expect(a[a.length - 1]).toEqual({ x: 100, y: 0 });
    expect(b[0]).toEqual({ x: 20, y: 0 });
    expect(b[b.length - 1]).toEqual({ x: 150, y: 0 });

    expectAllOctilinear(a);
    expectAllOctilinear(b);

    // The shift is an insertion either side of the original corridor
    // segment (endpoints stay put, the RUN in between moves) -- so
    // the thing settling actually promises is that the two routes'
    // interior "lane" segments end up laneSpacing apart, not that
    // every point on the whole polyline (including each route's own
    // unmoved port stub, which can legitimately sit close to the
    // OTHER route's new lane) clears that distance. Centered 2-way
    // fan: one lane at -laneSpacing/2, the other at +laneSpacing/2.
    expect(a.length).toBe(4);
    expect(b.length).toBe(4);
    expect(a[1]!.y).toBeCloseTo(-DEFAULT_LANE_SPACING / 2, 5);
    expect(a[2]!.y).toBeCloseTo(-DEFAULT_LANE_SPACING / 2, 5);
    expect(b[1]!.y).toBeCloseTo(DEFAULT_LANE_SPACING / 2, 5);
    expect(b[2]!.y).toBeCloseTo(DEFAULT_LANE_SPACING / 2, 5);
  });

  it('fans 3+ distinct edges bundled in the same corridor into separate parallel lanes, centered', () => {
    const routes = new Map<EdgeId, Point[]>([
      ['a', [{ x: 0, y: 0 }, { x: 100, y: 0 }]],
      ['b', [{ x: 10, y: 0 }, { x: 110, y: 0 }]],
      ['c', [{ x: 20, y: 0 }, { x: 120, y: 0 }]],
    ]);
    const settled = settleRoutes(routes);
    const a = settled.get('a')!;
    const b = settled.get('b')!;
    const c = settled.get('c')!;
    for (const r of [a, b, c]) expectAllOctilinear(r);

    // Endpoints preserved for every one of the three.
    expect(a[0]).toEqual({ x: 0, y: 0 });
    expect(b[0]).toEqual({ x: 10, y: 0 });
    expect(c[0]).toEqual({ x: 20, y: 0 });

    // Centered fan: with 3 distinct edges (alphabetical slot order,
    // same convention laneOffsetForEdge already uses), the middle one
    // (b) stays exactly on the original line -- its offset is zero,
    // so applyClusterShifts skips the insertion entirely and it comes
    // back byte-for-byte unchanged -- and the outer two move by one
    // lane spacing to either side, ending up 2 lane-spacings apart.
    expect(b).toEqual(routes.get('b'));
    expect(a[1]!.y).toBeCloseTo(-DEFAULT_LANE_SPACING, 5);
    expect(c[1]!.y).toBeCloseTo(DEFAULT_LANE_SPACING, 5);
  });

  it('never grows a route past what a single shift can add, even when many segments could cluster (regression: prior multi-pass version could oscillate a route into dozens of extra points)', () => {
    // A deliberately busy case: several parallel, overlapping,
    // same-direction segments from different edges stacked at
    // increasing offsets, which used to feed right back into another
    // "corridor" after being shifted once, and again, under the old
    // iterate-to-convergence design.
    const routes = new Map<EdgeId, Point[]>();
    for (let i = 0; i < 6; i++) {
      routes.set(`e${i}`, [
        { x: i * 2, y: 0 },
        { x: 100 + i * 2, y: 0 },
      ]);
    }
    const settled = settleRoutes(routes);
    for (const [edgeId, original] of routes) {
      const result = settled.get(edgeId)!;
      // One pass, one optional shift per segment: at most 2 extra
      // points spliced in per original segment.
      expect(result.length).toBeLessThanOrEqual(original.length + 2);
      expectAllOctilinear(result);
      expect(result[0]).toEqual(original[0]);
      expect(result[result.length - 1]).toEqual(original[original.length - 1]);
    }
  });

  it('does not mutate the input map or its point arrays', () => {
    const original: Point[] = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
    const routes = new Map<EdgeId, Point[]>([
      ['a', original],
      ['b', [{ x: 20, y: 0 }, { x: 150, y: 0 }]],
    ]);
    settleRoutes(routes);
    expect(routes.get('a')).toBe(original);
    expect(original).toEqual([{ x: 0, y: 0 }, { x: 100, y: 0 }]);
  });
});
