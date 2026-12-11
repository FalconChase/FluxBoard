/** Spotlight dim: a soft veil over the board with holes where to look. */
import type { Point } from '../floor/bezier';

export interface ScreenRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const VEIL = '6, 9, 16';
/** Softness of a hole's edge, and thickness of a lit path, in board units. */
const FEATHER = 18;
const PATH_LIT = 34;

let veil: HTMLCanvasElement | undefined;

/** `level` is the veil's opacity; rects and paths are in the context's own
 * (CSS pixel) coordinates. */
export function drawSpotlight(ctx: CanvasRenderingContext2D, level: number, rects: readonly ScreenRect[], paths: readonly Point[][], zoom: number): void {
  if (level <= 0.005 || rects.length === 0) return;
  const target = ctx.canvas;
  veil ??= document.createElement('canvas');
  if (veil.width !== target.width || veil.height !== target.height) {
    veil.width = target.width;
    veil.height = target.height;
  }
  const v = veil.getContext('2d');
  if (!v) return;
  const matrix = ctx.getTransform();
  v.setTransform(1, 0, 0, 1, 0, 0);
  v.globalCompositeOperation = 'source-over';
  v.filter = 'none';
  v.clearRect(0, 0, veil.width, veil.height);
  v.fillStyle = `rgba(${VEIL}, ${level})`;
  v.fillRect(0, 0, veil.width, veil.height);

  v.setTransform(matrix);
  v.globalCompositeOperation = 'destination-out';
  // A canvas filter works in buffer pixels.
  v.filter = `blur(${Math.max(2, FEATHER * zoom * matrix.a * 0.6)}px)`;
  v.fillStyle = '#000';
  v.strokeStyle = '#000';
  v.lineWidth = PATH_LIT * zoom;
  v.lineCap = 'round';
  v.lineJoin = 'round';
  for (const path of paths) {
    v.beginPath();
    path.forEach((p, i) => (i === 0 ? v.moveTo(p.x, p.y) : v.lineTo(p.x, p.y)));
    v.stroke();
  }
  const grow = FEATHER * zoom * 0.5;
  for (const r of rects) {
    v.beginPath();
    v.roundRect(r.x - grow, r.y - grow, r.w + grow * 2, r.h + grow * 2, Math.min(r.w, r.h) * 0.35);
    v.fill();
  }

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(veil, 0, 0);
  ctx.restore();
}
