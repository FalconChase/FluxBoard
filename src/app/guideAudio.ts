/**
 * Guide audio (Falcon, 2026-10-28: "makapagimport ng mp3 sa fluxboard for
 * the purpose of referencing lang ... hindi ito kasali sa exporting" --
 * since 2026-12 it can be baked into the export, see exportAudio.ts;
 * clarified: "isang audio lang ay isang linya so no overlapping pero
 * pwede dagdagan na parang audio block"): ONE reference audio LINE on the
 * bottom Timeline that holds any number of audio BLOCKS (clips) placed
 * one after another -- e.g. the three ElevenLabs parts of a voiceover.
 * Blocks never overlap. They play on the Timeline's clock (OverlayClock)
 * and each draws its waveform, so scene delays and captions can be
 * lined up against the voiceover by eye.
 *
 * No simulation meaning. Video export mixes these blocks in through its
 * own audio graph (exportAudio.ts), never through these players. Like OverlayClock/cameraScenes this is pure UI state outside the
 * Logic/Floor/Skin model (design doc §2). The project file stores only
 * each block's name, path, start time and length (GuideClipSaved), never
 * the audio itself, so a .fbd stays small; a moved/deleted file shows as
 * "not found" and can be relinked.
 */

/** First version of this feature stored a single file; still read so an
 * early save loads as one block starting at 0:00. */
export interface GuideAudioSaved {
  name: string;
  path?: string;
}

export interface GuideClipSaved {
  name: string;
  /** Absolute path on this computer (desktop app only); undefined when the
   * audio was picked in a plain browser tab. */
  path?: string;
  startSec: number;
  /** Kept so a block that can't be found still holds its place/width. */
  durationSec?: number;
}

export type GuideClipStatus = 'ready' | 'missing';

export interface GuideClip {
  id: string;
  name: string;
  path: string | undefined;
  startSec: number;
  durationSec: number;
  peaks: number[];
  status: GuideClipStatus;
  audio: HTMLAudioElement | null;
  objectUrl: string | null;
}

/** Peaks per second of audio kept for each waveform. */
export const GUIDE_PEAKS_PER_SEC = 50;
/** A dragged block snaps to its neighbour's edge (or 0:00) within this. */
const SNAP_SEC = 0.3;
/** Width given to a missing block that never recorded a length. */
const MISSING_DEFAULT_SEC = 5;

/** Max |sample| per bucket across every channel, normalized so the
 * loudest bucket is 1 (an all-silent clip stays all zeros). Pure, so it
 * is testable without any audio APIs. */
export function computePeaks(channels: Float32Array[], sampleRate: number, bucketsPerSec: number = GUIDE_PEAKS_PER_SEC): number[] {
  const length = channels.reduce((max, c) => Math.max(max, c.length), 0);
  if (length === 0 || !(sampleRate > 0) || !(bucketsPerSec > 0)) return [];
  const samplesPerBucket = Math.max(1, Math.floor(sampleRate / bucketsPerSec));
  const bucketCount = Math.ceil(length / samplesPerBucket);
  const peaks = new Array<number>(bucketCount).fill(0);
  for (const channel of channels) {
    for (let b = 0; b < bucketCount; b++) {
      const start = b * samplesPerBucket;
      const end = Math.min(channel.length, start + samplesPerBucket);
      let peak = 0;
      for (let i = start; i < end; i++) {
        const v = Math.abs(channel[i] ?? 0);
        if (v > peak) peak = v;
      }
      if (peak > (peaks[b] ?? 0)) peaks[b] = peak;
    }
  }
  const loudest = peaks.reduce((m, p) => Math.max(m, p), 0);
  return loudest > 0 ? peaks.map((p) => p / loudest) : peaks;
}

type Span = { startSec: number; durationSec: number };

export function clipEndSec(c: Span): number {
  return c.startSec + c.durationSec;
}

/** Where a newly added block goes: right after the last one (0:00 if the
 * line is empty). */
export function appendStartSec(clips: Span[]): number {
  return clips.reduce((end, c) => Math.max(end, clipEndSec(c)), 0);
}

/** Where a dragged block may sit: it stays between its current
 * neighbours (blocks never overlap and never jump past each other), and
 * snaps to a neighbour's edge or 0:00 when within SNAP_SEC. `others` are
 * the other blocks sorted by start. */
export function clampClipStart(others: Span[], currentStart: number, desired: number, duration: number): number {
  let prev: Span | undefined;
  let next: Span | undefined;
  for (const o of others) {
    if (o.startSec <= currentStart) prev = o;
    else if (!next) next = o;
  }
  const lower = prev ? clipEndSec(prev) : 0;
  const upper = next ? Math.max(lower, next.startSec - duration) : Infinity;
  let s = Math.max(lower, Math.min(desired, upper));
  if (s - lower < SNAP_SEC) s = lower;
  else if (Number.isFinite(upper) && upper - s < SNAP_SEC) s = upper;
  return s;
}

/** Sorts by start and pushes any block that would overlap the one before
 * it to the right, in place. Used after a block's length changes (relink)
 * or when loading a project. */
export function resolveOverlaps<T extends Span>(clips: T[]): void {
  clips.sort((a, b) => a.startSec - b.startSec);
  let cursor = 0;
  for (const c of clips) {
    if (c.startSec < cursor) c.startSec = cursor;
    cursor = clipEndSec(c);
  }
}

function mimeFor(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'mp3':
      return 'audio/mpeg';
    case 'wav':
      return 'audio/wav';
    case 'm4a':
      return 'audio/mp4';
    case 'ogg':
      return 'audio/ogg';
    case 'aac':
      return 'audio/aac';
    case 'flac':
      return 'audio/flac';
    default:
      return 'audio/mpeg';
  }
}

function inTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function baseName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

export interface PickedAudio {
  name: string;
  bytes: Uint8Array;
  path?: string;
}

/** Lets the user pick audio file(s) (several at once when `multiple`).
 * Desktop app: the native dialog, then the bytes via the fs plugin (the
 * picked paths also become readable for this session). Plain browser: a
 * hidden <input type=file>. Files come back sorted by name so "Part 1,
 * Part 2, Part 3" land in order. Empty array if cancelled. */
export async function pickAudioFiles(multiple: boolean): Promise<PickedAudio[]> {
  const byName = (a: PickedAudio, b: PickedAudio) => a.name.localeCompare(b.name, undefined, { numeric: true });
  if (inTauri()) {
    const dialog = await import('@tauri-apps/plugin-dialog');
    const fs = await import('@tauri-apps/plugin-fs');
    const picked = await dialog.open({
      multiple,
      directory: false,
      filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'm4a', 'ogg', 'aac', 'flac'] }],
    });
    const paths = Array.isArray(picked) ? picked : typeof picked === 'string' ? [picked] : [];
    const out: PickedAudio[] = [];
    for (const path of paths) out.push({ name: baseName(path), bytes: await fs.readFile(path), path });
    return out.sort(byName);
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'audio/*';
    input.multiple = multiple;
    input.onchange = async () => {
      const files = Array.from(input.files ?? []);
      const out: PickedAudio[] = [];
      for (const f of files) out.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
      resolve(out.sort(byName));
    };
    input.oncancel = () => resolve([]);
    input.click();
  });
}

async function decodeBytes(
  name: string,
  bytes: Uint8Array,
): Promise<{ audio: HTMLAudioElement; objectUrl: string; durationSec: number; peaks: number[] }> {
  const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) throw new Error('Audio is not supported here');
  const ctx = new AudioCtx();
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(bytes.slice().buffer as ArrayBuffer);
  } finally {
    void ctx.close();
  }
  const channels: Float32Array[] = [];
  for (let c = 0; c < decoded.numberOfChannels; c++) channels.push(decoded.getChannelData(c));
  const objectUrl = URL.createObjectURL(new Blob([bytes.slice().buffer as ArrayBuffer], { type: mimeFor(name) }));
  const audio = new Audio(objectUrl);
  audio.preload = 'auto';
  return { audio, objectUrl, durationSec: decoded.duration, peaks: computePeaks(channels, decoded.sampleRate) };
}

export class GuideAudio {
  private clips: GuideClip[] = [];
  private version = 0;
  private seq = 0;

  getClips(): readonly GuideClip[] {
    return this.clips;
  }
  /** Bumped on every change (add/move/remove/relink). */
  getVersion(): number {
    return this.version;
  }
  /** Time the last block ends (0 when empty). */
  getEndSec(): number {
    return this.clips.reduce((end, c) => Math.max(end, clipEndSec(c)), 0);
  }

  /** The blocks that can go into an exported video, and how many can't
   * because their file wasn't found. */
  getExportSources(): { sources: { url: string; startSec: number }[]; endSec: number; missing: number } {
    const ready = this.clips.filter((c) => c.status === 'ready' && c.objectUrl !== null);
    return {
      sources: ready.map((c) => ({ url: c.objectUrl!, startSec: c.startSec })),
      endSec: ready.reduce((end, c) => Math.max(end, clipEndSec(c)), 0),
      missing: this.clips.length - ready.length,
    };
  }

  /** What goes into the project file; undefined when there are no blocks. */
  getSaveInfo(): GuideClipSaved[] | undefined {
    if (this.clips.length === 0) return undefined;
    return this.clips.map((c) => {
      const saved: GuideClipSaved = { name: c.name, startSec: c.startSec, durationSec: c.durationSec };
      if (c.path !== undefined) saved.path = c.path;
      return saved;
    });
  }

  /** Decodes the file and appends it as a new block right after the last
   * one. Throws if the file can't be decoded (caller shows a message). */
  async addClip(name: string, bytes: Uint8Array, path?: string): Promise<void> {
    const d = await decodeBytes(name, bytes);
    this.clips.push({
      id: `guide-clip-${++this.seq}`,
      name,
      path,
      startSec: appendStartSec(this.clips),
      durationSec: d.durationSec,
      peaks: d.peaks,
      status: 'ready',
      audio: d.audio,
      objectUrl: d.objectUrl,
    });
    this.version++;
  }

  /** Points a block (typically a "not found" one) at a new file, keeping
   * its start time; later blocks are pushed right if it now overlaps. */
  async relinkClip(id: string, name: string, bytes: Uint8Array, path?: string): Promise<void> {
    const clip = this.clips.find((c) => c.id === id);
    if (!clip) return;
    const d = await decodeBytes(name, bytes);
    this.disposeClip(clip);
    clip.name = name;
    clip.path = path;
    clip.durationSec = d.durationSec;
    clip.peaks = d.peaks;
    clip.status = 'ready';
    clip.audio = d.audio;
    clip.objectUrl = d.objectUrl;
    resolveOverlaps(this.clips);
    this.version++;
  }

  moveClip(id: string, desiredStartSec: number): void {
    const clip = this.clips.find((c) => c.id === id);
    if (!clip) return;
    const others = this.clips.filter((c) => c !== clip);
    const next = clampClipStart(others, clip.startSec, Math.max(0, desiredStartSec), clip.durationSec);
    if (next === clip.startSec) return;
    clip.startSec = next;
    this.version++;
  }

  removeClip(id: string): void {
    const i = this.clips.findIndex((c) => c.id === id);
    if (i < 0) return;
    this.disposeClip(this.clips[i]!);
    this.clips.splice(i, 1);
    this.version++;
  }

  /** Re-opens the blocks a saved project points at. A missing/unreadable
   * file stays as a "not found" block (so it can be relinked and isn't
   * lost on the next autosave). `legacy` is the first version's single
   * file, shown as one block at 0:00. */
  async restore(saved: GuideClipSaved[] | undefined, legacy?: GuideAudioSaved): Promise<void> {
    this.clear();
    const list: GuideClipSaved[] = saved && saved.length > 0 ? saved : legacy && legacy.name ? [{ ...legacy, startSec: 0 }] : [];
    for (const s of list) {
      let loaded = false;
      if (s.path && inTauri()) {
        try {
          const fs = await import('@tauri-apps/plugin-fs');
          const d = await decodeBytes(s.name, await fs.readFile(s.path));
          this.clips.push({
            id: `guide-clip-${++this.seq}`,
            name: s.name,
            path: s.path,
            startSec: Math.max(0, s.startSec),
            durationSec: d.durationSec,
            peaks: d.peaks,
            status: 'ready',
            audio: d.audio,
            objectUrl: d.objectUrl,
          });
          loaded = true;
        } catch {
          // fall through to a "not found" block
        }
      }
      if (!loaded) {
        this.clips.push({
          id: `guide-clip-${++this.seq}`,
          name: s.name,
          path: s.path,
          startSec: Math.max(0, s.startSec),
          durationSec: s.durationSec && s.durationSec > 0 ? s.durationSec : MISSING_DEFAULT_SEC,
          peaks: [],
          status: 'missing',
          audio: null,
          objectUrl: null,
        });
      }
    }
    resolveOverlaps(this.clips);
    this.version++;
  }

  clear(): void {
    for (const c of this.clips) this.disposeClip(c);
    this.clips = [];
    this.version++;
  }

  /** Keeps playback in step with the timeline clock; called every frame
   * by the Timeline panel. The block under the playhead plays from the
   * matching spot, every other block is paused, and a block is re-synced
   * if it drifts (scrubbing, a slow frame). */
  sync(clockPlaying: boolean, clockSec: number): void {
    for (const c of this.clips) {
      const audio = c.audio;
      if (!audio || c.status !== 'ready') continue;
      const active = clockPlaying && clockSec >= c.startSec && clockSec < clipEndSec(c);
      if (!active) {
        if (!audio.paused) audio.pause();
        continue;
      }
      const local = clockSec - c.startSec;
      if (audio.paused) {
        audio.currentTime = local;
        void audio.play().catch(() => undefined);
      } else if (Math.abs(audio.currentTime - local) > 0.2) {
        audio.currentTime = local;
      }
    }
  }

  /** Silences everything without forgetting the blocks (timeline closed). */
  pausePlayback(): void {
    for (const c of this.clips) if (c.audio && !c.audio.paused) c.audio.pause();
  }

  private disposeClip(c: GuideClip): void {
    if (c.audio) {
      c.audio.pause();
      c.audio.removeAttribute('src');
      c.audio = null;
    }
    if (c.objectUrl) {
      URL.revokeObjectURL(c.objectUrl);
      c.objectUrl = null;
    }
  }
}
