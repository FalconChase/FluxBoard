/**
 * Guide audio for video export. Builds a private Web Audio graph that feeds
 * the recorder only: the blocks are decoded again into buffers and scheduled
 * on that graph's sample clock, so the editor's own <audio> elements (what
 * you hear while scrubbing or playing) are never rerouted or touched.
 */
import { gainEnvelope, type GainPoint } from './audioClips';

/** One clip to be heard: where it sits on the Timeline and which part of its
 * file it plays. Without an offset or length it is the whole file. */
export interface PlayBlock {
  startSec: number;
  sourceOffsetSec?: number;
  durationSec: number;
  fadeInSec?: number;
  fadeOutSec?: number;
  gain?: number;
}

export interface LoadedBlock extends PlayBlock {
  buffer: AudioBuffer;
}

export interface ExportAudioSource extends Omit<PlayBlock, 'durationSec'> {
  /** Object URL of the loaded file. */
  url: string;
  durationSec?: number;
}

export interface ScheduledPiece {
  index: number;
  /** Seconds from now until it starts. */
  delaySec: number;
  /** Seconds into the file it starts from. */
  offsetSec: number;
  /** How long it sounds. */
  durationSec: number;
  /** Its volume line, from the moment it starts. */
  envelope: GainPoint[];
}

/** Which clips still have something to play from timeline position
 * `fromSec`, and when, which part of the file and how loud each one is. */
export function planAudio(blocks: readonly PlayBlock[], fromSec: number): ScheduledPiece[] {
  return blocks.flatMap((b, index) => {
    if (b.startSec + b.durationSec <= fromSec + 1e-3) return [];
    const into = Math.max(0, fromSec - b.startSec);
    return [
      {
        index,
        delaySec: Math.max(0, b.startSec - fromSec),
        offsetSec: (b.sourceOffsetSec ?? 0) + into,
        durationSec: b.durationSec - into,
        envelope: gainEnvelope(b, into),
      },
    ];
  });
}

/** Silence kept after the voiceover so its last syllable isn't cut. */
export const AUDIO_TAIL_SEC = 0.5;

export interface RecordingEnd {
  endSec: number;
  reason: 'content' | 'audio' | 'set';
}

/** Where "Record from Start" stops: the time the user typed, else the later
 * of the board's content (scenes, captions) and the audio being exported.
 * `audioEndSec` is 0 when no audio goes into the video. */
export function recordingEnd(contentEndSec: number, audioEndSec: number, setSec: number | undefined): RecordingEnd {
  if (setSec !== undefined && setSec > 0) return { endSec: setSec, reason: 'set' };
  if (audioEndSec > 0 && audioEndSec + AUDIO_TAIL_SEC > contentEndSec) return { endSec: audioEndSec + AUDIO_TAIL_SEC, reason: 'audio' };
  return { endSec: contentEndSec, reason: 'content' };
}

/** The End a drag of the Timeline's end marker sets: tenths of a second,
 * never zero (which would mean "auto"). */
export function draggedEndSec(originSec: number, deltaSec: number): number {
  return Math.max(0.1, Math.round((originSec + deltaSec) * 10) / 10);
}

/** A seek or stall bigger than this reschedules the audio. */
const RESYNC_SEC = 0.15;

export interface AudioScheduler {
  /** Starts the timeline's `fromSec` exactly `leadSec` from now. */
  startAt(fromSec: number, leadSec: number): void;
  /** Call every frame: follows play, pause and seeks of the timeline. */
  follow(playing: boolean, clockSec: number): void;
  silence(): void;
}

/** Places clips on an audio graph's own sample clock. The editor's playback
 * and the exported video both play through this. */
export function createScheduler(ctx: BaseAudioContext, output: AudioNode, blocks: () => readonly LoadedBlock[]): AudioScheduler {
  let playing: { node: AudioBufferSourceNode; volume: GainNode }[] = [];
  /** Context time at which timeline position `sec` plays. */
  let anchor: { at: number; sec: number } | undefined;

  function silence(): void {
    for (const { node, volume } of playing) {
      node.stop();
      node.disconnect();
      volume.disconnect();
    }
    playing = [];
    anchor = undefined;
  }

  function startAt(fromSec: number, leadSec: number): void {
    silence();
    const at = ctx.currentTime + Math.max(0, leadSec);
    anchor = { at, sec: fromSec };
    const clips = blocks();
    for (const piece of planAudio(clips, fromSec)) {
      const node = ctx.createBufferSource();
      node.buffer = clips[piece.index]!.buffer;
      const volume = ctx.createGain();
      const begins = at + piece.delaySec;
      piece.envelope.forEach((p, i) => {
        if (i === 0) volume.gain.setValueAtTime(p.value, begins);
        else volume.gain.linearRampToValueAtTime(p.value, begins + p.atSec);
      });
      node.connect(volume);
      volume.connect(output);
      node.start(begins, piece.offsetSec, piece.durationSec);
      playing.push({ node, volume });
    }
  }

  return {
    startAt,
    silence,
    follow(isPlaying, clockSec) {
      if (!isPlaying) {
        if (anchor) silence();
        return;
      }
      const expected = anchor ? anchor.sec + Math.max(0, ctx.currentTime - anchor.at) : undefined;
      if (expected === undefined || Math.abs(expected - clockSec) > RESYNC_SEC) startAt(clockSec, 0);
    },
  };
}

export interface ExportAudio {
  /** The audio track to give the recorder. Silent until something plays. */
  readonly track: MediaStreamTrack;
  /** Starts the timeline's `fromSec` exactly `leadSec` from now. */
  startAt(fromSec: number, leadSec: number): void;
  /** Call every frame: follows play, pause and seeks of the timeline. */
  follow(playing: boolean, clockSec: number): void;
  /** Puts a node sound effect (mono samples) into the recording now. */
  playSamples(samples: Float32Array, level?: number): void;
  /** Stops everything and releases the audio graph. Safe to call twice. */
  dispose(): void;
}

export async function createExportAudio(
  sources: readonly ExportAudioSource[],
  createContext: () => AudioContext = () => new AudioContext({ sampleRate: 48_000 }),
): Promise<ExportAudio> {
  const ctx = createContext();
  let blocks: LoadedBlock[];
  try {
    // Clips cut from one file decode it once.
    const files = new Map<string, Promise<AudioBuffer>>();
    const load = (url: string): Promise<AudioBuffer> => {
      const known = files.get(url);
      if (known) return known;
      const next = fetch(url).then(async (r) => ctx.decodeAudioData(await r.arrayBuffer()));
      files.set(url, next);
      return next;
    };
    blocks = await Promise.all(
      sources.map(async ({ url, ...clip }) => {
        const buffer = await load(url);
        const left = Math.max(0, buffer.duration - (clip.sourceOffsetSec ?? 0));
        return { ...clip, durationSec: Math.min(clip.durationSec ?? left, left), buffer };
      }),
    );
    await ctx.resume();
  } catch (err) {
    void ctx.close();
    throw err;
  }
  const destination = ctx.createMediaStreamDestination();
  const track = destination.stream.getAudioTracks()[0]!;
  // Without a running source the destination delivers no samples at all, and
  // the gaps would slide the sound against the picture. Feed it silence.
  const hush = ctx.createConstantSource();
  hush.offset.value = 0;
  hush.connect(destination);
  hush.start();
  const scheduler = createScheduler(ctx, destination, () => blocks);
  let disposed = false;

  return {
    track,
    startAt(fromSec, leadSec) {
      if (!disposed) scheduler.startAt(fromSec, leadSec);
    },
    follow(isPlaying, clockSec) {
      if (!disposed) scheduler.follow(isPlaying, clockSec);
    },
    playSamples(samples, level = 1) {
      if (disposed) return;
      const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
      buffer.getChannelData(0).set(samples);
      const node = ctx.createBufferSource();
      node.buffer = buffer;
      const volume = ctx.createGain();
      volume.gain.value = level;
      node.connect(volume);
      volume.connect(destination);
      node.start();
    },
    dispose() {
      if (disposed) return;
      scheduler.silence();
      disposed = true;
      hush.stop();
      hush.disconnect();
      track.stop();
      destination.disconnect();
      void ctx.close();
    },
  };
}

/** Mixes every clip at its exact timeline position into one stereo buffer,
 * faster than real time: the sound for a fast offline export. `durationSec`
 * is the length of the video; sound past it is cut. */
export async function renderAudioMix(sources: readonly ExportAudioSource[], durationSec: number, sampleRate = 48_000): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil(durationSec * sampleRate)), sampleRate);
  const files = new Map<string, Promise<AudioBuffer>>();
  const load = (url: string): Promise<AudioBuffer> => {
    const known = files.get(url);
    if (known) return known;
    const next = fetch(url).then(async (r) => ctx.decodeAudioData(await r.arrayBuffer()));
    files.set(url, next);
    return next;
  };
  const blocks: LoadedBlock[] = await Promise.all(
    sources.map(async ({ url, ...clip }) => {
      const buffer = await load(url);
      const left = Math.max(0, buffer.duration - (clip.sourceOffsetSec ?? 0));
      return { ...clip, durationSec: Math.min(clip.durationSec ?? left, left), buffer };
    }),
  );
  createScheduler(ctx, ctx.destination, () => blocks).startAt(0, 0);
  return ctx.startRendering();
}
