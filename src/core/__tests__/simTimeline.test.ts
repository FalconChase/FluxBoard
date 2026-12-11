import { describe, expect, it } from 'vitest';
import { SIM_KEY, WIPE_ALL, type CueAction } from '../cues';
import { GraphModel } from '../GraphModel';
import { SimEngine } from '../SimEngine';
import { SimTimeline } from '../simTimeline';
import type { NodeDef } from '../types';
import { cueSeekPlan, cueTickAt, scheduleCues, type TimelineCue } from '../../app/timelineCues';
import { InterpolatedSimDriver } from '../../floor/interpolatedSim';

const node = (id: string, kind: NodeDef['kind'], config: Record<string, unknown> = {}): NodeDef => ({ id, kind, config });
const cue = (atSec: number, target: string, action: CueAction): TimelineCue => ({ id: `${atSec}:${target}:${action}`, atSec, target, action });
const TICK_MS = 500;
const pay = { periodPreset: 'custom', customDays: 3600, amount: 100, itemType: 'money' };

function board(): GraphModel {
  const graph = new GraphModel();
  graph.addNode(node('pay', 'salary', pay));
  graph.addNode(node('acc', 'account', { schedules: { '0': { kind: 'every', days: 6, amount: 30 } } }));
  graph.addNode(node('src', 'source', { cooldown: 3 }));
  graph.addNode(node('snk', 'sink'));
  graph.addEdge({ id: 'in', source: 'pay', target: 'acc', sourcePort: 0, targetPort: 0, flowRate: 0.25, active: true });
  graph.addEdge({ id: 'out', source: 'acc', target: 'snk', sourcePort: 0, targetPort: 1, flowRate: 0.125, active: true });
  graph.addEdge({ id: 'drip', source: 'src', target: 'snk', sourcePort: 0, targetPort: 2, flowRate: 0.1, active: true });
  return graph;
}
const run = (engine: SimEngine, ticks: number): void => {
  for (let i = 0; i < ticks; i++) engine.tick(1);
};
const on = (engine: SimEngine, edgeId: string) => engine.getItemsInFlight().filter((i) => i.edgeId === edgeId);
const balance = (engine: SimEngine) => engine.getNodeState('acc')?.balance;

describe('fire cues', () => {
  it('sends from a held salary on cue, one item per tick for a burst', () => {
    const engine = new SimEngine(board());
    engine.applyCue('pay', 'power:off');
    run(engine, 4);
    expect(on(engine, 'in')).toHaveLength(0);
    engine.applyCue('pay', 'do:emit');
    run(engine, 1);
    expect(on(engine, 'in')).toHaveLength(1);
    expect(on(engine, 'in')[0]!.item.value).toBe(10000);
    engine.applyCue('pay', 'do:burst');
    run(engine, 1);
    expect(on(engine, 'in')).toHaveLength(2);
    run(engine, 2);
    expect(on(engine, 'in')).toHaveLength(4);
  });

  it('fires a source even while it is switched off', () => {
    const engine = new SimEngine(board());
    engine.applyCue('src', 'power:off');
    engine.applyCue('src', 'do:emit');
    run(engine, 5);
    expect(on(engine, 'drip')).toHaveLength(1);
  });

  it('makes an account pay from its balance only, waiting until it can', () => {
    const engine = new SimEngine(board());
    engine.applyCue('pay', 'power:off');
    engine.applyCue('acc', 'power:off');
    engine.applyCue('acc', 'do:emit');
    run(engine, 3);
    expect(on(engine, 'out')).toHaveLength(0);
    engine.applyCue('pay', 'do:emit');
    run(engine, 6);
    expect(on(engine, 'out')).toHaveLength(1);
    expect(balance(engine)).toBe(7000);
  });
});

describe('wipe cues', () => {
  const busy = (): SimEngine => {
    const engine = new SimEngine(board());
    engine.applyCue('pay', 'do:burst');
    run(engine, 16);
    expect(on(engine, 'in').length + on(engine, 'out').length).toBeGreaterThan(0);
    expect(on(engine, 'drip').length).toBeGreaterThan(0);
    return engine;
  };

  it('@all clears every path and waiting fire, keeping balances', () => {
    const engine = busy();
    const before = balance(engine);
    engine.applyCue('src', 'do:burst');
    engine.applyCue(WIPE_ALL, 'do:wipe');
    expect(engine.getItemsInFlight()).toHaveLength(0);
    expect(engine.getNodeState('src')?.emitQueue).toBe(0);
    expect(balance(engine)).toBe(before);
  });

  it('on a path clears that path alone', () => {
    const engine = busy();
    const others = engine.getItemsInFlight().filter((i) => i.edgeId !== 'drip').length;
    engine.applyCue('e:drip', 'do:wipe');
    expect(on(engine, 'drip')).toHaveLength(0);
    expect(engine.getItemsInFlight()).toHaveLength(others);
  });

  it('on a node clears its paths, and reset empties its balance', () => {
    const engine = busy();
    const drip = on(engine, 'drip').length;
    expect(balance(engine) as number).toBeGreaterThan(0);
    engine.applyCue('acc', 'do:wipe');
    expect(engine.getItemsInFlight()).toHaveLength(drip);
    expect(balance(engine) as number).toBeGreaterThan(0);
    engine.applyCue('acc', 'do:reset');
    expect(balance(engine)).toBe(0);
    expect(engine.getNodeState('acc')?.queue).toEqual([]);
  });

  it('is dropped from the drawing at once', () => {
    const engine = busy();
    const driver = new InterpolatedSimDriver(engine, TICK_MS);
    engine.applyCue(WIPE_ALL, 'do:wipe');
    driver.dropRemoved();
    expect(driver.getRenderItems()).toHaveLength(0);
  });
});

describe('going back on the timeline', () => {
  const CUES = [
    cue(0, 'pay', 'power:off'),
    cue(3, 'pay', 'do:burst'),
    cue(8, SIM_KEY, 'speed:3'),
    cue(12, WIPE_ALL, 'do:wipe'),
    cue(13, 'pay', 'do:emit'),
    cue(21, SIM_KEY, 'speed:1'),
    cue(27, 'acc', 'do:reset'),
  ];
  /** The board a take from 0:00 shows at `sec`. */
  const fresh = (graph: GraphModel, sec: number): string => {
    const engine = new SimEngine(graph);
    engine.setCueSchedule(scheduleCues(CUES, TICK_MS));
    engine.applyDueCues();
    run(engine, cueTickAt(CUES, sec, TICK_MS));
    engine.applyDueCues();
    return JSON.stringify(engine.exportState());
  };

  it('restores exactly what a take shows, in any order of jumps', () => {
    const graph = board();
    const engine = new SimEngine(graph);
    const timeline = new SimTimeline();
    for (const sec of [30, 4, 12, 27, 0, 13, 29.5, 8, 12, 3]) {
      timeline.seek(engine, { ...cueSeekPlan(CUES, sec, TICK_MS), key: 'k' });
      expect(JSON.stringify(engine.exportState()), `at ${sec}s`).toBe(fresh(graph, sec));
    }
  });

  it('runs only the ticks after the nearest snapshot', () => {
    const engine = new SimEngine(board());
    const timeline = new SimTimeline();
    timeline.seek(engine, { ...cueSeekPlan(CUES, 30, TICK_MS), key: 'k' });
    timeline.seek(engine, { ...cueSeekPlan(CUES, 26, TICK_MS), key: 'k' });
    expect(timeline.lastRunTicks).toBeLessThanOrEqual(15);
    timeline.seek(engine, { ...cueSeekPlan(CUES, 26, TICK_MS), key: 'changed' });
    expect(timeline.lastRunTicks).toBe(cueTickAt(CUES, 26, TICK_MS));
  });

  it('keeps its snapshots safe from the running sim', () => {
    const graph = board();
    const engine = new SimEngine(graph);
    const timeline = new SimTimeline();
    timeline.seek(engine, { ...cueSeekPlan(CUES, 15, TICK_MS), key: 'k' });
    run(engine, 20);
    timeline.seek(engine, { ...cueSeekPlan(CUES, 15, TICK_MS), key: 'k' });
    expect(JSON.stringify(engine.exportState())).toBe(fresh(graph, 15));
  });

  it('never runs into a cue still ahead of the playhead', () => {
    const engine = new SimEngine(board());
    new SimTimeline().seek(engine, { ...cueSeekPlan(CUES, 2.9, TICK_MS), key: 'k' });
    expect(engine.getNodeState('pay')?.emitQueue).toBeUndefined();
  });
});
