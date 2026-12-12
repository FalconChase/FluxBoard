/**
 * Scene layouts: where a Camera Scene puts things, over the resting board.
 * Drawing only. The resting positions, path shapes and the simulation are
 * never changed by what is worked out here, and the result depends only on
 * the scenes and the Timeline time, so scrubbing, playing and exporting show
 * the same frame.
 */
import { isCharacterAction, type CharacterAction } from './actions';

/** A node id, or `a:<annotation id>` (the same keys cues use). */
export type LayoutKey = string;

export interface ElementPose {
  x: number;
  y: number;
  /** 1 = resting size. */
  scale: number;
  /** Degrees, clockwise. */
  rotation: number;
  /** 0..1 */
  opacity: number;
}

/** Only what a scene changes; the rest comes from the resting board. */
export type ElementOverride = Partial<ElementPose>;

export interface EdgeOverride {
  /** Bend of a curve or arc; 0 = straight (an arc's 0 = automatic). */
  bow?: number;
}

export interface SceneLayout {
  elements?: Record<LayoutKey, ElementOverride>;
  edges?: Record<string, EdgeOverride>;
  /** What each jointed figure does while this scene is up. */
  actions?: Record<LayoutKey, CharacterAction>;
}

/** Part way (`t`, already eased) from one scene's layout to the next. */
export interface LayoutBlend {
  from?: SceneLayout;
  to?: SceneLayout;
  t: number;
}

export interface LayoutSpan {
  startSec: number;
  endSec: number;
  transitionSec: number;
  layout?: SceneLayout;
}

export const SCALE_LIMITS = { min: 0.1, max: 8 } as const;

const POSE_FIELDS = ['x', 'y', 'scale', 'rotation', 'opacity'] as const;

const clamp = (v: number, min: number, max: number): number => (v < min ? min : v > max ? max : v);
const easeInOutCubic = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const mix = (a: number, b: number, t: number): number => (t >= 1 ? b : t <= 0 ? a : a + (b - a) * t);

const countKeys = (o: object | undefined): number => (o ? Object.keys(o).length : 0);

export const isEmptyLayout = (l: SceneLayout | undefined): boolean => countKeys(l?.elements) === 0 && countKeys(l?.edges) === 0 && countKeys(l?.actions) === 0;

/** A scene's layout in full, with no transition. */
export const settled = (layout: SceneLayout | undefined): LayoutBlend => ({ ...(layout ? { to: layout } : {}), t: 1 });

/** The blend on screen at `sec`; undefined = the resting board. The last
 * scene's layout stays once the scenes are over, as its camera does. */
export function layoutAt(spans: readonly LayoutSpan[], sec: number): LayoutBlend | undefined {
  if (spans.every((s) => isEmptyLayout(s.layout))) return undefined;
  let index = spans.findIndex((s) => s.endSec > sec + 1e-6);
  if (index < 0) index = spans.length - 1;
  const span = spans[index]!;
  const from = spans[index - 1]?.layout;
  const t = span.transitionSec > 0 ? easeInOutCubic(clamp((sec - span.startSec) / span.transitionSec, 0, 1)) : 1;
  if (isEmptyLayout(span.layout) && (t >= 1 || isEmptyLayout(from))) return undefined;
  return { ...(from ? { from } : {}), ...(span.layout ? { to: span.layout } : {}), t };
}

/** Where one element is; undefined = exactly at rest. */
export function elementPose(blend: LayoutBlend, key: LayoutKey, rest: { x: number; y: number }): ElementPose | undefined {
  const from = blend.from?.elements?.[key];
  const to = blend.to?.elements?.[key];
  if (!from && !to) return undefined;
  const base: ElementPose = { x: rest.x, y: rest.y, scale: 1, rotation: 0, opacity: 1 };
  const out = { ...base };
  for (const field of POSE_FIELDS) out[field] = mix(from?.[field] ?? base[field], to?.[field] ?? base[field], blend.t);
  return POSE_FIELDS.every((f) => out[f] === base[f]) ? undefined : out;
}

/** The bend of one path; undefined = its resting bend. */
export function edgeBow(blend: LayoutBlend, edgeId: string, restBow: number): number | undefined {
  const from = blend.from?.edges?.[edgeId]?.bow;
  const to = blend.to?.edges?.[edgeId]?.bow;
  if (from === undefined && to === undefined) return undefined;
  const bow = mix(from ?? restBow, to ?? restBow, blend.t);
  return bow === restBow ? undefined : bow;
}

/** Every key either side of the blend mentions. */
export function blendKeys(blend: LayoutBlend, part: 'elements' | 'edges'): string[] {
  return [...new Set([...Object.keys(blend.from?.[part] ?? {}), ...Object.keys(blend.to?.[part] ?? {})])];
}

function tidy(layout: SceneLayout): SceneLayout | undefined {
  const out: SceneLayout = {};
  if (countKeys(layout.elements) > 0) out.elements = layout.elements;
  if (countKeys(layout.edges) > 0) out.edges = layout.edges;
  if (countKeys(layout.actions) > 0) out.actions = layout.actions;
  return isEmptyLayout(out) ? undefined : out;
}

export function withElement(layout: SceneLayout | undefined, key: LayoutKey, patch: ElementOverride): SceneLayout {
  return { ...layout, elements: { ...layout?.elements, [key]: { ...layout?.elements?.[key], ...patch } } };
}

export function withEdge(layout: SceneLayout | undefined, edgeId: string, patch: EdgeOverride): SceneLayout {
  return { ...layout, edges: { ...layout?.edges, [edgeId]: { ...layout?.edges?.[edgeId], ...patch } } };
}

/** undefined takes the scene's action away. */
export function withAction(layout: SceneLayout | undefined, key: LayoutKey, action: CharacterAction | undefined): SceneLayout | undefined {
  const actions = { ...layout?.actions };
  if (action) actions[key] = action;
  else delete actions[key];
  return tidy({ ...layout, actions });
}

export function withoutElement(layout: SceneLayout | undefined, key: LayoutKey): SceneLayout | undefined {
  const elements = { ...layout?.elements };
  delete elements[key];
  return tidy({ ...layout, elements });
}

export function withoutEdge(layout: SceneLayout | undefined, edgeId: string): SceneLayout | undefined {
  const edges = { ...layout?.edges };
  delete edges[edgeId];
  return tidy({ ...layout, edges });
}

/** Drops overrides for things no longer on the board, so a reused id can't
 * inherit them. Returns the same object when nothing was dropped. */
export function pruneLayout(layout: SceneLayout | undefined, hasElement: (key: LayoutKey) => boolean, hasEdge: (id: string) => boolean): SceneLayout | undefined {
  if (!layout) return layout;
  const elements = Object.entries(layout.elements ?? {}).filter(([key]) => hasElement(key));
  const edges = Object.entries(layout.edges ?? {}).filter(([id]) => hasEdge(id));
  const actions = Object.entries(layout.actions ?? {}).filter(([key]) => hasElement(key));
  if (elements.length === countKeys(layout.elements) && edges.length === countKeys(layout.edges) && actions.length === countKeys(layout.actions)) return layout;
  return tidy({ elements: Object.fromEntries(elements), edges: Object.fromEntries(edges), actions: Object.fromEntries(actions) });
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Reads a saved layout, dropping anything unreadable. */
export function normalizeLayout(raw: unknown): SceneLayout | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const { elements: rawElements, edges: rawEdges, actions: rawActions } = raw as { elements?: Record<string, unknown>; edges?: Record<string, unknown>; actions?: Record<string, unknown> };
  const elements: Record<string, ElementOverride> = {};
  for (const [key, value] of Object.entries(rawElements ?? {})) {
    const v = (value ?? {}) as Record<string, unknown>;
    const out: ElementOverride = {};
    if (finite(v.x)) out.x = v.x;
    if (finite(v.y)) out.y = v.y;
    if (finite(v.scale)) out.scale = clamp(v.scale, SCALE_LIMITS.min, SCALE_LIMITS.max);
    if (finite(v.rotation)) out.rotation = v.rotation;
    if (finite(v.opacity)) out.opacity = clamp(v.opacity, 0, 1);
    if (countKeys(out) > 0) elements[key] = out;
  }
  const edges: Record<string, EdgeOverride> = {};
  for (const [id, value] of Object.entries(rawEdges ?? {})) {
    const bow = (value as { bow?: unknown } | null)?.bow;
    if (finite(bow)) edges[id] = { bow };
  }
  const actions: Record<string, CharacterAction> = {};
  for (const [key, value] of Object.entries(rawActions ?? {})) if (isCharacterAction(value)) actions[key] = value;
  return tidy({ elements, edges, actions });
}

/** A point on screen or board, taken back to where it would be on the
 * unscaled, unturned element, so ordinary hit tests work on a posed one. */
export function unpose(point: { x: number; y: number }, pose: Pick<ElementPose, 'x' | 'y' | 'scale' | 'rotation'>, at: { x: number; y: number } = pose): { x: number; y: number } {
  const angle = (-pose.rotation * Math.PI) / 180;
  const dx = point.x - at.x;
  const dy = point.y - at.y;
  const scale = pose.scale || 1;
  return { x: at.x + (dx * Math.cos(angle) - dy * Math.sin(angle)) / scale, y: at.y + (dx * Math.sin(angle) + dy * Math.cos(angle)) / scale };
}
