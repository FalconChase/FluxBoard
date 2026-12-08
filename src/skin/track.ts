import type { Point } from './crowd';

/**
 * Turns the points a path was dragged through into a circuit-board track: runs
 * at 0, 45 and 90 degrees with rounded corners, entering a chamber through the
 * middle of a wall. Pure geometry, so the same board always gives the same line.
 */

export interface Wall {
  x: number;
  y: number;
  w: number;
  h: number;
  /** A chamber: paths use its left and right walls only. */
  sides?: boolean;
  /** A home, whose walls shared with the next home are inner doors. */
  home?: boolean;
  /** An elevator shaft, which may be several floors tall. */
  lift?: boolean;
  id?: string;
  /** How a chamber's doors open. */
  door?: DoorStyle;
}

export type DoorStyle = 'sliding' | 'swing';

/** How far above a chamber's bottom edge its floor, and so its doors, are. */
export const FLOOR_INSET = 5;
const floorOf = (r: Wall): number => r.y + r.h - FLOOR_INSET;

/** Where a track passes through a chamber's wall. */
export interface Door {
  x: number;
  y: number;
  /** True in a left or right wall, false in the top or bottom one. */
  upright: boolean;
  /** Set for a chamber door, which stands on the floor and opens. */
  style?: DoorStyle;
}

const chamberDoor = (r: Wall, x: number): Door => ({ x, y: floorOf(r), upright: true, style: r.door ?? 'sliding' });

/** Straight run out of a doorway before the track may turn. */
const STUB = 18;
const CORNER = 16;
const CORNER_STEPS = 6;
/** How near a path's end must be to a chamber to connect to it. */
export const DOOR_REACH = 20;

const holds = (r: Wall, p: Point): boolean => p.x >= r.x - DOOR_REACH && p.x <= r.x + r.w + DOOR_REACH && p.y >= r.y - DOOR_REACH && p.y <= r.y + r.h + DOOR_REACH;
const middle = (r: Wall): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

const meets = (a: Wall, b: Wall, side: number): boolean => Math.abs(side > 0 ? b.x - (a.x + a.w) : b.x + b.w - a.x) < 2;
const nextDoor = (a: Wall, b: Wall, side: number): boolean => meets(a, b, side) && Math.abs(b.y - a.y) < a.h / 2;
/** Whether a shaft passes the floor `room` is on. */
const passes = (lift: Wall, room: Wall): boolean => lift.y <= room.y + 2 && lift.y + lift.h >= room.y + room.h - 2;

/** Out of a building: down to the ground floor, then along it to the end.
 * `wall` is the room or shaft whose side faces outdoors, `home` the last home
 * walked through on the way. */
function wayOut(room: Wall, side: number, rooms: readonly Wall[]): { wall: Wall; home: Wall } {
  let home = room;
  for (;;) {
    const below = rooms.find((r) => r.home && Math.abs(r.y - (home.y + home.h)) < 2 && Math.abs(r.x - home.x) < home.w / 2);
    if (!below) break;
    home = below;
  }
  let wall = home;
  for (;;) {
    const lift = rooms.find((r) => r.lift && meets(wall, r, side) && passes(r, home));
    // A shaft is crossed at this floor's height.
    const next = lift ? { ...lift, y: home.y, h: home.h } : rooms.find((r) => r.home && nextDoor(wall, r, side));
    if (!next) return { wall, home };
    wall = next;
    if (!next.lift) home = next;
  }
}

/** The inner doors: between homes side by side, and onto a shaft. */
export function sharedDoors(rooms: readonly Wall[]): Door[] {
  const homes = rooms.filter((r) => r.home);
  const between = homes.flatMap((a) => homes.filter((b) => nextDoor(a, b, 1)).map(() => chamberDoor(a, a.x + a.w)));
  const onto = rooms
    .filter((r) => r.lift)
    .flatMap((lift) => homes.flatMap((h) => (!passes(lift, h) ? [] : meets(h, lift, 1) ? [chamberDoor(h, h.x + h.w)] : meets(h, lift, -1) ? [chamberDoor(h, h.x)] : [])));
  return [...between, ...onto];
}

/** The middle of the wall facing `towards`, and the point just outside it.
 * `stacked`: the other chamber is above or below, so both take the right. */
function doorway(from: Wall, towards: Point, rooms: readonly Wall[], stacked: boolean): { door: Door; out: Point; home?: string } {
  const dx = towards.x - middle(from).x;
  const nx = dx / (from.w / 2);
  const ny = (towards.y - middle(from).y) / (from.h / 2);
  const upright = from.sides || Math.abs(nx) >= Math.abs(ny);
  const sx = upright ? (stacked && Math.abs(dx) < from.w ? 1 : Math.sign(nx) || 1) : 0;
  const sy = upright ? 0 : Math.sign(ny) || 1;
  const exit = from.home ? wayOut(from, sx, rooms) : undefined;
  const room = exit?.wall ?? from;
  const c = middle(room);
  const door: Door = room.sides ? chamberDoor(room, c.x + (sx * room.w) / 2) : { x: c.x + (sx * room.w) / 2, y: c.y + (sy * room.h) / 2, upright };
  return { door, out: { x: door.x + sx * STUB, y: door.y + sy * STUB }, home: exit?.home.id };
}

/** Straight, then 45 degrees, then straight again. */
function leg(a: Point, b: Point): Point[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const diagonal = Math.min(Math.abs(dx), Math.abs(dy));
  const run = (Math.max(Math.abs(dx), Math.abs(dy)) - diagonal) / 2;
  const level = Math.abs(dx) >= Math.abs(dy);
  const first = { x: a.x + (level ? Math.sign(dx) * run : 0), y: a.y + (level ? 0 : Math.sign(dy) * run) };
  return [a, first, { x: first.x + Math.sign(dx) * diagonal, y: first.y + Math.sign(dy) * diagonal }, b];
}

const gap = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y);

/** Drops repeated points and those in the middle of a straight run. */
function simplified(points: readonly Point[]): Point[] {
  const kept: Point[] = [];
  for (const p of points) {
    if (kept.length > 0 && gap(kept.at(-1)!, p) < 0.5) continue;
    const a = kept.at(-2);
    const b = kept.at(-1);
    if (a && b) {
      const cross = (b.x - a.x) * (p.y - b.y) - (b.y - a.y) * (p.x - b.x);
      const onward = (b.x - a.x) * (p.x - b.x) + (b.y - a.y) * (p.y - b.y) > 0;
      if (Math.abs(cross) < 0.5 && onward) kept.pop();
    }
    kept.push(p);
  }
  return kept;
}

function rounded(points: readonly Point[]): Point[] {
  if (points.length < 3) return [...points];
  const out: Point[] = [points[0]!];
  for (let i = 1; i < points.length - 1; i++) {
    const [a, v, b] = [points[i - 1]!, points[i]!, points[i + 1]!];
    const r = Math.min(CORNER, gap(a, v) / 2, gap(v, b) / 2);
    const toward = (p: Point): Point => ({ x: v.x + ((p.x - v.x) * r) / gap(v, p), y: v.y + ((p.y - v.y) * r) / gap(v, p) });
    const from = toward(a);
    const to = toward(b);
    for (let step = 0; step <= CORNER_STEPS; step++) {
      const t = step / CORNER_STEPS;
      const u = 1 - t;
      out.push({ x: u * u * from.x + 2 * u * t * v.x + t * t * to.x, y: u * u * from.y + 2 * u * t * v.y + t * t * to.y });
    }
  }
  out.push(points.at(-1)!);
  return out;
}

/** `ends`: for a home, the one the path really leaves from. */
export function track(raw: readonly Point[], rooms: readonly Wall[]): { points: Point[]; doors: Door[]; ends: (string | undefined)[] } {
  const roomAt = (p: Point): Wall | undefined => rooms.find((r) => !r.lift && holds(r, p));
  const first = roomAt(raw[0]!);
  const last = roomAt(raw.at(-1)!);
  const bends = raw.slice(1, -1);
  // Both ends in the one room: nothing to connect.
  if (first && first === last && bends.length === 0) return { points: [...raw], doors: [], ends: [] };

  const direct = bends.length === 0 && !!first && !!last;
  const start = first && doorway(first, bends[0] ?? (last ? middle(last) : raw.at(-1)!), rooms, direct);
  const end = last && doorway(last, bends.at(-1) ?? (first ? middle(first) : raw[0]!), rooms, direct);
  const stops = [start?.out ?? raw[0]!, ...bends, end?.out ?? raw.at(-1)!];
  const run = stops.slice(1).flatMap((stop, i) => leg(stops[i]!, stop));
  const line = [...(start ? [start.door] : []), ...run, ...(end ? [end.door] : [])];
  return {
    points: rounded(simplified(line.map(({ x, y }) => ({ x, y })))),
    doors: [start?.door, end?.door].filter((d): d is Door => d !== undefined),
    ends: [start?.home, end?.home],
  };
}
