import { describe, expect, it } from 'vitest';
import { GraphModel } from '../GraphModel';
import { SimEngine } from '../SimEngine';
import { COMPANIES, blockTrade, createMarket, marketSettings, nextCompany, submitOrder, type Market } from '../market';
import { agentHoldings } from '../nodes/agent';
import type { NodeDef, NodeKind } from '../types';

const node = (id: string, kind: NodeKind, config: Record<string, unknown> = {}): NodeDef => ({ id, kind, config });

function link(graph: GraphModel, source: string, target: string): void {
  graph.addEdge({ id: `${source}-${target}`, source, target, sourcePort: 0, targetPort: 0, flowRate: 1, active: true });
}

const run = (engine: SimEngine, ticks: number): void => {
  for (let i = 0; i < ticks; i++) engine.tick(1);
};
const market = (engine: SimEngine): Market => engine.getNodeState('book')!.market as Market;
const holdings = (graph: GraphModel, engine: SimEngine, id: string) => agentHoldings(id, graph.getNode(id)!.config, engine.getNodeState(id) ?? {}, market(engine));

describe('trading desk', () => {
  it('passes orders from its agents to the book and pays them back', () => {
    const graph = new GraphModel();
    graph.addNode(node('book', 'orderbook'));
    graph.addNode(node('desk', 'desk'));
    graph.addNode(node('seller', 'agent', { role: 'company', restLevels: 3 }));
    graph.addNode(node('buyer', 'agent', { role: 'retail', mode: 'auto', orderQty: 10 }));
    link(graph, 'desk', 'book');
    link(graph, 'seller', 'desk');
    link(graph, 'buyer', 'desk');
    const engine = new SimEngine(graph);
    run(engine, 30);
    expect(market(engine).received.buyer).toBeGreaterThan(1);
    expect(market(engine).volume).toBeGreaterThan(0);
    expect(holdings(graph, engine, 'buyer').shares).toBeGreaterThan(40);
    expect(holdings(graph, engine, 'seller').shares).toBeLessThan(1000);
    const cash = holdings(graph, engine, 'buyer').cash + holdings(graph, engine, 'seller').cash;
    expect(cash).toBe(500000 + 5000000);
  });
});

describe('shock agents', () => {
  function shock(role: 'dumper' | 'whale') {
    const graph = new GraphModel();
    graph.addNode(node('book', 'orderbook'));
    graph.addNode(node('big', 'agent', { role, mode: 'auto' }));
    link(graph, 'big', 'book');
    return { graph, engine: new SimEngine(graph) };
  }

  it('waits, dumps three blocks into an empty book, then stops', () => {
    const { graph, engine } = shock('dumper');
    run(engine, 20);
    expect(market(engine).last).toBe(10000);
    run(engine, 60);
    expect(market(engine).received.big).toBe(3);
    expect(market(engine).volume).toBe(1800);
    expect(market(engine).last).toBeLessThan(9000);
    expect(holdings(graph, engine, 'big').shares).toBe(0);
    expect(holdings(graph, engine, 'big').cash).toBeGreaterThan(0);
  });

  it('buys blocks and is charged only what they cost', () => {
    const { graph, engine } = shock('whale');
    run(engine, 80);
    const h = holdings(graph, engine, 'big');
    expect(h.shares).toBe(1800);
    expect(market(engine).last).toBeGreaterThan(11000);
    expect(h.cash).toBeGreaterThan(30000000 - 1800 * market(engine).last);
    expect(h.cash).toBeLessThan(30000000 - 1800 * 10000);
  });

  it('takes resting offers first and keeps every unit and centavo', () => {
    const m = createMarket(marketSettings({}), 'book');
    submitOrder(m, { owner: 'a', side: 'sell', qty: 5, limit: 10100 });
    blockTrade(m, 'b', 'buy', 15, 13000);
    // 5 from a at 101.00, 10 more at 0.1% above that.
    const price = Math.round(10100 * 1.001);
    expect(m.ledger.a!.cash).toBe(5 * 10100);
    expect(m.ledger.b).toEqual({ cash: 5 * (13000 - 10100) + 10 * (13000 - price), shares: 15 });
    expect(m.bids).toEqual([]);
  });
});

describe('companies', () => {
  it('gives each new book one not yet listed', () => {
    expect(COMPANIES).toHaveLength(5);
    expect(nextCompany([]).symbol).toBe('ACME');
    expect(nextCompany(['ACME', 'ZENITH']).symbol).toBe('NOVA');
  });
});
