import type { Sector } from '../core/nodes/station';
import { STATION_H, STATION_W } from './commute';
import type { Tone } from './reactiveSvg';

/** A chamber: a floor plan centred on its node, furnished for its sector. */
export function drawStation(
  ctx: CanvasRenderingContext2D,
  at: { x: number; y: number },
  zoom: number,
  view: { title: string; held: string; sector: Sector; color: string; tone: Tone; selected: boolean; fill?: number; money?: boolean },
): void {
  const w = STATION_W * zoom;
  const h = STATION_H * zoom;
  const x = at.x - w / 2;
  const y = at.y - h / 2;
  const dark = view.tone.paper !== '#ffffff';
  const box = (left: number, top: number, width: number, height: number): void => ctx.fillRect(x + left * zoom, y + top * zoom, width * zoom, height * zoom);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 4 * zoom);
  ctx.fillStyle = view.tone.paper;
  ctx.fill();
  ctx.fillStyle = dark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(15, 23, 42, 0.04)';
  ctx.fill();
  ctx.strokeStyle = view.selected ? '#2563eb' : view.color;
  ctx.lineWidth = view.selected ? 2.5 : Math.max(1, 1.5 * zoom);
  ctx.stroke();
  // Name along the top, what it holds under it.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = view.tone.ink;
  ctx.font = `700 ${Math.max(7, 10 * zoom)}px system-ui, sans-serif`;
  ctx.fillText(view.title, at.x, y + 10 * zoom);
  ctx.fillStyle = dark ? '#4ade80' : '#15803d';
  ctx.font = `800 ${Math.max(7, 10 * zoom)}px system-ui, sans-serif`;
  ctx.fillText(view.held, at.x, y + 22 * zoom);
  // Furniture on the right, leaving the floor on the left to the workers.
  ctx.fillStyle = view.color;
  ctx.globalAlpha *= 0.75;
  if (view.sector === 'storage') {
    const fill = Math.min(1, view.fill ?? 0);
    // A gauge under the count, and crates piling up from the floor.
    ctx.globalAlpha *= 0.3;
    box(13, 29, 84, 5);
    ctx.globalAlpha /= 0.3;
    box(13, 29, 84 * fill, 5);
    const crates = Math.ceil(fill * 24);
    for (let i = 0; i < crates; i++) {
      const left = 13 + (i % 6) * 14;
      const top = 75 - Math.floor(i / 6) * 11;
      ctx.fillStyle = view.money ? '#16a34a' : '#b08968';
      box(left, top, 12, 9);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
      box(left + 5, top, 2, 9);
    }
  } else if (view.sector === 'residential') {
    box(66, 70, 34, 8);
    box(66, 58, 4, 28);
    box(96, 70, 4, 16);
    box(72, 65, 9, 5);
  } else if (view.sector === 'office' || view.sector === 'payroll') {
    box(64, 64, 38, 4);
    box(68, 68, 3, 18);
    box(95, 68, 3, 18);
    box(76, 48, 18, 12);
    box(83, 60, 4, 4);
  } else if (view.sector === 'commercial') {
    box(62, 62, 42, 6);
    box(66, 68, 34, 18);
    for (let i = 0; i < 5; i++) box(60 + i * 10, 34, 6, 8);
  } else if (view.sector === 'industrial') {
    ctx.beginPath();
    for (const [px, py] of [[62, 86], [62, 56], [75, 66], [75, 56], [88, 66], [88, 38], [100, 38], [100, 86]] as const) ctx.lineTo(x + px * zoom, y + py * zoom);
    ctx.fill();
  } else {
    for (let row = 0; row < 3; row++) {
      box(60, 58 + row * 12, 44, 3);
      for (let plant = 0; plant < 5; plant++) box(63 + plant * 9, 51 + row * 12, 3, 7);
    }
  }
  ctx.restore();
}

/** An elevator shaft from `top` to `bottom` of the floors it serves. */
export function drawShaft(ctx: CanvasRenderingContext2D, at: { x: number; y: number }, width: number, height: number, zoom: number, tone: Tone, selected: boolean): void {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(at.x, at.y, width, height, 4 * zoom);
  ctx.fillStyle = tone.paper;
  ctx.fill();
  ctx.strokeStyle = selected ? '#2563eb' : '#0891b2';
  ctx.lineWidth = selected ? 2.5 : Math.max(1, 1.5 * zoom);
  ctx.stroke();
  ctx.globalAlpha *= 0.35;
  ctx.lineWidth = Math.max(1, zoom);
  ctx.beginPath();
  for (const x of [at.x + 7 * zoom, at.x + width - 7 * zoom]) {
    ctx.moveTo(x, at.y + 18 * zoom);
    ctx.lineTo(x, at.y + height);
  }
  ctx.stroke();
  ctx.globalAlpha /= 0.35;
  ctx.fillStyle = tone.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.max(7, 10 * zoom)}px system-ui, sans-serif`;
  ctx.fillText('LIFT', at.x + width / 2, at.y + 10 * zoom);
  ctx.restore();
}
