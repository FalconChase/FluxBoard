import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUDIO_TAIL_SEC, createExportAudio, draggedEndSec, planAudio, recordingEnd } from '../exportAudio';
import { OverlayClock } from '../overlayClock';
import { DEFAULT_EXPORT_SETTINGS, estimateSizeMb, h264Level, recorderCandidates, takeFrame } from '../videoExport';

const blocks = [
  { startSec: 0, durationSec: 4 },
  { startSec: 6, durationSec: 2 },
];

describe('planAudio', () => {
  const when = (from: number, list: Parameters<typeof planAudio>[0] = blocks) =>
    planAudio(list, from).map(({ index, delaySec, offsetSec, durationSec }) => ({ index, delaySec, offsetSec, durationSec }));
  it('schedules every block from the start of the timeline', () => {
    expect(when(0)).toEqual([
      { index: 0, delaySec: 0, offsetSec: 0, durationSec: 4 },
      { index: 1, delaySec: 6, offsetSec: 0, durationSec: 2 },
    ]);
  });
  it('starts mid-file and drops finished blocks', () => {
    expect(when(1)[0]).toEqual({ index: 0, delaySec: 0, offsetSec: 1, durationSec: 3 });
    expect(when(7)).toEqual([{ index: 1, delaySec: 0, offsetSec: 1, durationSec: 1 }]);
    expect(when(8)).toEqual([]);
  });
  it('plays only the part of the file each clip is a window onto', () => {
    const cut = [
      { startSec: 0, sourceOffsetSec: 0, durationSec: 4 },
      { startSec: 5, sourceOffsetSec: 4, durationSec: 3 },
    ];
    expect(when(0, cut)[1]).toEqual({ index: 1, delaySec: 5, offsetSec: 4, durationSec: 3 });
    expect(when(6, cut)).toEqual([{ index: 1, delaySec: 0, offsetSec: 5, durationSec: 2 }]);
    for (const piece of planAudio(cut, 0)) expect([piece.envelope[0]!.value, piece.envelope.at(-1)!.value]).toEqual([0, 0]);
  });
});

describe('recordingEnd', () => {
  it('waits for whichever finishes last', () => {
    expect(recordingEnd(10, 0, undefined)).toEqual({ endSec: 10, reason: 'content' });
    expect(recordingEnd(10, 12, undefined)).toEqual({ endSec: 12 + AUDIO_TAIL_SEC, reason: 'audio' });
    expect(recordingEnd(20, 12, undefined)).toEqual({ endSec: 20, reason: 'content' });
    expect(recordingEnd(0, 3, undefined).reason).toBe('audio');
  });
  it('lets a typed end win', () => {
    expect(recordingEnd(10, 12, 5)).toEqual({ endSec: 5, reason: 'set' });
    expect(recordingEnd(10, 0, 0)).toEqual({ endSec: 10, reason: 'content' });
  });
});

describe('dragged end marker', () => {
  it('moves in tenths and never reaches 0, which would mean auto', () => {
    expect(draggedEndSec(25.8, 1.234)).toBe(27);
    expect(draggedEndSec(6.5, -0.76)).toBe(5.7);
    expect(draggedEndSec(3, -10)).toBe(0.1);
  });
});

describe('recorder types', () => {
  it('keeps the silent list unchanged and asks for sound only with audio', () => {
    expect(recorderCandidates(false).some((m) => /mp4a|opus/.test(m))).toBe(false);
    expect(recorderCandidates(true)[0]).toContain('mp4a.40.2');
    expect(recorderCandidates(true)).toContain('video/webm;codecs=vp9,opus');
  });
});

describe('export settings', () => {
  it('defaults to High at 60fps', () => {
    expect(DEFAULT_EXPORT_SETTINGS).toEqual({ quality: 'high', fps: 60 });
  });
  it('estimates the size from both bitrates', () => {
    expect(estimateSizeMb(18_000_000, 192_000, 10.5)).toBeCloseTo(22.77, 2);
    expect(estimateSizeMb(8_000_000, 0, 0)).toBe(0);
  });
  it('asks for an H.264 level that allows the size, rate and bitrate', () => {
    expect(h264Level(1080, 1920, 30, 18_000_000)).toBe('28');
    expect(h264Level(1080, 1920, 30, 35_000_000)).toBe('29');
    expect(h264Level(1920, 1080, 60, 18_000_000)).toBe('2A');
    expect(h264Level(2560, 1440, 60, 18_000_000)).toBe('33');
    expect(recorderCandidates(false, '2A')[0]).toBe('video/mp4;codecs=avc1.64002A');
  });
  it.each([
    [60, 30],
    [60, 60],
    [75, 60],
    [144, 30],
    [144, 60],
  ])('paces a %iHz screen to %i fps', (hz, fps) => {
    let due = -Infinity;
    let taken = 0;
    for (let i = 0; i < hz * 10; i++) {
      const next = takeFrame((i * 1000) / hz, due, 1000 / fps);
      if (next === null) continue;
      due = next;
      taken++;
    }
    expect(taken / 10).toBeCloseTo(fps, 0);
  });
});

describe('delayed clock start', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['performance'] }));
  afterEach(() => vi.useRealTimers());
  it('holds the position for the lead-in, then runs', () => {
    const clock = new OverlayClock();
    clock.play(200);
    expect([clock.isPlaying(), clock.isRolling(), clock.getElapsedMs()]).toEqual([true, false, 0]);
    vi.advanceTimersByTime(500);
    expect(clock.isRolling()).toBe(true);
    expect(clock.getElapsedMs()).toBeCloseTo(300);
  });
});

function fakeContext() {
  const starts: { at: number; offset: number }[] = [];
  const lengths: number[] = [];
  const ramps: [number, number][] = [];
  let decodes = 0;
  const state = { time: 10, stopped: 0, closed: false, trackStopped: false, hushing: false };
  const ctx = {
    get currentTime() {
      return state.time;
    },
    decodeAudioData: async () => {
      decodes++;
      return { duration: 4 };
    },
    createGain: () => ({
      gain: {
        setValueAtTime: (v: number, t: number) => ramps.push([t, v]),
        linearRampToValueAtTime: (v: number, t: number) => ramps.push([t, v]),
      },
      connect: () => {},
      disconnect: () => {},
    }),
    resume: async () => {},
    close: async () => {
      state.closed = true;
    },
    createMediaStreamDestination: () => ({
      stream: { getAudioTracks: () => [{ stop: () => (state.trackStopped = true) }] },
      disconnect: () => {},
    }),
    createConstantSource: () => ({
      offset: { value: 1 },
      connect: () => {},
      disconnect: () => {},
      start: () => (state.hushing = true),
      stop: () => (state.hushing = false),
    }),
    createBufferSource: () => ({
      buffer: null,
      connect: () => {},
      disconnect: () => {},
      start: (at: number, offset: number, duration: number) => {
        starts.push({ at, offset });
        lengths.push(duration);
      },
      stop: () => state.stopped++,
    }),
  };
  return { ctx: ctx as unknown as AudioContext, starts, lengths, ramps, decodes: () => decodes, state };
}

describe('export audio', () => {
  beforeEach(() => vi.stubGlobal('fetch', async () => ({ arrayBuffer: async () => new ArrayBuffer(1) })));
  afterEach(() => vi.unstubAllGlobals());
  const make = async () => {
    const fake = fakeContext();
    const audio = await createExportAudio([{ url: 'blob:a', startSec: 0 }], () => fake.ctx);
    return { audio, ...fake };
  };

  it('starts t = 0 exactly the lead ahead and leaves it alone while in step', async () => {
    const { audio, starts, state } = await make();
    audio.startAt(0, 0.2);
    audio.follow(true, 0);
    state.time = 11.2;
    audio.follow(true, 1.02);
    expect(starts).toEqual([{ at: 10.2, offset: 0 }]);
  });
  it('follows pause, resume and seeks', async () => {
    const { audio, starts, state } = await make();
    audio.follow(true, 1);
    audio.follow(false, 1);
    expect(state.stopped).toBe(1);
    audio.follow(true, 1);
    audio.follow(true, 3);
    expect(starts.map((s) => s.offset)).toEqual([1, 1, 3]);
  });
  it('keeps samples flowing while nothing plays', async () => {
    const { audio, state } = await make();
    audio.follow(false, 0);
    expect(state.hushing).toBe(true);
    audio.dispose();
    expect(state.hushing).toBe(false);
  });
  it('mixes split clips of one file, decoded once, with fades at the cut', async () => {
    const fake = fakeContext();
    const audio = await createExportAudio(
      [
        { url: 'blob:a', startSec: 0, sourceOffsetSec: 0, durationSec: 1 },
        { url: 'blob:a', startSec: 2, sourceOffsetSec: 3, durationSec: 5 },
      ],
      () => fake.ctx,
    );
    audio.startAt(0, 0);
    expect(fake.decodes()).toBe(1);
    expect(fake.starts).toEqual([{ at: 10, offset: 0 }, { at: 12, offset: 3 }]);
    // The second clip asks for more than the 4s file holds.
    expect(fake.lengths).toEqual([1, 1]);
    expect(fake.ramps[0]).toEqual([10, 0]);
    expect(fake.ramps.at(-1)).toEqual([13, 0]);
  });
  it('releases the graph once', async () => {
    const { audio, state, starts } = await make();
    audio.startAt(0, 0);
    audio.dispose();
    audio.dispose();
    audio.follow(true, 0);
    expect([state.stopped, state.closed, state.trackStopped, starts.length]).toEqual([1, true, true, 1]);
  });
});
