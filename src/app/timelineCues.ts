/** Timeline cues on the app side: what they are saved as, what they can act
 * on, and which are due as the timeline plays. Pure, no DOM. */
import { ANNOTATION_KEY, SIM_KEY, cueGroup, isCueAction, speedOfAction, type CueAction, type CueGroup, type CueTargetKind, type ScheduledCue } from '../core/cues';
import type { GraphModel } from '../core/GraphModel';
import type { NodeKind } from '../core/types';
import type { CustomIconLibrary } from '../skin/customIconLibrary';
import { nodeKindLabel } from '../skin/nodeSkin';
import { findPicture, isMultiState } from '../skin/reactiveCharacter';
import type { SkinConfig } from '../skin/SkinConfig';
import type { AnnotationLayer } from './annotationLayer';

export interface TimelineCue {
  id: string;
  atSec: number;
  /** A node id, or `a:<annotation id>`. */
  target: string;
  action: CueAction;
}

/** The timeline holds this long after the last cue, so its effect is seen. */
export const CUE_HOLD_SEC = 3;
export const roundCueSec = (sec: number): number => Math.max(0, Math.round(sec * 100) / 100);

/** Cues in time order (equal times keep the order they were made in),
 * dropping anything unreadable. */
export function normalizeCues(raw: unknown): TimelineCue[] {
  if (!Array.isArray(raw)) return [];
  return sortCues(
    (raw as Partial<TimelineCue>[])
      .filter((c) => typeof c?.id === 'string' && typeof c.target === 'string' && isCueAction(c.action) && Number.isFinite(c.atSec))
      .map((c) => ({ id: c.id!, target: c.target!, action: c.action!, atSec: roundCueSec(c.atSec!) })),
  );
}

export const sortCues = (cues: readonly TimelineCue[]): TimelineCue[] => [...cues].sort((a, b) => a.atSec - b.atSec);

export const cuesEndSec = (cues: readonly TimelineCue[]): number => (cues.length === 0 ? 0 : Math.max(...cues.map((c) => c.atSec)) + CUE_HOLD_SEC);

/** `snapSec` is how close counts. */
export function snapCueSec(sec: number, points: readonly number[], snapSec: number): number {
  let best = sec;
  let gap = snapSec;
  for (const p of points) {
    if (Math.abs(p - sec) <= gap) {
      best = p;
      gap = Math.abs(p - sec);
    }
  }
  return roundCueSec(best);
}

export interface CueTarget {
  key: string;
  name: string;
  kinds: CueTargetKind[];
}

export interface CueTargetSources {
  graph: GraphModel;
  skinConfig: SkinConfig;
  annotationLayer: AnnotationLayer;
  customIconLibrary: CustomIconLibrary;
}

const SWITCHABLE: readonly NodeKind[] = ['source', 'salary', 'account', 'yield', 'debt'];

/** Everything on the board a cue can act on. */
export function cueTargets(s: CueTargetSources): CueTarget[] {
  const out: CueTarget[] = [];
  for (const node of s.graph.getAllNodes()) {
    const kinds: CueTargetKind[] = [];
    if (node.kind === 'orderbook') kinds.push('orderbook');
    if (node.kind === 'agent') kinds.push('agent');
    if (SWITCHABLE.includes(node.kind)) kinds.push('power');
    if (s.skinConfig.getNodeCharacter(node.id)) kinds.push('character');
    if (kinds.length === 0) continue;
    const own = [node.config.title, node.kind === 'orderbook' ? node.config.symbol : undefined].find((v): v is string => typeof v === 'string' && v.trim() !== '');
    const kind = nodeKindLabel(node.kind);
    out.push({ key: node.id, name: `${own?.trim() ?? kind.charAt(0).toUpperCase() + kind.slice(1)} (${node.id})`, kinds });
  }
  for (const a of s.annotationLayer.getAll()) {
    if (a.kind !== 'custom' || a.backdrop || !a.customIconId || !(a.reactive || isMultiState(s.customIconLibrary, a.customIconId))) continue;
    const name = a.label?.trim() || findPicture(s.customIconLibrary, a.customIconId)?.name || 'Character';
    out.push({ key: `${ANNOTATION_KEY}${a.id}`, name: `${name} (${a.id})`, kinds: ['character'] });
  }
  // Last, so a new cue starts on something on the board when there is one.
  out.push({ key: SIM_KEY, name: 'Whole board (simulation)', kinds: ['sim'] });
  return out;
}

/** Turns Timeline seconds into sim ticks, which speed cues pack closer. Call
 * with cues in time order; each answer counts the speed cues passed so far. */
function tickClock(tickIntervalMs: number) {
  let atSec = 0;
  let ticks = 0;
  let speed = 1;
  const at = (sec: number): number => ticks + (((sec - atSec) * 1000) / tickIntervalMs) * speed;
  return {
    at: (sec: number): number => Math.round(at(sec)),
    pass(c: TimelineCue): void {
      ticks = at(c.atSec);
      atSec = c.atSec;
      speed = (c.target === SIM_KEY ? speedOfAction(c.action) : undefined) ?? speed;
    },
  };
}

export function scheduleCues(cues: readonly TimelineCue[], tickIntervalMs: number): ScheduledCue[] {
  const clock = tickClock(tickIntervalMs);
  return sortCues(cues).map((c) => {
    const tick = clock.at(c.atSec);
    clock.pass(c);
    return { tick, key: c.target, action: c.action };
  });
}

/** The ticks the sim has run by `sec` on the Timeline, from 0:00. */
export function cueTickAt(cues: readonly TimelineCue[], sec: number, tickIntervalMs: number): number {
  const clock = tickClock(tickIntervalMs);
  for (const c of sortCues(cues)) if (c.atSec < sec) clock.pass(c);
  return clock.at(sec);
}

export type CueOp = { type: 'apply'; key: string; action: CueAction } | { type: 'release'; key: string; group: CueGroup };

const EPS = 1e-6;
/** Resuming this close to where cues stopped is not a jump. */
const RESUME_SEC = 0.25;

/**
 * Works out which cues are due as the timeline clock moves. After a jump
 * (a seek, a rewind, a Reset) the board is first put in the state the new
 * position calls for: overrides are released and the earlier settings
 * applied again. One-off actions already behind the playhead are not.
 */
export class CueRunner {
  private done: number | null = null;
  private seekSeen = 0;

  /** `seek` is the clock's latest jump or start. */
  advance(cues: readonly TimelineCue[], sec: number, seek: { version: number; sec: number }): CueOp[] {
    const ops: CueOp[] = [];
    const jumped = seek.version !== this.seekSeen;
    this.seekSeen = seek.version;
    if (jumped || this.done === null) {
      const from = jumped ? seek.sec : sec;
      if (this.done === null || Math.abs(from - this.done) >= RESUME_SEC) {
        ops.push(...this.rewind(cues, from));
      }
    }
    for (const c of sortCues(cues)) {
      if (c.atSec > this.done! + EPS && c.atSec <= sec + EPS) ops.push({ type: 'apply', key: c.target, action: c.action });
    }
    this.done = Math.max(this.done!, sec);
    return ops;
  }

  private rewind(cues: readonly TimelineCue[], sec: number): CueOp[] {
    const ops: CueOp[] = [];
    const released = new Set<string>();
    for (const c of cues) {
      const group = cueGroup(c.action);
      if (group === 'do' || released.has(`${c.target}|${group}`)) continue;
      released.add(`${c.target}|${group}`);
      ops.push({ type: 'release', key: c.target, group });
    }
    for (const c of sortCues(cues)) {
      if (c.atSec < sec - EPS && cueGroup(c.action) !== 'do') ops.push({ type: 'apply', key: c.target, action: c.action });
    }
    this.done = sec - 2 * EPS;
    return ops;
  }

  /** The board's cue state is unknown (Reset, an edited cue): work it out
   * again from wherever the playhead is next. */
  forget(seekVersion: number): void {
    this.done = null;
    this.seekSeen = seekVersion;
  }

  /** The sim has already fired everything up to `sec` itself (a take). */
  caughtUp(sec: number, seekVersion: number): void {
    this.done = sec;
    this.seekSeen = seekVersion;
  }
}
