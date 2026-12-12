import { describe, expect, it, vi } from 'vitest';
import { CHARACTER_ACTIONS, type ActionState } from '../../core/actions';
import { MOODS } from '../../core/nodes/mood';
import { CustomIconLibrary } from '../customIconLibrary';
import { GROUND, actionRig, expressing, joints } from '../peopleRig';
import { CharacterDirector, type CharacterSources, type MoodClock } from '../reactiveCharacter';

const times = Array.from({ length: 60 }, (_, i) => i * 47);
const lowest = (rig: ReturnType<typeof actionRig>): number => {
  const at = joints(rig);
  return Math.max(at.legBack[2][1], at.legFront[2][1]);
};

describe('the eight actions', () => {
  it('are pure, finite and all different', () => {
    for (const action of CHARACTER_ACTIONS) {
      for (const ms of times) {
        const rig = actionRig(action, ms);
        expect(actionRig(action, ms)).toEqual(rig);
        expect(JSON.stringify(joints(rig))).not.toContain('null');
      }
    }
    expect(new Set(CHARACTER_ACTIONS.map((a) => JSON.stringify(joints(actionRig(a, 430))))).size).toBe(CHARACTER_ACTIONS.length);
  });

  it('keep feet on or above the ground; run and jump leave it', () => {
    for (const action of ['walk', 'run', 'jump', 'dance', 'celebrate'] as const) {
      for (const ms of times) expect(lowest(actionRig(action, ms))).toBeLessThan(GROUND + 1);
    }
    for (const action of ['run', 'jump'] as const) expect(Math.min(...times.map((ms) => lowest(actionRig(action, ms))))).toBeLessThan(GROUND - 5);
  });

  it('squash and stretch only slightly', () => {
    for (const action of CHARACTER_ACTIONS) for (const ms of times) expect(Math.abs(actionRig(action, ms).squash ?? 0)).toBeLessThanOrEqual(0.0301);
  });

  it('keep their limbs whatever the mood', () => {
    for (const mood of MOODS) {
      const rig = actionRig('point', 900);
      const felt = expressing(rig, mood);
      expect([felt.armFront, felt.armBack, felt.legFront, felt.legBack]).toEqual([rig.armFront, rig.armBack, rig.legFront, rig.legBack]);
    }
  });
});

describe('a character acting', () => {
  // The director preloads mood pictures; there is no DOM here.
  vi.stubGlobal('Image', class { src = ''; });
  const src: CharacterSources = { getNode: () => undefined, getState: () => undefined, getInputEdges: () => [], getOutputEdges: () => [], getEdge: () => undefined };
  const clock = (ms: number): MoodClock => ({ tick: 0, nowMs: ms, phaseMs: ms, running: true });
  const acting = (action: 'walk' | 'celebrate'): ActionState => ({ to: { action, ms: 500, ambient: false }, t: 1 });
  const director = () => new CharacterDirector(new CustomIconLibrary());

  it('keeps the action’s arms when happy, and opens the badge for full-body ones', () => {
    const frame = director().frame('a:1', 'builtin-picto-stand', { mood: 'happy' }, undefined, src, clock(1000), undefined, undefined, acting('walk'));
    expect(frame.person!.rig.armFront).toEqual(actionRig('walk', 500).armFront);
    expect(frame.full).toBe(1);
    expect(director().frame('a:1', 'builtin-line-sit', {}, undefined, src, clock(1000), undefined, undefined, acting('celebrate')).full).toBe(0);
    expect(director().frame('a:1', 'builtin-line-sit', { fullBody: true }, undefined, src, clock(1000)).full).toBe(1);
  });

  it('faces left when asked', () => {
    expect(director().frame('a:1', 'builtin-picto-stand', { facing: 'left' }, undefined, src, clock(0)).person!.flip).toBe(true);
  });

  it('plays its very first gesture', () => {
    const d = director();
    const at = (ms: number, gesture?: { kind: 'agree'; seq: number }) => d.frame('a:1', 'builtin-picto-stand', { motion: false }, undefined, src, clock(ms), undefined, gesture).motion;
    at(0);
    at(1000, { kind: 'agree', seq: 1 });
    expect(at(1300, { kind: 'agree', seq: 1 })).not.toEqual(at(0 + 5000, { kind: 'agree', seq: 1 }));
  });

  it('draws the same frame after a reset, whatever came before', () => {
    const d = director();
    const shot = () => {
      d.reset();
      return [0, 400, 800].map((ms) => d.frame('n:1', 'builtin-picto-stand', {}, undefined, src, clock(ms), undefined, undefined, acting('walk')));
    };
    const first = shot();
    d.frame('n:1', 'builtin-picto-stand', { mood: 'sad' }, undefined, src, clock(9000));
    expect(shot()).toEqual(first);
  });
});
