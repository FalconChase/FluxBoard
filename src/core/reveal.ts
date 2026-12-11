/**
 * Reveal / hide: what is on the board at a given Timeline time.
 *
 * Unlike other cues these change nothing in the sim. Visibility is worked out
 * from the cue list and the time alone, so scrubbing either way, playing and
 * exporting all show the same frame.
 */
import { ANNOTATION_KEY, PATH_KEY, type CueAction } from './cues';
import type { EdgeDef, NodeDef } from './types';

export const REVEAL_EASINGS = ['linear', 'easeIn', 'easeOut', 'easeInOut'] as const;
export type RevealEasing = (typeof REVEAL_EASINGS)[number];

export const DEFAULT_REVEAL_MS = 450;
export const DEFAULT_HIDE_MS = 300;
/** Cascade: pause between a node appearing and its routes drawing. */
export const DEFAULT_EDGE_DELAY_MS = 120;
/** Cascade: pause between a route arriving and its node popping in. */
export const DEFAULT_NODE_POP_DELAY_MS = 0;

export const isRevealAction = (action: CueAction): boolean => action === 'do:reveal' || action === 'do:hide' || action === 'do:cascade';

/** What a reveal cue carries beyond its time and target. */
export interface RevealOptions {
  durationMs?: number;
  easing?: RevealEasing;
  /** Cascade only. */
  edgeDelayMs?: number;
  nodePopDelayMs?: number;
  /** false = no light on the drawing end of a route. */
  glowTip?: boolean;
}

export interface RevealCue extends RevealOptions {
  atSec: number;
  target: string;
  action: CueAction;
}

export interface RevealGraph {
  getNode(id: string): NodeDef | undefined;
  getEdge(id: string): EdgeDef | undefined;
  outputEdges(nodeId: string): EdgeDef[];
}

/** How far along something is. Anything not given one is simply shown. */
export interface RevealState {
  /** 0 = gone, 1 = fully there. A route is drawn this far from its source. */
  amount: number;
  /** Size multiplier for a node or annotation (overshoots while popping in). */
  scale: number;
  /** Appearing right now, as opposed to leaving or resting. */
  entering: boolean;
  glowTip: boolean;
}

interface Transition {
  startMs: number;
  durationMs: number;
  from: number;
  to: number;
  easing: RevealEasing;
  glowTip: boolean;
  /** Which cue made it. */
  cue: number;
}

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

export function ease(easing: RevealEasing, p: number): number {
  const t = clamp01(p);
  if (easing === 'easeIn') return t * t * t;
  if (easing === 'easeOut') return 1 - (1 - t) ** 3;
  if (easing === 'easeInOut') return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
  return t;
}

/** Where the pop peaks, as a share of the duration, and how far past full size. */
const PEAK_AT = 0.7;
const OVERSHOOT = 1.06;

/** 0 -> 1.06 -> 1.0 */
export function popScale(p: number, easing: RevealEasing): number {
  const t = clamp01(p);
  if (t < PEAK_AT) return OVERSHOOT * ease(easing, t / PEAK_AT);
  const settle = (t - PEAK_AT) / (1 - PEAK_AT);
  return OVERSHOOT - (OVERSHOOT - 1) * settle * settle * (3 - 2 * settle);
}

/** A hidden thing shrinks this much as it fades. */
const HIDE_SHRINK = 0.15;

function stateAt(list: readonly Transition[] | undefined, base: number, ms: number): RevealState {
  let current: Transition | undefined;
  for (const t of list ?? []) if (t.startMs <= ms) current = t;
  if (!current) return { amount: base, scale: base, entering: false, glowTip: false };
  const p = clamp01((ms - current.startMs) / current.durationMs);
  const amount = current.from + (current.to - current.from) * ease(current.easing, p);
  const entering = current.to > current.from && p < 1;
  const scale = entering ? current.from + (1 - current.from) * popScale(p, current.easing) : 1 - HIDE_SHRINK * (1 - amount);
  return { amount, scale, entering, glowTip: current.glowTip };
}

/** The key a route goes by: both lanes of a two-lane route are one. */
export function routeKey(graph: Pick<RevealGraph, 'getEdge'>, edgeId: string): string {
  return `${PATH_KEY}${graph.getEdge(edgeId)?.laneOf ?? edgeId}`;
}

export interface RevealPlan {
  /** undefined = fully shown. */
  state(key: string, ms: number): RevealState | undefined;
  /** When the last reveal or hide finishes; 0 if there are none. */
  endMs: number;
}

/**
 * @param cues in time order.
 * @param initiallyHidden whether the thing under a key starts hidden.
 */
export function buildReveal(cues: readonly RevealCue[], graph: RevealGraph, initiallyHidden: (key: string) => boolean): RevealPlan {
  const transitions = new Map<string, Transition[]>();
  let endMs = 0;
  const base = (key: string): number => (initiallyHidden(key) ? 0 : 1);
  const resolve = (key: string): string => (key.startsWith(PATH_KEY) ? routeKey(graph, key.slice(PATH_KEY.length)) : key);

  /** A later cue overrides whatever an earlier one still had pending. */
  function add(key: string, cue: number, cueMs: number, startMs: number, to: number, options: RevealCue): void {
    const list = (transitions.get(key) ?? []).filter((t) => t.cue === cue || t.startMs < cueMs);
    const durationMs = Math.max(1, options.durationMs ?? (to === 1 ? DEFAULT_REVEAL_MS : DEFAULT_HIDE_MS));
    const easing = options.easing ?? (to === 1 ? 'easeOut' : 'easeInOut');
    const from = stateAt(list, base(key), startMs).amount;
    // Already there: nothing to play.
    if (from !== to) {
      list.push({ startMs, durationMs, from, to, easing, glowTip: options.glowTip !== false, cue });
      endMs = Math.max(endMs, startMs + durationMs);
    }
    transitions.set(key, list);
  }

  cues.forEach((c, index) => {
    if (!isRevealAction(c.action)) return;
    const cueMs = c.atSec * 1000;
    if (c.action !== 'do:cascade') {
      add(resolve(c.target), index, cueMs, cueMs, c.action === 'do:reveal' ? 1 : 0, c);
      return;
    }
    cascade(c, index, cueMs);
  });

  /** From a node, downstream: each route draws once its source is there, and
   * each node appears once every route feeding it has arrived. Loops back are
   * drawn, but nothing waits for them. */
  function cascade(c: RevealCue, index: number, cueMs: number): void {
    if (!graph.getNode(c.target)) return;
    const outputs = (id: string): EdgeDef[] => graph.outputEdges(id).filter((e) => !e.laneOf);
    const isHidden = (key: string): boolean => stateAt(transitions.get(key), base(key), cueMs).amount < 1;
    const durationMs = Math.max(1, c.durationMs ?? DEFAULT_REVEAL_MS);
    const edgeDelayMs = Math.max(0, c.edgeDelayMs ?? DEFAULT_EDGE_DELAY_MS);
    const popDelayMs = Math.max(0, c.nodePopDelayMs ?? DEFAULT_NODE_POP_DELAY_MS);

    // Depth first: which routes close a loop, and an order where every node
    // comes after the ones feeding it.
    const loops = new Set<string>();
    const order: string[] = [];
    const seen = new Set<string>();
    const open = new Set<string>();
    const visit = (id: string): void => {
      seen.add(id);
      open.add(id);
      for (const e of outputs(id)) {
        if (open.has(e.target)) loops.add(e.id);
        else if (!seen.has(e.target)) visit(e.target);
      }
      open.delete(id);
      order.unshift(id);
    };
    visit(c.target);

    const arrivals = new Map<string, number>();
    for (const id of order) {
      let ready = arrivals.get(id) ?? cueMs;
      if (isHidden(id)) {
        const start = id === c.target ? cueMs : ready + popDelayMs;
        add(id, index, cueMs, start, 1, c);
        ready = start + durationMs;
      }
      for (const e of outputs(id)) {
        const key = `${PATH_KEY}${e.id}`;
        let arrives = ready;
        if (isHidden(key)) {
          add(key, index, cueMs, ready + edgeDelayMs, 1, c);
          arrives = ready + edgeDelayMs + durationMs;
        }
        if (!loops.has(e.id)) arrivals.set(e.target, Math.max(arrivals.get(e.target) ?? cueMs, arrives));
      }
    }
  }

  return {
    endMs,
    state(key, ms) {
      const list = transitions.get(key);
      const from = base(key);
      if (!list?.length && from === 1) return undefined;
      const s = stateAt(list, from, ms);
      return s.amount >= 1 && !s.entering ? undefined : s;
    },
  };
}

/** A reveal played on its own, for trying out the timing in the editor. */
export function previewState(elapsedMs: number, durationMs = DEFAULT_REVEAL_MS): RevealState | undefined {
  if (elapsedMs >= durationMs) return undefined;
  const p = clamp01(elapsedMs / durationMs);
  return { amount: ease('easeOut', p), scale: popScale(p, 'easeOut'), entering: true, glowTip: true };
}

/** Whether the thing under a key is marked Initially Hidden. */
export function hiddenAtStart(
  graph: Pick<RevealGraph, 'getNode' | 'getEdge'>,
  annotationHidden: (id: string) => boolean,
  key: string,
): boolean {
  if (key.startsWith(PATH_KEY)) return graph.getEdge(key.slice(PATH_KEY.length))?.initiallyHidden === true;
  if (key.startsWith(ANNOTATION_KEY)) return annotationHidden(key.slice(ANNOTATION_KEY.length));
  return graph.getNode(key)?.initiallyHidden === true;
}
