import { describe, expect, it } from 'vitest';
import { timingMode, type Annotation } from '../annotationLayer';
import { annotationDisplay, annotationWindows, computeClips, dragClip, newTextTiming } from '../textTiming';
import { timelineContentEndSec } from '../textTimeline';
import { TEXT_ANIM_VISIBLE } from '../textAnimation';

const scenes = [
  { id: 'a', startSec: 0, endSec: 4 },
  { id: 'b', startSec: 4, endSec: 9 },
  { id: 'c', startSec: 9, endSec: 12 },
];
const t = (extra: Partial<Annotation>): Annotation => ({ id: 'x', kind: 'text', position: { x: 0, y: 0 }, label: 'Hi', ...extra });
const at = (a: Annotation, sec: number, live = true) => annotationDisplay(a, scenes, sec, live);

describe('timing mode', () => {
  it('infers it for boards saved without the field', () => {
    expect(timingMode(t({}))).toBe('always');
    expect(timingMode(t({ startTimeSec: 2 }))).toBe('timeline');
    expect(timingMode(t({ endTimeSec: 2 }))).toBe('timeline');
    expect(timingMode(t({ sceneIds: ['a'] }))).toBe('timeline');
  });
  it('Always on Board ignores any kept times and scenes', () => {
    const a = t({ timing: 'always', startTimeSec: 2, endTimeSec: 3, sceneIds: ['b'] });
    expect(at(a, 100)).toEqual({ dimmed: false, anim: TEXT_ANIM_VISIBLE });
    expect(computeClips([a], scenes)).toEqual([]);
    expect(timelineContentEndSec([], [a], 0)).toBe(0);
  });
  it('new text is a 3 second clip from the playhead', () => {
    expect(newTextTiming(2.04)).toMatchObject({ timing: 'timeline', startTimeSec: 2, endTimeSec: 5, animIn: 'fade', animExit: 'animate' });
  });
});

describe('timed window', () => {
  const clip = t({ timing: 'timeline', startTimeSec: 2, endTimeSec: 5, animIn: 'fade', animExit: 'animate', animDurationMs: 1000 });
  it('is hidden outside it when live and faint when editing', () => {
    expect(at(clip, 1.9)).toBeNull();
    expect(at(clip, 5.1)).toBeNull();
    expect(at(clip, 1, false)).toEqual({ dimmed: true, anim: TEXT_ANIM_VISIBLE });
  });
  it('animates in from Start and out by End', () => {
    expect(at(clip, 2)!.anim.alpha).toBe(0);
    expect(at(clip, 2.5)!.anim.alpha).toBeGreaterThan(0.5);
    expect(at(clip, 3.5)!.anim).toBe(TEXT_ANIM_VISIBLE);
    expect(at(clip, 4.5)!.anim.alpha).toBeLessThan(1);
    expect(at(clip, 5)!.anim.alpha).toBe(0);
  });
  it('shows without animation while editing paused', () => {
    expect(at(clip, 2, false)!.anim).toBe(TEXT_ANIM_VISIBLE);
  });
  it('older captions without an animation just appear and disappear', () => {
    const old = t({ startTimeSec: 2, endTimeSec: 5 });
    expect(at(old, 2)!.anim).toBe(TEXT_ANIM_VISIBLE);
    expect(at(old, 5)!.anim).toBe(TEXT_ANIM_VISIBLE);
    expect(at(old, 5.1)).toBeNull();
  });
});

describe('scene-following window', () => {
  it('covers one run of consecutive scenes without restarting', () => {
    const a = t({ sceneIds: ['a', 'b'], animExit: 'cut', animDurationMs: 1000 });
    expect(annotationWindows(a, scenes)).toMatchObject([{ startSec: 0, endSec: 9 }]);
    expect(at(a, 4.1)!.anim.alpha).toBe(1);
    expect(at(a, 9.5)).toBeNull();
  });
  it('starts over after a gap, after its delay', () => {
    const a = t({ sceneIds: ['a', 'c'], animDelayMs: 500, animDurationMs: 1000 });
    expect(annotationWindows(a, scenes)).toMatchObject([
      { startSec: 0.5, endSec: 9 },
      { startSec: 9.5, endSec: Infinity },
    ]);
    expect(at(a, 6)!.anim.alpha).toBe(1); // "stay visible" holds between runs
    expect(at(a, 9.2)).toBeNull();
    expect(at(a, 9.6)!.anim.alpha).toBeLessThan(1);
    expect(at(a, 30)!.anim.alpha).toBe(1);
  });
  it('animates out after its scenes end', () => {
    const a = t({ sceneIds: ['a'], animExit: 'animate', animDurationMs: 1000 });
    expect(at(a, 4.5)!.anim.alpha).toBeGreaterThan(0);
    expect(at(a, 4.5)!.anim.alpha).toBeLessThan(1);
    expect(at(a, 5.1)).toBeNull();
  });
  it('stays after the final scene', () => {
    expect(at(t({ sceneIds: ['c'], animExit: 'cut' }), 20)).not.toBeNull();
  });
  it('is on the board if its scenes were deleted', () => {
    expect(annotationWindows(t({ sceneIds: ['gone'] }), scenes)).toBeNull();
  });
  it('still honours a time frame saved alongside scenes', () => {
    expect(annotationWindows(t({ sceneIds: ['a'], startTimeSec: 1, endTimeSec: 3 }), scenes)).toMatchObject([{ startSec: 1, endSec: 3 }]);
  });
});

describe('timeline clips', () => {
  it('lists timed items only and stacks overlaps', () => {
    const clips = computeClips(
      [
        t({ id: 'p', startTimeSec: 0, endTimeSec: 3 }),
        t({ id: 'q', startTimeSec: 1, endTimeSec: 2, anchorMode: 'screen' }),
        t({ id: 'r', startTimeSec: 3, endTimeSec: 4 }),
        t({ id: 's' }),
      ],
      scenes,
    );
    expect(clips.map((c) => [c.annotationId, c.lane, c.onScreen])).toEqual([
      ['p', 0, false],
      ['q', 1, true],
      ['r', 0, false],
    ]);
  });
  it('moves a clip, snapping whichever edge is close', () => {
    expect(dragClip({ start: 1, end: 3 }, 'move', 0.9, [4], 0.25)).toEqual({ startTimeSec: 2, endTimeSec: 4 });
    expect(dragClip({ start: 1, end: 3 }, 'move', -5, [], 0.25)).toEqual({ startTimeSec: 0, endTimeSec: 2 });
    expect(dragClip({ start: 1, end: undefined }, 'move', 1, [], 0.25)).toEqual({ startTimeSec: 2, endTimeSec: undefined });
  });
  it('resizes either edge without crossing the other', () => {
    expect(dragClip({ start: 1, end: 3 }, 'start', 5, [], 0.25)).toEqual({ startTimeSec: 2.8, endTimeSec: 3 });
    expect(dragClip({ start: 1, end: 3 }, 'end', -5, [], 0.25)).toEqual({ startTimeSec: 1, endTimeSec: 1.2 });
    expect(dragClip({ start: 1, end: 3 }, 'end', 0.9, [4], 0.25)).toEqual({ startTimeSec: 1, endTimeSec: 4 });
  });
});
