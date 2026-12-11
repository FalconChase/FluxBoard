/**
 * Everything on the canvas as a list, so anything can be picked without
 * having to hit it, a locked map included.
 */
import type { GraphModel } from '../core/GraphModel';
import type { Point } from '../floor/bezier';
import type { FloorLayout } from '../floor/floorLayout';
import { ANNOTATION_ICON_LABEL } from '../skin/annotationIcons';
import type { CustomIconLibrary } from '../skin/customIconLibrary';
import { nodeKindLabel } from '../skin/nodeSkin';
import { findPicture } from '../skin/reactiveCharacter';
import type { SkinConfig } from '../skin/SkinConfig';
import type { Annotation, AnnotationLayer } from './annotationLayer';
import type { Selection } from './selection';
import type { SketchLayer } from './sketchLayer';

export type ObjectGroup = 'maps' | 'nodes' | 'paths' | 'labels' | 'sketches';

export const OBJECT_GROUPS: { id: ObjectGroup; title: string }[] = [
  { id: 'maps', title: 'Maps / Backdrops' },
  { id: 'nodes', title: 'Nodes' },
  { id: 'paths', title: 'Paths & wires' },
  { id: 'labels', title: 'Text, icons & characters' },
  { id: 'sketches', title: 'Sketches' },
];

export interface ObjectRow {
  key: string;
  group: ObjectGroup;
  selection: Selection & { type: 'node' | 'edge' | 'annotation' | 'sketch' };
  name: string;
  detail: string;
  /** Where to look for it on the board; absent for screen overlays. */
  at?: Point;
  /** Present for things that can be locked. */
  locked?: boolean;
}

export interface ObjectSources {
  graph: GraphModel;
  floorLayout: FloorLayout;
  skinConfig: SkinConfig;
  annotationLayer: AnnotationLayer;
  sketchLayer: SketchLayer;
  customIconLibrary: CustomIconLibrary;
}

function describeAnnotation(a: Annotation, library: CustomIconLibrary): { name: string; detail: string } {
  const picture = a.customIconId ? findPicture(library, a.customIconId)?.name : undefined;
  if (a.backdrop) return { name: `${picture ?? 'Missing picture'} map`, detail: `${Math.round(a.backdrop.width)} wide` };
  if (a.kind === 'text') return { name: a.label?.trim() || 'Empty text box', detail: a.anchorMode === 'screen' ? 'Caption on screen' : 'Text' };
  if (a.walkway) return { name: 'Path', detail: `${a.walkway.people} people` };
  if (a.office) return { name: a.office.title?.trim() || 'Office', detail: `Office · ${a.office.desks} desks` };
  if (a.kind === 'calendar') return { name: 'Calendar', detail: 'Calendar' };
  if (a.kind === 'callout') return { name: 'Circle callout', detail: 'Callout' };
  if (a.kind === 'frame') return { name: a.label?.trim() || a.media?.name || 'Media frame', detail: 'Media frame' };
  if (a.kind === 'media') return { name: a.media?.name ?? 'Media', detail: a.media?.type === 'video' ? 'Video clip' : a.media?.type === 'gif' ? 'GIF' : 'Image' };
  if (a.kind === 'custom') return { name: a.label?.trim() || picture || 'Missing picture', detail: 'Picture' };
  return { name: a.label?.trim() || ANNOTATION_ICON_LABEL[a.icon ?? 'marker'], detail: 'Icon' };
}

export function listObjects(s: ObjectSources): ObjectRow[] {
  const rows: ObjectRow[] = [];
  const kindName = (kind: Parameters<typeof nodeKindLabel>[0]): string => {
    const label = nodeKindLabel(kind);
    return label.charAt(0).toUpperCase() + label.slice(1);
  };
  const nodeName = (id: string): string => {
    const node = s.graph.getNode(id);
    if (!node) return id;
    const title = typeof node.config.title === 'string' ? node.config.title.trim() : '';
    return title || kindName(node.kind);
  };

  for (const a of s.annotationLayer.getAll()) {
    rows.push({
      key: `a:${a.id}`,
      group: a.backdrop ? 'maps' : 'labels',
      selection: { type: 'annotation', id: a.id },
      ...describeAnnotation(a, s.customIconLibrary),
      ...(a.anchorMode === 'screen' ? {} : { at: a.position }),
      ...(a.backdrop ? { locked: a.backdrop.locked === true } : {}),
    });
  }
  for (const node of s.graph.getAllNodes()) {
    const at = s.floorLayout.getNodePosition(node.id);
    rows.push({
      key: `n:${node.id}`,
      group: 'nodes',
      selection: { type: 'node', id: node.id },
      name: nodeName(node.id),
      detail: `${kindName(node.kind)} · ${node.id}`,
      ...(at ? { at } : {}),
      locked: s.skinConfig.getNodeLocked(node.id),
    });
  }
  for (const edge of s.graph.getAllEdges()) {
    // A dock is a joint between two nodes, not a path to pick.
    if (edge.edgeKind === 'dock') continue;
    const curve = s.floorLayout.getEdgeCurve(edge.id);
    rows.push({
      key: `e:${edge.id}`,
      group: 'paths',
      selection: { type: 'edge', id: edge.id },
      name: `${nodeName(edge.source)} → ${nodeName(edge.target)}`,
      detail: edge.edgeKind === 'signal' ? `Signal · ${edge.id}` : edge.id,
      ...(curve ? { at: curve.getPointAtProgress(0.5) } : {}),
    });
  }
  s.sketchLayer.getAll().forEach((sketch, i) => {
    const n = sketch.points.length;
    rows.push({
      key: `s:${sketch.id}`,
      group: 'sketches',
      selection: { type: 'sketch', id: sketch.id },
      name: `Sketch ${i + 1}`,
      detail: `${sketch.segments.length} segment${sketch.segments.length === 1 ? '' : 's'}`,
      ...(n ? { at: { x: sketch.points.reduce((t, p) => t + p.x, 0) / n, y: sketch.points.reduce((t, p) => t + p.y, 0) / n } } : {}),
    });
  });
  return rows;
}

/** Rows whose name or detail contains every word typed. */
export function filterObjects(rows: readonly ObjectRow[], query: string): ObjectRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => words.every((w) => `${r.name} ${r.detail}`.toLowerCase().includes(w)));
}

export function toggleObjectLock(row: ObjectRow, s: ObjectSources): void {
  if (row.selection.type === 'node') s.skinConfig.setNodeLocked(row.selection.id, !row.locked);
  else if (row.selection.type === 'annotation') {
    const backdrop = s.annotationLayer.get(row.selection.id)?.backdrop;
    if (backdrop) s.annotationLayer.update(row.selection.id, { backdrop: { ...backdrop, locked: !row.locked } });
  }
}
