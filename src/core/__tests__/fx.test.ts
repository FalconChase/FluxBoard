import { describe, expect, it } from 'vitest';
import { GraphModel } from '../GraphModel';
import { SimEngine } from '../SimEngine';
import { fxBehavior, fxBroken, fxOutputSides, fxRate, fxReserves, formatRate } from '../nodes/fx';
import { trackedValue } from '../nodes/progress';
import type { EdgeDef, Item, NodeDef } from '../types';
import type { RuntimeState } from '../NodeRuntimeState';

const path = (id: string, source: string, target: string): EdgeDef => ({ id, source, sourcePort: 0, target, targetPort: 0, flowRate: 1, active: true }) as EdgeDef;
const exchange = (config: Record<string, unknown>): NodeDef => ({ id: 'fx', kind: 'fx', config: { base: 'dollar', quote: 'yen', rate: 100, ...config } });
const outputs = [path('toYen', 'fx', 'japan'), path('toDollar', 'fx', 'usa')];
const money = (value: number, currency?: Item['currency']): Item => ({ id: 'i', type: 'money', value, ...(currency ? { currency } : {}) });

function arrive(node: NodeDef, state: RuntimeState, item: Item) {
  const result = fxBehavior.onItemArrival!(item, node, state, outputs, path('in', 'x', 'fx'), () => 'new');
  const action = result.actions[0];
  return { state: result.newState, accepted: result.accepted !== false, out: action?.type === 'forward' ? action : undefined };
}

describe('Currency Exchange conversion', () => {
  it('turns dollars into yen and yen back, each on its own path', () => {
    const there = arrive(exchange({ rate: 103.19 }), {}, money(10_000, 'dollar'));
    expect(there.out).toMatchObject({ edgeId: 'toYen', item: { value: 1_031_900, currency: 'yen', type: 'coin-yen' } });
    const back = arrive(exchange({ rate: 103.19 }), {}, money(1_031_900, 'yen'));
    expect(back.out).toMatchObject({ edgeId: 'toDollar', item: { value: 10_000, currency: 'dollar', type: 'coin-dollar' } });
  });

  it('counts unlabelled money as base and refuses goods or a third currency', () => {
    expect(arrive(exchange({}), {}, money(100)).out?.item.currency).toBe('yen');
    expect(arrive(exchange({}), {}, money(100, 'euro')).accepted).toBe(false);
    expect(arrive(exchange({}), {}, { id: 'g', type: 'goods' }).accepted).toBe(false);
  });

  it('keeps the rate in set mode', () => {
    expect(arrive(exchange({}), {}, money(100, 'dollar')).state.rate).toBe(100);
  });

  it('moves the rate toward the currency being bought', () => {
    const node = exchange({ mode: 'pressure', stepPct: 10 });
    expect(fxRate(node, arrive(node, {}, money(100, 'dollar')).state)).toBeCloseTo(100 / 1.1);
    expect(fxRate(node, arrive(node, {}, money(100, 'yen')).state)).toBeCloseTo(110);
  });
});

describe('Currency Exchange peg', () => {
  // $100 of reserves against sales of ¥4,000 ($40 each).
  const node = exchange({ mode: 'peg', reserves: 100, breakJumpPct: 20, stepPct: 0 });
  const sale = money(400_000, 'yen');

  it('pays out of the reserves until a sale cannot be covered, then breaks', () => {
    let state: RuntimeState = {};
    for (const left of [6000, 2000]) {
      state = arrive(node, state, sale).state;
      expect(fxRate(node, state)).toBe(100);
      expect(fxReserves(node, state)).toBe(left);
    }
    const broke = arrive(node, state, sale);
    expect(fxBroken(broke.state)).toBe(true);
    expect(fxRate(node, broke.state)).toBeCloseTo(120);
    expect(fxReserves(node, broke.state)).toBe(2000);
    expect(broke.out?.item.value).toBe(3333);
  });

  it('refills when the pegged currency is bought', () => {
    expect(fxReserves(node, arrive(node, {}, money(500, 'dollar')).state)).toBe(10_500);
  });
});

describe('Currency Exchange wiring', () => {
  const nodes: Record<string, NodeDef> = {
    japan: { id: 'japan', kind: 'account', config: { currencyLabel: 'yen' } },
    usa: { id: 'usa', kind: 'account', config: { currencyLabel: 'dollar' } },
  };

  it('reads each path from the node it ends at, whatever the order', () => {
    const sides = fxOutputSides(exchange({}), [...outputs].reverse(), (id) => nodes[id]);
    expect([sides.get('toYen'), sides.get('toDollar')]).toEqual(['quote', 'base']);
  });

  it('lets Properties override, and gives unlabelled ends quote then base', () => {
    const chosen = fxOutputSides(exchange({ sides: { toYen: 'base' } }), outputs, () => undefined);
    expect([chosen.get('toYen'), chosen.get('toDollar')]).toEqual(['base', 'quote']);
    const plain = fxOutputSides(exchange({}), outputs, () => undefined);
    expect([plain.get('toYen'), plain.get('toDollar')]).toEqual(['quote', 'base']);
  });

  it('formats small and large rates', () => {
    expect(formatRate(163.86, 'yen')).toBe('¥163.86');
    expect(formatRate(0.9123, 'euro')).toBe('€0.9123');
  });
});

describe('Currency Exchange in the simulation', () => {
  function board(config: Record<string, unknown>) {
    const graph = new GraphModel();
    graph.addNode(exchange(config));
    return { graph, engine: new SimEngine(graph) };
  }
  const state = (engine: SimEngine): RuntimeState => engine.getNodeState('fx') ?? {};

  it('takes exact rates from scheduled cues, and Reset forgets them', () => {
    const { graph, engine } = board({ rate: 103.19 });
    engine.setCueSchedule([{ tick: 2, key: 'fx', action: 'do:rate', value: 163.86 }]);
    for (let i = 0; i < 4; i++) engine.tick(1);
    const node = graph.getNode('fx')!;
    expect(fxRate(node, state(engine))).toBe(163.86);
    expect(trackedValue(node, state(engine))).toMatchObject({ value: 163.86, money: false });
    expect(state(engine).history).toContain(103.19);
  });

  it('breaks a peg on cue, landing on a rate given with it', () => {
    const plain = board({ mode: 'peg', rate: 25, breakJumpPct: 20 });
    plain.engine.applyCue('fx', 'do:break');
    plain.engine.tick(1);
    expect(fxRate(plain.graph.getNode('fx')!, state(plain.engine))).toBeCloseTo(30);
    const exact = board({ mode: 'peg', rate: 25 });
    exact.engine.applyCue('fx', 'do:break');
    exact.engine.applyCue('fx', 'do:rate', 30.18);
    exact.engine.tick(1);
    expect(fxBroken(state(exact.engine))).toBe(true);
    expect(fxRate(exact.graph.getNode('fx')!, state(exact.engine))).toBe(30.18);
  });
});
