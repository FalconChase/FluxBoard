/**
 * Fast offline video export. Instead of playing the video in real time and
 * recording it (MediaRecorder, "Record from Start"), the caller steps a
 * virtual clock a fixed 1/fps per frame and this module hands every drawn
 * canvas frame to a WebCodecs H.264 encoder and muxes it, with the guide audio
 * mixed offline, straight into an .mp4 -- as fast as the machine can render.
 */
import { AudioBufferSource, BufferTarget, CanvasSource, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, Mp4OutputFormat, Output, StreamTarget } from 'mediabunny';
import { renderAudioMix, type ExportAudioSource } from './exportAudio';
import { mixInto, type OneShot, type SfxTrack } from '../skin/sfx';
import { AUDIO_BITS_PER_SECOND, centeredCrop, EXPORT_QUALITIES, VIDEO_FORMATS, type ExportSettings, type VideoFormat } from './videoExport';

const AUDIO_RATE = 48_000;
/** Sound is fed to the file in pieces this long, interleaved with the picture. */
const AUDIO_SLICE_SEC = 1;

export const frameCount = (durationSec: number, fps: number): number => Math.max(1, Math.ceil(durationSec * fps - 1e-6));
export const frameTimeSec = (index: number, fps: number): number => index / fps;

/** Audio slice `n` of a buffer of `length` samples: [start, end) in samples. */
export function audioSlice(n: number, length: number, rate = AUDIO_RATE, sliceSec = AUDIO_SLICE_SEC): [number, number] | null {
  const start = Math.round(n * sliceSec * rate);
  if (start >= length) return null;
  return [start, Math.min(length, Math.round((n + 1) * sliceSec * rate))];
}

/** Whole slices of sound that should already be in the file once the video has reached `videoSec`. */
export const slicesDueBy = (videoSec: number, sliceSec = AUDIO_SLICE_SEC): number => Math.floor(videoSec / sliceSec + 1e-9) + 1;

/** With node sounds, a slice goes into the file only once the picture has
 * passed all of it, so no effect can still be on its way into it. */
export const finishedSlicesBy = (videoSec: number, sliceSec = AUDIO_SLICE_SEC): number => slicesDueBy(videoSec, sliceSec) - 1;

/** Time spent per stage, in ms, summed over the whole export. */
export interface ExportTimings {
  drawMs: number;
  encodeAddMs: number;
  yieldMs: number;
  audioMs: number;
}

/** "draw 62% · encode 31% · yield 4% · audio 3%" */
export function describeTimings(t: ExportTimings): string {
  const total = Math.max(1, t.drawMs + t.encodeAddMs + t.yieldMs + t.audioMs);
  const pct = (ms: number): string => `${Math.round((ms / total) * 100)}%`;
  return `draw ${pct(t.drawMs)} · encode ${pct(t.encodeAddMs)} · yield ${pct(t.yieldMs)} · audio ${pct(t.audioMs)}`;
}

/** Hands control back to the event loop without a timer, so a minimized or
 * covered window (where timers are throttled to about 1 s) can't slow the export. */
export function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(0);
  });
}

/** Frames between UI updates: once per video second at 60 fps. */
export const PROGRESS_EVERY_FRAMES = 60;
/** Frames between yields to the event loop (progress, Cancel). */
export const YIELD_EVERY_FRAMES = 15;

/** Where the draw time goes inside the canvas, summed over the export (filled by FluxCanvas). */
export const drawProfile = { frames: 0, totalMs: 0, annotationsMs: 0, appMs: 0 };
export const resetDrawProfile = (): void => {
  drawProfile.frames = drawProfile.totalMs = drawProfile.annotationsMs = drawProfile.appMs = 0;
};
/** "per frame: draw 9.1 ms (pictures & text 6.2, app logic 0.8)" */
export function describeDrawProfile(): string {
  const n = Math.max(1, drawProfile.frames);
  const f = (ms: number): string => (ms / n).toFixed(1);
  return `per frame: draw ${f(drawProfile.totalMs)} ms (pictures & text ${f(drawProfile.annotationsMs)}, app logic ${f(drawProfile.appMs)})`;
}

/** "8 min 20 s", "45 s" */
export function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  return m > 0 ? `${m} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`;
}

/** Blends the frame rate of the latest stretch into the running estimate, so the
 * time left follows the speed of the scenes being drawn now without jumping about. */
export function smoothRate(previous: number | null, latest: number, weight = 0.3): number {
  return previous === null ? latest : previous * (1 - weight) + latest * weight;
}

/** Measured on a 1080p60 H.264 test: asking for hardware with 'quality' latency ran at
 * about 32 fps, while leaving the choice to the browser with 'realtime' ran at 40-46 fps.
 * So the browser picks the encoder, and the speed mode is 'realtime'. */
export type Acceleration = 'no-preference';
export const chooseAcceleration = async (): Promise<Acceleration> => 'no-preference';

export interface SaveTarget {
  target: BufferTarget | StreamTarget;
  /** Closes the file; resolves with where it went (or the name for a browser download). */
  finish: () => Promise<string | undefined>;
  /** Closes and gives up (a partial file may remain on disk). */
  abort: () => Promise<void>;
}

/** Asks where to save, then opens that file for writing. undefined = cancelled. */
export async function chooseSaveTarget(name: string): Promise<SaveTarget | undefined> {
  const safe = name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'fluxboard';
  const fileName = `${safe}.mp4`;
  if ('__TAURI_INTERNALS__' in window) {
    const dialog = await import('@tauri-apps/plugin-dialog');
    const fs = await import('@tauri-apps/plugin-fs');
    const path = await dialog.save({ defaultPath: fileName, filters: [{ name: 'MP4 video', extensions: ['mp4'] }] });
    if (!path) return undefined;
    try {
      const handle = await fs.open(path, { write: true, create: true, truncate: true });
      const writable = new WritableStream<{ type: 'write'; data: Uint8Array; position: number }>({
        async write(chunk) {
          await handle.seek(chunk.position, fs.SeekMode.Start);
          let at = 0;
          while (at < chunk.data.length) at += await handle.write(chunk.data.subarray(at));
        },
      });
      const closeHandle = () => handle.close().catch(() => undefined);
      return {
        target: new StreamTarget(writable as WritableStream<never>, { chunked: true }),
        finish: async () => {
          await closeHandle();
          return path;
        },
        abort: async () => {
          await closeHandle();
        },
      };
    } catch (err) {
      // Writing straight to the file isn't allowed here: build it in memory and save it once at the end.
      console.warn('FluxBoard: streaming to the file failed, saving from memory instead', err);
      const target = new BufferTarget();
      return {
        target,
        finish: async () => {
          if (!target.buffer) return undefined;
          await fs.writeFile(path, new Uint8Array(target.buffer));
          return path;
        },
        abort: async () => undefined,
      };
    }
  }
  const target = new BufferTarget();
  return {
    target,
    finish: async () => {
      if (!target.buffer) return undefined;
      const url = URL.createObjectURL(new Blob([target.buffer], { type: 'video/mp4' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      return fileName;
    },
    abort: async () => undefined,
  };
}

export interface OfflineExportOptions {
  canvas: HTMLCanvasElement;
  format: VideoFormat;
  settings: ExportSettings;
  durationSec: number;
  /** Sound to mix in; empty for a silent video. */
  audio: readonly ExportAudioSource[];
  /** Node sound effects, added to the mix while the frames are drawn. */
  sfx?: SfxTrack;
  /** Sounds at known times (scene changes), added to the mix before encoding. */
  oneShots?: readonly OneShot[];
  save: SaveTarget;
  /** Moves the board to `timeSec` and draws it into `canvas`. */
  renderFrame: (index: number, timeSec: number) => Promise<void> | void;
  onProgress: (frame: number, total: number, stats: string, etaSec: number) => void;
  isCancelled: () => boolean;
}

export interface OfflineExportResult {
  cancelled: boolean;
  path?: string;
  frames: number;
  /** What the sound was encoded with, or why there is none. */
  audio: 'aac' | 'opus' | 'none' | 'unavailable';
  videoCodec: string;
  seconds: number;
  acceleration: Acceleration;
  timings: ExportTimings;
}

/** Encodes the whole video. Throws if the webview can't encode video at all. */
export async function runOfflineExport(o: OfflineExportOptions): Promise<OfflineExportResult> {
  const startedAt = performance.now();
  const fixed = VIDEO_FORMATS[o.format];
  const outW = fixed.width ?? Math.max(2, Math.floor(o.canvas.width / 2) * 2);
  const outH = fixed.height ?? Math.max(2, Math.floor(o.canvas.height / 2) * 2);
  const { fps } = o.settings;
  const bitrate = EXPORT_QUALITIES[o.settings.quality].videoBps;
  const videoCodec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width: outW, height: outH, bitrate });
  if (!videoCodec) throw new Error('This window cannot encode video (WebCodecs H.264/VP9 unavailable)');

  // The picture comes straight off the canvas when it already is the export size.
  let frameCanvas: HTMLCanvasElement = o.canvas;
  let copy: CanvasRenderingContext2D | null = null;
  if (o.canvas.width !== outW || o.canvas.height !== outH) {
    frameCanvas = document.createElement('canvas');
    frameCanvas.width = outW;
    frameCanvas.height = outH;
    copy = frameCanvas.getContext('2d');
    if (!copy) throw new Error('Could not create the export frame');
    copy.imageSmoothingQuality = 'high';
  }

  const acceleration = await chooseAcceleration();
  console.info(`FluxBoard export: ${videoCodec.toUpperCase()} ${outW}x${outH} @ ${fps} fps, ${(bitrate / 1e6).toFixed(0)} Mbps, encoder: browser's choice, realtime mode`);
  const timings: ExportTimings = { drawMs: 0, encodeAddMs: 0, yieldMs: 0, audioMs: 0 };
  resetDrawProfile();
  const total = frameCount(o.durationSec, fps);
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target: o.save.target });
  const video = new CanvasSource(frameCanvas, { codec: videoCodec, bitrate, keyFrameInterval: 2, hardwareAcceleration: acceleration, latencyMode: 'realtime' });
  output.addVideoTrack(video, { frameRate: fps });

  let audioKind: OfflineExportResult['audio'] = 'none';
  let mix: AudioBuffer | undefined;
  let audioSource: AudioBufferSource | undefined;
  if (o.audio.length > 0 || o.sfx || o.oneShots?.length) {
    const codec = await getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: 2, sampleRate: AUDIO_RATE, bitrate: AUDIO_BITS_PER_SECOND });
    if (codec) {
      const mixStart = performance.now();
      mix = await renderAudioMix(o.audio, total / fps, AUDIO_RATE);
      const mixed = mix;
      const channels = Array.from({ length: mixed.numberOfChannels }, (_, c) => mixed.getChannelData(c));
      for (const shot of o.oneShots ?? []) mixInto(channels, shot.samples, Math.round(shot.atSec * AUDIO_RATE), shot.level);
      o.sfx?.attach(channels, AUDIO_RATE);
      timings.audioMs += performance.now() - mixStart;
      audioSource = new AudioBufferSource({ codec, bitrate: AUDIO_BITS_PER_SECOND });
      output.addAudioTrack(audioSource);
      audioKind = codec === 'aac' ? 'aac' : 'opus';
    } else {
      audioKind = 'unavailable';
    }
  }

  const slice = (n: number): AudioBuffer | null => {
    if (!mix) return null;
    const range = audioSlice(n, mix.length, AUDIO_RATE);
    if (!range) return null;
    const out = new AudioBuffer({ length: range[1] - range[0], sampleRate: AUDIO_RATE, numberOfChannels: mix.numberOfChannels });
    for (let c = 0; c < mix.numberOfChannels; c++) out.copyToChannel(mix.getChannelData(c).subarray(range[0], range[1]), c);
    return out;
  };

  await output.start();
  let sliceNext = 0;
  let done = 0;
  let stage = 'starting';
  let rate: number | null = null;
  let lapAt = performance.now();
  let lapFrames = 0;
  const now = (): number => performance.now();
  const heapMb = (): string => {
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    return mem ? `, ${Math.round(mem.usedJSHeapSize / 1048576)} MB heap` : '';
  };
  const finishedTimings = (): number => (now() - startedAt) / 1000;
  try {
    for (let i = 0; i < total; i++) {
      if (o.isCancelled()) {
        await output.cancel();
        await o.save.abort();
        return { cancelled: true, frames: i, audio: audioKind, videoCodec, seconds: finishedTimings(), acceleration, timings };
      }
      const t = frameTimeSec(i, fps);
      stage = 'drawing';
      let mark = now();
      o.sfx?.setTime(t);
      await o.renderFrame(i, t);
      if (copy) {
        const { sx, sy, sw, sh } = centeredCrop(o.canvas.width, o.canvas.height, outW / outH);
        copy.drawImage(o.canvas, sx, sy, sw, sh, 0, 0, outW, outH);
      }
      timings.drawMs += now() - mark;
      stage = 'encoding';
      mark = now();
      await video.add(t, 1 / fps);
      done = i + 1;
      // Keep the sound level with the picture, so the file stays interleaved.
      while (audioSource && sliceNext < (o.sfx ? finishedSlicesBy(t) : slicesDueBy(t))) {
        const part = slice(sliceNext++);
        if (!part) break;
        await audioSource.add(part);
      }
      timings.encodeAddMs += now() - mark;
      if (done % PROGRESS_EVERY_FRAMES === 0 || done === total) {
        const at = now();
        const secs = Math.max(0.001, (at - startedAt) / 1000);
        const lapSec = Math.max(0.001, (at - lapAt) / 1000);
        rate = smoothRate(rate, (done - lapFrames) / lapSec);
        lapAt = at;
        lapFrames = done;
        o.onProgress(done, total, `${(done / secs).toFixed(0)} frames/s · ${describeTimings(timings)} · ${describeDrawProfile()}`, (total - done) / Math.max(1, rate));
      }
      if (done % YIELD_EVERY_FRAMES === 0) {
        stage = 'yielding';
        mark = now();
        await yieldToEventLoop();
        timings.yieldMs += now() - mark;
      }
    }
    stage = 'finishing the file';
    const tail = now();
    while (audioSource) {
      const part = slice(sliceNext++);
      if (!part) break;
      await audioSource.add(part);
    }
    await output.finalize();
    timings.encodeAddMs += now() - tail;
  } catch (err) {
    await output.cancel().catch(() => undefined);
    await o.save.abort();
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(`stopped at frame ${(done + 1).toLocaleString()} of ${total.toLocaleString()} (${frameTimeSec(done, fps).toFixed(1)} s) while ${stage}${heapMb()}: ${reason}`);
  }
  const path = await o.save.finish();
  return { cancelled: false, path, frames: done, audio: audioKind, videoCodec, seconds: finishedTimings(), acceleration, timings };
}
