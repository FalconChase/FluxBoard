/**
 * Drawing for the Multi-Section Graph card: sections stacked on one shared
 * period grid, each a line (smooth or stepped) or color-stacked bands, with
 * formula chips and relation links, cash-out styling and event flags. A view
 * of the Logic layer's figures only; nothing here changes state.
 *
 * Each period's column goes through `drawColumn`, so another look (coins, a
 * liquid cylinder, glow) can be added later without touching the layout.
 */
import type { GraphMarker, GraphPort, GraphSection, PeriodAxis, SectionResult } from '../core/nodes/progressSections';
import type { Point } from '../floor/bezier';
import { roundRectPath } from './canvasUtil';
import { fit, formatAxis, text } from './progressSkin';
import { SECTION_LAYOUT, columnX, formatRatio, sectionExtent, sectionRects, sectionScale, visibleColumns, type SectionScale } from './sectionsLayout';

const DANGER = '#ef4444';

export type CardTheme = 'dark' | 'light';

interface Palette {
  bg: string;
  border: string;
  text: string;
  dim: string;
  grid: string;
  periodGrid: string;
  panel: string;
  panelEdge: string;
  zero: string;
  /** The line between two stacked bands, and around a band. */
  bandEdge: string;
  /** Bands made by a formula. */
  formulaBand: string;
  /** The period still filling up. */
  open: string;
  accents: readonly string[];
}

/** Dark is the glowing default; light is a plain white card with flat colors,
 * darker accents so lines and names still read on white. */
export const PALETTES: Record<CardTheme, Palette> = {
  dark: {
    bg: '#0b1220',
    border: '#334155',
    text: '#e2e8f0',
    dim: '#94a3b8',
    grid: 'rgba(148, 163, 184, 0.14)',
    periodGrid: 'rgba(99, 102, 241, 0.40)',
    panel: 'rgba(15, 23, 42, 0.55)',
    panelEdge: '#475569',
    zero: 'rgba(226, 232, 240, 0.55)',
    bandEdge: 'rgba(11, 18, 32, 0.55)',
    formulaBand: '#cbd5e1',
    open: 'rgba(255, 255, 255, 0.035)',
    accents: ['#38bdf8', '#f59e0b', '#a78bfa', '#34d399', '#f472b6', '#facc15', '#fb923c', '#22d3ee'],
  },
  light: {
    bg: '#ffffff',
    border: '#cbd5e1',
    text: '#0f172a',
    dim: '#64748b',
    grid: 'rgba(100, 116, 139, 0.16)',
    periodGrid: 'rgba(100, 116, 139, 0.22)',
    panel: '#f8fafc',
    panelEdge: '#cbd5e1',
    zero: 'rgba(15, 23, 42, 0.55)',
    bandEdge: 'rgba(15, 23, 42, 0.35)',
    formulaBand: '#94a3b8',
    open: 'rgba(15, 23, 42, 0.04)',
    accents: ['#0284c7', '#d97706', '#7c3aed', '#059669', '#db2777', '#a16207', '#ea580c', '#0891b2'],
  },
};

export const sectionAccent = (index: number, theme: CardTheme = 'dark'): string => PALETTES[theme].accents[index % PALETTES[theme].accents.length]!;

export interface SectionsCardData {
  nodeId: string;
  title: string;
  sections: GraphSection[];
  ports: GraphPort[];
  results: Record<string, SectionResult>;
  axis: PeriodAxis;
  columnWidth: number;
  markers: GraphMarker[];
  /** Currency symbol for money figures, '' for plain numbers. */
  symbol: string;
  /** Animation clock; the open period eases toward its figure. */
  elapsedMs: number;
  theme?: CardTheme;
}

// ---- Easing of the open period ------------------------------------------------

const shown = new Map<string, { v: number; at: number }>();

/** `target` eased from what was last drawn, by the animation clock so a replay
 * or an export frame looks the same. A jump back in time or a long pause snaps. */
function eased(key: string, target: number, elapsedMs: number): number {
  const prev = shown.get(key);
  if (!prev || elapsedMs < prev.at || elapsedMs - prev.at > 1500) {
    shown.set(key, { v: target, at: elapsedMs });
    return target;
  }
  const dt = (elapsedMs - prev.at) / 1000;
  const v = prev.v + (target - prev.v) * (1 - Math.exp(-dt * 9));
  const next = Math.abs(v - target) < 1e-4 ? target : v;
  shown.set(key, { v: next, at: elapsedMs });
  return next;
}

// ---- A period's column: swappable look -------------------------------------------

interface ColumnArgs {
  ctx: CanvasRenderingContext2D;
  edge: string;
  /** Left edge and width of the period's column. */
  x: number;
  w: number;
  scale: SectionScale;
  /** The bands to stack, bottom first: a color and a signed figure each. */
  bands: { color: string; value: number }[];
}

/** The plain look: flat colored bands, positives up from zero, negatives down. */
function drawPlainColumn({ ctx, edge, x, w, scale, bands }: ColumnArgs): void {
  const width = Math.max(2, w * 0.78);
  const left = x + (w - width) / 2;
  let up = 0;
  let down = 0;
  for (const band of bands) {
    if (band.value === 0) continue;
    const from = band.value > 0 ? up : down;
    const to = from + band.value;
    if (band.value > 0) up = to;
    else down = to;
    const y1 = scale.yOf(from);
    const y2 = scale.yOf(to);
    ctx.fillStyle = band.color;
    ctx.fillRect(left, Math.min(y1, y2), width, Math.max(1, Math.abs(y1 - y2)));
    ctx.strokeStyle = edge;
    ctx.lineWidth = 0.8;
    ctx.strokeRect(left, Math.min(y1, y2), width, Math.max(1, Math.abs(y1 - y2)));
  }
}

const drawColumn = drawPlainColumn;

// ---- The card ------------------------------------------------------------------

/** Draws the card at `topLeft` (screen pixels), `zoom` screen pixels per world
 * unit; everything inside is in world units. `view` is the part of the card on
 * screen, in card units, so a very long graph only draws what can be seen. */
export function drawSectionsCard(
  ctx: CanvasRenderingContext2D,
  data: SectionsCardData,
  topLeft: Point,
  zoom: number,
  w: number,
  h: number,
  view: { minX: number; maxX: number } = { minX: 0, maxX: w },
): void {
  const L = SECTION_LAYOUT;
  const { sections, ports, results, axis, columnWidth: cw, symbol } = data;
  const P = PALETTES[data.theme ?? 'dark'];
  const theme = data.theme ?? 'dark';
  const periods = axis.periods;
  const totalCols = Math.max(L.minColumns, periods.length);
  const rects = sectionRects(sections);
  const gridRight = columnX(totalCols, cw);
  const bottom = rects.length > 0 ? rects[rects.length - 1]!.y + rects[rects.length - 1]!.h : L.header;
  const portColor = new Map(ports.map((p) => [p.id, p.color]));
  const [first, last] = visibleColumns(periods.length, cw, view.minX - cw, view.maxX + cw);

  ctx.save();
  ctx.translate(topLeft.x, topLeft.y);
  ctx.scale(zoom, zoom);
  roundRectPath(ctx, 0, 0, w, h, 10);
  ctx.fillStyle = P.bg;
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = P.border;
  ctx.stroke();
  ctx.clip();

  text(ctx, fit(ctx, data.title, w - 2 * L.pad - 90, 13, 700), L.pad, 15, 13, P.text, 'left', 700);
  if (axis.period > 1) text(ctx, `${axis.period}-day periods`, w - L.pad, 15, 9, P.dim, 'right', 600);

  // Period grid, once for every section.
  const gridFrom = Math.max(0, Math.floor((view.minX - L.gutter) / cw));
  const gridTo = Math.min(totalCols, Math.ceil((view.maxX - L.gutter) / cw));
  ctx.lineWidth = 1;
  ctx.strokeStyle = P.periodGrid;
  ctx.beginPath();
  for (let i = gridFrom; i <= gridTo; i++) {
    ctx.moveTo(columnX(i, cw), L.header - 4);
    ctx.lineTo(columnX(i, cw), bottom + 2);
  }
  ctx.stroke();
  // The period still filling up.
  if (periods.length > 0 && last === periods.length - 1) {
    ctx.fillStyle = P.open;
    ctx.fillRect(columnX(periods.length - 1, cw), L.header - 4, cw, bottom - L.header + 6);
  }

  sections.forEach((section, index) => {
    const rect = rects[index]!;
    const result = results[section.id];
    if (!result) return;
    const accent = sectionAccent(index, theme);
    const stacked = section.mode === 'stacked';
    const plotTop = rect.y + 6;
    const plotH = rect.h - 12;
    const extent = sectionExtent(result.total, result.segments, stacked);
    const scale = sectionScale(extent.min, extent.max, plotTop, plotH, section.ratio);

    // Panel, grid and zero line.
    ctx.fillStyle = P.panel;
    ctx.fillRect(L.gutter, rect.y, gridRight - L.gutter, rect.h);
    ctx.strokeStyle = P.panelEdge;
    ctx.lineWidth = 1;
    ctx.strokeRect(L.gutter, rect.y, gridRight - L.gutter, rect.h);
    ctx.strokeStyle = P.grid;
    for (const t of scale.ticks) {
      if (t === 0) continue;
      const y = scale.yOf(t);
      if (y <= rect.y + 1 || y >= rect.y + rect.h - 1) continue;
      ctx.beginPath();
      ctx.moveTo(L.gutter, y);
      ctx.lineTo(gridRight, y);
      ctx.stroke();
      text(ctx, formatAxis(t, symbol), L.gutter - 4, y, 8, P.dim, 'right');
    }
    ctx.strokeStyle = P.zero;
    ctx.beginPath();
    ctx.moveTo(L.gutter, scale.zeroY);
    ctx.lineTo(gridRight, scale.zeroY);
    ctx.stroke();
    text(ctx, formatAxis(0, symbol), L.gutter - 4, scale.zeroY, 8, P.dim, 'right');

    // Gutter: name, ratio, formula.
    text(ctx, fit(ctx, section.label.toUpperCase(), L.gutter - L.pad - 8, 10, 800), L.pad, rect.y + 12, 10, accent, 'left', 800);
    text(ctx, `(${formatRatio(scale.ratio)}${section.ratio === undefined ? ' auto' : ''})`, L.pad, rect.y + 24, 9, P.dim, 'left', 600);
    section.ops.forEach((op, k) => {
      const refIndex = sections.findIndex((s) => s.id === op.section);
      const ref = sections[refIndex];
      if (!ref) return;
      // "= SALES", then "− OPEX": the first term needs no plus sign.
      const line = k === 0 ? `= ${op.op === 'subtract' ? '− ' : ''}${ref.label}` : `${op.op === 'subtract' ? '−' : '+'} ${ref.label}`;
      text(ctx, fit(ctx, line, L.gutter - L.pad - 6, 9, 700), L.pad, rect.y + 37 + k * 11, 9, sectionAccent(refIndex, theme), 'left', 700);
    });

    // Figures of the open period ease toward their value.
    const ease = (key: string, i: number, v: number | null): number | null => (v === null ? null : i === periods.length - 1 ? eased(`${data.nodeId}:${section.id}:${key}`, v, data.elapsedMs) : v);
    const segments = result.segments.map((s) => ({ key: s.key, values: s.values.map((v, i) => ease(s.key, i, v)) }));
    const total = result.total.map((_, i) => {
      let sum: number | null = null;
      for (const s of segments) if (s.values[i] !== null && s.values[i] !== undefined) sum = (sum ?? 0) + s.values[i]!;
      return sum;
    });

    ctx.save();
    ctx.beginPath();
    ctx.rect(L.gutter, rect.y, gridRight - L.gutter, rect.h);
    ctx.clip();
    if (stacked) {
      for (let i = first; i <= last; i++) {
        const bands = segments.flatMap((s) => (s.values[i] === null || s.values[i] === undefined ? [] : [{ color: s.key === 'ops' ? P.formulaBand : (portColor.get(s.key) ?? P.dim), value: s.values[i]! }]));
        drawColumn({ ctx, edge: P.bandEdge, x: columnX(i, cw), w: cw, scale, bands });
      }
    } else {
      drawLine(ctx, total, first, last, cw, scale, accent, section.curve, section.warnBelowZero);
    }
    // A set ratio can leave a figure off the top: mark where it was cut.
    if (section.ratio !== undefined) {
      ctx.fillStyle = DANGER;
      for (let i = first; i <= last; i++) {
        const v = stacked ? sectionExtent(total.slice(i, i + 1), segments.map((s) => ({ values: s.values.slice(i, i + 1) })), true).max : total[i];
        if (v !== null && v !== undefined && scale.clips(v)) {
          const x = columnX(i, cw) + cw / 2;
          ctx.beginPath();
          ctx.moveTo(x - 3, rect.y + 7);
          ctx.lineTo(x + 3, rect.y + 7);
          ctx.lineTo(x, rect.y + 2);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
    // Below zero: shade it and flag the period it first happens.
    if (section.warnBelowZero) {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.26)';
      for (let i = first; i <= last; i++) {
        const v = total[i];
        if (v !== null && v !== undefined && v < 0) ctx.fillRect(columnX(i, cw), scale.zeroY, cw, Math.max(1, scale.yOf(v) - scale.zeroY));
      }
      const crossing = total.findIndex((v, i) => v !== null && v <= 0 && total.slice(0, i).some((p) => p !== null && p > 0));
      if (crossing >= first && crossing <= last) {
        const x = columnX(crossing, cw) + cw / 2;
        ctx.strokeStyle = DANGER;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(x, rect.y);
        ctx.lineTo(x, rect.y + rect.h);
        ctx.stroke();
        ctx.setLineDash([]);
        text(ctx, '≤ 0', Math.min(x + 4, gridRight - 24), rect.y + 9, 9, DANGER, 'left', 800);
      }
    }
    ctx.restore();
  });

  // Relation links, in the gutter's left margin: from what is used to where.
  let lane = 0;
  sections.forEach((section, index) => {
    for (const op of section.ops) {
      const refIndex = sections.findIndex((s) => s.id === op.section);
      if (refIndex < 0) continue;
      const from = rects[refIndex]!;
      const to = rects[index]!;
      const x = 3 + (lane++ % 3) * 2.5;
      const y1 = from.y + from.h / 2;
      const y2 = to.y + to.h / 2;
      ctx.strokeStyle = sectionAccent(refIndex, theme);
      ctx.fillStyle = sectionAccent(refIndex, theme);
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y1);
      ctx.lineTo(x, y2);
      ctx.stroke();
      const dir = y2 > y1 ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(x - 3, y2 - dir * 5);
      ctx.lineTo(x + 3, y2 - dir * 5);
      ctx.lineTo(x, y2);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  });

  // Event flags across every section.
  for (const marker of data.markers) {
    const i = periods.findIndex((p) => marker.day >= p.from && marker.day <= p.to);
    if (i < 0 || i < first - 1 || i > last + 1) continue;
    const x = columnX(i, cw) + cw / 2;
    ctx.strokeStyle = marker.color;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(x, L.header - 4);
    ctx.lineTo(x, bottom);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = marker.color;
    ctx.beginPath();
    ctx.moveTo(x, L.header - 12);
    ctx.lineTo(x + 5, L.header - 8);
    ctx.lineTo(x, L.header - 4);
    ctx.closePath();
    ctx.fill();
    text(ctx, fit(ctx, marker.label, 90, 9, 700), x + 8, L.header - 8, 9, marker.color, 'left', 700);
  }

  // Period labels along the bottom, thinned to what fits.
  const every = Math.max(1, Math.ceil(46 / cw));
  for (let i = Math.max(first, 0); i <= last; i++) {
    if (i % every !== 0) continue;
    const p = periods[i]!;
    text(ctx, i === 0 ? `Day ${p.from}` : String(p.from), columnX(i, cw) + cw / 2, bottom + 12, 9, P.dim, 'center');
  }
  if (periods.length === 0) text(ctx, 'Press Play to record', L.gutter + 14, rects[0] ? rects[0].y + rects[0].h / 2 : 40, 11, P.dim, 'left', 600);
  if (sections.length > 0 && sections.every((s) => s.ports.length === 0 && s.ops.length === 0)) text(ctx, 'Choose ports for a section', L.gutter + 14, rects[0]!.y + rects[0]!.h / 2 + 14, 10, P.dim, 'left', 600);
  ctx.restore();
}

/** A section drawn as one line over the visible columns: smooth through the
 * period centers, or stepped level across each period. A gap breaks it. */
function drawLine(
  ctx: CanvasRenderingContext2D,
  total: readonly (number | null)[],
  first: number,
  last: number,
  cw: number,
  scale: SectionScale,
  color: string,
  curve: 'smooth' | 'step',
  warn: boolean,
): void {
  const from = Math.max(0, first - 1);
  const to = Math.min(total.length - 1, last + 1);
  const runs: { i: number; v: number }[][] = [];
  for (let i = from; i <= to; i++) {
    const v = total[i];
    if (v === null || v === undefined) {
      runs.push([]);
      continue;
    }
    if (runs.length === 0) runs.push([]);
    runs[runs.length - 1]!.push({ i, v });
  }
  ctx.lineJoin = 'round';
  for (const run of runs) {
    if (run.length === 0) continue;
    const trace = (): void => {
      ctx.beginPath();
      run.forEach((p, k) => {
        const x = columnX(p.i, cw) + cw / 2;
        const y = scale.yOf(p.v);
        if (curve === 'step') {
          const left = columnX(p.i, cw);
          if (k === 0) ctx.moveTo(left, y);
          else ctx.lineTo(left, y);
          ctx.lineTo(left + cw, y);
        } else if (k === 0) ctx.moveTo(x, y);
        else {
          const before = run[k - 1]!;
          const bx = columnX(before.i, cw) + cw / 2;
          const mid = (bx + x) / 2;
          ctx.bezierCurveTo(mid, scale.yOf(before.v), mid, y, x, y);
        }
      });
    };
    if (run.length > 1) {
      const startX = curve === 'step' ? columnX(run[0]!.i, cw) : columnX(run[0]!.i, cw) + cw / 2;
      const endX = curve === 'step' ? columnX(run[run.length - 1]!.i, cw) + cw : columnX(run[run.length - 1]!.i, cw) + cw / 2;
      trace();
      ctx.lineTo(endX, scale.zeroY);
      ctx.lineTo(startX, scale.zeroY);
      ctx.closePath();
      ctx.globalAlpha = 0.16;
      ctx.fillStyle = color;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    trace();
    ctx.strokeStyle = warn && run.some((p) => p.v < 0) ? '#fca5a5' : color;
    ctx.lineWidth = 2;
    ctx.stroke();
    const end = run[run.length - 1]!;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(columnX(end.i, cw) + (curve === 'step' ? cw : cw / 2), scale.yOf(end.v), 2.6, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** The wiring dots of a graph with numbered ports, and the + / − button that
 * folds them. Drawn in screen space; `toScreen` maps a board point. A dot is
 * filled in its port's color once a wire is plugged in, and a ring until then. */
export function drawPortDots(
  ctx: CanvasRenderingContext2D,
  dots: { points: readonly Point[]; open: boolean; toggle: Point },
  ports: readonly GraphPort[],
  liveEdgeIds: ReadonlySet<string>,
  toScreen: (p: Point) => Point,
  zoom: number,
): void {
  ctx.save();
  if (dots.open) {
    const r = Math.max(2.5, 4.5 * zoom);
    dots.points.forEach((p, k) => {
      const port = ports[k];
      if (!port) return;
      const s = toScreen(p);
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
      ctx.fillStyle = port.edgeId && liveEdgeIds.has(port.edgeId) ? port.color : '#0b1220';
      ctx.fill();
      ctx.lineWidth = Math.max(1.2, 1.6 * zoom);
      ctx.strokeStyle = port.color;
      ctx.stroke();
    });
  }
  const t = toScreen(dots.toggle);
  const tr = Math.max(5, 7.5 * zoom);
  ctx.beginPath();
  ctx.arc(t.x, t.y, tr, 0, Math.PI * 2);
  ctx.fillStyle = '#0f172a';
  ctx.fill();
  ctx.lineWidth = Math.max(1, 1.4 * zoom);
  ctx.strokeStyle = '#94a3b8';
  ctx.stroke();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = Math.max(1.2, 1.6 * zoom);
  ctx.beginPath();
  ctx.moveTo(t.x - tr * 0.5, t.y);
  ctx.lineTo(t.x + tr * 0.5, t.y);
  if (!dots.open) {
    ctx.moveTo(t.x, t.y - tr * 0.5);
    ctx.lineTo(t.x, t.y + tr * 0.5);
  }
  ctx.stroke();
  ctx.restore();
}

/** The drag grips of a selected graph: a pill on each section's lower edge
 * (its height) and a double arrow on the period-label row (the column width).
 * `topLeft` is the card's top-left on screen. */
export function drawSectionGrips(ctx: CanvasRenderingContext2D, sections: readonly { id: string; height: number }[], topLeft: Point, zoom: number, theme: CardTheme = 'dark'): void {
  const L = SECTION_LAYOUT;
  const P = PALETTES[theme];
  const rects = sectionRects(sections);
  ctx.save();
  ctx.fillStyle = P.dim;
  rects.forEach((r) => {
    const cx = topLeft.x + (L.gutter / 2) * zoom;
    const cy = topLeft.y + (r.y + r.h + L.gap / 2) * zoom;
    const half = Math.max(8, 14 * zoom);
    const thick = Math.max(2.5, 3.5 * zoom);
    ctx.beginPath();
    ctx.roundRect(cx - half, cy - thick / 2, half * 2, thick, thick / 2);
    ctx.fill();
  });
  const last = rects[rects.length - 1];
  if (last) {
    const cx = topLeft.x + (L.gutter / 2) * zoom;
    const cy = topLeft.y + (last.y + last.h + L.gap + L.axis / 2) * zoom;
    const half = Math.max(8, 14 * zoom);
    const head = Math.max(3, 4 * zoom);
    ctx.strokeStyle = P.dim;
    ctx.lineWidth = Math.max(1.2, 1.6 * zoom);
    ctx.beginPath();
    ctx.moveTo(cx - half, cy);
    ctx.lineTo(cx + half, cy);
    ctx.moveTo(cx - half + head, cy - head);
    ctx.lineTo(cx - half, cy);
    ctx.lineTo(cx - half + head, cy + head);
    ctx.moveTo(cx + half - head, cy - head);
    ctx.lineTo(cx + half, cy);
    ctx.lineTo(cx + half - head, cy + head);
    ctx.stroke();
  }
  ctx.restore();
}
