import type { EdgeDef, Item } from '../types';
import type { NodeBehavior, OnItemArrival } from './contract';
import { targetCannotAcceptForward } from './backpressure';
import { pesoToCentavos } from '../money';

/**
 * Deductive (Economics, Falcon 2026-10-24: "some outputs get a set
 * amount and one gets what's left over") — splits the VALUE of an
 * arriving item across its output edges by FIXED amounts, with an
 * overflow.
 *
 *  - `config.amounts` maps String(sourcePort) -> pesos (rounded to 2
 *    decimals). Each output with an amount is paid exactly that, in
 *    port order, until the money runs out.
 *  - Every output with NO amount is an OVERFLOW and shares whatever
 *    remains equally (one overflow output simply gets the remainder).
 *  - Dust that can't be split, or the surplus when there is no
 *    overflow output, stays in `state.carry` and is added to the next
 *    arrival, so no centavo is ever lost.
 *  - A shortfall is not remembered: when an arrival can't cover every
 *    fixed amount, the later ports in port order get less (or nothing)
 *    that time.
 *
 * Shares are NEW items (`send`; the arrival is `consume`d) of the
 * arrival's type, currency label and hideValue. An item with no value
 * is forwarded whole to the first output. All-or-nothing
 * backpressure, same as Allocator.
 */
export function fixedShares(
  active: EdgeDef[],
  amounts: Record<string, unknown> | undefined,
  total: number,
): { shares: number[]; leftover: number } {
  const shares = active.map(() => 0);
  let remaining = total;
  const overflow: number[] = [];
  active.forEach((edge, i) => {
    const raw = amounts?.[String(edge.sourcePort)];
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      const give = Math.min(remaining, Math.max(0, pesoToCentavos(raw)));
      shares[i] = give;
      remaining -= give;
    } else {
      overflow.push(i);
    }
  });
  if (overflow.length > 0 && remaining > 0) {
    const each = Math.floor(remaining / overflow.length);
    for (const i of overflow) shares[i] = each;
    remaining -= each * overflow.length;
  }
  return { shares, leftover: remaining };
}

const onItemArrival: OnItemArrival = (item, node, state, outputEdges, _arrivalEdge, makeItemId, ctx) => {
  const active = outputEdges.filter((e) => e.active && e.edgeKind !== 'signal').sort((a, b) => a.sourcePort - b.sourcePort);
  if (active.length === 0) return { newState: state, actions: [], accepted: false };

  const count = typeof state.splitCount === 'number' ? state.splitCount : 0;

  if (typeof item.value !== 'number') {
    const target = active[0]!;
    if (targetCannotAcceptForward(target, item, ctx)) return { newState: state, actions: [], accepted: false };
    return { newState: { ...state, splitCount: count + 1 }, actions: [{ type: 'forward', edgeId: target.id, item }] };
  }

  const carry = typeof state.carry === 'number' ? state.carry : 0;
  const { shares, leftover } = fixedShares(active, node.config.amounts as Record<string, unknown> | undefined, item.value + carry);

  const outgoing: { edgeId: string; item: Item }[] = [];
  active.forEach((edge, i) => {
    const share = shares[i] ?? 0;
    if (share > 0) {
      const out: Item = { id: makeItemId(), type: item.type, value: share };
      if (item.currency) out.currency = item.currency;
      if (item.hideValue) out.hideValue = true;
      outgoing.push({ edgeId: edge.id, item: out });
    }
  });
  const edgeById = new Map(active.map((e) => [e.id, e] as const));
  if (outgoing.some((o) => targetCannotAcceptForward(edgeById.get(o.edgeId)!, o.item, ctx))) {
    return { newState: state, actions: [], accepted: false };
  }

  return {
    newState: { ...state, carry: leftover, splitCount: count + 1 },
    actions: [{ type: 'consume', item }, ...outgoing.map((o) => ({ type: 'send' as const, edgeId: o.edgeId, item: o.item }))],
  };
};

export const deductiveBehavior: NodeBehavior = { onItemArrival };
