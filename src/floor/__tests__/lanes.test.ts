import { describe, expect, it } from 'vitest';
import { GraphModel } from '../../core/GraphModel';
import { SimEngine } from '../../core/SimEngine';
import { FloorLayout } from '../floorLayout';
import { LANE_GAP } from '../lanePath';

describe('two-lane routes', () => {
  const layout = (): FloorLayout => {
    const l = new FloorLayout();
    l.setNodePosition('a', { x: 0, y: 0 });
    l.setNodePosition('b', { x: 400, y: 0 });
    l.setEdgeCurve('out', 'a', 'b');
    l.setEdgeCurve('back', 'b', 'a');
    l.laneProvider = (id) => ({ primary: 'out', returning: id === 'back' });
    return l;
  };

  it('runs side by side in opposite directions', () => {
    const l = layout();
    const out = l.getEdgeCurve('out')!;
    const back = l.getEdgeCurve('back')!;
    for (const t of [0, 0.5, 1]) {
      const p = out.getPointAtProgress(t);
      const q = back.getPointAtProgress(1 - t);
      expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeCloseTo(LANE_GAP, 0);
    }
    expect(back.getPointAtProgress(0).x).toBeGreaterThan(back.getPointAtProgress(1).x);
  });

  it('trades money one way and goods back, the same every run', () => {
    const run = () => {
      const graph = new GraphModel();
      const trade = { needsWorker: false };
      graph.addNode({ id: 'shop', kind: 'station', config: { sector: 'commercial', ...trade } });
      graph.addNode({ id: 'factory', kind: 'station', config: { sector: 'industrial', takes: 'money', takeQty: 100, gives: 'goods', giveQty: 1, ...trade } });
      const edge = { sourcePort: 6, targetPort: 6, flowRate: 0.5, active: true };
      graph.addEdge({ id: 'out', source: 'shop', target: 'factory', ...edge });
      graph.addEdge({ id: 'back', source: 'factory', target: 'shop', laneOf: 'out', ...edge });
      graph.addNode({ id: 'pay', kind: 'salary', config: { periodPreset: 'custom', customDays: 3, amount: 100, itemType: 'money', firstPaydayNow: true } });
      graph.addEdge({ id: 'in', source: 'pay', target: 'factory', ...edge });
      const engine = new SimEngine(graph);
      for (let i = 0; i < 80; i++) engine.tick(1);
      return [engine.getNodeState('shop'), engine.getNodeState('factory')];
    };
    const [shop, factory] = run();
    // The factory sold goods back, and the shop's takings went to the factory.
    expect(shop!.runs).toBeGreaterThan(0);
    expect(factory!.runs).toBeGreaterThan(shop!.runs as number);
    expect(run()).toEqual(run());
  });
});
