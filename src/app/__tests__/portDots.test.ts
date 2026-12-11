import { describe, expect, it } from 'vitest';
import { GraphModel } from '../../core/GraphModel';
import { bindEdgeToPort, withoutPort, type GraphPort } from '../../core/nodes/progressSections';
import type { NodeKind } from '../../core/types';
import { FloorLayout } from '../../floor/floorLayout';
import { portDotsOf } from '../../skin/sectionsCard';
import { FIRST_PORT_DOT, syncPortDots } from '../portDotsSync';

const port = (id: string, edgeId?: string): GraphPort => ({ id, color: '#fff', metric: 'value', ...(edgeId ? { edgeId } : {}) });

/** Nine accounts all wired as readers into one graph: more than the octagon's eight dots. */
function board(count: number, config: Record<string, unknown> = {}) {
  const graph = new GraphModel();
  const layout = new FloorLayout();
  layout.extraAnchors = (id, center) => {
    const n = graph.getNode(id);
    const dots = n && portDotsOf(n, center);
    return dots && { points: dots.points, open: dots.open };
  };
  graph.addNode({ id: 'chart', kind: 'progress' as NodeKind, config: { ports: [], sections: [{ id: 's1', label: 'CASH', ports: [] }], ...config } });
  layout.setNodePosition('chart', { x: 400, y: 300 });
  const ports: GraphPort[] = [];
  for (let i = 0; i < count; i++) {
    const src = `acc${i}`;
    graph.addNode({ id: src, kind: 'account' as NodeKind, config: {} });
    layout.setNodePosition(src, { x: i * 60, y: 0 });
    const edge = `w${i}`;
    graph.addEdge({ id: edge, source: src, target: 'chart', sourcePort: 0, targetPort: 0, flowRate: 1, active: true });
    graph.setEdgeKind(edge, 'signal');
    ports.push(port(`p${i}`, edge));
  }
  graph.updateNodeConfig('chart', { ports });
  return { graph, layout };
}

describe('port dots', () => {
  it('belong only to a graph with numbered ports, one per port on the card\'s left edge', () => {
    const { graph } = board(3);
    const chart = graph.getNode('chart')!;
    expect(portDotsOf({ id: 'x', kind: 'progress' as NodeKind, config: {} }, { x: 0, y: 0 })).toBeUndefined();
    expect(portDotsOf({ id: 'x', kind: 'account' as NodeKind, config: { ports: [port('a')] } }, { x: 0, y: 0 })).toBeUndefined();
    const dots = portDotsOf(chart, { x: 400, y: 300 })!;
    expect(dots.points).toHaveLength(3);
    expect(dots.points.every((p) => p.x === dots.rect.x)).toBe(true);
    expect(dots.points[1]!.y).toBeGreaterThan(dots.points[0]!.y);
    expect(dots.open).toBe(true);
  });

  it('fold onto the + / \u2212 button, and the card keeps its left edge as it grows', () => {
    const { graph } = board(3, { portsOpen: false });
    const chart = graph.getNode('chart')!;
    const dots = portDotsOf(chart, { x: 400, y: 300 })!;
    expect(dots.open).toBe(false);
    expect(dots.points.every((p) => p.x === dots.toggle.x && p.y === dots.toggle.y)).toBe(true);
    const wide = portDotsOf({ ...chart, config: { ...chart.config, columnWidth: 90, portsOpen: true } }, { x: 400, y: 300 })!;
    expect(wide.rect.x).toBe(dots.rect.x);
  });

  it('let a node take more than eight wires, each on its own port dot', () => {
    const { graph, layout } = board(10);
    const seen = new Map<string, string>();
    for (let i = 0; i < 10; i++) {
      expect(layout.hasFreeAnchorSlot('chart')).toBe(true);
      expect(layout.setEdgeCurve(`w${i}`, `acc${i}`, 'chart', 0)).toBe(true);
    }
    syncPortDots(graph, layout, seen);
    for (let i = 0; i < 10; i++) expect(layout.getEdgeAnchors(`w${i}`)!.targetAnchor).toBe(FIRST_PORT_DOT + i);
    // Every wire ends exactly on its dot.
    const dots = portDotsOf(graph.getNode('chart')!, { x: 400, y: 300 })!;
    for (let i = 0; i < 10; i++) {
      const end = layout.getEdgeCurve(`w${i}`)!.getPointAtProgress(1);
      expect(end.x).toBeCloseTo(dots.points[i]!.x, 3);
      expect(end.y).toBeCloseTo(dots.points[i]!.y, 3);
    }
  });

  it('can be aimed at: an open dot is found by the cursor, a folded one is not', () => {
    const { graph, layout } = board(2);
    const open = portDotsOf(graph.getNode('chart')!, { x: 400, y: 300 })!;
    const hit = layout.nearestAnchorOnNode('chart', open.points[1]!, 6);
    expect(hit?.anchorIndex).toBe(FIRST_PORT_DOT + 1);
    graph.updateNodeConfig('chart', { portsOpen: false });
    const folded = layout.nearestAnchorOnNode('chart', open.points[1]!, 6);
    expect(folded === undefined || folded.anchorIndex < FIRST_PORT_DOT).toBe(true);
  });

  it('leave a wire on a dot that does not exist for a free side of the octagon', () => {
    const { layout } = board(1);
    // Asking for a dot past the last port falls back to the auto-pick.
    layout.setEdgeCurve('w0', 'acc0', 'chart', 0, { targetAnchor: FIRST_PORT_DOT + 5 });
    expect(layout.getEdgeAnchors('w0')!.targetAnchor).toBe(FIRST_PORT_DOT);
  });

  it('keep each wire on its own port when another port is deleted', () => {
    const { graph, layout } = board(3);
    const seen = new Map<string, string>();
    for (let i = 0; i < 3; i++) layout.setEdgeCurve(`w${i}`, `acc${i}`, 'chart', 0);
    syncPortDots(graph, layout, seen);
    graph.updateNodeConfig('chart', withoutPort(graph.getNode('chart')!.config, 'p0'));
    graph.removeEdge('w0');
    layout.removeEdgeCurve('w0');
    syncPortDots(graph, layout, seen);
    expect(layout.getEdgeAnchors('w1')!.targetAnchor).toBe(FIRST_PORT_DOT);
    expect(layout.getEdgeAnchors('w2')!.targetAnchor).toBe(FIRST_PORT_DOT + 1);
  });

  it('plug a dropped wire into the port whose dot it landed on, when that port is free', () => {
    const ports = [port('a', 'x'), port('b'), port('c')];
    const live = new Set(['x']);
    expect(bindEdgeToPort(ports, 'n', live, 2).map((p) => p.edgeId)).toEqual(['x', undefined, 'n']);
    // Aimed at a port that is taken: the first free one.
    expect(bindEdgeToPort(ports, 'n', live, 0).map((p) => p.edgeId)).toEqual(['x', 'n', undefined]);
    expect(bindEdgeToPort(ports, 'n', live).map((p) => p.edgeId)).toEqual(['x', 'n', undefined]);
  });
});
