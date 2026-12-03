/**
 * The starter templates that ship with the app. Each is built through the
 * same stores a drawn board uses, then serialized, so it is an ordinary
 * project. World units are laid out inside the export frame its camera
 * shows at zoom 1: 405x720 for a Short, 960x540 for a video.
 */
import { GraphModel } from '../core/GraphModel';
import type { NodeKind } from '../core/types';
import { FloorLayout } from '../floor/floorLayout';
import { GroupRegistry } from '../skin/GroupRegistry';
import { ObjectRegistry } from '../skin/ObjectRegistry';
import { SkinConfig } from '../skin/SkinConfig';
import { AnnotationLayer, type Annotation } from './annotationLayer';
import { serializeState, syncEdgePortsToAnchors, type SavedFile } from './persistence';
import { SketchLayer } from './sketchLayer';
import { schematicThumbnail } from './templateThumbnail';
import type { Template, TemplateCamera } from './templates';
import type { VideoFormat } from './videoExport';

const INK = '#111827';
const MUTED = '#4b5563';

const SHORT_VIEW: TemplateCamera = { x: 0, y: 0, zoom: 1, viewW: 405, viewH: 720 };
const VIDEO_VIEW: TemplateCamera = { x: 0, y: 0, zoom: 1, viewW: 960, viewH: 540 };

function board() {
  const graph = new GraphModel();
  const layout = new FloorLayout();
  const skin = new SkinConfig();
  const annotations = new AnnotationLayer();
  let seq = 0;

  const node = (id: string, kind: NodeKind, x: number, y: number, config: Record<string, unknown>): void => {
    graph.addNode({ id, kind, config });
    layout.setNodePosition(id, { x, y });
  };
  const path = (source: string, target: string, color: string): void => {
    const id = `${source}-${target}`;
    layout.setEdgeCurve(id, source, target, 0.12);
    const anchors = layout.getEdgeAnchors(id)!;
    graph.addEdge({ id, source, target, sourcePort: anchors.sourceAnchor, targetPort: anchors.targetAnchor, flowRate: 0.3, active: true });
    skin.setEdgeSkin(id, { style: 'conveyor', color, strokeWidth: 12, itemOrientation: 'static' });
  };
  /** Splits an Allocator's outputs, given as target id -> weight. */
  const split = (id: string, weights: Record<string, number>): void => {
    const node = graph.getNode(id)!;
    const byPort: Record<string, number> = {};
    for (const edge of graph.getAllEdges()) {
      if (edge.source === id) byPort[String(edge.sourcePort)] = weights[edge.target] ?? 1;
    }
    node.config.weights = byPort;
  };
  const text = (label: string, x: number, y: number, fontSize: number, extra: Partial<Annotation> = {}): void => {
    annotations.add({ id: `tpl-text-${++seq}`, kind: 'text', position: { x, y }, label, fontSize, color: INK, timing: 'always', ...extra });
  };
  /** Text fixed to the video frame; x and y are fractions of it. */
  const caption = (label: string, x: number, y: number, fontSize: number, extra: Partial<Annotation> = {}): void => {
    text(label, x, y, fontSize, { anchorMode: 'screen', bold: true, ...extra });
  };

  const finish = (): SavedFile => {
    syncEdgePortsToAnchors(graph, layout);
    const saved = serializeState(graph, layout, skin, new SketchLayer(), annotations, new ObjectRegistry(), new GroupRegistry(), {
      gridSpacing: 8,
      tickIntervalMs: 400,
      canvasBackground: 'white',
      secondsPerDay: 1,
      showGrid: false,
    });
    return { ...saved, cameraScenes: [] };
  };

  return { node, path, split, text, caption, finish };
}

const money = { itemType: 'money', currencyLabel: '$' };
const salary = (amount: number) => ({ periodPreset: 'monthly', amount, firstPaydayNow: true, ...money });
const account = () => ({ schedules: {}, payoutOrder: 'inOrder', ...money });

function paycheckBreakdown(): SavedFile {
  const b = board();
  b.node('pay', 'salary', 0, -180, salary(4000));
  b.node('split', 'allocator', 0, -50, { weights: {} });
  b.node('needs', 'account', -130, 110, account());
  b.node('wants', 'account', 0, 150, account());
  b.node('savings', 'account', 130, 110, account());
  b.path('pay', 'split', '#16a34a');
  b.path('split', 'needs', '#3d7fff');
  b.path('split', 'wants', '#f2a93c');
  b.path('split', 'savings', '#17b3a3');
  b.split('split', { needs: 50, wants: 30, savings: 20 });
  b.caption('Where your paycheck goes', 0.5, 0.08, 21, { screenPreset: 'top' });
  b.text('Monthly pay', 0, -232, 15, { bold: true });
  b.text('Needs 50%', -130, 168, 15, { bold: true });
  b.text('Wants 30%', 0, 208, 15, { bold: true });
  b.text('Savings 20%', 130, 168, 15, { bold: true });
  b.caption('The 50 / 30 / 20 rule', 0.5, 0.85, 18, { color: MUTED });
  return b.finish();
}

function sideBySide(): SavedFile {
  const b = board();
  const column = (key: string, x: number, spent: number): void => {
    b.node(`${key}-pay`, 'salary', x, -90, salary(4000));
    b.node(`${key}-split`, 'allocator', x, 20, { weights: {} });
    b.node(`${key}-spent`, 'account', x - 100, 140, account());
    b.node(`${key}-saved`, 'account', x + 100, 140, account());
    b.path(`${key}-pay`, `${key}-split`, '#16a34a');
    b.path(`${key}-split`, `${key}-spent`, '#f2a93c');
    b.path(`${key}-split`, `${key}-saved`, '#17b3a3');
    b.split(`${key}-split`, { [`${key}-spent`]: spent, [`${key}-saved`]: 100 - spent });
    b.text(`Spent ${spent}%`, x - 100, 196, 15, { bold: true });
    b.text(`Saved ${100 - spent}%`, x + 100, 196, 15, { bold: true });
  };
  column('a', -240, 90);
  column('b', 240, 70);
  b.caption('Side-by-Side Comparison', 0.5, 0.08, 26, { screenPreset: 'top' });
  b.caption('Option A', 0.25, 0.25, 20);
  b.caption('Option B', 0.75, 0.25, 20);
  return b.finish();
}

function titleCard(): SavedFile {
  const b = board();
  const timed = (startTimeSec: number, endTimeSec: number): Partial<Annotation> => ({
    timing: 'timeline',
    startTimeSec,
    endTimeSec,
    animIn: 'fade',
    animExit: 'animate',
    animDurationMs: 400,
  });
  b.caption('Your big question here?', 0.5, 0.4, 34, timed(0, 3));
  b.caption('Say what the viewer will learn', 0.5, 0.72, 20, { color: MUTED, ...timed(1, 4) });
  return b.finish();
}

function builtin(id: string, name: string, description: string, format: VideoFormat, camera: TemplateCamera, saved: SavedFile): Template {
  return { id, name, builtin: true, saved, info: { description, format, camera, createdAt: 0, thumbnail: schematicThumbnail(saved, camera) } };
}

export function builtinTemplates(): Template[] {
  return [
    builtin('builtin-paycheck', 'Paycheck Breakdown', 'A monthly paycheck split into needs, wants and savings.', 'short', SHORT_VIEW, paycheckBreakdown()),
    builtin('builtin-compare', 'Side-by-Side Comparison', 'The same pay, split two different ways.', 'youtube', VIDEO_VIEW, sideBySide()),
    builtin('builtin-title', 'Hook Title Short', 'A timed hook and subtitle to open a Short.', 'short', SHORT_VIEW, titleCard()),
  ];
}
