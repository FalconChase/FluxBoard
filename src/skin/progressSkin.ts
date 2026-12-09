/**
 * Drawing for the Progress / Balance Graph: the tracked series (names,
 * colors, figures) and the card, as a passbook, a cash flow chart, smooth
 * balance lines or comparison bars. A view of the Logic layer's record only.
 */
import type { GraphModel } from '../core/GraphModel';
import { MARKET_UNITS, marketSymbol } from '../core/market';
import { flowBuckets, progressHistory, trackedValue, trackingEdges, windowStart, type ProgressHistory } from '../core/nodes/progress';
import { graphPortsOf, portsModeOf } from '../core/nodes/progressSections';
import { portReader } from '../core/nodes/collector';
import type { RuntimeState } from '../core/NodeRuntimeState';
import type { NodeDef, NodeId } from '../core/types';
import type { Point } from '../floor/bezier';
import { roundRectPath } from './canvasUtil';
import { nodeKindLabel, nodeSkinDefaults } from './nodeSkin';
import { numberInText, numberStyleOf, type NumberDrawContext } from './numberAnimator';
import type { SkinConfig } from './SkinConfig';

export const PROGRESS_STYLES = [
  { value: 'passbook', label: 'Passbook (entries + balance line)' },
  { value: 'flow', label: 'Cash flow (money in / out)' },
  { value: 'line', label: 'Balance line / area' },
  { value: 'bar', label: 'Bar (compare current figures)' },
] as const;
export type ProgressStyle = (typeof PROGRESS_STYLES)[number]['value'];

export const WINDOW_CHOICES = [30, 60, 90, 180, 360, 0] as const;
export const FLOW_PERIODS = [0, 1, 7, 30] as const;

export interface ProgressSeries {
  /** The tracked node's id; on a graph with numbered ports, the port's id. */
  id: NodeId;
  /** The node being read, when `id` is a port's (absent on a plain graph). */
  nodeId?: NodeId;
  /** The observer link feeding it, on a graph with numbered ports. */
  edgeId?: string;
  label: string;
  /** The label with no override typed in. */
  defaultLabel: string;
  color: string;
  money: boolean;
  /** What the node holds right now, in display units. */
  current: number;
  /** Aligned with the history's samples. */
  values: (number | null)[];
  /** Its observer link is not drawn on the board. */
  hideLink?: boolean;
}

export interface SeriesStyle {
  label?: string;
  color?: string;
  hideLink?: boolean;
}

/** Distinct on the dark card; used when two series would share a color. */
const SPARE_COLORS = ['#38bdf8', '#f59e0b', '#a78bfa', '#34d399', '#f472b6', '#facc15'];

const BG = '#0b1220';
const TEXT = '#e2e8f0';
const DIM = '#94a3b8';
const GRID = 'rgba(148, 163, 184, 0.16)';
const GOAL = '#fbbf24';
const FONT = 'system-ui, sans-serif';

export const progressStyleOf = (config: Record<string, unknown>): ProgressStyle => PROGRESS_STYLES.find((s) => s.value === config.chartStyle)?.value ?? 'passbook';

/** Days shown; 0 = everything recorded. */
export const windowDaysOf = (config: Record<string, unknown>): number =>
  typeof config.windowDays === 'number' && config.windowDays >= 0 ? config.windowDays : 60;

/** Days per cash flow bar: as set, or the finest that stays readable. */
export function flowPeriodOf(config: Record<string, unknown>, span: number): number {
  if (typeof config.flowPeriod === 'number' && config.flowPeriod >= 1) return config.flowPeriod;
  return [1, 7, 30].find((p) => span / p <= 14) ?? 90;
}

/** The series the passbook and cash flow cover: one node, or all. */
export function focusedSeries(config: Record<string, unknown>, series: ProgressSeries[]): ProgressSeries[] {
  const one = series.filter((s) => s.id === config.focus);
  return one.length > 0 ? one : series;
}

export const progressTitle = (config: Record<string, unknown>): string =>
  typeof config.title === 'string' && config.title.trim() ? config.title.trim() : 'Progress';

export function goalOf(config: Record<string, unknown>): number | undefined {
  if (config.goalEnabled !== true) return undefined;
  return typeof config.goalAmount === 'number' && Number.isFinite(config.goalAmount) ? config.goalAmount : 0;
}

/** The currency symbol for money figures. 'auto' (the default) takes it
 * from the first tracked node that has one. */
export function progressSymbol(config: Record<string, unknown>, tracked: NodeDef[]): string {
  if (MARKET_UNITS.some((u) => u.value === config.currencyLabel)) return marketSymbol(config);
  for (const node of tracked) {
    if (node.kind === 'operation') {
      if (node.config.format === 'currency') return typeof node.config.currencySymbol === 'string' && node.config.currencySymbol ? node.config.currencySymbol : '$';
    } else {
      const symbol = marketSymbol(node.config);
      if (symbol) return symbol;
    }
  }
  return '';
}

const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** A node's own color, mixed toward white until it reads on the dark card. */
export function readableColor(hex: string): string {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) return hex;
  let rgb = [0, 2, 4].map((i) => parseInt(match[1]!.slice(i, i + 2), 16));
  const light = (c: number[]): number => (0.299 * c[0]! + 0.587 * c[1]! + 0.114 * c[2]!) / 255;
  while (light(rgb) < 0.5) rgb = rgb.map((v) => Math.round(v + (255 - v) * 0.15));
  return `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** The card's title, with the tracked figures added up after it when asked.
 * The total is rounded to whole units, to stay short. */
export function progressHeading(config: Record<string, unknown>, series: readonly ProgressSeries[], symbol: string): string {
  if (config.showTotal !== true || series.length === 0) return progressTitle(config);
  const total = Math.round(series.reduce((sum, s) => sum + s.current, 0));
  return `${progressTitle(config)}: ${formatAmount(total, series.some((s) => s.money) ? symbol : '')}`;
}

/** The graph's tracked nodes with their names, colors and figures. */
export function progressSeries(
  node: NodeDef,
  graph: GraphModel,
  skinConfig: SkinConfig,
  getState: (id: NodeId) => RuntimeState | undefined,
): ProgressSeries[] {
  const history = progressHistory(getState(node.id) ?? {});
  const styles = (node.config.seriesStyles ?? {}) as Record<string, SeriesStyle>;
  const used = new Set<string>();
  const kindSeen = new Map<string, number>();
  const out: ProgressSeries[] = [];
  if (portsModeOf(node.config)) return portSeries(node, graph, skinConfig, getState, history);
  for (const edge of trackingEdges(graph.inputEdges(node.id))) {
    const source = graph.getNode(edge.source);
    if (!source) continue;
    const icon = skinConfig.getNodeIcon(source.id);
    const kind = source.kind === 'buffer' ? 'Silo' : capitalize(nodeKindLabel(source.kind));
    const nth = (kindSeen.get(kind) ?? 0) + 1;
    kindSeen.set(kind, nth);
    const defaultLabel = icon?.label?.trim() || (nth === 1 ? kind : `${kind} ${nth}`);
    const style = styles[source.id];
    let color = style?.color ?? readableColor((icon?.badge ? icon.badgeColor : undefined) ?? nodeSkinDefaults[source.kind].fill);
    if (!style?.color && used.has(color)) color = SPARE_COLORS.find((c) => !used.has(c)) ?? color;
    used.add(color);
    const live = trackedValue(source, getState(source.id) ?? {}, history.money[source.id]);
    out.push({
      id: source.id,
      label: style?.label?.trim() || defaultLabel,
      defaultLabel,
      color,
      money: live.money,
      current: live.value,
      values: history.series[source.id] ?? history.days.map(() => null),
      ...(style?.hideLink === true ? { hideLink: true } : {}),
    });
  }
  return out;
}

/** A graph with numbered ports: one series per port that has a live wire,
 * showing what its reading type asks for (the balance, or each day's money in,
 * out or net). The record is kept under the port's id. */
function portSeries(
  node: NodeDef,
  graph: GraphModel,
  skinConfig: SkinConfig,
  getState: (id: NodeId) => RuntimeState | undefined,
  history: ProgressHistory,
): ProgressSeries[] {
  const inputs = graph.inputEdges(node.id);
  const kindSeen = new Map<string, number>();
  const out: ProgressSeries[] = [];
  const ports = graphPortsOf(node.config);
  const board = { node: (id: NodeId) => graph.getNode(id), inputs: (id: NodeId) => graph.inputEdges(id) };
  for (const port of ports) {
    const edge = inputs.find((e) => e.id === port.edgeId && e.active && e.edgeKind === 'signal');
    const readerId = portReader(port, ports, inputs, board);
    const source = readerId ? graph.getNode(readerId) : undefined;
    if (!edge || !source) continue;
    const icon = skinConfig.getNodeIcon(source.id);
    const kind = source.kind === 'buffer' ? 'Silo' : capitalize(nodeKindLabel(source.kind));
    const nth = (kindSeen.get(kind) ?? 0) + 1;
    kindSeen.set(kind, nth);
    const defaultLabel = icon?.label?.trim() || (nth === 1 ? kind : `${kind} ${nth}`);
    const live = trackedValue(source, getState(source.id) ?? {}, history.money[port.id]);
    const into = history.inflow[port.id];
    const outOf = history.outflow[port.id];
    const values: (number | null)[] =
      port.metric === 'inflow' ? (into ?? []) : port.metric === 'outflow' ? (outOf ?? []) : port.metric === 'net' ? history.days.map((_, i) => Math.round(((into?.[i] ?? 0) - (outOf?.[i] ?? 0)) * 100) / 100) : (history.series[port.id] ?? history.days.map(() => null));
    const last = values[values.length - 1];
    out.push({
      id: port.id,
      nodeId: source.id,
      edgeId: edge.id,
      label: port.label?.trim() || defaultLabel,
      defaultLabel,
      color: port.color,
      money: live.money,
      current: port.metric === 'value' ? live.value : (last ?? 0),
      values,
    });
  }
  return out;
}

const grouped = (v: number): string => v.toLocaleString('en-US', { maximumFractionDigits: 2 });

/** "-$1,250.50" */
export function formatAmount(value: number, symbol: string): string {
  return `${value < 0 ? '-' : ''}${symbol}${grouped(Math.abs(value))}`;
}

/** Short axis form: "$50K", "$1.5M". */
export function formatAxis(value: number, symbol: string): string {
  const abs = Math.abs(value);
  const [scale, unit] = abs >= 1e9 ? [1e9, 'B'] : abs >= 1e6 ? [1e6, 'M'] : abs >= 1e4 ? [1e3, 'K'] : [1, ''];
  return `${value < 0 ? '-' : ''}${symbol}${grouped(abs / scale)}${unit}`;
}

/** Round gridline values covering [min, max]. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (!(max > min)) max = min + 1;
  const raw = (max - min) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = power * ([1, 2, 2.5, 5, 10].find((m) => m * power >= raw) ?? 10);
  const first = Math.floor(min / step + 1e-9);
  const last = Math.ceil(max / step - 1e-9);
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toPrecision(12)));
}

/** How far along a series is toward the goal, measured from the first
 * figure that was away from it: 0 saved of 50,000 counts up, and so does
 * a 10,000 debt paid toward 0. Undefined when it never was away. */
export function goalProgress(series: ProgressSeries, goal: number): { percent: number; reached: boolean } | undefined {
  const base = series.values.find((v): v is number => v !== null && v !== goal) ?? series.current;
  if (base === goal) return undefined;
  const reached = base < goal ? series.current >= goal : series.current <= goal;
  const percent = reached ? 100 : Math.max(0, Math.min(99, Math.floor((1 - (goal - series.current) / (goal - base)) * 100)));
  return { percent, reached };
}

export function text(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'left', weight = 500): void {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(value, x, y);
}

/** `value` cut with an ellipsis to fit `max` at the current font size. */
export function fit(ctx: CanvasRenderingContext2D, value: string, max: number, size: number, weight: number): string {
  ctx.font = `${weight} ${size}px ${FONT}`;
  if (ctx.measureText(value).width <= max) return value;
  let cut = value;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > max) cut = cut.slice(0, -1);
  return `${cut}…`;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Draws the card at `topLeft` (screen pixels), `zoom` screen pixels per
 * world unit; everything inside is laid out in world units. */
export function drawProgressCard(
  ctx: CanvasRenderingContext2D,
  config: Record<string, unknown>,
  series: ProgressSeries[],
  symbol: string,
  history: ProgressHistory,
  topLeft: Point,
  zoom: number,
  w: number,
  h: number,
  /** Animated numbers (numberAnimator.ts): the header figures follow the
   * node's `numberStyle` and Timeline cue pops. */
  numbers?: { draw: NumberDrawContext; nodeId: NodeId; state: RuntimeState },
): void {
  const style = progressStyleOf(config);
  const goal = goalOf(config);
  const symbolFor = (s: ProgressSeries): string => (s.money ? symbol : '');
  const axisSymbol = series.some((s) => s.money) || series.length === 0 ? symbol : '';

  ctx.save();
  ctx.translate(topLeft.x, topLeft.y);
  ctx.scale(zoom, zoom);
  roundRectPath(ctx, 0, 0, w, h, 10);
  ctx.fillStyle = BG;
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = '#334155';
  ctx.stroke();
  ctx.clip();

  const focus = focusedSeries(config, series);
  const windowDays = windowDaysOf(config);
  const start = windowStart(history.days, windowDays);
  const span = history.days.length > 0 ? history.days[history.days.length - 1]! - history.days[start]! + 1 : 1;

  // Header: title and goal, then each series' current figure.
  let goalText = '';
  let goalColor = GOAL;
  if (goal !== undefined && style !== 'flow') {
    const done = series[0] ? goalProgress(series[0], goal) : undefined;
    goalText = `Goal ${formatAmount(goal, axisSymbol)}${done ? (done.reached ? ' · ✓ reached' : ` · ${done.percent}%`) : ''}`;
    if (done?.reached) goalColor = '#22c55e';
    text(ctx, goalText, w - 10, 17, 10, goalColor, 'right', 700);
  }
  const goalW = goalText ? ctx.measureText(goalText).width + 10 : 0;
  text(ctx, fit(ctx, progressHeading(config, series, symbol), w - 20 - goalW, 13, 700), 10, 17, 13, TEXT, 'left', 700);
  const slot = (w - 20) / Math.max(1, series.length);
  series.forEach((s, i) => {
    const x = 10 + i * slot;
    ctx.fillStyle = s.color;
    ctx.beginPath();
    ctx.arc(x + 4, 37, 3.5, 0, Math.PI * 2);
    ctx.fill();
    const amount = formatAmount(s.current, symbolFor(s));
    ctx.font = `800 12px ${FONT}`;
    const amountW = ctx.measureText(amount).width;
    const label = fit(ctx, s.label, Math.max(12, slot - amountW - 22), 10, 600);
    text(ctx, label, x + 12, 37, 10, DIM, 'left', 600);
    const labelW = ctx.measureText(label).width;
    const numberStyle = numberStyleOf(config.numberStyle);
    if (numbers && (numberStyle || typeof numbers.state.cuePopSeq === 'number')) {
      numbers.draw.animator.drawAnimatedNumber(ctx, `amount:${numbers.nodeId}:${s.id}`, amount, numberInText(amount)?.value ?? NaN, x + 17 + labelW, 37, {
        align: 'left',
        baseline: 'middle',
        font: `800 12px ${FONT}`,
        color: TEXT,
        elapsedMs: numbers.draw.elapsedMs,
        style: numberStyle,
        state: numbers.state,
      });
    } else text(ctx, amount, x + 17 + labelW, 37, 12, TEXT, 'left', 800);
  });

  const empty = series.length === 0 ? 'Draw a path from an Account into this graph' : '';
  if (style === 'flow') {
    drawFlow(ctx, config, focus, history, { x: 0, y: 48, w, h: h - 48 }, axisSymbol, windowDays, span);
  } else if (style === 'passbook') {
    // The balance line on top, the latest entries under it.
    const chartH = Math.max(56, Math.round((h - 48) * 0.42));
    drawBalance(ctx, 'line', series, history, { x: 0, y: 48, w, h: chartH }, goal, axisSymbol, symbolFor, start);
    drawEntries(ctx, focus, history, { x: 0, y: 48 + chartH, w, h: h - 48 - chartH }, symbolFor, series.length > 1 && focus.length > 1);
  } else {
    drawBalance(ctx, style, series, history, { x: 0, y: 48, w, h: h - 48 }, goal, axisSymbol, symbolFor, start);
  }
  const message = empty || (history.days.length === 0 && style !== 'bar' ? 'Press Play to record' : '');
  if (message) text(ctx, fit(ctx, message, w - 40, 11, 600), w / 2, 48 + (h - 48) * (style === 'passbook' ? 0.2 : 0.45), 11, DIM, 'center', 600);
  ctx.restore();
}

/** Gridlines and labels for round values covering `values`; zero is
 * always on the scale, so heights compare honestly. */
function drawScale(ctx: CanvasRenderingContext2D, box: Box, values: number[], symbol: string): { plot: Box; yOf: (v: number) => number } {
  const seen = [0, ...values];
  let max = Math.max(...seen);
  const min = Math.min(...seen);
  if (max === min) max = min + (symbol ? 100 : 10);
  const height = box.h - 6 - 20;
  const ticks = niceTicks(min, max + (max - min) * 0.06, height < 90 ? 2 : 4);
  const lo = ticks[0]!;
  const hi = ticks[ticks.length - 1]!;
  ctx.font = `500 9px ${FONT}`;
  const axisW = Math.max(28, ...ticks.map((t) => ctx.measureText(formatAxis(t, symbol)).width + 8));
  const plot: Box = { x: box.x + 8 + axisW, y: box.y + 6, w: box.w - 8 - axisW - 12, h: height };
  const yOf = (v: number): number => plot.y + ((hi - v) / (hi - lo)) * plot.h;
  ctx.lineWidth = 1;
  for (const t of ticks) {
    const y = yOf(t);
    ctx.strokeStyle = t === 0 ? 'rgba(148, 163, 184, 0.42)' : GRID;
    ctx.beginPath();
    ctx.moveTo(plot.x, y);
    ctx.lineTo(plot.x + plot.w, y);
    ctx.stroke();
    text(ctx, formatAxis(t, symbol), plot.x - 5, y, 9, DIM, 'right');
  }
  return { plot, yOf };
}

/** Balance lines over the window, or bars of the current figures. */
function drawBalance(
  ctx: CanvasRenderingContext2D,
  style: 'line' | 'bar',
  series: ProgressSeries[],
  history: ProgressHistory,
  box: Box,
  goal: number | undefined,
  axisSymbol: string,
  symbolFor: (s: ProgressSeries) => string,
  start: number,
): void {
  const values = series.map((s) => s.current);
  if (style === 'line') for (const s of series) for (const v of s.values.slice(start)) if (v !== null) values.push(v);
  if (goal !== undefined) values.push(goal);
  const { plot, yOf } = drawScale(ctx, box, values, axisSymbol);
  if (style === 'bar') drawBars(ctx, series, plot, yOf, symbolFor);
  else drawLines(ctx, series, history, plot, yOf, start);
  if (goal !== undefined) {
    const y = yOf(goal);
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = GOAL;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(plot.x, y);
    ctx.lineTo(plot.x + plot.w, y);
    ctx.stroke();
    ctx.setLineDash([]);
    text(ctx, 'GOAL', plot.x + 4, y + (y - plot.y < 12 ? 7 : -7), 8, GOAL, 'left', 800);
  }
}

const IN = '#22c55e';
const OUT = '#f87171';

/** Money in above the zero line, money out below it, period by period. */
function drawFlow(
  ctx: CanvasRenderingContext2D,
  config: Record<string, unknown>,
  focus: ProgressSeries[],
  history: ProgressHistory,
  box: Box,
  symbol: string,
  windowDays: number,
  span: number,
): void {
  const period = flowPeriodOf(config, span);
  const buckets = flowBuckets(history, focus.map((s) => s.id), windowDays, period);
  const into = buckets.reduce((sum, b) => sum + b.into, 0);
  const out = buckets.reduce((sum, b) => sum + b.out, 0);
  const net = into - out;
  let x = 10;
  const total = (label: string, value: string, color: string): void => {
    text(ctx, label, x, box.y + 8, 10, DIM, 'left', 600);
    x += ctx.measureText(label).width + 5;
    text(ctx, value, x, box.y + 8, 12, color, 'left', 800);
    x += ctx.measureText(value).width + 14;
  };
  total('In', formatAmount(into, symbol), IN);
  total('Out', formatAmount(out, symbol), OUT);
  total('Net', `${net > 0 ? '+' : ''}${formatAmount(net, symbol)}`, net < 0 ? OUT : IN);
  const each = period === 1 ? 'daily' : period === 7 ? 'weekly' : `per ${period} days`;
  const who = focus.length === 1 ? focus[0]!.label : 'All tracked';
  text(ctx, fit(ctx, `${who} · ${each}`, box.w - 20, 9, 600), box.w - 10, box.y + box.h - 8, 9, DIM, 'right', 600);

  const values = buckets.flatMap((b) => [b.into, -b.out]);
  const { plot, yOf } = drawScale(ctx, { x: box.x, y: box.y + 16, w: box.w, h: box.h - 24 }, values, symbol);
  const slots = Math.max(buckets.length, windowDays > 0 ? Math.ceil(windowDays / period) : 6);
  const slot = plot.w / slots;
  const width = Math.max(2, Math.min(26, slot * 0.68));
  const zero = yOf(0);
  buckets.forEach((b, i) => {
    const center = plot.x + slot * (slots - buckets.length + i + 0.5);
    for (const [value, color] of [[b.into, IN], [-b.out, OUT]] as const) {
      if (value === 0) continue;
      const y = yOf(value);
      ctx.fillStyle = color;
      ctx.fillRect(center - width / 2, Math.min(y, zero), width, Math.max(1.5, Math.abs(zero - y)));
    }
  });
  if (buckets.length > 0) {
    const y = plot.y + plot.h + 11;
    text(ctx, `Day ${buckets[0]!.from}`, plot.x + slot * (slots - buckets.length), y, 9, DIM);
    if (buckets.length > 1) text(ctx, `Day ${history.days[history.days.length - 1]}`, plot.x + plot.w, y, 9, DIM, 'right');
  }
}

/** The passbook: the latest entries, newest at the bottom. */
function drawEntries(
  ctx: CanvasRenderingContext2D,
  focus: ProgressSeries[],
  history: ProgressHistory,
  box: Box,
  symbolFor: (s: ProgressSeries) => string,
  named: boolean,
): void {
  const byId = new Map(focus.map((s) => [s.id, s]));
  const rowH = 15;
  const rows = Math.max(1, Math.floor((box.h - 24) / rowH));
  const entries = history.entries.filter((e) => byId.has(e.id)).slice(-rows);
  const right = box.w - 10;
  const balanceX = right;
  const outX = right - (box.w - 20) * 0.24;
  const inX = outX - (box.w - 20) * 0.22;
  const dayX = 10;
  const nameX = 50;
  const head = box.y + 9;
  ctx.fillStyle = 'rgba(148, 163, 184, 0.12)';
  ctx.fillRect(box.x, box.y + 1, box.w, 17);
  text(ctx, 'DAY', dayX, head, 8, DIM, 'left', 800);
  if (named) text(ctx, 'ACCOUNT', nameX, head, 8, DIM, 'left', 800);
  text(ctx, 'IN', inX, head, 8, DIM, 'right', 800);
  text(ctx, 'OUT', outX, head, 8, DIM, 'right', 800);
  text(ctx, 'BALANCE', balanceX, head, 8, DIM, 'right', 800);
  entries.forEach((e, i) => {
    const s = byId.get(e.id)!;
    const y = box.y + 26 + i * rowH;
    if (i % 2 === 1) {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.06)';
      ctx.fillRect(box.x, y - rowH / 2, box.w, rowH);
    }
    text(ctx, String(e.day), dayX, y, 10, DIM, 'left', 600);
    if (named) text(ctx, fit(ctx, s.label, inX - nameX - 62, 10, 600), nameX, y, 10, s.color, 'left', 600);
    const amount = formatAmount(Math.abs(e.amount), symbolFor(s));
    if (e.amount > 0) text(ctx, `+${amount}`, inX, y, 10, IN, 'right', 700);
    else text(ctx, `-${amount}`, outX, y, 10, OUT, 'right', 700);
    text(ctx, formatAmount(e.balance, symbolFor(s)), balanceX, y, 10, TEXT, 'right', 700);
  });
  if (entries.length === 0 && focus.length > 0) text(ctx, 'No money in or out yet', box.w / 2, box.y + 18 + (box.h - 18) / 2, 11, DIM, 'center', 600);
}

function drawLines(ctx: CanvasRenderingContext2D, series: ProgressSeries[], history: ProgressHistory, plot: Box, yOf: (v: number) => number, start: number): void {
  const days = history.days.slice(start);
  if (days.length === 0) return;
  const firstDay = days[0]!;
  const lastDay = days[days.length - 1]!;
  const xOf = (day: number): number => plot.x + ((day - firstDay) / Math.max(1, lastDay - firstDay)) * plot.w;
  const ends: { y: number; x: number; s: ProgressSeries }[] = [];
  const baseline = yOf(0);

  for (const s of series) {
    const points: Point[] = [];
    s.values.slice(start).forEach((v, i) => {
      if (v !== null) points.push({ x: xOf(days[i]!), y: yOf(v) });
    });
    if (points.length === 0) continue;
    const trace = (): void => {
      ctx.beginPath();
      points.forEach((p, i) => {
        if (i === 0) return ctx.moveTo(p.x, p.y);
        // Control points level with their ends: the curve never overshoots.
        const before = points[i - 1]!;
        const mid = (before.x + p.x) / 2;
        ctx.bezierCurveTo(mid, before.y, mid, p.y, p.x, p.y);
      });
    };
    const end = points[points.length - 1]!;
    if (points.length > 1) {
      trace();
      ctx.lineTo(end.x, baseline);
      ctx.lineTo(points[0]!.x, baseline);
      ctx.closePath();
      ctx.globalAlpha = series.length === 1 ? 0.26 : 0.14;
      ctx.fillStyle = s.color;
      ctx.fill();
      ctx.globalAlpha = 1;
      trace();
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2.2;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    ctx.fillStyle = s.color;
    ctx.beginPath();
    ctx.arc(end.x, end.y, 3, 0, Math.PI * 2);
    ctx.fill();
    ends.push({ x: end.x, y: end.y, s });
  }

  // Name tags at the line ends, nudged apart where lines meet.
  ends.sort((a, b) => a.y - b.y);
  let floor = plot.y;
  const places = ends.map((e) => {
    const y = Math.max(floor, e.y - 9);
    floor = y + 12;
    return y;
  });
  let ceiling = plot.y + plot.h - 6;
  for (let i = places.length - 1; i >= 0; i--) {
    places[i] = Math.min(places[i]!, ceiling);
    ceiling = places[i]! - 12;
  }
  ends.forEach((e, i) => {
    const label = fit(ctx, e.s.label, plot.w * 0.4, 9, 700);
    const width = ctx.measureText(label).width;
    roundRectPath(ctx, e.x - width - 12, places[i]! - 6, width + 6, 12, 3);
    ctx.fillStyle = 'rgba(11, 18, 32, 0.78)';
    ctx.fill();
    text(ctx, label, e.x - 9, places[i]! + 0.5, 9, e.s.color, 'right', 700);
  });

  text(ctx, `Day ${firstDay}`, plot.x, plot.y + plot.h + 11, 9, DIM);
  if (lastDay > firstDay) text(ctx, `Day ${lastDay}`, plot.x + plot.w, plot.y + plot.h + 11, 9, DIM, 'right');
}

function drawBars(ctx: CanvasRenderingContext2D, series: ProgressSeries[], plot: Box, yOf: (v: number) => number, symbolFor: (s: ProgressSeries) => string): void {
  const slot = plot.w / Math.max(1, series.length);
  const width = Math.min(72, slot * 0.56);
  const zero = yOf(0);
  series.forEach((s, i) => {
    const center = plot.x + slot * (i + 0.5);
    const y = yOf(s.current);
    const height = Math.max(1, Math.abs(zero - y));
    roundRectPath(ctx, center - width / 2, Math.min(y, zero), width, height, Math.min(4, height / 2));
    ctx.fillStyle = s.color;
    ctx.fill();
    const above = s.current >= 0;
    text(ctx, formatAmount(s.current, symbolFor(s)), center, above ? Math.max(plot.y - 2, y - 8) : Math.min(plot.y + plot.h - 4, y + 8), 10, TEXT, 'center', 800);
    text(ctx, fit(ctx, s.label, slot - 6, 9, 600), center, plot.y + plot.h + 11, 9, DIM, 'center', 600);
  });
}
