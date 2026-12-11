import { describe, expect, it } from 'vitest';
import { GraphModel } from '../../core/GraphModel';
import { SimEngine } from '../../core/SimEngine';
import { InterpolatedSimDriver, MAX_FRAME_DELTA_MS } from '../interpolatedSim';

function buildGraph(): GraphModel {
  const graph = new GraphModel();
  graph.addNode({ id: 'src', kind: 'source', config: { cooldown: 0, itemType: 'widget' } });
  graph.addNode({ id: 'snk', kind: 'sink', config: {} });
  graph.addEdge({
    id: 'e1',
    source: 'src',
    target: 'snk',
    sourcePort: 0,
    targetPort: 0,
    flowRate: 0.5,
    active: true,
  });
  return graph;
}

describe('InterpolatedSimDriver', () => {
  it('does not tick on the first update call (establishes the clock baseline)', () => {
    const engine = new SimEngine(buildGraph());
    const driver = new InterpolatedSimDriver(engine, 100);
    driver.update(1000);
    expect(engine.getTick()).toBe(0);
  });

  it('ticks the engine exactly once per full interval elapsed', () => {
    const engine = new SimEngine(buildGraph());
    const driver = new InterpolatedSimDriver(engine, 100);

    driver.update(0);
    driver.update(50); // half an interval, no tick yet
    expect(engine.getTick()).toBe(0);

    driver.update(100); // now a full interval has elapsed
    expect(engine.getTick()).toBe(1);

    driver.update(320); // 2.2 more intervals elapsed -> 2 more ticks
    expect(engine.getTick()).toBe(3);
  });

  it('interpolates progress smoothly between ticks rather than snapping', () => {
    const engine = new SimEngine(buildGraph());
    const driver = new InterpolatedSimDriver(engine, 100);

    driver.update(0);
    driver.update(100); // tick 1: item-1 spawns at progress 0
    driver.update(200); // tick 2: item-1 reaches progress 0.5; interpolation window is now [prev=0, curr=0.5]

    const atTick2 = driver.getRenderItems().find((i) => i.id === 'item-1');
    expect(atTick2?.progress).toBeCloseTo(0);

    driver.update(250); // halfway through the tick2->tick3 window
    const halfway = driver.getRenderItems().find((i) => i.id === 'item-1');
    expect(halfway?.progress).toBeGreaterThan(0);
    expect(halfway?.progress).toBeLessThan(0.5);

    // tick 3: item-1 reaches the sink. It is gone from the sim, but is
    // still drawn covering the last stretch of the path.
    driver.update(300);
    expect(driver.getRenderItems().find((i) => i.id === 'item-1')?.progress).toBeCloseTo(0.5);
    driver.update(350);
    expect(driver.getRenderItems().find((i) => i.id === 'item-1')?.progress).toBeCloseTo(0.75);
    driver.update(399);
    expect(driver.getRenderItems().find((i) => i.id === 'item-1')?.progress).toBeCloseTo(0.995);
    driver.update(400);
    expect(driver.getRenderItems().find((i) => i.id === 'item-1')).toBeUndefined();
  });

  it('never reports a negative or NaN progress for a freshly spawned item', () => {
    const engine = new SimEngine(buildGraph());
    const driver = new InterpolatedSimDriver(engine, 100);
    driver.update(0);
    driver.update(100);
    for (const item of driver.getRenderItems()) {
      expect(Number.isNaN(item.progress)).toBe(false);
      expect(item.progress).toBeGreaterThanOrEqual(0);
    }
  });

  it('RUN/HOLD: freezes item progress while held, resumes cleanly without a jump', () => {
    // Slower flowRate than the other tests so item-1 is still in flight
    // several ticks in, not delivered partway through this test.
    const graph = new GraphModel();
    graph.addNode({ id: 'src', kind: 'source', config: { cooldown: 0, itemType: 'widget' } });
    graph.addNode({ id: 'snk', kind: 'sink', config: {} });
    graph.addEdge({
      id: 'e1',
      source: 'src',
      target: 'snk',
      sourcePort: 0,
      targetPort: 0,
      flowRate: 0.2,
      active: true,
    });
    const engine = new SimEngine(graph);
    const driver = new InterpolatedSimDriver(engine, 100);

    driver.update(0);
    driver.update(100); // tick 1: item-1 spawns
    driver.update(200); // tick 2: item-1 at progress 0.2
    const beforeHold = driver.getRenderItems().find((i) => i.id === 'item-1')?.progress;
    expect(beforeHold).toBeDefined();

    driver.pause();
    expect(driver.isRunning()).toBe(false);

    // A lot of "real" time passes while held — none of it should reach the sim.
    driver.update(500);
    driver.update(5000);
    expect(engine.getTick()).toBe(2);
    expect(driver.getRenderItems().find((i) => i.id === 'item-1')?.progress).toBeCloseTo(beforeHold!);

    driver.resume();
    expect(driver.isRunning()).toBe(true);

    // Resuming shouldn't replay the 4800ms that elapsed while held as a
    // burst of ticks — exactly one more tick's worth of real time should
    // produce exactly one more tick.
    driver.update(5100);
    expect(engine.getTick()).toBe(3);
    const afterResume = driver.getRenderItems().find((i) => i.id === 'item-1')?.progress;
    expect(afterResume).toBeGreaterThan(beforeHold!);
  });

  it('regression FBB002: an item forwarded onto a new edge mid-tick renders at the new edge\'s own position, not a backward-crawling blend of the old edge\'s progress against it', () => {
    // src -e1(0.4)-> dist -e2(0.3)-> snk. item-1 crosses e1 in 3 ticks
    // (0 -> 0.4 -> 0.8), then on tick 4 finishes e1, is delivered to
    // the distributor, and forwarded onto e2 at progress 0 — all
    // within that same tick. prevSnapshot (captured before tick 4)
    // still has item-1 at {edgeId: e1, progress: 0.8}; currSnapshot
    // (after tick 4) has it at {edgeId: e2, progress: 0}. Blending
    // those as one curve (the old bug) would render it at 0.8 along
    // e2 right after the tick, sliding back to 0 as the interpolation
    // window advances — a visible "bounce back" with nothing to do
    // with the actual simulation.
    const graph = new GraphModel();
    graph.addNode({ id: 'src', kind: 'source', config: { cooldown: 0, itemType: 'widget' } });
    graph.addNode({ id: 'dist', kind: 'distributor', config: {} });
    graph.addNode({ id: 'snk', kind: 'sink', config: {} });
    graph.addEdge({ id: 'e1', source: 'src', target: 'dist', sourcePort: 0, targetPort: 0, flowRate: 0.4, active: true });
    graph.addEdge({ id: 'e2', source: 'dist', target: 'snk', sourcePort: 0, targetPort: 0, flowRate: 0.3, active: true });

    const engine = new SimEngine(graph);
    const driver = new InterpolatedSimDriver(engine, 100);

    driver.update(0);
    driver.update(100); // tick 1: item-1 spawns on e1 at progress 0
    driver.update(200); // tick 2: item-1 -> 0.4
    driver.update(300); // tick 3: item-1 -> 0.8

    const at = (ms: number) => {
      driver.update(ms);
      return driver.getRenderItems().find((i) => i.id === 'item-1')!;
    };

    // tick 4: item-1 reaches the end of e1 halfway through the tick and
    // spends the other half on e2 (0.5 * 0.3 = 0.15).
    expect(at(400)).toMatchObject({ edgeId: 'e1' });
    expect(at(425).progress).toBeCloseTo(0.9);
    expect(at(450)).toMatchObject({ edgeId: 'e2' });
    expect(at(450).progress).toBeCloseTo(0);
    expect(at(475).progress).toBeCloseTo(0.075);
    expect(at(499).progress).toBeCloseTo(0.147);

    // tick 5: carries straight on from where it was, no pause.
    expect(at(500).progress).toBeCloseTo(0.15);
    expect(at(550).progress).toBeCloseTo(0.3);
  });

  it('pulses the target node once an item lands, then lets the pulse expire', () => {
    const engine = new SimEngine(buildGraph());
    const driver = new InterpolatedSimDriver(engine, 100);
    for (const ms of [0, 100, 200, 300, 399]) driver.update(ms);
    expect(driver.getArrivalPulses()).toHaveLength(0);
    driver.update(400);
    expect(driver.getArrivalPulses().map((p) => p.nodeId)).toEqual(['snk']);
    for (let ms = 500; ms <= 900; ms += 100) driver.update(ms);
    // Later arrivals pulse too, but each one is gone within its lifetime.
    expect(driver.getArrivalPulses().every((p) => p.age < 1)).toBe(true);
    expect(driver.getArrivalPulses().length).toBeLessThanOrEqual(4);
  });

  it('caps catch-up after a stall instead of leaping forward', () => {
    const engine = new SimEngine(buildGraph());
    const driver = new InterpolatedSimDriver(engine, 100);
    driver.update(0);
    driver.update(60_000);
    expect(engine.getTick()).toBe(Math.floor(MAX_FRAME_DELTA_MS / 100));
  });

  it('keeps the shared animation clock in ticks, whatever the tick length', () => {
    for (const interval of [100, 200]) {
      const driver = new InterpolatedSimDriver(new SimEngine(buildGraph()), interval);
      driver.update(0);
      driver.update(interval);
      driver.update(interval * 1.5);
      expect(driver.getSimTicks()).toBeCloseTo(1.5);
    }
  });
});

describe('InterpolatedSimDriver node receipts', () => {
  it('reports each item a node takes in, and leaves no event log behind', () => {
    const engine = new SimEngine(buildGraph());
    const driver = new InterpolatedSimDriver(engine, 100);
    const received: string[] = [];
    driver.onReceive = (nodeId) => received.push(nodeId);

    for (let ms = 0; ms <= 1000; ms += 50) driver.update(ms);

    expect(received.length).toBeGreaterThan(0);
    expect(new Set(received)).toEqual(new Set(['snk']));
    expect(engine.drainEvents()).toEqual([]);
  });

  it('stays quiet after a resync', () => {
    const engine = new SimEngine(buildGraph());
    const driver = new InterpolatedSimDriver(engine, 100);
    let received = 0;
    driver.onReceive = () => (received += 1);
    driver.update(0);
    for (let i = 0; i < 6; i++) engine.tick(1);
    driver.resync();
    driver.update(10);
    expect(received).toBe(0);
  });
});

describe('InterpolatedSimDriver node sends', () => {
  it('reports a source each time it puts an item out', () => {
    const engine = new SimEngine(buildGraph());
    const driver = new InterpolatedSimDriver(engine, 100);
    const sent: string[] = [];
    driver.onSend = (nodeId) => sent.push(nodeId);
    for (let ms = 0; ms <= 500; ms += 50) driver.update(ms);
    expect(sent.length).toBeGreaterThan(0);
    expect(new Set(sent)).toEqual(new Set(['src']));
  });
});

describe('InterpolatedSimDriver item motion', () => {
  it('eases an item to a stop when its path holds it, and off again', () => {
    const graph = buildGraph();
    const engine = new SimEngine(graph);
    const driver = new InterpolatedSimDriver(engine, 100);
    let ms = 0;
    const run = (frames: number): void => {
      for (let i = 0; i < frames; i++) driver.update((ms += 10));
    };
    driver.update(0);
    run(30);
    const item = driver.getRenderItems()[0]!;
    expect(driver.getWalk(item.id)).toBe(1);

    graph.getEdge(item.edgeId)!.active = false;
    const seen: number[] = [];
    for (let i = 0; i < 30; i++) {
      run(1);
      seen.push(driver.getWalk(item.id));
    }
    expect(seen.some((w) => w > 0.1 && w < 0.9)).toBe(true);
    expect(seen).toEqual([...seen].sort((x, y) => y - x));
    expect(seen.at(-1)).toBe(0);

    graph.getEdge(item.edgeId)!.active = true;
    run(30);
    expect(driver.getWalk(item.id)).toBe(1);
  });
});
