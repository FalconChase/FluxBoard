import type { EdgeDef, Item } from '../types';
import type { NodeBehavior, OnItemArrival } from './contract';
import { targetCannotAcceptForward } from './backpressure';

/**
 * Allocator (Economics, Falcon 2026-10-24) — splits the VALUE of an
 * arriving item across its output edges by weight. Outputs weighted
 * 1,1,1 turn a 100-centavo item into 33,33,33 centavos.
 *
 * Weights are keyed by the String of each edge's `sourcePort` (the
 * compass anchor), exactly like Distributor's weighted mode; an unset
 * weight is 1 and a weight of 0 skips that output.
 *
 * Money is whole centavos and never invented or destroyed: each share
 * is floored and the leftover centavos are kept in `state.carry`
 * ("temporarily stored", per Falcon) and added to the NEXT arriving
 * value. So 1,1,1 of ₱1.00 gives 33,33,33 and carries 1; the next
 * ₱1.00 is 101 -> 33,33,33 carry 2; then 102 -> 34,34,34 carry 0.
 *
 *
 * Outgoing shares are NEW items (`send`; the arriving item is
 * `consume`d), same type as the arrival. An item with no `value` has
 * nothing to split and is forwarded whole to the first weighted
 * output. All-or-nothing backpressure: if any receiving output can't
 * take its share this tick, nothing changes and the arrival retries.
 */
export function allocationWeights(active: EdgeDef[], weights: Record<string, number> | undefined): number[] {
  return active.map((edge) => {
    const raw = weights?.[String(edge.sourcePort)];
    return typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, raw) : 1;
  });
}

const onItemArrival: OnItemArrival = (item, node, state, outputEdges, _arrivalEdge, makeItemId, ctx) => {
  const active = outputEdges.filter((e) => e.active && e.edgeKind !== 'signal').sort((a, b) => a.sourcePort - b.sourcePort);
  const weights = allocationWeights(active, node.config.weights as Record<string, number> | undefined);
  const sum = weights.reduce((a, b) => a + b, 0);
  if (active.length === 0 || sum <= 0) {
    return { newState: state, actions: [], accepted: false };
  }

  const allocatedCount = typeof state.allocatedCount === 'number' ? state.allocatedCount : 0;

  if (typeof item.value !== 'number') {
    const firstIdx = weights.findIndex((w) => w > 0);
    const target = active[firstIdx]!;
    if (targetCannotAcceptForward(target, item, ctx)) {
      return { newState: state, actions: [], accepted: false };
    }
    return {
      newState: { ...state, allocatedCount: allocatedCount + 1 },
      actions: [{ type: 'forward', edgeId: target.id, item }],
    };
  }

  const carry = typeof state.carry === 'number' ? state.carry : 0;
  const total = item.value + carry;
  const shares = weights.map((w) => Math.floor((total * w) / sum));
  const remainder = total - shares.reduce((x, y) => x + y, 0);

  const outgoing: { edge: EdgeDef; item: Item }[] = [];
  active.forEach((edge, i) => {
    const share = shares[i] ?? 0;
    if (share > 0) {
      const share_item: Item = { id: makeItemId(), type: item.type, value: share };
      if (item.currency) share_item.currency = item.currency;
      if (item.hideValue) share_item.hideValue = true;
      outgoing.push({ edge, item: share_item });
    }
  });

  if (outgoing.some((o) => targetCannotAcceptForward(o.edge, o.item, ctx))) {
    return { newState: state, actions: [], accepted: false };
  }

  return {
    newState: {
      ...state,
      carry: remainder,
      allocatedCount: allocatedCount + 1,
      // Everything ever split, for the Progress Graph.
      allocatedTotal: (typeof state.allocatedTotal === 'number' ? state.allocatedTotal : 0) + item.value,
    },
    actions: [
      { type: 'consume', item },
      ...outgoing.map((o) => ({ type: 'send' as const, edgeId: o.edge.id, item: o.item })),
    ],
  };
};

export const allocatorBehavior: NodeBehavior = { onItemArrival };
