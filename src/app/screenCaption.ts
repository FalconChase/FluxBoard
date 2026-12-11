/**
 * Layout for screen-anchored overlays ("Attach to: Screen"). Everything is
 * relative to the export frame -- the area a recording captures -- so a
 * caption looks the same at any window size, camera position or zoom, and
 * in both 1920x1080 and 1080x1920. Pure: text measuring is passed in.
 */
import type { Point } from '../floor/bezier';
import type { Annotation, ScreenPreset } from './annotationLayer';
import { centeredCrop } from './videoExport';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Share of the frame kept clear on every side. */
export const SAFE_MARGIN = 0.05;
/** A font size of N renders N x (frame short side / this) pixels. */
const REFERENCE_SHORT_SIDE = 360;
export const DEFAULT_CAPTION_WIDTH = 0.86;
export const MIN_CAPTION_WIDTH = 0.2;
export const MAX_CAPTION_WIDTH = 1 - SAFE_MARGIN * 2;
const LINE_HEIGHT = 1.25;

export const SCREEN_PRESETS: readonly { id: ScreenPreset; label: string; position: Point }[] = [
  { id: 'top', label: 'Top', position: { x: 0.5, y: 0.08 } },
  { id: 'center', label: 'Center', position: { x: 0.5, y: 0.5 } },
  // Above the strip YouTube Shorts covers with its own title and buttons.
  { id: 'bottom-third', label: 'Bottom third', position: { x: 0.5, y: 0.72 } },
];

/** The part of the view a recording captures; the whole view for 'window'. */
export function exportFrame(viewW: number, viewH: number, ratio?: number): Rect {
  if (!ratio) return { x: 0, y: 0, w: viewW, h: viewH };
  const { sx, sy, sw, sh } = centeredCrop(viewW, viewH, ratio);
  return { x: sx, y: sy, w: sw, h: sh };
}

/** Plays the role camera.zoom plays for board annotations. */
export function screenScale(frame: Rect): number {
  return Math.min(frame.w, frame.h) / REFERENCE_SHORT_SIDE;
}

export function screenPoint(frame: Rect, position: Point): Point {
  return { x: frame.x + position.x * frame.w, y: frame.y + position.y * frame.h };
}

export function frameFraction(frame: Rect, point: Point): Point {
  const unit = (v: number): number => Math.max(0, Math.min(1, v));
  return { x: unit((point.x - frame.x) / frame.w), y: unit((point.y - frame.y) / frame.h) };
}

export function clampCaptionWidth(width: number): number {
  return Math.max(MIN_CAPTION_WIDTH, Math.min(MAX_CAPTION_WIDTH, width));
}

/** Greedy word wrap; explicit line breaks are kept and a word wider than
 * the limit is split between characters. */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const joined = line ? `${line} ${word}` : word;
      if (measure(joined) <= maxWidth) {
        line = joined;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      for (const ch of word) {
        if (line && measure(line + ch) > maxWidth) {
          lines.push(line);
          line = ch;
        } else line += ch;
      }
    }
    lines.push(line);
  }
  return lines;
}

export interface CaptionLayout {
  lines: string[];
  lineHeight: number;
  fontPx: number;
  /** Bounds of the wrapped text, kept inside the frame's safe area. */
  box: Rect;
}

export function captionFontPx(fontSize: number, frame: Rect): number {
  return Math.max(4, fontSize * screenScale(frame));
}

/** `measure` must already be set to a font of `fontPx`. */
export function layoutCaption(
  a: Pick<Annotation, 'position' | 'screenPreset' | 'maxWidthPct'>,
  text: string,
  fontPx: number,
  frame: Rect,
  measure: (s: string) => number,
): CaptionLayout {
  const lines = wrapText(text, clampCaptionWidth(a.maxWidthPct ?? DEFAULT_CAPTION_WIDTH) * frame.w, measure);
  const lineHeight = fontPx * LINE_HEIGHT;
  const w = Math.max(...lines.map(measure));
  const h = lines.length * lineHeight;
  const anchor = screenPoint(frame, a.position);
  // The Top preset grows downwards from its anchor; everything else is centred.
  const top = a.screenPreset === 'top' ? anchor.y : anchor.y - h / 2;
  const clamp = (v: number, size: number, start: number, length: number): number => {
    const lo = start + length * SAFE_MARGIN;
    const hi = start + length * (1 - SAFE_MARGIN) - size;
    return hi < lo ? start + (length - size) / 2 : Math.max(lo, Math.min(hi, v));
  };
  return {
    lines,
    lineHeight,
    fontPx,
    box: { x: clamp(anchor.x - w / 2, w, frame.x, frame.w), y: clamp(top, h, frame.y, frame.h), w, h },
  };
}
