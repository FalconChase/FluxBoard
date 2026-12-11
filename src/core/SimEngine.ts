import { PEOPLE_KEY, stepPeople, type PeopleMap, type Workers } from './people';
import { setTankLevel } from './nodes/tank';
import { BURST_LAG } from './nodes/burst';
import { GraphModel } from './GraphModel';
import { NodeRuntimeStateStore } from './NodeRuntimeState';
import { withMarketCommand, type MarketVerb, type PaceVerb } from './market';
import { ANNOTATION_KEY, PATH_KEY, SIM_KEY, WIPE_ALL, applyCueAction, queuedEmits, releaseCueGroup, simSpeed, speedOfAction, type CueAction, type CueGroup, type ScheduledCue } from './cues';
import { isRevealAction } from './reveal';
import { withMood } from './nodes/mood';
import { nodeHandlers, type Action, type NodeTickContext } from './nodes/index';
import { emitOne } from './nodes/emit';
import type { EdgeDef, EdgeId, Item, NodeDef } from './types';
import { returnHandlingFor, stuckReturnedOf, type StuckReturnedToken } from './returnHandling';

/**
 * SimEngine — runs ticks over a GraphModel, owns trigger logic, emits
 * state deltas/events (design doc §6). Runs fully headless — no
 * rendering knowledge, ever — so it can run in a Web Worker later.
 *
 * Structurally a Petri net (design doc §6): source -> router ->
 * transform -> sink. Milestone 1 proved the core loop with exactly one
 * source and one sink. Milestone 3 generalizes delivery/dispatch to
 * the full node registry (distributor, sorter, mixer, buffer) via the
 * shared onItemArrival/trySpawn/tryDrain contract (design doc §4.3,
 * §9 step 3) — item `progress` (design doc §5.1) stays a plain number
 * per item per edge, no geometry, no curves.
 */

export interface InFlightItem {
  item: Item;
  edgeId: EdgeId;
  progress: number;
  /** Two-way edges: a refused item is travelling BACK toward the
   * source node (progress falls from 1 to 0). */
  returning?: boolean;
}

export interface SimEvent {
  kind: 'spawned' | 'forwarded' | 'delivered' | 'consumed' | 'signaled' | 'pulsed';
  /** Empty for 'signaled'/'pulsed' -- neither carries an item (design
   * doc §5.5; 'pulsed' is the 2026-09-11 Command Pulse-mode addition). */
  itemId: string;
  nodeId?: string;
  edgeId?: string;
  /** 'signaled' only -- the value written into the target's `open`
   * runtime state (or, for a Source's 'resetSignal' action, its
   * `resetSignal` field instead — see contract.ts's own doc comment;
   * reuses this same 'signaled' event kind rather than adding a new
   * one, since it's the same "level written into target state" shape). */
  value?: boolean;
}

/** JSON-safe picture of a running simulation (day, tokens on paths,
 * per-node counters) so a project can resume where it left off. */
export interface SimSnapshot {
  tick: number;
  dayProgress: number;
  itemIdSeq: number;
  items: InFlightItem[];
  nodeStates: Record<string, Record<string, unknown>>;
}

/** One item reaching the end of its path during the latest tick. Read by
 * the render driver so motion can be drawn all the way into the node and
 * straight on along the next path. Not part of saved state. */
export interface TickArrival {
  itemId: string;
  edgeId: EdgeId;
  /** The node at the end that was reached. */
  nodeId: string;
  /** Fraction of the tick (0..1) at which the end was reached; 0 for an
   * item that was already waiting there. */
  at: number;
  /** Progress value of that end: 1, or 0 for a returning item. */
  end: 0 | 1;
  /** True once the node accepted the item off the path. */
  delivered: boolean;
  /** Items the node put straight back onto a path while accepting it. */
  producedIds: string[];
}

const PROGRESS_EPSILON = 1e-9;
/** A carried-over item stays short of the end so it arrives next tick. */
const MAX_CARRIED_PROGRESS = 1 - 1e-6;

export class SimEngine {
  private tickArrivals = new Map<string, TickArrival>();
  private tickDt = 0;
  private items = new Map<string, InFlightItem>();
  private tickCount = 0;
  /** Shared calendar (Economics, 2026-10-24): fractional days since
   * start. One day = `secondsPerDayProvider()` logic seconds, a
   * project-wide setting so every node agrees what day it is. */
  private dayProgress = 0;
  secondsPerDayProvider: () => number = () => 1;
  /** Where people can walk, from whoever knows the board. None = nobody. */
  peopleMapProvider: () => PeopleMap | undefined = () => undefined;
  private itemIdSeq = 0;
  private events: SimEvent[] = [];
  /** Cues the sim fires itself, in tick order, so a take replays exactly. */
  private schedule: ScheduledCue[] = [];
  private scheduleAt = 0;

  constructor(
    private graph: GraphModel,
    private runtime: NodeRuntimeStateStore = new NodeRuntimeStateStore(),
  ) {}

  exportState(): SimSnapshot {
    const nodeStates: Record<string, Record<string, unknown>> = {};
    for (const [id, st] of this.runtime.entries()) nodeStates[id] = st;
    return JSON.parse(
      JSON.stringify({
        tick: this.tickCount,
        dayProgress: this.dayProgress,
        itemIdSeq: this.itemIdSeq,
        items: [...this.items.values()],
        nodeStates,
      }),
    ) as SimSnapshot;
  }

  /** Restores a snapshot, silently dropping anything that points at a
   * node/path that no longer exists. The sim works on its own copy. */
  importState(source: SimSnapshot): void {
    const snap = JSON.parse(JSON.stringify(source)) as SimSnapshot;
    this.resetState();
    this.tickCount = snap.tick ?? 0;
    this.dayProgress = snap.dayProgress ?? 0;
    this.itemIdSeq = snap.itemIdSeq ?? 0;
    for (const inFlight of snap.items ?? []) {
      if (!this.graph.getEdge(inFlight.edgeId)) continue;
      this.items.set(inFlight.item.id, inFlight);
    }
    for (const [id, st] of Object.entries(snap.nodeStates ?? {})) {
      if (this.graph.getNode(id) || id.startsWith(ANNOTATION_KEY) || id === SIM_KEY || id === PEOPLE_KEY) this.runtime.set(id, st);
    }
  }

  /** Back to day 1: no tokens on paths, every node counter cleared. */
  resetState(): void {
    this.items.clear();
    this.tickCount = 0;
    this.dayProgress = 0;
    this.itemIdSeq = 0;
    this.events = [];
    this.tickArrivals.clear();
    this.runtime.reset();
    this.scheduleAt = 0;
  }

  /** Fires one Timeline cue now. Its override lives in runtime state. */
  applyCue(key: string, action: CueAction, value?: number): void {
    // What is drawn is none of the sim's business (reveal.ts).
    if (isRevealAction(action)) return;
    if (action === 'do:wipe' || action === 'do:reset') {
      this.wipe(key, action === 'do:reset');
      return;
    }
    if (action === 'do:level') {
      const tank = this.graph.getNode(key);
      if (tank?.kind === 'tank' && typeof value === 'number') this.runtime.set(key, setTankLevel(tank.config, this.runtime.get(key) ?? {}, value));
      return;
    }
    if (key !== SIM_KEY && !key.startsWith(ANNOTATION_KEY) && !this.graph.getNode(key)) return;
    this.runtime.set(key, applyCueAction(this.runtime.get(key) ?? {}, action, value));
  }

  releaseCue(key: string, group: CueGroup): void {
    const state = this.runtime.get(key);
    if (state) this.runtime.set(key, releaseCueGroup(state, group));
  }

  /** Replaces the cues waiting on the sim's own clock; [] clears them. They
   * stay through a Reset, which starts them over. */
  setCueSchedule(cues: readonly ScheduledCue[]): void {
    this.schedule = [...cues].sort((a, b) => a.tick - b.tick);
    this.scheduleAt = 0;
  }

  /** Removes items in flight: all of them, those on one path (`e:<id>`),
   * or those on a node's own paths. `reset` also empties that node. Fire
   * cues still waiting go with them. */
  private wipe(key: string, reset: boolean): void {
    const edgeId = key.startsWith(PATH_KEY) ? key.slice(PATH_KEY.length) : undefined;
    const node = key === WIPE_ALL || edgeId !== undefined ? undefined : this.graph.getNode(key);
    if (key !== WIPE_ALL && edgeId === undefined && !node) return;
    for (const [id, inFlight] of [...this.items]) {
      const edge = this.graph.getEdge(inFlight.edgeId);
      const hit = key === WIPE_ALL || inFlight.edgeId === edgeId || (!!node && (edge?.source === node.id || edge?.target === node.id));
      if (!hit) continue;
      this.items.delete(id);
      this.tickArrivals.delete(id);
    }
    for (const [id, state] of this.runtime.entries()) {
      if (queuedEmits(state) > 0 && (key === WIPE_ALL || id === node?.id)) this.runtime.set(id, { ...state, emitQueue: 0 });
    }
    if (!node || !reset) return;
    const state = this.runtime.get(node.id) ?? {};
    const emptied: Record<string, unknown> = { ...state, balance: 0 };
    for (const field of ['queue', 'returned', 'stuckReturned', 'outbox']) if (Array.isArray(state[field])) emptied[field] = [];
    if (typeof state.pending === 'number') emptied.pending = 0;
    // A tank goes back to its starting level.
    if (node.kind === 'tank') delete emptied.slices;
    this.runtime.set(node.id, emptied);
  }

  /** After a restored snapshot: the cues up to its tick are already in it. */
  skipDueCues(): void {
    this.scheduleAt = 0;
    while ((this.schedule[this.scheduleAt]?.tick ?? Infinity) <= this.tickCount) this.scheduleAt++;
  }

  /** Fires every scheduled cue the sim has reached. */
  applyDueCues(): void {
    for (let c = this.schedule[this.scheduleAt]; c && c.tick <= this.tickCount; c = this.schedule[++this.scheduleAt]) this.applyCue(c.key, c.action, c.value);
  }

  /** How fast the sim's clock should run now, counting a speed cue that is
   * due and fires with the next tick. Whoever paces the ticks asks this. */
  getSpeed(): number {
    let speed = simSpeed(this.runtime.get(SIM_KEY));
    for (let i = this.scheduleAt, c = this.schedule[i]; c && c.tick <= this.tickCount; c = this.schedule[++i]) {
      if (c.key === SIM_KEY) speed = speedOfAction(c.action) ?? speed;
    }
    return speed;
  }

  getTick(): number {
    return this.tickCount;
  }

  getItemsInFlight(): InFlightItem[] {
    return [...this.items.values()];
  }

  /** Arrivals of the latest tick only. */
  getTickArrivals(): TickArrival[] {
    return [...this.tickArrivals.values()];
  }

  getNodeState(nodeId: string): Record<string, unknown> | undefined {
    return this.runtime.get(nodeId);
  }

  /** Returns and clears events recorded since the last call. */
  drainEvents(): SimEvent[] {
    const drained = this.events;
    this.events = [];
    return drained;
  }

  private nextItemId(): string {
    this.itemIdSeq += 1;
    return `item-${this.itemIdSeq}`;
  }

  /**
   * Advances the simulation by `dt`: move items, deliver arrivals, then
   * run per-tick node hooks (source spawn, buffer drain, ...). Order
   * matters — arrivals are processed before per-tick hooks so item
   * conservation is easy to reason about tick by tick.
   *
   * `itemSizeOf` (Falcon, 2026-09-09 — no-overlap spacing): an optional
   * plain resolver from an item's `type` tag to its Skin-layer
   * ObjectRegistry world-space size, handed in fresh every call by
   * whoever drives the sim (InterpolatedSimDriver, ultimately FluxCanvas,
   * which owns the ObjectRegistry instance) — SimEngine itself never
   * imports or caches anything from the Skin layer, same "never a
   * second source of truth" reasoning NodeTickContext's own callbacks
   * follow for Logic-layer data. Omitting it (every pre-existing
   * caller, including every test) disables spacing entirely regardless
   * of any edge's `respectItemSize` flag — fully backward compatible.
   *
   * Spacing is enforced LAST, once per tick, after arrivals are
   * delivered and every per-tick hook (including a source's own
   * spawn) has run — not folded into advanceItems' own per-item loop.
   * Caught empirically (see SimEngine.test.ts/verify.js): a source
   * spawning every tick places its new item at progress 0 via
   * runPerTickHooks, which runs AFTER advanceItems — a clamp living
   * inside advanceItems would miss that brand new item for the rest
   * of the current tick, leaving it unclamped right on top of
   * whatever trailing item was already held near 0 from the tick
   * before. Running the pass once more, over whatever is ACTUALLY in
   * flight by the time the tick is done, catches every item every
   * tick regardless of whether it got there by advancing, arriving,
   * or freshly spawning.
   */
  /** Current day of the shared calendar (1-based) -- display only (Calendar asset). */
  /** Tells a Market Agent or Order Book to do something; it acts on the next
   * tick. Held in runtime state, so Reset forgets it. */
  commandNode(nodeId: string, verb: MarketVerb | PaceVerb): void {
    this.runtime.set(nodeId, withMarketCommand(this.runtime.get(nodeId) ?? {}, verb));
  }

  getDay(): number {
    return Math.max(1, Math.floor(this.dayProgress - 1e-9) + 1);
  }

  tick(dt: number, itemSizeOf?: (itemType: string) => number): void {
    this.applyDueCues();
    const spd = this.secondsPerDayProvider();
    this.dayProgress += dt / (spd > 0 ? spd : 1);
    this.tickDt = dt;
    this.tickArrivals.clear();
    this.advanceItems(dt);
    this.deliverArrivals(itemSizeOf);
    this.stepPeople();
    this.runPerTickHooks(dt, itemSizeOf);
    if (itemSizeOf) this.enforceItemSpacing(itemSizeOf);
    this.tickCount += 1;
  }

  getWorkers(): Workers {
    return (this.runtime.get(PEOPLE_KEY)?.workers as Workers | undefined) ?? {};
  }

  /** Before the node hooks, so a payment handed over leaves the same tick. */
  private stepPeople(): void {
    const map = this.peopleMapProvider();
    if (!map || (map.workers.length === 0 && !this.runtime.get(PEOPLE_KEY))) return;
    const world = {
      getNode: (id: string) => this.graph.getNode(id),
      getState: (id: string) => this.runtime.get(id) ?? {},
      setState: (id: string, state: Record<string, unknown>) => this.runtime.set(id, state),
    };
    this.runtime.set(PEOPLE_KEY, { workers: stepPeople(map, this.getWorkers(), world, this.tickCount + 1) });
  }

  private advanceItems(dt: number): void {
    for (const inFlight of this.items.values()) {
      const edge = this.graph.getEdge(inFlight.edgeId);
      if (!edge || !edge.active) continue; // gated off: holds position, doesn't lose progress
      const before = inFlight.progress;
      const step = edge.flowRate * dt;
      const end = inFlight.returning ? 0 : 1;
      const next = inFlight.returning ? before - step : before + step;
      // The epsilon stops rounding (0.1 added ten times) from leaving an
      // item a hair short of the end for a whole extra tick.
      const reached = end === 1 ? next >= 1 - PROGRESS_EPSILON : next <= PROGRESS_EPSILON;
      inFlight.progress = reached ? end : next;
      const remaining = Math.abs(end - before);
      if (reached && step > 0 && remaining > 0) {
        this.tickArrivals.set(inFlight.item.id, {
          itemId: inFlight.item.id,
          edgeId: edge.id,
          nodeId: end === 1 ? edge.target : edge.source,
          at: Math.min(1, remaining / step),
          end,
          delivered: false,
          producedIds: [],
        });
      }
    }
  }

  private markDelivered(itemId: string, edgeId: EdgeId, nodeId: string, end: 0 | 1): TickArrival {
    let arrival = this.tickArrivals.get(itemId);
    if (!arrival) {
      arrival = { itemId, edgeId, nodeId, at: 0, end, delivered: false, producedIds: [] };
      this.tickArrivals.set(itemId, arrival);
    }
    arrival.delivered = true;
    return arrival;
  }

  /** Where an item forwarded by an arrival starts: it spends the unused
   * part of the tick on the new path, so it keeps moving through the node
   * instead of resting at its far side. Dock joints carry nothing. */
  private carriedProgress(arrival: TickArrival | undefined, edgeId: EdgeId): number {
    if (!arrival || arrival.at <= 0) return 0;
    const from = this.graph.getEdge(arrival.edgeId);
    const to = this.graph.getEdge(edgeId);
    if (!from || !to || !to.active || from.edgeKind === 'dock' || to.edgeKind === 'dock') return 0;
    return Math.min(MAX_CARRIED_PROGRESS, (1 - arrival.at) * this.tickDt * to.flowRate);
  }

  /**
   * No-overlap spacing (Falcon, 2026-09-09 — "is it possible to never
   * overlap the items ... i want them to behave like objects like it
   * respects the size of the object along a path"): for every edge
   * with two or more in-flight items opted in (`respectItemSize`),
   * walk from the item CLOSEST to arrival (largest progress — "ahead")
   * back toward the newest ("behind"), and hold each trailing item
   * back so it never closes to less than the combined world-space
   * size of the two items apart (his choice: each item's own size vs.
   * the one ahead), converted into progress units via this edge's own
   * bridged `pathLength`.
   *
   * Deliberately NOT floored at 0 (an earlier version was, and it was
   * wrong — caught empirically): a source spawning faster than a
   * congested edge can absorb piles up several items wanting to sit
   * "at the very start" in the same tick; flooring every one of them
   * at exactly progress 0 just moves the overlap from mid-path to the
   * entry point instead of removing it. Letting a fully-blocked
   * trailing item's progress go negative instead gives it its own
   * place in a virtual queue that extends backward past the path's
   * own start — same shape as a real line of objects backed up behind
   * a doorway, each still its own size apart even though none of them
   * have gone through it yet. A negative-progress item is simply not
   * drawn (FluxCanvas skips it, same idea as culling anything else
   * off-bounds) until its own turn arrives and its progress climbs
   * back past 0.
   */
  private enforceItemSpacing(itemSizeOf: (itemType: string) => number): void {
    const byEdge = new Map<EdgeId, InFlightItem[]>();
    for (const inFlight of this.items.values()) {
      const edge = this.graph.getEdge(inFlight.edgeId);
      if (!edge || !this.spacingEnabled(edge) || inFlight.returning) continue;
      let list = byEdge.get(inFlight.edgeId);
      if (!list) {
        list = [];
        byEdge.set(inFlight.edgeId, list);
      }
      list.push(inFlight);
    }

    for (const [edgeId, list] of byEdge) {
      const edge = this.graph.getEdge(edgeId);
      if (!edge || !edge.pathLength) continue;
      list.sort((a, b) => b.progress - a.progress);
      for (let i = 1; i < list.length; i++) {
        const ahead = list[i - 1]!;
        const behind = list[i]!;
        const gapWorld = itemSizeOf(ahead.item.type) + itemSizeOf(behind.item.type);
        const gapProgress = gapWorld / edge.pathLength;
        const maxAllowed = ahead.progress - gapProgress;
        if (behind.progress > maxAllowed) {
          behind.progress = maxAllowed;
        }
      }
    }
  }

  /** Falcon, 2026-09-09 ("i want it to be by default to respect item
   * sizes"): whether size-based spacing actually applies to `edge` —
   * true unless a specific edge explicitly opted out
   * (`respectItemSize === false`), or the edge hasn't had its
   * `pathLength` bridged in yet, or it's a `dock` edge (a dock's huge
   * flowRate and near-zero seam length make size-based spacing
   * meaningless there, and enforcing it risked reintroducing the exact
   * docked-chain stall design doc §5.8 fixed). Shared by both
   * enforceItemSpacing and sourceHasRoomToSpawn so the two features
   * agree on exactly which edges are "spacing edges." */
  private spacingEnabled(edge: EdgeDef): boolean {
    return edge.edgeKind !== 'dock' && !edge.freeFlow && edge.respectItemSize !== false && !!edge.pathLength && edge.pathLength > 0;
  }

  /** Falcon, 2026-09-09 ("i want to implement an auto deactivate on
   * the source node once the path is filled"), redesigned 2026-09-10
   * (see `sourceCanSpawnThisTick`'s doc comment — this is now a pure
   * read, never a trigger for writing anything back to the graph):
   * true unless spawning one more item of `node`'s configured
   * itemType, right now, onto its first active output edge, would
   * immediately violate that edge's own item-spacing rule (see
   * enforceItemSpacing) — i.e. there's genuinely nowhere left to put
   * it without it landing behind the path's own start. Mirrors
   * source.ts's own port selection (`outputEdges.find(e => e.active)`)
   * and itemType fallback exactly, so this always asks the question
   * about the SAME edge/item trySpawn would actually use. An edge
   * that isn't a spacing edge at all (see spacingEnabled) always
   * reports room — this feature only exists because spacing exists; a
   * source feeding an edge with no size enforcement keeps its old
   * always-spawn behavior untouched. */
  /** Shared core of "is there room on this edge for one more item of
   * this size" (2026-09-18 — Falcon: "it only ever refuses because
   * the downstream target (if docked) has no room and should still
   * continue if the path still has room for item"). Generalized off
   * the spawn-only version this used to be, so forwarding node kinds
   * (Buffer/Counter/Distributor/Gate/Transform, via backpressure.ts's
   * new targetCannotAcceptForward) can ask the exact same room
   * question a Source already asks itself before spawning, instead of
   * only ever checking the ultimate target's own stated capacity from
   * all the way back at the forwarding node. Edge-kind-agnostic on
   * purpose: `spacingEnabled` already excludes dock edges (and any
   * edge with spacing turned off, or no bridged pathLength yet),
   * reporting "always has room" for those — a caller that needs a
   * HARD check for a dock target still goes through
   * targetBufferIsFull for that case; this function only ever answers
   * the path-length question, never the target's. */
  private edgeHasRoomForItem(edgeId: EdgeId, itemType: string, itemSizeOf: (itemType: string) => number): boolean {
    const edge = this.graph.getEdge(edgeId);
    if (!edge || !this.spacingEnabled(edge)) return true;

    let nearest: InFlightItem | undefined;
    for (const inFlight of this.items.values()) {
      if (inFlight.edgeId !== edgeId) continue;
      if (!nearest || inFlight.progress < nearest.progress) nearest = inFlight;
    }
    if (!nearest) return true;

    const gapWorld = itemSizeOf(itemType) + itemSizeOf(nearest.item.type);
    const gapProgress = gapWorld / edge.pathLength!;
    return nearest.progress >= gapProgress;
  }

  private sourceHasRoomToSpawn(node: NodeDef, outputEdges: EdgeDef[], itemSizeOf: (itemType: string) => number): boolean {
    const edge = outputEdges.find((e) => e.active);
    if (!edge) return true;
    const itemType = typeof node.config.itemType === 'string' ? node.config.itemType : 'item';
    return this.edgeHasRoomForItem(edge.id, itemType, itemSizeOf);
  }

  /** Hand a token that travelled back to `parent` to its own arrival
   * logic (return handling 'deposit'). The handler sees the path as
   * REVERSED -- the token arrives at the anchor it originally left from.
   * True when the node took it. */
  private depositReturned(parent: NodeDef, edge: EdgeDef, item: Item, ctx: NodeTickContext): boolean {
    const handler = nodeHandlers[parent.kind]?.onItemArrival;
    if (!handler) return false;
    const state = this.runtime.get(parent.id) ?? {};
    const reversed: EdgeDef = { ...edge, source: edge.target, target: edge.source, sourcePort: edge.targetPort, targetPort: edge.sourcePort };
    const result = handler(item, parent, state, this.graph.outputEdges(parent.id), reversed, () => this.nextItemId(), ctx);
    if (result.accepted === false) return false;
    this.runtime.set(parent.id, result.newState);
    this.events.push({ kind: 'delivered', itemId: item.id, nodeId: parent.id, edgeId: edge.id });
    this.applyActions(result.actions, parent.id);
    return true;
  }

  /** Safety net: every tick, retry tokens parked in `stuckReturned`
   * (a node that refused a returned deposit). Order is preserved. */
  private retryStuckReturned(ctx: NodeTickContext): void {
    for (const node of this.graph.getAllNodes()) {
      const stuck = stuckReturnedOf(this.runtime.get(node.id));
      if (stuck.length === 0) continue;
      const remaining: StuckReturnedToken[] = [];
      for (const token of stuck) {
        const edge: EdgeDef = this.graph.getEdge(token.edgeId) ?? {
          id: token.edgeId, source: '', target: node.id, sourcePort: 0, targetPort: 0, flowRate: 1, active: true,
        };
        // Keep order: once one token is still stuck, the rest wait behind it.
        const took = remaining.length === 0 && this.depositReturned(node, edge, token.item, ctx);
        if (!took) remaining.push(token);
      }
      if (remaining.length !== stuck.length) {
        this.runtime.set(node.id, { ...(this.runtime.get(node.id) ?? {}), stuckReturned: remaining });
      }
    }
  }

  private deliverArrivals(itemSizeOf?: (itemType: string) => number): void {
    const ctx = this.makeTickContext(itemSizeOf);
    this.retryStuckReturned(ctx);
    // Two-way edges: items that finished travelling back are handled by
    // their source node per returnHandling() -- absorb, hold, or deposit.
    for (const [itemId, inFlight] of [...this.items.entries()]) {
      if (!inFlight.returning || inFlight.progress > 0) continue;
      const edge = this.graph.getEdge(inFlight.edgeId);
      const parent = edge ? this.graph.getNode(edge.source) : undefined;
      if (!edge || !parent) {
        inFlight.returning = false;
        inFlight.progress = 1;
        continue;
      }
      const st = this.runtime.get(parent.id) ?? {};
      // What was traded for is simply taken in: it is not refused money.
      const handling = inFlight.item.exchange ? 'absorb' : returnHandlingFor(parent, inFlight.item);
      if (handling === 'hold') {
        const held = Array.isArray(st.returned) ? (st.returned as Item[]) : [];
        this.runtime.set(parent.id, { ...st, returned: [...held, inFlight.item] });
        this.items.delete(itemId);
        this.markDelivered(itemId, edge.id, parent.id, 0);
        this.events.push({ kind: 'delivered', itemId, nodeId: parent.id, edgeId: edge.id });
      } else if (handling === 'deposit') {
        this.items.delete(itemId);
        this.markDelivered(itemId, edge.id, parent.id, 0);
        if (!this.depositReturned(parent, edge, inFlight.item, ctx)) {
          // Refused: park it (never lose money); the node warns until it clears.
          const cur = this.runtime.get(parent.id) ?? {};
          const stuck = stuckReturnedOf(cur);
          this.runtime.set(parent.id, { ...cur, stuckReturned: [...stuck, { item: inFlight.item, edgeId: edge.id }] });
        }
      } else {
        // Absorb -- always so for a Source -- the parent just swallows
        // a returned token (nothing piles up).
        const absorbed = typeof st.absorbedCount === 'number' ? st.absorbedCount : 0;
        this.runtime.set(parent.id, { ...st, absorbedCount: absorbed + 1 });
        this.items.delete(itemId);
        this.markDelivered(itemId, edge.id, parent.id, 0);
        this.events.push({ kind: 'consumed', itemId, nodeId: parent.id, edgeId: edge.id });
      }
    }

    const arrived = [...this.items.entries()].filter(([, inFlight]) => !inFlight.returning && inFlight.progress >= 1);

    for (const [itemId, inFlight] of arrived) {
      const edge = this.graph.getEdge(inFlight.edgeId);
      if (!edge) continue;
      const targetNode = this.graph.getNode(edge.target);
      if (!targetNode) continue;

      const handler = nodeHandlers[targetNode.kind]?.onItemArrival;
      if (!handler) {
        // Node kind has no arrival handler — leave the item parked at
        // progress 1 rather than destroying it.
        continue;
      }

      const state = this.runtime.get(targetNode.id) ?? {};
      const outputEdges = this.graph.outputEdges(targetNode.id);
      const result = handler(inFlight.item, targetNode, state, outputEdges, edge, () => this.nextItemId(), ctx);

      if (result.accepted === false) {
        // Node refused the item this tick (backpressure) — it stays
        // parked at progress 1 on its current edge, retried next tick.
        // On a two-way edge it instead turns around and goes back.
        if (edge.twoWay && this.graph.getNode(edge.source)) inFlight.returning = true;
        continue;
      }

      this.runtime.set(targetNode.id, result.newState);
      this.items.delete(itemId);
      this.events.push({ kind: 'delivered', itemId, nodeId: targetNode.id, edgeId: edge.id });

      const arrival = this.markDelivered(itemId, edge.id, targetNode.id, 1);
      this.applyActions(result.actions, targetNode.id, arrival);
      this.trade(edge, targetNode.id);
    }
  }

  /** Sends back what an accepted delivery was exchanged for. */
  private trade(edge: EdgeDef, targetId: string): void {
    if (!edge.exchange) return;
    const count = Math.max(1, Math.min(10, Math.round(edge.exchange.count) || 1));
    for (let i = 0; i < count; i++) {
      const item: Item = { id: this.nextItemId(), type: edge.exchange.itemType, exchange: true };
      // Past the end = still waiting inside the node, one behind another.
      this.items.set(item.id, { item, edgeId: edge.id, progress: 1 + i * BURST_LAG, returning: true });
      this.events.push({ kind: 'spawned', itemId: item.id, nodeId: targetId, edgeId: edge.id });
    }
  }

  /** Read-only accessors for the current runtime state, handed to
   * PerTickHooks that need to see beyond their own node (today: only
   * sensor's `evaluateSignals`, design doc §4.8) -- see NodeTickContext's
   * own doc comment in contract.ts. */
  private makeTickContext(itemSizeOf?: (itemType: string) => number): NodeTickContext {
    return {
      getNode: (id) => this.graph.getNode(id),
      getNodeState: (id) => this.runtime.get(id),
      getInputEdges: (id) => this.graph.inputEdges(id),
      getOutputEdges: (id) => this.graph.outputEdges(id),
      getDay: () => Math.floor(this.dayProgress - 1e-9) + 1,
      itemsOnEdge: (edgeId) => [...this.items.values()].filter((i) => i.edgeId === edgeId).length,
      edgeHasRoom: (edgeId, itemType) => (itemSizeOf ? this.edgeHasRoomForItem(edgeId, itemType, itemSizeOf) : true),
    };
  }

  /**
   * Falcon, 2026-09-09 ("on source node's properties i want it off by
   * default meaning its not spawning any item unless toggled on"),
   * REDESIGNED 2026-09-10 after the auto-deactivate/auto-resume half
   * of that same feature turned out to be the actual source of the
   * "blinking" bug: SimEngine used to be able to flip `node.config.active`
   * to false itself (marking the reason via a second `autoDeactivated`
   * flag) whenever the output path filled up, then flip it back once
   * room reopened. That self-toggling of a value the Properties panel
   * shows as a literal checkbox IS the blink — no matter how the
   * threshold was tuned (see the 2026-09-10 hysteresis attempt, since
   * superseded), a value that both a person AND the system can write
   * will keep visibly flipping as long as the system keeps writing it.
   *
   * Falcon's own fix, once he watched a recorded clip of it: make
   * `active` a PURE manual switch. SimEngine now only ever READS it
   * (`active !== false` — undefined still means the OLD pre-this-
   * feature default of "always try," so existing saves are
   * untouched) and never writes it back, under any circumstance. "No
   * room this tick" is handled exactly the way every other node's own
   * backpressure already works — the tick's spawn is silently skipped
   * — with no config write and therefore nothing to visibly flicker.
   * `autoDeactivated` is retired: no longer read or written anywhere;
   * a pre-existing save that happens to carry `true` on it is simply
   * an inert leftover field now, not a state this method still cares
   * about. A source that genuinely needs a visible, deliberate
   * open/closed valve — the thing the auto-deactivate feature was
   * really reaching for — gets one from a Gate node fed by a Sensor
   * instead (design doc §4.8): that pair already models exactly this,
   * with its own dedicated open/closed state, instead of overloading
   * a source's own on/off switch to double as one.
   */
  /** Extended 2026-09-10 (Falcon: "i want to add additional feature to
   * source node like it will deactivate by using sensor nodes
   * condition ... a new counter node ... compatible to be docked with
   * sensor and source node") — Source can now ALSO be gated by a
   * signal, layered on TOP of the pure-manual `active` switch above
   * rather than replacing it (both must allow spawning — Falcon's own
   * pick, "separate signal flag, ANDed with the switch"): reads
   * `state.open` off the SAME generic `'signal'` Action/runtime-state
   * field Gate already uses (applyActions writes `open` into ANY
   * signal edge's target, not just a Gate's — see its own comment
   * below), so wiring this up needed zero new SimEngine plumbing
   * beyond this one read.
   *
   * Revised same day (Falcon, immediately after: "sensor node only
   * senses and triggers signal[,] the command node is the one has
   * command on it"): that signal is never written by a Sensor
   * directly — only a Command node (command.ts) may target a Source
   * this way (App.tsx's isSourceSignalTarget enforces it at wire/dock
   * time), with the Sensor's own signal going to the Command instead
   * and the Command relaying it onward. This method doesn't know or
   * care about that distinction — `state.open` is just read generically
   * off whatever last wrote it — so the only thing that actually
   * changed here was who's allowed to write it, enforced entirely
   * outside SimEngine.
   *
   * Deliberately the OPPOSITE default from Gate, though, and that's
   * the one genuinely new piece of judgment here: Gate treats an unset
   * `open` as CLOSED (`state.open === true` required) because a Gate
   * with no Sensor wired in is meaningless — see gate.ts's own doc
   * comment, "can never open... by construction." A Source is the
   * opposite: it existed for a long time before this feature, every
   * already-saved graph has sources with no Command anywhere near
   * them, and none of those should suddenly stop spawning just because
   * this shipped. So a Source's signal gate defaults to OPEN
   * (`state.open !== false` — only an explicit `false`, which only
   * ever comes from a Command currently relaying a closed signal,
   * blocks it) and only ever starts mattering the moment someone
   * actually wires a Command in.
   *
   * Extended 2026-09-10, same session (Falcon: "i want the source node
   * to have a set or limited spawn feature like a switch like it only
   * outputs a user defined number of spawns or limited unlike the
   * default that is unlimited"): a 4th, independent gate, ANDed in
   * alongside the three above — every one of them already has to allow
   * spawning for a tick to actually happen, and this is no different.
   * `config.spawnLimitEnabled` is the switch (off by default, so every
   * existing Source keeps spawning unbounded exactly as before this
   * shipped — same "opt-in, never retroactively changes old graphs"
   * shape every other Source feature here uses); `config.spawnLimit` is
   * the user-defined ceiling. Compares against `state.spawnedCount` —
   * already tracked by source.ts's own trySpawn on every successful
   * spawn (it just had nothing reading it back before this) — so
   * hitting the limit needed zero new runtime-state plumbing, only this
   * one extra read. A disabled switch (or a Source that isn't even
   * kind 'source', though this method already returns early for that)
   * skips the check entirely, same "only matters once configured"
   * shape `open`/`active` already have. */
  private sourceCanSpawnThisTick(
    node: NodeDef,
    outputEdges: EdgeDef[],
    itemSizeOf: ((itemType: string) => number) | undefined,
    ctx: NodeTickContext,
  ): boolean {
    if (node.kind !== 'source') return true;
    const switched = ctx.getNodeState(node.id)?.cueActive;
    if (switched === false || (switched === undefined && node.config.active === false)) return false;
    if (ctx.getNodeState(node.id)?.open === false) return false;
    if (node.config.spawnLimitEnabled === true) {
      const limit = typeof node.config.spawnLimit === 'number' ? node.config.spawnLimit : 0;
      const spawnedCount = ctx.getNodeState(node.id)?.spawnedCount;
      if ((typeof spawnedCount === 'number' ? spawnedCount : 0) >= limit) return false;
    }
    if (!itemSizeOf) return true;
    return this.sourceHasRoomToSpawn(node, outputEdges, itemSizeOf);
  }

  private runPerTickHooks(dt: number, itemSizeOf?: (itemType: string) => number): void {
    const ctx = this.makeTickContext(itemSizeOf);
    for (const node of this.graph.getAllNodes()) {
      const behavior = nodeHandlers[node.kind];
      if (!behavior) continue;

      const outputEdges = this.graph.outputEdges(node.id);
      // Switched off by a cue: to the node its paths look full, so money
      // waits inside it (nothing is lost) until it is switched back on.
      const own = this.runtime.get(node.id)?.cueActive === false ? { ...ctx, edgeHasRoom: () => false } : ctx;

      if (behavior.trySpawn && this.sourceCanSpawnThisTick(node, outputEdges, itemSizeOf, ctx)) {
        const state = this.runtime.get(node.id) ?? {};
        const result = behavior.trySpawn(node, state, outputEdges, dt, () => this.nextItemId(), own);
        this.runtime.set(node.id, result.newState);
        this.applyActions(result.actions, node.id);
      }

      if (behavior.tryDrain) {
        const state = this.runtime.get(node.id) ?? {};
        const result = behavior.tryDrain(node, state, outputEdges, dt, () => this.nextItemId(), own);
        this.runtime.set(node.id, result.newState);
        this.applyActions(result.actions, node.id);
      }

      if (behavior.evaluateSignals) {
        const state = this.runtime.get(node.id) ?? {};
        const result = behavior.evaluateSignals(node, state, outputEdges, dt, () => this.nextItemId(), ctx);
        this.runtime.set(node.id, result.newState);
        this.applyActions(result.actions, node.id);
      }

      if (behavior.onTick) {
        const state = this.runtime.get(node.id) ?? {};
        const result = behavior.onTick(node, state, outputEdges, dt, () => this.nextItemId(), own);
        this.runtime.set(node.id, result.newState);
        this.applyActions(result.actions, node.id);
      }
    }
    // Fire cues: one item per node per tick, switched on or not.
    for (const node of this.graph.getAllNodes()) {
      const state = this.runtime.get(node.id);
      if (!state || queuedEmits(state) <= 0) continue;
      const result = emitOne(node, state, this.graph.outputEdges(node.id), () => this.nextItemId(), ctx);
      this.runtime.set(node.id, result.newState);
      this.applyActions(result.actions, node.id);
    }
    for (const node of this.graph.getAllNodes()) {
      const observe = nodeHandlers[node.kind]?.observe;
      if (!observe) continue;
      const result = observe(node, this.runtime.get(node.id) ?? {}, this.graph.outputEdges(node.id), dt, () => this.nextItemId(), ctx);
      this.runtime.set(node.id, result.newState);
    }
  }

  private applyActions(actions: Action[], originNodeId?: string, arrival?: TickArrival): void {
    for (const action of actions) {
      if (action.type === 'send' || action.type === 'forward' || action.type === 'sendBack') {
        arrival?.producedIds.push(action.item.id);
      }
      if (action.type === 'send') {
        this.items.set(action.item.id, { item: action.item, edgeId: action.edgeId, progress: this.carriedProgress(arrival, action.edgeId) - (action.lag ?? 0) });
        this.events.push({ kind: 'spawned', itemId: action.item.id, nodeId: originNodeId, edgeId: action.edgeId });
      } else if (action.type === 'forward') {
        this.items.set(action.item.id, { item: action.item, edgeId: action.edgeId, progress: this.carriedProgress(arrival, action.edgeId) });
        this.events.push({ kind: 'forwarded', itemId: action.item.id, nodeId: originNodeId, edgeId: action.edgeId });
      } else if (action.type === 'sendBack') {
        // Enters at the TARGET end, already travelling back to the source.
        this.items.set(action.item.id, { item: action.item, edgeId: action.edgeId, progress: 1, returning: true });
        this.events.push({ kind: 'spawned', itemId: action.item.id, nodeId: originNodeId, edgeId: action.edgeId });
      } else if (action.type === 'consume') {
        this.events.push({ kind: 'consumed', itemId: action.item.id });
      } else if (action.type === 'signal') {
        // Design doc §5.5 -- a signal never becomes an in-flight item;
        // it's written straight into the TARGET node's runtime state
        // (not the emitting Sensor's/Command's), bypassing progress/
        // arrival entirely.
        const edge = this.graph.getEdge(action.edgeId);
        if (!edge) continue;
        const targetState = this.runtime.get(edge.target) ?? {};
        this.runtime.set(edge.target, { ...targetState, open: action.value });
        this.events.push({
          kind: 'signaled',
          itemId: '',
          nodeId: edge.target,
          edgeId: action.edgeId,
          value: action.value,
        });
      } else if (action.type === 'pulse') {
        // 2026-09-11 (Command's Pulse duration mode) -- the one-shot
        // sibling of 'signal': bumps a counter instead of writing a
        // level, so the target (gate.ts/source.ts) can detect "a fresh
        // pulse arrived" independent of whatever `open` currently
        // holds, and decide for itself what consuming it means.
        const edge = this.graph.getEdge(action.edgeId);
        if (!edge) continue;
        const targetState = this.runtime.get(edge.target) ?? {};
        const pulseSeq = typeof targetState.pulseSeq === 'number' ? targetState.pulseSeq : 0;
        this.runtime.set(edge.target, { ...targetState, pulseSeq: pulseSeq + 1 });
        this.events.push({ kind: 'pulsed', itemId: '', nodeId: edge.target, edgeId: action.edgeId });
      } else if (action.type === 'command') {
        const edge = this.graph.getEdge(action.edgeId);
        if (!edge) continue;
        this.commandNode(edge.target, action.verb);
        this.events.push({ kind: 'pulsed', itemId: '', nodeId: edge.target, edgeId: action.edgeId });
      } else if (action.type === 'mood') {
        const edge = this.graph.getEdge(action.edgeId);
        if (!edge) continue;
        this.runtime.set(edge.target, withMood(this.runtime.get(edge.target) ?? {}, edge.id, action.mood));
        this.events.push({ kind: 'pulsed', itemId: '', nodeId: edge.target, edgeId: action.edgeId });
      } else if (action.type === 'resetSignal') {
        // 2026-09-11 follow-up (contract.ts's own doc comment has the
        // full rationale) -- structurally identical to 'signal' above,
        // just written into a separate `resetSignal` field instead of
        // `open` so a Command wired to reset a Source's spawn count
        // never collides with a DIFFERENT Command wired to that same
        // Source's ordinary activate/deactivate gate.
        const edge = this.graph.getEdge(action.edgeId);
        if (!edge) continue;
        const targetState = this.runtime.get(edge.target) ?? {};
        this.runtime.set(edge.target, { ...targetState, resetSignal: action.value });
        this.events.push({
          kind: 'signaled',
          itemId: '',
          nodeId: edge.target,
          edgeId: action.edgeId,
          value: action.value,
        });
      }
    }
  }
}
