/**
 * Canvas video export (Falcon, 2026-10-24: "export feature to mp4").
 * Records the FluxBoard canvas ONLY (no ribbon/panels) with the
 * browser's MediaRecorder at 30fps. MP4 (H.264) is tried first -- the
 * engine usually encodes it in hardware and CapCut takes it happily --
 * and WebM is the fallback when the webview can't make MP4.
 */
export interface CanvasRecording {
  mime: string;
  ext: 'mp4' | 'webm';
  /** True once the encoder has delivered picture data (not just a header). */
  hasOutput: () => boolean;
  /** Stops recording and resolves with the finished video. */
  stop: () => Promise<Blob>;
}

const CANDIDATES = [
  'video/mp4;codecs=avc1.640028',
  'video/mp4;codecs=avc1.42E01E',
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

/** Output formats (Falcon, 2026-10-24: "shorts and typical youtube
 * video"). 'window' records exactly what the canvas shows; the other
 * two crop the canvas (centered, no distortion) to the aspect ratio
 * and scale to the exact size, so a Short is 1080x1920 and a normal
 * video is 1920x1080. */
export type VideoFormat = 'window' | 'short' | 'youtube';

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

const warmed = new Set<VideoFormat>();
const WARM_UP_LIMIT_MS = 6000;
/** More than a container header on its own. */
const WARM_UP_MIN_BYTES = 4096;

/** The first H.264 encoder of a session can take longer to start than a
 * short recording lasts, leaving an empty file. Runs ONE throwaway
 * recording at the export size until picture data comes out, once per
 * format. (Restarting it instead keeps aborting a half-started encoder.)
 * Resolves false if nothing arrived in time -- still worth recording. */
export async function warmUpEncoder(source: HTMLCanvasElement, format: VideoFormat): Promise<boolean> {
  if (warmed.has(format)) return true;
  const rec = startCanvasRecording(source, format);
  if (!rec) return false;
  const startedAt = performance.now();
  while (!rec.hasOutput() && performance.now() - startedAt < WARM_UP_LIMIT_MS) {
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  const got = rec.hasOutput();
  await rec.stop();
  if (got) warmed.add(format);
  return got;
}

export function startCanvasRecording(
  source: HTMLCanvasElement,
  format: VideoFormat = 'window',
  fps = 30,
): CanvasRecording | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof source.captureStream !== 'function') return undefined;
  const fixed = VIDEO_FORMATS[format];
  const outW = fixed.width ?? Math.max(2, Math.floor(source.width / 2) * 2);
  const outH = fixed.height ?? Math.max(2, Math.floor(source.height / 2) * 2);
  const bitsPerSecond = outW * outH > 1_500_000 ? 12_000_000 : 8_000_000;
  for (const mime of CANDIDATES) {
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
      const ratio = outW / outH;
      // Steady frame rate: draw + push exactly one frame every 1/fps
      // seconds (captureStream(0) + requestFrame) instead of letting
      // the recorder grab whatever the screen refresh produces (that
      // gave a "60 fps" label with ~30 irregular frames).
      const frameMs = 1000 / fps;
      let lastFrameAt = -Infinity;
      let track: (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
      const draw = (now: number): void => {
        if (now - lastFrameAt >= frameMs - 2) {
          lastFrameAt = now;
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
      const chunks: Blob[] = [];
      let bytes = 0;
      const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bitsPerSecond });
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
        bytes += e.data.size;
      };
      recorder.start(1000);
      const stopDrawing = (): void => cancelAnimationFrame(raf);
      const baseMime = mime.split(';')[0]!;
      return {
        mime,
        ext: baseMime === 'video/mp4' ? 'mp4' : 'webm',
        hasOutput: () => {
          if (bytes > WARM_UP_MIN_BYTES) return true;
          if (recorder.state === 'recording') recorder.requestData();
          return false;
        },
        stop: () =>
          new Promise<Blob>((resolve) => {
            recorder.onstop = () => {
              stopDrawing();
              stream.getTracks().forEach((t) => t.stop());
              resolve(new Blob(chunks, { type: baseMime }));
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
