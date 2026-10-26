// PCB-style route geometry (2026-09-18 routing/layers/elevator build
// prompt, Phase 1). A ChamferedRoutePath is an EdgePath (same contract
// bezier.ts's BezierPath/MultiSegmentPath already satisfy) built from
// an ordered list of straight-line waypoints instead of a bow curve --
// the geometry `routeKind: 'pcb'` edges use (types.ts's EdgeDef), while
// `routeKind: 'bezier'`/undefined edges keep using the existing curve
// classes untouched.
//
// Every RIGHT-ANGLE corner between two straight segments is cut at
// 45° -- a short diagonal bevel, not a rounded arc, matching the
// reference schematic's PCB-trace look rather than a smooth pipe bend.
// waypoints[0] and waypoints[last] are assumed to already be the
// source/target BREAKOUT points (the router in Phase 2 is what walks a
// fixed distance off the node's anchor before handing this class
// anything) -- this class's own job is just to never let a corner cut
// eat into that stub: the first and last segment each keep at least
// `breakoutStubLength` of straight, uncut run next to the port they
// leave/enter, exactly like the reference schematic's "bends do not
// happen right at the port itself". A corner with no room for its full
// chamfer radius (a short segment, or too close to a stub) falls back
// to a sharp corner instead of distorting the stub -- never a
// self-crossing cut.
//
// 2026-09-18, reworked same day after Falcon's live-app feedback that
// routed paths looked like freehand diagonals instead of strict 45°/H/V
// PCB traces: Phase 2's router now hands this class ONLY octilinear
// waypoints (every raw segment already H, V, or exact 45°). An
// equal-distance bevel cut is itself octilinear ONLY when the corner
// it's cutting is a 90° turn (two perpendicular octilinear directions
// always bisect to a third octilinear direction) -- cutting a 45° or
// 135° turn the same way produces a cut segment at 22.5°/67.5°, which
// would silently reintroduce the exact freehand-diagonal bug this
// rework exists to fix. A 45°/135° corner is already the minimal PCB
// bend on its own (one diagonal leg meeting one straight leg, or two
// diagonals) and needs no further cutting, so this function only
// chamfers 90°-turn corners now and leaves every other corner sharp --
// see isRightAngleTurn below.
//
// Reuses BezierPath/MultiSegmentPath by composition rather than
// reimplementing arc-length sampling: every chamfered segment is a
// bow=0 (dead straight) curveBetween, and MultiSegmentPath already
// walks a chain of those as one seamless 0-1 progress space. Nothing
// downstream (SimEngine's item interpolation, hit-testing, the speed-
// lock length lookup) needs to know this is a ChamferedRoutePath and
// not a MultiSegmentPath -- same drop-in-EdgePath shape the file's own
// MultiSegmentPath doc comment already describes.

import type { EdgePath, Point } from './bezier';
import { MultiSegmentPath } from './bezier';

/** How far a 45°-cut corner reaches back along each adjacent segment,
 * in Floor-layer world units, when there's room for it. */
export const DEFAULT_CHAMFER_RADIUS = 10;

/** Minimum straight, uncut run a route must keep immediately off a
 * port before the first chamfer is allowed to start (and immediately
 * before the port it lands on) -- the reference schematic's "breakout
 * stub before any bend".
 *
 * 2026-09-19 (Falcon, live-app feedback: "very weird curves or sharp
 * curves" right where paths meet a node): raised from 14 -- pcbRouter.ts's
 * own sibling lane-offset (see computeRouteWaypoints there) plants its
 * sideways shift right at the END of this stub, as its own short
 * segment (as little as half a DEFAULT_LANE_SPACING, i.e. 4 units). At
 * the old 14px length that second kink landed close enough to the
 * first one that they read as a single pinched zigzag jammed against
 * the node -- not a chamfering bug (a 45 degree turn genuinely can't
 * be bevelled without breaking the octilinear rule, see the module
 * comment above), just not enough clear straight run for the two
 * bends to visually separate. Matched to NODE_RADIUS (floorLayout.ts)
 * so the stub reads as a deliberate lead-out about as long as the
 * node itself, not an arbitrary tuning number. */
export const DEFAULT_BREAKOUT_STUB_LENGTH = 22;

function unitVector(from: Point, to: Point): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return { x: 0, y: 0 };
  return { x: dx / len, y: dy / len };
}

function segmentLength(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Turns an ordered waypoint list into the actual polyline a route
 * draws -- every interior waypoint (a corner the router introduced for
 * lane separation or node avoidance) replaced by a short 45° cut
 * instead of a sharp vertex, EXCEPT where there's no room for one.
 * Exported (not just used internally) so Phase 2's router, and tests,
 * can reason about the same cut points the rendered path will use. */
export function buildChamferedPolyline(
  waypoints: Point[],
  chamferRadius: number = DEFAULT_CHAMFER_RADIUS,
  breakoutStubLength: number = DEFAULT_BREAKOUT_STUB_LENGTH,
): Point[] {
  if (waypoints.length < 3) return waypoints.slice(); // 0 or 1 corners -- nothing to cut

  const segCount = waypoints.length - 1;
  const lengths: number[] = [];
  for (let i = 0; i < segCount; i++) lengths.push(segmentLength(waypoints[i]!, waypoints[i + 1]!));

  const lastCornerIndex = waypoints.length - 2;
  const out: Point[] = [waypoints[0]!];
  for (let i = 1; i <= lastCornerIndex; i++) {
    const prev = waypoints[i - 1]!;
    const corner = waypoints[i]!;
    const next = waypoints[i + 1]!;
    const inLen = lengths[i - 1]!;
    const outLen = lengths[i]!;

    const inUnit = unitVector(prev, corner);
    const outUnit = unitVector(corner, next);

    // isRightAngleTurn: dot product of two octilinear unit vectors is
    // 1/0.707/0/-0.707/-1 for a 0/45/90/135/180 degree turn respectively
    // -- these are well separated (>=0.29 apart), so a loose threshold
    // reliably tells a 90-degree turn (dot ~ 0) from every other one.
    // Only a 90-degree turn's equal-distance bevel lands back on an
    // octilinear direction (see the module comment); every other turn
    // is left as a sharp vertex -- it's already the minimal PCB bend.
    const turnDot = inUnit.x * outUnit.x + inUnit.y * outUnit.y;
    const isRightAngleTurn = Math.abs(turnDot) < 0.3;

    // The segment carrying a port's breakout stub can't be shortened
    // below breakoutStubLength by a cut; every other segment just
    // can't have more than half of itself eaten (or the two cuts on a
    // short segment would cross past each other).
    const inRoom = i === 1 ? inLen - breakoutStubLength : inLen / 2;
    const outRoom = i === lastCornerIndex ? outLen - breakoutStubLength : outLen / 2;
    const dist = isRightAngleTurn ? Math.max(0, Math.min(chamferRadius, inRoom, outRoom)) : 0;

    if (dist === 0) {
      out.push(corner); // not a right-angle turn, or no room -- sharp corner instead
      continue;
    }

    out.push({ x: corner.x - inUnit.x * dist, y: corner.y - inUnit.y * dist });
    out.push({ x: corner.x + outUnit.x * dist, y: corner.y + outUnit.y * dist });
  }
  out.push(waypoints[waypoints.length - 1]!);
  return out;
}

/** An EdgePath walking an ordered chain of straight, 45°-chamfered
 * segments -- the `routeKind: 'pcb'` counterpart to BezierPath/
 * MultiSegmentPath. `waypoints` must have at least 2 points (the
 * source and target breakout points at minimum); anything shorter
 * degenerates to a zero-length path at the first point, same
 * defensive convention MultiSegmentPath uses for zero segments. */
export class ChamferedRoutePath implements EdgePath {
  readonly totalLength: number;
  private readonly inner: MultiSegmentPath;

  constructor(
    waypoints: Point[],
    chamferRadius: number = DEFAULT_CHAMFER_RADIUS,
    breakoutStubLength: number = DEFAULT_BREAKOUT_STUB_LENGTH,
  ) {
    const safeWaypoints = waypoints.length >= 2 ? waypoints : [waypoints[0] ?? { x: 0, y: 0 }, waypoints[0] ?? { x: 0, y: 0 }];
    const polyline = buildChamferedPolyline(safeWaypoints, chamferRadius, breakoutStubLength);
    const bows = new Array(Math.max(1, polyline.length - 1)).fill(0);
    this.inner = new MultiSegmentPath(polyline.length >= 2 ? polyline : [polyline[0]!, polyline[0]!], bows);
    this.totalLength = this.inner.totalLength;
  }

  getPointAtProgress(progress: number): Point {
    return this.inner.getPointAtProgress(progress);
  }

  getTangentAngleAtProgress(progress: number): number {
    return this.inner.getTangentAngleAtProgress(progress);
  }
}
