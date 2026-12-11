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
import type { CameraScene } from './cameraScenes';
import { serializeState, syncEdgePortsToAnchors, type SavedFile } from './persistence';
import { SketchLayer } from './sketchLayer';
import { schematicThumbnail } from './templateThumbnail';
import { newWalkway } from '../skin/crowd';
import type { Template, TemplateCamera, TemplateStyle } from './templates';
import type { VideoFormat } from './videoExport';

export const INK = '#111827';
export const MUTED = '#4b5563';

export const SHORT_VIEW: TemplateCamera = { x: 0, y: 0, zoom: 1, viewW: 405, viewH: 720 };
export const VIDEO_VIEW: TemplateCamera = { x: 0, y: 0, zoom: 1, viewW: 960, viewH: 540 };

export function board() {
  const graph = new GraphModel();
  const layout = new FloorLayout();
  const skin = new SkinConfig();
  const annotations = new AnnotationLayer();
  let seq = 0;
  // A board can hold several exhibits: each is built at its own origin, under
  // its own id prefix, so their ids never meet.
  let ox = 0;
  let oy = 0;
  let pre = '';
  let ink = INK;
  const at = (x: number, y: number, prefix: string, color = INK): void => {
    ox = x;
    oy = y;
    pre = prefix;
    ink = color;
  };
  /** An id as this exhibit knows it, for config that points at other nodes. */
  const id = (local: string): string => pre + local;

  const node = (local: string, kind: NodeKind, x: number, y: number, config: Record<string, unknown>): void => {
    graph.addNode({ id: id(local), kind, config });
    layout.setNodePosition(id(local), { x: x + ox, y: y + oy });
  };
  const path = (from: string, to: string, color: string): void => {
    const source = id(from);
    const target = id(to);
    const edge = `${source}-${target}`;
    layout.setEdgeCurve(edge, source, target, 0.12);
    layout.setEdgeRouteKind(edge, 'pcb');
    const anchors = layout.getEdgeAnchors(edge)!;
    graph.addEdge({ id: edge, source, target, sourcePort: anchors.sourceAnchor, targetPort: anchors.targetAnchor, flowRate: 0.3, active: true });
    skin.setEdgeSkin(edge, { style: 'conveyor', color, strokeWidth: 12, itemOrientation: 'static' });
  };
  /** A circuit-board trace between two chosen sides (octagon.ts: 0 = E,
   * 2 = S, 3 = SW, 4 = W, 5 = NW, 6 = N). */
  const trace = (from: string, to: string, sourceAnchor: number, targetAnchor: number, color: string): void => {
    const source = id(from);
    const target = id(to);
    const edge = `${source}-${target}`;
    layout.setEdgeCurve(edge, source, target, 0, { sourceAnchor, targetAnchor });
    layout.setEdgeRouteKind(edge, 'pcb');
    graph.addEdge({ id: edge, source, target, sourcePort: sourceAnchor, targetPort: targetAnchor, flowRate: 0.2, active: true });
    skin.setEdgeSkin(edge, { style: 'trace', color });
  };
  /** Splits an Allocator's outputs, given as target id -> weight. */
  const split = (local: string, weights: Record<string, number>): void => {
    const node = graph.getNode(id(local))!;
    const byPort: Record<string, number> = {};
    for (const edge of graph.getAllEdges()) {
      if (edge.source === id(local)) byPort[String(edge.sourcePort)] = weights[edge.target.slice(pre.length)] ?? 1;
    }
    node.config.weights = byPort;
  };
  const text = (label: string, x: number, y: number, fontSize: number, extra: Partial<Annotation> = {}): void => {
    annotations.add({ id: `tpl-text-${++seq}`, kind: 'text', position: { x: x + ox, y: y + oy }, label, fontSize, color: ink, timing: 'always', ...extra });
  };
  /** Text fixed to the video frame; x and y are fractions of it. */
  const caption = (label: string, x: number, y: number, fontSize: number, extra: Partial<Annotation> = {}): void => {
    annotations.add({ id: `tpl-text-${++seq}`, kind: 'text', position: { x, y }, label, fontSize, color: ink, timing: 'always', anchorMode: 'screen', bold: true, ...extra });
  };

  const finish = (cameraScenes: CameraScene[] = [], settings: { canvasBackground?: 'white' | 'dark'; skyCity?: boolean } = {}): SavedFile => {
    syncEdgePortsToAnchors(graph, layout);
    const saved = serializeState(graph, layout, skin, new SketchLayer(), annotations, new ObjectRegistry(), new GroupRegistry(), {
      gridSpacing: 8,
      tickIntervalMs: 400,
      canvasBackground: 'white',
      secondsPerDay: 1,
      showGrid: false,
      ...settings,
    });
    return { ...saved, cameraScenes };
  };

  /** SkyCity: chambers, flying routes and level paths. */
  const sky = (): void => {
    layout.isChamber = (nodeId) => graph.getNode(nodeId)?.kind === 'station';
    layout.isSky = () => true;
  };
  /** Chambers on the ground: the same rooms, without the floating islands. */
  const ground = (): void => {
    layout.isChamber = (nodeId) => graph.getNode(nodeId)?.kind === 'station';
  };
  const chamber = (local: string, sector: string, x: number, y: number, extra: Record<string, unknown> = {}): void => node(local, 'station', x, y, { sector, ...money, ...extra });
  const fly = (from: string, to: string, color: string): void => {
    const source = id(from);
    const target = id(to);
    const edge = `${source}-${target}`;
    layout.setEdgeCurve(edge, source, target, 0);
    const anchors = layout.getEdgeAnchors(edge)!;
    graph.addEdge({ id: edge, source, target, sourcePort: anchors.sourceAnchor, targetPort: anchors.targetAnchor, flowRate: 0.25, active: true });
    skin.setEdgeSkin(edge, { style: 'conveyor', color, strokeWidth: 9, itemOrientation: 'static' });
  };
  const walkway = (from: string, to: string): void => {
    annotations.add({ id: `tpl-walk-${++seq}`, kind: 'walkway', position: { x: 0, y: 0 }, walkway: { ...newWalkway(), pace: 2, points: [layout.getNodePosition(id(from))!, layout.getNodePosition(id(to))!] } });
  };
  /** A reading wire: it carries no items, it tells a Collector or a graph
   * port which node to read. `name` is the wire's own id. */
  const read = (name: string, from: string, to: string): void => {
    const source = id(from);
    const target = id(to);
    layout.setEdgeCurve(id(name), source, target, 0.1);
    layout.setEdgeRouteKind(id(name), 'pcb');
    const anchors = layout.getEdgeAnchors(id(name)) ?? (() => { throw new Error('no anchors for ' + id(name)); })();
    graph.addEdge({ id: id(name), source, target, sourcePort: anchors.sourceAnchor, targetPort: anchors.targetAnchor, flowRate: 0.2, active: true });
    graph.setEdgeKind(id(name), 'signal');
    skin.setEdgeSkin(id(name), { style: 'copper' });
  };

  return { graph, layout, skin, annotations, at, id, node, path, trace, split, text, caption, finish, sky, ground, chamber, fly, walkway, read };
}

export const money = { itemType: 'money', currencyLabel: 'dollar' };
export const salary = (amount: number) => ({ periodPreset: 'monthly', amount, firstPaydayNow: true, ...money });
export const account = () => ({ schedules: {}, payoutOrder: 'inOrder', ...money });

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

/** A shot of the 960x540 video view that holds for `seconds`, the first
 * 0.9 of them spent gliding there. */
export const shot = (id: string, name: string, x: number, y: number, zoom: number, seconds: number): CameraScene => ({
  id,
  name,
  x,
  y,
  zoom,
  viewW: 960,
  viewH: 540,
  transitionKind: 'smooth',
  transitionSpeed: 'slow',
  delayMs: Math.round(seconds * 1000) - 900,
});

/** Five traders on one desk, one of them on borrowed money, and a company
 * that dumps its shares. At 0.4 s a tick the scenes follow the story: the
 * leveraged buy at about 10 s, the first block at 18 s, then the margin
 * call and the repayment. */
function tradingDesk(): SavedFile {
  const b = board();
  const agent = (id: string, title: string, x: number, y: number, config: Record<string, unknown>): void => b.node(id, 'agent', x, y, { title, mode: 'auto', ...config });
  agent('retail', 'Retail Buyer', -420, -200, { role: 'retail', behavior: 'buyer', periodTicks: 8, orderQty: 8, restLevels: 1 });
  agent('trend', 'Trend Trader', -420, -80, { role: 'trader', behavior: 'trend', periodTicks: 7, orderQty: 20, restLevels: 0, trendPct: 0.5 });
  agent('maker', 'Market Maker', -420, 40, { role: 'trader', behavior: 'maker', periodTicks: 9, orderQty: 15, restLevels: 2, startShares: 150 });
  agent('dumper', 'Company Dump', -170, -200, { role: 'dumper', startShares: 3000, orderQty: 600, periodTicks: 6, startAfter: 46, maxTurns: 5 });
  agent('levered', 'Leveraged Trader', -170, 155, { role: 'trader', behavior: 'buyer', startCash: 10000, startShares: 0, orderQty: 240, restLevels: 0, startAfter: 24, maxTurns: 1 });
  b.node('lender', 'debt', -420, 155, { loanAmount: 15000, lendAtStart: true, rateInput: 'annual', rate: 0, termMonths: 12, ...money });
  b.node('desk', 'desk', -20, 30, {});
  b.node('book', 'orderbook', 300, 30, { symbol: 'ACME', startPrice: 100, candleTicks: 3, simulator: true, simIntensity: 'normal', seed: 4, chartStyle: 'candles', showDepth: true, cardSide: 'above', cardWidth: 440, cardHeight: 260, currencyLabel: 'dollar' });
  b.trace('retail', 'desk', 0, 5, '#16a34a');
  b.trace('trend', 'desk', 0, 4, '#2563eb');
  b.trace('maker', 'desk', 0, 3, '#7c3aed');
  b.trace('dumper', 'desk', 0, 6, '#dc2626');
  b.trace('levered', 'desk', 0, 2, '#d97706');
  b.trace('lender', 'levered', 0, 4, '#b91c1c');
  b.trace('desk', 'book', 0, 4, '#334155');
  b.text('Trading Desk & Margin Call', 0, -300, 22, { bold: true });
  b.text('Trading Desk', 62, 62, 15, { bold: true });
  b.text('ACME Order Book', 300, 72, 15, { bold: true });
  b.text('Debt (lender)', -420, 198, 15, { bold: true });
  const narrate = (label: string, startTimeSec: number, endTimeSec: number): void =>
    b.caption(label, 0.5, 0.92, 13, { timing: 'timeline', startTimeSec, endTimeSec, animIn: 'fade', animExit: 'animate', animDurationMs: 400 });
  narrate('Five traders, one stock: every order goes through the desk.', 0, 9);
  narrate('One trader borrows $15,000 to buy far more than their own cash.', 9, 18);
  narrate('Then a company dumps its shares in blocks. The price drops.', 18, 28);
  narrate('Margin call: the shares are force-sold to repay the lender.', 28, 42);
  return b.finish([
    shot('overview', 'Overview', 0, 0, 0.82, 9),
    shot('desk', 'The Trading Desk', -230, 20, 0.98, 9),
    shot('shock', 'The Shock & Crash', 135, -75, 1.1, 10),
    shot('margin', 'Margin Call & Repayment', -220, 130, 1.5, 14),
  ]);
}

export function builtin(id: string, name: string, description: string, style: TemplateStyle, format: VideoFormat, camera: TemplateCamera, saved: SavedFile): Template {
  return { id, name, builtin: true, saved, info: { description, style, format, camera, createdAt: 0, thumbnail: schematicThumbnail(saved, camera) } };
}

/** The three islands of SkyCity. `chart` adds a City Treasury and a live
 * graph under them, so the same city can open as a game board or as the
 * game + charts combination. */
function skyCity(chart = false): SavedFile {
  const b = board();
  b.sky();
  // Farm island: a home, the open fields and a factory.
  b.chamber('farmhand', 'residential', -520, 170, { tasks: ['farm', 'factory'] });
  b.chamber('farm', 'agricultural', -380, 170);
  b.chamber('factory', 'industrial', -230, 170, { takeQty: 1 });
  // Tower island: homes below, an office upstairs, one lift.
  b.chamber('home1', 'residential', -60, 0, { tasks: ['office'] });
  b.chamber('home2', 'residential', 50, 0);
  b.chamber('home3', 'residential', -60, -90, { tasks: ['office'] });
  b.chamber('office', 'office', 50, -90);
  b.chamber('lift1', 'elevator', 135, 0);
  // Market island: a shop with payroll above it.
  b.chamber('clerk', 'residential', 230, 170, { tasks: ['shop', 'payroll'] });
  b.chamber('shop', 'commercial', 380, 170);
  b.chamber('payroll', 'payroll', 380, 80);
  b.chamber('lift2', 'elevator', 465, 170);
  b.node('fund', 'salary', 500, -110, { periodPreset: 'custom', customDays: 8, amount: 100, ...money });

  b.fly('farm', 'factory', '#65a30d');
  b.fly('factory', 'shop', '#d97706');
  b.fly('shop', 'office', '#16a34a');
  b.fly('office', 'home3', '#7c3aed');

  b.walkway('farmhand', 'farm');
  b.walkway('farm', 'factory');
  b.walkway('clerk', 'shop');
  if (!chart) {
    b.fly('fund', 'payroll', '#a21caf');
    b.caption('SkyCity: three islands, one economy', 0.5, 0.09, 24, { color: '#f8fafc' });
    return b.finish([], { canvasBackground: 'dark', skyCity: true });
  }

  // The fund now passes through a split, so the city is paid and the treasury keeps a share.
  b.node('town', 'allocator', 500, -50, { weights: {} });
  b.node('treasury', 'account', 570, 20, account());
  b.fly('fund', 'town', '#a21caf');
  b.fly('town', 'payroll', '#a21caf');
  b.fly('town', 'treasury', '#16a34a');
  b.split('town', { payroll: 60, treasury: 40 });
  b.node('gather', 'collector', 570, 120, {});
  b.read('r-treasury', 'treasury', 'gather');
  b.read('r-town', 'town', 'gather');
  b.node('graph', 'progress', 250, 260, {
    title: 'City books',
    ports: [
      { id: 'p1', label: 'Treasury', color: '#4ade80', metric: 'value', edgeId: 'g-p1', via: 'treasury' },
      { id: 'p2', label: 'Paid out', color: '#f0abfc', metric: 'value', edgeId: 'g-p2', via: 'town' },
    ],
    sections: [
      { id: 's1', label: 'TREASURY', mode: 'area', curve: 'smooth', look: 'glow', height: 120, ports: ['p1'], ops: [], accumulate: false, warnBelowZero: false },
      { id: 's2', label: 'FUND SPLIT', mode: 'line', curve: 'step', look: 'plain', height: 90, ports: ['p2'], ops: [], accumulate: false, warnBelowZero: false },
    ],
    showPlayhead: true,
    cardTheme: 'dark',
  });
  b.read('g-p1', 'gather', 'graph');
  b.read('g-p2', 'gather', 'graph');
  b.caption('A living city, and the books that follow it', 0.5, 0.07, 22, { color: '#f8fafc' });
  return b.finish([], { canvasBackground: 'dark', skyCity: true });
}

/** A small business, shown as a live graph: each week's sales are split into
 * costs and cash, three readings are gathered by a Collector into one
 * trunk, and the graph's sections draw them on one shared time grid. */
function businessBooks(): SavedFile {
  const b = board();
  b.node('sales', 'salary', -400, -90, { periodPreset: 'custom', customDays: 7, amount: 2000, firstPaydayNow: true, ...money });
  b.node('split', 'allocator', -290, -90, { weights: {} });
  b.node('cash', 'account', -180, -150, account());
  b.node('costs', 'account', -180, -30, account());
  b.path('sales', 'split', '#16a34a');
  b.path('split', 'cash', '#17b3a3');
  b.path('split', 'costs', '#f2a93c');
  b.split('split', { cash: 65, costs: 35 });
  b.node('gather', 'collector', -60, -90, {});
  b.read('r-cash', 'cash', 'gather');
  b.read('r-costs', 'costs', 'gather');
  b.read('r-split', 'split', 'gather');
  b.node('graph', 'progress', 20, -230, {
    title: 'Business books',
    ports: [
      { id: 'p1', label: 'Cash', color: '#4ade80', metric: 'value', edgeId: 'g-p1', via: 'cash' },
      { id: 'p2', label: 'Costs', color: '#f87171', metric: 'value', edgeId: 'g-p2', via: 'costs' },
      { id: 'p3', label: 'Sales', color: '#fef08a', metric: 'value', edgeId: 'g-p3', via: 'split' },
    ],
    sections: [
      { id: 's1', label: 'CASH', mode: 'area', curve: 'smooth', look: 'glow', height: 130, ports: ['p1'], ops: [], accumulate: false, warnBelowZero: false },
      { id: 's2', label: 'COSTS', mode: 'line', curve: 'step', look: 'plain', height: 90, ports: ['p2'], ops: [], accumulate: false, warnBelowZero: false },
      { id: 's3', label: 'SALES', mode: 'line', curve: 'smooth', look: 'coins', height: 90, ports: ['p3'], ops: [], accumulate: false, warnBelowZero: false },
    ],
    showPlayhead: true,
    cardTheme: 'dark',
  });
  b.read('g-p1', 'gather', 'graph');
  b.read('g-p2', 'gather', 'graph');
  b.read('g-p3', 'gather', 'graph');
  b.text('Sales', -400, -140, 15, { bold: true });
  b.text('Cash', -180, -200, 15, { bold: true });
  b.text('Costs', -180, 20, 15, { bold: true });
  b.text('Collector', -60, -40, 14, { bold: true });
  b.caption('Watch the business grow, week by week', 0.5, 0.06, 20, { screenPreset: 'top' });
  return b.finish();
}

export function builtinTemplates(): Template[] {
  return [
    builtin('builtin-paycheck', 'Paycheck Breakdown', 'A monthly paycheck split into needs, wants and savings.', 'classic', 'short', SHORT_VIEW, paycheckBreakdown()),
    builtin('builtin-compare', 'Side-by-Side Comparison', 'The same pay, split two different ways.', 'classic', 'youtube', VIDEO_VIEW, sideBySide()),
    builtin('builtin-title', 'Hook Title Short', 'A timed hook and subtitle to open a Short.', 'classic', 'short', SHORT_VIEW, titleCard()),
    builtin('builtin-margin', 'Trading Desk & Margin Call', 'Five traders on one desk, a leveraged buy, a share dump and a margin call. Four scenes with captions.', 'classic', 'youtube', { ...VIDEO_VIEW, zoom: 0.82 }, tradingDesk()),
    builtin('builtin-skycity', 'SkyCity', 'Three floating islands: farm and factory, a home tower with a lift, and a market.', 'game', 'youtube', { ...VIDEO_VIEW, x: -30, y: 20, zoom: 0.78 }, skyCity()),
    builtin('builtin-books', 'Business Books', 'Sales split into cash and costs, gathered by a Collector into a three-section live graph.', 'charts', 'youtube', { ...VIDEO_VIEW, x: -20, y: -60, zoom: 1 }, businessBooks()),
    builtin('builtin-citybooks', 'SkyCity + Live Books', 'The SkyCity islands with a treasury and a live graph reading the city fund underneath.', 'combo', 'youtube', { ...VIDEO_VIEW, x: -20, y: 140, zoom: 0.6 }, skyCity(true)),
  ];
}
