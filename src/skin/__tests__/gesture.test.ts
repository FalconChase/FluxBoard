import { describe, expect, it } from 'vitest';
import { applyCueAction, cueGesture, isCueAction, isOneShot, cueGroup, releaseCueGroup } from '../../core/cues';
import { GESTURE_MS, STILL, gestureMotion, moodMotion } from '../moodMotion';

describe('gesture cues', () => {
  it('are one-shot actions that leave the mood alone', () => {
    expect(isCueAction('gesture:agree')).toBe(true);
    expect(isOneShot(cueGroup('gesture:disagree'))).toBe(true);
    const nodded = applyCueAction({ cueMood: 'sad' }, 'gesture:agree');
    expect(nodded.cueMood).toBe('sad');
    expect(cueGesture(nodded)).toEqual({ kind: 'agree', seq: 1 });
    expect(cueGesture(applyCueAction(nodded, 'gesture:disagree'))).toEqual({ kind: 'disagree', seq: 2 });
    expect(releaseCueGroup(nodded, 'gesture').cueGesture).toBeUndefined();
  });

  it('nod forward and shake sideways, then settle', () => {
    expect(gestureMotion('agree', GESTURE_MS)).toBe(STILL);
    expect(gestureMotion('agree', -5)).toBe(STILL);
    const nod = Math.max(...Array.from({ length: 60 }, (_, i) => gestureMotion('agree', (i / 60) * GESTURE_MS).rot));
    expect(nod).toBeGreaterThan(0.04);
    const shake = Array.from({ length: 60 }, (_, i) => gestureMotion('disagree', (i / 60) * GESTURE_MS).rot);
    expect(Math.min(...shake)).toBeLessThan(-0.03);
    expect(Math.max(...shake)).toBeGreaterThan(0.03);
  });

  it('adds to the mood motion without replacing it', () => {
    const base = moodMotion('happy', 5000, -Infinity);
    const nodding = moodMotion('happy', 5000, -Infinity, 0, false, { kind: 'agree', sinceMs: 5000 - GESTURE_MS / 4 });
    expect(nodding.dy).not.toBe(base.dy);
    expect(moodMotion('happy', 5000, -Infinity, 0, false, { kind: 'agree', sinceMs: 0 })).toEqual(base);
  });
});
