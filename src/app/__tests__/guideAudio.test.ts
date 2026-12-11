import { describe, expect, it } from 'vitest';
import {
  appendStartSec,
  canSplit,
  clipEndSec,
  gainAt,
  gainEnvelope,
  MICRO_FADE_SEC,
  MIN_CLIP_SEC,
  movedStart,
  newClip,
  readAudioTrack,
  resolveOverlaps,
  splitClip,
  trimmedClip,
  type AudioClip,
} from '../audioClips';
import { computePeaks, GuideAudio, type GuideAudioDeps } from '../guideAudio';

const clip = (id: string, start: number, duration: number, extra: Partial<AudioClip> = {}): AudioClip => ({ ...newClip(id, 'f', start, duration), ...extra });

describe('computePeaks', () => {
  it('returns one bucket per 1/bucketsPerSec seconds, normalized to 1', () => {
    // 1 second at 100 Hz, 10 buckets/sec -> 10 samples per bucket
    const samples = new Float32Array(100);
    samples[5] = 0.25; // bucket 0
    samples[47] = -0.5; // bucket 4 (loudest)
    const peaks = computePeaks([samples], 100, 10);
    expect(peaks).toHaveLength(10);
    expect(peaks[4]).toBe(1);
    expect(peaks[0]).toBeCloseTo(0.5);
    expect(peaks[9]).toBe(0);
  });
  it('takes the loudest channel per bucket', () => {
    const left = new Float32Array(20);
    const right = new Float32Array(20);
    left[2] = 0.2;
    right[2] = 0.8;
    expect(computePeaks([left, right], 20, 2)[0]).toBe(1);
  });
  it('keeps silence at zero and handles empty input', () => {
    expect(computePeaks([new Float32Array(50)], 100, 10).every((p) => p === 0)).toBe(true);
    expect(computePeaks([], 100, 10)).toEqual([]);
    expect(computePeaks([new Float32Array(0)], 100, 10)).toEqual([]);
  });
});

describe('splitting', () => {
  const whole = clip('a', 2, 10, { sourceOffsetSec: 1, fadeInSec: 0.5, fadeOutSec: 1 });

  it('cuts at the playhead into two windows that join up', () => {
    const [left, right] = splitClip(whole, 6, 'b')!;
    expect(left).toMatchObject({ id: 'a', startTimeSec: 2, sourceOffsetSec: 1, durationSec: 4, fadeInSec: 0.5, fadeOutSec: 0 });
    expect(right).toMatchObject({ id: 'b', assetId: 'f', startTimeSec: 6, sourceOffsetSec: 5, durationSec: 6, fadeInSec: 0, fadeOutSec: 1 });
    expect(whole.durationSec).toBe(10);
  });
  it('refuses a cut outside the clip or leaving a sliver', () => {
    for (const at of [1, 2, 2 + MIN_CLIP_SEC / 2, 12, 13]) expect(splitClip(whole, at, 'b')).toBeNull();
    expect(canSplit(whole, 2 + MIN_CLIP_SEC)).toBe(true);
  });
});

describe('edge trimming', () => {
  const line = [clip('a', 0, 4), clip('b', 6, 4, { sourceOffsetSec: 2 }), clip('c', 12, 2)];

  it('moves the left edge without moving the sound', () => {
    expect(trimmedClip(line, 'b', 'start', 7, 20)).toMatchObject({ startTimeSec: 7, sourceOffsetSec: 3, durationSec: 3 });
    expect(trimmedClip(line, 'b', 'start', 5, 20)).toMatchObject({ startTimeSec: 5, sourceOffsetSec: 1, durationSec: 5 });
  });
  it('stops at the start of the file, the clip before and a minimum length', () => {
    expect(trimmedClip(line, 'b', 'start', 0, 20)).toMatchObject({ startTimeSec: 4, sourceOffsetSec: 0, durationSec: 6 });
    expect(trimmedClip([clip('x', 5, 4, { sourceOffsetSec: 1 })], 'x', 'start', 0, 20)).toMatchObject({ startTimeSec: 4, sourceOffsetSec: 0 });
    expect(trimmedClip(line, 'b', 'start', 99, 20)!.durationSec).toBeCloseTo(MIN_CLIP_SEC);
  });
  it('stops the right edge at the next clip and at the end of the file', () => {
    expect(trimmedClip(line, 'b', 'end', 8, 20)!.durationSec).toBe(2);
    expect(trimmedClip(line, 'b', 'end', 99, 20)!.durationSec).toBe(6);
    expect(trimmedClip(line, 'c', 'end', 99, 5)!.durationSec).toBe(5);
    expect(trimmedClip(line, 'b', 'end', 0, 20)!.durationSec).toBeCloseTo(MIN_CLIP_SEC);
  });
  it('shrinks fades that no longer fit', () => {
    const faded = [clip('a', 0, 4, { fadeInSec: 2, fadeOutSec: 2 })];
    expect(trimmedClip(faded, 'a', 'end', 3, 4)).toMatchObject({ fadeInSec: 2, fadeOutSec: 1 });
  });
});

describe('dragging a clip', () => {
  const line = [clip('a', 0, 4), clip('b', 6, 2), clip('c', 12, 2)];
  const snap = { targets: [0, 4, 12, 9.5], thresholdSec: 0.175 };

  it('keeps it between its neighbours', () => {
    expect(movedStart(line, 'b', 7)).toBe(7);
    expect(movedStart(line, 'b', 1)).toBe(4);
    expect(movedStart(line, 'b', 30)).toBe(10);
    expect(movedStart(line, 'a', -3)).toBe(0);
  });
  it('snaps either edge to a nearby point, and not without snapping (Alt)', () => {
    expect(movedStart(line, 'b', 4.1, snap)).toBe(4);
    expect(movedStart(line, 'b', 7.4, snap)).toBe(7.5);
    expect(movedStart(line, 'b', 4.1)).toBe(4.1);
    expect(movedStart(line, 'b', 5, snap)).toBe(5);
  });
  it('snaps a trimmed edge the same way', () => {
    expect(trimmedClip(line, 'b', 'end', 9.4, 20, snap)!.durationSec).toBeCloseTo(3.5);
  });
  it('appends and never overlaps', () => {
    expect(appendStartSec(line)).toBe(14);
    const clips = [clip('y', 8, 4), clip('x', 0, 10)];
    resolveOverlaps(clips);
    expect(clips.map((c) => [c.id, c.startTimeSec])).toEqual([['x', 0], ['y', 10]]);
  });
});

describe('volume line', () => {
  it('fades every edge over a few milliseconds, so cuts never click', () => {
    const c = { durationSec: 2 };
    expect(MICRO_FADE_SEC).toBeGreaterThanOrEqual(0.005);
    expect(MICRO_FADE_SEC).toBeLessThanOrEqual(0.015);
    expect(gainAt(c, 0)).toBe(0);
    expect(gainAt(c, MICRO_FADE_SEC)).toBe(1);
    expect(gainAt(c, 2)).toBe(0);
    expect(gainEnvelope(c, 0).map((p) => p.value)).toEqual([0, 1, 1, 0]);
  });
  it('follows user fades and gain, also when joined part way', () => {
    const c = { durationSec: 10, fadeInSec: 2, fadeOutSec: 4, gain: 0.5 };
    expect(gainAt(c, 1)).toBeCloseTo(0.25);
    expect(gainAt(c, 8)).toBeCloseTo(0.25);
    const joined = gainEnvelope(c, 1);
    expect(joined[0]).toEqual({ atSec: 0, value: 0 });
    expect(joined[1]!.atSec).toBeCloseTo(MICRO_FADE_SEC);
    expect(joined.at(-1)).toEqual({ atSec: 9, value: 0 });
  });
});

describe('opening saved audio', () => {
  it('turns a single-file project into one whole clip at 0:00', () => {
    const track = readAudioTrack({ guideAudio: { name: 'v.mp3', path: 'C:/v.mp3' } });
    expect(track.audioAssets).toEqual([{ id: 'aa-1', name: 'v.mp3', path: 'C:/v.mp3' }]);
    expect(track.audioClips).toEqual([newClip('ac-1', 'aa-1', 0, 0)]);
  });
  it('keeps earlier blocks where they were, playing the whole file', () => {
    const track = readAudioTrack({ guideClips: [{ name: 'a', path: 'C:/a.mp3', startSec: 3, durationSec: 146.99 }] });
    expect(track.audioClips[0]).toMatchObject({ startTimeSec: 3, sourceOffsetSec: 0, durationSec: 146.99, gain: 1 });
    expect(track.audioAssets[0]!.durationSec).toBe(146.99);
  });
  it('reads clips back and drops ones whose file entry is gone', () => {
    const saved = { audioAssets: [{ id: 'f', name: 'f' }], audioClips: [clip('a', 1, 2), clip('b', 4, 1, { assetId: 'nope' })] };
    expect(readAudioTrack(saved).audioClips).toEqual([clip('a', 1, 2)]);
    expect(readAudioTrack({}).audioClips).toEqual([]);
  });
});

const FILE_SEC = 10;
const deps = (): GuideAudioDeps => ({
  decode: async () => ({ buffer: { duration: FILE_SEC } as AudioBuffer, objectUrl: 'blob:f', peaks: [1] }),
  readFile: async (path) => {
    if (path.includes('gone')) throw new Error('missing');
    return new Uint8Array(1);
  },
  createContext: () => {
    throw new Error('no playback here');
  },
});

describe('the audio line', () => {
  it('migrates, edits and saves without changing the file entry', async () => {
    const audio = new GuideAudio(deps());
    await audio.restore({ guideAudio: { name: 'v.mp3', path: 'C:/v.mp3' } });
    const [whole] = audio.getClips();
    expect(whole).toMatchObject({ startTimeSec: 0, sourceOffsetSec: 0, durationSec: FILE_SEC, status: 'ready' });
    const rightId = audio.splitClip(whole!.id, 4)!;
    audio.moveClip(rightId, 6);
    audio.trimClip(rightId, 'end', 10);
    const saved = audio.getSaveInfo()!;
    expect(saved.audioAssets).toEqual([{ id: 'aa-1', name: 'v.mp3', path: 'C:/v.mp3', durationSec: FILE_SEC }]);
    expect(saved.audioClips.map((c) => [c.startTimeSec, c.sourceOffsetSec, c.durationSec])).toEqual([[0, 0, 4], [6, 4, 4]]);

    const again = new GuideAudio(deps());
    await again.restore(JSON.parse(JSON.stringify(saved)));
    expect(again.getSaveInfo()).toEqual(saved);
    expect(again.getExportSources()).toMatchObject({ endSec: 10, missing: 0 });
    expect(again.getExportSources().sources[1]).toMatchObject({ url: 'blob:f', startSec: 6, sourceOffsetSec: 4, durationSec: 4 });
  });

  it('brings back a deleted or split clip on Undo', async () => {
    const audio = new GuideAudio(deps());
    await audio.addClip('v.wav', new Uint8Array(1));
    const before = audio.getEdit();
    const id = audio.getClips()[0]!.id;
    audio.splitClip(id, 5);
    audio.removeClip(id);
    expect(audio.getClips()).toHaveLength(1);
    audio.applyEdit(before);
    expect(audio.getEdit()).toEqual(before);
    audio.removeClip(id);
    expect([audio.getEdit(), audio.getSaveInfo()]).toEqual([undefined, undefined]);
    audio.applyEdit(before);
    expect(audio.getClips()[0]!.status).toBe('ready');
  });

  it('has the clips at once, and keeps a missing file as not found', async () => {
    const audio = new GuideAudio(deps());
    const loading = audio.restore({ guideClips: [{ name: 'g', path: 'C:/gone.mp3', startSec: 2, durationSec: 3 }] });
    expect(audio.getClips()[0]).toMatchObject({ startTimeSec: 2, durationSec: 3, status: 'loading' });
    await loading;
    expect(audio.getClips()[0]!.status).toBe('missing');
    expect(audio.getExportSources()).toMatchObject({ sources: [], missing: 1 });
    expect(clipEndSec(audio.getClips()[0]!)).toBe(5);
    await audio.relinkClip(audio.getClips()[0]!.id, 'new.mp3', new Uint8Array(1));
    expect(audio.getClips()[0]).toMatchObject({ status: 'ready', durationSec: FILE_SEC });
  });

  it('fills the length of a first-version save into earlier Undo steps', async () => {
    const audio = new GuideAudio(deps());
    const loading = audio.restore({ guideAudio: { name: 'v', path: 'C:/v.mp3' } });
    const early = audio.getEdit();
    await loading;
    expect(audio.resolveEdit(early)).toEqual(audio.getEdit());
  });
});
