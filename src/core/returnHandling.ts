import type { Item, NodeDef } from './types';

/**
 * What a node does with a token that travelled BACK to it along a
 * two-way path (Falcon, 2026-10-28):
 *
 *  - 'absorb'  — the node swallows the token (the original default).
 *  - 'hold'    — the token is kept in `state.returned`, shown as a
 *                red badge (deliberate; no warning outline).
 *  - 'deposit' — the token is treated like any normal arrival, so the
 *                node's own logic runs on it (an Account adds the money
 *                to its balance). If the node refuses it, the token
 *                is parked in `state.stuckReturned` (safety net), retried
 *                every tick, and the node shows a warning until it clears.
 *
 * Defaults: Account and Yield deposit (returned money must never
 * vanish); everything else absorbs, so every existing project behaves
 * exactly as before. A Source always absorbs, whatever its config says.
 */
export type ReturnHandling = 'absorb' | 'hold' | 'deposit';

/** Margin money is never swallowed: a loan coming back to the Agent that
 * borrows it, or a repayment coming back to its lender, is always taken in. */
export function returnHandlingFor(node: NodeDef, item: Item): ReturnHandling {
  if ((node.kind === 'agent' && item.loanFrom) || (node.kind === 'debt' && item.repayFrom)) return 'deposit';
  return returnHandling(node);
}

export function returnHandling(node: NodeDef): ReturnHandling {
  if (node.kind === 'source') return 'absorb';
  const v = node.config.onReturn;
  if (v === 'absorb' || v === 'hold' || v === 'deposit') return v;
  return node.kind === 'account' || node.kind === 'yield' ? 'deposit' : 'absorb';
}

/** A token parked by the safety net, with the path it came back on. */
export interface StuckReturnedToken {
  item: Item;
  edgeId: string;
}

export function stuckReturnedOf(state: Record<string, unknown> | undefined): StuckReturnedToken[] {
  const raw = state?.stuckReturned;
  return Array.isArray(raw) ? (raw as StuckReturnedToken[]) : [];
}
