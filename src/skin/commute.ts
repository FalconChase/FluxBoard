import { stationSettings } from '../core/nodes/station';
import type { PeopleMap, Workers } from '../core/people';
import { DEFAULT_PERSON_HEIGHT, along, inside, lineLength, walkwayPoints, type Actor, type OfficeLayout, type Point, type Walkway } from './crowd';
import { reaching, resting, walking } from './peopleRig';
import { ROOM_H, ROOM_W, shaftOf, type Piece } from './building';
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
  /** SkyCity: people walk only on the level. */
  sky?: boolean;
}

/** A path joining two chambers. */
export interface Line {
  walkway: Walkway;
  a: string;
  b: string;
  /** From the wall of `a` to the wall of `b`. */
  route: Point[];
  /** A ride: the middle leg of `route` is up or down this shaft. */
  lift?: { id: string; ground: number };
}

const SPEED_PER_HEIGHT = 0.9;
const STRIDE_PER_HEIGHT = 2.9 / 4;
export const STATION_W = ROOM_W;
export const STATION_H = ROOM_H;

/** A chamber's floor plan around its node. */
export function stationRect(position: Point): OfficeLayout {
  return { x: position.x - STATION_W / 2, y: position.y - STATION_H / 2, w: STATION_W, h: STATION_H, unit: 0.25, seats: [] };
}

const sectorOf = (s: Station): string => stationSettings(s.config).sector;
const isHome = (s: Station): boolean => sectorOf(s) === 'residential';
const isLift = (s: Station): boolean => sectorOf(s) === 'elevator';
/** Anything with walls can join a building; a farm cannot. */
const isRoom = (s: Station): boolean => !isLift(s) && sectorOf(s) !== 'agricultural';
const floorY = (p: Point): number => p.y + STATION_H / 2 - FLOOR_INSET;

/** The homes and elevators, as pieces of buildings. */
export const piecesOf = (stations: readonly Station[]): Piece[] =>
  stations.filter((s) => isRoom(s) || isLift(s)).map((s) => ({ id: s.id, position: s.position, lift: isLift(s) }));

/** Every chamber as paths see it; an elevator is as tall as its shaft. */
export function wallsOf(stations: readonly Station[]): Wall[] {
  const pieces = piecesOf(stations);
  return stations.map((s) => ({
    ...(isLift(s) ? shaftOf({ id: s.id, position: s.position, lift: true }, pieces).rect : stationRect(s.position)),
    id: s.id,
    sides: true,
    home: isRoom(s),
    lift: isLift(s),
    door: s.config.doorStyle === 'swing' ? 'swing' : 'sliding',
  }));
}

const chamberAt = (point: Point, board: Board): Station | undefined => board.stations.find((s) => !isLift(s) && inside(point, stationRect(s.position), 20));

export function commuteLines(board: Board): Line[] {
  const walked = [...board.walkways]
    .sort((x, y) => x.id.localeCompare(y.id))
    .flatMap((walkway): Line[] => {
      const points = walkwayPoints(walkway);
      const a = chamberAt(points[0]!, board);
      const b = chamberAt(points.at(-1)!, board);
      if (!a || !b || a.id === b.id) return [];
      const { points: route, ends } = track(board.sky ? [points[0]!, points.at(-1)!] : points, wallsOf(board.stations));
      if (board.sky && Math.abs(route[0]!.y - route.at(-1)!.y) > 2) return [];
      // From a home the path starts at the building's ground-floor exit.
      return [{ walkway, a: ends[0] ?? a.id, b: ends[1] ?? b.id, route }];
    });
  return [...walked, ...innerDoors(board), ...liftRides(board)];
}

/** Homes that share a wall have a door between them: a path nobody draws. */
function innerDoors(board: Board): Line[] {
  const homes = board.stations.filter(isRoom).sort((x, y) => x.id.localeCompare(y.id));
  return homes.flatMap((a, i) =>
    homes.slice(i + 1).flatMap((b) => {
      if (Math.abs(Math.abs(a.position.x - b.position.x) - STATION_W) >= 2 || Math.abs(a.position.y - b.position.y) >= 2) return [];
      const route = [a, b].map((h) => ({ x: h.position.x, y: floorY(h.position) }));
      const walkway: Walkway = { id: `door:${a.id}:${b.id}`, position: { x: 0, y: 0 }, points: route, people: 0, style: 'picto', height: DEFAULT_PERSON_HEIGHT, pace: 1 };
      return [{ walkway, a: a.id, b: b.id, route }];
    }),
  );
}

/** Between any two homes on a shaft: in, up or down, and out. */
function liftRides(board: Board): Line[] {
  const pieces = piecesOf(board.stations);
  return pieces
    .filter((p) => p.lift)
    .flatMap((lift) => {
      const rooms = shaftOf(lift, pieces).rooms.sort((x, y) => x.id.localeCompare(y.id));
      const ground = Math.max(...rooms.map((r) => floorY(r.position)));
      return rooms.flatMap((a, i) =>
        rooms.slice(i + 1).map((b): Line => {
          const route = [
            { x: a.position.x, y: floorY(a.position) },
            { x: lift.position.x, y: floorY(a.position) },
            { x: lift.position.x, y: floorY(b.position) },
            { x: b.position.x, y: floorY(b.position) },
          ];
          const walkway: Walkway = { id: `lift:${lift.id}:${a.id}:${b.id}`, position: { x: 0, y: 0 }, points: route, people: 0, style: 'picto', height: DEFAULT_PERSON_HEIGHT, pace: 1 };
          return { walkway, a: a.id, b: b.id, route, lift: { id: lift.id, ground } };
        }),
      );
    });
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
      const base = { key: id, height, style: lead?.style ?? ('picto' as const), ...(lead?.look ? { look: lead.look } : {}), ms, alpha: 1 };
      const worker = workers[id];
      const doing = !worker ? undefined : t < worker.now.since && worker.was ? worker.was : worker.now;

      const standing = (chamberId: string): Actor[] => {
        const at = spot(chamberId);
        // Busy hands at work, at ease at home.
        return at ? [{ ...base, x: at.x, y: at.y, rig: chamberId === home.id ? resting('stand', ms) : reaching(ms), facing: 1 }] : [];
      };
      /** Walks to the shaft, stands in the cab, walks out. The cab comes up
       * from the ground floor to fetch them and goes back down after. */
      const riding = (lift: { id: string; ground: number }, forward: Point[], from: Point, to: Point, progress: number): Actor[] => {
        const points = [from, forward[1]!, forward[2]!, to];
        const boarded = lineLength(points.slice(0, 2));
        const landed = boarded + Math.abs(points[2]!.y - points[1]!.y);
        const total = lineLength(points);
        const distance = progress * total;
        const at = along(points, distance);
        const aboard = distance >= boarded && distance <= landed;
        const mix = (a: number, b: number, f: number): number => a + (b - a) * Math.min(1, Math.max(0, f));
        const cab = aboard
          ? at.y
          : distance < boarded
            ? mix(lift.ground, points[1]!.y, distance / boarded)
            : mix(points[2]!.y, lift.ground, (distance - landed) / Math.max(1, total - landed));
        return [
          {
            ...base,
            x: at.x,
            y: at.y,
            rig: aboard ? resting('stand', ms) : walking(distance / (height * STRIDE_PER_HEIGHT) + own),
            facing: facingFor((distance < boarded ? points[1]!.x - from.x : to.x - points[2]!.x) || 1),
            walking: !aboard,
            cab: { lift: lift.id, y: cab },
          },
        ];
      };
      if (!doing) return standing(home.id);
      if (doing.kind === 'work') return standing(doing.at);

      const line = lines.get(doing.link);
      if (!line) return standing(home.id);
      const forward = line.b === doing.to ? line.route : [...line.route].reverse();
      const progress = Math.min(1, Math.max(0, (t - doing.since) / doing.ticks));
      if (line.lift) return riding(line.lift, forward, spot(doing.from)!, spot(doing.to)!, progress);
      const start = spot(doing.from);
      const end = spot(doing.to);
      const points = [...(start ? [start] : []), ...forward, ...(end ? [end] : [])];
      const distance = Math.min(1, Math.max(0, (t - doing.since) / doing.ticks)) * lineLength(points);
      const at = along(points, distance);
      return [{ ...base, x: at.x, y: at.y, rig: walking(distance / (height * STRIDE_PER_HEIGHT) + own), facing: facingFor(at.dx), walking: true }];
    })
    .sort((a, b) => a.y - b.y);
}
