import { describe, expect, it } from 'vitest';
import { GraphModel } from '../GraphModel';
import { SimEngine } from '../SimEngine';
import { MOOD_HOLD_MS, MoodTracker, commandedMood, moodSubject, readMood, withMood, type MoodDeps } from '../nodes/mood';
import type { NodeDef, NodeKind } from '../types';

const node = (id: string, kind: NodeKind, config: Record<string, unknown> = {}): NodeDef => ({ id, kind, config });

function link(graph: GraphModel, id: string, source: string, target: string, signal = false): void {
  graph.addEdge({ id, source, target, sourcePort: 0, targetPort: 0, flowRate: 1, active: true });
  if (signal) graph.setEdgeKind(id, 'signal');
}

const deps = (graph: GraphModel, states: Record<string, Record<string, unknown>>): MoodDeps => ({
  getNode: (id) => graph.getNode(id),
  getState: (id) => states[id],
  getInputEdges: (id) => graph.inputEdges(id),
  getOutputEdges: (id) => graph.outputEdges(id),
});

describe('reading a mood from a node', () => {
  const graph = new GraphModel();
  graph.addNode(node('acct', 'account'));
  graph.addNode(node('loan', 'debt'));
  graph.addNode(node('face', 'sink'));
  graph.addNode(node('chart', 'progress', { goalEnabled: true, goalAmount: 500 }));
  link(graph, 'a', 'acct', 'face');
  link(graph, 'b', 'acct', 'chart', true);
  const read = (states: Record<string, Record<string, unknown>>, id = 'acct') => readMood(id, deps(graph, states));

  it('follows the node itself, or the money wired to it', () => {
    expect(moodSubject('acct', deps(graph, {}))).toBe('acct');
    expect(moodSubject('face', deps(graph, {}))).toBe('acct');
    expect(moodSubject('chart', deps(graph, {}))).toBeUndefined();
  });

  it('reads an account', () => {
    expect(read({}).standing).toBeUndefined();
    expect(read({ acct: { balance: 0, totalIn: 100 } }).standing).toBe('sad');
    expect(read({ acct: { balance: -5 } }).standing).toBe('sad');
    expect(read({ acct: { balance: 100, queue: [{}] } }).standing).toBe('worried');
    expect(read({ acct: { balance: 50000, totalIn: 50000 } }).standing).toBe('happy');
  });

  it('reads a debt', () => {
    expect(read({ loan: { principal: 100, dueTotal: 50, paidTotal: 0 } }, 'loan').standing).toBe('sad');
    expect(read({ loan: { principal: 100 } }, 'loan').score).toBe(-100);
  });
});

describe('MoodTracker', () => {
  it('shows a gain for a while, then settles', () => {
    const t = new MoodTracker();
    expect(t.auto('k', { score: 0, level: 0 }, 0, 0)).toBe('neutral');
    expect(t.auto('k', { score: 100, level: 100 }, 1, 400)).toBe('happy');
    expect(t.auto('k', { score: 100, level: 100 }, 2, 400 + MOOD_HOLD_MS)).toBe('neutral');
    // Under a quarter of the best it has held.
    expect(t.auto('k', { score: 100, level: 20 }, 3, 9000)).toBe('worried');
    // Reset: the old best is forgotten.
    expect(t.auto('k', { score: 0, level: 20 }, 0, 9000)).toBe('neutral');
  });

  it('worries when owing more, and lets sad outrank a gain', () => {
    const t = new MoodTracker();
    t.auto('k', { score: -100, fallHurts: true }, 0, 0);
    expect(t.auto('k', { score: -150, fallHurts: true }, 1, 100)).toBe('worried');
    expect(t.auto('k', { score: -120, fallHurts: true }, 2, 200)).toBe('happy');
    expect(t.auto('k', { score: -90, standing: 'sad' }, 3, 300)).toBe('sad');
  });

  it('times a change only while the clock runs', () => {
    const t = new MoodTracker();
    expect(t.since('k', 'neutral', 0, 0, true)).toBe(-Infinity);
    expect(t.since('k', 'happy', 1, 400, true)).toBe(400);
    expect(t.since('k', 'happy', 2, 800, true)).toBe(400);
    expect(t.since('k', 'sad', 2, 800, false)).toBe(-Infinity);
  });
});

describe('Command moods', () => {
  function board(config: Record<string, unknown>) {
    const graph = new GraphModel();
    graph.addNode(node('cmd', 'command', config));
    graph.addNode(node('acct', 'account'));
    link(graph, 'w', 'cmd', 'acct', true);
    const engine = new SimEngine(graph);
    const set = (open: boolean) => {
      const snap = engine.exportState();
      snap.nodeStates.cmd = { ...snap.nodeStates.cmd, open };
      engine.importState(snap);
      engine.tick(1);
    };
    const mood = () => commandedMood(engine.getNodeState('acct') ?? {}, (id) => !!graph.getEdge(id));
    return { graph, engine, set, mood };
  }

  it('holds a mood while the condition is true', () => {
    const b = board({ verb: 'moodSad' });
    b.set(true);
    expect(b.mood()).toBe('sad');
    b.set(false);
    expect(b.mood()).toBeUndefined();
  });

  it('switches and keeps it in pulse mode, until told Auto', () => {
    const b = board({ verb: 'moodHappy', duration: 'pulse' });
    b.set(true);
    b.set(false);
    expect(b.mood()).toBe('happy');
    b.graph.updateNodeConfig('cmd', { verb: 'moodAuto' });
    b.set(true);
    expect(b.mood()).toBeUndefined();
  });

  it('changes pose on cue from a Sensor, tick by tick', () => {
    const graph = new GraphModel();
    graph.addNode(node('src', 'source', { itemType: 'goods', cooldown: 0 }));
    graph.addNode(node('bin', 'sink'));
    graph.addNode(node('sense', 'sensor', { metric: 'spawnedCount', comparator: 'gte', threshold: 3 }));
    graph.addNode(node('cmd', 'command', { verb: 'moodWorried', duration: 'latch' }));
    graph.addNode(node('acct', 'account'));
    link(graph, 'feed', 'src', 'bin');
    link(graph, 'watch', 'src', 'sense', true);
    link(graph, 'cue', 'sense', 'cmd', true);
    link(graph, 'w', 'cmd', 'acct', true);
    const engine = new SimEngine(graph);
    const mood = () => commandedMood(engine.getNodeState('acct') ?? {}, (id) => !!graph.getEdge(id));
    engine.tick(1);
    expect(mood()).toBeUndefined();
    for (let i = 0; i < 12; i++) engine.tick(1);
    expect(mood()).toBe('worried');
  });

  it('forgets a Command whose wire is gone', () => {
    const state = withMood(withMood({}, 'a', 'happy'), 'b', 'sad');
    expect(commandedMood(state, () => true)).toBe('sad');
    expect(commandedMood(state, (id) => id === 'a')).toBe('happy');
  });
});
