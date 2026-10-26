import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LANE_SPACING,
  computeRouteWaypoints,
  findWorstIntrusion,
  laneOffsetForEdge,
  octilinearBridge,
  type RouteObstacle,
  type SiblingEdge,
} from '../pcbRouter';

/** H, V, or exact 45deg -- the only segment shapes a PCB-style route
 * is ever allowed to draw (Falcon, live-app feedback after Phase 2
 * first shipped: "i want the path to strictly 45 degrees only and
 * horizontal and vertical lines" -- the original version only kept
 * the breakout STUBS octilinear and left the run connecting them as
 * one free-angle line, which read as a freehand diagonal). */
function isOctilinear(a: { x: number; y: number }, b: { x: number; y: number }): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return true;
  return Math.abs(dx) < 1e-6 || Math.abs(dy) < 1e-6 || Math.abs(Math.abs(dx) - Math.abs(dy)) < 1e-6;
}

function expectAllOctilinear(points: { x: number; y: number }[]) {
  for (let i = 0; i < points.length - 1; i++) {
    expect(isOctilinear(points[i]!, points[i + 1]!)).toBe(true);
  }
}

/** The angle a route actually turns through at `points[i]` -- 0 (no
 * turn), 90 (a chamferable right angle), or the sharp 45/135 that
 * ChamferedRoutePath can never bevel without breaking octilinearity
 * (see chamferedPath.ts's own module comment). Used by the lane-hop
 * tests below to check TURN QUALITY, not just octilinearity -- a
 * route can be perfectly octilinear and still look like a spike. */
function turnDegrees(points: { x: number; y: number }[], i: number): number {
  const prev = points[i - 1]!;
  const corner = points[i]!;
  const next = points[i + 1]!;
  const u1 = { x: corner.x - prev.x, y: corner.y - prev.y };
  const u2 = { x: next.x - corner.x, y: next.y - corner.y };
  const l1 = Math.hypot(u1.x, u1.y);
  const l2 = Math.hypot(u2.x, u2.y);
  if (l1 < 1e-9 || l2 < 1e-9) return 0;
  const dot = (u1.x * u2.x + u1.y * u2.y) / (l1 * l2);
  return (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
}

/** True for a 0 or 90 degree turn (no turn at all, or a chamferable
 * right angle) -- false for the 45/135 that reads as a sharp spike.
 * Whether a same-family hop lands on exactly 0 or exactly 90 depends
 * on which way THIS particular lane happens to fan (a lane offset that
 * matches the stub's own diagonal direction merges into 0; one that
 * opposes it lands at 90) -- both are the "fixed" outcome, so the
 * lane-hop tests below check this instead of pinning one exact value. */
function isSmoothTurn(degrees: number): boolean {
  return degrees < 5 || Math.abs(degrees - 90) < 5;
}

describe('octilinearBridge', () => {
  it('passes an already-aligned pair through untouched (no corner introduced where none is needed)', () => {
    expect(octilinearBridge({ x: 0, y: 0 }, { x: 50, y: 0 })).toEqual([{ x: 0, y: 0 }, { x: 50, y: 0 }]);
    expect(octilinearBridge({ x: 0, y: 0 }, { x: 0, y: 50 })).toEqual([{ x: 0, y: 0 }, { x: 0, y: 50 }]);
    expect(octilinearBridge({ x: 0, y: 0 }, { x: 30, y: 30 })).toEqual([{ x: 0, y: 0 }, { x: 30, y: 30 }]);
  });

  it('inserts exactly one corner for an off-axis pair, and every leg is octilinear', () => {
    const bridged = octilinearBridge({ x: 0, y: 0 }, { x: 80, y: 20 });
    expect(bridged).toHaveLength(3);
    expectAllOctilinear(bridged);
  });

  it('the corner is a diagonal leg (adjacent to `a`) plus a straight leg covering the remainder', () => {
    const bridged = octilinearBridge({ x: 0, y: 0 }, { x: 80, y: 20 });
    const corner = bridged[1]!;
    // diagonal leg covers min(|dx|,|dy|) = 20 on both axes
    expect(corner).toEqual({ x: 20, y: 20 });
  });

  it('handles negative deltas the same way', () => {
    const bridged = octilinearBridge({ x: 10, y: 10 }, { x: -40, y: 35 });
    expectAllOctilinear(bridged);
    expect(bridged[0]).toEqual({ x: 10, y: 10 });
    expect(bridged[bridged.length - 1]).toEqual({ x: -40, y: 35 });
  });
});

describe('laneOffsetForEdge', () => {
  it('gives a lone edge between its two nodes exactly 0', () => {
    expect(laneOffsetForEdge('e1', 'A', 'B', [])).toBe(0);
  });

  it('centers a 2-edge group symmetrically around 0', () => {
    const siblings: SiblingEdge[] = [{ edgeId: 'e2', sourceNodeId: 'A', targetNodeId: 'B' }];
    const offsetE1 = laneOffsetForEdge('e1', 'A', 'B', siblings);
    const offsetE2 = laneOffsetForEdge('e2', 'B', 'A', [{ edgeId: 'e1', sourceNodeId: 'A', targetNodeId: 'B' }]);
    expect(Math.abs(offsetE1)).toBeCloseTo(DEFAULT_LANE_SPACING / 2);
    expect(offsetE1).toBeCloseTo(-offsetE2); // opposite sides of center
  });

  it('is deterministic regardless of call order (sorted by edgeId)', () => {
    const siblings: SiblingEdge[] = [
      { edgeId: 'e-b', sourceNodeId: 'A', targetNodeId: 'B' },
      { edgeId: 'e-c', sourceNodeId: 'A', targetNodeId: 'B' },
    ];
    const offset1 = laneOffsetForEdge('e-a', 'A', 'B', siblings);
    const offset2 = laneOffsetForEdge('e-a', 'A', 'B', [...siblings].reverse());
    expect(offset1).toBe(offset2);
  });

  it('ignores edges between a different node pair', () => {
    const siblings: SiblingEdge[] = [{ edgeId: 'e2', sourceNodeId: 'A', targetNodeId: 'C' }];
    expect(laneOffsetForEdge('e1', 'A', 'B', siblings)).toBe(0);
  });

  it('groups A->B and B->A as the same pair', () => {
    const siblings: SiblingEdge[] = [{ edgeId: 'e2', sourceNodeId: 'B', targetNodeId: 'A' }];
    expect(laneOffsetForEdge('e1', 'A', 'B', siblings)).not.toBe(0);
  });
});

describe('findWorstIntrusion', () => {
  it('finds nothing when the segment stays clear of every obstacle', () => {
    const obstacles: RouteObstacle[] = [{ nodeId: 'n1', center: { x: 0, y: 100 }, radius: 10 }];
    expect(findWorstIntrusion({ x: 0, y: 0 }, { x: 100, y: 0 }, obstacles, 5)).toBeUndefined();
  });

  it('detects a segment running straight through an obstacle center', () => {
    const obstacles: RouteObstacle[] = [{ nodeId: 'n1', center: { x: 50, y: 0 }, radius: 10 }];
    const hit = findWorstIntrusion({ x: 0, y: 0 }, { x: 100, y: 0 }, obstacles, 5);
    expect(hit).toBeDefined();
    expect(hit!.obstacle.nodeId).toBe('n1');
    expect(hit!.intrusionDepth).toBeCloseTo(15); // radius(10) + margin(5) - distance(0)
  });

  it('picks the deepest intrusion when several obstacles overlap the run', () => {
    const obstacles: RouteObstacle[] = [
      { nodeId: 'shallow', center: { x: 25, y: 8 }, radius: 10 },
      { nodeId: 'deep', center: { x: 75, y: 0 }, radius: 15 },
    ];
    const hit = findWorstIntrusion({ x: 0, y: 0 }, { x: 100, y: 0 }, obstacles, 5);
    expect(hit!.obstacle.nodeId).toBe('deep');
  });
});

describe('computeRouteWaypoints', () => {
  it('collapses to a clean stub-straight-stub run with no siblings and no obstacles', () => {
    const waypoints = computeRouteWaypoints({
      edgeId: 'e1',
      sourceNodeId: 'A',
      sourceAnchor: { point: { x: 0, y: 0 }, direction: { x: 1, y: 0 } },
      targetNodeId: 'B',
      targetAnchor: { point: { x: 100, y: 0 }, direction: { x: -1, y: 0 } },
      siblingEdges: [],
      obstacles: [],
      breakoutStubLength: 14,
    });
    // sourceAnchor, sourceStubEnd, targetStubEnd, targetAnchor -- the
    // duplicate lane points (offset 0) collapse away via dedupe.
    expect(waypoints).toHaveLength(4);
    expect(waypoints[0]).toEqual({ x: 0, y: 0 });
    expect(waypoints[waypoints.length - 1]).toEqual({ x: 100, y: 0 });
  });

  it('every route is strictly H/V/45 -- the reported bug, directly (skewed node pair, no axis alignment at all)', () => {
    const waypoints = computeRouteWaypoints({
      edgeId: 'e1',
      sourceNodeId: 'A',
      sourceAnchor: { point: { x: 0, y: 0 }, direction: { x: Math.SQRT1_2, y: Math.SQRT1_2 } },
      targetNodeId: 'B',
      targetAnchor: { point: { x: 130, y: 90 }, direction: { x: -1, y: 0 } },
      siblingEdges: [],
      obstacles: [],
      breakoutStubLength: 14,
    });
    expectAllOctilinear(waypoints);
  });

  it('stays strictly octilinear with lane-fanned siblings on a skewed node pair', () => {
    for (const edgeId of ['e1', 'e2', 'e3']) {
      const route = computeRouteWaypoints({
        edgeId,
        sourceNodeId: 'A',
        sourceAnchor: { point: { x: 0, y: 0 }, direction: { x: 1, y: 0 } },
        targetNodeId: 'B',
        targetAnchor: { point: { x: 175, y: 60 }, direction: { x: -1, y: 0 } },
        siblingEdges: ['e1', 'e2', 'e3']
          .filter((id) => id !== edgeId)
          .map((id) => ({ edgeId: id, sourceNodeId: 'A', targetNodeId: 'B' })),
        obstacles: [],
        breakoutStubLength: 14,
      });
      expectAllOctilinear(route);
    }
  });

  it('stays strictly octilinear with an obstacle detour on a skewed node pair', () => {
    const waypoints = computeRouteWaypoints({
      edgeId: 'e1',
      sourceNodeId: 'A',
      sourceAnchor: { point: { x: 0, y: 0 }, direction: { x: 1, y: 0 } },
      targetNodeId: 'B',
      targetAnchor: { point: { x: 140, y: 70 }, direction: { x: -1, y: 0 } },
      siblingEdges: [],
      obstacles: [{ nodeId: 'blocker', center: { x: 70, y: 35 }, radius: 22 }],
      breakoutStubLength: 14,
      obstacleMargin: 6,
    });
    expectAllOctilinear(waypoints);
  });

  it('fans two siblings between the same nodes onto opposite sides of the direct line', () => {
    const base = {
      sourceNodeId: 'A',
      sourceAnchor: { point: { x: 0, y: 0 }, direction: { x: 1, y: 0 } },
      targetNodeId: 'B',
      targetAnchor: { point: { x: 100, y: 0 }, direction: { x: -1, y: 0 } },
      obstacles: [] as RouteObstacle[],
      breakoutStubLength: 14,
    };
    const siblingsForE1: SiblingEdge[] = [{ edgeId: 'e2', sourceNodeId: 'A', targetNodeId: 'B' }];
    const siblingsForE2: SiblingEdge[] = [{ edgeId: 'e1', sourceNodeId: 'A', targetNodeId: 'B' }];
    const route1 = computeRouteWaypoints({ ...base, edgeId: 'e1', siblingEdges: siblingsForE1 });
    const route2 = computeRouteWaypoints({ ...base, edgeId: 'e2', siblingEdges: siblingsForE2 });
    const midY1 = route1[2]!.y; // the lane point right after the source stub
    const midY2 = route2[2]!.y;
    expect(midY1).not.toBeCloseTo(0);
    expect(Math.sign(midY1)).toBe(-Math.sign(midY2));
    // Both ports here face CARDINAL directions (east/west) -- for
    // that case the fan hop is still a pure sideways move (here:
    // vertical, since the run is horizontal), exactly as before the
    // 2026-09-19 diagonal-hop rework (see laneHopForStub's own doc
    // comment): a cardinal stub paired with a cardinal hop already
    // turns at a clean 90 degrees, so there was nothing to fix there.
    expect(route1[1]!.x).toBeCloseTo(route1[2]!.x);
    expect(turnDegrees(route1, 1)).toBeCloseTo(90, 5);
    expect(turnDegrees(route1, 2)).toBeCloseTo(90, 5);
  });

  it("fans a DIAGONAL-facing port's hop into the same 45-degree family as its stub, not a mismatched sideways jog", () => {
    // Falcon, 2026-09-19 ("very weird curves or sharp curves" right
    // where paths meet a node): a diagonal port paired with the OLD
    // pure-sideways hop turned at 45 degrees on both sides of that
    // short hop -- two unchamferable turns bracketing a few-pixel jog,
    // which is what read as a spike. This is the direct regression
    // test for that fix: a source port facing exactly northeast.
    const base = {
      sourceNodeId: 'A',
      sourceAnchor: { point: { x: 0, y: 0 }, direction: { x: Math.SQRT1_2, y: Math.SQRT1_2 } },
      targetNodeId: 'B',
      targetAnchor: { point: { x: 250, y: 70 }, direction: { x: -1, y: 0 } },
      obstacles: [] as RouteObstacle[],
      breakoutStubLength: 22,
    };
    const siblingsForE1: SiblingEdge[] = [{ edgeId: 'e2', sourceNodeId: 'A', targetNodeId: 'B' }];
    const siblingsForE2: SiblingEdge[] = [{ edgeId: 'e1', sourceNodeId: 'A', targetNodeId: 'B' }];
    const route1 = computeRouteWaypoints({ ...base, edgeId: 'e1', siblingEdges: siblingsForE1 });
    const route2 = computeRouteWaypoints({ ...base, edgeId: 'e2', siblingEdges: siblingsForE2 });
    expectAllOctilinear(route1);
    expectAllOctilinear(route2);

    // Endpoints never move -- only the fanning technique changed.
    expect(route1[0]).toEqual({ x: 0, y: 0 });
    expect(route1[route1.length - 1]).toEqual({ x: 250, y: 70 });

    // The turn right off the diagonal stub (index 1) is now 90 degrees
    // -- the hop matches the stub's own diagonal family -- instead of
    // the old sharp 45/135. Same for the turn out of the hop into
    // whatever comes next (index 2).
    expect(isSmoothTurn(turnDegrees(route1, 1))).toBe(true);
    expect(isSmoothTurn(turnDegrees(route1, 2))).toBe(true);
    expect(isSmoothTurn(turnDegrees(route2, 1))).toBe(true);
    expect(isSmoothTurn(turnDegrees(route2, 2))).toBe(true);

    // Still two genuinely separated lanes, opposite sides of the
    // direct line -- the fanning ITSELF is unchanged, only how each
    // end reaches its lane point.
    expect(Math.sign(route1[2]!.y - route1[1]!.y)).toBe(-Math.sign(route2[2]!.y - route2[1]!.y));
  });

  it('inserts a detour that actually clears a blocking node over the WHOLE shifted segment, not just one point', () => {
    const obstacle: RouteObstacle = { nodeId: 'blocker', center: { x: 50, y: 0 }, radius: 20 };
    const waypoints = computeRouteWaypoints({
      edgeId: 'e1',
      sourceNodeId: 'A',
      sourceAnchor: { point: { x: 0, y: 0 }, direction: { x: 1, y: 0 } },
      targetNodeId: 'B',
      targetAnchor: { point: { x: 100, y: 0 }, direction: { x: -1, y: 0 } },
      siblingEdges: [],
      obstacles: [obstacle],
      breakoutStubLength: 14,
      obstacleMargin: 5,
    });
    expectAllOctilinear(waypoints);
    // every segment (not just a single detour waypoint) clears the obstacle
    for (let i = 0; i < waypoints.length - 1; i++) {
      const a = waypoints[i]!;
      const b = waypoints[i + 1]!;
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const lenSq = abx * abx + aby * aby;
      let t = lenSq === 0 ? 0 : ((obstacle.center.x - a.x) * abx + (obstacle.center.y - a.y) * aby) / lenSq;
      t = Math.max(0, Math.min(1, t));
      const closest = { x: a.x + abx * t, y: a.y + aby * t };
      const distance = Math.hypot(closest.x - obstacle.center.x, closest.y - obstacle.center.y);
      expect(distance).toBeGreaterThanOrEqual(obstacle.radius + 5 - 1e-6);
    }
  });

  it('degenerates gracefully rather than throwing when siblings/obstacles are omitted', () => {
    expect(() =>
      computeRouteWaypoints({
        edgeId: 'e1',
        sourceNodeId: 'A',
        sourceAnchor: { point: { x: 0, y: 0 }, direction: { x: 1, y: 0 } },
        targetNodeId: 'B',
        targetAnchor: { point: { x: 10, y: 0 }, direction: { x: -1, y: 0 } },
        siblingEdges: [],
        obstacles: [],
        breakoutStubLength: 14,
      }),
    ).not.toThrow();
  });
});
