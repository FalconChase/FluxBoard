import type { CurrencyCode } from './money';

/**
 * Logic-layer types (see design doc §2, §4.4).
 *
 * These describe topology and functional config only — no coordinates,
 * no styling. Floor and Skin layers define their own types that reference
 * these ids but never the reverse.
 */

export type NodeId = string;
export type EdgeId = string;

/** Flat type tag for v1 items (design doc §4.7). */
export type ItemType = string;

export interface Item {
  id: string;
  type: ItemType;
  /** Optional monetary value as INTEGER centavos (Economics category,
   * 2026-10-24; see money.ts). Absent = an ordinary valueless item. */
  value?: number;
  /** Money label this item's value is shown with on its token
   * (Economics, 2026-10-24); absent = numbers only. Set by Salary,
   * inherited by Allocator's shares. */
  currency?: CurrencyCode;
  /** true = don't draw this item's value on its token. */
  hideValue?: boolean;
  /** Sent back in exchange for a delivery (EdgeDef.exchange). */
  exchange?: boolean;
  /** An order travelling from a Market Agent to an Order Book. */
  order?: OrderTicket;
  /** Money lent by this Debt: an Agent taking it in trades on margin. */
  loanFrom?: NodeId;
  /** A Market Agent's repayment to its lender, from this Agent. */
  repayFrom?: NodeId;
}

export interface OrderLeg {
  side: 'buy' | 'sell';
  qty: number;
  /** Integer centavos. */
  limit: number;
  /** A resting position: waits in the book instead of trading. */
  post?: boolean;
  /** A block trade: fills whatever the book holds and moves the price. */
  block?: boolean;
}

export interface OrderTicket {
  agentId: NodeId;
  legs: OrderLeg[];
  /** A margin call: pull the Agent's resting orders and sell everything. */
  liquidate?: boolean;
  /** Ticks an unfilled triggered order stays in the book. */
  ttl: number;
}

export type NodeKind =
  | 'source'
  | 'distributor'
  | 'merger'
  | 'sorter'
  | 'mixer'
  | 'buffer'
  | 'sink'
  /** Trigger system (design doc §4.8, 2026-09-09 node-design session).
   * 1 in / 1 out valve — no storage of its own. Opens only while its
   * runtime state's `open` flag is true, which only a connected
   * Sensor's signal ever sets (see `evaluateSignals` in contract.ts
   * and sensor.ts) — a Gate with no Sensor wired to it can never open,
   * by construction, not by a separate validation rule. */
  | 'gate'
  /** Trigger system (design doc §4.8) — reads a condition (v1: another
   * node's queue length, e.g. a "Silo" — just a buffer at larger
   * capacity, §4.2) and fires a level-based signal down its outgoing
   * signal edges (edgeKind: 'signal', below) to every connected Gate.
   * Carries no physical item and has no onItemArrival at all. */
  | 'sensor'
  /** Counter (design doc §4.8/§5.7 follow-up, 2026-09-10 — Falcon: "a
   * new counter node this node only acts as a counter like it only
   * counts what pass to it unlike buffer/silo that stores items"): 1
   * real item input, 1 real item output, no storage of its own —
   * every arrival is immediately forwarded onward (subject to the same
   * downstream-capacity check distributor/buffer already use) while
   * `state.count` ticks up. Exists to be WATCHED: dockable/wireable
   * with a Sensor (which reads `count` as a metric, mirroring how it
   * already reads a Buffer's `queue.length`) and with a Source (a
   * physical item dock, so a Counter can sit right at a Source's
   * output and tally everything it spawns) and with a Buffer/Silo.
   * See counter.ts. */
  | 'counter'
  /** Command (design doc §4.8 follow-up, 2026-09-10 — Falcon:
   * "sensor node only senses and triggers signal[,] the command node
   * is the one has command on it ... if a command node receives a
   * signal it will do a command to the node attached to it say source
   * node"): the missing "act" half of the Sensor relationship, for a
   * Source's active/inactive switch specifically — the same
   * senses-vs-acts split Sensor/Gate already have for item flow.
   * ZERO physical ports, both its ports are copper/signal-only (like
   * Sensor): one signal IN from a Sensor, one signal OUT to a Source,
   * strictly one-to-one (Falcon's pick over allowing several on
   * either side). Every tick it just relays whatever it last received
   * from its Sensor back out to its Source, level-based like Sensor
   * itself — no storage, no threshold/comparator of its own, nothing
   * to configure. Docking/wiring it TO a Sensor has no effect ON that
   * Sensor (a Command only ever commands what's on its OUTPUT side);
   * only its Source side is ever actually commanded. See command.ts. */
  | 'command'
  /** Transform (2026-09-10 — originally explored as a "Mixer used with
   * a single input/output port" during the §4.8 node-design session
   * and dropped there; revisited and built the same day this feature
   * list otherwise closed out, as its own dedicated kind rather than a
   * constrained Mixer config). 1 real item input, 1 real item output,
   * no storage of its own — an arriving item is relabeled from
   * `config.inputType` to `config.outputType` and forwarded onward the
   * SAME tick it arrives (confirmed: instant passthrough, no
   * processing delay). One fixed A -> B rule per node (confirmed, over
   * a Sorter-style rule LIST) — for several conversions, place several
   * Transform nodes. See transform.ts. */
  | 'transform'
  /** Time (2026-09-11, Command/Counter/Time trigger-system extension)
   * — a clock, zero physical ports of its own (same "pure state node"
   * shape as Sensor/Command — no onItemArrival). Runs its own internal
   * clock every tick, unconditionally, advancing `state.value` per
   * `config.mode` ('countdown' — counts down from `config.duration` to
   * 0 and holds there, or 'countup' — counts up from 0 with no
   * ceiling). Does NOT emit a signal on its own — it's watched the
   * exact same way a Buffer/Counter is (a Sensor's `readMetric` reads
   * `state.value` directly off its runtime state), never an emitter
   * itself. Resettable ONLY by a Command node (confirmed: Command
   * only, not any Sensor directly — see command.ts) wired/docked to its
   * one signal-only input slot, which snaps `value` back to its mode's
   * starting point. See time.ts. */
  | 'time'
  /** Operation (build prompt "Operation Node," 2026-09-17): reads two
   * live numeric operands — each wired in over an ordinary copper/
   * signal edge from a Counter, Buffer, Source, Time, or another
   * Operation node's own output — and combines them with
   * `config.operation` ('add' | 'subtract', default 'subtract': net =
   * inflow - outflow). Zero physical ports, same "pure state node"
   * shape as Sensor/Command/Time (no onItemArrival) — see
   * operation.ts. The live result is stored as `state.result`,
   * recomputed every tick (onTick, mirroring Counter's own
   * unconditional per-tick hook) and surfaced two ways: as this
   * node's own canvas badge (nodeSkin.ts's getBadgeCount, formatted
   * per `config.format` — 'number' | 'currency') and as an ordinary
   * watched value any downstream Operation's own Input A/B, or a
   * Sensor, can read straight off this node's runtime state — no
   * signal Action is ever emitted, the exact same "watched, not
   * emitting" relationship Buffer/Counter/Time already have. No
   * clamping: a Subtract where B > A yields a negative `result`,
   * rendered as-is (intentional — overdraft/debt visualizations). */
  | 'operation'
  /** Salary (Economics, 2026-10-24): periodic Source-like node that
   * releases one valued item per payday. See salary.ts. */
  | 'salary'
  /** Allocator (Economics, 2026-10-24): splits an item's value across
   * its outputs by weight, in whole centavos. See allocator.ts. */
  | 'allocator'
  /** Account (Economics, 2026-10-24): stores incoming value and pays
   * it out per-port on a schedule. See account.ts. */
  | 'account'
  /** Yield (Economics, 2026-10-24): holds capital, earns monthly
   * effective interest, pays it out or compounds it. See yield.ts. */
  | 'yield'
  /** Price (Economics, 2026-10-24): gives a passing object a money
   * value by item type. See price.ts. */
  | 'price'
  /** Deductive (Economics, 2026-10-24): fixed amounts per output,
   * the blank output takes the overflow. See deductive.ts. */
  | 'deductive'
  /** Debt (Economics, 2026-10-28): a loan with interest and terms; one
   * port, repayments in, the loan and any change back along the same
   * path. See debt.ts. */
  | 'debt'
  /** Market Agent: a trader with its own cash and units that sends buy and
   * sell orders to an Order Book. See agent.ts. */
  | 'agent'
  | 'desk'
  /** Order Book & Chart: matches orders and keeps the price history it
   * draws as a chart card. See orderbook.ts. */
  | 'orderbook'
  /** Currency Exchange: converts money between two currencies (nodes/fx.ts). */
  | 'fx'
  /** Chamber node: money meets people (nodes/station.ts). */
  | 'station'
  /** Tank: a liquid or stacked level (nodes/tank.ts). */
  | 'tank'
  /** Collector: gathers reading wires into a trunk for a graph's ports (nodes/collector.ts). */
  | 'collector'
  /** Progress / Balance Graph: charts what other nodes hold over time,
   * through observer links that never take from them. See progress.ts. */
  | 'progress';

/** Pure topology + static config for one node. No runtime state here. */
export interface NodeDef {
  id: NodeId;
  kind: NodeKind;
  // Per-kind config (spawn rate, recipe, rules, capacity, overflowPolicy...)
  // is intentionally left to be added per node type as milestone 3 builds
  // out the registry (design doc §4.2, §4.6).
  config: Record<string, unknown>;
  /** Not drawn until a Reveal cue shows it. The sim runs it regardless. */
  initiallyHidden?: boolean;
}

/** Pure topology + static config for one edge. No geometry, no style. */
export interface EdgeDef {
  id: EdgeId;
  source: NodeId;
  target: NodeId;
  sourcePort: number;
  targetPort: number;
  flowRate: number;
  /** Edge gating (design doc §7) — independent of flowRate. */
  active: boolean;
  /** Falcon, 2026-09-05 ("the longer the path the faster it is, the
   * shorter the path the slower is it, can you explain... Option D"):
   * opt-in per edge. When true, flowRate is no longer something you
   * set directly — App.tsx's own poll keeps recomputing it from
   * `lockedSpeed` (a real world-units/second target) any time this
   * path's on-screen length changes, so the item's APPARENT speed
   * stays pinned regardless of how the path gets resized. Off by
   * default — an edge with no lock behaves exactly as it always has
   * (flowRate is the literal source of truth, apparent speed drifts
   * as the path is resized). */
  speedLocked?: boolean;
  /** The pinned real-world speed (world units/second) this edge's
   * flowRate is kept solving for while speedLocked is true. Ignored
   * (but not cleared) whenever speedLocked is false. */
  lockedSpeed?: number;
  /** Design doc §5.5 (2026-09-09 node-design session): a Sensor→Gate
   * connection is a distinct path kind from every edge above — it
   * carries an event/pulse, not a physical Item, so it never gets a
   * `progress` value or an in-flight item token and needs no
   * conservation accounting. Optional, defaulting to item-carrying
   * behavior (undefined === 'item'), same "no version bump" convention
   * as speedLocked/lockedSpeed above — every pre-existing edge in a
   * saved project keeps behaving exactly as it always has.
   *
   * 'dock' (design doc §5.6, 2026-09-09 docking follow-up): a Gate↔
   * Buffer/Silo connection made by dragging the two nodes to touch
   * rather than drawing a path — still a completely ordinary item-
   * carrying edge to every node behavior (gate.ts/buffer.ts's
   * onItemArrival don't need to know or care), the ONLY difference is
   * an intentionally huge `flowRate` (App.tsx's DOCK_FLOW_RATE) so an
   * item's `progress` crosses 0→1 in a single tick — no new SimEngine
   * mechanism, reusing 100% of the existing send/forward/arrival
   * machinery, per Falcon's explicit choice of that option over a
   * deeper "merged single node" alternative. Skin never draws it as a
   * conveyor/tube (FluxCanvas skips it in the normal path-render
   * passes) — instead a small connector seam is drawn between the two
   * touching octagons (pathSkin.ts's drawDockSeam), and it's excluded
   * from click-to-select (FluxCanvas's hitTestEdge) since its curve is
   * only a few world-units long by construction (see FloorLayout's
   * dockedPosition — touching distance is the same 2×NODE_RADIUS
   * boundary wouldOverlap already treats as "not overlapping", which
   * sits slightly outside the octagons' actual edge-to-edge apothem
   * distance, leaving the small gap the seam visually fills).
   *
   * NOTE (design doc §5.7, 2026-09-09 follow-up): 'dock' is no longer
   * the only edgeKind a drag-to-dock gesture can produce — a Silo↔
   * Sensor dock is a copper/signal connection, not an item edge (see
   * `docked` below and App.tsx's handleDockNodes), so it's created
   * with edgeKind: 'signal' instead. 'dock' itself keeps meaning
   * exactly what it always did: a huge-flowRate real item edge drawn
   * as a connector seam. */
  edgeKind?: 'item' | 'signal' | 'dock';
  /** Docking (design doc §5.6/§5.7, 2026-09-09): true for every edge
   * created by the drag-to-snap dock gesture, REGARDLESS of its
   * edgeKind — orthogonal to edgeKind on purpose. edgeKind still
   * governs routing/rendering (does this edge carry real items? does
   * it draw as a seam or a normal path?); `docked` governs a separate
   * concern, whether the two endpoints are "attached as one unit" for
   * UI purposes: FluxCanvas's group-move (dragging either docked node
   * moves the whole transitively-docked chain) and PropertiesPanel's
   * DockSection (flip direction / detach). A Gate↔Buffer or Buffer↔
   * Buffer dock is both `edgeKind: 'dock'` AND `docked: true` (the two
   * happened to always coincide before this field existed); a Buffer↔
   * Sensor dock is `edgeKind: 'signal'` (so it never carries a real
   * item and renders as an ordinary copper wire) but still `docked:
   * true` (so it still groups/detaches like any other dock). Undefined
   * on every edge from before this existed, or from a plain hand-drawn
   * wire — both mean "not docked," same "no version bump" convention
   * as edgeKind/speedLocked above. */
  docked?: boolean;
  /** Two-way path (Falcon, 2026-10-24: "a path where a rejected token
   * goes back to the parent node"): when the target REFUSES an item
   * that has reached the end of this edge, the item turns around and
   * travels back along the same path to the source node, which
   * absorbs it by default (a Source always does) or, for other nodes, holds it (node config `onReturn: 'hold'`,
   * `state.returned`, shown as a small badge on that node).
   * Undefined/false = the old behavior (a refused item waits at the
   * end of the path and is retried). */
  twoWay?: boolean;
  /** A trade: every item the target accepts from this path sends `count`
   * items of `itemType` back to the source. What comes back carries no money
   * value, so a trade never creates money; the source just takes it in. */
  exchange?: { itemType: ItemType; count: number };
  /** The returning lane of a two-lane route: the id of the outgoing lane. */
  laneOf?: EdgeId;
  /** Falcon, 2026-09-09 ("is it possible to never overlap the items
   * like they wont continue piling up ... respects the size of the
   * object along a path"; then, same day, "i want it to be by default
   * to respect item sizes"): DEFAULT ON — undefined/anything but an
   * explicit `false` means enabled, the one field in this file that
   * inverts the usual "undefined means old/off behavior" convention,
   * by his own direct request. Set it to `false` on a specific edge to
   * opt that one path OUT (still a per-edge override, just flipped
   * from how speedLocked/docked/etc. default). When enabled, SimEngine
   * keeps every item on this edge at least its own size's worth of
   * clearance (plus the size of whichever item is directly ahead of
   * it) behind that item, rather than letting items' progress values
   * close in on each other freely — a trailing item that would
   * otherwise catch up to the one ahead is held back instead, exactly
   * like a physical object queuing behind another. Never applies to a
   * `dock` edge regardless of this flag (SimEngine checks
   * `edgeKind !== 'dock'` too) — a dock's huge flowRate and near-zero
   * seam length make size-based spacing meaningless there and risk
   * reintroducing the exact docked-chain stall design doc §5.8 fixed. */
  respectItemSize?: boolean;
  /** The bridged real-world length (design doc §2's "never a second
   * source of truth," same bridging shape as lockedSpeed) of this
   * edge's CURRENT path, in Floor-layer world units — kept in sync by
   * App.tsx's own poll for every edge respectItemSize doesn't
   * explicitly disable (mirrors the speed-lock poll exactly: Floor-
   * layer length changes through several different mutation sites —
   * node moves, curvature edits, anchor reassignment — with no single
   * handler to instrument instead). SimEngine needs this to convert a
   * world-space item size (Skin-layer ObjectRegistry data, itself
   * bridged in per-tick as a plain resolver function, never imported
   * directly) into a minimum PROGRESS gap between two items on this
   * edge: gapProgress = (sizeOfItemAhead + sizeOfThisItem) /
   * pathLength. Ignored (but not cleared) whenever respectItemSize is
   * explicitly false, same convention as lockedSpeed while
   * speedLocked is false. */
  pathLength?: number;
  /** Packets may ride close together (the Glow stream style fans them out
   * instead). Kept in step with the path's style by App.tsx's poll. */
  freeFlow?: boolean;
  /** Not drawn until a Reveal or Cascade cue shows it. The sim runs it
   * regardless. For a two-lane route the outgoing lane's flag counts. */
  initiallyHidden?: boolean;
}
