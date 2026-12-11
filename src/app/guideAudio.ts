/**
 * Guide audio: the voiceover line on the bottom Timeline. Imported files are
 * "assets"; what sits on the line are clips, windows into those files that can
 * be split, trimmed, moved and faded (audioClips.ts) without ever writing to
 * the file. Playback here and the exported video (exportAudio.ts) schedule the
 * same clips the same way. No simulation meaning. The project file stores
 * names, paths and clip numbers, never the audio, so a .fbd stays small; a
 * moved or deleted file shows as "not found" and can be relinked.
 */
import {
  appendStartSec,
  clampFades,
  clipEndSec,
  MIN_CLIP_SEC,
  movedStart,
  newAudioId,
  newClip,
  readAudioTrack,
  resolveOverlaps,
  splitClip,
  trimmedClip,
  type AudioAssetSaved,
  type AudioClip,
  type AudioTrackSaved,
  type SavedAudioFields,
  type Snap,
} from './audioClips';
import { createScheduler, type AudioScheduler, type ExportAudioSource, type LoadedBlock } from './exportAudio';

export type GuideClipStatus = 'ready' | 'loading' | 'missing';

/** A clip together with what is known about its file. */
export interface GuideClip extends AudioClip {
  name: string;
  path: string | undefined;
  status: GuideClipStatus;
  /** Waveform of the whole file. */
  peaks: number[];
  /** Length of the whole file. */
  assetDurationSec: number;
}

interface Asset {
  id: string;
  name: string;
  path: string | undefined;
  /** 0 while unknown. */
  durationSec: number;
  peaks: number[];
  status: GuideClipStatus;
  buffer: AudioBuffer | null;
  objectUrl: string | null;
}

export interface DecodedAudio {
  buffer: AudioBuffer;
  objectUrl: string;
  peaks: number[];
}

export interface GuideAudioDeps {
  decode(name: string, bytes: Uint8Array): Promise<DecodedAudio>;
  /** undefined where saved paths can't be opened (a plain browser tab). */
  readFile: ((path: string) => Promise<Uint8Array>) | undefined;
  createContext(): AudioContext;
}

/** Peaks per second of audio kept for each waveform. */
export const GUIDE_PEAKS_PER_SEC = 50;
/** Width given to a missing file that never recorded a length. */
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

async function decodeBytes(name: string, bytes: Uint8Array): Promise<DecodedAudio> {
  const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) throw new Error('Audio is not supported here');
  const ctx = new AudioCtx();
  let buffer: AudioBuffer;
  try {
    buffer = await ctx.decodeAudioData(bytes.slice().buffer as ArrayBuffer);
  } finally {
    void ctx.close();
  }
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
  const objectUrl = URL.createObjectURL(new Blob([bytes.slice().buffer as ArrayBuffer], { type: mimeFor(name) }));
  return { buffer, objectUrl, peaks: computePeaks(channels, buffer.sampleRate) };
}

const defaultDeps: GuideAudioDeps = {
  decode: decodeBytes,
  get readFile() {
    if (!inTauri()) return undefined;
    return async (path: string) => (await import('@tauri-apps/plugin-fs')).readFile(path);
  },
  createContext: () => new AudioContext(),
};

export class GuideAudio {
  /** Every file of the open project, kept while it is open so Undo can bring
   * a deleted clip back. */
  private assets = new Map<string, Asset>();
  /** Sorted by start, never overlapping. */
  private clips: AudioClip[] = [];
  private version = 0;
  /** Bumped when the project's audio is replaced, to drop late loads. */
  private generation = 0;
  /** Clips from old saves that cover a whole file of unknown length. */
  private wholeFile = new Set<string>();
  private resolved = new Map<string, number>();
  private context: AudioContext | undefined;
  private player: AudioScheduler | undefined;
  private playedVersion = -1;

  constructor(private deps: GuideAudioDeps = defaultDeps) {}

  getClips(): GuideClip[] {
    return this.clips.map((c) => this.describe(c));
  }
  getClip(id: string): GuideClip | undefined {
    const clip = this.clips.find((c) => c.id === id);
    return clip && this.describe(clip);
  }
  /** Bumped on every change. */
  getVersion(): number {
    return this.version;
  }
  /** Time the last clip ends (0 when empty). */
  getEndSec(): number {
    return appendStartSec(this.clips);
  }

  /** The clips that can go into an exported video, and how many can't
   * because their file isn't loaded. */
  getExportSources(): { sources: ExportAudioSource[]; endSec: number; missing: number } {
    const sources: ExportAudioSource[] = [];
    let endSec = 0;
    for (const c of this.clips) {
      const url = this.assets.get(c.assetId)?.objectUrl;
      if (!url) continue;
      sources.push({ url, startSec: c.startTimeSec, sourceOffsetSec: c.sourceOffsetSec, durationSec: c.durationSec, fadeInSec: c.fadeInSec, fadeOutSec: c.fadeOutSec, gain: c.gain });
      endSec = Math.max(endSec, clipEndSec(c));
    }
    return { sources, endSec, missing: this.clips.length - sources.length };
  }

  /** What goes into the project file; undefined when there are no clips. */
  getSaveInfo(): AudioTrackSaved | undefined {
    if (this.clips.length === 0) return undefined;
    const used = new Set(this.clips.map((c) => c.assetId));
    const audioAssets: AudioAssetSaved[] = [];
    for (const a of this.assets.values()) {
      if (!used.has(a.id)) continue;
      const saved: AudioAssetSaved = { id: a.id, name: a.name };
      if (a.path !== undefined) saved.path = a.path;
      if (a.durationSec > 0) saved.durationSec = a.durationSec;
      audioAssets.push(saved);
    }
    return { audioAssets, audioClips: this.clips.map((c) => ({ ...c })) };
  }

  /** The clips alone, as one Undo step remembers them. */
  getEdit(): AudioClip[] | undefined {
    return this.clips.length > 0 ? this.clips.map((c) => ({ ...c })) : undefined;
  }

  /** Puts the clips back as an Undo step remembered them. */
  applyEdit(edit: readonly AudioClip[] | undefined): void {
    const next = (edit ?? []).filter((c) => this.assets.has(c.assetId)).map((c) => ({ ...c }));
    if (JSON.stringify(next) === JSON.stringify(this.clips)) return;
    this.clips = next;
    this.changed();
  }

  /** An Undo step taken before an old save's file lengths were known, with
   * those lengths filled in. */
  resolveEdit(edit: AudioClip[] | undefined): AudioClip[] | undefined {
    return edit?.map((c) => {
      const durationSec = this.resolved.get(c.id);
      return durationSec === undefined ? c : { ...c, durationSec };
    });
  }

  /** Decodes the file and appends it as a new clip right after the last
   * one. Throws if the file can't be decoded (caller shows a message). */
  async addClip(name: string, bytes: Uint8Array, path?: string): Promise<void> {
    const generation = this.generation;
    const d = await this.deps.decode(name, bytes);
    if (generation !== this.generation) {
      URL.revokeObjectURL(d.objectUrl);
      return;
    }
    const asset: Asset = { id: newAudioId('aa'), name, path, durationSec: d.buffer.duration, peaks: d.peaks, status: 'ready', buffer: d.buffer, objectUrl: d.objectUrl };
    this.assets.set(asset.id, asset);
    this.clips.push(newClip(newAudioId('ac'), asset.id, appendStartSec(this.clips), asset.durationSec));
    this.changed();
  }

  /** Points a clip's file (typically a "not found" one) at a new one. Every
   * clip cut from it follows; whole-file clips take the new length. */
  async relinkClip(id: string, name: string, bytes: Uint8Array, path?: string): Promise<void> {
    const asset = this.assets.get(this.clips.find((c) => c.id === id)?.assetId ?? '');
    if (!asset) return;
    const generation = this.generation;
    const d = await this.deps.decode(name, bytes);
    if (generation !== this.generation) {
      URL.revokeObjectURL(d.objectUrl);
      return;
    }
    const oldSec = asset.durationSec;
    const newSec = d.buffer.duration;
    if (asset.objectUrl) URL.revokeObjectURL(asset.objectUrl);
    Object.assign(asset, { name, path, durationSec: newSec, peaks: d.peaks, status: 'ready', buffer: d.buffer, objectUrl: d.objectUrl });
    this.clips = this.clips.map((c) => {
      if (c.assetId !== asset.id) return c;
      const whole = this.wholeFile.delete(c.id) || (c.sourceOffsetSec === 0 && Math.abs(c.durationSec - oldSec) < 0.01);
      if (whole) return clampFades({ ...c, durationSec: newSec });
      const sourceOffsetSec = Math.max(0, Math.min(c.sourceOffsetSec, newSec - MIN_CLIP_SEC));
      return clampFades({ ...c, sourceOffsetSec, durationSec: Math.min(c.durationSec, newSec - sourceOffsetSec) });
    });
    resolveOverlaps(this.clips);
    this.changed();
  }

  /** Drags a clip; it stays between its neighbours. */
  moveClip(id: string, desiredStartSec: number, snap?: Snap): void {
    const clip = this.clips.find((c) => c.id === id);
    if (!clip) return;
    const startTimeSec = movedStart(this.clips, id, desiredStartSec, snap);
    if (startTimeSec !== clip.startTimeSec) this.replace({ ...clip, startTimeSec });
  }

  /** Drags a clip's left or right edge to `desiredSec`. */
  trimClip(id: string, edge: 'start' | 'end', desiredSec: number, snap?: Snap): void {
    const clip = this.clips.find((c) => c.id === id);
    if (!clip) return;
    const next = trimmedClip(this.clips, id, edge, desiredSec, this.assets.get(clip.assetId)?.durationSec ?? 0, snap);
    if (!next || (next.startTimeSec === clip.startTimeSec && next.durationSec === clip.durationSec)) return;
    this.wholeFile.delete(id);
    this.replace(next);
  }

  /** Cuts a clip in two; returns the right half's id, or null if `atSec`
   * isn't inside it. */
  splitClip(id: string, atSec: number): string | null {
    const i = this.clips.findIndex((c) => c.id === id);
    if (i < 0) return null;
    const halves = splitClip(this.clips[i]!, atSec, newAudioId('ac'));
    if (!halves) return null;
    this.wholeFile.delete(id);
    this.clips.splice(i, 1, ...halves);
    this.changed();
    return halves[1].id;
  }

  setFades(id: string, fades: { fadeInSec?: number; fadeOutSec?: number }): void {
    const clip = this.clips.find((c) => c.id === id);
    if (!clip) return;
    const next = clampFades({ ...clip, ...fades });
    if (next.fadeInSec !== clip.fadeInSec || next.fadeOutSec !== clip.fadeOutSec) this.replace(next);
  }

  removeClip(id: string): void {
    const i = this.clips.findIndex((c) => c.id === id);
    if (i < 0) return;
    this.clips.splice(i, 1);
    this.changed();
  }

  /** Opens a saved project's audio, from any version. The clips are in place
   * at once; the promise resolves when the files are loaded or known missing.
   * A missing file stays as "not found" so it can be relinked. */
  async restore(saved: SavedAudioFields): Promise<void> {
    this.clear();
    const generation = this.generation;
    const track = readAudioTrack(saved);
    const readFile = this.deps.readFile;
    for (const a of track.audioAssets) {
      const status: GuideClipStatus = a.path !== undefined && readFile ? 'loading' : 'missing';
      this.assets.set(a.id, { id: a.id, name: a.name, path: a.path, durationSec: a.durationSec ?? 0, peaks: [], status, buffer: null, objectUrl: null });
    }
    this.clips = track.audioClips.map((c) => {
      if (c.durationSec > 0) return c;
      const known = this.assets.get(c.assetId)?.durationSec ?? 0;
      if (known > c.sourceOffsetSec) return { ...c, durationSec: known - c.sourceOffsetSec };
      this.wholeFile.add(c.id);
      return { ...c, durationSec: MISSING_DEFAULT_SEC };
    });
    resolveOverlaps(this.clips);
    this.changed();
    for (const asset of [...this.assets.values()]) {
      if (asset.status !== 'loading') continue;
      try {
        const d = await this.deps.decode(asset.name, await readFile!(asset.path!));
        if (generation !== this.generation) {
          URL.revokeObjectURL(d.objectUrl);
          return;
        }
        Object.assign(asset, { durationSec: d.buffer.duration, peaks: d.peaks, status: 'ready', buffer: d.buffer, objectUrl: d.objectUrl });
        for (const c of this.clips) {
          if (c.assetId !== asset.id || !this.wholeFile.delete(c.id)) continue;
          c.durationSec = Math.max(MIN_CLIP_SEC, asset.durationSec - c.sourceOffsetSec);
          this.resolved.set(c.id, c.durationSec);
        }
        resolveOverlaps(this.clips);
      } catch {
        if (generation !== this.generation) return;
        asset.status = 'missing';
      }
      this.changed();
    }
  }

  clear(): void {
    this.pausePlayback();
    for (const a of this.assets.values()) if (a.objectUrl) URL.revokeObjectURL(a.objectUrl);
    this.assets.clear();
    this.clips = [];
    this.wholeFile.clear();
    this.resolved.clear();
    this.generation++;
    this.changed();
  }

  /** Keeps what you hear in step with the Timeline clock; called every frame.
   * Clips are rescheduled after an edit, a seek or a stall. */
  sync(clockPlaying: boolean, clockSec: number): void {
    // An offline export races the clock far faster than real time; the file's
    // sound is mixed separately, so nothing is played aloud meanwhile.
    if (this.monitorOff) {
      this.player?.silence();
      return;
    }
    if (!clockPlaying) {
      this.player?.follow(false, clockSec);
      return;
    }
    if (!this.player) {
      if (!this.clips.some((c) => this.assets.get(c.assetId)?.buffer)) return;
      const context = this.deps.createContext();
      this.context = context;
      this.player = createScheduler(context, context.destination, () => this.loadedBlocks());
    }
    if (this.context!.state === 'suspended') {
      void this.context!.resume();
      return;
    }
    if (this.playedVersion !== this.version) {
      this.player.silence();
      this.playedVersion = this.version;
    }
    this.player.follow(true, clockSec);
  }

  private monitorOff = false;

  /** Turns the live speakers off or on, without touching the clips. */
  setMonitorOff(off: boolean): void {
    this.monitorOff = off;
    if (off) this.player?.silence();
  }

  /** Silences everything without forgetting the clips (timeline closed). */
  pausePlayback(): void {
    this.player?.silence();
  }

  private loadedBlocks(): LoadedBlock[] {
    return this.clips.flatMap((c) => {
      const buffer = this.assets.get(c.assetId)?.buffer;
      return buffer ? [{ buffer, startSec: c.startTimeSec, sourceOffsetSec: c.sourceOffsetSec, durationSec: c.durationSec, fadeInSec: c.fadeInSec, fadeOutSec: c.fadeOutSec, gain: c.gain }] : [];
    });
  }

  private describe(c: AudioClip): GuideClip {
    const a = this.assets.get(c.assetId);
    return { ...c, name: a?.name ?? 'audio', path: a?.path, status: a?.status ?? 'missing', peaks: a?.peaks ?? [], assetDurationSec: a?.durationSec ?? 0 };
  }

  private replace(next: AudioClip): void {
    this.clips = this.clips.map((c) => (c.id === next.id ? next : c));
    this.changed();
  }

  private changed(): void {
    this.version++;
  }
}
