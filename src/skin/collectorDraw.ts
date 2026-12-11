/**
 * The Collector's look: a glowing diamond with a row of wiring dots down each
 * side, and the "optic fibre" its wires are drawn as, with pulses of light
 * running along it. The pulses are drawn only; no item or money moves.
 */
import { COLLECTOR_DOTS_PER_SIDE } from '../core/nodes/collector';
import type { Camera, Viewport } from '../floor/camera';
import type { EdgePath, Point } from '../floor/bezier';
import { NODE_RADIUS } from '../floor/floorLayout';
import { samplePoints } from '../floor/pathSamples';
import { drawGlow } from './glowStream';

/** Centre to tip. */
export const COLLECTOR_HALF = NODE_RADIUS * 1.5;
const DOT_STEP = 7.5;
/** Light the fibre and the diamond glow with. */
export const COLLECTOR_LIGHT = '#5eead4';
/** A trunk between two collectors. */
export const TRUNK_COLOR = '#fde68a';

/** The wiring dots: the left side top to bottom, then the right side. Each sits on the diamond's edge. */
export function collectorDots(center: Point): Point[] {
  const n = COLLECTOR_DOTS_PER_SIDE;
  const ys = Array.from({ length: n }, (_, k) => (k - (n - 1) / 2) * DOT_STEP);
  return [-1, 1].flatMap((side) => ys.map((y) => ({ x: center.x + side * (COLLECTOR_HALF - Math.abs(y)), y: center.y + y })));
}

export const isPointInCollector = (p: Point, center: Point): boolean => Math.abs(p.x - center.x) + Math.abs(p.y - center.y) <= COLLECTOR_HALF;

export interface CollectorLook {
  /** Lit up: the simulation runs, or the collector is set to always glow. */
  glow: boolean;
  /** Animation clock, ms. */
  clockMs: number;
  /** Per wiring dot (as `collectorDots` orders them): has a wire. */
  wired: readonly boolean[];
  /** The dots on screen, same order. */
  dots: readonly Point[];
}

export function drawCollector(ctx: CanvasRenderingContext2D, screen: Point, zoom: number, look: CollectorLook): void {
  const h = COLLECTOR_HALF * zoom;
  const diamond = (r: number): void => {
    ctx.beginPath();
    ctx.moveTo(screen.x, screen.y - r);
    ctx.lineTo(screen.x + r, screen.y);
    ctx.lineTo(screen.x, screen.y + r);
    ctx.lineTo(screen.x - r, screen.y);
    ctx.closePath();
  };
  const breathe = look.glow ? 0.7 + 0.3 * Math.sin(look.clockMs / 450) : 0;
  ctx.save();
  diamond(h);
  const body = ctx.createLinearGradient(screen.x, screen.y - h, screen.x, screen.y + h);
  body.addColorStop(0, '#0f2a38');
  body.addColorStop(1, '#0b1f2e');
  ctx.fillStyle = body;
  if (look.glow) {
    ctx.shadowColor = COLLECTOR_LIGHT;
    ctx.shadowBlur = 22 * zoom * breathe;
  }
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, 2 * zoom);
  ctx.strokeStyle = look.glow ? COLLECTOR_LIGHT : '#2f6f6a';
  ctx.stroke();
  ctx.shadowBlur = 0;

  // The core: a smaller diamond that brightens with the glow.
  diamond(h * 0.5);
  ctx.fillStyle = `rgba(94, 234, 212, ${look.glow ? 0.18 + 0.22 * breathe : 0.08})`;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(screen.x, screen.y, Math.max(1.5, 3 * zoom), 0, Math.PI * 2);
  ctx.fillStyle = look.glow ? '#ccfbf1' : '#4b7f7a';
  ctx.fill();

  const r = Math.max(1.6, 2.2 * zoom);
  look.dots.forEach((p, i) => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    if (look.wired[i]) {
      ctx.fillStyle = COLLECTOR_LIGHT;
      ctx.fill();
    } else {
      ctx.lineWidth = Math.max(1, 1.2 * zoom);
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.45)';
      ctx.stroke();
    }
  });
  ctx.restore();
}

/** A wire at a collector, drawn as a fibre: a faint glass strand with a bright core. */
export function drawFibre(ctx: CanvasRenderingContext2D, curve: EdgePath, camera: Camera, viewport: Viewport, color: string, lit: boolean): void {
  const points = samplePoints(curve).map((p) => camera.worldToScreen(p, viewport));
  if (points.length < 2) return;
  const zoom = camera.zoom;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  const strands: [number, number][] = [
    [7 * zoom, 0.07],
    [3.5 * zoom, 0.13],
    [Math.max(1, 1.4 * zoom), 0.55],
  ];
  for (const [width, alpha] of strands) {
    ctx.globalAlpha = lit ? alpha : alpha * 0.45;
    ctx.lineWidth = width;
    ctx.beginPath();
    points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();
  }
  ctx.restore();
}

/** Pulses of light running source to target along a fibre, in the glow style. */
export function drawPulses(ctx: CanvasRenderingContext2D, curve: EdgePath, camera: Camera, viewport: Viewport, edgeId: string, color: string, clockMs: number): void {
  const length = curve.totalLength;
  if (length <= 0) return;
  const count = Math.max(1, Math.min(8, Math.round(length / 80)));
  const travelled = ((clockMs / 1000) * 140) / length;
  for (let k = 0; k < count; k++) {
    drawGlow(ctx, curve, camera, viewport, { itemId: `${edgeId}#${k}`, progress: (travelled + k / count) % 1, color, size: 6, spread: 4, bare: true });
  }
}
