import { describe, expect, it } from 'vitest';
import { GraphModel } from '../GraphModel';
import { SimEngine } from '../SimEngine';
import { createMarket, forceSell, marketSettings, submitOrder, type Market } from '../market';
import { agentHoldings } from '../nodes/agent';
import { debtOwed } from '../nodes/debt';
import { isSideLink, marginView, type Liquidation } from '../nodes/margin';
import type { NodeDef, NodeKind } from '../types';

const node = (id: string, kind: NodeKind, config: Record<string, unknown> = {}): NodeDef => ({ id, kind, config });

function link(graph: GraphModel, id: string, source: string, target: string): void {
  graph.addEdge({ id, source, target, sourcePort: 0, targetPort: 0, flowRate: 1, active: true });
}

/** A trader with 10,000 of its own and a 15,000 loan, a company offering
 * shares and a crowd bidding for them. `wiring` is which way the one path
 * between Debt and Agent was drawn. */
function board(wiring: 'debtToAgent' | 'agentToDebt' = 'debtToAgent') {
  const graph = new GraphModel();
  graph.addNode(node('book', 'orderbook', { startPrice: 100, itemUnits: 600 }));
  graph.addNode(node('bank', 'debt', { loanAmount: 15000, lendAtStart: true, rate: 0 }));
  graph.addNode(node('whale', 'agent', { role: 'retail', behavior: 'buyer', startCash: 10000, startShares: 0, orderQty: 240, restLevels: 0 }));
  graph.addNode(node('company', 'agent', { role: 'company', startShares: 1000, orderQty: 100, restLevels: 3, spreadPct: 2 }));
  graph.addNode(node('crowd', 'agent', { role: 'retail', behavior: 'buyer', startCash: 100000, startShares: 0, orderQty: 100, restLevels: 3, spreadPct: 12 }));
  for (const id of ['whale', 'company', 'crowd']) link(graph, `${id}-book`, id, 'book');
  if (wiring === 'debtToAgent') link(graph, 'loan', 'bank', 'whale');
  else link(graph, 'loan', 'whale', 'bank');
  return { graph, engine: new SimEngine(graph) };
}

type Board = ReturnType<typeof board>;
const run = (engine: SimEngine, ticks: number): void => {
  for (let i = 0; i < ticks; i++) engine.tick(1);
};
const state = (b: Board, id: string) => b.engine.getNodeState(id) ?? {};
const market = (b: Board) => state(b, 'book').market as Market;
const view = (b: Board) => marginView(b.graph.getNode('whale')!, state(b, 'whale'), market(b), (id) => b.graph.getNode(id), (id) => b.engine.getNodeState(id));
const liquidation = (b: Board) => state(b, 'whale').liquidation as Liquidation | undefined;

/** Borrow, buy on margin, then crash the price with goods dumped on the book. */
function demo(b: Board) {
  run(b.engine, 5);
  b.engine.commandNode('whale', 'trigger');
  run(b.engine, 5);
  const bought = view(b);
  const peak = market(b).last;
  b.graph.addNode(node('dump', 'source', { itemType: 'goods', cooldown: 0 }));
  link(b.graph, 'dump-book', 'dump', 'book');
  let ticks = 0;
  while (!liquidation(b) && ticks++ < 60) run(b.engine, 1);
  b.graph.removeEdge('dump-book');
  const volumeAtCall = market(b).volume;
  run(b.engine, 20);
  return { bought, peak, volumeAtCall };
}

describe('margin trading', () => {
  it.each(['debtToAgent', 'agentToDebt'] as const)('borrows, gets called, force-sells and repays (%s wiring)', (wiring) => {
    const b = board(wiring);
    const { bought, peak, volumeAtCall } = demo(b);
    expect(bought.borrowed).toBe(1500000);
    expect(bought.shares).toBe(240);
    expect(bought.leverage).toBeGreaterThan(2);
    expect(bought.liqPrice).toBeLessThan(peak);
    expect(bought.called).toBe(false);

    const liq = liquidation(b)!;
    expect(liq.stage).toBe('closed');
    expect(liq.price).toBeLessThanOrEqual(liq.trigger);
    expect(market(b).last).toBeLessThan(liq.price);
    expect(market(b).volume).toBeGreaterThan(volumeAtCall);
    const holdings = agentHoldings('whale', b.graph.getNode('whale')!.config, state(b, 'whale'), market(b));
    expect(holdings.shares).toBe(0);
    // Every centavo sent back reached the lender, and nothing went astray.
    expect(liq.repaid).toBeGreaterThan(0);
    expect(debtOwed(state(b, 'bank'))).toBe(1500000 - liq.repaid);
    expect(debtOwed(state(b, 'bank'))).toBe(liq.shortfall);
    expect(b.engine.getItemsInFlight().filter((i) => i.item.repayFrom || i.item.loanFrom)).toEqual([]);
    if (liq.shortfall === 0) expect(holdings.cash).toBeGreaterThanOrEqual(0);
    else expect(holdings.cash).toBe(0);
  });

  it('clears on reset and replays the same margin call', () => {
    const b = board();
    demo(b);
    const first = { whale: state(b, 'whale'), bank: state(b, 'bank'), book: state(b, 'book') };
    b.graph.removeNode('dump');
    b.engine.resetState();
    expect(liquidation(b)).toBeUndefined();
    expect(state(b, 'bank')).toEqual({});
    demo(b);
    expect({ whale: state(b, 'whale'), bank: state(b, 'bank'), book: state(b, 'book') }).toEqual(first);
  });

  it('trades again when fresh margin arrives', () => {
    const b = board();
    demo(b);
    expect(liquidation(b)!.shortfall).toBe(0);
    b.graph.updateNodeConfig('bank', { loanSeq: 1 });
    run(b.engine, 6);
    expect(liquidation(b)).toBeUndefined();
    expect(view(b).borrowed).toBe(1500000);
  });

  it('pulls resting offers and always closes the position', () => {
    const m = createMarket(marketSettings({}), 'book');
    submitOrder(m, { owner: 'a', side: 'sell', qty: 5, limit: 11000 });
    submitOrder(m, { owner: 'a', side: 'buy', qty: 2, limit: 9000 });
    submitOrder(m, { owner: 'b', side: 'buy', qty: 4, limit: 9500 });
    forceSell(m, 'a', 10);
    expect(m.asks).toEqual([]);
    expect(m.bids).toEqual([]);
    // 4 to b at 95.00, the other 11 a little under it.
    expect(m.ledger.a).toEqual({ cash: 18000 + 4 * 9500 + 11 * 9490, shares: 0 });
    expect(m.last).toBe(9490);
    expect(m.volume).toBe(15);
  });

  it('lets a repayment path to a Debt sit beside the order path', () => {
    expect(isSideLink('agent', 'debt')).toBe(true);
    expect(isSideLink('agent', 'orderbook')).toBe(false);
  });
});
