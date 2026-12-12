import { along, crowdAt, lineLength, officeLayout, unitFor, walkwayPoints, type Actor, type Office, type Walkway } from './crowd';
import type { Door } from './track';
import { drawChair, drawFigure, personInk } from './people';
import { joints } from './peopleRig';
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
  drawFigure(ctx, actor.rig, actor.style, color, actor.height * view.zoom, actor.look, view.tone.paper, actor.ms);
  ctx.restore();
  if (actor.bill) drawBill(ctx, actor, actor.bill, feet, view);
}

/** A banknote in the front hand, with what it is worth. */
function drawBill(ctx: CanvasRenderingContext2D, actor: Actor, label: string, feet: { x: number; y: number }, view: CrowdView): void {
  const unit = unitFor(actor.height) * view.zoom;
  const hand = joints(actor.rig).armFront[2];
  ctx.save();
  ctx.globalAlpha *= actor.alpha;
  ctx.translate(feet.x + (hand[0] - 100) * unit * actor.facing, feet.y + (hand[1] - 246) * unit);
  ctx.fillStyle = '#16a34a';
  ctx.strokeStyle = '#052e16';
  ctx.lineWidth = Math.max(0.5, 3 * unit);
  ctx.beginPath();
  ctx.roundRect(-26 * unit, -15 * unit, 52 * unit, 30 * unit, 4 * unit);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 8 * unit, 0, Math.PI * 2);
  ctx.fillStyle = '#bbf7d0';
  ctx.fill();
  // The amount floats above the head, where it can be read.
  const size = 34 * unit;
  if (size >= 6) {
    ctx.translate(-(hand[0] - 100) * unit * actor.facing, -(hand[1] - 246) * unit - 262 * unit);
    ctx.font = `800 ${size}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineWidth = size * 0.22;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = view.tone.paper;
    ctx.strokeText(label, 0, 0);
    ctx.fillStyle = dark(view.tone) ? '#4ade80' : '#15803d';
    ctx.fillText(label, 0, 0);
  }
  ctx.restore();
}

/** Sidewalk, crosswalk or queue rope, under the path's own dotted line. */
function drawSurface(ctx: CanvasRenderingContext2D, walkway: Walkway, points: { x: number; y: number }[], view: CrowdView): void {
  const size = walkway.height * view.zoom;
  const trace = (lift = 0): void => {
    ctx.beginPath();
    points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y - lift) : ctx.lineTo(p.x, p.y - lift)));
  };
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'butt';
  if (walkway.surface === 'queue') {
    const rope = size * 0.32;
    ctx.strokeStyle = '#b91c1c';
    ctx.lineWidth = Math.max(1, size * 0.045);
    trace(rope);
    ctx.stroke();
    ctx.strokeStyle = '#ca8a04';
    const length = lineLength(points);
    const posts = Math.max(1, Math.round(length / (size * 0.9)));
    for (let i = 0; i <= posts; i++) {
      const at = along(points, (length * i) / posts);
      ctx.beginPath();
      ctx.moveTo(at.x, at.y);
      ctx.lineTo(at.x, at.y - rope);
      ctx.stroke();
    }
  } else {
    ctx.lineWidth = size * 0.22;
    ctx.strokeStyle = dark(view.tone) ? 'rgba(148, 163, 184, 0.28)' : 'rgba(100, 116, 139, 0.22)';
    trace();
    ctx.stroke();
    if (walkway.surface === 'crosswalk') {
      ctx.setLineDash([size * 0.13, size * 0.13]);
      ctx.strokeStyle = dark(view.tone) ? 'rgba(248, 250, 252, 0.7)' : 'rgba(30, 41, 59, 0.55)';
      trace();
      ctx.stroke();
    }
  }
  ctx.restore();
}

const trackInk = (tone: Tone): string => (dark(tone) ? 'rgba(148, 163, 184, 0.5)' : 'rgba(71, 85, 105, 0.45)');
const trackWidth = (zoom: number): number => Math.min(4, Math.max(2, 2 * zoom));

const DOOR_W = 14;
const DOOR_H = 40;
/** A walker this near a door starts it opening; this near, it is wide open. */
const DOOR_NOTICE = 48;
const DOOR_OPEN = 20;

/** 0 shut .. 1 open: a matter of where the walkers are, so it replays exactly. */
export function doorOpening(door: Door, actors: readonly Actor[]): number {
  const near = actors.reduce((best, a) => (a.walking && Math.abs(a.y - door.y) < DOOR_H / 2 ? Math.min(best, Math.abs(a.x - door.x)) : best), Infinity);
  return Math.min(1, Math.max(0, (DOOR_NOTICE - near) / (DOOR_NOTICE - DOOR_OPEN)));
}

/** A door standing on the floor, in its frame. */
function drawChamberDoor(ctx: CanvasRenderingContext2D, door: Door, open: number, view: CrowdView): void {
  const at = view.toScreen(door);
  const w = DOOR_W * view.zoom;
  const h = DOOR_H * view.zoom;
  const x = at.x - w / 2;
  const y = at.y - h;
  const panel = dark(view.tone) ? '#64748b' : '#94a3b8';
  ctx.save();
  // The doorway behind.
  ctx.fillStyle = view.tone.paper;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = dark(view.tone) ? 'rgba(2, 6, 23, 0.85)' : 'rgba(15, 23, 42, 0.18)';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = panel;
  if (door.style === 'swing') {
    // Hinged on the left: it narrows as it turns, its free edge coming nearer.
    const free = x + w * Math.cos(open * 1.35);
    const near = 3 * view.zoom * open;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(free, y - near);
    ctx.lineTo(free, at.y + near);
    ctx.lineTo(x, at.y);
    ctx.fill();
    ctx.fillStyle = view.tone.paper;
    ctx.fillRect(free - (free - x) * 0.25, y + h * 0.5, Math.max(1, view.zoom), 3 * view.zoom);
  } else {
    // Two leaves drawing apart.
    const leaf = (w / 2) * (1 - open * 0.9);
    ctx.fillRect(x, y, leaf, h);
    ctx.fillRect(x + w - leaf, y, leaf, h);
    ctx.fillStyle = view.tone.paper;
    ctx.fillRect(x + leaf - Math.max(1, view.zoom * 0.6) / 2, y, Math.max(1, view.zoom * 0.6), h);
  }
  ctx.strokeStyle = view.tone.ink;
  ctx.globalAlpha *= 0.6;
  ctx.lineWidth = Math.max(1, view.zoom);
  ctx.beginPath();
  ctx.moveTo(x, at.y);
  ctx.lineTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, at.y);
  ctx.stroke();
  ctx.restore();
}

/** A plain gap in the wall of a desk scene, with a post either side. */
function drawDoor(ctx: CanvasRenderingContext2D, door: Door, view: CrowdView): void {
  const at = view.toScreen(door);
  const half = 7 * view.zoom;
  const post = 3 * view.zoom;
  const [ax, ay] = door.upright ? [0, 1] : [1, 0];
  ctx.save();
  ctx.lineCap = 'butt';
  ctx.strokeStyle = view.tone.paper;
  ctx.lineWidth = Math.max(3, 3 * view.zoom);
  ctx.beginPath();
  ctx.moveTo(at.x - ax * half, at.y - ay * half);
  ctx.lineTo(at.x + ax * half, at.y + ay * half);
  ctx.stroke();
  ctx.strokeStyle = trackInk(view.tone);
  ctx.lineWidth = trackWidth(view.zoom);
  ctx.beginPath();
  for (const side of [-half, half]) {
    const [x, y] = [at.x + ax * side, at.y + ay * side];
    ctx.moveTo(x - ay * post, y - ax * post);
    ctx.lineTo(x + ay * post, y + ax * post);
  }
  ctx.stroke();
  ctx.restore();
}

function drawCab(ctx: CanvasRenderingContext2D, floor: { x: number; y: number }, view: CrowdView): void {
  const w = 38 * view.zoom;
  const h = 66 * view.zoom;
  ctx.save();
  ctx.fillStyle = dark(view.tone) ? 'rgba(34, 211, 238, 0.16)' : 'rgba(8, 145, 178, 0.14)';
  ctx.strokeStyle = '#0891b2';
  ctx.lineWidth = Math.max(1, 1.5 * view.zoom);
  ctx.beginPath();
  ctx.rect(floor.x - w / 2, floor.y - h, w, h);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawWalkway(ctx: CanvasRenderingContext2D, walkway: Walkway, view: CrowdView): void {
  const picked = view.selectedId === walkway.id;
  if (view.clean && !walkway.showInVideo) return;
  const points = walkwayPoints(walkway).map(view.toScreen);
  ctx.save();
  ctx.globalAlpha *= view.alphaOf(walkway.id);
  if (walkway.surface && walkway.surface !== 'standard') drawSurface(ctx, walkway, points, view);
  // The standard track: one thin quiet line, so the walkers stand out.
  if (picked && !view.clean) ctx.strokeStyle = ACCENT;
  else ctx.strokeStyle = trackInk(view.tone);
  ctx.lineWidth = trackWidth(view.zoom);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (!walkway.surface || walkway.surface === 'standard' || (picked && !view.clean)) {
    ctx.beginPath();
    points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();
  }
  // While picked, an arrow head shows which end is the far one.
  if (picked && !view.clean) {
    const end = points.at(-1)!;
    const before = points.at(-2)!;
    const angle = Math.atan2(end.y - before.y, end.x - before.x);
    ctx.beginPath();
    ctx.moveTo(end.x - 11 * Math.cos(angle - 0.45), end.y - 11 * Math.sin(angle - 0.45));
    ctx.lineTo(end.x, end.y);
    ctx.lineTo(end.x - 11 * Math.cos(angle + 0.45), end.y - 11 * Math.sin(angle + 0.45));
    ctx.stroke();
  }
  ctx.restore();
}

/** People the simulation is running, with the walkways and offices they use. */
export interface Commute {
  actors: Actor[];
  walkwayIds: ReadonlySet<string>;
  officeIds: ReadonlySet<string>;
  /** Chambers already on the board, which paths must not paint over. */
  walls?: readonly { x: number; y: number; w: number; h: number }[];
  doors?: readonly Door[];
  /** Each shaft, with where its cab waits. */
  lifts?: readonly { id: string; x: number; ground: number }[];
}

/** The whole people layer for one frame, `seconds` on the simulation clock. */
export function drawCrowd(ctx: CanvasRenderingContext2D, walkways: readonly Walkway[], offices: readonly Office[], seconds: number, view: CrowdView, commute?: Commute): void {
  if (walkways.length === 0 && offices.length === 0 && !commute?.actors.length) return;
  for (const office of offices) drawRoom(ctx, office, view);
  // Paths stop at the walls: one clip per room, so overlapping rooms still cut.
  ctx.save();
  for (const wall of [...offices.map(officeLayout), ...(commute?.walls ?? [])]) {
    const at = view.toScreen(wall);
    ctx.beginPath();
    ctx.rect(-1e5, -1e5, 2e5, 2e5);
    ctx.rect(at.x, at.y, wall.w * view.zoom, wall.h * view.zoom);
    ctx.clip('evenodd');
  }
  for (const walkway of walkways) drawWalkway(ctx, walkway, view);
  ctx.restore();

  // Whatever the simulation runs is left out of the scenery routine.
  const scenery = crowdAt(
    walkways.filter((w) => !commute?.walkwayIds.has(w.id)),
    offices.filter((o) => !commute?.officeIds.has(o.id)),
    seconds,
  );
  const actors = [...scenery, ...(commute?.actors ?? [])].sort((a, b) => a.y - b.y);
  for (const lift of commute?.lifts ?? []) {
    const riders = actors.flatMap((a) => (a.cab?.lift === lift.id ? [a.cab.y] : []));
    for (const y of riders.length > 0 ? riders : [lift.ground]) drawCab(ctx, view.toScreen({ x: lift.x, y }), view);
  }
  // Doors go under the people walking through them.
  for (const door of commute?.doors ?? []) {
    if (door.style) drawChamberDoor(ctx, door, doorOpening(door, actors), view);
    else drawDoor(ctx, door, view);
  }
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
