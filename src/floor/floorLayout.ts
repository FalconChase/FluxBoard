import { LanePath } from './lanePath';
import { StretchedPath } from './stretchedPath';
import type { EdgeId, NodeId } from '../core/types';
import { BezierPath, MultiSegmentPath, arcBetween, curveBetween, bendPoint, type EdgePath, type Point } from './bezier';
import {
  octagonPortAnchor,
  octagonPortDirection,
  octagonBoundaryDistance,
  octagonBoundaryPointTowards,
  OCTAGON_PORT_COUNT,
} from '../skin/octagon';
import { ChamferedRoutePath, DEFAULT_BREAKOUT_STUB_LENGTH } from './chamferedPath';
import { computeRouteWaypoints, type SiblingEdge, type RouteObstacle } from './pcbRouter';
import { settleRoutes } from './routeSettle';

/** World-space node radius, shared by every layer that needs to know
 * a node's physical size: FloorLayout uses it to place the 8 octagon
 * port anchors a path can attach to (below), and FluxCanvas uses the
 * exact same value so what's drawn matches what's computed here. Kept
 * here (not in skin/octagon.ts, which is pure parametrized geometry
 * with no opinion on any particular radius) since "how big is a node"
 * is a floor-layer fact, same as position. */
export const NODE_RADIUS = 22;
/** A chamber's floor plan, as far as its route ports are concerned. */
const CHAMBER_HALF_HEIGHT = 45;
const CHAMBER_HALF_WIDTH = 55;
/** Where each usable port sits along the ceiling, left to right: 3 5 6 2 7 1. */
const CHAMBER_PORT_X: Record<number, number> = { 3: -45, 5: -27, 6: -9, 2: 9, 7: 27, 1: 45 };
const CHAMBER_STUB = 18;
const SKY_STUB = 34;

/** Where a scene layout draws a node. */
export interface NodePose {
  x: number;
  y: number;
  scale: number;
  /** Degrees, clockwise. */
  rotation: number;
  opacity: number;
}

interface EdgeAnchors {
  sourceNodeId: NodeId;
  sourceAnchor: number;
  targetNodeId: NodeId;
  targetAnchor: number;
}

/** One specific anchor dot, found by searching near a world point —
 * returned by nearestAnchorOnNode/findNearestAnchor (Falcon,
 * 2026-09-05: "snap on those dots"). `occupied` lets a caller show a
 * different highlight (and refuse to attach) when the nearest dot is
 * already taken, without a second lookup. */
export interface AnchorHit {
  nodeId: NodeId;
  anchorIndex: number;
  point: Point;
  occupied: boolean;
}

/** The real body-to-body gap between two node centers — total center
 * distance minus each node's own boundary distance facing the other
 * (octagon.ts's `octagonBoundaryDistance`, not the compass-only
 * apothem case `dockedPosition` forces today). A regular octagon has
 * central (180°) symmetry, so both ends read off the exact same
 * angle-vs-boundary curve — no need to know either node's "own"
 * orientation separately, both share the same fixed one.
 *
 * Falcon, 2026-09-14: this is the exact number behind the whole
 * docking-seam-threshold discussion ("before i decide what is the gap
 * between normal distance...") — `dockedPosition`'s forced 44-unit
 * center distance plugged into this same formula along a compass
 * direction is where the "≈3.3 units" figure came from. Exported
 * standalone (not just a FloorLayout method) so it works on any two
 * points, not only two already-placed nodes — the measure tool's live
 * dock-gap readout (FluxCanvas.tsx) calls it on a node's CURRENT
 * (not-yet-docked) drag position, before any repositioning would
 * happen. */
export function bodyGap(centerA: Point, centerB: Point): number {
  const dist = Math.hypot(centerB.x - centerA.x, centerB.y - centerA.y);
  const angle = Math.atan2(centerB.y - centerA.y, centerB.x - centerA.x);
  return dist - 2 * octagonBoundaryDistance(NODE_RADIUS, angle);
}

/**
 * The floor layer's own data: world-space node positions and path curve
 * geometry, keyed by the same ids the logic-layer GraphModel uses
 * (design doc §2 — floor owns positions, logic never touches
 * pixels/coordinates, so these live in a separate structure rather than
 * on NodeDef/EdgeDef).
 *
 * Per-socket wiring (Falcon, 2026-09-03): each node has 8 octagon-edge
 * anchors (skin/octagon.ts's existing octagonPortAnchor, already drawn
 * as the small dots on every node) and a path attaches to ONE specific
 * anchor at each end, max 8 paths per node. This is purely a FLOOR
 * concept — which anchor a path's curve starts/ends at.
 *
 * Originally kept deliberately separate from the LOGIC layer's
 * sourcePort/targetPort integers (GraphModel/EdgeDef) — conflating the
 * two would have tied every node's physical socket count to its
 * routing logic, a bigger decision than FBP009 asked for at the time.
 * Falcon revisited that exact tradeoff 2026-09-10 ("the ports are
 * named according to compass like the N,NE,SE,S,SW,W,NW", confirmed
 * via AskUserQuestion: ports auto-derived from the physical anchor,
 * across every port-based kind) — every edge-creation call site in
 * App.tsx now sets sourcePort/targetPort to the SAME anchor index this
 * module assigned it (see GraphModel.updateEdgePorts's own doc
 * comment), and `reassignAnchor` below is kept in sync with it by
 * every caller too (PropertiesPanel's EdgeSidePicker). The two are no
 * longer independent concepts — an edge's logical port IS whichever
 * physical anchor it's plugged into.
 *
 * Precise port snapping + sketch attachments (Falcon, 2026-09-05):
 * the 8 anchor slots per node are now a shared reservation pool — a
 * real edge occupies one via edgeAnchors (below), and a planning
 * sketch's endpoint can ALSO reserve one via the generic
 * reserveAnchor/releaseReservation pair, keyed by an opaque id
 * (`${sketchId}:from` / `:to`) rather than an edge id. Both draw from
 * the same nodeAnchorUsage set, so a sketch genuinely holds a real
 * port the way a wired edge does — nothing else can grab that dot
 * until the sketch releases it (deleted, detached, or converted).
 */
export class FloorLayout {
  private nodePositions = new Map<NodeId, Point>();
  private edgeCurves = new Map<EdgeId, EdgePath>();
  /** The bow each edge's curve was last built with — kept so a moved
   * node's edges can be rebuilt (Milestone 5 drag-to-move) without
   * losing their original bend. */
  private edgeBow = new Map<EdgeId, number>();
  /** Routing convention an edge's curve is built from -- only 'pcb'
   * entries are ever stored (2026-09-18 routing/layers/elevator build
   * prompt, Phase 4), absence meaning the existing bezier curve, same
   * "store only the non-default case" shape edgeInteriorPoints below
   * already uses. Pure Floor-layer state, same footing as edgeBow --
   * NOT a field on EdgeDef (an earlier pass of this build put it
   * there and that was a mistake: this is a rendering/geometry
   * choice, not logic-layer topology, and EdgeDef already has no
   * `bow` field for exactly that reason). Persisted the same way bow
   * is, via persistence.ts's EdgeGeometry record, not via GraphModel. */
  private edgeRouteKind = new Map<EdgeId, 'pcb' | 'arc'>();
  /** Falcon, 2026-09-05 ("one continuous path... treating it as
   * simple paths connected as one"): an edge converted from a
   * MULTI-segment sketch carries interior shape points here, same
   * spirit as Sketch's own points[] but with only the interior ones
   * stored -- the two true ends are always derived live from this
   * edge's own anchors/node positions (edgeAnchors below), exactly
   * like the single-segment case already does, never stored as
   * fixed coordinates. Absent (or empty) for the vast majority of
   * ordinary edges, which keep behaving exactly as before this
   * existed. */
  private edgeInteriorPoints = new Map<EdgeId, Point[]>();
  /** Falcon, 2026-09-05: one bow per segment for a multi-segment edge
   * -- length is always edgeInteriorPoints.get(id)!.length + 1. Only
   * ever set together with edgeInteriorPoints (setEdgeSegments), and
   * cleared together with it. An ordinary single-segment edge keeps
   * using the plain edgeBow map above instead. */
  private edgeSegmentBows = new Map<EdgeId, number[]>();
  /** Which of a node's 8 anchor indices (0-7, skin/octagon.ts compass
   * order) are currently occupied — by an edge OR a sketch
   * reservation, see class doc above. */
  private nodeAnchorUsage = new Map<NodeId, Set<number>>();
  /** Which anchor (and which node) each edge is attached to at each
   * end — this is FloorLayout's own record, independent of GraphModel,
   * so an edge's anchors can be released on deletion even after the
   * edge is already gone from GraphModel (node-deletion cascade). */
  private edgeAnchors = new Map<EdgeId, EdgeAnchors>();
  /** Generic anchor reservations from things that aren't full
   * GraphModel edges — currently just sketch endpoints. Keyed by an
   * opaque reservation id so a sketch's two ends book independently
   * and either can be released without touching the other. */
  private anchorReservations = new Map<string, { nodeId: NodeId; anchorIndex: number }>();

  setNodePosition(nodeId: NodeId, position: Point): void {
    this.nodePositions.set(nodeId, position);
  }

  getNodePosition(nodeId: NodeId): Point | undefined {
    return this.nodePositions.get(nodeId);
  }

  removeNodePosition(nodeId: NodeId): void {
    this.nodePositions.delete(nodeId);
    // Defensive cleanup — a node's edges/sketch attachments are
    // normally already released (via removeEdgeCurve / an explicit
    // releaseReservation call) before this runs, but drop any stray
    // booking rather than leak it.
    this.nodeAnchorUsage.delete(nodeId);
  }

  /** True while `nodeId` has at least one of its 8 anchors still free
   * (Falcon, 2026-09-03: max 8 connections per node, one per side). */
  hasFreeAnchorSlot(nodeId: NodeId): boolean {
    const used = this.nodeAnchorUsage.get(nodeId);
    const center = this.nodePositions.get(nodeId);
    const extra = center && this.extraAnchors(nodeId, center);
    const base = extra?.only ? 0 : this.isChamber(nodeId) ? OCTAGON_PORT_COUNT - 2 : OCTAGON_PORT_COUNT;
    return !used || used.size < base + (extra ? extra.points.length : 0);
  }

  /** Wiring dots a node has beyond its eight (a graph with numbered ports has
   * one per port), numbered from 8. `open` false means they are folded away:
   * every dot sits on one spot and cannot be aimed at. `only`: the node has
   * no octagon anchors at all (a collector). `nearest`: a wire takes the free
   * dot nearest its other end, not the first free one. */
  extraAnchors: (nodeId: NodeId, center: Point) => { points: Point[]; open: boolean; only?: boolean; nearest?: boolean } | undefined = () => undefined;

  private extraDots(nodeId: NodeId): Point[] {
    const center = this.nodePositions.get(nodeId);
    return (center && this.extraAnchors(nodeId, center)?.points) || [];
  }

  /** Says which nodes are chambers: rectangles whose routes use only the
   * ceiling, leaving the sides to people's paths. */
  isChamber: (nodeId: NodeId) => boolean = () => false;
  /** SkyCity: routes between chambers fly straight over the roofs. */
  isSky: () => boolean = () => false;

  /** East and west (ports 0 and 4) are a chamber's side walls. */
  private portAllowed(nodeId: NodeId, index: number): boolean {
    if (index >= OCTAGON_PORT_COUNT) return index - OCTAGON_PORT_COUNT < this.extraDots(nodeId).length;
    const center = this.nodePositions.get(nodeId);
    if (center && this.extraAnchors(nodeId, center)?.only) return false;
    return !this.isChamber(nodeId) || index % 4 !== 0;
  }

  /** Which way a route leaves a dot. An extra dot (numbered from 8) sits at
   * the side of its node, and a route leaves it away from the node: west off a
   * card's left edge, east off the right side of a collector. */
  private anchorDirection(nodeId: NodeId, index: number, point: Point): Point {
    if (index < OCTAGON_PORT_COUNT) return octagonPortDirection(index);
    const center = this.nodePositions.get(nodeId);
    return octagonPortDirection(center && point.x > center.x ? 0 : 4);
  }

  private portPoint(nodeId: NodeId, center: Point, index: number): Point {
    if (index >= OCTAGON_PORT_COUNT) return this.extraAnchors(nodeId, center)?.points[index - OCTAGON_PORT_COUNT] ?? center;
    if (!this.isChamber(nodeId)) return octagonPortAnchor(center, NODE_RADIUS, index);
    return { x: center.x + (CHAMBER_PORT_X[index] ?? 0), y: center.y - CHAMBER_HALF_HEIGHT };
  }

  /** The free ceiling port nearest the other end. */
  private chamberPort(nodeId: NodeId, towardPoint: Point): number | undefined {
    const center = this.nodePositions.get(nodeId)!;
    const far = (i: number): number => Math.abs(this.portPoint(nodeId, center, i).x - towardPoint.x);
    return [6, 5, 7, 2, 3, 1].filter((i) => !this.isAnchorOccupied(nodeId, i)).sort((a, b) => far(a) - far(b))[0];
  }

  /** A route into a ceiling from underneath goes up beside the chamber, not
   * through it. `stub` is just above its port, `other` the far end. */
  private aroundCeiling(center: Point, stub: Point, other: Point): Point[] | undefined {
    const reach = CHAMBER_HALF_WIDTH + CHAMBER_STUB;
    if (other.y <= center.y + CHAMBER_HALF_HEIGHT || Math.abs(other.x - center.x) >= reach) return undefined;
    const side = center.x + (other.x < center.x ? -reach : reach);
    const turn = Math.max(center.y + CHAMBER_HALF_HEIGHT + CHAMBER_STUB, other.y - CHAMBER_STUB);
    return [{ x: other.x, y: turn }, { x: side, y: turn }, { x: side, y: stub.y }];
  }

  /** Waypoints leaving and entering a chamber vertically. */
  private chamberWaypoints(edgeId: EdgeId, from: Point, to: Point): Point[] | undefined {
    const anchors = this.edgeAnchors.get(edgeId);
    if (!anchors) return undefined;
    const leaves = this.isChamber(anchors.sourceNodeId) ? -1 : 0;
    const enters = this.isChamber(anchors.targetNodeId) ? -1 : 0;
    if (!leaves && !enters) return undefined;
    const flies = this.isSky() && !!leaves && !!enters;
    const rise = flies ? SKY_STUB : CHAMBER_STUB;
    const a = { x: from.x, y: from.y + leaves * rise };
    const b = { x: to.x, y: to.y + enters * rise };
    const source = this.nodePositions.get(anchors.sourceNodeId)!;
    const target = this.nodePositions.get(anchors.targetNodeId)!;
    let bends: Point[];
    const intoTarget = enters ? this.aroundCeiling(target, b, a) : undefined;
    const outOfSource = leaves ? this.aroundCeiling(source, a, b) : undefined;
    if (intoTarget) bends = intoTarget;
    else if (outOfSource) bends = outOfSource.reverse();
    else if (flies) bends = [];
    else if (leaves && enters) {
      // Up and over the higher of the two.
      const y = Math.min(a.y, b.y);
      bends = [{ x: a.x, y }, { x: b.x, y }];
    } else {
      // One end is an ordinary node: a single elbow to the chamber's stub.
      const stub = leaves ? a : b;
      const other = leaves ? b : a;
      bends = other.y >= stub.y ? [{ x: other.x, y: stub.y }] : [{ x: stub.x, y: other.y }];
    }
    const line = [from, a, ...bends, b, to];
    return line.filter((p, i) => i === 0 || Math.hypot(p.x - line[i - 1]!.x, p.y - line[i - 1]!.y) > 0.5);
  }

  /** The anchor index (0-7) on `nodeId` nearest to `towardPoint`,
   * skipping any already occupied — or undefined if all 8 are taken.
   * "Nearest" is what auto-picks which side a new path attaches to
   * when nothing more specific was targeted.
   *
   * Audited 2026-09-18 (routing/layers/elevator build prompt, Phase
   * 3 -- "port assignment should account for approach angle"):
   * nearest-by-EUCLIDEAN-DISTANCE and nearest-by-APPROACH-DIRECTION
   * are the exact same computation here, not two things that happen
   * to usually agree. Every anchor point sits on the same circle
   * (radius NODE_RADIUS's apothem) around `center`, and for any point
   * T outside that circle, |T - anchor|^2 expands to a constant minus
   * 2*radius*(T . anchorDirection) -- so minimizing distance to T is
   * exactly maximizing alignment with the bearing toward T. Skipping
   * occupied anchors doesn't break this either: it just maximizes
   * that same alignment over a smaller candidate set, i.e. correctly
   * falls through to the next-closest DIRECTION, never an arbitrary
   * free index (see floorLayout.test.ts's "approach-angle audit"
   * describe block). No change was needed here for Phase 3. */
  private nearestFreeAnchor(nodeId: NodeId, towardPoint: Point, octagonOnly = false): number | undefined {
    const center = this.nodePositions.get(nodeId);
    if (!center) return undefined;
    if (this.isChamber(nodeId)) return this.chamberPort(nodeId, towardPoint);
    const used = this.nodeAnchorUsage.get(nodeId);
    // A graph with numbered ports takes its wires on those dots first; a
    // collector, which has nothing else, on the dot nearest the other end.
    const extra = this.extraAnchors(nodeId, center);
    if (extra && !octagonOnly) {
      let pick: number | undefined;
      let best = Infinity;
      for (let i = 0; i < extra.points.length; i++) {
        if (used?.has(OCTAGON_PORT_COUNT + i)) continue;
        if (!extra.nearest) {
          pick = i;
          break;
        }
        const d = Math.hypot(extra.points[i]!.x - towardPoint.x, extra.points[i]!.y - towardPoint.y);
        if (d < best) {
          best = d;
          pick = i;
        }
      }
      if (pick !== undefined) return OCTAGON_PORT_COUNT + pick;
      if (extra.only) return undefined;
    }
    let best: number | undefined;
    let bestDist = Infinity;
    for (let i = 0; i < OCTAGON_PORT_COUNT; i++) {
      if (used?.has(i)) continue;
      const anchor = this.portPoint(nodeId, center, i);
      const dist = Math.hypot(anchor.x - towardPoint.x, anchor.y - towardPoint.y);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    return best;
  }

  private occupyAnchor(nodeId: NodeId, anchorIndex: number): void {
    let set = this.nodeAnchorUsage.get(nodeId);
    if (!set) {
      set = new Set();
      this.nodeAnchorUsage.set(nodeId, set);
    }
    set.add(anchorIndex);
  }

  private releaseEdgeAnchors(edgeId: EdgeId): void {
    const anchors = this.edgeAnchors.get(edgeId);
    if (!anchors) return;
    this.nodeAnchorUsage.get(anchors.sourceNodeId)?.delete(anchors.sourceAnchor);
    this.nodeAnchorUsage.get(anchors.targetNodeId)?.delete(anchors.targetAnchor);
    this.edgeAnchors.delete(edgeId);
  }

  /** Whether one specific anchor (0-7) on `nodeId` is currently taken
   * — by an edge or a sketch reservation, doesn't matter which. */
  isAnchorOccupied(nodeId: NodeId, anchorIndex: number): boolean {
    return this.nodeAnchorUsage.get(nodeId)?.has(anchorIndex) ?? false;
  }

  /** The world-space point of one specific anchor on a node, or
   * undefined if the node has no recorded position. */
  getAnchorPoint(nodeId: NodeId, anchorIndex: number): Point | undefined {
    const center = this.nodePositions.get(nodeId);
    if (!center) return undefined;
    return this.portPoint(nodeId, center, anchorIndex);
  }

  /** The exact point on `nodeId`'s own octagon BODY (not one of the 8
   * fixed port-anchor dots) in the direction of `towardPoint` —
   * Falcon, 2026-09-14 ("a measure or distance tool ... snappable to
   * the nodes ports and even other ways for measuring", confirmed
   * snap targets: ports, centers, "node body edge (octagon
   * boundary)", grid): this is the measure tool's body-edge snap
   * target (FluxCanvas.tsx), giving the real physical edge rather
   * than the nearer-but-different port dot. Undefined if the node has
   * no recorded position. */
  getBoundaryPointTowards(nodeId: NodeId, towardPoint: Point): Point | undefined {
    const center = this.nodePositions.get(nodeId);
    if (!center) return undefined;
    return octagonBoundaryPointTowards(center, NODE_RADIUS, towardPoint);
  }

  /** Read-only snapshot of every node's current position — Falcon,
   * 2026-09-14: the measure tool (FluxCanvas.tsx) needs to search
   * every node's center/body-edge as a candidate snap target, without
   * this class handing out anything that lets a caller mutate
   * positions through it directly (every real mutation still goes
   * through setNodePosition). */
  getAllNodePositions(): ReadonlyMap<NodeId, Point> {
    return this.nodePositions;
  }

  /** The single nearest anchor dot to `point` ON ONE SPECIFIC node,
   * within `maxDistance` world units — regardless of whether it's
   * already occupied (callers decide what to do with that). Used to
   * find which exact dot a drag started ON, once the node under the
   * cursor is already known. */
  nearestAnchorOnNode(nodeId: NodeId, point: Point, maxDistance: number): Omit<AnchorHit, 'nodeId'> | undefined {
    const center = this.nodePositions.get(nodeId);
    if (!center) return undefined;
    let best: Omit<AnchorHit, 'nodeId'> | undefined;
    let bestDist = maxDistance;
    const extras = this.extraAnchors(nodeId, center);
    const count = OCTAGON_PORT_COUNT + (extras?.open ? extras.points.length : 0);
    for (let i = 0; i < count; i++) {
      if (!this.portAllowed(nodeId, i)) continue;
      const anchorPoint = this.portPoint(nodeId, center, i);
      const dist = Math.hypot(anchorPoint.x - point.x, anchorPoint.y - point.y);
      if (dist <= bestDist) {
        bestDist = dist;
        best = { anchorIndex: i, point: anchorPoint, occupied: this.isAnchorOccupied(nodeId, i) };
      }
    }
    return best;
  }

  /** The single nearest anchor dot to `point` across EVERY node,
   * within `maxDistance` world units — the general "what's under the
   * cursor right now" lookup used while dragging out a new path or
   * sketch (Falcon, 2026-09-05: "I want it to snap on those dots"). */
  findNearestAnchor(point: Point, maxDistance: number): AnchorHit | undefined {
    let best: AnchorHit | undefined;
    let bestDist = maxDistance;
    for (const nodeId of this.nodePositions.keys()) {
      const hit = this.nearestAnchorOnNode(nodeId, point, bestDist);
      if (hit) {
        bestDist = Math.hypot(hit.point.x - point.x, hit.point.y - point.y);
        best = { nodeId, ...hit };
      }
    }
    return best;
  }

  /** Books one anchor for something that isn't a full GraphModel edge
   * — currently a planning sketch's endpoint (Falcon, 2026-09-05: a
   * sketch snapped onto a port should genuinely hold that port, the
   * same as a real path would). Returns false (books nothing) if the
   * anchor is already taken by anything else. Safe to call again with
   * the same reservationId — re-reserves fresh rather than leaking
   * the old booking. */
  reserveAnchor(reservationId: string, nodeId: NodeId, anchorIndex: number): boolean {
    this.releaseReservation(reservationId);
    if (this.isAnchorOccupied(nodeId, anchorIndex)) return false;
    this.occupyAnchor(nodeId, anchorIndex);
    this.anchorReservations.set(reservationId, { nodeId, anchorIndex });
    return true;
  }

  /** Releases a reservation made via reserveAnchor — a no-op if that
   * id never held one (already released, or never attached). */
  releaseReservation(reservationId: string): void {
    const r = this.anchorReservations.get(reservationId);
    if (!r) return;
    this.nodeAnchorUsage.get(r.nodeId)?.delete(r.anchorIndex);
    this.anchorReservations.delete(reservationId);
  }

  getReservation(reservationId: string): { nodeId: NodeId; anchorIndex: number } | undefined {
    return this.anchorReservations.get(reservationId);
  }

  /** Drops every generic reservation record AND frees the anchor
   * slots they held (without touching edge bookings) — used by
   * persistence.ts's clearAllStores (loading a different project) so
   * an abandoned sketch's reservation id can never confuse a
   * same-named one from the project being loaded, and so the freed
   * dots don't linger as falsely "occupied". */
  clearReservations(): void {
    for (const { nodeId, anchorIndex } of this.anchorReservations.values()) {
      this.nodeAnchorUsage.get(nodeId)?.delete(anchorIndex);
    }
    this.anchorReservations.clear();
  }

  /** Falcon, 2026-09-05 ("one continuous path... treating it as
   * simple paths connected as one"): the ONE place any edge's curve
   * actually gets constructed -- every rebuild site below (initial
   * creation, a moved node, reassigning which port an edge is on,
   * changing its bow, restoring from a save) funnels through here
   * instead of building a BezierPath directly, so "does this edge
   * have a multi-segment shape" only ever needs checking in one spot.
   * An ordinary edge (no entry in edgeInteriorPoints) is completely
   * unaffected -- same single BezierPath as always. */
  private buildEdgeGeometry(edgeId: EdgeId, fromPoint: Point, toPoint: Point, bow: number): EdgePath {
    const interior = this.edgeInteriorPoints.get(edgeId);
    if (interior && interior.length > 0) {
      const bows = this.edgeSegmentBows.get(edgeId) ?? [...interior.map(() => 0), 0];
      return new MultiSegmentPath([fromPoint, ...interior, toPoint], bows);
    }
    // 2026-09-18 (routing/layers/elevator build prompt, Phase 4): a
    // manually-shaped multi-segment edge (above) always wins over PCB
    // routing -- this is the "auto-routing is only for edges that
    // aren't manually sketched" call made during that build's design
    // conversation, gotten for free by checking interior points first.
    const upright = this.chamberWaypoints(edgeId, fromPoint, toPoint);
    if (upright) return new ChamferedRoutePath(upright);
    const waypoints = this.computePcbWaypoints(edgeId, fromPoint, toPoint);
    if (waypoints) return new ChamferedRoutePath(waypoints);
    // A map arc ignores the port sides and runs center to center (the ends
    // sit under the nodes), so it looks the same in every direction.
    const anchors = this.edgeAnchors.get(edgeId);
    if (anchors && this.edgeRouteKind.get(edgeId) === 'arc') {
      const from = this.nodePositions.get(anchors.sourceNodeId) ?? fromPoint;
      const to = this.nodePositions.get(anchors.targetNodeId) ?? toPoint;
      return new BezierPath(arcBetween(from, to, bow));
    }
    return new BezierPath(curveBetween(fromPoint, toPoint, bow));
  }

  /** The single-edge PCB route this edge would get IN ISOLATION --
   * unaware of any other edge's route, only this edge's own siblings
   * (same node pair, for lane fanning) and node-body obstacles. This
   * is deliberately cheap and used for the live/per-edge path
   * (buildEdgeGeometry, called on every drag frame) -- undefined when
   * this edge isn't 'pcb'-routed or has no recorded anchors, same
   * bezier-fallback condition buildEdgeGeometry itself used to check
   * inline before this was extracted.
   *
   * 2026-09-19 follow-up (Falcon, live-app feedback: separate edges to
   * different destinations were overlapping wherever their
   * independently-computed routes crossed the same area): extracted
   * out of buildEdgeGeometry so settlePcbRoutes (below) can gather
   * every pcb edge's "naive" route, hand the whole batch to
   * routeSettle.ts for mutual overlap resolution, and only THEN wrap
   * each into a ChamferedRoutePath -- without duplicating this
   * sibling/obstacle-gathering logic a second time. */
  private computePcbWaypoints(edgeId: EdgeId, fromPoint: Point, toPoint: Point): Point[] | undefined {
    const anchors = this.edgeAnchors.get(edgeId);
    if (this.edgeRouteKind.get(edgeId) !== 'pcb' || !anchors) return undefined;
    if (this.isChamber(anchors.sourceNodeId) || this.isChamber(anchors.targetNodeId)) return undefined;
    return computeRouteWaypoints({
      edgeId,
      sourceNodeId: anchors.sourceNodeId,
      sourceAnchor: { point: fromPoint, direction: this.anchorDirection(anchors.sourceNodeId, anchors.sourceAnchor, fromPoint) },
      targetNodeId: anchors.targetNodeId,
      targetAnchor: { point: toPoint, direction: this.anchorDirection(anchors.targetNodeId, anchors.targetAnchor, toPoint) },
      siblingEdges: this.pcbSiblingEdges(edgeId),
      obstacles: this.pcbObstacles(anchors.sourceNodeId, anchors.targetNodeId),
      breakoutStubLength: DEFAULT_BREAKOUT_STUB_LENGTH,
    });
  }

  /** Mutual route separation (2026-09-19 follow-up) -- recomputes
   * every currently pcb-routed edge's route (skipping any edge a
   * manual multi-segment shape already wins over, same rule
   * buildEdgeGeometry itself applies), runs routeSettle.ts's corridor
   * pass across the whole batch so edges to DIFFERENT destinations
   * that happen to cross the same area fan apart instead of
   * overlapping, and caches the settled result for each affected
   * edge. Deliberately NOT called from the cheap per-edge paths above
   * (buildEdgeGeometry/computePcbWaypoints, which stay unaware of
   * other edges on purpose so a live drag stays cheap) -- Falcon's own
   * call: full mutual avoidance, but only at "settle" points (a
   * node-drag release, a file load, a future connect-gesture commit),
   * never continuously while something is still being dragged. A
   * caller with fewer than 2 pcb edges on record is a no-op (nothing
   * to mutually settle) -- checked before building the candidate map,
   * not just relying on routeSettle's own pass-0 no-op, so this stays
   * cheap even to call speculatively. */
  settlePcbRoutes(): void {
    const routedIds: EdgeId[] = [];
    for (const [edgeId] of this.edgeAnchors) {
      if (this.edgeRouteKind.get(edgeId) !== 'pcb') continue;
      const interior = this.edgeInteriorPoints.get(edgeId);
      if (interior && interior.length > 0) continue; // manual shape wins, same as buildEdgeGeometry
      routedIds.push(edgeId);
    }
    if (routedIds.length < 2) return;

    const candidates = new Map<EdgeId, Point[]>();
    for (const edgeId of routedIds) {
      const anchors = this.edgeAnchors.get(edgeId)!;
      const fromPos = this.nodePositions.get(anchors.sourceNodeId);
      const toPos = this.nodePositions.get(anchors.targetNodeId);
      if (!fromPos || !toPos) continue;
      const fromPoint = this.portPoint(anchors.sourceNodeId, fromPos, anchors.sourceAnchor);
      const toPoint = this.portPoint(anchors.targetNodeId, toPos, anchors.targetAnchor);
      const waypoints = this.computePcbWaypoints(edgeId, fromPoint, toPoint);
      if (waypoints) candidates.set(edgeId, waypoints);
    }
    if (candidates.size < 2) return;

    const settled = settleRoutes(candidates);
    for (const [edgeId, waypoints] of settled) {
      this.edgeCurves.set(edgeId, new ChamferedRoutePath(waypoints));
    }
  }

  /** Every OTHER edge currently routed 'pcb' that shares a node pair
   * with `excludeEdgeId` -- the PCB router's own lane-grouping input.
   * Deliberately scoped to 'pcb'-routed edges only: a plain bezier
   * edge between the same two nodes already has its own bow-based
   * offset (the existing Linear/Curve path-shape control), so folding
   * it into this grouping too would just double up two unrelated
   * offset mechanisms on top of each other. */
  private pcbSiblingEdges(excludeEdgeId: EdgeId): SiblingEdge[] {
    const siblings: SiblingEdge[] = [];
    for (const [edgeId, anchors] of this.edgeAnchors) {
      if (edgeId === excludeEdgeId) continue;
      if (this.edgeRouteKind.get(edgeId) !== 'pcb') continue;
      siblings.push({ edgeId, sourceNodeId: anchors.sourceNodeId, targetNodeId: anchors.targetNodeId });
    }
    return siblings;
  }

  /** Every OTHER node's body the PCB router should avoid cutting
   * through -- every node position on record except this edge's own
   * two endpoints. */
  private pcbObstacles(sourceNodeId: NodeId, targetNodeId: NodeId): RouteObstacle[] {
    const obstacles: RouteObstacle[] = [];
    for (const [nodeId, center] of this.nodePositions) {
      if (nodeId === sourceNodeId || nodeId === targetNodeId) continue;
      obstacles.push({ nodeId, center, radius: NODE_RADIUS });
    }
    return obstacles;
  }

  /** Which geometry `edgeId`'s curve is built from -- 'bezier' when
   * nothing was ever set, same "absent means the default" convention
   * getEdgeBow already uses. */
  getEdgeRouteKind(edgeId: EdgeId): 'bezier' | 'pcb' | 'arc' {
    return this.edgeRouteKind.get(edgeId) ?? 'bezier';
  }

  /** Sets which geometry `edgeId`'s curve is built from and rebuilds
   * it immediately from the edge's current anchors/node positions --
   * same rebuild-in-place pattern setEdgeBow/setEdgeSegments already
   * use, a no-op on the curve itself (but still remembered) if the
   * edge has no recorded anchors yet. */
  setEdgeRouteKind(edgeId: EdgeId, routeKind: 'bezier' | 'pcb' | 'arc'): void {
    if (routeKind === 'bezier') this.edgeRouteKind.delete(edgeId);
    else this.edgeRouteKind.set(edgeId, routeKind);

    const anchors = this.edgeAnchors.get(edgeId);
    if (!anchors) return;
    const fromPos = this.nodePositions.get(anchors.sourceNodeId);
    const toPos = this.nodePositions.get(anchors.targetNodeId);
    if (!fromPos || !toPos) return;
    const fromPoint = this.portPoint(anchors.sourceNodeId, fromPos, anchors.sourceAnchor);
    const toPoint = this.portPoint(anchors.targetNodeId, toPos, anchors.targetAnchor);
    const bow = this.edgeBow.get(edgeId) ?? 0;
    this.edgeCurves.set(edgeId, this.buildEdgeGeometry(edgeId, fromPoint, toPoint, bow));
  }

  /** Builds (and caches) an edge's curve from its endpoints' current node
   * positions. By default auto-picks (and books) the nearest free
   * anchor at each end — the source's anchor faces the target and vice
   * versa, the natural convention for a node-link diagram. Falcon,
   * 2026-09-05 ("snap on those dots"): `explicitAnchors` lets a caller
   * that already knows exactly which dot the user targeted skip the
   * auto-pick for that end — if that specific anchor is already taken,
   * the whole call fails (returns false) rather than silently falling
   * back to a different one, since the user asked for THAT port.
   * Returns false without changing anything if either endpoint ends up
   * with no anchor (auto-pick exhausted, or an explicit one is taken)
   * — callers should check `hasFreeAnchorSlot`/`isAnchorOccupied` on
   * both nodes BEFORE creating the logic-layer edge at all, so a
   * rejected wire never leaves a GraphModel edge with no curve to
   * render. Call again if either endpoint moves. */
  setEdgeCurve(
    edgeId: EdgeId,
    fromNodeId: NodeId,
    toNodeId: NodeId,
    bow = 0,
    explicitAnchors?: { sourceAnchor?: number; targetAnchor?: number },
  ): boolean {
    const from = this.nodePositions.get(fromNodeId);
    const to = this.nodePositions.get(toNodeId);
    if (!from || !to) {
      throw new Error(`FloorLayout.setEdgeCurve: missing node position for edge "${edgeId}"`);
    }

    // Safe to call twice for the same id (re-picks fresh anchors)
    // rather than leaking the old booking.
    this.releaseEdgeAnchors(edgeId);

    let sourceAnchor = explicitAnchors?.sourceAnchor;
    if (sourceAnchor !== undefined && !this.portAllowed(fromNodeId, sourceAnchor)) sourceAnchor = undefined;
    if (sourceAnchor === undefined) {
      sourceAnchor = this.nearestFreeAnchor(fromNodeId, to);
    } else if (this.isAnchorOccupied(fromNodeId, sourceAnchor)) {
      return false;
    }

    let targetAnchor = explicitAnchors?.targetAnchor;
    if (targetAnchor !== undefined && !this.portAllowed(toNodeId, targetAnchor)) targetAnchor = undefined;
    if (targetAnchor === undefined) {
      targetAnchor = this.nearestFreeAnchor(toNodeId, from);
    } else if (this.isAnchorOccupied(toNodeId, targetAnchor)) {
      return false;
    }

    if (sourceAnchor === undefined || targetAnchor === undefined) return false;

    this.occupyAnchor(fromNodeId, sourceAnchor);
    this.occupyAnchor(toNodeId, targetAnchor);
    this.edgeAnchors.set(edgeId, { sourceNodeId: fromNodeId, sourceAnchor, targetNodeId: toNodeId, targetAnchor });

    const fromAnchorPoint = this.portPoint(fromNodeId, from, sourceAnchor);
    const toAnchorPoint = this.portPoint(toNodeId, to, targetAnchor);
    this.edgeCurves.set(edgeId, this.buildEdgeGeometry(edgeId, fromAnchorPoint, toAnchorPoint, bow));
    this.edgeBow.set(edgeId, bow);
    return true;
  }

  /** Rebuilds an edge's curve from its endpoints' CURRENT positions,
   * reusing whatever bow AND whatever anchors it was originally
   * created with (falls back to node centers if this edge somehow has
   * no recorded anchors) — this is what keeps an edge's curve correct,
   * still attached to the same side of each node, after Milestone 5
   * drag-to-move repositions one of its endpoints. Does NOT re-pick
   * anchors — a path stays on whichever side it was wired to even as
   * the node moves around it. */
  recomputeEdgeCurve(edgeId: EdgeId, fromNodeId: NodeId, toNodeId: NodeId): void {
    const bow = this.edgeBow.get(edgeId) ?? 0;
    const from = this.nodePositions.get(fromNodeId);
    const to = this.nodePositions.get(toNodeId);
    if (!from || !to) {
      throw new Error(`FloorLayout.recomputeEdgeCurve: missing node position for edge "${edgeId}"`);
    }
    const anchors = this.edgeAnchors.get(edgeId);
    const fromPoint = anchors ? this.portPoint(anchors.sourceNodeId, from, anchors.sourceAnchor) : from;
    const toPoint = anchors ? this.portPoint(anchors.targetNodeId, to, anchors.targetAnchor) : to;
    this.edgeCurves.set(edgeId, this.buildEdgeGeometry(edgeId, fromPoint, toPoint, bow));
  }

  // --- Posed view: how a scene layout draws the board. Everything above is
  // the resting board, which saving, editing and the sim keep reading. ---
  private poses: ReadonlyMap<NodeId, NodePose> = new Map();
  private posedBows: ReadonlyMap<EdgeId, number> = new Map();
  private posedCurves = new Map<EdgeId, EdgePath | undefined>();

  /** Set once per drawn frame; empty maps mean the resting board. */
  setPose(nodes: ReadonlyMap<NodeId, NodePose>, bows: ReadonlyMap<EdgeId, number>): void {
    this.poses = nodes;
    this.posedBows = bows;
    this.posedCurves = new Map();
  }

  isPosed(): boolean {
    return this.poses.size > 0 || this.posedBows.size > 0;
  }

  getNodePose(nodeId: NodeId): NodePose | undefined {
    return this.poses.get(nodeId);
  }

  getShownPosition(nodeId: NodeId): Point | undefined {
    const pose = this.poses.get(nodeId);
    return pose ? { x: pose.x, y: pose.y } : this.nodePositions.get(nodeId);
  }

  /** The bend a path is drawn with at rest (an arc left at 0 picks its own). */
  getEffectiveBow(edgeId: EdgeId): number {
    const bow = this.edgeBow.get(edgeId) ?? 0;
    if (bow !== 0 || this.edgeRouteKind.get(edgeId) !== 'arc') return bow;
    const anchors = this.edgeAnchors.get(edgeId);
    const from = anchors && this.nodePositions.get(anchors.sourceNodeId);
    const to = anchors && this.nodePositions.get(anchors.targetNodeId);
    if (!from || !to) return bow;
    return to.x > from.x || (to.x === from.x && to.y > from.y) ? 0.25 : 0.14;
  }

  /** The path as drawn: tethered to the posed ports. The resting curve
   * itself (the same object) when nothing about this path is posed. */
  getShownCurve(edgeId: EdgeId): EdgePath | undefined {
    if (!this.isPosed()) return this.getEdgeCurve(edgeId);
    const lane = this.laneProvider(edgeId);
    const baseId = lane && this.edgeCurves.has(lane.primary) ? lane.primary : edgeId;
    if (!this.posedCurves.has(baseId)) this.posedCurves.set(baseId, this.buildPosedCurve(baseId));
    const base = this.posedCurves.get(baseId);
    if (!base || base === this.edgeCurves.get(baseId)) return this.getEdgeCurve(edgeId);
    return lane && baseId === lane.primary ? new LanePath(base, lane.returning) : base;
  }

  private posedPort(nodeId: NodeId, index: number): Point | undefined {
    const rest = this.nodePositions.get(nodeId);
    if (!rest) return undefined;
    const pose = this.poses.get(nodeId);
    if (!pose) return this.portPoint(nodeId, rest, index);
    const port = this.portPoint(nodeId, pose, index);
    const angle = (pose.rotation * Math.PI) / 180;
    const dx = (port.x - pose.x) * pose.scale;
    const dy = (port.y - pose.y) * pose.scale;
    return { x: pose.x + dx * Math.cos(angle) - dy * Math.sin(angle), y: pose.y + dx * Math.sin(angle) + dy * Math.cos(angle) };
  }

  private buildPosedCurve(edgeId: EdgeId): EdgePath | undefined {
    const rest = this.edgeCurves.get(edgeId);
    const anchors = this.edgeAnchors.get(edgeId);
    if (!rest || !anchors) return rest;
    const { sourceNodeId, sourceAnchor, targetNodeId, targetAnchor } = anchors;
    const moved = this.poses.has(sourceNodeId) || this.poses.has(targetNodeId);
    const bow = this.posedBows.get(edgeId);
    if (!moved && bow === undefined) return rest;
    const a = this.posedPort(sourceNodeId, sourceAnchor);
    const b = this.posedPort(targetNodeId, targetAnchor);
    const restFrom = this.nodePositions.get(sourceNodeId);
    const restTo = this.nodePositions.get(targetNodeId);
    if (!a || !b || !restFrom || !restTo) return rest;
    const restA = this.portPoint(sourceNodeId, restFrom, sourceAnchor);
    const restB = this.portPoint(targetNodeId, restTo, targetAnchor);
    const startShift = { x: a.x - restA.x, y: a.y - restA.y };
    const endShift = { x: b.x - restB.x, y: b.y - restB.y };

    const interior = this.edgeInteriorPoints.get(edgeId);
    if (interior && interior.length > 0) {
      // Bend points follow the ends, each by how far along it is.
      const points = interior.map((p, i) => {
        const along = (i + 1) / (interior.length + 1);
        return { x: p.x + startShift.x * (1 - along) + endShift.x * along, y: p.y + startShift.y * (1 - along) + endShift.y * along };
      });
      return new MultiSegmentPath([a, ...points, b], this.edgeSegmentBows.get(edgeId) ?? [...interior.map(() => 0), 0]);
    }
    const kind = this.edgeRouteKind.get(edgeId) ?? 'bezier';
    // Routed lines are stretched, not re-routed, so they never jump to a new
    // route half way through a move.
    if (kind === 'pcb' || this.isChamber(sourceNodeId) || this.isChamber(targetNodeId)) return new StretchedPath(rest, startShift, endShift);
    const effective = bow ?? this.getEffectiveBow(edgeId);
    if (kind === 'arc') {
      const from = this.poses.get(sourceNodeId) ?? restFrom;
      const to = this.poses.get(targetNodeId) ?? restTo;
      return new BezierPath(arcBetween(from, to, effective));
    }
    return new BezierPath(curveBetween(a, b, effective));
  }

  /** For a lane of a two-lane route: which edge gives the line, and whether
   * this is the lane coming back. */
  laneProvider: (edgeId: EdgeId) => { primary: EdgeId; returning: boolean } | undefined = () => undefined;

  getEdgeCurve(edgeId: EdgeId): EdgePath | undefined {
    const lane = this.laneProvider(edgeId);
    const base = lane && this.edgeCurves.get(lane.primary);
    return lane && base ? new LanePath(base, lane.returning) : this.edgeCurves.get(edgeId);
  }

  /** Which anchor (0-7) an edge is attached to at each end — read-only
   * view for UI that wants to show/change it (properties panel's
   * side-picker for a single-socket kind, Falcon 2026-09-03). */
  getEdgeAnchors(edgeId: EdgeId): { sourceAnchor: number; targetAnchor: number } | undefined {
    const anchors = this.edgeAnchors.get(edgeId);
    if (!anchors) return undefined;
    return { sourceAnchor: anchors.sourceAnchor, targetAnchor: anchors.targetAnchor };
  }

  /** Seats each wire that ends on one of `nodeId`'s numbered-port dots on the
   * dot it belongs to (`wanted`: wire to dot index), and redraws them. Wires
   * of the node left on a dot that no longer exists move to a free octagon
   * side. Run after ports are added, removed, folded or the card is resized. */
  placeExtraAnchors(nodeId: NodeId, wanted: ReadonlyMap<EdgeId, number>): void {
    const used = this.nodeAnchorUsage.get(nodeId);
    if (used) for (const index of [...used]) if (index >= OCTAGON_PORT_COUNT) used.delete(index);
    const touched: EdgeId[] = [];
    for (const [edgeId, anchors] of this.edgeAnchors) {
      const end = anchors.targetNodeId === nodeId ? 'target' : anchors.sourceNodeId === nodeId ? 'source' : undefined;
      if (!end) continue;
      const current = end === 'target' ? anchors.targetAnchor : anchors.sourceAnchor;
      const index = wanted.get(edgeId) ?? (current >= OCTAGON_PORT_COUNT ? undefined : current);
      let next = index;
      if (next === undefined) {
        const other = this.nodePositions.get(end === 'target' ? anchors.sourceNodeId : anchors.targetNodeId);
        next = other ? this.nearestFreeAnchor(nodeId, other, true) : 0;
      }
      if (next === undefined) next = 0;
      if (next === current) {
        this.occupyAnchor(nodeId, next);
        if (wanted.has(edgeId)) touched.push(edgeId);
        continue;
      }
      if (end === 'target') anchors.targetAnchor = next;
      else anchors.sourceAnchor = next;
      this.occupyAnchor(nodeId, next);
      touched.push(edgeId);
    }
    for (const edgeId of touched) {
      const a = this.edgeAnchors.get(edgeId)!;
      this.recomputeEdgeCurve(edgeId, a.sourceNodeId, a.targetNodeId);
    }
  }

  /** Moves one end of an already-wired edge to a specific anchor
   * (0-7) on its own node — the "toggle which side to output" control
   * for a node whose kind only ever has one socket of a given role
   * (e.g. source's single output), so the user doesn't need to redo
   * the drag gesture just to change sides. Returns false (no change)
   * if the edge has no recorded anchors, or if the requested side is
   * already occupied by a DIFFERENT edge on that node. */
  reassignAnchor(edgeId: EdgeId, end: 'source' | 'target', newAnchorIndex: number): boolean {
    const anchors = this.edgeAnchors.get(edgeId);
    if (!anchors) return false;

    const nodeId = end === 'source' ? anchors.sourceNodeId : anchors.targetNodeId;
    const oldAnchorIndex = end === 'source' ? anchors.sourceAnchor : anchors.targetAnchor;
    if (oldAnchorIndex === newAnchorIndex) return true;

    const used = this.nodeAnchorUsage.get(nodeId);
    if (used?.has(newAnchorIndex) || !this.portAllowed(nodeId, newAnchorIndex)) return false;

    used?.delete(oldAnchorIndex);
    this.occupyAnchor(nodeId, newAnchorIndex);
    if (end === 'source') anchors.sourceAnchor = newAnchorIndex;
    else anchors.targetAnchor = newAnchorIndex;

    const bow = this.edgeBow.get(edgeId) ?? 0;
    const fromPos = this.nodePositions.get(anchors.sourceNodeId);
    const toPos = this.nodePositions.get(anchors.targetNodeId);
    if (fromPos && toPos) {
      const fromPoint = this.portPoint(anchors.sourceNodeId, fromPos, anchors.sourceAnchor);
      const toPoint = this.portPoint(anchors.targetNodeId, toPos, anchors.targetAnchor);
      this.edgeCurves.set(edgeId, this.buildEdgeGeometry(edgeId, fromPoint, toPoint, bow));
    }
    return true;
  }

  /** The bow an edge's curve was last built with — 0 means a
   * straight line (Falcon, 2026-09-03: "linear" path type), any
   * other value a gentle curve ("curve" path type). Falls back to 0
   * (linear) when one hasn't been set explicitly — every new-path
   * creation path defaults here now (Falcon, 2026-09-05), not
   * `curveBetween`'s old 0.15 cosmetic default. */
  getEdgeBow(edgeId: EdgeId): number {
    return this.edgeBow.get(edgeId) ?? 0;
  }

  /** Sets an edge's path SHAPE — 0 for a dead-straight "linear" path,
   * any other value for a "curve" path (Falcon, 2026-09-03: "we
   * should have a path type, the basic one is the linear type
   * (straight line) and curve type"). Rebuilds the curve immediately
   * from the edge's current anchors/node positions, same as
   * `reassignAnchor` — a no-op on the curve itself if the edge has no
   * recorded anchors yet (bow is still remembered for when it does). */
  setEdgeBow(edgeId: EdgeId, bow: number): void {
    this.edgeBow.set(edgeId, bow);
    const anchors = this.edgeAnchors.get(edgeId);
    if (!anchors) return;
    const fromPos = this.nodePositions.get(anchors.sourceNodeId);
    const toPos = this.nodePositions.get(anchors.targetNodeId);
    if (!fromPos || !toPos) return;
    const fromPoint = this.portPoint(anchors.sourceNodeId, fromPos, anchors.sourceAnchor);
    const toPoint = this.portPoint(anchors.targetNodeId, toPos, anchors.targetAnchor);
    this.edgeCurves.set(edgeId, this.buildEdgeGeometry(edgeId, fromPoint, toPoint, bow));
  }

  /** Rebuilds an edge's curve at EXACT, caller-specified anchors
   * rather than auto-picking the nearest free one — the save/load
   * feature's hydration path (persistence.ts) needs this so a
   * reloaded graph's paths land on the exact same physical sides they
   * were saved with, not just "close enough." Both anchors must be
   * free (or already booked to THIS edge, for idempotent re-hydration)
   * — returns false and books nothing if either is taken by a
   * different edge. */
  restoreEdgeCurve(
    edgeId: EdgeId,
    fromNodeId: NodeId,
    sourceAnchor: number,
    toNodeId: NodeId,
    targetAnchor: number,
    bow: number,
  ): boolean {
    const from = this.nodePositions.get(fromNodeId);
    const to = this.nodePositions.get(toNodeId);
    if (!from || !to) {
      throw new Error(`FloorLayout.restoreEdgeCurve: missing node position for edge "${edgeId}"`);
    }

    this.releaseEdgeAnchors(edgeId);

    // A saved side port on a chamber moves to the nearest top or bottom one.
    const resnap = (id: NodeId, port: number, other: NodeId): number => {
      if (!this.isChamber(id) || (this.portAllowed(id, port) && !this.isAnchorOccupied(id, port))) return port;
      return this.chamberPort(id, this.nodePositions.get(other)!) ?? port;
    };
    sourceAnchor = resnap(fromNodeId, sourceAnchor, toNodeId);
    targetAnchor = resnap(toNodeId, targetAnchor, fromNodeId);
    const sourceTaken = this.nodeAnchorUsage.get(fromNodeId)?.has(sourceAnchor);
    const targetTaken = this.nodeAnchorUsage.get(toNodeId)?.has(targetAnchor);
    if (sourceTaken || targetTaken) return false;

    this.occupyAnchor(fromNodeId, sourceAnchor);
    this.occupyAnchor(toNodeId, targetAnchor);
    this.edgeAnchors.set(edgeId, { sourceNodeId: fromNodeId, sourceAnchor, targetNodeId: toNodeId, targetAnchor });

    const fromAnchorPoint = this.portPoint(fromNodeId, from, sourceAnchor);
    const toAnchorPoint = this.portPoint(toNodeId, to, targetAnchor);
    this.edgeCurves.set(edgeId, this.buildEdgeGeometry(edgeId, fromAnchorPoint, toAnchorPoint, bow));
    this.edgeBow.set(edgeId, bow);
    return true;
  }

  removeEdgeCurve(edgeId: EdgeId): void {
    this.releaseEdgeAnchors(edgeId);
    this.edgeCurves.delete(edgeId);
    this.edgeBow.delete(edgeId);
    this.edgeInteriorPoints.delete(edgeId);
    this.edgeSegmentBows.delete(edgeId);
    this.edgeRouteKind.delete(edgeId);
  }

  /** Falcon, 2026-09-05 ("one continuous path... treating it as
   * simple paths connected as one"): layers a multi-segment shape
   * onto an edge that ALREADY exists (setEdgeCurve/restoreEdgeCurve
   * has already booked its two real anchors) -- called once, right
   * after creating the underlying single edge, when converting a
   * multi-segment sketch to a path. `interiorPoints` holds only the
   * shape points BETWEEN the two node-anchored ends (never the ends
   * themselves, which stay live-derived from this edge's own
   * anchors); `segmentBows` must have exactly interiorPoints.length+1
   * entries. Passing an empty interiorPoints array clears any
   * previously-set multi-segment shape, reverting to the plain
   * single-bow edge every ordinary path already is. */
  setEdgeSegments(edgeId: EdgeId, interiorPoints: Point[], segmentBows: number[]): void {
    if (interiorPoints.length === 0) {
      this.edgeInteriorPoints.delete(edgeId);
      this.edgeSegmentBows.delete(edgeId);
    } else {
      this.edgeInteriorPoints.set(edgeId, interiorPoints);
      this.edgeSegmentBows.set(edgeId, segmentBows);
    }
    const anchors = this.edgeAnchors.get(edgeId);
    if (!anchors) return;
    const fromPos = this.nodePositions.get(anchors.sourceNodeId);
    const toPos = this.nodePositions.get(anchors.targetNodeId);
    if (!fromPos || !toPos) return;
    const fromPoint = this.portPoint(anchors.sourceNodeId, fromPos, anchors.sourceAnchor);
    const toPoint = this.portPoint(anchors.targetNodeId, toPos, anchors.targetAnchor);
    const bow = this.edgeBow.get(edgeId) ?? 0;
    this.edgeCurves.set(edgeId, this.buildEdgeGeometry(edgeId, fromPoint, toPoint, bow));
  }

  /** Falcon, 2026-09-05: read-only views of a multi-segment edge's
   * stored shape -- undefined for an ordinary single-segment edge.
   * Used by persistence.ts (saving/restoring the shape alongside the
   * plain bow every edge already saves) and, later, any per-segment
   * editing UI. */
  getEdgeInteriorPoints(edgeId: EdgeId): Point[] | undefined {
    return this.edgeInteriorPoints.get(edgeId);
  }

  getEdgeSegmentBows(edgeId: EdgeId): number[] | undefined {
    return this.edgeSegmentBows.get(edgeId);
  }

  /** Falcon, 2026-09-05: updates ONE segment's bow on an edge that
   * already has a multi-segment shape -- a no-op if this edge has no
   * interior points at all (an ordinary edge uses setEdgeBow
   * instead). Mirrors SketchLayer.update's per-segment bow write. */
  setEdgeSegmentBow(edgeId: EdgeId, segmentIndex: number, bow: number): void {
    const interior = this.edgeInteriorPoints.get(edgeId);
    const bows = this.edgeSegmentBows.get(edgeId);
    if (!interior || interior.length === 0 || !bows) return;
    const nextBows = bows.map((b, i) => (i === segmentIndex ? bow : b));
    this.edgeSegmentBows.set(edgeId, nextBows);
    const anchors = this.edgeAnchors.get(edgeId);
    if (!anchors) return;
    const fromPos = this.nodePositions.get(anchors.sourceNodeId);
    const toPos = this.nodePositions.get(anchors.targetNodeId);
    if (!fromPos || !toPos) return;
    const fromPoint = this.portPoint(anchors.sourceNodeId, fromPos, anchors.sourceAnchor);
    const toPoint = this.portPoint(anchors.targetNodeId, toPos, anchors.targetAnchor);
    this.edgeCurves.set(edgeId, new MultiSegmentPath([fromPoint, ...interior, toPoint], nextBows));
  }

  /** The two TRUE (node-anchored) endpoints of an edge's curve, in
   * world space -- undefined if the edge has no recorded anchors or
   * either node has no position yet. Shared by the ribbon's Move/
   * Flip/Rotate MODIFY tools (Falcon, 2026-09-06) so they all reason
   * about the same two fixed points every one of them keeps pinned. */
  getEdgeEndpoints(edgeId: EdgeId): { from: Point; to: Point } | undefined {
    const anchors = this.edgeAnchors.get(edgeId);
    if (!anchors) return undefined;
    const fromPos = this.nodePositions.get(anchors.sourceNodeId);
    const toPos = this.nodePositions.get(anchors.targetNodeId);
    if (!fromPos || !toPos) return undefined;
    return {
      from: this.portPoint(anchors.sourceNodeId, fromPos, anchors.sourceAnchor),
      to: this.portPoint(anchors.targetNodeId, toPos, anchors.targetAnchor),
    };
  }

  /** The edge's current reshape-able interior points (Falcon,
   * 2026-09-06: Move/Flip/Rotate "reshape the curve, endpoints stay
   * pinned") -- whatever's already stored via setEdgeSegments, or,
   * for an ordinary single-bow edge that's never been reshaped
   * before, the ONE implied bend point its bow already describes
   * (bezier.ts's bendPoint -- the same perpendicular-offset formula
   * curveBetween itself uses). Read-only -- doesn't write/promote
   * anything, so it's safe to call just to check what a Move/Flip/
   * Rotate drag would start from. */
  getEdgeReshapePoints(edgeId: EdgeId): Point[] {
    const interior = this.edgeInteriorPoints.get(edgeId);
    if (interior && interior.length > 0) return interior;
    const ends = this.getEdgeEndpoints(edgeId);
    if (!ends) return [];
    return [bendPoint(ends.from, ends.to, this.edgeBow.get(edgeId) ?? 0)];
  }

  /** Overwrites an edge's reshape-able interior points -- the ONLY
   * way Move/Flip/Rotate ever write back. Promotes a plain single-bow
   * edge to a real stored multi-segment shape the first time this is
   * called (via setEdgeSegments): the new per-segment bows carry over
   * the edge's existing plain bow on every segment so the very first
   * frame of a drag doesn't visually jump, then are left alone (this
   * function never touches them again) so later per-segment bow
   * edits made through the properties panel survive further Move/
   * Flip/Rotate calls untouched. */
  setEdgeReshapePoints(edgeId: EdgeId, points: Point[]): void {
    const bow = this.edgeBow.get(edgeId) ?? 0;
    const existingBows = this.edgeSegmentBows.get(edgeId);
    const bows =
      existingBows && existingBows.length === points.length + 1
        ? existingBows
        : points.map(() => bow).concat(bow);
    this.setEdgeSegments(edgeId, points, bows);
  }

  /** Falcon, 2026-09-05: "dont allow overlapping of nodes and paths
   * (introduction of junctions and elevators later)" — scoped for
   * now to node-vs-node only (paths are curves, not points, and a
   * clean overlap test for those waits until junctions/elevators
   * actually exist). Nodes are approximated as circles of NODE_RADIUS
   * — the same approximation their octagon body already fits inside
   * — so two nodes "overlap" once their centers are closer than
   * 2×NODE_RADIUS. `exclude` lets a node (or, FBP014 2026-09-05,
   * every node in a multi-select group being dragged/duplicated
   * together) ignore its own current position while checking every
   * OTHER node — a single id or an array of ids, so a group move's
   * hard-block check can exclude the whole moving group in one call
   * rather than looping wouldOverlap per member. */
  wouldOverlap(candidate: Point, exclude?: NodeId | NodeId[]): boolean {
    const minDist = NODE_RADIUS * 2;
    const excludeSet = exclude === undefined ? undefined : new Set(Array.isArray(exclude) ? exclude : [exclude]);
    for (const [nodeId, pos] of this.nodePositions.entries()) {
      if (excludeSet?.has(nodeId)) continue;
      if (Math.hypot(pos.x - candidate.x, pos.y - candidate.y) < minDist) return true;
    }
    return false;
  }

  /** Docking (design doc §5.6, 2026-09-09 — "attaching the node
   * without needing to add a path in between"): the reference world
   * position `targetNodeId`'s compass direction `dir` (skin/octagon.ts's
   * port-index convention, same one octagonPortAnchor uses) points to
   * — the exact same `2 * NODE_RADIUS` boundary wouldOverlap already
   * treats as "not overlapping."
   *
   * Revised 2026-09-14 ("normal positioning" docking change, Falcon:
   * "still dock without having to snap to its edge that close ...
   * just enough to maintain the positioning"): a docked node is no
   * longer relocated here — App.tsx's handleDockNodes leaves it
   * exactly where the drag released it. This function's only
   * remaining job is as the reference point `nearestDockSlot` measures
   * distance against, to decide whether a drop counts as a dock at
   * all. The actual body-to-body gap for a real docked pair is
   * whatever `bodyGap` measures at their real (unmoved) positions, not
   * this function's fixed boundary distance — pathSkin.ts's
   * drawDockSeam sizes its connector plate to that real gap, and skips
   * drawing it altogether once the gap gets too large to read as a
   * seam (FluxCanvas.tsx's DOCK_SEAM_MAX_GAP). */
  dockedPosition(targetNodeId: NodeId, dir: number): Point | undefined {
    const center = this.nodePositions.get(targetNodeId);
    if (!center) return undefined;
    const angle = (dir * Math.PI) / 4;
    return { x: center.x + NODE_RADIUS * 2 * Math.cos(angle), y: center.y + NODE_RADIUS * 2 * Math.sin(angle) };
  }

  /** The nearest valid dock slot to `point`, docking `movingNodeId`
   * onto `targetNodeId` — tries all 8 compass directions and returns
   * the closest one within `maxDistance` whose facing anchor pair
   * (dir on the target, the opposite dir on the moving node) is
   * currently free on BOTH sides, or undefined if none qualifies
   * (either every direction is out of range, or the only in-range
   * ones already have that side's anchor taken by a real edge/sketch).
   * Anchor occupancy is checked here rather than left to the eventual
   * setEdgeCurve call so a caller (FluxCanvas's drag-release check)
   * can tell "no valid slot" apart from "found a slot" before doing
   * anything else. */
  nearestDockSlot(
    targetNodeId: NodeId,
    movingNodeId: NodeId,
    point: Point,
    maxDistance: number,
  ): { dir: number; position: Point } | undefined {
    let best: { dir: number; position: Point } | undefined;
    let bestDist = maxDistance;
    for (let dir = 0; dir < OCTAGON_PORT_COUNT; dir++) {
      if (this.isAnchorOccupied(targetNodeId, dir)) continue;
      const oppositeDir = (dir + OCTAGON_PORT_COUNT / 2) % OCTAGON_PORT_COUNT;
      if (this.isAnchorOccupied(movingNodeId, oppositeDir)) continue;
      const position = this.dockedPosition(targetNodeId, dir);
      if (!position) continue;
      const dist = Math.hypot(position.x - point.x, position.y - point.y);
      if (dist <= bestDist) {
        bestDist = dist;
        best = { dir, position };
      }
    }
    return best;
  }
}
