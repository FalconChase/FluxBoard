/**
 * Canvas video export (Falcon, 2026-10-24: "export feature to mp4").
 * Records the FluxBoard canvas ONLY (no ribbon/panels) with the
 * browser's MediaRecorder at the chosen frame rate and quality, plus an
 * audio track when one is given
 * (exportAudio.ts). MP4 (H.264, with AAC sound) is tried first -- the
 * engine usually encodes it in hardware and CapCut takes it happily --
 * and WebM (VP9/Opus) is the fallback when the webview can't make MP4.
 */
import { diskSpool, tauriSpoolFiles, type FinishedTake, type RecordingSpool, type VideoExt } from './recordingSpool';

export interface CanvasRecording {
  mime: string;
  ext: 'mp4' | 'webm';
  /** True once the encoder has delivered picture data (not just a header). */
  hasOutput: () => boolean;
  /** Stops recording and resolves once the whole video is stored. */
  stop: () => Promise<FinishedTake>;
}

export type ExportQuality = 'standard' | 'high' | 'master';

export const EXPORT_QUALITIES: Record<ExportQuality, { label: string; videoBps: number }> = {
  standard: { label: 'Standard (8 Mbps)', videoBps: 8_000_000 },
  high: { label: 'High / YouTube (18 Mbps)', videoBps: 18_000_000 },
  master: { label: 'Master (35 Mbps)', videoBps: 35_000_000 },
};

export type ExportFps = 30 | 60;
export const EXPORT_FPS: readonly ExportFps[] = [30, 60];

export interface ExportSettings {
  quality: ExportQuality;
  fps: ExportFps;
}

export const DEFAULT_EXPORT_SETTINGS: ExportSettings = { quality: 'high', fps: 60 };

export const AUDIO_BITS_PER_SECOND = 192_000;

/** Size in MB of `durationSec` at those bitrates (audioBps 0 = silent). */
export function estimateSizeMb(videoBps: number, audioBps: number, durationSec: number): number {
  return ((videoBps + audioBps) * Math.max(0, durationSec)) / 8 / (1024 * 1024);
}

/** [level as written in the codec string, max macroblocks per frame, max
 * macroblocks per second, max High-profile bits per second] */
const H264_LEVELS: readonly [string, number, number, number][] = [
  ['28', 8192, 245_760, 25_000_000],
  ['29', 8192, 245_760, 62_500_000],
  ['2A', 8704, 522_240, 62_500_000],
  ['33', 36_864, 983_040, 300_000_000],
  ['34', 36_864, 2_073_600, 300_000_000],
];

/** Lowest H.264 level that allows this picture size, rate and bitrate:
 * 1080p needs more than the usual 4.0 at 60fps or above 25 Mbps. */
export function h264Level(width: number, height: number, fps: number, videoBps: number): string {
  const frame = Math.ceil(width / 16) * Math.ceil(height / 16);
  const fit = H264_LEVELS.find(([, maxFrame, maxRate, maxBps]) => frame <= maxFrame && frame * fps <= maxRate && videoBps <= maxBps);
  return fit ? fit[0] : '34';
}

/** Recorder types to try, best first. */
export function recorderCandidates(withAudio: boolean, level = '28'): readonly string[] {
  const sound = withAudio ? ',mp4a.40.2' : '';
  const mp4 = [`avc1.6400${level}`, `avc1.42E0${level}`, 'avc1'].map((video) => `video/mp4;codecs=${video}${sound}`);
  const webm = ['vp9', 'vp8'].map((video) => `video/webm;codecs=${video}${withAudio ? ',opus' : ''}`);
  return [...mp4, ...(withAudio ? [] : ['video/mp4']), ...webm, 'video/webm'];
}

/** Paces output frames off the screen's refresh: given the time the next
 * frame is due, returns the following due time if one should be taken now,
 * else null. Keeps the average at 1000 / frameMs on any refresh rate. */
export function takeFrame(nowMs: number, dueMs: number, frameMs: number): number | null {
  if (nowMs < dueMs - 2) return null;
  const next = dueMs + frameMs;
  // After a stall (or on the first frame), restart the pace from now.
  return next < nowMs ? nowMs + frameMs : next;
}

/** Output formats (Falcon, 2026-10-24: "shorts and typical youtube
 * video"). 'window' records exactly what the canvas shows; the other
 * two crop the canvas (centered, no distortion) to the aspect ratio
 * and scale to the exact size, so a Short is 1080x1920 and a normal
 * video is 1920x1080. */
export type VideoFormat = 'window' | 'short' | 'youtube';

/** What the app starts in, and returns to for every new or opened board.
 * 9:16 is only used when picked in the ribbon or carried by a template. */
export const DEFAULT_VIDEO_FORMAT: VideoFormat = 'youtube';

export const VIDEO_FORMATS: Record<VideoFormat, { label: string; width: number; height: number } | { label: string; width?: undefined; height?: undefined }> = {
  window: { label: 'Match window' },
  short: { label: 'YouTube Short (9:16, 1080×1920)', width: 1080, height: 1920 },
  youtube: { label: 'YouTube video (16:9, 1920×1080)', width: 1920, height: 1080 },
};

/** Aspect ratio (w/h) of a fixed format, or undefined for 'window'. */
export function videoFormatRatio(format: VideoFormat): number | undefined {
  const f = VIDEO_FORMATS[format];
  return f.width && f.height ? f.width / f.height : undefined;
}

/** Largest centered crop of a (cw x ch) source with aspect `ratio`. */
export function centeredCrop(cw: number, ch: number, ratio: number): { sx: number; sy: number; sw: number; sh: number } {
  const sw = Math.min(cw, ch * ratio);
  const sh = sw / ratio;
  return { sx: (cw - sw) / 2, sy: (ch - sh) / 2, sw, sh };
}

export interface CaptureSize {
  width: number;
  height: number;
}

/** Pixel size the canvas renders at while recording. Fixed formats use
 * their exact output size; 'window' keeps the on-screen resolution,
 * rounded down to the even dimensions H.264 needs. */
export function captureSize(format: VideoFormat, cssW: number, cssH: number, dpr: number): CaptureSize {
  const fixed = VIDEO_FORMATS[format];
  if (fixed.width && fixed.height) return { width: fixed.width, height: fixed.height };
  const even = (n: number): number => Math.max(2, Math.floor((n * dpr) / 2) * 2);
  return { width: even(cssW), height: even(cssH) };
}

/** Drawing transform that puts the centered export frame of a
 * (cssW x cssH) view onto the whole of an output-sized canvas, so the
 * recording is rendered natively instead of being upscaled. */
export function captureLayout(cssW: number, cssH: number, size: CaptureSize): { scale: number; offsetX: number; offsetY: number } {
  const crop = centeredCrop(cssW, cssH, size.width / size.height);
  const scale = size.width / crop.sw;
  return { scale, offsetX: -crop.sx * scale, offsetY: -crop.sy * scale };
}

const warmed = new Set<string>();
const WARM_UP_LIMIT_MS = 6000;
/** More than a container header on its own. */
const WARM_UP_MIN_BYTES = 4096;

/** The first H.264 encoder of a session can take longer to start than a
 * short recording lasts, leaving an empty file. Runs ONE throwaway
 * recording at the export size until picture data comes out, once per
 * format and settings. (Restarting it instead keeps aborting a half-started
 * encoder.) Resolves false if nothing arrived in time -- still worth
 * recording. */
export async function warmUpEncoder(source: HTMLCanvasElement, format: VideoFormat, settings: ExportSettings): Promise<boolean> {
  const key = `${format} ${settings.quality} ${settings.fps}`;
  if (warmed.has(key)) return true;
  const rec = startCanvasRecording(source, format, settings);
  if (!rec) return false;
  const startedAt = performance.now();
  while (!rec.hasOutput() && performance.now() - startedAt < WARM_UP_LIMIT_MS) {
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  const got = rec.hasOutput();
  await rec.stop();
  if (got) warmed.add(key);
  return got;
}

export function startCanvasRecording(
  source: HTMLCanvasElement,
  format: VideoFormat = 'window',
  settings: ExportSettings = DEFAULT_EXPORT_SETTINGS,
  /** Recorded alongside the picture; the caller owns and stops it. */
  audioTrack?: MediaStreamTrack,
  /** Given for a take that will be saved: it then goes to disk as it records. */
  saveName?: string,
): CanvasRecording | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof source.captureStream !== 'function') return undefined;
  const fixed = VIDEO_FORMATS[format];
  const outW = fixed.width ?? Math.max(2, Math.floor(source.width / 2) * 2);
  const outH = fixed.height ?? Math.max(2, Math.floor(source.height / 2) * 2);
  const { fps } = settings;
  const bitsPerSecond = EXPORT_QUALITIES[settings.quality].videoBps;
  const level = h264Level(outW, outH, fps, bitsPerSecond);
  for (const mime of recorderCandidates(audioTrack !== undefined, level)) {
    if (!MediaRecorder.isTypeSupported(mime)) continue;
    let raf = 0;
    try {
      // Always record from an offscreen canvas of the exact output size
      // (even dimensions, which H.264 needs) that mirrors the source.
      const out = document.createElement('canvas');
      out.width = outW;
      out.height = outH;
      const octx = out.getContext('2d');
      if (!octx) return undefined;
      octx.imageSmoothingEnabled = true;
      octx.imageSmoothingQuality = 'high';
      const ratio = outW / outH;
      // Steady frame rate: draw + push exactly one frame every 1/fps
      // seconds (captureStream(0) + requestFrame) instead of letting
      // the recorder grab whatever the screen refresh produces (that
      // gave a "60 fps" label with ~30 irregular frames).
      const frameMs = 1000 / fps;
      let dueAt = -Infinity;
      let track: (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
      const draw = (now: number): void => {
        const next = takeFrame(now, dueAt, frameMs);
        if (next !== null) {
          dueAt = next;
          const { sx, sy, sw, sh } = centeredCrop(source.width, source.height, ratio);
          octx.drawImage(source, sx, sy, sw, sh, 0, 0, outW, outH);
          track?.requestFrame?.();
        }
        raf = requestAnimationFrame(draw);
      };
      let stream = out.captureStream(0);
      track = stream.getVideoTracks()[0] as typeof track;
      if (!track?.requestFrame) {
        // Webview without manual frames: let the stream sample at fps.
        stream.getTracks().forEach((t) => t.stop());
        track = undefined;
        stream = out.captureStream(fps);
      }
      raf = requestAnimationFrame(draw);
      let bytes = 0;
      if (audioTrack) stream.addTrack(audioTrack);
      const recorder = new MediaRecorder(stream, {
        mimeType: mime,
        videoBitsPerSecond: bitsPerSecond,
        ...(audioTrack ? { audioBitsPerSecond: AUDIO_BITS_PER_SECOND } : {}),
      });
      const baseMime = mime.split(';')[0]!;
      const ext: VideoExt = baseMime === 'video/mp4' ? 'mp4' : 'webm';
      let spool: RecordingSpool | undefined;
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) spool?.write(e.data);
        bytes += e.data.size;
      };
      recorder.start(1000);
      // Made only once the recorder is running, so a rejected format leaves no file.
      const memory = memorySpool(baseMime, ext);
      spool = saveName !== undefined && '__TAURI_INTERNALS__' in window ? diskSpool(tauriSpoolFiles(), saveName, ext, memory) : memory;
      const stopDrawing = (): void => cancelAnimationFrame(raf);
      return {
        mime,
        ext,
        hasOutput: () => {
          if (bytes > WARM_UP_MIN_BYTES) return true;
          if (recorder.state === 'recording') recorder.requestData();
          return false;
        },
        stop: () =>
          new Promise<FinishedTake>((resolve) => {
            recorder.onstop = () => {
              stopDrawing();
              stream.getVideoTracks().forEach((t) => t.stop());
              resolve(spool!.finish());
            };
            recorder.stop();
          }),
      };
    } catch (err) {
      cancelAnimationFrame(raf);
      console.warn(`FluxBoard: recording as ${mime} failed, trying the next format`, err);
    }
  }
  return undefined;
}

/** Keeps a recording in memory: the browser build, and the fallback when
 * the desktop app cannot open a file. */
function memorySpool(type: string, ext: VideoExt): RecordingSpool {
  const chunks: Blob[] = [];
  return {
    write: (chunk) => void chunks.push(chunk),
    finish: async () => {
      const blob = new Blob(chunks, { type });
      return { size: blob.size, save: async (name) => ({ saved: await saveRecording(name, blob, ext) }) };
    },
  };
}

/** Asks where to save `<name>.<ext>` and writes the video there.
 * Returns the saved path (or the file name for a plain browser
 * download), or undefined if cancelled. */
export async function saveRecording(name: string, blob: Blob, ext: 'mp4' | 'webm'): Promise<string | undefined> {
  const safe = name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'fluxboard';
  const fileName = `${safe}.${ext}`;
  if ('__TAURI_INTERNALS__' in window) {
    try {
      const dialog = await import('@tauri-apps/plugin-dialog');
      const fs = await import('@tauri-apps/plugin-fs');
      const path = await dialog.save({
        defaultPath: fileName,
        filters: [{ name: ext === 'mp4' ? 'MP4 video' : 'WebM video', extensions: [ext] }],
      });
      if (!path) return undefined;
      await fs.writeFile(path, new Uint8Array(await blob.arrayBuffer()));
      return path;
    } catch (err) {
      console.error('FluxBoard: saving the recording failed', err);
      return undefined;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return fileName;
}
