/** Timeline cues on the app side: what they are saved as, what they can act
 * on, and which are due as the timeline plays. Pure, no DOM. */
import { tankSettings } from '../core/nodes/tank';
import { ANNOTATION_KEY, PATH_KEY, SIM_KEY, WIPE_ALL, cueGroup, isCueAction, isOneShot, speedOfAction, type CueAction, type CueGroup, type CueTargetKind, type ScheduledCue } from '../core/cues';
import type { GraphModel } from '../core/GraphModel';
import { REVEAL_EASINGS, type RevealOptions } from '../core/reveal';
import { fxSettings } from '../core/nodes/fx';
import type { NodeKind } from '../core/types';
import type { CustomIconLibrary } from '../skin/customIconLibrary';
import { nodeKindLabel } from '../skin/nodeSkin';
import { findPicture, isMultiState } from '../skin/reactiveCharacter';
import { characterShape } from '../skin/people';
import type { SkinConfig } from '../skin/SkinConfig';
import type { AnnotationLayer } from './annotationLayer';

export interface TimelineCue extends RevealOptions {
  id: string;
  atSec: number;
  /** A node id, `a:<annotation id>`, `e:<edge id>`, '@all' or '@sim'. */
  target: string;
  action: CueAction;
  /** The figure an action like Set Rate carries. */
  value?: number;
}

/** The timeline holds this long after the last cue, so its effect is seen. */
export const CUE_HOLD_SEC = 3;
const EPS = 1e-6;
export const roundCueSec = (sec: number): number => Math.max(0, Math.round(sec * 100) / 100);

const valueOf = (c: { value?: unknown }): { value?: number } => (typeof c.value === 'number' && Number.isFinite(c.value) ? { value: c.value } : {});

/** The reveal settings worth keeping; absent means the default. */
function revealOf(c: Partial<TimelineCue>): RevealOptions {
  const ms = (v: unknown, min: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= min ? Math.min(60_000, v) : undefined);
  const out: RevealOptions = {};
  const durationMs = ms(c.durationMs, 1);
  const edgeDelayMs = ms(c.edgeDelayMs, 0);
  const nodePopDelayMs = ms(c.nodePopDelayMs, 0);
  if (durationMs !== undefined) out.durationMs = durationMs;
  if (edgeDelayMs !== undefined) out.edgeDelayMs = edgeDelayMs;
  if (nodePopDelayMs !== undefined) out.nodePopDelayMs = nodePopDelayMs;
  if (REVEAL_EASINGS.includes(c.easing!)) out.easing = c.easing;
  if (c.glowTip === false) out.glowTip = false;
  return out;
}

/** Cues in time order (equal times keep the order they were made in),
 * dropping anything unreadable. */
export function normalizeCues(raw: unknown): TimelineCue[] {
  if (!Array.isArray(raw)) return [];
  return sortCues(
    (raw as Partial<TimelineCue>[])
      .filter((c) => typeof c?.id === 'string' && typeof c.target === 'string' && isCueAction(c.action) && Number.isFinite(c.atSec))
      .map((c) => ({ id: c.id!, target: c.target!, action: c.action!, atSec: roundCueSec(c.atSec!), ...valueOf(c), ...revealOf(c) })),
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
  /** What a Set Rate cue starts at: the node's own rate. */
  rate?: number;
  /** What a Set Level cue starts at: the tank's capacity. */
  level?: number;
  /** Marked Initially Hidden. */
  hidden?: boolean;
}

export interface CueTargetSources {
  graph: GraphModel;
  skinConfig: SkinConfig;
  annotationLayer: AnnotationLayer;
  customIconLibrary: CustomIconLibrary;
}

const SWITCHABLE: readonly NodeKind[] = ['source', 'salary', 'account', 'yield', 'debt'];
const EMITTERS: readonly NodeKind[] = ['source', 'salary', 'account'];
/** Nodes that show a number a cue can pop: a badge, a chart card or a readout. */
const NUMBERED: readonly NodeKind[] = ['counter', 'buffer', 'time', 'operation', 'salary', 'account', 'yield', 'debt', 'progress', 'orderbook', 'agent', 'fx', 'tank'];

/** Everything on the board a cue can act on. */
export function cueTargets(s: CueTargetSources): CueTarget[] {
  const out: CueTarget[] = [];
  const clearOnly: CueTarget[] = [];
  const names = new Map<string, string>();
  for (const node of s.graph.getAllNodes()) {
    const kinds: CueTargetKind[] = [];
    if (node.kind === 'orderbook') kinds.push('orderbook');
    if (node.kind === 'agent') kinds.push('agent');
    if (node.kind === 'fx') kinds.push('fx');
    if (node.kind === 'tank') kinds.push('tank');
    if (SWITCHABLE.includes(node.kind)) kinds.push('power');
    if (NUMBERED.includes(node.kind)) kinds.push('number');
    const worn = s.skinConfig.getNodeCharacter(node.id);
    if (worn) kinds.push('character');
    // Only a jointed figure can act.
    if (worn && characterShape(worn.character)) kinds.push('actor');
    if (EMITTERS.includes(node.kind)) kinds.push('emit');
    const list = kinds.length === 0 ? clearOnly : out;
    kinds.push('node', 'reveal', 'cascade');
    const own = [node.config.title, node.kind === 'orderbook' ? node.config.symbol : undefined].find((v): v is string => typeof v === 'string' && v.trim() !== '');
    const kind = nodeKindLabel(node.kind);
    const name = own?.trim() ?? kind.charAt(0).toUpperCase() + kind.slice(1);
    names.set(node.id, name);
    list.push({ key: node.id, name: `${name} (${node.id})`, kinds, ...(node.initiallyHidden ? { hidden: true } : {}), ...(node.kind === 'fx' ? { rate: fxSettings(node.config).rate } : {}), ...(node.kind === 'tank' ? { level: tankSettings(node.config).capacity } : {}) });
  }
  for (const a of s.annotationLayer.getAll()) {
    const hidden = a.initiallyHidden ? { hidden: true } : {};
    if (a.kind === 'text') {
      out.push({ key: `${ANNOTATION_KEY}${a.id}`, name: `${a.label?.trim().slice(0, 30) || 'Text'} (${a.id})`, kinds: ['number', 'reveal'], ...hidden });
      continue;
    }
    const picture = a.customIconId ? findPicture(s.customIconLibrary, a.customIconId) : undefined;
    if (a.kind !== 'custom' || a.backdrop || !a.customIconId || !(a.reactive || isMultiState(s.customIconLibrary, a.customIconId))) {
      const name = a.label?.trim() || picture?.name || (a.walkway ? 'Walkway' : a.office ? 'Desk scene' : a.callout ? 'Callout' : a.media ? a.media.name : a.kind);
      clearOnly.push({ key: `${ANNOTATION_KEY}${a.id}`, name: `${name} (${a.id})`, kinds: ['reveal'], ...hidden });
      continue;
    }
    const name = a.label?.trim() || picture?.name || 'Character';
    out.push({ key: `${ANNOTATION_KEY}${a.id}`, name: `${name} (${a.id})`, kinds: characterShape(a.customIconId) ? ['character', 'actor', 'reveal'] : ['character', 'reveal'], ...hidden });
  }
  // Last, so a new cue starts on something on the board when there is one.
  out.push({ key: SIM_KEY, name: 'Whole board (simulation)', kinds: ['sim'] });
  out.push({ key: WIPE_ALL, name: 'All packets in flight (@all)', kinds: ['board'] });
  out.push(...clearOnly);
  for (const e of s.graph.getAllEdges()) {
    out.push({ key: `${PATH_KEY}${e.id}`, name: `Path: ${names.get(e.source) ?? e.source} → ${names.get(e.target) ?? e.target} (${e.id})`, kinds: ['path', 'reveal'], ...(e.initiallyHidden ? { hidden: true } : {}) });
  }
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
    return { tick, key: c.target, action: c.action, ...valueOf(c) };
  });
}

/** The ticks the sim has run by `sec` on the Timeline, from 0:00. */
export function cueTickAt(cues: readonly TimelineCue[], sec: number, tickIntervalMs: number): number {
  const clock = tickClock(tickIntervalMs);
  for (const c of sortCues(cues)) if (c.atSec < sec) clock.pass(c);
  return clock.at(sec);
}

/** How often a snapshot is kept for going back, in Timeline seconds. */
export const SNAPSHOT_EVERY_SEC = 5;

/** What the sim needs to show the board as a take would have it at `sec`. */
export function cueSeekPlan(cues: readonly TimelineCue[], sec: number, tickIntervalMs: number): { tick: number; schedule: ScheduledCue[]; marks: Set<number> } {
  const sorted = sortCues(cues);
  const schedule = scheduleCues(sorted, tickIntervalMs);
  let tick = cueTickAt(sorted, sec, tickIntervalMs);
  // Ticks are coarser than seconds: never run into a cue still ahead.
  const ahead = schedule[sorted.findIndex((c) => c.atSec > sec + EPS)];
  if (ahead && ahead.tick <= tick) tick = Math.max(0, ahead.tick - 1);
  const marks = new Set(schedule.map((c) => c.tick));
  for (let s = SNAPSHOT_EVERY_SEC; s <= sec; s += SNAPSHOT_EVERY_SEC) marks.add(cueTickAt(sorted, s, tickIntervalMs));
  return { tick, schedule, marks };
}

export type CueOp = { type: 'apply'; key: string; action: CueAction; value?: number } | { type: 'release'; key: string; group: CueGroup };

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
      if (c.atSec > this.done! + EPS && c.atSec <= sec + EPS) ops.push({ type: 'apply', key: c.target, action: c.action, ...valueOf(c) });
    }
    this.done = Math.max(this.done!, sec);
    return ops;
  }

  private rewind(cues: readonly TimelineCue[], sec: number): CueOp[] {
    const ops: CueOp[] = [];
    const released = new Set<string>();
    for (const c of cues) {
      const group = cueGroup(c.action);
      if (isOneShot(group) || released.has(`${c.target}|${group}`)) continue;
      released.add(`${c.target}|${group}`);
      ops.push({ type: 'release', key: c.target, group });
    }
    for (const c of sortCues(cues)) {
      if (c.atSec < sec - EPS && !isOneShot(cueGroup(c.action))) ops.push({ type: 'apply', key: c.target, action: c.action });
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
