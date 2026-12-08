import { stationSettings } from '../core/nodes/station';
import type { PeopleMap, Workers } from '../core/people';
import { DEFAULT_PERSON_HEIGHT, along, inside, lineLength, walkwayPoints, type Actor, type OfficeLayout, type Point, type Walkway } from './crowd';
import { reaching, resting, walking } from './peopleRig';
import { FLOOR_INSET, track, type Wall } from './track';

/**
 * Turns the board's paths and chamber nodes into the map the simulation's
 * workers follow, and their state back into figures to draw.
 */

export interface Station {
  id: string;
  position: Point;
  config: Record<string, unknown>;
}

export interface Board {
  walkways: readonly Walkway[];
  stations: readonly Station[];
}

/** A path joining two chambers. */
export interface Line {
  walkway: Walkway;
  a: string;
  b: string;
  /** From the wall of `a` to the wall of `b`. */
  route: Point[];
}

const SPEED_PER_HEIGHT = 0.9;
const STRIDE_PER_HEIGHT = 2.9 / 4;
export const STATION_W = 110;
export const STATION_H = 90;
export const MAX_JOINED_HOMES = 4;
/** How close a dropped home must be to a free side to snap onto it. */
const SNAP_REACH = 40;

/** A chamber's floor plan around its node. */
export function stationRect(position: Point): OfficeLayout {
  return { x: position.x - STATION_W / 2, y: position.y - STATION_H / 2, w: STATION_W, h: STATION_H, unit: 0.25, seats: [] };
}

const isHome = (s: Station): boolean => stationSettings(s.config).sector === 'residential';
/** A chamber as paths see it. */
export const chamberWall = (s: Station): Wall => ({ ...stationRect(s.position), sides: true, home: isHome(s), door: s.config.doorStyle === 'swing' ? 'swing' : 'sliding' });
/** Where somebody stands in the middle of a chamber's floor. */
const onFloor = (p: Point): Point => ({ x: p.x, y: p.y + STATION_H / 2 - FLOOR_INSET });

/** Side by side or one above the other, with no gap to speak of. */
export function homesTouch(a: Point, b: Point): boolean {
  const dx = Math.abs(a.x - b.x);
  const dy = Math.abs(a.y - b.y);
  return (Math.abs(dx - STATION_W) < 2 && dy < STATION_H / 2) || (Math.abs(dy - STATION_H) < 2 && dx < STATION_W / 2);
}

/** Every home reachable wall to wall from `start`, itself included. */
function joined(start: Point, homes: readonly Point[]): Point[] {
  const found = [start];
  for (let i = 0; i < found.length; i++) {
    for (const h of homes) if (!found.includes(h) && homesTouch(found[i]!, h)) found.push(h);
  }
  return found;
}

/** Where a home dropped at `at` should sit to share a wall with a neighbour. */
export function snapHome(at: Point, homes: readonly Point[]): Point | undefined {
  let best: { at: Point; far: number } | undefined;
  for (const h of homes) {
    if (joined(h, homes).length >= MAX_JOINED_HOMES) continue;
    for (const [dx, dy] of [[STATION_W, 0], [-STATION_W, 0]] as const) {
      const spot = { x: h.x + dx, y: h.y + dy };
      const far = Math.hypot(spot.x - at.x, spot.y - at.y);
      const taken = homes.some((o) => Math.abs(o.x - spot.x) < STATION_W - 2 && Math.abs(o.y - spot.y) < STATION_H - 2);
      if (far <= SNAP_REACH && !taken && (!best || far < best.far)) best = { at: spot, far };
    }
  }
  return best?.at;
}

const chamberAt = (point: Point, board: Board): Station | undefined => board.stations.find((s) => inside(point, stationRect(s.position), 20));

export function commuteLines(board: Board): Line[] {
  const walked = [...board.walkways]
    .sort((x, y) => x.id.localeCompare(y.id))
    .flatMap((walkway): Line[] => {
      const points = walkwayPoints(walkway);
      const a = chamberAt(points[0]!, board);
      const b = chamberAt(points.at(-1)!, board);
      if (!a || !b || a.id === b.id) return [];
      const route = track(points, board.stations.map(chamberWall)).points;
      return [{ walkway, a: a.id, b: b.id, route }];
    });
  return [...walked, ...innerDoors(board)];
}

/** Homes that share a wall have a door between them: a path nobody draws. */
function innerDoors(board: Board): Line[] {
  const homes = board.stations.filter(isHome).sort((x, y) => x.id.localeCompare(y.id));
  return homes.flatMap((a, i) =>
    homes.slice(i + 1).flatMap((b) => {
      if (!homesTouch(a.position, b.position)) return [];
      const route = [onFloor(a.position), onFloor(b.position)];
      const walkway: Walkway = { id: `door:${a.id}:${b.id}`, position: { x: 0, y: 0 }, points: route, people: 0, style: 'picto', height: DEFAULT_PERSON_HEIGHT, pace: 1 };
      return [{ walkway, a: a.id, b: b.id, route }];
    }),
  );
}

/** One worker to each home. */
function residents(board: Board): { id: string; home: Station; tasks: string[] }[] {
  return board.stations
    .filter(isHome)
    .sort((x, y) => x.id.localeCompare(y.id))
    .map((home) => ({
      id: `home:${home.id}`,
      home,
      tasks: Array.isArray(home.config.tasks) ? (home.config.tasks as string[]) : [],
    }));
}

const speedOf = (w: Walkway): number => w.height * SPEED_PER_HEIGHT * Math.max(0.1, w.pace);

export function peopleMap(board: Board, tickSec: number): PeopleMap {
  return {
    places: board.stations.map((s) => ({ id: s.id, ticks: Math.max(1, stationSettings(s.config).workSec / tickSec) })),
    links: commuteLines(board).map((l) => ({ id: l.walkway.id, a: l.a, b: l.b, ticks: Math.max(1, lineLength(l.route) / speedOf(l.walkway) / tickSec) })),
    workers: residents(board).map(({ id, home, tasks }) => ({ id, home: home.id, tasks })),
  };
}

const facingFor = (dx: number): 1 | -1 => (dx < -0.2 ? -1 : 1);

/** Every worker, `t` ticks into the simulation. */
export function commuteActors(board: Board, workers: Workers, t: number, tickSec: number): Actor[] {
  const lines = new Map(commuteLines(board).map((l) => [l.walkway.id, l]));
  const everyone = residents(board);

  return everyone
    .flatMap(({ id, home }, n): Actor[] => {
      /** This worker's own spot on a chamber's floor, fixed in advance. */
      const spot = (chamberId: string): Point | undefined => {
        const chamber = board.stations.find((s) => s.id === chamberId);
        if (!chamber) return undefined;
        const users = everyone.filter((p) => p.home.id === chamberId || p.tasks.includes(chamberId));
        const index = Math.max(0, users.findIndex((p) => p.id === id));
        const rect = stationRect(chamber.position);
        return { x: rect.x + 26 + (index % 4) * 19, y: rect.y + rect.h - FLOOR_INSET };
      };
      const own = (n * 0.37) % 1;
      const ms = (t * tickSec + own * 9) * 1000;
      const lead = board.walkways.find((w) => chamberAt(walkwayPoints(w)[0]!, board)?.id === home.id);
      const height = lead?.height ?? DEFAULT_PERSON_HEIGHT;
      const base = { key: id, height, style: lead?.style ?? ('picto' as const), alpha: 1 };
      const worker = workers[id];
      const doing = !worker ? undefined : t < worker.now.since && worker.was ? worker.was : worker.now;

      const standing = (chamberId: string): Actor[] => {
        const at = spot(chamberId);
        // Busy hands at work, at ease at home.
        return at ? [{ ...base, x: at.x, y: at.y, rig: chamberId === home.id ? resting('stand', ms) : reaching(ms), facing: 1 }] : [];
      };
      if (!doing) return standing(home.id);
      if (doing.kind === 'work') return standing(doing.at);

      const line = lines.get(doing.link);
      if (!line) return standing(home.id);
      const forward = line.b === doing.to ? line.route : [...line.route].reverse();
      const start = spot(doing.from);
      const end = spot(doing.to);
      const points = [...(start ? [start] : []), ...forward, ...(end ? [end] : [])];
      const distance = Math.min(1, Math.max(0, (t - doing.since) / doing.ticks)) * lineLength(points);
      const at = along(points, distance);
      return [{ ...base, x: at.x, y: at.y, rig: walking(distance / (height * STRIDE_PER_HEIGHT) + own), facing: facingFor(at.dx), walking: true }];
    })
    .sort((a, b) => a.y - b.y);
}
