import type { RuntimeState } from './NodeRuntimeState';
import { runRule, stationSettings } from './nodes/station';
import type { NodeDef } from './types';

/**
 * The workers. Each lives at a Residential chamber, walks the paths to the
 * chambers on their schedule, works a shift at each, and walks home. A finished
 * shift runs that chamber's rule. They know nothing about where anything is
 * drawn: a `PeopleMap` says which places a path joins and how long it takes.
 * All times are in ticks and may be fractions, so the picture can be drawn
 * between ticks.
 */

/** Runtime-state key the workers are kept under. */
export const PEOPLE_KEY = 'people';

export interface PeopleMap {
  /** How long a shift at each place lasts, or a stay at home. */
  places: { id: string; ticks: number }[];
  /** A path walkable both ways between two places. */
  links: { id: string; a: string; b: string; ticks: number }[];
  /** `tasks`: chambers to work at in order before going home again. */
  workers: { id: string; home: string; tasks: string[] }[];
}

export type Activity =
  | { kind: 'work'; at: string; since: number }
  | { kind: 'walk'; link: string; from: string; to: string; since: number; ticks: number };

export interface Worker {
  home: string;
  now: Activity;
  /** What they were doing before, for drawing the tick in between. */
  was?: Activity;
  /** The place they are walking to. */
  goal: string;
  tasks: string[];
  /** Which task is next or being done. */
  step: number;
}

export type Workers = Record<string, Worker>;

export interface PeopleWorld {
  getNode: (id: string) => NodeDef | undefined;
  getState: (id: string) => RuntimeState;
  setState: (id: string, state: RuntimeState) => void;
}

interface Step {
  link: PeopleMap['links'][number];
  to: string;
}

/** The first leg of the quickest way from one place to another. */
function route(map: PeopleMap, from: string, goal: string): Step | undefined {
  const best = new Map<string, { cost: number; first?: Step }>([[from, { cost: 0 }]]);
  const done = new Set<string>();
  for (;;) {
    let at: string | undefined;
    for (const [place, v] of best) if (!done.has(place) && (at === undefined || v.cost < best.get(at)!.cost)) at = place;
    if (at === undefined) return undefined;
    const here = best.get(at)!;
    if (at === goal) return here.first;
    done.add(at);
    for (const link of map.links) {
      const to = link.a === at ? link.b : link.b === at ? link.a : undefined;
      if (to === undefined || done.has(to)) continue;
      const cost = here.cost + link.ticks;
      if (cost < (best.get(to)?.cost ?? Infinity)) best.set(to, { cost, first: here.first ?? { link, to } });
    }
  }
}

function change(worker: Worker, next: Activity): void {
  worker.was = worker.now;
  worker.now = next;
}

/** Sets off towards `goal`; false if no path leads there. */
function setOff(map: PeopleMap, worker: Worker, from: string, goal: string, since: number): boolean {
  const first = route(map, from, goal);
  if (!first) return false;
  worker.goal = goal;
  change(worker, { kind: 'walk', link: first.link.id, from, to: first.to, since, ticks: first.link.ticks });
  return true;
}

function goHome(map: PeopleMap, worker: Worker, from: string, since: number): void {
  if (from !== worker.home && setOff(map, worker, from, worker.home, since)) return;
  worker.goal = worker.home;
  change(worker, { kind: 'work', at: worker.home, since });
}

/** Heads for the next task that can be reached, else home. */
function nextTask(map: PeopleMap, worker: Worker, from: string, since: number): void {
  for (; worker.step < worker.tasks.length; worker.step++) {
    const task = worker.tasks[worker.step]!;
    if (task !== from && setOff(map, worker, from, task, since)) return;
  }
  worker.step = 0;
  goHome(map, worker, from, since);
}

const stay = (map: PeopleMap, place: string): number => map.places.find((p) => p.id === place)?.ticks ?? 1;

/** Everybody starts at home. */
function arrive(map: PeopleMap, before: Workers, now: number): Workers {
  const workers: Workers = {};
  for (const w of map.workers) {
    const known = before[w.id];
    const worker: Worker = known && known.home === w.home ? known : { home: w.home, goal: w.home, now: { kind: 'work', at: w.home, since: now }, tasks: [], step: 0 };
    worker.tasks = w.tasks;
    workers[w.id] = worker;
  }
  return workers;
}

/** A path or chamber taken away sends them back home. */
function stranded(map: PeopleMap, a: Activity): boolean {
  return a.kind === 'work' ? !map.places.some((p) => p.id === a.at) : !map.links.some((l) => l.id === a.link);
}

/** One tick of everybody's day, ending at time `now`. */
export function stepPeople(map: PeopleMap, before: Workers, world: PeopleWorld, now: number): Workers {
  const workers = arrive(map, structuredClone(before), now - 1);
  for (const id of Object.keys(workers).sort()) {
    const w = workers[id]!;
    const a = w.now;
    if (stranded(map, a)) {
      w.goal = w.home;
      w.step = 0;
      change(w, { kind: 'work', at: w.home, since: now });
    } else if (a.kind === 'work') {
      const due = a.since + stay(map, a.at);
      if (due > now) continue;
      const since = Math.max(due, now - 1);
      if (a.at === w.home) {
        w.step = 0;
      } else {
        finishShift(world, a.at);
        w.step++;
      }
      nextTask(map, w, a.at, since);
    } else {
      const due = a.since + a.ticks;
      if (due > now) continue;
      if (a.to === w.goal) change(w, { kind: 'work', at: a.to, since: due });
      else if (!setOff(map, w, a.to, w.goal, due)) goHome(map, w, a.to, due);
    }
  }
  return workers;
}

function finishShift(world: PeopleWorld, at: string): void {
  const node = world.getNode(at);
  if (node?.kind !== 'station' || !stationSettings(node.config).needsWorker) return;
  const next = runRule(node.config, world.getState(at));
  if (next) world.setState(at, next);
}
