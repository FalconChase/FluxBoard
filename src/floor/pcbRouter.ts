// PCB-style route PLANNING (2026-09-18 routing/layers/elevator build
// prompt, Phase 2; reworked same day after Falcon's live-app feedback:
// "i want the path to strictly 45 degrees only and horizontal and
// vertical lines" -- the original version only guaranteed the BREAKOUT
// STUBS were octilinear (they follow a port's own fixed compass
// direction) and left the run connecting the two stubs as one free-
// angle straight line, which is why it looked like a freehand diagonal
// instead of a PCB trace. Every segment this module ever hands to
// Phase 1's ChamferedRoutePath is now constrained to one of the 8
// compass directions (0/45/90/135/180/225/270/315) -- horizontal,
// vertical, or exact 45° diagonal, never anything in between. Three
// concerns, kept deliberately separate:
//
//  - OCTILINEAR BRIDGING: connects any two points with the *shortest*
//    path built only from H/V/45 segments -- one diagonal leg covering
//    min(|dx|,|dy|), one straight leg covering the rest, in that order
//    (diagonal leg adjacent to the first point). Already-aligned pairs
//    (same x, same y, or |dx|==|dy|) pass through as a single segment,
//    no corner introduced where none is needed.
//  - LANE ASSIGNMENT: when more than one item/signal edge connects the
//    SAME pair of nodes (redundant wiring, a distributor with two
//    outputs to the same buffer, etc.), each one's post-stub run gets
//    fanned out into its own parallel lane rather than drawing on top
//    of its siblings -- centered around the direct node-to-node line
//    (a group of 3 fans -1, 0, +1 lane widths; a group of 2 fans
//    -0.5, +0.5). Both stub ends get shifted by the SAME signed amount
//    along a cardinal fan axis (X or Y, whichever is more perpendicular
//    to the run's dominant direction, rather than "perpendicular to the
//    run" -- the run itself isn't necessarily octilinear before
//    bridging, so a true perpendicular could point anywhere) -- that
//    equal shift is what keeps sibling lanes running parallel and
//    separated at BOTH ends, not just converging near one of them.
//
//    2026-09-19 (Falcon, live-app feedback: routes meeting a shared
//    node showed a pinched little "V" right at the port): the fan used
//    to reach its lane point via a pure sideways hop, perpendicular to
//    the run -- structurally sound, but a SEPARATE segment sitting
//    between two OTHER turns (the stub's own fixed direction on one
//    side, the bridge's own first diagonal leg on the other), neither
//    of which is a 90-degree turn it can share a direction with. Two
//    back-to-back 45-degree turns bracketing a few-pixel sideways jog
//    is exactly what read as a spike. Now the fan hop is itself a 45°
//    DIAGONAL that makes forward progress toward the other end while
//    still landing on the exact same fan-axis offset a pure sideways
//    hop would -- see laneDiagonalHop below. That either merges
//    cleanly into the bridge's own diagonal leg (no extra turn at all)
//    or, worst case, meets it at a gentler angle than a sideways jog
//    ever could, without changing the lane separation itself one bit.
//    Falls back to the old sideways-only hop when the two stubs aren't
//    far enough apart for both ends' diagonal hops to have room.
//  - NODE AVOIDANCE: if the (now-bridged, octilinear) middle run would
//    cut through a THIRD node's body, the ONE offending segment is
//    replaced by a small parallel channel around it -- both of that
//    segment's endpoints pushed along whichever octilinear direction
//    is perpendicular to it, far enough that the push axis alone
//    clears the obstacle's margin (Euclidean distance to a point is
//    always >= either axis's component distance, so clearing one axis
//    by `clearance` guarantees the true 2D clearance too, over the
//    segment's ENTIRE length, not just its closest point -- see
//    routeMiddleRun's own doc comment for why shifting both endpoints,
//    not just inserting one point, is what makes that guarantee hold).
//    Only ever one detour, one check -- if several unrelated nodes all
//    happen to block the same run, only the worst intrusion gets fixed
//    (an explicit, documented non-goal, not an oversight: fixing every
//    simultaneous blocker is exactly the rip-up/reroute-shaped problem
//    this heuristic was chosen to avoid).
//
// A junction-node feature (Falcon's own idea, floated during the
// design conversation for this build, for later) could plug in as
// another waypoint source without a redesign -- this module's contract
// is already just "anchors + obstacles + siblings in, waypoints out".
//
// Dock edges never reach this module at all (FloorLayout's Phase 4
// wiring keeps them on the existing seam/curve path entirely, same as
// every other routing concern in this build) -- every edgeId this file
// touches is assumed to already be a real routed item/signal edge.

import type { EdgeId, NodeId } from '../core/types';
import type { Point } from './bezier';

export const DEFAULT_LANE_SPACING = 8;
export const DEFAULT_OBSTACLE_MARGIN = 6;

/** Below this, two coordinates are treated as equal -- floating-point
 * slop from repeated addScaled/unitVector math, never a real gap. */
const EPSILON = 1e-6;

/** The minimal facts about one OTHER edge needed for lane grouping --
 * callers (FloorLayout, in Phase 4) build this list by filtering
 * GraphModel's edges down to routed item/signal edges (never dock)
 * and dropping the edge being routed itself. */
export interface SiblingEdge {
  edgeId: EdgeId;
  sourceNodeId: NodeId;
  targetNodeId: NodeId;
}

/** A node body this route must not cut through. `radius` is the
 * caller's own NODE_RADIUS (plus whatever margin it wants baked in) --
 * this module has no opinion on node geometry beyond "a circle to stay
 * out of". */
export interface RouteObstacle {
  nodeId: NodeId;
  center: Point;
  radius: number;
}

export interface RouteAnchor {
  point: Point;
  /** Unit vector pointing OUTWARD from the node body at this anchor --
   * octagonPortAnchor's own angle convention (skin/octagon.ts), just
   * as a unit vector instead of an angle so this module never needs to
   * re-derive trig from a portIndex. Always one of the 8 octilinear
   * directions, since every octagon port sits at a 45° increment. */
  direction: Point;
}

export interface RouteRequest {
  edgeId: EdgeId;
  sourceNodeId: NodeId;
  sourceAnchor: RouteAnchor;
  targetNodeId: NodeId;
  targetAnchor: RouteAnchor;
  /** Every OTHER routed item/signal edge in the graph (dock excluded,
   * this edge excluded) -- used for lane grouping only. */
  siblingEdges: SiblingEdge[];
  /** Every OTHER node's body (source/target excluded) -- used for
   * avoidance only. */
  obstacles: RouteObstacle[];
  breakoutStubLength: number;
  laneSpacing?: number;
  obstacleMargin?: number;
}

/** Node ids are plain strings (core/types.ts) with no documented
 * character restrictions, so "::" is a heuristic separator, not a
 * guaranteed-unique one -- an id containing "::" could in principle
 * collide with another pairing. Acceptable here: this key is only ever
 * used to GROUP edges for a purely cosmetic lane offset, never to
 * identify or look one up, so a false-positive grouping in a
 * vanishingly unlikely id collision just means two unrelated edges
 * share a lane fan -- never a correctness bug. */
function unordered(a: NodeId, b: NodeId): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

function unitVector(from: Point, to: Point): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return { x: 0, y: 0 };
  return { x: dx / len, y: dy / len };
}

/** Rotates a unit vector 90°. Applied only to vectors that are already
 * one of the 8 octilinear directions (a segment's own direction, or a
 * lane's fan axis) -- rotating any multiple of 45° by 90° lands on
 * another multiple of 45°, so the result is always octilinear too. */
function perpendicular(direction: Point): Point {
  return { x: -direction.y, y: direction.x };
}

function addScaled(p: Point, direction: Point, distance: number): Point {
  return { x: p.x + direction.x * distance, y: p.y + direction.y * distance };
}

function pointsEqual(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) < EPSILON && Math.abs(a.y - b.y) < EPSILON;
}

/** Connects `a` to `b` using only octilinear (H/V/45°) segments -- the
 * shortest such path is always exactly one diagonal leg (covering
 * min(|dx|,|dy|) on both axes at once) plus one straight leg (covering
 * whatever's left on the dominant axis), so this never returns more
 * than a single extra corner. The diagonal leg is placed adjacent to
 * `a`: a deterministic, simple default (every route in this build
 * picks it the same way, so sibling routes stay visually consistent)
 * rather than a stylistic choice made per call. Pairs already aligned
 * to one of the 8 directions (same x, same y, or |dx|==|dy|) pass
 * through untouched -- no corner introduced where none is needed. */
export function octilinearBridge(a: Point, b: Point): Point[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) < EPSILON && Math.abs(dy) < EPSILON) return [a];
  if (Math.abs(dx) < EPSILON || Math.abs(dy) < EPSILON || Math.abs(Math.abs(dx) - Math.abs(dy)) < EPSILON) {
    return [a, b];
  }
  const diag = Math.min(Math.abs(dx), Math.abs(dy));
  const corner = { x: a.x + diag * Math.sign(dx), y: a.y + diag * Math.sign(dy) };
  return [a, corner, b];
}

/** Chains octilinearBridge across an ordered list of "must visit"
 * points, one hop per consecutive pair, without ever duplicating the
 * shared point at each join. Idempotent on a pair that's already
 * octilinear (bridge returns it unchanged) -- safe to call on a list
 * that's already half-aligned, e.g. re-bridging after a detour point
 * gets spliced into an otherwise-clean run. */
function bridgeChain(points: Point[]): Point[] {
  if (points.length === 0) return [];
  const out: Point[] = [points[0]!];
  for (let i = 1; i < points.length; i++) {
    const hop = octilinearBridge(out[out.length - 1]!, points[i]!);
    for (let j = 1; j < hop.length; j++) out.push(hop[j]!);
  }
  return out;
}

/** This edge's signed lane offset, in world units, among every OTHER
 * edge that connects the exact same pair of nodes (direction-agnostic
 * -- A-B and B-A share a lane group, same as two real wires run
 * between the same two components would). Centered on 0: a lone edge
 * between its two nodes always gets exactly 0 (no offset, no
 * unnecessary bend). Deterministic across calls/reloads because the
 * group is sorted by edgeId, not by creation or call order. */
export function laneOffsetForEdge(
  edgeId: EdgeId,
  sourceNodeId: NodeId,
  targetNodeId: NodeId,
  siblingEdges: SiblingEdge[],
  laneSpacing: number = DEFAULT_LANE_SPACING,
): number {
  const key = unordered(sourceNodeId, targetNodeId);
  const group = siblingEdges
    .filter((sibling) => unordered(sibling.sourceNodeId, sibling.targetNodeId) === key)
    .map((sibling) => sibling.edgeId);
  group.push(edgeId);
  group.sort();
  const index = group.indexOf(edgeId);
  const slot = index - (group.length - 1) / 2;
  return slot * laneSpacing;
}

/** Which cardinal axis (pure X or pure Y -- never diagonal) a lane fan
 * should offset along for a run spanning `dx`,`dy`: whichever axis is
 * more perpendicular to the run's own dominant direction, so parallel
 * lanes read as a horizontal run fanned vertically, or a vertical run
 * fanned horizontally, the familiar PCB "channel" look. A cardinal
 * choice (rather than true-perpendicular-to-the-run) is what keeps the
 * fan itself octilinear even before the run between the fanned points
 * gets bridged. */
function cardinalFanAxis(dx: number, dy: number): Point {
  return Math.abs(dx) >= Math.abs(dy) ? { x: 0, y: 1 } : { x: 1, y: 0 };
}

/** The 45-degree hop one stub end takes to reach its fanned lane
 * point (see the module comment's 2026-09-19 note above) -- lands on
 * the exact same fanAxis-component as a plain `addScaled(stubEnd,
 * fanAxis, laneOffset)` sideways hop would (so lane separation is
 * unchanged), but ALSO advances `|laneOffset|` world units along the
 * run's own dominant axis, in the direction `axisSign` says this end
 * should move (+1: source moving toward the target; -1: target moving
 * back toward the source -- same magnitude either way, so both ends
 * eat into the middle run symmetrically). forward + fanAxis*lateralSign
 * is always exactly one of the 4 diagonal unit vectors scaled by
 * √2 (each component is ±1), so multiplying by `|laneOffset|` directly
 * -- no separate normalize step -- gives a vector whose fanAxis
 * projection is exactly laneOffset. Never returns a zero vector: a
 * lane hop is only ever computed when laneOffset !== 0. */
function laneDiagonalHop(fanAxis: Point, dominantIsX: boolean, axisSign: number, laneOffset: number): Point {
  const lateralSign = Math.sign(laneOffset);
  const forward = dominantIsX ? { x: axisSign, y: 0 } : { x: 0, y: axisSign };
  const magnitude = Math.abs(laneOffset);
  return {
    x: (forward.x + fanAxis.x * lateralSign) * magnitude,
    y: (forward.y + fanAxis.y * lateralSign) * magnitude,
  };
}

/** Picks this ONE end's hop -- diagonal or plain sideways -- to match
 * whichever family its OWN port direction already belongs to, so the
 * stub-to-hop turn always lands on 0/90/180 degrees (chamferable or no
 * turn at all), never the 45/135 a mismatched pairing produces (two
 * unit vectors both drawn from the same family -- both cardinal, or
 * both diagonal -- always dot to exactly -1, 0, or 1; only a
 * cardinal-vs-diagonal pairing lands at the in-between ±0.707 that
 * reads as a sharp corner). A port with a CARDINAL facing (one
 * component exactly 0 -- most ordinary horizontal/vertical layouts)
 * gets the original sideways-only hop, unchanged from before this
 * rework: that was already the smooth case (see the module comment's
 * PRE-2026-09-19 history), so there's nothing to fix there. A port
 * with a DIAGONAL facing gets the new laneDiagonalHop instead -- but
 * only when `hasForwardRoom` says both ends actually have room for a
 * forward-progressing hop (computeRouteWaypoints's own check, shared
 * across both ends since it depends on the pair's total consumption,
 * not just this one); without room it falls back to the plain sideways
 * hop too, same graceful degrade the rest of this module already uses
 * for "not enough room" cases. */
function laneHopForStub(
  stubDirection: Point,
  fanAxis: Point,
  dominantIsX: boolean,
  axisSign: number,
  laneOffset: number,
  hasForwardRoom: boolean,
): Point {
  const stubIsDiagonal = stubDirection.x !== 0 && stubDirection.y !== 0;
  if (stubIsDiagonal && hasForwardRoom) {
    return laneDiagonalHop(fanAxis, dominantIsX, axisSign, laneOffset);
  }
  return { x: fanAxis.x * laneOffset, y: fanAxis.y * laneOffset };
}

function closestPointOnSegment(a: Point, b: Point, p: Point): Point {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq === 0) return a;
  let t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return { x: a.x + abx * t, y: a.y + aby * t };
}

/** The single worst node-body intrusion the straight run from `a` to
 * `b` makes, if any -- "worst" meaning the deepest cut into an
 * obstacle's protected radius, not merely the first one along the
 * segment, since that's the one detour that matters most when several
 * happen to overlap (see the module comment's documented non-goal:
 * this never tries to clear more than one). */
export function findWorstIntrusion(
  a: Point,
  b: Point,
  obstacles: RouteObstacle[],
  margin: number = DEFAULT_OBSTACLE_MARGIN,
): { obstacle: RouteObstacle; closest: Point; intrusionDepth: number } | undefined {
  let worst: { obstacle: RouteObstacle; closest: Point; intrusionDepth: number } | undefined;
  for (const obstacle of obstacles) {
    const closest = closestPointOnSegment(a, b, obstacle.center);
    const clearance = obstacle.radius + margin;
    const distance = Math.hypot(closest.x - obstacle.center.x, closest.y - obstacle.center.y);
    if (distance >= clearance) continue;
    const intrusionDepth = clearance - distance;
    if (!worst || intrusionDepth > worst.intrusionDepth) {
      worst = { obstacle, closest, intrusionDepth };
    }
  }
  return worst;
}

/** Same search as findWorstIntrusion, but over every segment of an
 * already-bridged (octilinear) polyline rather than a single a-to-b
 * line -- the middle run is now 1-2 segments after bridging, and a
 * node could in principle sit against either one. Still only ever
 * reports the single worst hit across the whole polyline, same
 * one-detour scope as the rest of this module. */
function findWorstIntrusionAlongPolyline(
  points: Point[],
  obstacles: RouteObstacle[],
  margin: number,
): { segmentIndex: number; obstacle: RouteObstacle; closest: Point; intrusionDepth: number } | undefined {
  let worst: { segmentIndex: number; obstacle: RouteObstacle; closest: Point; intrusionDepth: number } | undefined;
  for (let i = 0; i < points.length - 1; i++) {
    const hit = findWorstIntrusion(points[i]!, points[i + 1]!, obstacles, margin);
    if (hit && (!worst || hit.intrusionDepth > worst.intrusionDepth)) {
      worst = { segmentIndex: i, ...hit };
    }
  }
  return worst;
}

/** Bridges `sourceLanePoint` to `targetLanePoint` (already octilinear
 * on its own), then, if that run cuts through a node body, replaces
 * the ONE offending segment with a small parallel "channel" around it
 * -- both of that segment's own endpoints pushed sideways along
 * whichever octilinear direction is perpendicular to it, by enough
 * that the push axis alone clears the obstacle's radius+margin (a
 * point's true 2D distance from a circle's center is never less than
 * the component of that distance along any single axis, so clearing
 * one axis by `clearance` guarantees the real clearance too).
 *
 * Shifting BOTH endpoints by the identical push vector, rather than
 * inserting a single detour point at the closest approach and
 * re-bridging around it, is what makes this actually safe: a straight
 * segment's distance along its own perpendicular axis is constant
 * along its whole length, so translating the whole segment by the
 * push amount clears the obstacle over its ENTIRE length, not just at
 * the one point that was closest -- re-bridging a single inserted
 * point can (and, empirically, did during this rework) swing a new
 * corner back closer to the obstacle than the original segment ever
 * was, since bridging picks the shortest octilinear path with no idea
 * an obstacle exists. The two connecting jogs (original endpoint ->
 * shifted endpoint) and the shifted middle segment are each already
 * exactly octilinear by construction -- a push along a perpendicular-
 * to-octilinear axis, and a parallel translate of an already-
 * octilinear segment, both stay octilinear -- so no re-bridging is
 * actually required, but bridgeChain still runs over the result as a
 * defensive no-op pass rather than trusting that invariant silently. */
/** Only ever one detour, one check -- matches the rest of this
 * module's documented scope ("no global rip-up-and-reroute, no
 * search, one pass, one optional detour"). An obstacle sitting close
 * enough to a JOINT between two bridged segments, or right against a
 * node's own breakout stub (which this function never even sees --
 * routeMiddleRun only runs on the run BETWEEN the two stubs), can
 * still leave a route cutting close after this one pass; that's the
 * same accepted, documented non-goal the rest of this module already
 * carries for "several unrelated nodes all happen to block the same
 * run" -- not a regression this rework introduced. What this rework
 * DOES fix is the previous version's actual bug: a single inserted
 * detour point, re-bridged around, could (and did, in testing) swing
 * a brand-new corner back closer to the obstacle than the original
 * segment ever was, since bridging picks the shortest octilinear path
 * with no idea an obstacle exists. Shifting the WHOLE offending
 * segment sideways instead -- see applyDetour below -- clears it over
 * its entire length, not just at one point, which is the strongest
 * guarantee a single local pass can make. */
function routeMiddleRun(
  sourceLanePoint: Point,
  targetLanePoint: Point,
  obstacles: RouteObstacle[],
  obstacleMargin: number,
): Point[] {
  const points = octilinearBridge(sourceLanePoint, targetLanePoint);
  const worst = findWorstIntrusionAlongPolyline(points, obstacles, obstacleMargin);
  if (!worst) return points;
  return applyDetour(points, worst, obstacleMargin);
}

/** Replaces the one offending segment (`worst.segmentIndex` in
 * `points`) with a small parallel "channel" around it -- both of that
 * segment's own endpoints pushed sideways along whichever octilinear
 * direction is perpendicular to it, by enough that the push axis
 * alone clears the obstacle's radius+margin (a point's true 2D
 * distance from a circle's center is never less than the component of
 * that distance along any single axis, so clearing one axis by
 * `clearance` guarantees the real clearance too).
 *
 * Shifting BOTH endpoints by the identical push vector, rather than
 * inserting a single detour point at the closest approach and
 * re-bridging around it, is what makes this actually safe: a straight
 * segment's distance along its own perpendicular axis is constant
 * along its whole length, so translating the whole segment by the
 * push amount clears the obstacle over its ENTIRE length, not just at
 * the one point that was closest -- re-bridging a single inserted
 * point can (and, empirically, did during this rework) swing a new
 * corner back closer to the obstacle than the original segment ever
 * was, since bridging picks the shortest octilinear path with no idea
 * an obstacle exists. The two connecting jogs (original endpoint ->
 * shifted endpoint) and the shifted middle segment are each already
 * exactly octilinear by construction -- a push along a perpendicular-
 * to-octilinear axis, and a parallel translate of an already-
 * octilinear segment, both stay octilinear -- so no re-bridging is
 * actually required, but bridgeChain still runs over the result as a
 * defensive no-op pass rather than trusting that invariant silently. */
function applyDetour(
  points: Point[],
  worst: { segmentIndex: number; obstacle: RouteObstacle; closest: Point; intrusionDepth: number },
  obstacleMargin: number,
): Point[] {
  const segA = points[worst.segmentIndex]!;
  const segB = points[worst.segmentIndex + 1]!;
  const segmentDirection = unitVector(segA, segB);
  const pushAxis = perpendicular(segmentDirection);

  const rel = { x: worst.closest.x - worst.obstacle.center.x, y: worst.closest.y - worst.obstacle.center.y };
  const currentAxisDistance = Math.abs(rel.x * pushAxis.x + rel.y * pushAxis.y);
  const clearance = worst.obstacle.radius + obstacleMargin;
  // +0.5 world units of slack past the exact clearance boundary, so
  // the route doesn't sit flush against the obstacle's own margin.
  const pushAmount = Math.max(0, clearance - currentAxisDistance) + 0.5;
  const sideSign = rel.x * pushAxis.x + rel.y * pushAxis.y >= 0 ? 1 : -1;
  const push = sideSign * pushAmount;
  const shiftedA = addScaled(segA, pushAxis, push);
  const shiftedB = addScaled(segB, pushAxis, push);

  const withDetour = [
    ...points.slice(0, worst.segmentIndex + 1),
    shiftedA,
    shiftedB,
    ...points.slice(worst.segmentIndex + 1),
  ];
  return bridgeChain(withDetour);
}

/** Drops consecutive duplicate/near-duplicate points -- the lane
 * offset is legitimately 0 for most edges (no siblings sharing their
 * node pair), and a bridged run whose lane points coincide with their
 * stub ends would otherwise leave a zero-length segment in the middle
 * of the route. */
function dedupe(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || !pointsEqual(p, last)) out.push(p);
  }
  return out;
}

/** The full Phase 2 pipeline: breakout stub off each port (already
 * octilinear -- a port's own fixed compass direction), lane-offset the
 * run between them along a cardinal axis, bridge that run into H/V/45
 * segments only, detour around at most one blocking node body, hand
 * the result to Phase 1's ChamferedRoutePath. Always returns at least
 * the two raw anchor points (degenerates gracefully, same convention
 * ChamferedRoutePath itself uses, rather than throwing on an edge case
 * a caller didn't defend against). */
export function computeRouteWaypoints(request: RouteRequest): Point[] {
  const { sourceAnchor, targetAnchor, breakoutStubLength } = request;
  const laneSpacing = request.laneSpacing ?? DEFAULT_LANE_SPACING;
  const obstacleMargin = request.obstacleMargin ?? DEFAULT_OBSTACLE_MARGIN;

  const sourceStubEnd = addScaled(sourceAnchor.point, sourceAnchor.direction, breakoutStubLength);
  const targetStubEnd = addScaled(targetAnchor.point, targetAnchor.direction, breakoutStubLength);

  const laneOffset = laneOffsetForEdge(
    request.edgeId,
    request.sourceNodeId,
    request.targetNodeId,
    request.siblingEdges,
    laneSpacing,
  );

  let sourceLanePoint = sourceStubEnd;
  let targetLanePoint = targetStubEnd;
  if (laneOffset !== 0) {
    const rawDx = targetStubEnd.x - sourceStubEnd.x;
    const rawDy = targetStubEnd.y - sourceStubEnd.y;
    const dominantIsX = Math.abs(rawDx) >= Math.abs(rawDy);
    const fanAxis = cardinalFanAxis(rawDx, rawDy);
    const dominantSign = (dominantIsX ? Math.sign(rawDx) : Math.sign(rawDy)) || 1;
    const dominantAvailable = dominantIsX ? Math.abs(rawDx) : Math.abs(rawDy);

    // Only a DIAGONAL-facing end even wants the new forward-progressing
    // hop (see laneHopForStub) -- a cardinal-facing one stays sideways-
    // only and costs no forward room at all, so the room check only
    // needs to cover however many of the two ends actually are diagonal.
    const sourceIsDiagonal = sourceAnchor.direction.x !== 0 && sourceAnchor.direction.y !== 0;
    const targetIsDiagonal = targetAnchor.direction.x !== 0 && targetAnchor.direction.y !== 0;
    const neededRoom =
      (sourceIsDiagonal ? Math.abs(laneOffset) : 0) + (targetIsDiagonal ? Math.abs(laneOffset) : 0);
    const hasForwardRoom = dominantAvailable > neededRoom + EPSILON;

    const sourceHop = laneHopForStub(sourceAnchor.direction, fanAxis, dominantIsX, dominantSign, laneOffset, hasForwardRoom);
    const targetHop = laneHopForStub(targetAnchor.direction, fanAxis, dominantIsX, -dominantSign, laneOffset, hasForwardRoom);
    sourceLanePoint = { x: sourceStubEnd.x + sourceHop.x, y: sourceStubEnd.y + sourceHop.y };
    targetLanePoint = { x: targetStubEnd.x + targetHop.x, y: targetStubEnd.y + targetHop.y };
  }

  const middleRun = routeMiddleRun(sourceLanePoint, targetLanePoint, request.obstacles, obstacleMargin);

  const waypoints = dedupe([
    sourceAnchor.point,
    sourceStubEnd,
    ...middleRun,
    targetStubEnd,
    targetAnchor.point,
  ]);

  return waypoints;
}
