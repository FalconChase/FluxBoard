import { describe, expect, it } from 'vitest';
import { GraphModel } from '../GraphModel';
import { SimEngine } from '../SimEngine';
import { cancelOrders, createMarket, depthLevels, formatMarket, marketSettings, marketSymbol, submitOrder, tickMarket, type Market } from '../market';
import { agentAccount, agentHoldings, agentIsAuto, agentSettings, decideSide, restLegs, takeLeg, type Quote } from '../nodes/agent';
import { orderBookBehavior } from '../nodes/orderbook';
import type { NodeDef } from '../types';

const quiet = (extra: Record<string, unknown> = {}) => marketSettings({ simulator: false, ...extra });

describe('order book', () => {
  it('matches by price then time, at the resting price, and rests the remainder', () => {
    const m = createMarket(quiet(), 'book');
    submitOrder(m, { owner: 'a', side: 'sell', qty: 5, limit: 10100 });
    submitOrder(m, { owner: 'b', side: 'sell', qty: 5, limit: 10000 });
    submitOrder(m, { owner: 'c', side: 'sell', qty: 5, limit: 10000 });
    submitOrder(m, { owner: 'buyer', side: 'buy', qty: 12, limit: 10050 });
    // b before c at the same price; a is above the limit.
    expect(m.ledger.b).toEqual({ cash: 50000, shares: 0 });
    expect(m.ledger.c).toEqual({ cash: 50000, shares: 0 });
    expect(m.ledger.a).toBeUndefined();
    // 10 filled at 100.00 under a 100.50 limit: the difference comes back.
    expect(m.ledger.buyer).toEqual({ cash: 500, shares: 10 });
    expect(m.bids).toMatchObject([{ owner: 'buyer', price: 10050, qty: 2 }]);
    expect(m.last).toBe(10000);
    expect(m.candles.at(-1)).toMatchObject({ l: 10000, c: 10000, v: 10 });
  });

  it('refunds cancelled and expired orders, and never trades with itself', () => {
    const m = createMarket(quiet(), 'book');
    submitOrder(m, { owner: 'a', side: 'buy', qty: 3, limit: 9000 });
    cancelOrders(m, 'a');
    expect(m.ledger.a).toEqual({ cash: 27000, shares: 0 });
    submitOrder(m, { owner: 'a', side: 'sell', qty: 4, limit: 9500, ttl: 2 });
    tickMarket(m, quiet());
    tickMarket(m, quiet());
    expect(m.asks).toEqual([]);
    expect(m.ledger.a).toEqual({ cash: 27000, shares: 4 });
    submitOrder(m, { owner: 'a', side: 'sell', qty: 1, limit: 9000 });
    submitOrder(m, { owner: 'b', side: 'sell', qty: 1, limit: 9050 });
    submitOrder(m, { owner: 'a', side: 'buy', qty: 2, limit: 9100 });
    // It buys from b behind its own offer, which stays; the rest stops short of it.
    expect(m.trades).toBe(1);
    expect(m.asks).toMatchObject([{ owner: 'a', price: 9000 }]);
    expect(m.bids).toMatchObject([{ owner: 'a', price: 8999, qty: 1 }]);
  });

  it('never lets a resting position trade on arrival', () => {
    const m = createMarket(quiet(), 'book');
    submitOrder(m, { owner: 'a', side: 'sell', qty: 5, limit: 10000 });
    submitOrder(m, { owner: 'b', side: 'buy', qty: 2, limit: 10100, post: true });
    expect(m.trades).toBe(0);
    expect(m.bids).toMatchObject([{ owner: 'b', price: 9999 }]);
    expect(m.ledger.b).toEqual({ cash: 202, shares: 0 });
  });

  it('shows plain numbers or a chosen symbol', () => {
    const plain = marketSymbol({ currencyLabel: 'none' });
    expect([formatMarket(10000, plain), formatMarket(10250, plain), formatMarket(10205, plain)]).toEqual(['100', '102.5', '102.05']);
    expect(formatMarket(10250, marketSymbol({ currencyLabel: 'euro' }))).toBe('€102.50');
    expect(formatMarket(100000, marketSymbol({ currencyLabel: 'custom', customSymbol: 'Rs' }))).toBe('Rs1,000');
  });

  it('keeps the simulator off unless asked for', () => {
    expect(marketSettings({}).simulator).toBe(false);
  });

  it('adds up depth by price level', () => {
    const m = createMarket(quiet(), 'book');
    submitOrder(m, { owner: 'a', side: 'buy', qty: 3, limit: 9000 });
    submitOrder(m, { owner: 'b', side: 'buy', qty: 4, limit: 9000 });
    submitOrder(m, { owner: 'c', side: 'buy', qty: 1, limit: 8900 });
    expect(depthLevels(m.bids, 5)).toEqual([
      { price: 9000, qty: 7 },
      { price: 8900, qty: 1 },
    ]);
  });
});

function boardOf(nodes: NodeDef[], wires: [string, string][]): GraphModel {
  const graph = new GraphModel();
  for (const n of nodes) graph.addNode(n);
  wires.forEach(([source, target], i) => graph.addEdge({ id: `e${i}`, source, target, sourcePort: 0, targetPort: i % 8, flowRate: 0.5, active: true }));
  return graph;
}

const node = (id: string, kind: NodeDef['kind'], config: Record<string, unknown> = {}): NodeDef => ({ id, kind, config });
const marketAt = (engine: SimEngine, id = 'book'): Market => engine.getNodeState(id)!.market as Market;
const run = (engine: SimEngine, ticks: number): void => {
  for (let i = 0; i < ticks; i++) engine.tick(1);
};

function crowd(simulator: boolean): GraphModel {
  const agents = ['retail', 'trader', 'company', 'noise'].map((role) => node(role, 'agent', { role, mode: 'auto', periodTicks: 3 }));
  return boardOf(
    [...agents, node('book', 'orderbook', { simulator }), node('pay', 'salary', { periodPreset: 'weekly', amount: 500, firstPaydayNow: true })],
    [...agents.map((a): [string, string] => [a.id, 'book']), ['pay', 'book']],
  );
}

const holdings = (engine: SimEngine, graph: GraphModel, id: string) =>
  agentHoldings(id, graph.getNode(id)!.config, engine.getNodeState(id)!, marketAt(engine));

/** A retail buyer and a company seller on a quiet book. */
function pair(extra: Record<string, unknown> = {}): { graph: GraphModel; engine: SimEngine } {
  const graph = boardOf(
    [node('r', 'agent', { role: 'retail', restSides: 'both', ...extra }), node('c', 'agent', { role: 'company', restSides: 'both', ...extra }), node('book', 'orderbook')],
    [
      ['r', 'book'],
      ['c', 'book'],
    ],
  );
  return { graph, engine: new SimEngine(graph) };
}

describe('market on the board', () => {
  it('draws a chart on its own with the simulator on, and stays flat with it off', () => {
    const on = new SimEngine(boardOf([node('book', 'orderbook', { simulator: true })], []));
    run(on, 60);
    expect(marketAt(on).candles.length).toBeGreaterThan(10);
    expect(marketAt(on).volume).toBeGreaterThan(0);
    const off = new SimEngine(boardOf([node('book', 'orderbook')], []));
    run(off, 60);
    expect(marketAt(off)).toMatchObject({ volume: 0, last: 10000 });
  });

  it('replays the same after a reset, and continues the same from a snapshot', () => {
    const engine = new SimEngine(crowd(true));
    run(engine, 120);
    const first = engine.exportState();
    engine.resetState();
    run(engine, 70);
    const half = engine.exportState();
    run(engine, 50);
    expect(engine.exportState()).toEqual(first);
    const resumed = new SimEngine(crowd(true));
    resumed.importState(half);
    run(resumed, 50);
    expect(resumed.exportState()).toEqual(first);
  });

  it('lets agents trade with each other without creating or losing cash or units', () => {
    const graph = crowd(false);
    graph.removeNode('pay');
    const engine = new SimEngine(graph);
    const ids = ['retail', 'trader', 'company', 'noise'];
    const expected = ids.reduce(
      (sum, id) => {
        const start = agentAccount(graph.getNode(id)!.config, {});
        return { cash: sum.cash + start.cash, shares: sum.shares + start.shares };
      },
      { cash: 0, shares: 0 },
    );
    for (let i = 0; i < 300; i++) {
      engine.tick(1);
      const total = ids.reduce(
        (sum, id) => {
          const held = holdings(engine, graph, id);
          return { cash: sum.cash + held.cash, shares: sum.shares + held.shares };
        },
        { cash: 0, shares: 0 },
      );
      expect(total).toEqual(expected);
    }
    expect(marketAt(engine).trades).toBeGreaterThan(20);
  });

  it('never lets two Buyers sell to each other, but lets them buy from a Seller', () => {
    const board = (...roles: string[]) =>
      new SimEngine(
        boardOf(
          [...roles.map((role, i) => node(`a${i}`, 'agent', { role, mode: 'auto' })), node('book', 'orderbook')],
          roles.map((_, i): [string, string] => [`a${i}`, 'book']),
        ),
      );
    const buyers = board('retail', 'retail');
    run(buyers, 120);
    expect(marketAt(buyers)).toMatchObject({ volume: 0, last: 10000, asks: [] });
    const mixed = board('retail', 'company');
    run(mixed, 120);
    expect(marketAt(mixed).volume).toBeGreaterThan(0);
  });

  it('only rests its positions in Manual mode until triggered', () => {
    const { engine } = pair();
    run(engine, 60);
    const before = marketAt(engine);
    expect(before.volume).toBe(0);
    expect(before.bids.length).toBeGreaterThan(2);
    expect(before.asks.length).toBeGreaterThan(2);
    engine.commandNode('r', 'trigger');
    run(engine, 10);
    expect(marketAt(engine).volume).toBe(5);
    expect(marketAt(engine).last).toBeGreaterThan(10000);
    engine.commandNode('r', 'sell');
    run(engine, 10);
    expect(marketAt(engine).volume).toBe(10);
    run(engine, 60);
    expect(marketAt(engine).volume).toBe(10);
  });

  it("doesn't stack a second set of positions while the first is on its way", () => {
    const graph = boardOf([node('a', 'agent', { role: 'trader', behavior: 'maker', mode: 'auto', periodTicks: 1 }), node('book', 'orderbook')], [['a', 'book']]);
    graph.getAllEdges()[0]!.flowRate = 0.05;
    const engine = new SimEngine(graph);
    run(engine, 100);
    const units = (side: 'bids' | 'asks') => marketAt(engine)[side].reduce((sum, o) => sum + o.qty, 0);
    expect([units('bids'), units('asks')]).toEqual([60, 60]);
  });

  it('switches every Agent on a book to Automated and back', () => {
    const { graph, engine } = pair();
    // Enough cash that the buyer never runs dry during the test.
    graph.updateNodeConfig('r', { startCash: 100000 });
    run(engine, 20);
    engine.commandNode('book', 'autoOn');
    run(engine, 60);
    const traded = marketAt(engine).volume;
    expect(traded).toBeGreaterThan(30);
    expect(agentIsAuto(graph.getNode('r')!.config, engine.getNodeState('r')!)).toBe(true);
    engine.commandNode('book', 'autoOff');
    run(engine, 20);
    const stopped = marketAt(engine).volume;
    run(engine, 60);
    expect(marketAt(engine).volume).toBe(stopped);
    // Picking a mode in Properties wins over an older signal.
    graph.updateNodeConfig('r', { mode: 'auto' });
    run(engine, 30);
    expect(marketAt(engine).volume).toBeGreaterThan(stopped);
  });

  it('forgets button triggers on Reset', () => {
    const { engine } = pair();
    run(engine, 20);
    engine.commandNode('r', 'buy');
    run(engine, 20);
    expect(marketAt(engine).volume).toBe(5);
    engine.resetState();
    run(engine, 40);
    expect(marketAt(engine).volume).toBe(0);
  });

  it('takes Trigger and Auto On from a Sensor wired through a Command', () => {
    for (const [target, verb, volume] of [
      ['r', 'trigger', 5],
      ['book', 'autoOn', 30],
    ] as const) {
      const graph = boardOf(
        [
          node('r', 'agent', { role: 'retail' }),
          node('c', 'agent', { role: 'company', behavior: 'maker' }),
          node('book', 'orderbook'),
          node('s', 'sensor', { comparator: 'gt', threshold: 5 }),
          node('cmd', 'command', { verb }),
        ],
        [
          ['r', 'book'],
          ['c', 'book'],
          ['s', 'cmd'],
          ['cmd', target],
        ],
      );
      for (const edge of graph.getAllEdges()) if (edge.source === 's' || edge.source === 'cmd') graph.setEdgeKind(edge.id, 'signal');
      const engine = new SimEngine(graph);
      run(engine, 20);
      expect(marketAt(engine).volume).toBe(0);
      graph.updateNodeConfig('s', { testPulseSeq: 1, testPulseDuration: 3 });
      run(engine, 60);
      if (target === 'r') expect(marketAt(engine).volume).toBe(volume);
      else expect(marketAt(engine).volume).toBeGreaterThanOrEqual(volume);
    }
  });

  it("removes a deleted Agent's resting orders", () => {
    const { graph, engine } = pair();
    run(engine, 20);
    graph.removeNode('c');
    run(engine, 2);
    expect([...marketAt(engine).bids, ...marketAt(engine).asks].every((o) => o.owner === 'r')).toBe(true);
  });

  it('takes money as a demand shock and goods as a supply shock', () => {
    const board = (feed: NodeDef) => new SimEngine(boardOf([feed, node('book', 'orderbook', { simulator: false })], [[feed.id, 'book']]));
    const money = board(node('pay', 'salary', { amount: 50000, firstPaydayNow: true }));
    run(money, 5);
    expect(marketAt(money).last).toBeGreaterThan(10000);
    const goods = board(node('src', 'source', { itemType: 'goods', active: true }));
    run(goods, 8);
    expect(marketAt(goods).last).toBeLessThan(10000);
  });

  it('fires one signal shock per rising edge or pulse', () => {
    const book = node('book', 'orderbook', { simulator: false });
    const step = (state: Record<string, unknown>) => orderBookBehavior.onTick!(book, state, [], 1, () => 'x').newState;
    let state = step({ open: true });
    state = step(state);
    expect((state.market as Market).shocks).toBe(1);
    state = step({ ...state, open: false });
    state = step({ ...state, open: true });
    expect((state.market as Market).shocks).toBe(2);
    state = step({ ...state, pulseSeq: 1 });
    expect((state.market as Market).shocks).toBe(3);
  });

  it('takes a signal shock from a Sensor wired through a Command', () => {
    for (const duration of ['latch', 'pulse']) {
      const graph = boardOf(
        [node('s', 'sensor', { testPulseSeq: 1, testPulseDuration: 2 }), node('c', 'command', { duration }), node('book', 'orderbook', { simulator: false })],
        [
          ['s', 'c'],
          ['c', 'book'],
        ],
      );
      for (const edge of graph.getAllEdges()) graph.setEdgeKind(edge.id, 'signal');
      const engine = new SimEngine(graph);
      run(engine, 20);
      expect(marketAt(engine).shocks).toBe(1);
      expect(marketAt(engine).last).toBeGreaterThan(10000);
    }
  });

  it('follows edits to its starting amounts until something moves its balances', () => {
    const graph = boardOf([node('a', 'agent')], []);
    const engine = new SimEngine(graph);
    run(engine, 10);
    graph.updateNodeConfig('a', { role: 'company' });
    expect(agentAccount(graph.getNode('a')!.config, engine.getNodeState('a')!).shares).toBe(1000);
  });

  it('adds money wired into an agent to its cash', () => {
    const engine = new SimEngine(
      boardOf([node('pay', 'salary', { amount: 250, firstPaydayNow: true }), node('a', 'agent')], [['pay', 'a']]),
    );
    run(engine, 5);
    expect(agentAccount({}, engine.getNodeState('a')!).cash).toBe(525_000);
  });
});

describe('agent trade styles', () => {
  const quote = (last: number, trail: number[] = [last]): Quote => ({ last, trail, bids: [], asks: [] });
  const side = (behavior: string, last: number, trail?: number[]) => decideSide(agentSettings({ behavior }), quote(last, trail), 'a', 1);

  it('decides which way a Step goes', () => {
    expect(side('buyer', 10000)).toBe('buy');
    expect(side('seller', 10000)).toBe('sell');
    expect(side('trend', 10500, [10000, 10200, 10500])).toBe('buy');
    expect(side('trend', 9500, [10000, 9800, 9500])).toBe('sell');
    expect(side('trend', 10000, [10000, 10000])).toBeUndefined();
    expect(side('value', 9000)).toBe('buy');
    expect(side('value', 11000)).toBe('sell');
    expect(side('value', 10000)).toBeUndefined();
    expect(side('maker', 10000)).toBeUndefined();
    const noise = Array.from({ length: 40 }, (_, turn) => decideSide(agentSettings({ behavior: 'noise' }), quote(10000), 'a', turn));
    expect(new Set(noise)).toEqual(new Set(['buy', 'sell']));
  });

  it('gives each role its own amounts', () => {
    expect(agentSettings({ role: 'company' })).toMatchObject({ behavior: 'seller', startShares: 1000, orderQty: 100, mode: 'manual' });
    expect(agentSettings({})).toMatchObject({ role: 'retail', behavior: 'buyer', orderQty: 5 });
  });

  it('sends nothing it cannot cover', () => {
    const s = agentSettings({});
    expect(takeLeg(s, { cash: 50, shares: 0 }, quote(10000), 'a', 'buy')).toBeUndefined();
    expect(takeLeg(s, { cash: 0, shares: 0 }, quote(10000), 'a', 'sell')).toBeUndefined();
    expect(restLegs(s, { cash: 0, shares: 0 }, quote(10000), 'a')).toEqual([]);
  });
});
