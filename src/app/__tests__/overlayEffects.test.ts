import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CALLOUT,
  DEFAULT_MEDIA_DURATIONS,
  calloutFrame,
  calloutPath,
  cleanMediaDefaults,
  clipTime,
  frameIndexAt,
  inDrawOrder,
  mediaDurationFor,
  mediaFrame,
  mediaKindOf,
  newOverlayTiming,
  onCalloutRing,
} from '../overlayEffects';
import { computeClips, hiddenWhileEditing } from '../textTiming';
import { timelineContentEndSec } from '../textTimeline';

const timed = { timing: 'timeline' as const, startTimeSec: 50, endTimeSec: 62 };

describe('circle callout', () => {
  it('draws from 0 to 100% over its draw time, then holds', () => {
    expect(calloutFrame(timed, DEFAULT_CALLOUT, 50, true).progress).toBe(0);
    expect(calloutFrame(timed, DEFAULT_CALLOUT, 50.45, true).progress).toBeCloseTo(0.5);
    expect(calloutFrame(timed, DEFAULT_CALLOUT, 51, true)).toEqual({ progress: 1, alpha: 1 });
  });

  it('fades out so as to be gone at End', () => {
    expect(calloutFrame(timed, DEFAULT_CALLOUT, 61.8, true).alpha).toBeCloseTo(0.5);
    expect(calloutFrame(timed, DEFAULT_CALLOUT, 62, true).alpha).toBe(0);
  });

  it('is shown complete while editing a paused board', () => {
    expect(calloutFrame(timed, DEFAULT_CALLOUT, 50, false)).toEqual({ progress: 1, alpha: 1 });
  });

  it('traces a longer path as it progresses, the same way every time', () => {
    const half = calloutPath(DEFAULT_CALLOUT, 'a', 0.5);
    const full = calloutPath(DEFAULT_CALLOUT, 'a', 1);
    expect(calloutPath(DEFAULT_CALLOUT, 'a', 0)).toEqual([]);
    expect(full.length).toBeGreaterThan(half.length);
    expect(calloutPath(DEFAULT_CALLOUT, 'a', 1)).toEqual(full);
  });

  it('is clicked on its ring, not in its middle', () => {
    expect(onCalloutRing({ x: DEFAULT_CALLOUT.radiusX, y: 0 }, DEFAULT_CALLOUT, 6)).toBe(true);
    expect(onCalloutRing({ x: 0, y: 0 }, DEFAULT_CALLOUT, 6)).toBe(false);
  });
});

describe('media overlays', () => {
  it('defaults to 5s for stills and 3s for GIFs and clips, editable', () => {
    expect(mediaDurationFor('image', DEFAULT_MEDIA_DURATIONS)).toBe(5);
    expect(mediaDurationFor('gif', DEFAULT_MEDIA_DURATIONS)).toBe(3);
    expect(mediaDurationFor('video', { imageSec: 5, clipSec: 8 })).toBe(8);
    expect(cleanMediaDefaults({ imageSec: 7, clipSec: -1 })).toEqual({ imageSec: 7, clipSec: 3 });
    expect(cleanMediaDefaults(null)).toEqual(DEFAULT_MEDIA_DURATIONS);
  });

  it('recognises the supported files', () => {
    expect(mediaKindOf('Chart.PNG')?.type).toBe('image');
    expect(mediaKindOf('a.b.webp')?.type).toBe('image');
    expect(mediaKindOf('party.gif')?.type).toBe('gif');
    expect(mediaKindOf('beat.webm')?.type).toBe('video');
    expect(mediaKindOf('notes.txt')).toBeUndefined();
  });

  it('fades in and out inside its window', () => {
    const s = { fadeSec: 0.5 };
    expect(mediaFrame(timed, s, 50.25, true).alpha).toBeCloseTo(0.5);
    expect(mediaFrame(timed, s, 55, true)).toEqual({ localSec: 5, alpha: 1 });
    expect(mediaFrame(timed, s, 61.75, true).alpha).toBeCloseTo(0.5);
    expect(mediaFrame(timed, s, 50, false).alpha).toBe(1);
  });

  it('picks clip positions and animation frames from the time alone', () => {
    expect(clipTime(5, 2, true)).toBeCloseTo(1);
    expect(clipTime(5, 2, false)).toBeCloseTo(1.96);
    expect(frameIndexAt([0.1, 0.1, 0.1], 0.15, true)).toBe(1);
    expect(frameIndexAt([0.1, 0.1, 0.1], 0.35, true)).toBe(0);
    expect(frameIndexAt([0.1, 0.1, 0.1], 9, false)).toBe(2);
  });

  it('is drawn under captions and rings', () => {
    expect(inDrawOrder([{ kind: 'text' as const }, { kind: 'media' as const }]).map((a) => a.kind)).toEqual(['media', 'text']);
  });

  it('is hidden off its window while editing, unless selected or ghosts are shown', () => {
    const card = { id: 'c', position: { x: 0.5, y: 0.5 }, kind: 'media' as const, anchorMode: 'screen' as const, ...timed };
    expect(hiddenWhileEditing(card, [], 10, false)).toBe(true);
    expect(hiddenWhileEditing(card, [], 55, false)).toBe(false);
    expect(hiddenWhileEditing(card, [], 10, true)).toBe(false);
    expect(hiddenWhileEditing({ ...card, anchorMode: 'board' }, [], 10, false)).toBe(true);
    expect(hiddenWhileEditing({ ...card, anchorMode: 'board' }, [], 55, false)).toBe(false);
    expect(hiddenWhileEditing(card, [], 10, false, true)).toBe(false);
  });

  it('gets a Timeline clip and counts towards the video end', () => {
    const a = { id: 'm', position: { x: 0.5, y: 0.5 }, kind: 'media' as const, ...newOverlayTiming(140, 5) };
    expect(computeClips([a], [])[0]).toMatchObject({ startSec: 140, endSec: 145 });
    expect(timelineContentEndSec([], [a], 0)).toBe(145);
  });
});
