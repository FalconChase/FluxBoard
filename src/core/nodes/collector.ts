import type { EdgeDef, NodeDef, NodeId } from '../types';
import type { GraphPort } from './progressSections';
import { portsModeOf } from './progressSections';

/**
 * Collector: a signal-only junction that gathers many reading wires into one
 * trunk and spreads them again to the ports of a Progress Graph. It holds no
 * items and no money; it carries which nodes are being read. Two collectors
 * chained make one longer trunk (the portal pair).
 *
 * Nothing is recorded here: a graph's port reads the node a strand of the
 * trunk comes from. The glowing pulses on its wires are drawn only.
 */

export const COLLECTOR_KIND = 'collector';

/** Wiring dots on each side of the diamond. */
export const COLLECTOR_DOTS_PER_SIDE = 8;

export interface CollectorSettings {
  /** Glow while the simulation is paused too. */
  alwaysGlow: boolean;
}

export const collectorSettings = (config: Record<string, unknown>): CollectorSettings => ({ alwaysGlow: config.alwaysGlow === true });

/** What a lookup needs of the board. */
export interface CollectorBoard {
  node: (id: NodeId) => NodeDef | undefined;
  inputs: (id: NodeId) => EdgeDef[];
}

const isReading = (e: EdgeDef): boolean => e.active && e.edgeKind === 'signal';

/** The nodes read through a collector, in the order their wires were drawn.
 * A collector feeding this one is followed, so a chain is one trunk. */
export function collectorStrands(id: NodeId, board: CollectorBoard, seen: Set<NodeId> = new Set()): NodeId[] {
  if (seen.has(id)) return [];
  seen.add(id);
  const out: NodeId[] = [];
  for (const edge of board.inputs(id).filter(isReading)) {
    const source = board.node(edge.source);
    if (!source) continue;
    const found = source.kind === COLLECTOR_KIND ? collectorStrands(source.id, board, seen) : [source.id];
    for (const n of found) if (!out.includes(n)) out.push(n);
  }
  return out;
}

/** The node a graph's port reads: the source of its wire, or, when that wire
 * comes from a collector, the strand picked for the port. */
export function portReader(port: GraphPort, ports: readonly GraphPort[], graphInputs: EdgeDef[], board: CollectorBoard): NodeId | undefined {
  const edge = graphInputs.find((e) => e.id === port.edgeId && isReading(e));
  const source = edge && board.node(edge.source);
  if (!edge || !source) return undefined;
  if (source.kind !== COLLECTOR_KIND) return source.id;
  const strands = collectorStrands(source.id, board);
  if (port.via && strands.includes(port.via)) return port.via;
  const fromHere = ports.filter((p) => graphInputs.some((e) => e.id === p.edgeId && e.source === source.id));
  return strands[fromHere.findIndex((p) => p.id === port.id)];
}

/** Does a collector already feed `target` through its wires (so a wire back from it would loop)? */
function feeds(sourceId: NodeId, targetId: NodeId, board: CollectorBoard, seen = new Set<NodeId>()): boolean {
  if (sourceId === targetId) return true;
  if (seen.has(sourceId)) return false;
  seen.add(sourceId);
  return board.inputs(sourceId).filter(isReading).some((e) => board.node(e.source)?.kind === COLLECTOR_KIND && feeds(e.source, targetId, board, seen));
}

/** Why `source` may not be wired to `target`, if either is a collector. */
export function collectorWiringError(source: NodeDef, target: NodeDef, board: CollectorBoard, isTrackable: (kind: NodeDef['kind']) => boolean): string | undefined {
  if (source.kind === COLLECTOR_KIND && target.kind !== COLLECTOR_KIND && target.kind !== 'progress') return 'A Collector only feeds a Progress Graph with numbered ports, or another Collector.';
  if (source.kind === COLLECTOR_KIND && target.kind === 'progress' && !portsModeOf(target.config)) return 'A Collector feeds a graph with numbered ports: turn them on first.';
  if (target.kind !== COLLECTOR_KIND) return undefined;
  if (source.kind !== COLLECTOR_KIND && !isTrackable(source.kind)) return 'A Collector gathers readings from Accounts, Yields, Debts, Silos, Allocators, Counters, Sinks, Operations or Currency Exchanges.';
  if (source.kind === COLLECTOR_KIND && feeds(source.id, target.id, board)) return 'Those Collectors would feed each other in a loop.';
  return undefined;
}
