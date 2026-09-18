import type { NodeDef, EdgeDef } from '../types';
import type { NodeBehavior, PerTickHook } from './contract';

/**
 * Operand value reader — mirrors sensor.ts's readMetric, but
 * generalized to whichever kind is actually wired in rather than a
 * user-picked metric string, since Operation's two inputs are meant
 * to be "directly wireable, no intermediate sensor or command node
 * required" (build prompt). Reads each source kind's own canonical
 * live numeric field — the same fields sensor.ts already knows how to
 * watch, so an Operation and a Sensor watching the same upstream node
 * always agree on what its "value" is.
 */
function readOperandValue(kind: NodeDef['kind'] | undefined, state: Record<string, unknown> | undefined): number {
  if (kind === 'counter') {
    const count = state?.count;
    return typeof count === 'number' ? count : 0;
  }
  if (kind === 'operation') {
    const result = state?.result;
    return typeof result === 'number' ? result : 0;
  }
  if (kind === 'buffer') {
    const queue = state?.queue;
    return Array.isArray(queue) ? queue.length : 0;
  }
  if (kind === 'time') {
    const value = state?.value;
    return typeof value === 'number' ? value : 0;
  }
  if (kind === 'source') {
    const spawnedCount = state?.spawnedCount;
    return typeof spawnedCount === 'number' ? spawnedCount : 0;
  }
  return 0;
}

/**
 * Picks which of this node's incoming signal edges feeds Input A and
 * which feeds Input B. `config.portA`/`config.portB` (set from
 * PropertiesPanel's compass-labeled PortSelect, the same pattern
 * Buffer's `outputPort`/`overflowPort` already use) pin an explicit
 * physical anchor; whichever slot has no explicit/matching wire falls
 * back to whatever's left, ordered by anchor index, so a freshly-wired
 * pair with no config touched yet still gets a sensible A/B split
 * immediately — the same "explicit config wins, else a sensible
 * auto-fallback from real wiring" convention sensor.ts's
 * watchedNodeIds/legacyWatchNodeId split already established.
 * Exported for PropertiesPanel to reuse the exact same resolution the
 * live sim is actually running, rather than guessing separately.
 */
export function resolveOperandEdges(node: NodeDef, inputEdges: EdgeDef[]): { edgeA?: EdgeDef; edgeB?: EdgeDef } {
  const signalIns = inputEdges.filter((e) => e.active && e.edgeKind === 'signal').sort((a, b) => a.targetPort - b.targetPort);
  const portA = typeof node.config.portA === 'number' ? node.config.portA : undefined;
  const portB = typeof node.config.portB === 'number' ? node.config.portB : undefined;

  const edgeA = portA !== undefined ? signalIns.find((e) => e.targetPort === portA) : undefined;
  const edgeB = portB !== undefined ? signalIns.find((e) => e.targetPort === portB) : undefined;

  const remaining = signalIns.filter((e) => e !== edgeA && e !== edgeB);
  const resolvedA = edgeA ?? remaining.shift();
  const resolvedB = edgeB ?? remaining.shift();

  return { edgeA: resolvedA, edgeB: resolvedB };
}

/**
 * Operation node (build prompt "Operation Node," 2026-09-17) — nets an
 * inflow against an outflow (or adds two counted quantities) with no
 * intermediate Sensor/Command node, closing the "leak" a plain Counter
 * can't: it only ever accumulates in one direction.
 *
 * Reads its two live operands (see readOperandValue above) off
 * whatever's wired into Input A / Input B (resolveOperandEdges above)
 * and combines them per `config.operation`: 'add' (A + B) | 'subtract'
 * (A - B, the default — build prompt: "inflow - outflow = net,"
 * "Default: Subtract"). No clamping at all — a Subtract where B > A
 * simply yields a negative `state.result` (build prompt: "intentional
 * — needed for overdraft/debt visualizations in future content").
 *
 * Runs as an unconditional per-tick hook (onTick — Counter's own
 * pattern, contract.ts's own doc comment on why this exists
 * separately from evaluateSignals) rather than evaluateSignals:
 * Operation never emits a signal Action of its own. A downstream
 * Operation (chained into ITS Input A/B) or a Sensor reads `result`
 * straight off this node's live runtime state, exactly the same
 * "watched, not emitting" relationship Buffer/Counter/Time already
 * have with whatever watches them (see nodeSkin.ts's getBadgeCount for
 * the other reader — this node's own canvas badge). One tick of lag
 * through a multi-stage Operation chain is expected and consistent
 * with every other watched-node relationship in the app (sensor.ts's
 * own doc comment: "deliberately simple for a first pass").
 */
const onTick: PerTickHook = (node, state, _outputEdges, _dt, _makeItemId, ctx) => {
  const inputEdges = ctx?.getInputEdges ? ctx.getInputEdges(node.id) : [];
  const { edgeA, edgeB } = resolveOperandEdges(node, inputEdges);

  const a = edgeA ? readOperandValue(ctx?.getNode(edgeA.source)?.kind, ctx?.getNodeState(edgeA.source)) : 0;
  const b = edgeB ? readOperandValue(ctx?.getNode(edgeB.source)?.kind, ctx?.getNodeState(edgeB.source)) : 0;

  const operation = node.config.operation === 'add' ? 'add' : 'subtract';
  const result = operation === 'add' ? a + b : a - b;

  if (state.operandA === a && state.operandB === b && state.result === result) {
    return { newState: state, actions: [] };
  }

  return {
    newState: { ...state, operandA: a, operandB: b, result },
    actions: [],
  };
};

export const operationBehavior: NodeBehavior = { onTick };
