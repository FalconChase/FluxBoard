import type { Point } from './crowd';
import type { Tone } from './reactiveSvg';
import type { Wall } from './track';

/** SkyCity: floating islands under the chambers, and farms in the open air. */

/** Chambers on one level closer than this stand on the same island. */
const ISLAND_GAP = 140;
const MARGIN = 26;
const DEPTH = 46;

export interface Island {
  left: number;
  right: number;
  /** The ground its chambers stand on. */
  top: number;
}

/** One island under each cluster of chambers on a level; upper floors, which
 * rest on another chamber, add none. */
export function islands(walls: readonly Wall[]): Island[] {
  const grounded = walls.filter(
    (w) => !w.lift && !walls.some((under) => under !== w && !under.lift && Math.abs(under.y - (w.y + w.h)) < 2 && Math.abs(under.x - w.x) < w.w / 2),
  );
  const found: Island[] = [];
  for (const w of [...grounded].sort((a, b) => a.y + a.h - (b.y + b.h) || a.x - b.x)) {
    const top = w.y + w.h;
    const last = found.at(-1);
    if (last && Math.abs(last.top - top) < 2 && w.x - last.right < ISLAND_GAP) last.right = Math.max(last.right, w.x + w.w);
    else found.push({ left: w.x, right: w.x + w.w, top });
  }
  return found;
}

export function drawIsland(ctx: CanvasRenderingContext2D, island: Island, toScreen: (p: Point) => Point, zoom: number): void {
  const left = toScreen({ x: island.left - MARGIN, y: island.top });
  const width = (island.right - island.left + MARGIN * 2) * zoom;
  const at = (f: number, depth: number): [number, number] => [left.x + width * f, left.y + depth * zoom];
  ctx.save();
  ctx.fillStyle = '#6b4a35';
  ctx.beginPath();
  ctx.moveTo(...at(0, 0));
  for (const [f, depth] of [[1, 0], [0.93, 18], [0.78, 24], [0.62, DEPTH], [0.45, 28], [0.3, 38], [0.16, 20], [0.05, 17]] as const) ctx.lineTo(...at(f, depth));
  ctx.fill();
  ctx.fillStyle = '#4d7c0f';
  ctx.beginPath();
  ctx.roundRect(left.x, left.y, width, 8 * zoom, 4 * zoom);
  ctx.fill();
  ctx.restore();
}

/** A farm with no walls or roof: furrows, crops and a pair of trees. */
export function drawPlot(ctx: CanvasRenderingContext2D, centre: Point, width: number, height: number, zoom: number, tone: Tone, held: string, selected: boolean): void {
  const floor = centre.y + (height / 2) * zoom;
  const x = (dx: number): number => centre.x + (dx - width / 2) * zoom;
  const y = (up: number): number => floor - up * zoom;
  ctx.save();
  ctx.fillStyle = '#92400e';
  ctx.fillRect(x(4), y(5), (width - 8) * zoom, 5 * zoom);
  for (let i = 0; i < 8; i++) {
    const px = x(30 + i * 8);
    ctx.fillStyle = '#65a30d';
    ctx.fillRect(px, y(18), 2 * zoom, 14 * zoom);
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(px + zoom, y(20), 3 * zoom, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const [dx, size] of [[12, 13], [100, 10]] as const) {
    ctx.fillStyle = '#78350f';
    ctx.fillRect(x(dx - 2), y(24), 4 * zoom, 20 * zoom);
    ctx.fillStyle = '#16a34a';
    ctx.beginPath();
    ctx.arc(x(dx), y(24 + size), size * zoom, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = selected ? '#2563eb' : tone.ink;
  ctx.font = `700 ${Math.max(7, 10 * zoom)}px system-ui, sans-serif`;
  ctx.fillText('AGRICULTURAL', centre.x, y(height - 18));
  if (held) ctx.fillText(held, centre.x, y(height - 30));
  ctx.restore();
}
