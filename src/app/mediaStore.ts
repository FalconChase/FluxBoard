/**
 * Loads the pictures behind media overlays and hands the canvas the right one
 * for a point in time. Desktop: picked files are copied into the app's data
 * folder (media/), so moving the original doesn't break the board.
 */
import { clipTime, frameIndexAt, MEDIA_FILE_EXTENSIONS, mediaKindOf, type MediaSettings, type MediaType } from './overlayEffects';

const MEDIA_DIR = 'media';
const GIF_MAX_FRAMES = 600;
/** How far a playing video may drift from the Timeline before it is re-seeked. */
const VIDEO_DRIFT_SEC = 0.25;

function inTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export interface PickedMedia {
  name: string;
  bytes: Uint8Array;
  path?: string;
}

/** Lets the user pick one image, GIF or video. null if cancelled. */
export async function pickMediaFile(): Promise<PickedMedia | null> {
  if (inTauri()) {
    const dialog = await import('@tauri-apps/plugin-dialog');
    const fs = await import('@tauri-apps/plugin-fs');
    const path = await dialog.open({ multiple: false, directory: false, filters: [{ name: 'Image, GIF or video', extensions: MEDIA_FILE_EXTENSIONS }] });
    if (typeof path !== 'string') return null;
    return { name: path.split(/[\\/]/).pop() || path, bytes: await fs.readFile(path), path };
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = MEDIA_FILE_EXTENSIONS.map((e) => `.${e}`).join(',');
    input.onchange = async () => {
      const f = input.files?.[0];
      resolve(f ? { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) } : null);
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export interface MediaPicture {
  source: CanvasImageSource;
  width: number;
  height: number;
}

interface Loaded {
  status: 'loading' | 'ready' | 'missing';
  done: Promise<void>;
  image?: HTMLImageElement;
  frames?: { bitmap: ImageBitmap; durationSec: number }[];
  video?: HTMLVideoElement;
  url?: string;
}

interface GifDecoder {
  tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } | null };
  completed: Promise<void>;
  decode(options: { frameIndex: number }): Promise<{ image: VideoFrame }>;
  close(): void;
}

async function decodeGif(bytes: Uint8Array): Promise<Loaded['frames']> {
  const Decoder = (globalThis as unknown as { ImageDecoder?: new (init: { data: Uint8Array; type: string }) => GifDecoder }).ImageDecoder;
  if (!Decoder) return undefined;
  const decoder = new Decoder({ data: bytes, type: 'image/gif' });
  try {
    await decoder.tracks.ready;
    await decoder.completed;
    const count = Math.min(decoder.tracks.selectedTrack?.frameCount ?? 0, GIF_MAX_FRAMES);
    const frames: NonNullable<Loaded['frames']> = [];
    for (let i = 0; i < count; i++) {
      const { image } = await decoder.decode({ frameIndex: i });
      // Browsers play a delay of 10ms or less as 100ms.
      const us = image.duration ?? 0;
      frames.push({ bitmap: await createImageBitmap(image), durationSec: us > 10_000 ? us / 1e6 : 0.1 });
      image.close();
    }
    return frames.length > 0 ? frames : undefined;
  } finally {
    decoder.close();
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('unreadable image'));
    img.src = url;
  });
}

function loadVideo(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.onloadeddata = () => resolve(video);
    video.onerror = () => reject(new Error('unreadable video'));
    video.src = url;
  });
}

async function readBytes(media: MediaSettings): Promise<Uint8Array> {
  if (media.dataUrl) return new Uint8Array(await (await fetch(media.dataUrl)).arrayBuffer());
  const fs = await import('@tauri-apps/plugin-fs');
  if (media.file) {
    try {
      return await fs.readFile(`${MEDIA_DIR}/${media.file}`, { baseDir: fs.BaseDirectory.AppData });
    } catch {
      // fall back to where it was picked from
    }
  }
  if (!media.sourcePath) throw new Error('no file');
  return fs.readFile(media.sourcePath);
}

export class MediaStore {
  private items = new Map<string, Loaded>();
  private used = new Set<string>();

  /** Starts loading if needed; resolves once it is ready or known missing. */
  load(media: MediaSettings): Promise<void> {
    return this.entry(media).done;
  }

  status(media: MediaSettings): Loaded['status'] {
    return this.entry(media).status;
  }

  private entry(media: MediaSettings): Loaded {
    const known = this.items.get(media.id);
    if (known) return known;
    const item: Loaded = { status: 'loading', done: Promise.resolve() };
    this.items.set(media.id, item);
    item.done = this.read(media, item).then(
      () => void (item.status = 'ready'),
      () => void (item.status = 'missing'),
    );
    return item;
  }

  private async read(media: MediaSettings, item: Loaded): Promise<void> {
    const bytes = await readBytes(media);
    const mime = mediaKindOf(media.name)?.mime ?? 'application/octet-stream';
    if (media.type === 'gif') item.frames = await decodeGif(bytes);
    if (item.frames) return;
    item.url = URL.createObjectURL(new Blob([bytes.slice().buffer as ArrayBuffer], { type: mime }));
    if (media.type === 'video') item.video = await loadVideo(item.url);
    else item.image = await loadImage(item.url);
  }

  /** The picture at `localSec` of the overlay's window; null until loaded.
   * `playing` = the Timeline clock is running, so a video plays along. */
  picture(media: MediaSettings, localSec: number, playing: boolean): MediaPicture | null {
    const item = this.entry(media);
    if (item.status !== 'ready') return null;
    if (item.frames) {
      const at = frameIndexAt(item.frames.map((f) => f.durationSec), localSec, media.loop);
      const bitmap = item.frames[at]!.bitmap;
      return { source: bitmap, width: bitmap.width, height: bitmap.height };
    }
    if (item.image) return { source: item.image, width: item.image.naturalWidth, height: item.image.naturalHeight };
    const video = item.video;
    if (!video) return null;
    this.used.add(media.id);
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const target = clipTime(localSec, duration, media.loop);
    const moving = playing && (media.loop || localSec < duration);
    const drift = Math.abs(video.currentTime - target);
    if (moving) {
      if (drift > VIDEO_DRIFT_SEC && !video.seeking) video.currentTime = target;
      if (video.paused) void video.play().catch(() => undefined);
    } else {
      if (!video.paused) video.pause();
      if (drift > 0.03 && !video.seeking) video.currentTime = target;
    }
    return { source: video, width: video.videoWidth, height: video.videoHeight };
  }

  /** Called after each drawn frame: videos no longer on screen stop and go
   * back to their first picture, ready for their next appearance. */
  endFrame(): void {
    for (const [id, item] of this.items) {
      const video = item.video;
      if (!video || this.used.has(id)) continue;
      if (!video.paused) {
        video.pause();
        video.currentTime = 0;
      }
    }
    this.used.clear();
  }

  /** Takes in a picked file and describes it as overlay settings (size and
   * fade are the caller's). Throws if it can't be read or isn't supported. */
  async import(picked: PickedMedia): Promise<{ id: string; type: MediaType; name: string; file?: string; sourcePath?: string; dataUrl?: string; aspect: number; durationSec?: number }> {
    const kind = mediaKindOf(picked.name);
    if (!kind) throw new Error('unsupported file type');
    const id = `media-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
    const base = { id, type: kind.type, name: picked.name, aspect: 1, width: 0, fadeSec: 0, loop: true };
    let stored: { file?: string; sourcePath?: string; dataUrl?: string };
    if (inTauri()) {
      const fs = await import('@tauri-apps/plugin-fs');
      const file = `${id}.${kind.ext}`;
      await fs.mkdir(MEDIA_DIR, { baseDir: fs.BaseDirectory.AppData, recursive: true });
      await fs.writeFile(`${MEDIA_DIR}/${file}`, picked.bytes, { baseDir: fs.BaseDirectory.AppData });
      stored = { file, sourcePath: picked.path };
    } else {
      stored = { dataUrl: await toDataUrl(picked.bytes, kind.mime) };
    }
    const media: MediaSettings = { ...base, ...stored };
    await this.load(media);
    const item = this.entry(media);
    if (item.status !== 'ready') {
      this.items.delete(id);
      throw new Error('unreadable file');
    }
    const pic = this.picture(media, 0, false);
    const aspect = pic && pic.height > 0 ? pic.width / pic.height : 1;
    const durationSec = item.video?.duration ?? item.frames?.reduce((sum, f) => sum + f.durationSec, 0);
    return { id, type: kind.type, name: picked.name, ...stored, aspect, durationSec };
  }
}

function toDataUrl(bytes: Uint8Array, mime: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('unreadable file'));
    reader.readAsDataURL(new Blob([bytes.slice().buffer as ArrayBuffer], { type: mime }));
  });
}

/** One per app: pictures are the same whatever project shows them. */
export const mediaStore = new MediaStore();

/** Lets the user pick a picture for a media frame. null if cancelled; throws
 * on a video clip or a file that can't be read. */
export async function importFramePicture(): Promise<MediaSettings | null> {
  const picked = await pickMediaFile();
  if (!picked) return null;
  if (mediaKindOf(picked.name)?.type === 'video') throw new Error('a frame holds a picture, not a clip');
  const { durationSec: _length, ...loaded } = await mediaStore.import(picked);
  return { ...loaded, width: 0, fadeSec: 0, loop: true };
}
