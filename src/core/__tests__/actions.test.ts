import { describe, expect, it } from 'vitest';
import { ACTION_FADE_MS, CHARACTER_ACTIONS, DEFAULT_ACTION_MS, resolveAction, type ActionSources } from '../actions';
import { CUE_ACTIONS, applyCueAction, actionsFor } from '../cues';
import { layoutAt, normalizeLayout, pruneLayout, withAction } from '../sceneLayout';

const base: ActionSources = { cues: [], spans: [], key: 'n1', ambientMs: 0 };
const spans = [
  { startSec: 0, endSec: 10, layout: { actions: { n1: 'dance' as const } } },
  { startSec: 10, endSec: 20 },
];
const at = (patch: Partial<ActionSources>, sec: number) => resolveAction({ ...base, ...patch, timelineMs: sec * 1000 });

describe('which action plays', () => {
  const sources = { spans, fallback: 'think' as const, cues: [{ atSec: 2, target: 'n1', action: 'do:jump' }] };

  it('is the cue, then the scene, then the default', () => {
    expect(at(sources, 1).to.action).toBe('dance');
    expect(at(sources, 3).to).toMatchObject({ action: 'jump', ms: 1000, ambient: false });
    expect(at(sources, 2 + DEFAULT_ACTION_MS / 1000 + 1).to.action).toBe('dance');
    expect(at(sources, 12).to.action).toBe('think');
    expect(at({}, 12).to.action).toBeUndefined();
  });

  it('ignores other characters and other cues', () => {
    expect(at({ cues: [{ atSec: 0, target: 'n2', action: 'do:run' }, { atSec: 0, target: 'n1', action: 'mood:sad' }] }, 1).to.action).toBeUndefined();
  });

  it('lets the latest cue win and honours its duration', () => {
    const cues = [
      { atSec: 1, target: 'n1', action: 'do:walk', durationMs: 9000 },
      { atSec: 2, target: 'n1', action: 'do:point', durationMs: 500 },
    ];
    expect(at({ cues }, 2.2).to.action).toBe('point');
    expect(at({ cues }, 4).to.action).toBeUndefined();
  });

  it('cross-fades at both ends of a cue', () => {
    const into = at(sources, 2.15);
    expect(into.from?.action).toBe('dance');
    expect(into.t).toBeCloseTo(150 / ACTION_FADE_MS, 2);
    const out = at(sources, 5.15);
    expect(out.from?.action).toBe('jump');
    expect(out.to.action).toBe('dance');
    expect(at(sources, 2.5).from).toBeUndefined();
  });

  it('gives the same answer whatever was asked before', () => {
    const first = at(sources, 2.1);
    at(sources, 17);
    expect(at(sources, 2.1)).toEqual(first);
  });

  it('parked at 0:00, shows the default on the ambient clock, or the picked scene', () => {
    const parked = resolveAction({ ...base, fallback: 'run', ambientMs: 500, cues: sources.cues });
    expect(parked.to).toEqual({ action: 'run', ms: 500, ambient: true });
    expect(resolveAction({ ...base, fallback: 'run', picked: 'point' }).to.action).toBe('point');
  });
});

describe('action cues and scene actions', () => {
  const actionIds = CHARACTER_ACTIONS.map((a) => `do:${a}`);

  it('are offered to jointed figures only', () => {
    expect(actionsFor(['actor']).map((a) => a.id)).toEqual(actionIds);
    expect(actionsFor(['character']).map((a) => a.id).filter((id) => id.startsWith('do:'))).toEqual([]);
  });

  it('leave the sim state alone, mood included', () => {
    const state = { cueMood: 'sad', balance: 5 };
    for (const c of CUE_ACTIONS) if (actionIds.includes(c.id)) expect(applyCueAction(state, c.id)).toBe(state);
  });

  it('are kept by a scene layout, and dropped with their element', () => {
    const layout = withAction(undefined, 'n1', 'walk')!;
    expect(normalizeLayout(JSON.parse(JSON.stringify(layout)))).toEqual(layout);
    expect(normalizeLayout({ actions: { n1: 'moonwalk' } })).toBeUndefined();
    expect(pruneLayout(layout, () => false, () => true)).toBeUndefined();
    expect(withAction(layout, 'n1', undefined)).toBeUndefined();
    expect(layoutAt([{ startSec: 0, endSec: 5, transitionSec: 0, layout }], 1)).toBeDefined();
  });
});
