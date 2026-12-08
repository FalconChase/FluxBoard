import { describe, expect, it } from 'vitest';
import { GraphModel } from '../GraphModel';
import { tankCents, tankSlices } from '../nodes/tank';
import { SimEngine } from '../SimEngine';

const edge = { sourcePort: 0, targetPort: 4, flowRate: 0.5, active: true };

function board(config: Record<string, unknown>, feeds: string[] = [], drains = false) {
  const graph = new GraphModel();
  graph.addNode({ id: 'tank', kind: 'tank', config });
  feeds.forEach((type, i) => {
    graph.addNode({ id: type, kind: 'source', config: { itemType: type, cooldown: 1 } });
    graph.addEdge({ id: `in${i}`, source: type, target: 'tank', ...edge, targetPort: 4 + i });
  });
  if (drains) {
    graph.addNode({ id: 'out', kind: 'sink', config: {} });
    graph.addEdge({ id: 'out0', source: 'tank', target: 'out', ...edge });
  }
  const engine = new SimEngine(graph);
  const run = (ticks: number) => {
    for (let i = 0; i < ticks; i++) engine.tick(1);
  };
  const state = () => engine.getNodeState('tank') ?? {};
  return { engine, run, level: () => tankCents(config, state()) / 100, slices: () => tankSlices(config, state()) };
}

describe('tank', () => {
  it('rises as items arrive and stops taking them when full', () => {
    const t = board({ capacity: 5 }, ['milk']);
    t.run(60);
    expect(t.level()).toBe(5);
  });

  it('keeps one slice per item type, ordered as the colours are listed', () => {
    const t = board({ tankMode: 'stacked', segmentColors: { feeds: '#d946ef', opex: '#1e3a8a' } }, ['opex', 'feeds']);
    t.run(20);
    expect(t.slices().map((s) => s.type)).toEqual(['feeds', 'opex']);
  });

  it('drains as it sends items out', () => {
    const t = board({ initialLevel: 8 }, [], true);
    t.run(3);
    expect(t.level()).toBeLessThan(8);
    t.run(40);
    expect(t.level()).toBe(0);
  });

  it('is set by do:level and returns to its starting level on do:reset', () => {
    const t = board({ initialLevel: 10 });
    t.engine.applyCue('tank', 'do:level', 42);
    expect(t.level()).toBe(42);
    t.engine.applyCue('tank', 'do:level', 0);
    expect(t.level()).toBe(0);
    t.engine.applyCue('tank', 'do:reset');
    expect(t.level()).toBe(10);
  });
});
