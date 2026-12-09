import type { RuntimeState } from '../NodeRuntimeState';
import type { EdgeDef, NodeDef, NodeId, NodeKind } from '../types';
import { debtOwed } from './debt';
import { fxRate } from './fx';
import type { NodeBehavior, PerTickHook } from './contract';
import { MAX_PORTS, graphPortsOf, graphSectionsOf, portsModeOf, stopCheck } from './progressSections';
import { COLLECTOR_KIND, portReader } from './collector';

/**
 * Progress / Balance Graph: a recorder for up to MAX_TRACKED other
 * nodes. Per calendar day it keeps each one's closing figure and what
 * came in and went out, plus a passbook of the latest entries. A tracked
 * node is joined to it by an observer link — an `edgeKind: 'signal'`
 * edge from the node INTO the graph. Signal edges never carry items
 * (every node handler skips them when picking a real output), so
 * tracking never drains anything.
 *
 * The record lives in runtime state, so Reset forgets it and a replay
 * from Day 1 draws the same curves. It is a rolling one: the oldest days
 * and entries fall off the end.
 */

export const MAX_TRACKED = 3;
export const MAX_DAYS = 720;
/** A graph with numbered ports keeps ten years of daily figures. */
export const MAX_DAYS_SECTIONS = 3650;
export const MAX_ENTRIES = 120;

export const TRACKABLE_KINDS: readonly NodeKind[] = ['account', 'yield', 'debt', 'buffer', 'allocator', 'counter', 'sink', 'operation', 'fx'];

export const isTrackableKind = (kind: NodeKind): boolean => TRACKABLE_KINDS.includes(kind);

/** One line of the passbook: money (or items) in or out of a node. */
export interface ProgressEntry {
  day: number;
  id: NodeId;
  /** Positive came in, negative went out. */
  amount: number;
  /** What the node held after it. */
  balance: number;
}

export interface ProgressHistory {
  /** Calendar days recorded, oldest first. */
  days: number[];
  /** Per tracked node, aligned with `days`: the day's closing figure
   * (null before it was linked) and what came in and went out. */
  series: Record<NodeId, (number | null)[]>;
  inflow: Record<NodeId, number[]>;
  outflow: Record<NodeId, number[]>;
  entries: ProgressEntry[];
  /** The last reading of each node, to tell what has changed since. */
  last: Record<NodeId, TrackedValue>;
  /** Tracked nodes whose figures are money. */
  money: Record<NodeId, boolean>;
}

export interface TrackedValue {
  /** In display units: money in whole currency (100 centavos = 1). */
  value: number;
  money: boolean;
  /** Running totals ever in and out, for nodes that count them. */
  totalIn?: number;
  totalOut?: number;
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** What one node holds right now. `wasMoney` keeps a node that has held
 * money reading as money after it empties. */
export function trackedValue(node: NodeDef, state: RuntimeState, wasMoney = false): TrackedValue {
  const money = (cents: number): TrackedValue => ({ value: cents / 100, money: true });
  const count = (value: number): TrackedValue => ({ value, money: false });
  switch (node.kind) {
    case 'account':
    case 'yield':
      return { ...money(num(state.balance)), totalIn: num(state.totalIn) / 100, totalOut: num(state.totalOut) / 100 };
    case 'debt':
      return money(debtOwed(state));
    case 'buffer': {
      const queue = Array.isArray(state.queue) ? (state.queue as { value?: unknown }[]) : [];
      const valued = queue.some((q) => typeof q.value === 'number');
      if (valued || (wasMoney && queue.length === 0)) return money(queue.reduce((sum, q) => sum + num(q.value), 0));
      return count(queue.length);
    }
    // An Allocator keeps nothing, so its figure is everything it has split.
    case 'allocator':
      return typeof state.allocatedTotal === 'number' ? money(state.allocatedTotal) : count(num(state.allocatedCount));
    case 'sink':
      return typeof state.consumedValue === 'number' ? money(state.consumedValue) : count(num(state.consumedCount));
    case 'counter':
      return count(num(state.count));
    case 'operation':
      return { value: num(state.result), money: node.config.format === 'currency' };
    // The rate itself, to the same two or four places the card shows.
    case 'fx':
      return count(Math.round(fxRate(node, state) * 10000) / 10000);
    default:
      return count(0);
  }
}

/** The observer links into a graph, oldest first. */
export function trackingEdges(inputEdges: EdgeDef[]): EdgeDef[] {
  return inputEdges.filter((e) => e.active && e.edgeKind === 'signal').slice(0, MAX_TRACKED);
}

/** Why `source` may not be wired to `target`, if either is a graph. */
export function progressWiringError(source: NodeDef, target: NodeDef, targetInputs: EdgeDef[]): string | undefined {
  if (source.kind === 'progress') return 'A Progress Graph only listens — draw the link from the node you want to track INTO the graph.';
  if (target.kind !== 'progress') return undefined;
  // A collector's strands are the readings; the graph needs numbered ports to take them.
  if (source.kind === COLLECTOR_KIND) return portsModeOf(target.config) ? (targetInputs.length >= MAX_PORTS ? `A Progress Graph has up to ${MAX_PORTS} ports.` : undefined) : 'A Collector feeds a graph with numbered ports: turn them on first.';
  if (!isTrackableKind(source.kind)) return 'A Progress Graph tracks Accounts, Yields, Debts, Silos, Allocators, Counters, Sinks, Operations or Currency Exchanges.';
  // A graph with numbered ports may read one node on several ports (say, what
  // came in and what went out), so only its port count limits it.
  if (portsModeOf(target.config)) return targetInputs.length >= MAX_PORTS ? `A Progress Graph has up to ${MAX_PORTS} ports.` : undefined;
  if (targetInputs.some((e) => e.source === source.id)) return 'That node is already on this graph.';
  if (targetInputs.length >= MAX_TRACKED) return `A Progress Graph tracks up to ${MAX_TRACKED} nodes.`;
  return undefined;
}

export function progressHistory(state: RuntimeState): ProgressHistory {
  return (state.history as ProgressHistory | undefined) ?? { days: [], series: {}, inflow: {}, outflow: {}, entries: [], last: {}, money: {} };
}

const round = (v: number): number => Math.round(v * 100) / 100;

/** What came in and went out between two readings. The running totals
 * separate money that did both; the change in the figure covers the rest. */
function movement(before: TrackedValue, now: TrackedValue): { into: number; out: number } {
  let into = Math.max(0, round((now.totalIn ?? 0) - (before.totalIn ?? 0)));
  let out = Math.max(0, round((now.totalOut ?? 0) - (before.totalOut ?? 0)));
  const rest = round(now.value - before.value - (into - out));
  if (rest > 0) into = round(into + rest);
  else out = round(out - rest);
  return { into, out };
}

/** The history with the latest reading of each tracked node on it. */
export function recordReading(history: ProgressHistory, day: number, values: Map<NodeId, TrackedValue>, maxDays = MAX_DAYS): ProgressHistory {
  const newDay = history.days[history.days.length - 1] !== day;
  const days = newDay ? [...history.days, day] : history.days;
  const drop = Math.max(0, days.length - maxDays);
  /** A node's row for the new `days`, its last cell set by `last`. */
  const row = <T,>(old: T[] | undefined, empty: T, last: (current: T | undefined) => T): T[] => {
    const cells = old ? [...old] : Array<T>(history.days.length).fill(empty);
    if (newDay || cells.length === 0) cells.push(last(undefined));
    else cells[cells.length - 1] = last(cells[cells.length - 1]);
    return drop ? cells.slice(drop) : cells;
  };
  const next: ProgressHistory = { days: drop ? days.slice(drop) : days, series: {}, inflow: {}, outflow: {}, entries: [...history.entries], last: {}, money: {} };
  for (const [id, now] of values) {
    const before = history.last[id];
    const { into, out } = before ? movement(before, now) : { into: 0, out: 0 };
    next.series[id] = row<number | null>(history.series[id], null, () => now.value);
    next.inflow[id] = row(history.inflow[id], 0, (v) => round((v ?? 0) + into));
    next.outflow[id] = row(history.outflow[id], 0, (v) => round((v ?? 0) + out));
    next.last[id] = now;
    next.money[id] = now.money;
    if (into > 0) next.entries.push({ day, id, amount: into, balance: round(now.value + out) });
    if (out > 0) next.entries.push({ day, id, amount: -out, balance: now.value });
  }
  // Entries of unlinked nodes leave with them.
  next.entries = next.entries.filter((e) => values.has(e.id)).slice(-MAX_ENTRIES);
  return next;
}

/** The history with one tracked id's record taken out, so it starts afresh
 * (its past cells read as "not linked yet"). */
export function withoutRecord(history: ProgressHistory, id: NodeId): ProgressHistory {
  const drop = <T,>(rec: Record<NodeId, T>): Record<NodeId, T> => Object.fromEntries(Object.entries(rec).filter(([k]) => k !== id));
  return {
    ...history,
    series: drop(history.series),
    inflow: drop(history.inflow),
    outflow: drop(history.outflow),
    last: drop(history.last),
    money: drop(history.money),
    entries: history.entries.filter((e) => e.id !== id),
  };
}

/** Index of the first day inside the last `windowDays` (0 = everything). */
export function windowStart(days: number[], windowDays: number): number {
  if (windowDays <= 0 || days.length === 0) return 0;
  const from = days[days.length - 1]! - windowDays + 1;
  const index = days.findIndex((d) => d >= from);
  return index < 0 ? 0 : index;
}

export interface FlowBucket {
  /** First and last calendar day it covers. */
  from: number;
  to: number;
  into: number;
  out: number;
}

/** Cash flow of the nodes `ids` over the window, in periods of `period`
 * days counted from Day 1. */
export function flowBuckets(history: ProgressHistory, ids: NodeId[], windowDays: number, period: number): FlowBucket[] {
  const buckets: FlowBucket[] = [];
  for (let i = windowStart(history.days, windowDays); i < history.days.length; i++) {
    const from = Math.floor((history.days[i]! - 1) / period) * period + 1;
    let bucket = buckets[buckets.length - 1];
    if (!bucket || bucket.from !== from) {
      bucket = { from, to: from + period - 1, into: 0, out: 0 };
      buckets.push(bucket);
    }
    for (const id of ids) {
      bucket.into = round(bucket.into + (history.inflow[id]?.[i] ?? 0));
      bucket.out = round(bucket.out + (history.outflow[id]?.[i] ?? 0));
    }
  }
  return buckets;
}

/** Runs after every other node has had its tick, so a day's payments are
 * read on the day they happen whatever order the nodes were placed in. */
const observe: PerTickHook = (node, state, _outputEdges, _dt, _makeItemId, ctx) => {
  let history = progressHistory(state);
  const readers: Record<string, NodeId> = { ...((state.readers as Record<string, NodeId> | undefined) ?? {}) };
  const values = new Map<NodeId, TrackedValue>();
  const inputEdges = ctx?.getInputEdges?.(node.id) ?? [];
  if (portsModeOf(node.config)) {
    // Numbered ports: the record is kept per port, so one node can fill several.
    const ports = graphPortsOf(node.config);
    const board = { node: (id: NodeId) => ctx?.getNode(id), inputs: (id: NodeId) => ctx?.getInputEdges?.(id) ?? [] };
    for (const port of ports) {
      const sourceId = portReader(port, ports, inputEdges, board);
      const source = sourceId ? ctx?.getNode(sourceId) : undefined;
      if (source && isTrackableKind(source.kind)) {
        // A port that now reads a different node starts a fresh record.
        if (readers[port.id] !== undefined && readers[port.id] !== source.id) history = withoutRecord(history, port.id);
        readers[port.id] = source.id;
        values.set(port.id, trackedValue(source, ctx?.getNodeState(source.id) ?? {}, history.money[port.id]));
      }
    }
  } else {
    for (const edge of trackingEdges(inputEdges)) {
      const source = ctx?.getNode(edge.source);
      if (source) values.set(source.id, trackedValue(source, ctx?.getNodeState(source.id) ?? {}, history.money[source.id]));
    }
  }
  // Nothing linked and nothing recorded: there is no history to keep.
  if (values.size === 0 && history.days.length === 0) return { newState: state, actions: [] };
  const day = ctx?.getDay?.() ?? 1;
  const recorded = recordReading(history, day, values, portsModeOf(node.config) ? MAX_DAYS_SECTIONS : MAX_DAYS);
  let stop: Record<string, unknown> = {};
  if (portsModeOf(node.config)) {
    // Sections told to stop the simulation: note the day one falls to its limit.
    const sections = graphSectionsOf(node.config);
    if (sections.some((s) => s.stopAt !== undefined)) {
      const checked = stopCheck(sections, graphPortsOf(node.config), recorded, (state.stopArmed as Record<string, boolean> | undefined) ?? {});
      stop = { stopArmed: checked.armed };
      if (checked.hit.length > 0) {
        const labels = checked.hit.map((id) => sections.find((s) => s.id === id)?.label ?? id);
        const prior = (state.stops as { day: number; label: string }[] | undefined) ?? [];
        const request = ((state.stopRequest as { seq: number } | undefined)?.seq ?? 0) + 1;
        stop = { ...stop, stops: [...prior, ...labels.map((label) => ({ day, label }))].slice(-50), stopRequest: { seq: request, day, labels } };
      }
    } else if (state.stopArmed) stop = { stopArmed: {} };
  }
  return { newState: { ...state, history: recorded, ...(portsModeOf(node.config) ? { readers } : {}), ...stop }, actions: [] };
};

export const progressBehavior: NodeBehavior = { observe };
