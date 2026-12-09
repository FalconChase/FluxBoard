import { describe, expect, it } from 'vitest';
import { GraphModel } from '../GraphModel';
import { SimEngine } from '../SimEngine';
import { collectorStrands, collectorWiringError, portReader, type CollectorBoard } from '../nodes/collector';
import { graphPortsOf } from '../nodes/progressSections';
import { isTrackableKind, progressHistory, progressWiringError } from '../nodes/progress';
import { FloorLayout } from '../../floor/floorLayout';
import { collectorDots, isPointInCollector } from '../../skin/collectorDraw';
import { SkinConfig } from '../../skin/SkinConfig';
import { progressSeries } from '../../skin/progressSkin';
import type { NodeDef, NodeKind } from '../types';

const node = (id: string, kind: NodeKind, config: Record<string, unknown> = {}): NodeDef => ({ id, kind, config });
const wire = (graph: GraphModel, id: string, source: string, target: string): void => {
  graph.addEdge({ id, source, target, sourcePort: 0, targetPort: 0, flowRate: 1, active: true });
  graph.setEdgeKind(id, 'signal');
};
const boardOf = (graph: GraphModel): CollectorBoard => ({ node: (id) => graph.getNode(id), inputs: (id) => graph.inputEdges(id) });

/** Salary 100/day into account A; account B is empty. A and B feed collector C1; C1 feeds the graph's ports. */
function build() {
  const graph = new GraphModel();
  graph.addNode(node('pay', 'salary', { amount: 100, periodPreset: 'custom', customDays: 1 }));
  graph.addNode(node('a', 'account', { currencyLabel: 'peso' }));
  graph.addNode(node('b', 'account', { currencyLabel: 'peso' }));
  graph.addNode(node('c1', 'collector'));
  graph.addNode(node('chart', 'progress', { ports: [] }));
  graph.addEdge({ id: 'pay-a', source: 'pay', target: 'a', sourcePort: 0, targetPort: 0, flowRate: 1, active: true });
  wire(graph, 'a-c1', 'a', 'c1');
  wire(graph, 'b-c1', 'b', 'c1');
  wire(graph, 'c1-p1', 'c1', 'chart');
  wire(graph, 'c1-p2', 'c1', 'chart');
  return graph;
}

describe('collector strands', () => {
  it('lists the nodes read through it in wire order, once each', () => {
    const graph = build();
    wire(graph, 'a-c1-again', 'a', 'c1');
    expect(collectorStrands('c1', boardOf(graph))).toEqual(['a', 'b']);
  });

  it('follows a chain of collectors as one trunk, and survives a loop', () => {
    const graph = build();
    graph.addNode(node('c2', 'collector'));
    graph.addNode(node('d', 'account'));
    wire(graph, 'd-c2', 'd', 'c2');
    wire(graph, 'c2-c1', 'c2', 'c1');
    expect(collectorStrands('c1', boardOf(graph))).toEqual(['a', 'b', 'd']);
    wire(graph, 'c1-c2', 'c1', 'c2');
    expect(collectorStrands('c1', boardOf(graph))).toEqual(['a', 'b', 'd']);
  });

  it('skips a wire that was switched off', () => {
    const graph = build();
    graph.getEdge('b-c1')!.active = false;
    expect(collectorStrands('c1', boardOf(graph))).toEqual(['a']);
  });
});

describe('a graph port reading through a collector', () => {
  it('takes the next strand in order, or the one picked', () => {
    const graph = build();
    const ports = [
      { id: 'p1', metric: 'value' as const, color: '#fff', edgeId: 'c1-p1' },
      { id: 'p2', metric: 'value' as const, color: '#fff', edgeId: 'c1-p2' },
    ];
    const inputs = graph.inputEdges('chart');
    const board = boardOf(graph);
    expect(ports.map((p) => portReader(p, ports, inputs, board))).toEqual(['a', 'b']);
    const picked = [{ ...ports[0]!, via: 'b' }, ports[1]!];
    expect(portReader(picked[0]!, picked, inputs, board)).toBe('b');
    // A pick that is no longer on the trunk falls back to the order.
    expect(portReader({ ...ports[0]!, via: 'gone' }, ports, inputs, board)).toBe('a');
  });

  it('still reads a direct wire from a node, as before', () => {
    const graph = build();
    wire(graph, 'a-chart', 'a', 'chart');
    const port = { id: 'p', metric: 'value' as const, color: '#fff', edgeId: 'a-chart' };
    expect(portReader(port, [port], graph.inputEdges('chart'), boardOf(graph))).toBe('a');
  });

  it('records the real balances of the nodes behind the collector, and shows them on the card', () => {
    const graph = build();
    graph.updateNodeConfig('chart', {
      ports: [
        { id: 'p1', metric: 'value', color: '#f87171', edgeId: 'c1-p1' },
        { id: 'p2', metric: 'value', color: '#34d399', edgeId: 'c1-p2', via: 'a' },
      ],
    });
    const engine = new SimEngine(graph);
    for (let i = 0; i < 12; i++) engine.tick(1);
    const balanceA = Number(engine.getNodeState('a')?.balance ?? 0) / 100;
    expect(balanceA).toBeGreaterThan(0);
    const history = progressHistory(engine.getNodeState('chart') ?? {});
    // p1 is the first strand (a); p2 was told to read a as well.
    expect(history.series.p1!.at(-1)).toBe(balanceA);
    expect(history.series.p2!.at(-1)).toBe(balanceA);
    const series = progressSeries(graph.getNode('chart')!, graph, new SkinConfig(), (id) => engine.getNodeState(id));
    expect(series.map((s) => [s.id, s.nodeId, s.current])).toEqual([['p1', 'a', balanceA], ['p2', 'a', balanceA]]);
    expect(graphPortsOf(graph.getNode('chart')!.config)[1]!.via).toBe('a');
  });
});

describe('a port that changes what it reads', () => {
  const ports = (via: string) => [{ id: 'p1', metric: 'value', color: '#f87171', edgeId: 'c1-p1', via }, { id: 'p2', metric: 'value', color: '#34d399', edgeId: 'c1-p2', via: 'a' }];

  it('starts a fresh record, leaving the other ports and the days alone', () => {
    const graph = build();
    graph.updateNodeConfig('chart', { ports: ports('a') });
    const engine = new SimEngine(graph);
    for (let i = 0; i < 10; i++) engine.tick(1);
    const before = progressHistory(engine.getNodeState('chart') ?? {});
    const days = before.days.length;
    expect(before.series.p1!.every((v) => v !== null)).toBe(true);
    expect(before.series.p1!.at(-1)).toBeGreaterThan(0);

    graph.updateNodeConfig('chart', { ports: ports('b') });
    for (let i = 0; i < 3; i++) engine.tick(1);
    const after = progressHistory(engine.getNodeState('chart') ?? {});
    expect(after.days.length).toBe(days + 3);
    // Port 1's past is gone (not linked yet); from the switch it is account B's 0.
    expect(after.series.p1!.slice(0, days).every((v) => v === null)).toBe(true);
    expect(after.series.p1!.slice(days).every((v) => v === 0)).toBe(true);
    // Port 2 kept reading account A and kept its record.
    expect(after.series.p2!.slice(0, days)).toEqual(before.series.p2);
    expect(after.series.p1!.length).toBe(after.days.length);
  });

  it('keeps its record when it is set to the node it already reads', () => {
    const graph = build();
    graph.updateNodeConfig('chart', { ports: ports('a') });
    const engine = new SimEngine(graph);
    for (let i = 0; i < 6; i++) engine.tick(1);
    const before = progressHistory(engine.getNodeState('chart') ?? {}).series.p1!;
    graph.updateNodeConfig('chart', { ports: [{ ...ports('a')[0]!, via: undefined }, ports('a')[1]!] });
    engine.tick(1);
    expect(progressHistory(engine.getNodeState('chart') ?? {}).series.p1!.slice(0, before.length)).toEqual(before);
  });
});

describe('collector wiring rules', () => {
  const check = (graph: GraphModel, from: string, to: string) => collectorWiringError(graph.getNode(from)!, graph.getNode(to)!, boardOf(graph), isTrackableKind);

  it('takes readings from trackable nodes and feeds a graph or another collector', () => {
    const graph = build();
    graph.addNode(node('c2', 'collector'));
    graph.addNode(node('src', 'source'));
    expect(check(graph, 'a', 'c2')).toBeUndefined();
    expect(check(graph, 'c1', 'c2')).toBeUndefined();
    expect(check(graph, 'src', 'c2')).toMatch(/gathers readings/);
    expect(check(graph, 'c1', 'a')).toMatch(/only feeds/);
  });

  it('refuses a loop between collectors, and needs numbered ports on the graph', () => {
    const graph = build();
    graph.addNode(node('c2', 'collector'));
    wire(graph, 'c1-c2', 'c1', 'c2');
    expect(check(graph, 'c2', 'c1')).toMatch(/loop/);
    expect(check(graph, 'c1', 'c1')).toMatch(/loop/);
    graph.addNode(node('plain', 'progress'));
    expect(check(graph, 'c1', 'plain')).toMatch(/numbered ports/);
    expect(progressWiringError(graph.getNode('c1')!, graph.getNode('plain')!, [])).toMatch(/numbered ports/);
    expect(progressWiringError(graph.getNode('c1')!, graph.getNode('chart')!, [])).toBeUndefined();
  });
});

describe('collector on the board', () => {
  const layoutWith = (graph: GraphModel): FloorLayout => {
    const layout = new FloorLayout();
    layout.extraAnchors = (id, center) => (graph.getNode(id)?.kind === 'collector' ? { points: collectorDots(center), open: true, only: true, nearest: true } : undefined);
    return layout;
  };

  it('has a row of dots down each side, on its diamond, and is hit inside the diamond', () => {
    const dots = collectorDots({ x: 0, y: 0 });
    expect(dots).toHaveLength(16);
    expect(dots.slice(0, 8).every((p) => p.x < 0)).toBe(true);
    expect(dots.slice(8).every((p) => p.x > 0)).toBe(true);
    for (const p of dots) expect(isPointInCollector(p, { x: 0, y: 0 })).toBe(true);
    expect(isPointInCollector({ x: 30, y: 0 }, { x: 0, y: 0 })).toBe(true);
    expect(isPointInCollector({ x: 30, y: 30 }, { x: 0, y: 0 })).toBe(false);
  });

  it('takes wires on the dot nearest the other end: readings on the left, the trunk out on the right', () => {
    const graph = build();
    const layout = layoutWith(graph);
    layout.setNodePosition('c1', { x: 300, y: 200 });
    layout.setNodePosition('a', { x: 0, y: 100 });
    layout.setNodePosition('b', { x: 0, y: 300 });
    layout.setNodePosition('chart', { x: 700, y: 200 });
    expect(layout.setEdgeCurve('a-c1', 'a', 'c1', 0)).toBe(true);
    expect(layout.setEdgeCurve('b-c1', 'b', 'c1', 0)).toBe(true);
    expect(layout.setEdgeCurve('c1-p1', 'c1', 'chart', 0)).toBe(true);
    const dots = collectorDots({ x: 300, y: 200 });
    const left = layout.getEdgeAnchors('a-c1')!.targetAnchor;
    expect(left).toBeGreaterThanOrEqual(8);
    expect(dots[left - 8]!.x).toBeLessThan(300);
    expect(layout.getEdgeAnchors('b-c1')!.targetAnchor).not.toBe(left);
    const out = layout.getEdgeAnchors('c1-p1')!.sourceAnchor;
    expect(dots[out - 8]!.x).toBeGreaterThan(300);
    // The octagon's own sides are not used.
    expect([left, out].every((i) => i >= 8)).toBe(true);
  });

  it('holds sixteen wires, then says it is full', () => {
    const graph = build();
    const layout = layoutWith(graph);
    layout.setNodePosition('c1', { x: 300, y: 200 });
    for (let i = 0; i < 16; i++) {
      layout.setNodePosition(`n${i}`, { x: i < 8 ? 0 : 600, y: 20 * i });
      expect(layout.hasFreeAnchorSlot('c1')).toBe(true);
      expect(layout.setEdgeCurve(`e${i}`, `n${i}`, 'c1', 0)).toBe(true);
    }
    expect(layout.hasFreeAnchorSlot('c1')).toBe(false);
  });
});
