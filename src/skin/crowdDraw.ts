import { crowdAt, officeLayout, unitFor, walkwayPoints, type Actor, type Office, type Walkway } from './crowd';
import { drawChair, drawFigure, personInk } from './people';
import type { Tone } from './reactiveSvg';

/** Drawing the scenery people: rooms, desks, walkways and the people themselves. */

export interface CrowdView {
  /** World to screen. */
  toScreen: (p: { x: number; y: number }) => { x: number; y: number };
  zoom: number;
  tone: Tone;
  /** Recording or preview: no editing aids. */
  clean: boolean;
  selectedId?: string;
  /** Alpha for a walkway or office outside its time window. */
  alphaOf: (id: string) => number;
}

const PERSON_INK = '#111827';
const ACCENT = '#2563eb';
const SCREEN_GLOW = '#38bdf8';

/** Dark boards give the room a lighter wash than light ones. */
const dark = (tone: Tone): boolean => tone.paper !== '#ffffff';

function drawRoom(ctx: CanvasRenderingContext2D, office: Office, view: CrowdView): void {
  const room = officeLayout(office);
  const at = view.toScreen({ x: room.x, y: room.y });
  const w = room.w * view.zoom;
  const h = room.h * view.zoom;
  const unit = room.unit * view.zoom;
  const picked = view.selectedId === office.id;
  ctx.save();
  ctx.globalAlpha *= view.alphaOf(office.id);
  ctx.beginPath();
  ctx.roundRect(at.x, at.y, w, h, 14 * unit);
  ctx.fillStyle = dark(view.tone) ? 'rgba(255, 255, 255, 0.05)' : 'rgba(15, 23, 42, 0.04)';
  ctx.fill();
  ctx.strokeStyle = picked ? ACCENT : view.tone.ink;
  ctx.lineWidth = picked ? 2.5 : Math.max(1, 4 * unit);
  ctx.stroke();
  ctx.fillStyle = view.tone.ink;
  ctx.font = `700 ${Math.max(7, 26 * unit)}px system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText((office.title ?? 'Office').toUpperCase(), at.x + 20 * unit, at.y + 28 * unit);
  // A floor line under each row of desks.
  ctx.globalAlpha *= 0.35;
  ctx.lineWidth = Math.max(1, 3 * unit);
  for (const y of new Set(room.seats.map((s) => s.y))) {
    const floor = view.toScreen({ x: room.x, y: y + 5 * room.unit }).y;
    ctx.beginPath();
    ctx.moveTo(at.x + 14 * unit, floor);
    ctx.lineTo(at.x + w - 14 * unit, floor);
    ctx.stroke();
  }
  ctx.restore();
}

/** A desk with its screen, drawn in front of whoever sits at it. The origin is
 * the occupant's feet and units are the people rig's. */
function drawDesk(ctx: CanvasRenderingContext2D, view: CrowdView, busy: boolean): void {
  const wood = dark(view.tone) ? '#b08968' : '#8d6e53';
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = wood;
  ctx.lineWidth = 9;
  ctx.beginPath();
  // Top, then the two legs.
  ctx.moveTo(24, -78);
  ctx.lineTo(112, -78);
  ctx.moveTo(100, -78);
  ctx.lineTo(100, -2);
  ctx.moveTo(62, -78);
  ctx.lineTo(62, -2);
  ctx.stroke();
  // The monitor on its stand, facing the chair.
  ctx.strokeStyle = view.tone.ink;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(86, -83);
  ctx.lineTo(86, -100);
  ctx.moveTo(74, -83);
  ctx.lineTo(98, -83);
  ctx.stroke();
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(90, -148);
  ctx.lineTo(80, -100);
  ctx.stroke();
  if (busy) {
    ctx.strokeStyle = SCREEN_GLOW;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(83.5, -143);
    ctx.lineTo(75.5, -105);
    ctx.stroke();
  }
  ctx.restore();
}

function drawActor(ctx: CanvasRenderingContext2D, actor: Actor, view: CrowdView): void {
  const feet = view.toScreen(actor);
  const color = personInk(`${actor.style}-stand`, PERSON_INK, view.tone);
  ctx.save();
  ctx.globalAlpha *= actor.alpha;
  ctx.translate(feet.x, feet.y);
  ctx.scale(actor.facing, 1);
  drawFigure(ctx, actor.rig, actor.style, color, actor.height * view.zoom);
  ctx.restore();
}

function drawWalkway(ctx: CanvasRenderingContext2D, walkway: Walkway, view: CrowdView): void {
  const picked = view.selectedId === walkway.id;
  if (view.clean && !walkway.showInVideo) return;
  const points = walkwayPoints(walkway).map(view.toScreen);
  ctx.save();
  ctx.globalAlpha *= view.alphaOf(walkway.id);
  ctx.strokeStyle = picked && !view.clean ? ACCENT : view.tone.ink;
  ctx.lineWidth = picked ? 2.5 : 1.5;
  ctx.setLineDash([2, 7]);
  ctx.lineCap = 'round';
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.stroke();
  // An arrow head at the far end shows the direction.
  if (!view.clean) {
    const end = points.at(-1)!;
    const before = points.at(-2)!;
    const angle = Math.atan2(end.y - before.y, end.x - before.x);
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(end.x - 11 * Math.cos(angle - 0.45), end.y - 11 * Math.sin(angle - 0.45));
    ctx.lineTo(end.x, end.y);
    ctx.lineTo(end.x - 11 * Math.cos(angle + 0.45), end.y - 11 * Math.sin(angle + 0.45));
    ctx.stroke();
  }
  ctx.restore();
}

/** The whole people layer for one frame, `seconds` on the simulation clock. */
export function drawCrowd(ctx: CanvasRenderingContext2D, walkways: readonly Walkway[], offices: readonly Office[], seconds: number, view: CrowdView): void {
  if (walkways.length === 0 && offices.length === 0) return;
  for (const office of offices) drawRoom(ctx, office, view);
  for (const walkway of walkways) drawWalkway(ctx, walkway, view);

  const actors = crowdAt(walkways, offices, seconds);
  const busy = new Set(actors.flatMap((a) => (a.desk ? [`${a.desk.officeId}:${a.desk.index}`] : [])));
  const alphaOfActor = (a: Actor): number => view.alphaOf(a.key.slice(0, a.key.lastIndexOf(':')));
  const draw = (a: Actor): void => {
    ctx.save();
    ctx.globalAlpha *= alphaOfActor(a);
    drawActor(ctx, a, view);
    ctx.restore();
  };

  // Chairs, then those sitting, then the desks in front of them, then
  // everyone on their feet.
  const atDesk = (office: Office, paint: (index: number) => void): void => {
    officeLayout(office).seats.forEach((seat, index) => {
      const feet = view.toScreen(seat);
      ctx.save();
      ctx.globalAlpha *= view.alphaOf(office.id);
      ctx.translate(feet.x, feet.y);
      paint(index);
      ctx.restore();
    });
  };
  for (const office of offices) atDesk(office, () => drawChair(ctx, 'picto', dark(view.tone) ? '#64748b' : '#475569', office.height * view.zoom));
  actors.filter((a) => a.desk).forEach(draw);
  for (const office of offices) {
    atDesk(office, (index) => {
      const unit = unitFor(office.height) * view.zoom;
      ctx.scale(unit, unit);
      drawDesk(ctx, view, busy.has(`${office.id}:${index}`));
    });
  }
  actors.filter((a) => !a.desk).forEach(draw);
}
