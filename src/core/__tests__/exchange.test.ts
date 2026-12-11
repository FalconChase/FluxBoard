import { describe, expect, it } from 'vitest';
import { GraphModel } from '../GraphModel';
import { SimEngine } from '../SimEngine';
import type { EdgeDef } from '../types';

function run(exchange: EdgeDef['exchange'], ticks: number) {
  const graph = new GraphModel();
  graph.addNode({ id: 'buyer', kind: 'salary', config: { amount: 5, periodPreset: 'monthly' } });
  graph.addNode({ id: 'seller', kind: 'sink', config: {} });
  graph.addEdge({ id: 'e', source: 'buyer', target: 'seller', sourcePort: 0, targetPort: 4, flowRate: 0.5, active: true, ...(exchange ? { exchange } : {}) });
  const engine = new SimEngine(graph);
  const returned: number[] = [];
  let seen = 0;
  for (let i = 0; i < ticks; i++) {
    engine.tick(1);
    const back = engine.getItemsInFlight().filter((f) => f.returning);
    seen = Math.max(seen, back.length);
    returned.push(...back.map((f) => f.item.value ?? 0));
  }
  return { engine, seen, returned };
}

describe('exchange paths', () => {
  it('send nothing back unless set', () => {
    expect(run(undefined, 6).seen).toBe(0);
  });

  it('send goods back for each delivery, carrying no money', () => {
    const r = run({ itemType: 'goods', count: 2 }, 4);
    expect(r.seen).toBe(2);
    expect(r.returned.every((v) => v === 0)).toBe(true);
  });

  it('the payer takes in what came back, and nothing piles up', () => {
    const { engine } = run({ itemType: 'goods', count: 2 }, 12);
    expect(engine.getItemsInFlight()).toHaveLength(0);
    expect(engine.getNodeState('buyer')?.absorbedCount).toBe(2);
    expect(engine.getNodeState('buyer')?.returned).toBeUndefined();
  });
});
