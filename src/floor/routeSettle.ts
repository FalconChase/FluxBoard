// Mutual route separation (2026-09-19, routing/layers/elevator build
// prompt -- post-Phase-5 follow-up after Falcon's live-app feedback:
// separate edges to DIFFERENT destinations were overlapping wherever
// their independently-computed routes happened to cross the same
// area, even though each used its own distinct port correctly). The
// existing lane system (pcbRouter.ts's laneOffsetForEdge) only
// separates edges that share the exact same two endpoints, by design
// (a redundant-wiring concern) -- it has no opinion on two
// structurally unrelated edges whose paths simply cross paths. This
// module is that: a "settle" pass run over every currently
// pcb-routed edge's already-computed waypoints.
//
// Falcon's call on scope: full mutual avoidance (not just a per-new-
// edge local heuristic), but only at "settle" points -- node-drag
// release, a file load, a future connect-gesture commit -- never
// continuously during a live drag, so dragging itself stays as cheap
// and responsive as it is today (FloorLayout's existing per-edge
// recomputeEdgeCurve, unchanged, still drives the live preview).
//
// Approach: cluster every route's straight segments (already
// octilinear -- one of 8 compass directions, guaranteed by
// pcbRouter.ts) into "corridors": segments from DIFFERENT edges that
// run parallel and close together with overlapping extent along that
// shared direction. Each corridor with 2+ distinct edges gets its
// member segments fanned into separate parallel lanes, using the
// exact same "shift both endpoints along the perpendicular axis, then
// re-bridge" technique pcbRouter.ts's own obstacle-avoidance detour
// already uses (proven there to keep every new segment octilinear,
// and to clear over a segment's whole length rather than one point) --
// reused here as "avoid this OTHER route" instead of "avoid this node
// body".
//
// ONE pass, same "no rip-up" call pcbRouter.ts's own obstacle-detour
// already made (and already walked back from a multi-pass version,
// for the identical reason): re-clustering the FULL route -- including
// the very connector legs a shift just inserted -- on a second pass
// isn't a refinement, it's asking the corridor detector to react to
// its own output. Verified this empirically (2026-09-19, a tight
// 4-edge hub fan-out): iterating past pass 1 could latch onto a
// coincidental alignment between two freshly-inserted connector legs
// and shift them again, and again, zig-zagging a clean 9-point route
// into a 50+-point mess with NO separation gained over pass 1 -- an
// oscillation, not a convergence. A single pass over the ORIGINAL,
// per-edge-naive segments is what stays provably bounded: at most one
// shift per segment, by construction. Like pcbRouter's own detour,
// this does not chase every crossing a shift might newly create
// against some unrelated third edge's own stub -- documented scope,
// not a regression (see settleRoutes below).

import type { EdgeId } from '../core/types';
import type { Point } from './bezier';
import { DEFAULT_LANE_SPACING, octilinearBridge } from './pcbRouter';

const EPSILON = 1e-6;
/** How close two parallel segments' lines have to be before they're
 * treated as the same corridor -- looser than the lane spacing itself
 * so two routes that would visually touch or overlap at normal stroke
 * width get caught, not just perfectly coincident ones. */
const CORRIDOR_THRESHOLD_FACTOR = 1.5;
/** Segments that merely touch at a single point (zero-length overlap)
 * aren't a real shared corridor -- e.g. two unrelated routes crossing
 * at a right angle for an instant. */
const MIN_OVERLAP_LENGTH = 1;

interface Segment {
  edgeId: EdgeId;
  segmentIndex: number;
  canonicalDir: Point;
  /** Signed distance of this segment's supporting line from the
   * origin along canonicalDir's own perpendicular -- constant for
   * every point on the (infinite) line the segment lies on, so two
   * segments on the same line always share this value exactly. */
  lineOffset: number;
  /** This segment's own endpoints projected onto canonicalDir, so two
   * segments on the same line can be checked for overlapping extent
   * along it (not just "on the same line somewhere"). */
  projMin: number;
  projMax: number;
}

function unitVector(a: Point, b: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return { x: 0, y: 0 };
  return { x: dx / len, y: dy / len };
}

function perpendicular(direction: Point): Point {
  return { x: -direction.y, y: direction.x };
}

function addScaled(p: Point, direction: Point, distance: number): Point {
  return { x: p.x + direction.x * distance, y: p.y + direction.y * distance };
}

/** Normalizes an octilinear direction to one of 4 UNDIRECTED lines
 * (0deg, 45deg, 90deg, 135deg) -- a segment pointing east and one
 * pointing west lie on parallel/collinear lines and should cluster
 * together, so the segment's own facing doesn't matter, only the line
 * it occupies. Picks whichever of the two opposite unit vectors has a
 * non-negative x (or, on the vertical line where x is 0, a
 * non-negative y), so opposite-facing segments always normalize to
 * the exact same vector. */
function canonicalDirection(direction: Point): Point {
  if (direction.x < -EPSILON || (Math.abs(direction.x) < EPSILON && direction.y < 0)) {
    return { x: -direction.x, y: -direction.y };
  }
  return direction;
}

function dedupe(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > EPSILON) out.push(p);
  }
  return out;
}

/** Chains octilinearBridge across a point list, same contract as
 * pcbRouter.ts's own private helper of the same name -- reimplemented
 * here in terms of pcbRouter's EXPORTED octilinearBridge rather than
 * imported directly, since that helper was never meant to cross this
 * module boundary on its own. */
function bridgeChain(points: Point[]): Point[] {
  if (points.length === 0) return [];
  const out: Point[] = [points[0]!];
  for (let i = 1; i < points.length; i++) {
    const hop = octilinearBridge(out[out.length - 1]!, points[i]!);
    for (let j = 1; j < hop.length; j++) out.push(hop[j]!);
  }
  return out;
}

function buildSegments(routes: Map<EdgeId, Point[]>): Segment[] {
  const segments: Segment[] = [];
  for (const [edgeId, points] of routes) {
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i]!;
      const b = points[i + 1]!;
      const direction = unitVector(a, b);
      if (direction.x === 0 && direction.y === 0) continue; // degenerate, skip
      const canonicalDir = canonicalDirection(direction);
      const perp = perpendicular(canonicalDir);
      const lineOffset = a.x * perp.x + a.y * perp.y;
      const projA = a.x * canonicalDir.x + a.y * canonicalDir.y;
      const projB = b.x * canonicalDir.x + b.y * canonicalDir.y;
      segments.push({
        edgeId,
        segmentIndex: i,
        canonicalDir,
        lineOffset,
        projMin: Math.min(projA, projB),
        projMax: Math.max(projA, projB),
      });
    }
  }
  return segments;
}

/** Every corridor (a run of near-collinear, overlapping segments from
 * 2+ DISTINCT edges) currently present across `routes`. Segments from
 * the SAME edge are never clustered with each other -- a single
 * route's own segments running briefly parallel to themselves isn't
 * the overlap this module exists to fix. Union-Find over pairwise
 * "close enough, same line, overlapping extent" checks, so a chain of
 * segments each close to the next but not all mutually close still
 * ends up in one corridor together, same as a real bundle of parallel
 * traces would. */
function findCorridorClusters(routes: Map<EdgeId, Point[]>, laneSpacing: number): Segment[][] {
  const segments = buildSegments(routes);
  const threshold = laneSpacing * CORRIDOR_THRESHOLD_FACTOR;
  const parent = segments.map((_, i) => i);
  function find(i: number): number {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  }
  function union(i: number, j: number): void {
    const ri = find(i);
    const rj = find(j);
    if (ri !== rj) parent[ri] = rj;
  }

  for (let i = 0; i < segments.length; i++) {
    for (let j = i + 1; j < segments.length; j++) {
      const segA = segments[i]!;
      const segB = segments[j]!;
      if (segA.edgeId === segB.edgeId) continue;
      if (Math.abs(segA.canonicalDir.x - segB.canonicalDir.x) > 0.01) continue;
      if (Math.abs(segA.canonicalDir.y - segB.canonicalDir.y) > 0.01) continue;
      if (Math.abs(segA.lineOffset - segB.lineOffset) > threshold) continue;
      const overlap = Math.min(segA.projMax, segB.projMax) - Math.max(segA.projMin, segB.projMin);
      if (overlap < MIN_OVERLAP_LENGTH) continue;
      union(i, j);
    }
  }

  const groups = new Map<number, Segment[]>();
  for (let i = 0; i < segments.length; i++) {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root)!.push(segments[i]!);
  }

  const clusters: Segment[][] = [];
  for (const group of groups.values()) {
    const distinctEdges = new Set(group.map((s) => s.edgeId));
    if (distinctEdges.size >= 2) clusters.push(group);
  }
  return clusters;
}

/** Applies one round of lane offsets -- every segment in every
 * corridor cluster gets pushed sideways along that corridor's shared
 * perpendicular, by (its edge's lane slot within the cluster) *
 * laneSpacing, same centered-fan convention pcbRouter.ts's
 * laneOffsetForEdge already uses for same-node-pair siblings. Applied
 * as an insertion (the original two endpoints stay in the route,
 * pushed-out copies get spliced between them) rather than moving the
 * endpoints in place, exactly like pcbRouter.ts's applyDetour -- this
 * is what keeps a shift from also dragging a NEIGHBORING segment's
 * shared endpoint out of alignment; bridgeChain then reconnects
 * whatever the splice left non-octilinear. */
function applyClusterShifts(
  routes: Map<EdgeId, Point[]>,
  clusters: Segment[][],
  laneSpacing: number,
): Map<EdgeId, Point[]> {
  const shifts = new Map<EdgeId, Map<number, { perp: Point; offset: number }>>();
  for (const cluster of clusters) {
    const perp = perpendicular(cluster[0]!.canonicalDir);
    const distinctEdgeIds = Array.from(new Set(cluster.map((s) => s.edgeId))).sort();
    const slotByEdge = new Map<EdgeId, number>();
    distinctEdgeIds.forEach((edgeId, index) => {
      slotByEdge.set(edgeId, index - (distinctEdgeIds.length - 1) / 2);
    });
    for (const seg of cluster) {
      const offset = slotByEdge.get(seg.edgeId)! * laneSpacing;
      if (!shifts.has(seg.edgeId)) shifts.set(seg.edgeId, new Map());
      shifts.get(seg.edgeId)!.set(seg.segmentIndex, { perp, offset });
    }
  }

  const next = new Map<EdgeId, Point[]>();
  for (const [edgeId, points] of routes) {
    const edgeShifts = shifts.get(edgeId);
    if (!edgeShifts || edgeShifts.size === 0) {
      next.set(edgeId, points);
      continue;
    }
    let working = points.slice();
    // Process from the LAST segment index to the first so an earlier
    // insertion never invalidates a later index still to be applied.
    const segmentIndexesDesc = Array.from(edgeShifts.keys()).sort((a, b) => b - a);
    for (const segmentIndex of segmentIndexesDesc) {
      const { perp, offset } = edgeShifts.get(segmentIndex)!;
      if (Math.abs(offset) < EPSILON) continue;
      const a = working[segmentIndex]!;
      const b = working[segmentIndex + 1]!;
      const shiftedA = addScaled(a, perp, offset);
      const shiftedB = addScaled(b, perp, offset);
      working = [...working.slice(0, segmentIndex + 1), shiftedA, shiftedB, ...working.slice(segmentIndex + 1)];
    }
    next.set(edgeId, bridgeChain(dedupe(working)));
  }
  return next;
}

/** The full settle pass: finds every corridor of 2+ distinct edges'
 * overlapping segments (among the routes AS GIVEN -- see the ONE-pass
 * note above) and fans them apart in a single round. `routes` maps
 * each currently pcb-routed edge to its already-computed (octilinear,
 * obstacle-avoiding) waypoint list -- the "naive" per-edge route,
 * unaware of any other edge -- and the result maps those same edge
 * ids to routes with each detected corridor separated by roughly
 * `laneSpacing`. A corridor this pass didn't detect in the first
 * place (two segments that aren't parallel/collinear, e.g. a
 * momentary crossing) is out of scope, same as pcbRouter.ts's own
 * detour never chasing every possible obstacle. Never mutates the
 * input map or its arrays. */
export function settleRoutes(
  routes: Map<EdgeId, Point[]>,
  laneSpacing: number = DEFAULT_LANE_SPACING,
): Map<EdgeId, Point[]> {
  const clusters = findCorridorClusters(routes, laneSpacing);
  if (clusters.length === 0) return new Map(routes);
  return applyClusterShifts(routes, clusters, laneSpacing);
}
