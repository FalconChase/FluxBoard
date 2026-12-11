import { describe, it, expect } from 'vitest';
import { GraphModel } from '../GraphModel';
import { SimEngine } from '../SimEngine';
import { returnHandling } from '../returnHandling';
import { debtInstallment, debtOverdue, debtOwed } from '../nodes/debt';
import type { Item, NodeDef } from '../types';

/** account --(two-way, 1 tick)--> debt. The debt node is the edge's target. */
function build(debtConfig: Record<string, unknown> = {}, twoWay = true) {
  const graph = new GraphModel();
  graph.addNode({ id: 'acct', kind: 'account', config: { schedules: {}, itemType: 'money' } });
  graph.addNode({ id: 'debt', kind: 'debt', config: { rateInput: 'monthly', rate: 0, termMonths: 3, loanAmount: 1000, ...debtConfig } });
  graph.addEdge({ id: 'e', source: 'acct', target: 'debt', sourcePort: 0, targetPort: 0, flowRate: 1, active: true, twoWay });
  const engine = new SimEngine(graph);
  return { graph, engine };
}
const state = (e: SimEngine, id: string) => (e.getNodeState(id) ?? {}) as Record<string, unknown>;
const run = (e: SimEngine, n: number) => { for (let i = 0; i < n; i++) e.tick(1); };
function press(graph: GraphModel, engine: SimEngine) {
  run(engine, 1); // a node seeds its last-seen loanSeq on its first tick (a reload never re-lends)
  const seq = (graph.getNode('debt')!.config.loanSeq as number | undefined) ?? 0;
  graph.updateNodeConfig('debt', { loanSeq: seq + 1 });
  run(engine, 3);
}
/** Put a forward (repayment) token at the end of the path, ready to arrive. */
function injectRepayment(engine: SimEngine, id: string, value: number) {
  const snap = engine.exportState();
  snap.items.push({ item: { id, type: 'money', value } as Item, edgeId: 'e', progress: 1 });
  engine.importState(snap);
}

describe('return handling defaults', () => {
  const n = (kind: NodeDef['kind'], config: Record<string, unknown> = {}): NodeDef => ({ id: 'x', kind, config });
  it('account/yield deposit, everything else absorbs, source always absorbs', () => {
    expect(returnHandling(n('account'))).toBe('deposit');
    expect(returnHandling(n('yield'))).toBe('deposit');
    expect(returnHandling(n('distributor'))).toBe('absorb');
    expect(returnHandling(n('source', { onReturn: 'deposit' }))).toBe('absorb');
    expect(returnHandling(n('distributor', { onReturn: 'hold' }))).toBe('hold');
    expect(returnHandling(n('account', { onReturn: 'absorb' }))).toBe('absorb');
  });
});

describe('returned tokens at a node', () => {
  it('an account deposits a returned money token into its balance', () => {
    const { engine } = build();
    const snap = engine.exportState();
    snap.items.push({ item: { id: 'r1', type: 'money', value: 5000 } as Item, edgeId: 'e', progress: 0.5, returning: true });
    engine.importState(snap);
    run(engine, 2);
    expect(state(engine, 'acct').balance).toBe(5000);
    expect(engine.getItemsInFlight()).toHaveLength(0);
  });
  it('parks a token the node refuses (never lost) and keeps it while still refused', () => {
    const { engine } = build();
    const snap = engine.exportState();
    snap.items.push({ item: { id: 'r2', type: 'widget' } as Item, edgeId: 'e', progress: 0.5, returning: true });
    engine.importState(snap);
    run(engine, 5);
    const stuck = state(engine, 'acct').stuckReturned as unknown[];
    expect(stuck).toHaveLength(1);
    expect(engine.getItemsInFlight()).toHaveLength(0);
  });
  it('a non-money node still absorbs by default (old behavior)', () => {
    const graph = new GraphModel();
    graph.addNode({ id: 'd', kind: 'distributor', config: {} });
    graph.addNode({ id: 'k', kind: 'sink', config: {} });
    graph.addEdge({ id: 'e', source: 'd', target: 'k', sourcePort: 0, targetPort: 0, flowRate: 1, active: true, twoWay: true });
    const engine = new SimEngine(graph);
    const snap = engine.exportState();
    snap.items.push({ item: { id: 'r3', type: 'widget' } as Item, edgeId: 'e', progress: 0.5, returning: true });
    engine.importState(snap);
    run(engine, 2);
    expect(state(engine, 'd').absorbedCount).toBe(1);
  });
});

describe('debt node', () => {
  it('Send loan travels back along the path and the account deposits it', () => {
    const { graph, engine } = build();
    press(graph, engine);
    expect(state(engine, 'acct').balance).toBe(100000);
    expect(debtOwed(state(engine, 'debt'))).toBe(100000);
  });
  it('only one loan at a time', () => {
    const { graph, engine } = build();
    press(graph, engine);
    press(graph, engine);
    expect(state(engine, 'acct').balance).toBe(100000);
  });
  it('repayment pays interest first, then principal', () => {
    const { graph, engine } = build({ rate: 1 }); // 1% per month
    press(graph, engine);
    run(engine, 30); // one month of interest: 1% of 100000
    expect(state(engine, 'debt').interest).toBe(1000);
    injectRepayment(engine, 'p1', 1500);
    run(engine, 1);
    expect(state(engine, 'debt').interest).toBe(0);
    expect(state(engine, 'debt').principal).toBe(99500);
  });
  it('interest compounds on unpaid interest', () => {
    const { graph, engine } = build({ rate: 1 });
    press(graph, engine);
    run(engine, 60);
    expect(state(engine, 'debt').interest).toBe(1000 + 1010);
  });
  it('overpayment clears the debt and the extra goes back to the account', () => {
    const { graph, engine } = build();
    press(graph, engine);
    injectRepayment(engine, 'p2', 150000);
    run(engine, 3);
    expect(debtOwed(state(engine, 'debt'))).toBe(0);
    expect(state(engine, 'acct').balance).toBe(100000 + 50000);
  });
  it('a repayment while nothing is owed is refused and returns to the account', () => {
    const { engine } = build();
    injectRepayment(engine, 'p3', 20000);
    run(engine, 4);
    expect(state(engine, 'acct').balance).toBe(20000);
  });
  it('goes overdue when behind the monthly installment and clears when caught up', () => {
    const { graph, engine } = build({ rate: 0, termMonths: 3 });
    press(graph, engine);
    const inst = debtInstallment(100000, 0, 3);
    expect(inst).toBe(33333);
    run(engine, 30);
    expect(debtOverdue(state(engine, 'debt'))).toBe(33333);
    injectRepayment(engine, 'p4', 33333);
    run(engine, 1);
    expect(debtOverdue(state(engine, 'debt'))).toBe(0);
  });
  it('amortized installment with interest', () => {
    // 12 months, 1%/month on 100000 -> 8885 (standard annuity)
    expect(debtInstallment(100000, 0.01, 12)).toBe(8885);
  });
});
