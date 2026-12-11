import { describe, expect, it } from 'vitest';
import { GraphModel } from '../../core/GraphModel';
import { SimEngine } from '../../core/SimEngine';
import { progressHistory } from '../../core/nodes/progress';
import { tankCents } from '../../core/nodes/tank';
import { FloorLayout } from '../../floor/floorLayout';
import { GroupRegistry } from '../../skin/GroupRegistry';
import { ObjectRegistry } from '../../skin/ObjectRegistry';
import { SkinConfig } from '../../skin/SkinConfig';
import { AnnotationLayer } from '../annotationLayer';
import { SHOWCASE_NAME, capabilityShowcase } from '../capabilityShowcase';
import { fbdText, parseFbdText, populateState } from '../persistence';
import { SketchLayer } from '../sketchLayer';

function load() {
  const saved = capabilityShowcase();
  const graph = new GraphModel();
  const layout = new FloorLayout();
  const annotations = new AnnotationLayer();
  populateState(saved, graph, layout, new SkinConfig(), new SketchLayer(), annotations, new ObjectRegistry(), new GroupRegistry());
  return { saved, graph, layout, annotations };
}

describe('capability showcase', () => {
  it('is one project that reads back from its own file text', () => {
    const { saved } = load();
    expect(parseFbdText(fbdText(SHOWCASE_NAME, saved), 'x')?.name).toBe(SHOWCASE_NAME);
    expect(saved.cameraScenes).toHaveLength(13);
    expect(new Set(saved.nodes.map((n) => n.id)).size).toBe(saved.nodes.length);
  });
  it('has every kind of capability on it', () => {
    const kinds = new Set(load().saved.nodes.map((n) => n.kind));
    for (const k of ['tank', 'sensor', 'command', 'gate', 'station', 'collector', 'progress', 'yield', 'allocator']) expect(kinds.has(k as never)).toBe(true);
  });
  it('wires every route and every cue to something that exists', () => {
    const { saved, graph, layout } = load();
    expect(graph.getAllEdges().every((e) => layout.getEdgeAnchors(e.id))).toBe(true);
    const ids = new Set(saved.nodes.map((n) => n.id));
    for (const c of saved.cues ?? []) expect(ids.has(c.target)).toBe(true);
  });
  it('runs: tanks fill, the gate opens, books record, cash runs dry', () => {
    const { graph } = load();
    // The canvas measures each route; without it items never queue.
    for (const e of graph.getAllEdges()) e.pathLength = 160;
    const engine = new SimEngine(graph);
    let lowest = 0;
    for (let i = 0; i < 150; i++) {
      engine.tick(1, () => 30);
      lowest = Math.min(lowest, (engine.getNodeState('e9_cash')!.balance as number) ?? 0);
    }
    expect(tankCents({ capacity: 100 }, engine.getNodeState('e1_beaker') ?? {})).toBeGreaterThan(0);
    expect(engine.getNodeState('e3_out')?.consumedCount ?? 0).toBeGreaterThan(0);
    expect(progressHistory(engine.getNodeState('e9_books')!).days.length).toBeGreaterThan(5);
    expect(progressHistory(engine.getNodeState('e11_trunk')!).series.p4?.some((v) => (v ?? 0) > 0)).toBe(true);
    expect(progressHistory(engine.getNodeState('e10_looks')!).series.p4?.some((v) => (v ?? 0) > 0)).toBe(true);
    expect(progressHistory(engine.getNodeState('e7_books')!).series.p1?.some((v) => (v ?? 0) > 0)).toBe(true);
    expect(lowest).toBeLessThan(0);
  });
});
