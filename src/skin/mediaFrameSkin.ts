/**
 * Media insert frames: their geometry and how they are drawn. Everything is
 * worked out around the frame's own centre (0, 0) in annotation size units,
 * so the canvas, hit tests and recordings agree at any zoom.
 */
import type { CaptionStyle, FrameSettings, FrameShape } from '../app/annotationLayer';
import type { Point } from '../floor/bezier';

export const FRAME_SHAPES: readonly { id: FrameShape; label: string }[] = [
  { id: 'cutout', label: 'Cutout' },
  { id: 'oval', label: 'Oval' },
  { id: 'book', label: 'Book cover' },
  { id: 'pill', label: 'Rounded' },
];
export const CAPTION_STYLES: readonly { id: CaptionStyle; label: string }[] = [
  { id: 'pill', label: 'Bottom pill badge' },
  { id: 'under', label: 'Text underneath' },
  { id: 'off', label: 'Off' },
];
export const FRAME_LIMITS = { minSize: 24, maxSize: 2000, minZoom: 1, maxZoom: 6 } as const;
const BOOK_ASPECT = 2 / 3;

const clamp = (v: number, min: number, max: number): number => (v < min ? min : v > max ? max : v);

/** The size a frame takes in a shape, keeping about the width asked for. */
export function shapeSize(shape: FrameShape, width: number, pictureAspect: number): { width: number; height: number } {
  const aspect = pictureAspect > 0 ? pictureAspect : 1;
  const w = clamp(width, FRAME_LIMITS.minSize, FRAME_LIMITS.maxSize);
  const height = shape === 'cutout' ? w / aspect : shape === 'oval' ? w : shape === 'book' ? w / BOOK_ASPECT : w / 1.75;
  return { width: w, height: clamp(height, FRAME_LIMITS.minSize, FRAME_LIMITS.maxSize) };
}

export function defaultFrame(shape: FrameShape, width: number, pictureAspect: number): FrameSettings {
  return {
    shape,
    ...shapeSize(shape, width, pictureAspect),
    rotation: 0,
    fit: shape === 'oval' || shape === 'book' ? 'cover' : 'contain',
    zoom: 1,
    offsetX: 0,
    offsetY: 0,
    effect: 'shadow',
    glowColor: '#ffffff',
    border: shape === 'oval',
    borderColor: '#ffffff',
    background: shape === 'pill' ? '#ffffff' : '',
    roundness: 0.35,
    captionStyle: 'pill',
    captionSize: Math.max(10, Math.round(width * 0.08)),
    pillColor: '#111827',
    pillTextColor: '#ffffff',
    underColor: '',
  };
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Inset of a logo or screenshot inside a rounded frame. */
const padding = (f: FrameSettings): number => (f.shape === 'pill' && f.fit === 'contain' ? Math.min(f.width, f.height) * 0.1 : 0);

/** Where the whole picture lands. It may reach past the frame (zoom, cover). */
export function pictureRect(f: FrameSettings, pictureW: number, pictureH: number): Rect {
  const boxW = f.width - padding(f) * 2;
  const boxH = f.height - padding(f) * 2;
  const fitted = f.fit === 'cover' ? Math.max(boxW / pictureW, boxH / pictureH) : Math.min(boxW / pictureW, boxH / pictureH);
  const scale = fitted * clamp(f.zoom, FRAME_LIMITS.minZoom, FRAME_LIMITS.maxZoom);
  const w = pictureW * scale;
  const h = pictureH * scale;
  const cx = (clamp(f.offsetX, -1, 1) * Math.abs(w - boxW)) / 2;
  const cy = (clamp(f.offsetY, -1, 1) * Math.abs(h - boxH)) / 2;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** The new offsets after the picture is dragged by (dx, dy) inside its frame. */
export function pannedOffsets(f: FrameSettings, pictureW: number, pictureH: number, dx: number, dy: number): { offsetX: number; offsetY: number } {
  const r = pictureRect(f, pictureW, pictureH);
  const roomX = Math.abs(r.w - (f.width - padding(f) * 2)) / 2;
  const roomY = Math.abs(r.h - (f.height - padding(f) * 2)) / 2;
  return {
    offsetX: roomX > 0.5 ? clamp(f.offsetX + dx / roomX, -1, 1) : f.offsetX,
    offsetY: roomY > 0.5 ? clamp(f.offsetY + dy / roomY, -1, 1) : f.offsetY,
  };
}

/** The caption's box. `textWidth` as measured at `captionSize`. */
export function captionRect(f: FrameSettings, textWidth: number): Rect {
  const size = f.captionSize;
  if (f.captionStyle === 'under') return { x: -textWidth / 2, y: f.height / 2 + size * 0.45, w: textWidth, h: size * 1.3 };
  const h = size * 1.9;
  const w = textWidth + size * 1.8;
  return { x: -w / 2, y: f.height / 2 - h * 0.6, w, h };
}

/** A point in canvas pixels, seen from the frame: unturned, in size units. */
export function toFrameLocal(point: Point, centre: Point, angleRad: number, pxPerUnit: number): Point {
  const dx = point.x - centre.x;
  const dy = point.y - centre.y;
  const cos = Math.cos(-angleRad);
  const sin = Math.sin(-angleRad);
  const s = pxPerUnit || 1;
  return { x: (dx * cos - dy * sin) / s, y: (dx * sin + dy * cos) / s };
}

export const ROTATE_STEM_PX = 28;

/** Corner handles (nw, ne, se, sw) and the turn handle, in canvas pixels. */
export function frameHandles(centre: Point, halfW: number, halfH: number, angleRad: number): { corners: Point[]; rotate: Point; top: Point } {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const at = (x: number, y: number): Point => ({ x: centre.x + x * cos - y * sin, y: centre.y + x * sin + y * cos });
  return {
    corners: [at(-halfW, -halfH), at(halfW, -halfH), at(halfW, halfH), at(-halfW, halfH)],
    rotate: at(0, -halfH - ROTATE_STEM_PX),
    top: at(0, -halfH),
  };
}

export interface FramePicture {
  source: CanvasImageSource;
  width: number;
  height: number;
}

export const captionFont = (size: number): string => `700 ${size}px system-ui, sans-serif`;

function outline(ctx: CanvasRenderingContext2D, f: FrameSettings): void {
  const { width: w, height: h } = f;
  ctx.beginPath();
  if (f.shape === 'oval') ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (f.shape === 'book') ctx.roundRect(-w / 2, -h / 2, w, h, [w * 0.015, w * 0.045, w * 0.045, w * 0.015]);
  else if (f.shape === 'pill') ctx.roundRect(-w / 2, -h / 2, w, h, (Math.min(w, h) / 2) * clamp(f.roundness, 0, 1));
  else ctx.rect(-w / 2, -h / 2, w, h);
}

/** Shadow blur ignores the canvas transform, so it is scaled by hand to look
 * the same at every zoom and export size. */
function setShadow(ctx: CanvasRenderingContext2D, color: string, blur: number, dy = 0): void {
  const m = ctx.getTransform();
  const px = Math.hypot(m.a, m.b) || 1;
  ctx.shadowColor = color;
  ctx.shadowBlur = blur * px;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = dy * px;
}

function clearShadow(ctx: CanvasRenderingContext2D): void {
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
}

/** A cutout draws only the part of the picture inside its box, with no clip,
 * so a shadow or glow can follow the figure's own outline. */
function drawCutout(ctx: CanvasRenderingContext2D, f: FrameSettings, picture: FramePicture): void {
  const r = pictureRect(f, picture.width, picture.height);
  const left = Math.max(r.x, -f.width / 2);
  const top = Math.max(r.y, -f.height / 2);
  const right = Math.min(r.x + r.w, f.width / 2);
  const bottom = Math.min(r.y + r.h, f.height / 2);
  if (right <= left || bottom <= top) return;
  const k = picture.width / r.w;
  const paint = (): void => ctx.drawImage(picture.source, (left - r.x) * k, (top - r.y) * k, (right - left) * k, (bottom - top) * k, left, top, right - left, bottom - top);
  const reach = Math.min(f.width, f.height);
  if (f.effect === 'shadow') setShadow(ctx, 'rgba(0, 0, 0, 0.35)', reach * 0.07, reach * 0.035);
  if (f.effect === 'glow') {
    setShadow(ctx, f.glowColor, reach * 0.09);
    paint(); // twice, so the rim reads on a light board too
    setShadow(ctx, f.glowColor, reach * 0.03);
  }
  paint();
  clearShadow(ctx);
}

function drawBookDepth(ctx: CanvasRenderingContext2D, f: FrameSettings): void {
  const { width: w, height: h } = f;
  const spine = ctx.createLinearGradient(-w / 2, 0, -w / 2 + w * 0.12, 0);
  spine.addColorStop(0, 'rgba(0, 0, 0, 0.38)');
  spine.addColorStop(0.45, 'rgba(255, 255, 255, 0.22)');
  spine.addColorStop(0.62, 'rgba(0, 0, 0, 0.18)');
  spine.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = spine;
  ctx.fillRect(-w / 2, -h / 2, w * 0.12, h);
  const sheen = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
  sheen.addColorStop(0.5, 'rgba(255, 255, 255, 0)');
  sheen.addColorStop(1, 'rgba(0, 0, 0, 0.12)');
  ctx.fillStyle = sheen;
  ctx.fillRect(-w / 2, -h / 2, w, h);
}

/** The frame and its picture, around (0, 0). `placeholder` is drawn while the
 * picture is missing; recordings pass none. */
export function drawFrame(ctx: CanvasRenderingContext2D, f: FrameSettings, picture: FramePicture | null, placeholder?: string): void {
  const { width: w, height: h } = f;
  const ready = !!picture && picture.width > 0 && picture.height > 0;
  ctx.save();
  if (f.shape === 'cutout') {
    if (ready) drawCutout(ctx, f, picture);
  } else {
    if (f.shape === 'book') {
      // The page edges, peeking out behind the cover.
      const depth = w * 0.05;
      setShadow(ctx, 'rgba(0, 0, 0, 0.4)', w * 0.09, w * 0.045);
      ctx.fillStyle = '#efe9dc';
      ctx.fillRect(-w / 2 + depth, -h / 2 + depth * 0.5, w, h - depth * 0.35);
      clearShadow(ctx);
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
      ctx.lineWidth = w * 0.004;
      for (let i = 1; i <= 3; i++) {
        const x = w / 2 + (depth * i) / 4;
        ctx.beginPath();
        ctx.moveTo(x, -h / 2 + depth * 0.7);
        ctx.lineTo(x, h / 2);
        ctx.stroke();
      }
    }
    // The shape's own backing, which also casts its shadow.
    outline(ctx, f);
    if (f.shape !== 'book') setShadow(ctx, 'rgba(0, 0, 0, 0.28)', Math.min(w, h) * 0.08, Math.min(w, h) * 0.035);
    ctx.fillStyle = f.background || (f.shape === 'book' ? '#2b3240' : 'rgba(127, 127, 127, 0.14)');
    ctx.fill();
    clearShadow(ctx);
    ctx.save();
    ctx.clip();
    if (ready) {
      const r = pictureRect(f, picture.width, picture.height);
      ctx.drawImage(picture.source, r.x, r.y, r.w, r.h);
    }
    if (f.shape === 'book') drawBookDepth(ctx, f);
    ctx.restore();
    if (f.border) {
      outline(ctx, f);
      ctx.strokeStyle = f.borderColor;
      ctx.lineWidth = Math.max(1.5, Math.min(w, h) * 0.022);
      ctx.stroke();
    }
  }
  if (!ready && placeholder) {
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = 'rgba(127, 127, 127, 0.9)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-w / 2, -h / 2, w, h);
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(127, 127, 127, 1)';
    ctx.font = captionFont(Math.max(9, Math.min(w / 12, 16)));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(placeholder, 0, 0, w - 8);
  }
  ctx.restore();
}

/** `ink` is the text colour that suits the canvas behind. */
export function drawFrameCaption(ctx: CanvasRenderingContext2D, f: FrameSettings, text: string, ink: string): void {
  if (f.captionStyle === 'off' || !text) return;
  ctx.save();
  ctx.font = captionFont(f.captionSize);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const box = captionRect(f, ctx.measureText(text).width);
  if (f.captionStyle === 'pill') {
    setShadow(ctx, 'rgba(0, 0, 0, 0.35)', box.h * 0.35, box.h * 0.12);
    ctx.fillStyle = f.pillColor;
    ctx.beginPath();
    ctx.roundRect(box.x, box.y, box.w, box.h, box.h / 2);
    ctx.fill();
    clearShadow(ctx);
    // A faint rim keeps a dark pill apart from a dark board.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = f.pillTextColor;
  } else {
    ctx.fillStyle = f.underColor || ink;
  }
  ctx.fillText(text, 0, box.y + box.h / 2);
  ctx.restore();
}
