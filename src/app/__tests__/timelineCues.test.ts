import { describe, expect, it } from 'vitest';
import { bookPace, commandSignals } from '../../core/market';
import { actionsFor, applyCueAction, cueView, releaseCueGroup, type CueAction } from '../../core/cues';
import { GraphModel } from '../../core/GraphModel';
import { SimEngine } from '../../core/SimEngine';
import type { NodeDef } from '../../core/types';
import { InterpolatedSimDriver } from '../../floor/interpolatedSim';
import { SIM_KEY } from '../../core/cues';
import { CueRunner, cueTickAt, cuesEndSec, normalizeCues, scheduleCues, snapCueSec, type CueOp, type TimelineCue } from '../timelineCues';

const node = (id: string, kind: NodeDef['kind'], config: Record<string, unknown> = {}): NodeDef => ({ id, kind, config });
const cue = (atSec: number, target: string, action: CueAction): TimelineCue => ({ id: `${atSec}:${action}`, atSec, target, action });

function boardOf(nodes: NodeDef[], wires: [string, string][]): GraphModel {
  const graph = new GraphModel();
  for (const n of nodes) graph.addNode(n);
  wires.forEach(([source, target], i) => graph.addEdge({ id: `e${i}`, source, target, sourcePort: 0, targetPort: i % 8, flowRate: 0.5, active: true }));
  return graph;
}
const run = (engine: SimEngine, ticks: number): void => {
  for (let i = 0; i < ticks; i++) engine.tick(1);
};
const apply = (engine: SimEngine, ops: CueOp[]): void => {
  for (const op of ops) {
    if (op.type === 'apply') engine.applyCue(op.key, op.action);
    else engine.releaseCue(op.key, op.group);
  }
};
const market = () =>
  boardOf([node('a', 'agent', { role: 'noise', mode: 'auto', periodTicks: 4 }), node('book', 'orderbook', { simulator: true })], [['a', 'book']]);
// Two Order Book cues chained, then a third on the Agents.
const CHAIN = [cue(2, 'book', 'view:ladder'), cue(6, 'book', 'pace:slow'), cue(10, 'book', 'auto:off')];

describe('cue overrides', () => {
  it('offers each kind of target its own actions', () => {
    expect(actionsFor(['character']).map((a) => a.id)).toEqual(['mood:auto', 'mood:neutral', 'mood:happy', 'mood:worried', 'mood:sad', 'gesture:agree', 'gesture:disagree']);
    expect(actionsFor(['power']).map((a) => a.id)).toEqual(['power:on', 'power:off']);
    expect(actionsFor(['orderbook']).some((a) => a.id === 'do:buy')).toBe(false);
  });

  it('layers view settings and lets each go on its own', () => {
    let state = applyCueAction(applyCueAction({}, 'view:ladder'), 'style:bars');
    state = applyCueAction(state, 'layout:horizontal');
    expect(cueView(state)).toEqual({ cardView: 'ladder', ladderStyle: 'bars', ladderLayout: 'horizontal' });
    expect(cueView(releaseCueGroup(state, 'style'))).toEqual({ cardView: 'ladder', ladderLayout: 'horizontal' });
    state = releaseCueGroup(releaseCueGroup(releaseCueGroup(state, 'view'), 'style'), 'layout');
    expect(state).toEqual({});
    expect(cueView(applyCueAction({}, 'view:both'))).toEqual({ cardView: 'both', showDepth: true });
  });

  it('hands Automation back without replaying it', () => {
    const on = applyCueAction({}, 'auto:on');
    const released = releaseCueGroup(on, 'auto');
    expect(commandSignals(released).auto).toBeUndefined();
    expect(commandSignals(released).autoSeq).toBe(2);
    expect(releaseCueGroup(released, 'auto')).toBe(released);
  });
});

describe('cues on the sim', () => {
  it('chains Order Book cues on their ticks, and Reset restores the book', () => {
    const graph = market();
    const saved = JSON.stringify(graph.getAllNodes());
    const engine = new SimEngine(graph);
    engine.setCueSchedule(scheduleCues(CHAIN, 400));
    const state = () => engine.getNodeState('book');
    run(engine, 5);
    expect(cueView(state()).cardView).toBeUndefined();
    run(engine, 1);
    expect(cueView(state()).cardView).toBe('ladder');
    expect(bookPace({}, state())).toBe(1);
    run(engine, 10);
    expect(cueView(state()).cardView).toBe('ladder');
    expect(bookPace({}, state())).toBe(0.25);
    run(engine, 20);
    expect(commandSignals(state()).auto).toBe(false);
    expect(JSON.stringify(graph.getAllNodes())).toBe(saved);
    engine.setCueSchedule([]);
    engine.resetState();
    expect(state()?.cueView).toBeUndefined();
    expect(state()?.paceCue).toBeUndefined();
  });

  it('replays the same take every time, including a fast-forward', () => {
    const engine = new SimEngine(market());
    const take = (): string => {
      engine.setCueSchedule(scheduleCues(CHAIN, 400));
      engine.resetState();
      run(engine, 60);
      return JSON.stringify([engine.getNodeState('book'), engine.getNodeState('a')]);
    };
    const first = take();
    // Leave overrides behind that the next take must not inherit.
    engine.applyCue('book', 'style:bars');
    expect(take()).toBe(first);
  });

  it('holds an account’s payouts while switched off, then pays them', () => {
    const schedules = { '0': { kind: 'every', days: 1, amount: 10 } };
    const graph = boardOf([node('acc', 'account', { schedules }), node('snk', 'sink')], [['acc', 'snk']]);
    const engine = new SimEngine(graph);
    engine.importState({ ...engine.exportState(), nodeStates: { acc: { balance: 100000 } } });
    engine.applyCue('acc', 'power:off');
    run(engine, 5);
    expect(engine.getNodeState('acc')?.balance).toBe(100000);
    engine.applyCue('acc', 'power:on');
    run(engine, 1);
    expect(engine.getNodeState('acc')?.balance as number).toBeLessThan(100000);
  });

  it('switches a source on and off over its own setting', () => {
    const engine = new SimEngine(
      boardOf([node('src', 'source', { cooldown: 1, active: false }), node('snk', 'sink')], [['src', 'snk']]),
    );
    const spawned = () => engine.drainEvents().filter((e) => e.kind === 'spawned').length;
    run(engine, 10);
    expect(spawned()).toBe(0);
    engine.applyCue('src', 'power:on');
    run(engine, 10);
    expect(spawned()).toBeGreaterThan(0);
    engine.applyCue('src', 'power:off');
    run(engine, 10);
    expect(spawned()).toBe(0);
    engine.releaseCue('src', 'power');
    run(engine, 10);
    expect(spawned()).toBe(0);
  });

  it('keeps a canvas character’s mood and skips targets that are gone', () => {
    const engine = new SimEngine(boardOf([], []));
    engine.applyCue('a:7', 'mood:sad');
    engine.applyCue('deleted', 'mood:sad');
    expect(engine.getNodeState('a:7')?.cueMood).toBe('sad');
    expect(engine.getNodeState('deleted')).toBeUndefined();
  });
});

describe('CueRunner', () => {
  const seek = (version: number, sec: number) => ({ version, sec });
  const applied = (ops: CueOp[]) => ops.flatMap((o) => (o.type === 'apply' ? [o.action] : []));
  const cues = [...CHAIN, cue(4, 'a', 'do:buy')];

  it('fires each cue once as the playhead crosses it', () => {
    const runner = new CueRunner();
    const s = seek(1, 0);
    const fired: CueAction[] = [];
    for (let sec = 0; sec <= 12; sec += 0.1) fired.push(...applied(runner.advance(cues, sec, s)));
    expect(fired).toEqual(['view:ladder', 'do:buy', 'pace:slow', 'auto:off']);
  });

  it('rebuilds settings after a jump, without repeating one-off actions', () => {
    const runner = new CueRunner();
    runner.advance(cues, 0, seek(1, 0));
    runner.advance(cues, 12, seek(1, 0));
    const ops = runner.advance(cues, 7, seek(2, 7));
    expect(ops.filter((o) => o.type === 'release')).toHaveLength(3);
    expect(applied(ops)).toEqual(['view:ladder', 'pace:slow']);
  });

  it('carries straight on after a pause', () => {
    const runner = new CueRunner();
    runner.advance(cues, 0, seek(1, 0));
    runner.advance(cues, 5, seek(1, 0));
    expect(applied(runner.advance(cues, 6.05, seek(2, 5)))).toEqual(['pace:slow']);
  });

  it('fires a cue at 0:00, and starts over after Reset', () => {
    const runner = new CueRunner();
    const atStart = [cue(0, 'book', 'view:ladder')];
    expect(applied(runner.advance(atStart, 0, seek(1, 0)))).toEqual(['view:ladder']);
    runner.forget(1);
    expect(applied(runner.advance(atStart, 0, seek(2, 0)))).toEqual(['view:ladder']);
  });
});

describe('saved cues', () => {
  it('reads them in time order and drops what it can’t read', () => {
    const raw = [cue(5, 'book', 'pace:slow'), { id: 'x', atSec: 1, target: 'book', action: 'nope' }, cue(2, 'book', 'view:ladder'), null];
    expect(normalizeCues(raw).map((c) => c.atSec)).toEqual([2, 5]);
    expect(normalizeCues(undefined)).toEqual([]);
    expect(cuesEndSec(normalizeCues(raw))).toBe(8);
    expect(cuesEndSec([])).toBe(0);
  });

  it('snaps to a nearby point and turns seconds into ticks', () => {
    expect(snapCueSec(4.9, [0, 5, 9], 0.2)).toBe(5);
    expect(snapCueSec(4.5, [0, 5, 9], 0.2)).toBe(4.5);
    expect(snapCueSec(-1, [], 0.2)).toBe(0);
    expect(scheduleCues([cue(5, 'book', 'pace:slow'), cue(2, 'book', 'view:ladder')], 400).map((c) => c.tick)).toEqual([5, 13]);
  });
});

describe('simulation speed cues', () => {
  const SPEEDS = [cue(2, SIM_KEY, 'speed:4'), cue(6, 'book', 'view:ladder'), cue(8, SIM_KEY, 'speed:1')];
  /** Plays the driver for `sec` of real time at 50 frames a second. */
  const play = (driver: InterpolatedSimDriver, from: number, sec: number): void => {
    for (let ms = from * 1000 + 20; ms <= (from + sec) * 1000; ms += 20) driver.update(ms);
  };

  it('counts the ticks a faster clock packs into the Timeline', () => {
    expect(scheduleCues(SPEEDS, 500).map((c) => c.tick)).toEqual([4, 36, 52]);
    expect([1, 2, 5, 8, 10].map((sec) => cueTickAt(SPEEDS, sec, 500))).toEqual([2, 4, 28, 52, 56]);
  });

  it('paces the driver by the cue, and Reset goes back to 1x', () => {
    const engine = new SimEngine(market());
    engine.setCueSchedule(scheduleCues(SPEEDS, 500));
    const driver = new InterpolatedSimDriver(engine, 500);
    driver.update(0);
    play(driver, 0, 10.01);
    expect(engine.getTick()).toBe(cueTickAt(SPEEDS, 10, 500));
    expect(engine.getSpeed()).toBe(1);

    engine.setCueSchedule([]);
    engine.applyCue(SIM_KEY, 'speed:5');
    expect(engine.getSpeed()).toBe(5);
    const saved = engine.exportState();
    engine.resetState();
    expect(engine.getSpeed()).toBe(1);
    engine.importState(saved);
    expect(engine.getSpeed()).toBe(5);
    engine.releaseCue(SIM_KEY, 'speed');
    expect(engine.getSpeed()).toBe(1);
  });

  it('restores the speed for wherever the playhead jumps', () => {
    const engine = new SimEngine(market());
    const runner = new CueRunner();
    apply(engine, runner.advance(SPEEDS, 5, { version: 1, sec: 5 }));
    expect(engine.getSpeed()).toBe(4);
    apply(engine, runner.advance(SPEEDS, 0, { version: 2, sec: 0 }));
    expect(engine.getSpeed()).toBe(1);
  });
});

describe('slow-motion speed cues', () => {
  it('pack fewer ticks into the Timeline', () => {
    const slow = [cue(0, SIM_KEY, 'speed:0.2')];
    expect(cueTickAt(slow, 10, 500)).toBeCloseTo(4);
    expect(scheduleCues([cue(0, SIM_KEY, 'speed:0.25'), cue(8, 'book', 'view:ladder')], 500)[1]!.tick).toBe(4);
  });

  it('set and release the sim speed', () => {
    const engine = new SimEngine(market());
    for (const [action, speed] of [['speed:0.1', 0.1], ['speed:0.2', 0.2], ['speed:0.25', 0.25], ['speed:0.5', 0.5]] as const) {
      engine.applyCue(SIM_KEY, action);
      expect(engine.getSpeed()).toBe(speed);
    }
    engine.releaseCue(SIM_KEY, 'speed');
    expect(engine.getSpeed()).toBe(1);
  });
});

describe('number pop cues', () => {
  it('survive a save and bump the pop sequence each time they fire', async () => {
    const { applyCueAction } = await import('../../core/cues');
    const cues = normalizeCues([{ id: 'c1', atSec: 1, target: 'n1', action: 'do:pop' }, { id: 'c2', atSec: 2, target: 'n1', action: 'do:pop-hold' }]);
    expect(cues.map((c) => c.action)).toEqual(['do:pop', 'do:pop-hold']);
    const first = applyCueAction({}, 'do:pop');
    const second = applyCueAction(first, 'do:pop-hold');
    expect(first).toMatchObject({ cuePopSeq: 1, cuePopMode: 'punch' });
    expect(second).toMatchObject({ cuePopSeq: 2, cuePopMode: 'hold' });
  });
});

describe('reveal cues', () => {
  it('keeps their settings through a save, dropping unreadable ones', () => {
    const [kept] = normalizeCues([{ id: 'r1', atSec: 1, target: 'a', action: 'do:cascade', durationMs: 600, easing: 'easeIn', edgeDelayMs: 0, nodePopDelayMs: 40, glowTip: false }]);
    expect(kept).toMatchObject({ durationMs: 600, easing: 'easeIn', edgeDelayMs: 0, nodePopDelayMs: 40, glowTip: false });
    const [bare] = normalizeCues([{ id: 'r2', atSec: 1, target: 'a', action: 'do:reveal', durationMs: -5, easing: 'bounce' }]);
    expect(Object.keys(bare!).sort()).toEqual(['action', 'atSec', 'id', 'target']);
  });
});
