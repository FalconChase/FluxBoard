import { describe, expect, it } from 'vitest';
import { SCENE_SOUND_OPTIONS, transitionDurationSec, transitionSamples } from '../../skin/sfx';
import { timingMode, type Annotation } from '../annotationLayer';
import { transitionTimes, type CameraScene } from '../cameraScenes';
import { FRAME_ANIM_KINDS, SLIDE_EM, TEXT_ANIM_VISIBLE, textAnimStateAt } from '../textAnimation';
import { annotationDisplay, annotationWindows } from '../textTiming';
import { computeTextBlocks, timelineContentEndSec } from '../textTimeline';

const scenes = [
  { id: 'a', startSec: 0, endSec: 4 },
  { id: 'b', startSec: 4, endSec: 9 },
  { id: 'c', startSec: 9, endSec: 12 },
];
const frame = (extra: Partial<Annotation>): Annotation => ({ id: 'f', kind: 'frame', position: { x: 0, y: 0 }, ...extra });
const at = (a: Annotation, sec: number) => annotationDisplay(a, scenes, sec, true);

describe('frame entrance and exit', () => {
  const timed = { timing: 'timeline' as const, startTimeSec: 2, endTimeSec: 6, animDurationMs: 1000, animExit: 'animate' as const };

  it('just appears when no animation was picked', () => {
    expect(at(frame({ startTimeSec: 2, endTimeSec: 6 }), 2)!.anim).toBe(TEXT_ANIM_VISIBLE);
  });

  it('slides in from the chosen side and leaves by it', () => {
    const a = frame({ ...timed, animIn: 'slide', animDir: 'left' });
    expect(at(a, 2)!.anim).toMatchObject({ dxEm: -SLIDE_EM, dyEm: 0, alpha: 0 });
    expect(at(a, 4)!.anim).toBe(TEXT_ANIM_VISIBLE);
    expect(at(a, 5.5)!.anim.dxEm).toBeLessThan(0);
  });

  it('moves along one axis for each of the four sides', () => {
    expect(textAnimStateAt('slide', 0, 'right')).toMatchObject({ dxEm: SLIDE_EM, dyEm: 0 });
    expect(textAnimStateAt('slide', 0, 'top')).toMatchObject({ dxEm: 0, dyEm: -SLIDE_EM });
    expect(textAnimStateAt('slide', 0)).toMatchObject({ dxEm: 0, dyEm: SLIDE_EM });
  });

  it('zooms up from small and pops past full size', () => {
    expect(textAnimStateAt('zoom', 0).scale).toBeCloseTo(0.2);
    expect(textAnimStateAt('zoom', 1).scale).toBe(1);
    expect(textAnimStateAt('pop', 0.7).scale).toBeGreaterThan(1);
  });

  it('offers no typewriter, which needs letters', () => {
    expect(FRAME_ANIM_KINDS.map((k) => k.id)).toEqual(['none', 'fade', 'slide', 'pop', 'zoom']);
  });
});

describe('frame following camera scenes', () => {
  const linked = frame({ sceneIds: ['b'], animIn: 'pop', animExit: 'animate', animDurationMs: 1000 });

  it('counts as timed without start or end times', () => {
    expect(timingMode(linked)).toBe('timeline');
    expect(annotationWindows(linked, scenes)).toMatchObject([{ startSec: 4, endSec: 10 }]);
  });

  it('pops in as its scene starts and leaves after it', () => {
    expect(at(linked, 3.9)).toBeNull();
    expect(at(linked, 4.5)!.anim.scale).toBeGreaterThan(0.5);
    expect(at(linked, 6)!.anim).toEqual(TEXT_ANIM_VISIBLE);
    expect(at(linked, 9.9)!.anim.scale).toBeLessThan(1);
    expect(at(linked, 10.1)).toBeNull();
  });

  it('is on the Timeline like a following text', () => {
    expect(computeTextBlocks([linked], scenes)).toMatchObject([{ annotationId: 'f', label: 'Frame', kind: 'pop', startSec: 4 }]);
    expect(timelineContentEndSec([], [linked], 0)).toBe(0);
  });
});

const scene = (id: string, extra: Partial<CameraScene> = {}): CameraScene => ({ id, name: id, x: 0, y: 0, zoom: 1, transitionKind: 'instant', transitionSpeed: 'normal', delayMs: 2000, ...extra });

describe('transition sounds', () => {
  it('sound at every scene after the first, instant cuts included', () => {
    expect(transitionTimes([scene('a'), scene('b'), scene('c', { transitionKind: 'smooth' })])).toEqual([2, 4]);
    expect(transitionTimes([scene('a')])).toEqual([]);
  });

  it('leave out muted scenes and play once for scenes starting together', () => {
    expect(transitionTimes([scene('a'), scene('b', { muteTransition: true }), scene('c')])).toEqual([4]);
    expect(transitionTimes([scene('a'), scene('b', { delayMs: 0 }), scene('c')])).toEqual([2]);
  });

  it('are made in code, the same every time, inside full scale', () => {
    for (const { id } of SCENE_SOUND_OPTIONS) {
      if (id === 'off') continue;
      const samples = transitionSamples(id, 8000);
      expect(samples.length).toBe(Math.round(transitionDurationSec(id) * 8000));
      expect(transitionSamples(id, 8000)).toBe(samples);
      const top = samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      expect(top).toBeGreaterThan(0.1);
      expect(top).toBeLessThan(0.3);
    }
  });
});
