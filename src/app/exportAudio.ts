/**
 * Guide audio for video export. Builds a private Web Audio graph that feeds
 * the recorder only: the blocks are decoded again into buffers and scheduled
 * on that graph's sample clock, so the editor's own <audio> elements (what
 * you hear while scrubbing or playing) are never rerouted or touched.
 */

export interface ExportAudioSource {
  /** Object URL of the loaded file. */
  url: string;
  startSec: number;
}

export interface ScheduledPiece {
  index: number;
  /** Seconds from now until it starts. */
  delaySec: number;
  /** Seconds into the file it starts from. */
  offsetSec: number;
}

/** Which blocks still have something to play from timeline position
 * `fromSec`, and when and where in the file each one begins. */
export function planAudio(blocks: readonly { startSec: number; durationSec: number }[], fromSec: number): ScheduledPiece[] {
  return blocks.flatMap((b, index) => {
    if (b.startSec + b.durationSec <= fromSec + 1e-3) return [];
    return [{ index, delaySec: Math.max(0, b.startSec - fromSec), offsetSec: Math.max(0, fromSec - b.startSec) }];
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

export interface ExportAudio {
  /** The audio track to give the recorder. Silent until something plays. */
  readonly track: MediaStreamTrack;
  /** Starts the timeline's `fromSec` exactly `leadSec` from now. */
  startAt(fromSec: number, leadSec: number): void;
  /** Call every frame: follows play, pause and seeks of the timeline. */
  follow(playing: boolean, clockSec: number): void;
  /** Stops everything and releases the audio graph. Safe to call twice. */
  dispose(): void;
}

export async function createExportAudio(
  sources: readonly ExportAudioSource[],
  createContext: () => AudioContext = () => new AudioContext({ sampleRate: 48_000 }),
): Promise<ExportAudio> {
  const ctx = createContext();
  let blocks: { startSec: number; durationSec: number; buffer: AudioBuffer }[];
  try {
    blocks = await Promise.all(
      sources.map(async (s) => {
        const buffer = await ctx.decodeAudioData(await (await fetch(s.url)).arrayBuffer());
        return { startSec: s.startSec, durationSec: buffer.duration, buffer };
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
  let playing: AudioBufferSourceNode[] = [];
  /** Context time at which timeline position `sec` plays. */
  let anchor: { at: number; sec: number } | undefined;
  let disposed = false;

  function silence(): void {
    for (const node of playing) {
      node.stop();
      node.disconnect();
    }
    playing = [];
    anchor = undefined;
  }

  function startAt(fromSec: number, leadSec: number): void {
    if (disposed) return;
    silence();
    const at = ctx.currentTime + Math.max(0, leadSec);
    anchor = { at, sec: fromSec };
    for (const piece of planAudio(blocks, fromSec)) {
      const node = ctx.createBufferSource();
      node.buffer = blocks[piece.index]!.buffer;
      node.connect(destination);
      node.start(at + piece.delaySec, piece.offsetSec);
      playing.push(node);
    }
  }

  return {
    track,
    startAt,
    follow(isPlaying, clockSec) {
      if (disposed) return;
      if (!isPlaying) {
        if (anchor) silence();
        return;
      }
      const expected = anchor ? anchor.sec + Math.max(0, ctx.currentTime - anchor.at) : undefined;
      if (expected === undefined || Math.abs(expected - clockSec) > RESYNC_SEC) startAt(clockSec, 0);
    },
    dispose() {
      if (disposed) return;
      silence();
      disposed = true;
      hush.stop();
      hush.disconnect();
      track.stop();
      destination.disconnect();
      void ctx.close();
    },
  };
}
