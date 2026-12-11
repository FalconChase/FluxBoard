/**
 * When is the voiceover speaking? Node sounds are turned down there. Each
 * audio file is listened through once for its loud stretches, which are then
 * placed on the Timeline through the clips cut from it.
 */
import type { ExportAudioSource } from './exportAudio';

export interface Span {
  startSec: number;
  endSec: number;
}

/** Node sounds keep this share of their volume while the voice speaks. */
export const NODE_SOUND_UNDER_VOICE = 0.3;

const WINDOW_SEC = 0.05;
/** Speech is anything above this share of the file's own loud level... */
const RELATIVE_FLOOR = 0.1;
/** ...and above this, so a file of room noise counts as silent. */
const ABSOLUTE_FLOOR = 0.005;
/** Breaths and gaps between words shorter than this stay part of the speech. */
const BRIDGE_SEC = 0.6;
/** The sounds are already down this long before the voice and after it. */
export const DUCK_LEAD_SEC = 0.15;

/** The stretches of a mono signal that hold something to listen to. */
export function speechSpans(samples: Float32Array, rate: number): Span[] {
  const size = Math.max(1, Math.round(rate * WINDOW_SEC));
  const levels: number[] = [];
  for (let from = 0; from < samples.length; from += size) {
    const to = Math.min(samples.length, from + size);
    let sum = 0;
    for (let i = from; i < to; i++) sum += samples[i]! * samples[i]!;
    levels.push(Math.sqrt(sum / (to - from)));
  }
  const sorted = [...levels].sort((a, b) => a - b);
  const loud = sorted[Math.floor((sorted.length - 1) * 0.95)] ?? 0;
  const floor = Math.max(ABSOLUTE_FLOOR, loud * RELATIVE_FLOOR);
  const spans: Span[] = [];
  levels.forEach((level, i) => {
    if (level < floor) return;
    const startSec = (i * size) / rate;
    const endSec = Math.min(samples.length, (i + 1) * size) / rate;
    const last = spans[spans.length - 1];
    if (last && startSec - last.endSec < BRIDGE_SEC) last.endSec = endSec;
    else spans.push({ startSec, endSec });
  });
  return spans;
}

/** Whether any clip is speaking between `fromSec` and `toSec` on the Timeline.
 * `spansOf` gives a file's spans, in its own time. */
export function speakingBetween(clips: readonly ExportAudioSource[], spansOf: (url: string) => readonly Span[], fromSec: number, toSec: number): boolean {
  return clips.some((clip) => {
    if (clip.gain === 0) return false;
    const offset = clip.sourceOffsetSec ?? 0;
    const end = clip.startSec + (clip.durationSec ?? Infinity);
    return spansOf(clip.url).some((span) => {
      const from = Math.max(clip.startSec, clip.startSec + span.startSec - offset);
      const to = Math.min(end, clip.startSec + span.endSec - offset);
      return to > from && from <= toSec && to >= fromSec;
    });
  });
}

async function readSpans(url: string): Promise<Span[]> {
  const ctx = new OfflineAudioContext(1, 1, 16_000);
  const buffer = await ctx.decodeAudioData(await (await fetch(url)).arrayBuffer());
  return speechSpans(buffer.getChannelData(0), buffer.sampleRate);
}

export class VoiceActivity {
  private spans = new Map<string, Span[]>();
  private loading = new Map<string, Promise<void>>();

  constructor(private read: (url: string) => Promise<Span[]> = readSpans) {}

  /** Listens to any file not heard yet. A file that can't be read counts as
   * silent: the sounds then simply stay at their normal level. */
  prepare(clips: readonly ExportAudioSource[]): Promise<unknown> {
    return Promise.all(
      clips.map(({ url }) => {
        let job = this.loading.get(url);
        if (!job) {
          job = this.read(url).then(
            (spans) => void this.spans.set(url, spans),
            (err) => console.warn('FluxBoard: could not analyse the voiceover', err),
          );
          this.loading.set(url, job);
        }
        return job;
      }),
    );
  }

  /** Is the voice on while an effect starting at `atSec` would be heard? */
  speakingAt(clips: readonly ExportAudioSource[], atSec: number, soundSec: number): boolean {
    void this.prepare(clips);
    return speakingBetween(clips, (url) => this.spans.get(url) ?? [], atSec - DUCK_LEAD_SEC, atSec + soundSec + DUCK_LEAD_SEC);
  }
}
