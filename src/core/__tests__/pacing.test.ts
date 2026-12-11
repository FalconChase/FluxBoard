import { describe, expect, it } from 'vitest';
import { GraphModel } from '../GraphModel';
import { SimEngine } from '../SimEngine';
import { bookPace, withMarketCommand, type Market } from '../market';
import type { NodeDef } from '../types';

const node = (id: string, kind: NodeDef['kind'], config: Record<string, unknown> = {}): NodeDef => ({ id, kind, config });

function boardOf(nodes: NodeDef[], wires: [string, string][], signals: string[] = []): GraphModel {
  const graph = new GraphModel();
  for (const n of nodes) graph.addNode(n);
  wires.forEach(([source, target], i) => graph.addEdge({ id: `e${i}`, source, target, sourcePort: 0, targetPort: i % 8, flowRate: 0.5, active: true }));
  for (const edge of graph.getAllEdges()) if (signals.includes(edge.source)) graph.setEdgeKind(edge.id, 'signal');
  return graph;
}

const run = (engine: SimEngine, ticks: number): void => {
  for (let i = 0; i < ticks; i++) engine.tick(1);
};
const marketOf = (engine: SimEngine): Market => engine.getNodeState('book')!.market as Market;
const paceOf = (engine: SimEngine, graph: GraphModel): number => bookPace(graph.getNode('book')!.config, engine.getNodeState('book'));
const turnsOf = (engine: SimEngine): number => (engine.getNodeState('a')?.turns as number | undefined) ?? 0;

describe('book pace', () => {
  it('is the setting, kept in range, unless a cue switches it', () => {
    expect(bookPace({}, undefined)).toBe(1);
    expect(bookPace({ pace: 0.5 }, {})).toBe(0.5);
    expect(bookPace({ pace: 0.001 }, {})).toBe(0.1);
    expect(bookPace({ pace: 7 }, {})).toBe(1);
    const slow = withMarketCommand({}, 'slowOn');
    expect(bookPace({}, slow)).toBe(0.25);
    expect(bookPace({ slowPace: 0.1 }, slow)).toBe(0.1);
    // A book already slower than the cue speed isn't sped up by it.
    expect(bookPace({ pace: 0.1 }, slow)).toBe(0.1);
    expect(bookPace({ pace: 0.5 }, withMarketCommand(slow, 'slowOff'))).toBe(1);
    expect(bookPace({ pace: 0.5 }, withMarketCommand(slow, 'slowRelease'))).toBe(0.5);
  });

  it('slows the market clock and the simulator', () => {
    for (const [pace, ticks] of [[1, 40], [0.5, 20], [0.25, 10], [0.1, 4]] as const) {
      const engine = new SimEngine(boardOf([node('book', 'orderbook', { simulator: true, pace })], []));
      run(engine, 40);
      expect(marketOf(engine).ticks).toBe(ticks);
    }
  });

  it('slows its Agents’ automatic orders by the same share', () => {
    const turns = (pace: number): number => {
      const engine = new SimEngine(boardOf([node('a', 'agent', { role: 'noise', mode: 'auto', periodTicks: 4 }), node('book', 'orderbook', { pace })], [['a', 'book']]));
      run(engine, 400);
      return turnsOf(engine);
    };
    const normal = turns(1);
    expect(normal).toBeGreaterThan(90);
    for (const pace of [0.5, 0.25, 0.1]) expect(Math.abs(turns(pace) - normal * pace)).toBeLessThanOrEqual(2);
  });

  it('still acts on a manual trigger at once', () => {
    const engine = new SimEngine(boardOf([node('a', 'agent', { role: 'retail' }), node('s', 'agent', { role: 'company', behavior: 'maker' }), node('book', 'orderbook', { pace: 0.1 })], [['a', 'book'], ['s', 'book']]));
    run(engine, 20);
    engine.commandNode('a', 'buy');
    run(engine, 10);
    expect(marketOf(engine).volume).toBe(5);
  });

  const cued = (duration: string): { graph: GraphModel; engine: SimEngine } => {
    const graph = boardOf(
      [node('s', 'sensor', { comparator: 'gt', threshold: 5, testPulseSeq: 1, testPulseDuration: 5 }), node('c', 'command', { verb: 'slowOn', duration }), node('book', 'orderbook')],
      [['s', 'c'], ['c', 'book']],
      ['s', 'c'],
    );
    return { graph, engine: new SimEngine(graph) };
  };

  it('holds a latched Slow-Mo cue only while the condition is true', () => {
    const { graph, engine } = cued('latch');
    run(engine, 3);
    expect(paceOf(engine, graph)).toBe(0.25);
    run(engine, 10);
    expect(paceOf(engine, graph)).toBe(1);
  });

  it('keeps a pulsed Slow-Mo cue until Reset', () => {
    const { graph, engine } = cued('pulse');
    run(engine, 30);
    expect(paceOf(engine, graph)).toBe(0.25);
    expect(marketOf(engine).ticks).toBeLessThan(15);
    engine.resetState();
    expect(paceOf(engine, graph)).toBe(1);
  });

  it('lets a Sensor watch the units a book trades', () => {
    const graph = boardOf(
      [
        node('a', 'agent', { role: 'retail' }),
        node('m', 'agent', { role: 'company', behavior: 'maker' }),
        node('book', 'orderbook'),
        node('s', 'sensor', { watchNodeId: 'book', metric: 'tradedUnits', comparator: 'gte', threshold: 5 }),
        node('c', 'command', { verb: 'slowOn', duration: 'pulse' }),
      ],
      [['a', 'book'], ['m', 'book'], ['s', 'c'], ['c', 'book']],
      ['s', 'c'],
    );
    const engine = new SimEngine(graph);
    run(engine, 20);
    expect(paceOf(engine, graph)).toBe(1);
    engine.commandNode('a', 'buy');
    run(engine, 10);
    expect(paceOf(engine, graph)).toBe(0.25);
  });

  it('lets a Sensor watch for a margin call', () => {
    const graph = boardOf([node('s', 'sensor', { watchNodeId: 'a', metric: 'marginCall', comparator: 'gte', threshold: 1 }), node('a', 'agent')], []);
    const engine = new SimEngine(graph);
    run(engine, 2);
    expect(engine.getNodeState('s')!.lastConditionMet).toBe(false);
    const state = engine.exportState();
    const liquidation = { stage: 'selling', price: 1, trigger: 1, repaid: 0, shortfall: 0 };
    engine.importState({ ...state, nodeStates: { ...state.nodeStates, a: { ...state.nodeStates.a, liquidation } } });
    run(engine, 1);
    expect(engine.getNodeState('s')!.lastConditionMet).toBe(true);
  });
});
