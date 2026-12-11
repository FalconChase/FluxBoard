import { describe, expect, it } from 'vitest';
import { GraphModel } from '../GraphModel';
import { SimEngine } from '../SimEngine';
import { TrimmedPath } from '../../floor/trimmedPath';
import { BezierPath, curveBetween } from '../../floor/bezier';
import { buildReveal, hiddenAtStart, popScale, previewState, type RevealCue } from '../reveal';

function board(edges: [string, string, string][], hiddenIds: string[] = []) {
  const graph = new GraphModel();
  const ids = [...new Set(edges.flatMap(([, a, b]) => [a, b]))];
  for (const id of ids) graph.addNode({ id, kind: 'source', config: {}, ...(hiddenIds.includes(id) ? { initiallyHidden: true } : {}) });
  for (const [id, source, target] of edges) {
    graph.addEdge({ id, source, target, sourcePort: 0, targetPort: 0, flowRate: 0.2, active: true, ...(hiddenIds.includes(id) ? { initiallyHidden: true } : {}) });
  }
  const plan = (cues: RevealCue[]) => buildReveal(cues, graph, (key) => hiddenAtStart(graph, () => false, key));
  return { graph, plan };
}

const linear = { easing: 'linear' as const };

describe('reveal', () => {
  it('leaves an unmarked board fully shown', () => {
    const { plan } = board([['e1', 'a', 'b']]);
    expect(plan([]).state('a', 0)).toBeUndefined();
    expect(plan([]).state('e:e1', 5000)).toBeUndefined();
  });

  it('keeps a hidden object away until its cue, then draws it on, at any time asked in any order', () => {
    const { plan } = board([['e1', 'a', 'b']], ['e1']);
    const p = plan([{ atSec: 2, target: 'e:e1', action: 'do:reveal', ...linear }]);
    expect(p.state('e:e1', 1999)!.amount).toBe(0);
    expect(p.state('e:e1', 2225)!.amount).toBeCloseTo(0.5);
    expect(p.state('e:e1', 2450)).toBeUndefined();
    // Back again.
    expect(p.state('e:e1', 1000)!.amount).toBe(0);
    expect(p.endMs).toBe(2450);
  });

  it('pops past full size on the way in', () => {
    expect(popScale(0, 'linear')).toBe(0);
    expect(popScale(0.7, 'linear')).toBeCloseTo(1.06);
    expect(popScale(1, 'linear')).toBeCloseTo(1);
  });

  it('hides from wherever a reveal had got to', () => {
    const { plan } = board([['e1', 'a', 'b']], ['e1']);
    const p = plan([
      { atSec: 1, target: 'e:e1', action: 'do:reveal', durationMs: 400, ...linear },
      { atSec: 1.2, target: 'e:e1', action: 'do:hide', durationMs: 100, ...linear },
    ]);
    expect(p.state('e:e1', 1250)!.amount).toBeCloseTo(0.25);
    expect(p.state('e:e1', 1400)!.amount).toBe(0);
  });

  it('cascades downstream, and a node fed twice waits for both routes', () => {
    const { plan } = board(
      [
        ['ab', 'a', 'b'],
        ['ac', 'a', 'c'],
        ['bd', 'b', 'd'],
        ['cd', 'c', 'd'],
        ['db', 'd', 'a'],
      ],
      ['a', 'b', 'c', 'd', 'ab', 'ac', 'bd', 'cd', 'db'],
    );
    const p = plan([{ atSec: 0, target: 'a', action: 'do:cascade', durationMs: 100, edgeDelayMs: 50, nodePopDelayMs: 10, ...linear }]);
    // a 0-100, ab 150-250, b 260-360, bd 410-510, d 520-620
    expect(p.state('e:ab', 150)!.amount).toBe(0);
    expect(p.state('e:ab', 200)!.amount).toBeCloseTo(0.5);
    expect(p.state('b', 260)!.amount).toBe(0);
    expect(p.state('d', 519)!.amount).toBe(0);
    expect(p.state('d', 620)).toBeUndefined();
    // The loop back is drawn after d is there.
    expect(p.state('e:db', 669)!.amount).toBe(0);
    expect(p.state('e:db', 770)).toBeUndefined();
    expect(p.endMs).toBe(770);
  });

  it('passes through what is already showing without a pause', () => {
    const { plan } = board(
      [
        ['ab', 'a', 'b'],
        ['bc', 'b', 'c'],
      ],
      ['bc', 'c'],
    );
    const p = plan([{ atSec: 1, target: 'a', action: 'do:cascade', durationMs: 100, edgeDelayMs: 0, ...linear }]);
    expect(p.state('b', 1000)).toBeUndefined();
    expect(p.state('e:bc', 1050)!.amount).toBeCloseTo(0.5);
  });

  it('lets a later cue override what a cascade still had pending', () => {
    const { plan } = board([['ab', 'a', 'b']], ['a', 'ab', 'b']);
    const p = plan([
      { atSec: 0, target: 'a', action: 'do:cascade', durationMs: 1000 },
      { atSec: 0.5, target: 'b', action: 'do:hide' },
    ]);
    expect(p.state('b', 9000)!.amount).toBe(0);
  });

  it('is only drawing: the sim takes no notice', () => {
    const { graph } = board([['e1', 'a', 'b']]);
    const engine = new SimEngine(graph);
    engine.applyCue('a', 'do:hide');
    engine.applyCue('a', 'do:cascade');
    expect(engine.getNodeState('a')).toBeUndefined();
  });

  it('previews one reveal and then lets go', () => {
    expect(previewState(0)!.amount).toBe(0);
    expect(previewState(450)).toBeUndefined();
  });

  it('trims a path to its first part', () => {
    const path = new BezierPath(curveBetween({ x: 0, y: 0 }, { x: 100, y: 0 }, 0));
    const half = new TrimmedPath(path, 0.5);
    expect(half.getPointAtProgress(1).x).toBeCloseTo(50, 0);
    expect(half.totalLength).toBeCloseTo(path.totalLength / 2);
  });
});
