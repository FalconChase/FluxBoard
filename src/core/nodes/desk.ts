import type { EdgeDef, NodeDef, NodeId } from '../types';
import type { NodeBehavior, OnItemArrival } from './contract';

/**
 * Trading Desk: an extension of an Order Book. It gives more traders a place
 * to plug in: Market Agents wire into the desk, the desk wires into one
 * book, and every order passes straight through. Agents behind a desk read
 * that book exactly as if they were wired to it.
 */

const carries = (e: EdgeDef): boolean => e.active && e.edgeKind !== 'signal';

export interface MarketRoute {
  /** The Agent's own path: to the book, or to a desk in front of it. */
  edge: EdgeDef;
  book: NodeDef;
  /** Changes when any part of the way to the book does. */
  key: string;
}

/** The way from a trader to its Order Book, if it has one. */
export function marketRoute(
  outputEdges: EdgeDef[],
  getNode: (id: NodeId) => NodeDef | undefined,
  getOutputEdges: (id: NodeId) => EdgeDef[],
): MarketRoute | undefined {
  for (const edge of outputEdges) {
    if (!carries(edge)) continue;
    const target = getNode(edge.target);
    if (target?.kind === 'orderbook') return { edge, book: target, key: edge.id };
    if (target?.kind !== 'desk') continue;
    const on = getOutputEdges(target.id).find((e) => carries(e) && getNode(e.target)?.kind === 'orderbook');
    if (on) return { edge, book: getNode(on.target)!, key: `${edge.id}>${on.id}` };
  }
  return undefined;
}

const onItemArrival: OnItemArrival = (item, _node, state, outputEdges, _arrivalEdge, _makeItemId, ctx) => {
  const on = item.order && outputEdges.find((e) => carries(e) && ctx?.getNode(e.target)?.kind === 'orderbook');
  // No book yet, or the path to it is packed: the order waits where it is.
  if (!on || (ctx?.edgeHasRoom && !ctx.edgeHasRoom(on.id, item.type))) return { newState: state, actions: [], accepted: false };
  return { newState: state, actions: [{ type: 'forward', edgeId: on.id, item }] };
};

export const deskBehavior: NodeBehavior = { onItemArrival };
