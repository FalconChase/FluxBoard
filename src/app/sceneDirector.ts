/**
 * The smart camera scenes. Each frame the director works out where the
 * camera should be for the scene that is on: drifting from its saved view,
 * framing chosen nodes, or riding along with a moving item.
 */
import type { Point } from '../floor/bezier';
import { focusSettings, followSettings, glideSettings, sceneDurationSec, sceneMode, sceneTransitionMs, zoomForViewport, type CameraScene, type FollowSmoothing } from './cameraScenes';
import { centeredCrop } from './videoExport';

export interface Pose {
  x: number;
  y: number;
  zoom: number;
}

export interface WorldBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ViewSize {
  w: number;
  h: number;
  /** Width / height of the export format; undefined = the whole window. */
  ratio?: number;
}

export interface TrackedItem {
  id: string;
  edgeId: string;
  progress: number;
  at: Point;
}

/** What the director needs to know about the board. */
export interface DirectorWorld {
  /** Node body plus any card it carries; undefined once deleted. */
  nodeBox(nodeId: string): WorldBox | undefined;
  /** Item paths leaving a node. */
  outEdges(nodeId: string): string[];
  edgeEnds(edgeId: string): { source: string; target: string } | undefined;
  edgeStart(edgeId: string): Point | undefined;
  items(): TrackedItem[];
  /** Where a graph's "now" playhead is on the board, if it has one. */
  playhead?(nodeId: string): Point | undefined;
  /** Items a node made out of this one as it took it in. */
  producedFrom(itemId: string): string[];
}

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 8;
const clampZoom = (z: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

export function frameSize(view: ViewSize): { w: number; h: number } {
  if (view.ratio === undefined) return { w: view.w, h: view.h };
  const crop = centeredCrop(view.w, view.h, view.ratio);
  return { w: crop.sw, h: crop.sh };
}

/** The scene's saved view, rescaled to the canvas as it is now. */
export function savedPose(scene: CameraScene, view: ViewSize): Pose {
  const zoom = scene.viewW !== undefined && scene.viewH !== undefined ? zoomForViewport(scene.zoom, { w: scene.viewW, h: scene.viewH }, view, view.ratio) : scene.zoom;
  return { x: scene.x, y: scene.y, zoom };
}

export const easeInOutCubic = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Mostly steady drift, softened at both ends. */
const glideEase = (t: number): number => 0.5 * t + 0.5 * (0.5 - 0.5 * Math.cos(Math.PI * t));

/** Between two poses; zoom changes by ratio so it feels even. */
export function mixPose(a: Pose, b: Pose, t: number): Pose {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, zoom: a.zoom * Math.pow(b.zoom / a.zoom, t) };
}

export function glidePose(scene: CameraScene, view: ViewSize, progress: number): Pose {
  const start = savedPose(scene, view);
  const g = glideSettings(scene);
  const frame = frameSize(view);
  const end = {
    x: start.x + (g.panXPct / 100) * (frame.w / start.zoom),
    y: start.y + (g.panYPct / 100) * (frame.h / start.zoom),
    zoom: clampZoom(start.zoom * (1 + g.zoomPct / 100)),
  };
  return mixPose(start, end, glideEase(Math.min(1, Math.max(0, progress))));
}

/** The glide settings that would end the scene on `end`. */
export function glideTowards(scene: CameraScene, view: ViewSize, end: Pose): { zoomPct: number; panXPct: number; panYPct: number } {
  const start = savedPose(scene, view);
  const frame = frameSize(view);
  const tenth = (v: number): number => Math.round(v * 10) / 10;
  return {
    zoomPct: tenth((end.zoom / start.zoom - 1) * 100),
    panXPct: tenth(((end.x - start.x) / (frame.w / start.zoom)) * 100),
    panYPct: tenth(((end.y - start.y) / (frame.h / start.zoom)) * 100),
  };
}

export function unionBox(boxes: readonly WorldBox[]): WorldBox | undefined {
  if (boxes.length === 0) return undefined;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/** Centres the box in the export frame, with `padding` around it. */
export function framePose(box: WorldBox, view: ViewSize, padding: number, maxZoom: number): Pose {
  const frame = frameSize(view);
  const fit = Math.min(frame.w / Math.max(1, box.w * (1 + padding)), frame.h / Math.max(1, box.h * (1 + padding)));
  return { x: box.x + box.w / 2, y: box.y + box.h / 2, zoom: clampZoom(Math.min(fit, maxZoom)) };
}

/** Seconds a critically damped spring takes to mostly catch up. */
export const SPRING_TIMES: Record<FollowSmoothing, number> = { tight: 0.18, smooth: 0.4, loose: 0.8 };

export interface Spring {
  value: number;
  velocity: number;
}

/** Moves toward `target` without overshooting from rest, at any frame rate. */
export function springStep(s: Spring, target: number, dtSec: number, smoothTimeSec: number): Spring {
  const omega = 2 / smoothTimeSec;
  const gap = s.value - target;
  const decay = Math.exp(-omega * dtSec);
  const push = (s.velocity + omega * gap) * dtSec;
  return { value: target + (gap + push) * decay, velocity: (s.velocity - omega * push) * decay };
}

/** How long to wait at a node for it to send something on. */
export const ONWARD_WAIT_MS = 3000;
/** How long to rest on the end of the path before picking up the next item. */
export const PATH_END_HOLD_MS = 700;

/** Chooses which item to watch, and stays with it across the board. */
export class ItemTracker {
  private id: string | null = null;
  private last: TrackedItem | null = null;
  private produced: string[] = [];
  private lost: { sinceMs: number; node: string | undefined; known: Set<string> } | null = null;

  /** The point to watch now; undefined until a first item turns up. */
  step(world: DirectorWorld, source: { kind: 'edge' | 'node'; id: string }, rideOn: boolean, nowMs: number): Point | undefined {
    const startEdges = new Set(source.kind === 'edge' ? [source.id] : world.outEdges(source.id));
    // Items still queued behind a path's start are not on it yet.
    const items = world.items().filter((i) => i.progress >= 0);
    let current = this.id === null ? undefined : items.find((i) => i.id === this.id);
    if (current && !rideOn && !startEdges.has(current.edgeId)) current = undefined;
    if (!current && this.id !== null && rideOn) current = items.find((i) => this.produced.includes(i.id));
    if (current) return this.watch(world, current);

    if (this.id !== null) {
      if (!this.lost) {
        const node = this.last && world.edgeEnds(this.last.edgeId)?.target;
        const onward = new Set(node ? world.outEdges(node) : []);
        this.lost = { sinceMs: nowMs, node: node ?? undefined, known: new Set(items.filter((i) => onward.has(i.edgeId)).map((i) => i.id)) };
      }
      const { node, known, sinceMs } = this.lost;
      if (rideOn && node) {
        const onward = new Set(world.outEdges(node));
        const sent = items.find((i) => onward.has(i.edgeId) && !known.has(i.id));
        if (sent) return this.watch(world, sent);
      }
      if (nowMs - sinceMs < (rideOn ? ONWARD_WAIT_MS : PATH_END_HOLD_MS)) return this.last?.at;
      this.id = null;
      this.lost = null;
    }

    // The newest item on a watched path gives the longest ride.
    let next: TrackedItem | undefined;
    for (const item of items) if (startEdges.has(item.edgeId) && (!next || item.progress < next.progress)) next = item;
    if (next) return this.watch(world, next);
    return this.last?.at;
  }

  watching(): string | null {
    return this.id;
  }

  private watch(world: DirectorWorld, item: TrackedItem): Point {
    if (item.id !== this.id) this.produced = [];
    this.id = item.id;
    this.last = item;
    this.lost = null;
    const made = world.producedFrom(item.id);
    if (made.length > 0) this.produced = made;
    return item.at;
  }
}

export interface Spotlight {
  boxes: WorldBox[];
  /** Paths between two lit nodes stay lit too. */
  nodeIds: string[];
  strength: number;
}

export interface DirectorFrame {
  pose: Pose;
  spotlight?: Spotlight;
}

export interface DirectorStart {
  /** Where the camera is as the scene begins. */
  from: Pose;
  /** Ease in from there over the scene's transition; false opens on the shot. */
  blend: boolean;
  /** Seconds into the scene, from the timeline. Absent: from when it started. */
  clock?: () => number;
}

/** Directs one scene at a time. */
export class SceneDirector {
  private run: (DirectorStart & { sceneId: string; startedMs: number | null }) | null = null;
  private tracker = new ItemTracker();
  private springs: { x: Spring; y: Spring; zoom: Spring } | null = null;
  private lastMs: number | null = null;

  start(sceneId: string, options: DirectorStart): void {
    this.run = { ...options, sceneId, startedMs: null };
    this.tracker = new ItemTracker();
    this.springs = null;
    this.lastMs = null;
  }

  release(): void {
    this.run = null;
  }

  sceneId(): string | null {
    return this.run?.sceneId ?? null;
  }

  step(scene: CameraScene, world: DirectorWorld, view: ViewSize, nowMs: number): DirectorFrame | null {
    const run = this.run;
    if (!run || run.sceneId !== scene.id) return null;
    run.startedMs ??= nowMs;
    const dtSec = Math.min(0.1, Math.max(0, (nowMs - (this.lastMs ?? nowMs)) / 1000));
    this.lastMs = nowMs;
    const elapsed = Math.max(0, run.clock ? run.clock() : (nowMs - run.startedMs) / 1000);
    const mode = sceneMode(scene);

    let target = savedPose(scene, view);
    let spotlight: Spotlight | undefined;
    if (mode === 'glide') {
      const duration = sceneDurationSec(scene);
      target = glidePose(scene, view, duration > 0 ? elapsed / duration : 1);
    } else if (mode === 'focus') {
      const f = focusSettings(scene);
      const lit = f.nodeIds.flatMap((id) => {
        const box = world.nodeBox(id);
        return box ? [{ id, box }] : [];
      });
      const around = unionBox(lit.map((l) => l.box));
      if (around) {
        target = framePose(around, view, f.padding, f.maxZoom);
        if (f.spotlight) spotlight = { boxes: lit.map((l) => l.box), nodeIds: lit.map((l) => l.id), strength: f.dim };
      }
    } else if (mode === 'follow') {
      target = this.followPose(scene, world, target, nowMs, dtSec);
    }

    const transitionSec = sceneTransitionMs(scene) / 1000;
    const arrived = !run.blend || transitionSec <= 0 || elapsed >= transitionSec;
    const pose = arrived ? target : mixPose(run.from, target, easeInOutCubic(elapsed / transitionSec));
    return { pose, ...(spotlight ? { spotlight } : {}) };
  }

  private followPose(scene: CameraScene, world: DirectorWorld, saved: Pose, nowMs: number, dtSec: number): Pose {
    const f = followSettings(scene);
    if (!f.source) return saved;
    if (f.source.kind === 'playhead') return this.springTo(world.playhead?.(f.source.id), saved, SPRING_TIMES[f.smoothing], dtSec);
    const source = { kind: f.source.kind, id: f.source.id };
    const startEdge = source.kind === 'edge' ? source.id : world.outEdges(source.id)[0];
    let at = this.tracker.step(world, source, f.rideOn, nowMs);
    // Wait where the ride will begin.
    if (!at) {
      const box = f.source.kind === 'node' ? world.nodeBox(f.source.id) : undefined;
      at = box ? { x: box.x + box.w / 2, y: box.y + box.h / 2 } : startEdge ? world.edgeStart(startEdge) : undefined;
    }
    return this.springTo(at, saved, SPRING_TIMES[f.smoothing], dtSec);
  }

  /** The camera eased toward `at` (the saved view when there is nothing to follow). */
  private springTo(at: Point | undefined, saved: Pose, time: number, dtSec: number): Pose {
    const aim = at ? { x: at.x, y: at.y, zoom: saved.zoom } : saved;
    if (!this.springs) {
      this.springs = { x: { value: aim.x, velocity: 0 }, y: { value: aim.y, velocity: 0 }, zoom: { value: aim.zoom, velocity: 0 } };
    } else {
      this.springs = { x: springStep(this.springs.x, aim.x, dtSec, time), y: springStep(this.springs.y, aim.y, dtSec, time), zoom: springStep(this.springs.zoom, aim.zoom, dtSec, time) };
    }
    return { x: this.springs.x.value, y: this.springs.y.value, zoom: this.springs.zoom.value };
  }
}
