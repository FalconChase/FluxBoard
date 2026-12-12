import type { PersonStyle } from './people';
import type { FigureLook } from './styles/figureParts';
import { GROUND, blend, ease, resting, walking, working, type Rig } from './peopleRig';

/**
 * Walkways and offices: people who are scenery, not data. Nothing here knows
 * about the simulation except its clock.
 *
 * Everything is a pure function of the time asked for. Nobody's position is
 * remembered from the last frame, so a seek, a reset and an export all show
 * the same people doing the same things.
 */

export interface Point {
  x: number;
  y: number;
}

/** How the ground under a path looks. */
export type Surface = 'standard' | 'sidewalk' | 'crosswalk' | 'queue';
export const SURFACES: { value: Surface; label: string }[] = [
  { value: 'standard', label: 'Standard' },
  { value: 'sidewalk', label: 'Sidewalk' },
  { value: 'crosswalk', label: 'Crosswalk' },
  { value: 'queue', label: 'Queue line' },
];

export interface WalkwaySettings {
  surface?: Surface;
  /** Bends of the line, relative to the walkway's position; at least two. */
  points: Point[];
  people: number;
  style: PersonStyle;
  /** How tall the people are, in world units. */
  height: number;
  /** 1 is a normal walk. */
  pace: number;
  /** Walk to the end, turn and come back. Ignored when it leads to an office. */
  bothWays?: boolean;
  /** Pictogram walkers only. */
  look?: FigureLook;
  /** Draw the line itself in recordings too. */
  showInVideo?: boolean;
}

export interface OfficeSettings {
  desks: number;
  /** Seconds each person spends at a desk. */
  workSec: number;
  /** How tall a person at a desk is, in world units. */
  height: number;
  title?: string;

}

export interface Walkway extends WalkwaySettings {
  id: string;
  position: Point;
}

export interface Office extends OfficeSettings {
  id: string;
  position: Point;
}

export const DEFAULT_PERSON_HEIGHT = 60;
export const MAX_PEOPLE = 24;
export const MAX_DESKS = 9;

/** A surface worth seeing is shown in videos from the start. */
export const newWalkway = (surface: Surface = 'standard'): WalkwaySettings => ({
  points: [{ x: -150, y: 0 }, { x: 150, y: 0 }],
  people: 3,
  style: 'picto',
  height: DEFAULT_PERSON_HEIGHT,
  pace: 1,
  showInVideo: true,
  ...(surface === 'standard' ? {} : { surface }),
});
export const newOffice = (): OfficeSettings => ({ desks: 3, workSec: 8, height: DEFAULT_PERSON_HEIGHT, title: 'Office' });


export const MAX_JOINED_ROOMS = 4;

/* ----------------------------------------------------------------- the room */

/** World units per drawing unit of the people rig, for a figure `height` tall. */
export const unitFor = (height: number): number => height / 240;

const CELL_W = 190;
const CELL_H = 290;
const MARGIN = 24;
const SIGN_H = 46;
/** Where in its cell a person stands to take the desk, from the left. */
const SEAT_IN_CELL = 62;
const FEET_IN_CELL = 262;

export interface OfficeLayout {
  /** The room, in world units. */
  x: number;
  y: number;
  w: number;
  h: number;
  unit: number;
  /** Where the feet of each desk's occupant go. */
  seats: Point[];
}

export function officeLayout(office: Office): OfficeLayout {
  const unit = unitFor(office.height);
  const desks = Math.max(1, Math.min(MAX_DESKS, Math.round(office.desks)));
  const columns = Math.min(3, desks);
  const rows = Math.ceil(desks / columns);
  const w = (columns * CELL_W + MARGIN * 2) * unit;
  const h = (rows * CELL_H + SIGN_H + MARGIN) * unit;
  const x = office.position.x - w / 2;
  const y = office.position.y - h / 2;
  const seats = Array.from({ length: desks }, (_, i) => ({
    x: x + (MARGIN + (i % columns) * CELL_W + SEAT_IN_CELL) * unit,
    y: y + (SIGN_H + Math.floor(i / columns) * CELL_H + FEET_IN_CELL) * unit,
  }));
  return { x, y, w, h, unit, seats };
}

/* ------------------------------------------------------------------- routes */

export const walkwayPoints = (w: Walkway): Point[] => w.points.map((p) => ({ x: w.position.x + p.x, y: w.position.y + p.y }));

const gap = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y);
export const lineLength = (points: readonly Point[]): number => points.slice(1).reduce((sum, p, i) => sum + gap(points[i]!, p), 0);

/** The point `distance` along a line, and which way the line runs there. */
export function along(points: readonly Point[], distance: number): { x: number; y: number; dx: number } {
  let left = Math.max(0, distance);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const len = gap(a, b);
    if (left <= len || i === points.length - 1) {
      const t = len > 0 ? Math.min(1, left / len) : 0;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, dx: len > 0 ? (b.x - a.x) / len : 0 };
    }
    left -= len;
  }
  return { ...points[0]!, dx: 0 };
}

export const inside = (p: Point, room: OfficeLayout, slack: number): boolean => p.x >= room.x - slack && p.x <= room.x + room.w + slack && p.y >= room.y - slack && p.y <= room.y + room.h + slack;

/**
 * Cuts a route short where it meets the wall, so a queue waits outside the room
 * and not among the desks, however far in the end was dragged.
 */
export function toTheDoor(route: Point[], room: OfficeLayout, clearance: number): Point[] {
  const outside = (p: Point): boolean => !inside(p, room, clearance);
  for (let i = route.length - 1; i > 0; i--) {
    const from = route[i - 1]!;
    const to = route[i]!;
    if (!outside(from)) continue;
    if (outside(to)) return route.slice(0, i + 1);
    // Halve towards the crossing: `near` stays outside, `far` inside.
    let near = 0;
    let far = 1;
    const at = (f: number): Point => ({ x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f });
    for (let step = 0; step < 24; step++) {
      const mid = (near + far) / 2;
      if (outside(at(mid))) near = mid;
      else far = mid;
    }
    return [...route.slice(0, i), at(near)];
  }
  // The whole walkway is in the room: leave it as drawn.
  return route;
}

export interface Connection {
  office: Office;
  /** The walkway's line, ordered to finish at the office door. */
  route: Point[];
}

/** A walkway leads to an office when one of its ends is in or against the room. */
export function connection(walkway: Walkway, offices: readonly Office[]): Connection | undefined {
  const points = walkwayPoints(walkway);
  for (const route of [points, [...points].reverse()]) {
    const end = route.at(-1)!;
    const office = offices.find((o) => inside(end, officeLayout(o), o.height * 0.3));
    if (office) return { office, route: toTheDoor(route, officeLayout(office), walkway.height * 0.15) };
  }
  return undefined;
}

/* ------------------------------------------------------------------- people */

/** Where somebody is, before deciding how to draw them. */
interface Spot {
  x: number;
  y: number;
  /** Ground covered on this leg, which drives the stride. */
  covered: number;
  /** Which way to face: 1 right, -1 left. */
  facing: 1 | -1;
  /** 0 on their feet .. 1 settled at a desk. */
  seated: number;
  alpha: number;
}

export interface Actor {
  key: string;
  x: number;
  y: number;
  height: number;
  style: PersonStyle;
  look?: FigureLook;
  /** Their own time, for a face that blinks. */
  ms?: number;
  rig: Rig;
  facing: 1 | -1;
  alpha: number;
  /** Set while working: the desk they are at. */
  desk?: { officeId: string; index: number };
  /** Using a lift: which one, and where its cab is for them. */
  cab?: { lift: string; y: number };
  /** On the move, so a door opens for them. */
  walking?: boolean;
  /** The money in their hand, as shown. */
  bill?: string;
}

/** Seconds over which movement is measured, which also eases starts and stops. */
const LOOK_BACK = 0.3;
const SIT_SEC = 0.6;
const STRIDE_PER_HEIGHT = 2.9 / 4;
const SPEED_PER_HEIGHT = 0.9;

const mod = (a: number, n: number): number => ((a % n) + n) % n;
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
/** A fixed 0..1 for somebody, to keep neighbours out of step. */
function seed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

const facingFor = (dx: number): 1 | -1 => (dx < -0.2 ? -1 : 1);
/** Fades somebody in and out at the open end of a walkway. */
const fade = (distance: number, over: number): number => clamp01(distance / over);

const headcount = (w: Walkway): number => Math.max(0, Math.min(MAX_PEOPLE, Math.round(w.people)));

/** A walkway that leads nowhere in particular: along it, again and again. */
function stroll(w: Walkway, index: number, t: number): Spot | undefined {
  const points = walkwayPoints(w);
  const length = lineLength(points);
  if (length <= 0) return undefined;
  const own = seed(`${w.id}:${index}`);
  const speed = w.height * SPEED_PER_HEIGHT * Math.max(0.1, w.pace) * (0.9 + 0.2 * own);
  const walk = length / speed;
  const pause = w.bothWays ? 1.5 : 0;
  const period = w.bothWays ? 2 * (walk + pause) : walk;
  const u = mod(t + (period * (index + own * 0.4)) / Math.max(1, headcount(w)), period);
  const returning = !!w.bothWays && u >= walk + pause;
  const d = returning ? length - Math.min(length, (u - walk - pause) * speed) : Math.min(length, u * speed);
  const at = along(points, d);
  const open = w.bothWays ? 1 : Math.min(fade(d, w.height * 0.4), fade(length - d, w.height * 0.4));
  return { x: at.x, y: at.y, covered: returning ? length - d : d, facing: facingFor(returning ? -at.dx : at.dx), seated: 0, alpha: open };
}

interface Member {
  walkway: Walkway;
  index: number;
  route: Point[];
  length: number;
  speed: number;
}

interface Shift {
  /** Everybody's round: out, work and back. */
  period: number;
  work: number;
  /** More people than desks, so the spare time is spent queueing at the door. */
  queues: boolean;
  /** When this member sits down, and the walk between door and desk. */
  plans: { sitAt: number; toDesk: number; desk: number; seat: Point }[];
}

/** Shares an office's desks out so that nobody ever needs the same one at once. */
function rota(members: readonly Member[], office: Office): Shift {
  const { seats } = officeLayout(office);
  const work = Math.max(1, office.workSec);
  const turns = Math.ceil(members.length / seats.length);
  const walks = members.map((m, i) => {
    const seat = seats[i % seats.length]!;
    return { seat, desk: i % seats.length, toDesk: gap(m.route.at(-1)!, seat) / m.speed, path: m.length / m.speed };
  });
  const longest = Math.max(...walks.map((w) => w.toDesk + w.path));
  const period = Math.max(2 * longest + work + 2, turns * (work + 1.5));
  const slot = period / turns;
  return {
    period,
    work,
    queues: turns > 1,
    plans: walks.map((w, i) => ({ sitAt: Math.floor(i / seats.length) * slot + (w.desk * slot) / seats.length, toDesk: w.toDesk, desk: w.desk, seat: w.seat })),
  };
}

function atOffice(members: readonly Member[], shift: Shift, i: number, t: number): Spot | undefined {
  const m = members[i]!;
  const plan = shift.plans[i]!;
  const { period, work } = shift;
  const door = m.route.at(-1)!;
  const walkPath = m.length / m.speed;
  const since = mod(t - plan.sitAt, period);
  const open = (d: number): number => fade(d, m.walkway.height * 0.4);
  const onPath = (d: number, back: boolean, covered: number): Spot => {
    const at = along(m.route, d);
    return { x: at.x, y: at.y, covered, facing: facingFor(back ? -at.dx : at.dx), seated: 0, alpha: open(d) };
  };
  const between = (from: Point, to: Point, f: number, covered: number): Spot => ({
    x: from.x + (to.x - from.x) * f,
    y: from.y + (to.y - from.y) * f,
    covered,
    facing: facingFor((to.x - from.x) / (gap(from, to) || 1)),
    seated: 0,
    alpha: 1,
  });

  if (since < work) {
    return { x: plan.seat.x, y: plan.seat.y, covered: 0, facing: 1, seated: ease(Math.min(since, work - since) / SIT_SEC), alpha: 1 };
  }
  // Getting up and out.
  const left = since - work;
  if (left < plan.toDesk) return between(plan.seat, door, left / plan.toDesk, left * m.speed);
  if (left < plan.toDesk + walkPath) {
    const gone = (left - plan.toDesk) * m.speed;
    return onPath(m.length - gone, true, plan.toDesk * m.speed + gone);
  }
  // Heading back for the next turn.
  const toSit = period - since;
  if (toSit <= plan.toDesk) return between(door, plan.seat, 1 - toSit / plan.toDesk, (plan.toDesk - toSit) * m.speed);

  if (!shift.queues) {
    const out = toSit - plan.toDesk;
    if (out > walkPath) return undefined;
    return onPath(m.length - out * m.speed, false, m.length - out * m.speed);
  }
  const came = since - (work + plan.toDesk + walkPath);
  // The queue: a place behind the door for each one due in sooner, closing
  // up smoothly as they go in.
  let ahead = 0;
  members.forEach((other, k) => {
    if (k === i || other.walkway.id !== m.walkway.id) return;
    const theirs = shift.plans[k]!;
    const toGo = period - mod(t - theirs.sitAt, period) - theirs.toDesk;
    const mine = toSit - plan.toDesk;
    const waiting = mod(t - theirs.sitAt, period) >= work + theirs.toDesk + 2 * (other.length / other.speed);
    if (waiting && toGo > 0 && toGo < mine) ahead += ease(toGo / 0.8);
  });
  const d = Math.min(came * m.speed, Math.max(0, m.length - ahead * m.walkway.height * 0.45));
  return onPath(d, false, d);
}

/** Everybody on the board at `t` seconds. */
export function crowdAt(walkways: readonly Walkway[], offices: readonly Office[], t: number): Actor[] {
  const actors: Actor[] = [];
  const staff = new Map<string, { office: Office; members: Member[] }>();

  const add = (w: Walkway, index: number, where: (time: number) => Spot | undefined, deskAt?: Actor['desk']): void => {
    const now = where(t);
    if (!now || now.alpha <= 0) return;
    const before = where(t - LOOK_BACK) ?? now;
    const speed = w.height * SPEED_PER_HEIGHT * Math.max(0.1, w.pace);
    const walk = clamp01(gap(before, now) / (speed * LOOK_BACK));
    const own = seed(`${w.id}:${index}`);
    const ms = (t + own * 9) * 1000;
    const stride = walking(now.covered / (w.height * STRIDE_PER_HEIGHT) + own);
    let rig = blend(resting('stand', ms), stride, ease(walk));
    if (now.seated > 0) rig = blend(rig, working(ms), now.seated);
    actors.push({
      key: `${w.id}:${index}`,
      x: now.x,
      y: now.y,
      height: w.height,
      style: w.style,
      ...(w.look ? { look: w.look } : {}),
      ms,
      rig,
      facing: now.facing,
      alpha: now.alpha,
      ...(now.seated > 0 && deskAt ? { desk: deskAt } : {}),
    });
  };

  for (const w of [...walkways].sort((a, b) => a.id.localeCompare(b.id))) {
    const to = connection(w, offices);
    if (!to) {
      for (let i = 0; i < headcount(w); i++) add(w, i, (time) => stroll(w, i, time));
      continue;
    }
    const team = staff.get(to.office.id) ?? { office: to.office, members: [] };
    staff.set(to.office.id, team);
    const length = lineLength(to.route);
    // One pace per walkway, so a queue never has to pass through itself.
    const speed = w.height * SPEED_PER_HEIGHT * Math.max(0.1, w.pace);
    for (let i = 0; i < headcount(w); i++) team.members.push({ walkway: w, index: i, route: to.route, length, speed });
  }

  for (const { office, members } of staff.values()) {
    if (members.length === 0) continue;
    const shift = rota(members, office);
    members.forEach((m, i) => add(m.walkway, m.index, (time) => atOffice(members, shift, i, time), { officeId: office.id, index: shift.plans[i]!.desk }));
  }

  // Nearer the bottom of the board is nearer the viewer.
  return actors.sort((a, b) => a.y - b.y);
}

/** Feet to the top of the drawing, for hit areas and culling. */
export const actorHeadroom = (height: number): number => unitFor(height) * GROUND;
