import { describe, expect, it } from 'vitest';
import { GraphModel } from '../GraphModel';
import { stationGoods, stationOutbox } from '../nodes/station';
import { SimEngine } from '../SimEngine';

/** A farm that grows without workers, a warehouse, and optionally a shop. */
function run(ticks: number, store: Record<string, unknown>, shop = false) {
  const graph = new GraphModel();
  graph.addNode({ id: 'farm', kind: 'station', config: { sector: 'agricultural', needsWorker: false } });
  graph.addNode({ id: 'store', kind: 'station', config: { sector: 'storage', ...store } });
  const edge = { sourcePort: 6, targetPort: 6, flowRate: 0.5, active: true };
  graph.addEdge({ id: 'in', source: 'farm', target: 'store', ...edge });
  if (shop) {
    graph.addNode({ id: 'shop', kind: 'station', config: { sector: 'commercial' } });
    graph.addEdge({ id: 'out', source: 'store', target: 'shop', ...edge });
  }
  const engine = new SimEngine(graph);
  for (let i = 0; i < ticks; i++) engine.tick(1);
  return { store: stationOutbox(engine.getNodeState('store') ?? {}), shop: stationGoods(engine.getNodeState('shop') ?? {}) };
}

describe('storage', () => {
  it('fills up to its capacity and no further', () => {
    expect(run(80, { capacity: 10 }).store).toHaveLength(10);
  });

  it('takes only what it is set to accept', () => {
    expect(run(40, { accepts: 'crop' }).store.length).toBeGreaterThan(0);
    expect(run(40, { accepts: 'money' }).store).toHaveLength(0);
    expect(run(40, { accepts: 'product' }).store).toHaveLength(0);
  });

  it('releases only what the next chamber has room for, keeping the rest', () => {
    const after = run(80, { capacity: 10 }, true);
    // The shop has no worker, so it is topped up to two runs' worth.
    expect(after.shop).toBe(2);
    expect(after.store).toHaveLength(10);
  });

  it('is identical from run to run', () => {
    expect(run(60, {}, true)).toEqual(run(60, {}, true));
  });
});
