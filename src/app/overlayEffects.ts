/**
 * Circle callouts and temporary media overlays: their settings, and how each
 * looks at a given point on the Timeline. Pure, so scrubbing, Preview,
 * Play from Start and export always agree.
 */
import { timingMode, type Annotation } from './annotationLayer';
import type { Point } from '../floor/bezier';

export interface CalloutSettings {
  /** Half width / half height, in annotation size units (like iconSize). */
  radiusX: number;
  radiusY: number;
  strokeColor: string;
  strokeWidth: number;
  /** How long the ring takes to draw itself from Start. */
  drawDurationMs: number;
  /** How long it takes to fade out before End. */
  fadeOutMs: number;
  /** Turns drawn: 1 = closed circle, under 1 = open arc, over 1 = overlap. */
  sweep: number;
  style: 'hand' | 'clean';
}

export type MediaType = 'image' | 'gif' | 'video';

export interface MediaSettings {
  /** Identifies the loaded picture; copies of an overlay share it. */
  id: string;
  type: MediaType;
  name: string;
  /** Desktop: the copy kept in the app's data folder, under media/. */
  file?: string;
  /** Where it was picked from, used if the copy is missing. */
  sourcePath?: string;
  /** Plain browser only: the bytes themselves. */
  dataUrl?: string;
  /** In annotation size units. */
  width: number;
  /** width / height */
  aspect: number;
  fadeSec: number;
  /** GIFs and clips shorter than their window start over. */
  loop: boolean;
}

export const CALLOUT_COLORS = [
  { label: 'Gold', value: '#f59e0b' },
  { label: 'Emerald', value: '#10b981' },
  { label: 'Red', value: '#ef4444' },
  { label: 'Sky', value: '#38bdf8' },
  { label: 'White', value: '#ffffff' },
] as const;

export const DEFAULT_CALLOUT: CalloutSettings = {
  radiusX: 90,
  radiusY: 60,
  strokeColor: '#f59e0b',
  strokeWidth: 4,
  drawDurationMs: 900,
  fadeOutMs: 400,
  sweep: 1.08,
  style: 'hand',
};

export const DEFAULT_CALLOUT_SEC = 5;
export const DEFAULT_MEDIA_FADE_SEC = 0.35;

/** How long a new overlay stays up. Editable in the INSERT tab. */
export interface MediaDefaults {
  imageSec: number;
  /** GIFs and video clips. */
  clipSec: number;
}

export const DEFAULT_MEDIA_DURATIONS: MediaDefaults = { imageSec: 5, clipSec: 3 };
const DEFAULTS_KEY = 'fluxboard.mediaDurations';
const MIN_DEFAULT_SEC = 0.2;

export function cleanMediaDefaults(value: unknown): MediaDefaults {
  const v = (value ?? {}) as Partial<MediaDefaults>;
  const pick = (n: unknown, fallback: number): number => (typeof n === 'number' && Number.isFinite(n) && n >= MIN_DEFAULT_SEC ? n : fallback);
  return { imageSec: pick(v.imageSec, DEFAULT_MEDIA_DURATIONS.imageSec), clipSec: pick(v.clipSec, DEFAULT_MEDIA_DURATIONS.clipSec) };
}

export function loadMediaDefaults(): MediaDefaults {
  try {
    return cleanMediaDefaults(JSON.parse(globalThis.localStorage?.getItem(DEFAULTS_KEY) ?? 'null'));
  } catch {
    return DEFAULT_MEDIA_DURATIONS;
  }
}

export function saveMediaDefaults(defaults: MediaDefaults): void {
  try {
    globalThis.localStorage?.setItem(DEFAULTS_KEY, JSON.stringify(defaults));
  } catch {
    // Private mode or a full store: the value just isn't remembered.
  }
}

export function mediaDurationFor(type: MediaType, defaults: MediaDefaults): number {
  return type === 'image' ? defaults.imageSec : defaults.clipSec;
}

const MEDIA_EXTENSIONS: Record<string, { type: MediaType; mime: string }> = {
  png: { type: 'image', mime: 'image/png' },
  jpg: { type: 'image', mime: 'image/jpeg' },
  jpeg: { type: 'image', mime: 'image/jpeg' },
  webp: { type: 'image', mime: 'image/webp' },
  gif: { type: 'gif', mime: 'image/gif' },
  mp4: { type: 'video', mime: 'video/mp4' },
  webm: { type: 'video', mime: 'video/webm' },
};

export const MEDIA_FILE_EXTENSIONS = Object.keys(MEDIA_EXTENSIONS);

export function mediaKindOf(fileName: string): { type: MediaType; mime: string; ext: string } | undefined {
  const ext = fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase();
  const hit = MEDIA_EXTENSIONS[ext];
  return hit ? { ...hit, ext } : undefined;
}

/** Timing for a callout or overlay added at `nowSec`. */
export function newOverlayTiming(nowSec: number, durationSec: number): Partial<Annotation> {
  const startTimeSec = Math.max(0, Math.round(nowSec * 10) / 10);
  return { timing: 'timeline', startTimeSec, endTimeSec: Math.round((startTimeSec + durationSec) * 100) / 100 };
}

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const easeInOut = (p: number): number => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);

type Timed = Pick<Annotation, 'timing' | 'startTimeSec' | 'endTimeSec' | 'sceneIds'>;

function windowOf(a: Timed): { start: number; end: number } | null {
  if (timingMode(a) === 'always') return null;
  return { start: a.startTimeSec ?? 0, end: a.endTimeSec ?? Infinity };
}

/** How much of the ring is drawn and how opaque it is. While editing a paused
 * board (`live` false) it is shown complete. */
export function calloutFrame(a: Timed, s: CalloutSettings, sec: number, live: boolean): { progress: number; alpha: number } {
  const w = windowOf(a);
  if (!live || !w) return { progress: 1, alpha: 1 };
  const length = w.end - w.start;
  const draw = Math.min(Math.max(0, s.drawDurationMs) / 1000, length);
  const fade = Math.min(Math.max(0, s.fadeOutMs) / 1000, length - draw);
  const progress = draw > 0 ? easeInOut(clamp01((sec - w.start) / draw)) : 1;
  const alpha = fade > 0 && w.end !== Infinity ? clamp01((w.end - sec) / fade) : 1;
  return { progress, alpha };
}

/** Where an overlay is inside its own window, and its fade in / out. */
export function mediaFrame(a: Timed, s: Pick<MediaSettings, 'fadeSec'>, sec: number, live: boolean): { localSec: number; alpha: number } {
  const w = windowOf(a);
  if (!w) return { localSec: Math.max(0, sec), alpha: 1 };
  const length = w.end - w.start;
  const localSec = Math.max(0, Math.min(sec - w.start, length));
  if (!live) return { localSec, alpha: 1 };
  const fade = Math.min(Math.max(0, s.fadeSec), length / 2);
  if (fade <= 0) return { localSec, alpha: 1 };
  const out = w.end === Infinity ? 1 : clamp01((w.end - sec) / fade);
  return { localSec, alpha: Math.min(clamp01((sec - w.start) / fade), out) };
}

/** The position inside a clip of `durationSec` at `localSec` of its window. */
export function clipTime(localSec: number, durationSec: number, loop: boolean): number {
  if (!(durationSec > 0)) return 0;
  const t = Math.max(0, localSec);
  if (loop) return t % durationSec;
  // Just short of the end, so the last picture stays up.
  return Math.min(t, Math.max(0, durationSec - 0.04));
}

/** Which frame of an animation shows at `localSec`. */
export function frameIndexAt(durationsSec: readonly number[], localSec: number, loop: boolean): number {
  const total = durationsSec.reduce((sum, d) => sum + d, 0);
  let t = clipTime(localSec, total, loop);
  for (let i = 0; i < durationsSec.length; i++) {
    t -= durationsSec[i]!;
    if (t < -1e-9) return i;
  }
  return Math.max(0, durationsSec.length - 1);
}

function seedPhase(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return ((h >>> 0) % 628) / 100;
}

const CALLOUT_START_ANGLE = (-115 * Math.PI) / 180;
const STEPS_PER_TURN = 96;

/** The ring's outline from its first point up to `progress` of its sweep, as
 * offsets from the centre in size units. `seed` fixes the hand-drawn wobble. */
export function calloutPath(s: CalloutSettings, seed: string, progress: number): Point[] {
  const turns = Math.max(0.05, s.sweep);
  const shown = turns * clamp01(progress);
  if (shown <= 0) return [];
  const phase = seedPhase(seed);
  const steps = Math.max(2, Math.ceil(shown * STEPS_PER_TURN));
  const out: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const turn = (shown * i) / steps;
    const angle = CALLOUT_START_ANGLE + turn * Math.PI * 2;
    // The pen drifts outward a little, so an overlap reads as two strokes.
    const wobble = s.style === 'hand' ? 1 + 0.022 * Math.sin(angle * 2 + phase) + 0.014 * Math.sin(angle * 5 + phase * 2) + 0.05 * (turn - turns / 2) : 1;
    out.push({ x: Math.cos(angle) * s.radiusX * wobble, y: Math.sin(angle) * s.radiusY * wobble });
  }
  return out;
}

/** True when an offset from the centre lands on the ring itself, so whatever
 * is inside it stays clickable. */
export function onCalloutRing(offset: Point, s: CalloutSettings, tolerance: number): boolean {
  const norm = Math.hypot(offset.x / s.radiusX, offset.y / s.radiusY);
  return Math.abs(norm - 1) * Math.min(s.radiusX, s.radiusY) <= tolerance + s.strokeWidth / 2;
}

/** Overlays first, so captions, icons and rings are drawn over a picture. */
export function inDrawOrder<T extends Pick<Annotation, 'kind'>>(annotations: readonly T[]): T[] {
  return [...annotations.filter((a) => a.kind === 'media'), ...annotations.filter((a) => a.kind !== 'media')];
}
