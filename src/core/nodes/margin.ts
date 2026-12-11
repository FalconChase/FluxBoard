import type { Market } from '../market';
import type { RuntimeState } from '../NodeRuntimeState';
import type { EdgeDef, NodeDef, NodeId, NodeKind } from '../types';
import { agentHoldings } from './agent';
import { debtOwed } from './debt';

/**
 * Margin accounting for a Market Agent that trades on a Debt node's money.
 *
 * Money a Debt lends carries `loanFrom`; the Agent that takes it in
 * remembers that Debt as a lender. What it still owes is read live from
 * the Debt (principal plus interest), so repayments and interest show up
 * by themselves. Nothing here changes state: agent.ts acts on it.
 */

export const DEFAULT_MAINTENANCE_PCT = 20;

/** A link that takes none of its source's output slots: a Progress
 * Graph's observer link, or a Market Agent's repayment path to a Debt. */
export const isSideLink = (source: NodeKind, target: NodeKind): boolean => target === 'progress' || (source === 'agent' && target === 'debt');

export function isSideEdge(edge: EdgeDef, getNode: (id: NodeId) => NodeDef | undefined): boolean {
  const source = getNode(edge.source)?.kind;
  const target = getNode(edge.target)?.kind;
  return !!source && !!target && isSideLink(source, target);
}

export function maintenancePct(config: Record<string, unknown>): number {
  const v = config.maintenancePct;
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(95, Math.max(0, v)) : DEFAULT_MAINTENANCE_PCT;
}

export type LiquidationStage = 'selling' | 'repaying' | 'closed';

export interface Liquidation {
  stage: LiquidationStage;
  /** The price that set it off, and the liquidation price then. */
  price: number;
  trigger: number;
  /** The forced sell ticket last sent. */
  ticket?: number;
  /** Centavos sent back to lenders. */
  repaid: number;
  /** Still owed when nothing was left to pay it with. */
  shortfall: number;
}

/** A repayment on its way: the lender's `n`th from this Agent. */
export interface Repaying {
  n: number;
  amount: number;
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export const lendersOf = (state: RuntimeState): NodeId[] => (state.lenders as NodeId[] | undefined) ?? [];

/** The repayment to `lender` that hasn't arrived yet, if any. */
export function repaymentInFlight(agentId: NodeId, state: RuntimeState, lender: NodeId, lenderState: RuntimeState): Repaying | undefined {
  const sent = (state.repaying as Record<NodeId, Repaying> | undefined)?.[lender];
  const arrived = num((lenderState.repayments as Record<NodeId, number> | undefined)?.[agentId]);
  return sent && sent.n > arrived ? sent : undefined;
}

export interface MarginView {
  /** Centavos still owed to lenders, less what is already on its way. */
  borrowed: number;
  cash: number;
  shares: number;
  /** Shares at the last price. */
  position: number;
  /** Cash plus position, less the loan. */
  equity: number;
  /** Position over equity; Infinity when the equity is gone. */
  leverage: number;
  /** At or below this price the position is closed by force. Undefined
   * while the Agent's cash alone would cover the loan, or it holds none. */
  liqPrice: number | undefined;
  /** The price is there. */
  called: boolean;
}

export function marginView(
  node: NodeDef,
  state: RuntimeState,
  market: Market | undefined,
  getNode: (id: NodeId) => NodeDef | undefined,
  getState: (id: NodeId) => RuntimeState | undefined,
): MarginView {
  let borrowed = 0;
  for (const id of lendersOf(state)) {
    if (getNode(id)?.kind !== 'debt') continue;
    const lender = getState(id) ?? {};
    borrowed += Math.max(0, debtOwed(lender) - (repaymentInFlight(node.id, state, id, lender)?.amount ?? 0));
  }
  const { cash, shares } = agentHoldings(node.id, node.config, state, market);
  const last = market?.last ?? 0;
  const position = shares * last;
  const equity = cash + position - borrowed;
  const leverage = position === 0 ? 0 : equity > 0 ? position / equity : Infinity;
  // Equity falls to the maintenance share of the position at this price.
  const liqPrice = borrowed > cash && shares > 0 ? Math.round((borrowed - cash) / (shares * (1 - maintenancePct(node.config) / 100))) : undefined;
  return { borrowed, cash, shares, position, equity, leverage, liqPrice, called: liqPrice !== undefined && last > 0 && last <= liqPrice };
}

export const formatLeverage = (leverage: number): string => (Number.isFinite(leverage) ? `${leverage.toFixed(1)}x` : '∞');
