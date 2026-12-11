import type { EdgeDef, NodeId } from '../types';
import type { ProgressHistory } from './progress';

/**
 * Multi-Section Graph, pure logic (no drawing, no UI): numbered ports, the
 * shared period, and sections whose figures can be formulas over other
 * sections. It extends the Progress node and is OPT-IN: a graph whose config
 * has no `ports` array keeps the original three-slot behaviour untouched.
 *
 *  - A PORT is one numbered reading slot (Port 1..N). It is bound to a signal
 *    (observer) edge, so it reads the source node live and, like every
 *    observer link, never takes anything from it. Its `metric` says which
 *    figure the chart wants: the closing value, what came in, what went out,
 *    or in minus out.
 *  - The PERIOD is the number of days one grid column covers. One period per
 *    card, shared by every section, counted from Day 1 so the boundaries
 *    always match the simulation calendar.
 *  - A SECTION is one band of the card on the shared time grid. It listens to
 *    some ports and may add or subtract other sections' totals. Sections are
 *    derived from the recorded history when asked for, never recorded, so
 *    editing a formula redraws the whole past.
 */

export const MAX_PORTS = 24;
export const MAX_SECTIONS = 8;
export const PERIOD_CHOICES = [1, 7, 30, 90, 365] as const;
export const MAX_PERIOD = 365;
/** A section's drawn height in world units, adjustable per section. */
export const SECTION_HEIGHT = { min: 40, max: 600, default: 96 } as const;
/** World units one period (one grid column) is wide, the same for every section. */
export const COLUMN_WIDTH = { min: 8, max: 200, default: 28 } as const;
export const MAX_MARKERS = 12;

export const PORT_METRICS = ['value', 'inflow', 'outflow', 'net'] as const;
export type PortMetric = (typeof PORT_METRICS)[number];

/** Yellow, coral, indigo, green, lavender: cycled for ports given no color. */
export const DEFAULT_PORT_COLORS = ['#fef08a', '#f87171', '#6366f1', '#4ade80', '#a5b4fc', '#fde68a'] as const;

export interface GraphPort {
  /** Stable, so deleting Port 2 does not renumber what other ports point at. */
  id: string;
  label?: string;
  color: string;
  metric: PortMetric;
  /** The signal edge plugged into this port; its source is what is read. */
  edgeId?: string;
  /** When that wire comes from a Collector: the node whose reading this port
   * takes. Without it, the nth port off a collector takes its nth strand. */
  via?: string;
}

/** line: one figure per period; stacked: coloured bands per period in columns;
 * area: the same bands as layers joined across periods (a stacked area). */
export type SectionMode = 'line' | 'stacked' | 'area';

/** How a section's figures are drawn: flat, as stacks of coins, as liquid in a
 * glass cylinder per period, or as neon light. */
export const SECTION_LOOKS = ['plain', 'coins', 'liquid', 'glow'] as const;
export type SectionLook = (typeof SECTION_LOOKS)[number];
export type SectionCurve = 'smooth' | 'step' | 'straight';

export interface SectionOp {
  op: 'add' | 'subtract';
  /** The other section whose total is added or taken away. */
  section: string;
}

export interface GraphSection {
  id: string;
  label: string;
  /** The "1:50" of the section: money units per unit of drawn height. Absent =
   * automatic, fitted to the section's figures so nothing runs off the top. */
  ratio?: number;
  mode: SectionMode;
  curve: SectionCurve;
  look: SectionLook;
  /** Drawn height in world units. */
  height: number;
  /** Ids of the ports it listens to. */
  ports: string[];
  ops: SectionOp[];
  /** Show the running total of its per-period figures (a balance built from
   * flows), instead of the figure of each period on its own. */
  accumulate: boolean;
  /** Shade what falls below zero and flag the period it first does (cash
   * running out). On by default for a running total. */
  warnBelowZero: boolean;
  /** When the section's figure first falls to this (after having been above
   * it) the section flatlines from then on; the simulation carries on.
   * Absent = no limit. */
  stopAt?: number;
}

/** A labeled flag on the shared grid at a calendar day ("Capital injected"). */
export interface GraphMarker {
  day: number;
  label: string;
  color: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, otherwise: string): string => (typeof v === 'string' && v.trim() ? v : otherwise);
const round = (v: number): number => Math.round(v * 100) / 100;

// ---- Ports -----------------------------------------------------------------

/** A graph is in ports mode once its config carries a `ports` list. */
export const portsModeOf = (config: Record<string, unknown>): boolean => Array.isArray(config.ports);

/** The ports as stored, tidied: unknown shapes and repeated ids dropped. */
export function graphPortsOf(config: Record<string, unknown>): GraphPort[] {
  if (!Array.isArray(config.ports)) return [];
  const seen = new Set<string>();
  const out: GraphPort[] = [];
  for (const raw of config.ports) {
    if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id || seen.has(raw.id)) continue;
    if (out.length >= MAX_PORTS) break;
    seen.add(raw.id);
    const index = out.length;
    out.push({
      id: raw.id,
      ...(typeof raw.label === 'string' && raw.label.trim() ? { label: raw.label } : {}),
      color: text(raw.color, DEFAULT_PORT_COLORS[index % DEFAULT_PORT_COLORS.length]!),
      metric: PORT_METRICS.find((m) => m === raw.metric) ?? 'value',
      ...(typeof raw.edgeId === 'string' && raw.edgeId ? { edgeId: raw.edgeId } : {}),
      ...(typeof raw.via === 'string' && raw.via ? { via: raw.via } : {}),
    });
  }
  return out;
}

/** "Port 3", or the name typed for it. */
export const portLabel = (port: GraphPort, index: number): string => port.label?.trim() || `Port ${index + 1}`;

/** What the key under the card names: every port that is a band or a layer of
 * a stacked or area section, once, in the order they are first used. */
export function legendEntries(sections: readonly GraphSection[], ports: readonly GraphPort[]): { id: string; label: string; color: string }[] {
  const seen = new Set<string>();
  const out: { id: string; label: string; color: string }[] = [];
  for (const section of sections) {
    if (section.mode === 'line') continue;
    for (const id of section.ports) {
      const index = ports.findIndex((p) => p.id === id);
      const port = ports[index];
      if (!port || seen.has(id)) continue;
      seen.add(id);
      out.push({ id, label: portLabel(port, index), color: port.color });
    }
  }
  return out;
}

/** The list with one more port, or null when it is full. */
export function withNewPort(ports: GraphPort[]): GraphPort[] | null {
  if (ports.length >= MAX_PORTS) return null;
  const used = new Set(ports.map((p) => p.id));
  let n = 1;
  while (used.has(`p${n}`)) n++;
  return [...ports, { id: `p${n}`, color: DEFAULT_PORT_COLORS[ports.length % DEFAULT_PORT_COLORS.length]!, metric: 'value' }];
}

/** Whether the port list is unfolded (on the board and in the panel). */
export const portsOpenOf = (config: Record<string, unknown>): boolean => config.portsOpen !== false;

/** Plugs a new wire into the first port with no live wire (or into `preferIndex`, the port whose dot it was dropped on), or into a new port
 * when every one is taken. `liveEdgeIds` are the observer wires now into the
 * graph, so a port whose wire was deleted counts as free. The list comes back
 * unchanged when the wire already has a port or there is no room. */
export function bindEdgeToPort(ports: GraphPort[], edgeId: string, liveEdgeIds: ReadonlySet<string>, preferIndex?: number): GraphPort[] {
  if (ports.some((p) => p.edgeId === edgeId)) return ports;
  const isFree = (p: GraphPort): boolean => !p.edgeId || !liveEdgeIds.has(p.edgeId);
  // A wire dropped on one port's dot plugs into that port, when it is free.
  const aimed = preferIndex === undefined ? undefined : ports[preferIndex];
  const free = aimed && isFree(aimed) ? aimed : ports.find(isFree);
  if (free) return ports.map((p) => (p === free ? { ...p, edgeId } : p));
  const grown = withNewPort(ports);
  return grown ? grown.map((p, i) => (i === grown.length - 1 ? { ...p, edgeId } : p)) : ports;
}

/** The config patch that deletes a port and takes it out of every section. */
export function withoutPort(config: Record<string, unknown>, portId: string): Record<string, unknown> {
  const patch: Record<string, unknown> = { ports: graphPortsOf(config).filter((p) => p.id !== portId) };
  if (Array.isArray(config.sections)) {
    patch.sections = config.sections.map((s) => (isRecord(s) && Array.isArray(s.ports) ? { ...s, ports: s.ports.filter((p) => p !== portId) } : s));
  }
  return patch;
}

/** The source node a port reads: the origin of its live signal edge. */
export function portSourceId(port: GraphPort, inputEdges: EdgeDef[]): NodeId | undefined {
  if (!port.edgeId) return undefined;
  return inputEdges.find((e) => e.id === port.edgeId && e.active && e.edgeKind === 'signal')?.source;
}

/** A graph with no `ports` yet, upgraded: one port per observer link it
 * already has, keeping the colors and names set for them. Additive: every
 * existing key stays, so the result still reads as the old graph. */
export function migrateToPorts(config: Record<string, unknown>, inputEdges: EdgeDef[], maxLegacy = 3): Record<string, unknown> {
  if (portsModeOf(config)) return config;
  const styles = isRecord(config.seriesStyles) ? config.seriesStyles : {};
  const links = inputEdges.filter((e) => e.active && e.edgeKind === 'signal').slice(0, maxLegacy);
  const ports: GraphPort[] = links.map((edge, i) => {
    const style = isRecord(styles[edge.source]) ? (styles[edge.source] as Record<string, unknown>) : {};
    return {
      id: `p${i + 1}`,
      ...(typeof style.label === 'string' && style.label.trim() ? { label: style.label } : {}),
      color: text(style.color, DEFAULT_PORT_COLORS[i % DEFAULT_PORT_COLORS.length]!),
      metric: 'value' as const,
      edgeId: edge.id,
    };
  });
  return { ...config, ports };
}

// ---- Sections --------------------------------------------------------------

/** Would `from` using `to` in a formula make a loop? True when `to` is `from`
 * or already uses it, directly or through other sections. */
export function wouldCreateCycle(sections: readonly GraphSection[], from: string, to: string): boolean {
  if (from === to) return true;
  const byId = new Map(sections.map((s) => [s.id, s]));
  const seen = new Set<string>();
  const stack = [to];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (id === from) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const op of byId.get(id)?.ops ?? []) stack.push(op.section);
  }
  return false;
}

/** The sections as stored, tidied. Ports that do not exist and formulas that
 * point nowhere, at themselves or in a circle are dropped, so whatever is
 * saved can always be drawn. */
export function graphSectionsOf(config: Record<string, unknown>, ports: readonly GraphPort[] = graphPortsOf(config)): GraphSection[] {
  if (!Array.isArray(config.sections)) return [];
  const portIds = new Set(ports.map((p) => p.id));
  const seen = new Set<string>();
  const out: GraphSection[] = [];
  const rawOps = new Map<string, unknown>();
  for (const raw of config.sections) {
    if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id || seen.has(raw.id)) continue;
    if (out.length >= MAX_SECTIONS) break;
    seen.add(raw.id);
    rawOps.set(raw.id, raw.ops);
    const height = typeof raw.height === 'number' && Number.isFinite(raw.height) ? raw.height : SECTION_HEIGHT.default;
    out.push({
      id: raw.id,
      label: text(raw.label, 'Section'),
      ...(typeof raw.ratio === 'number' && Number.isFinite(raw.ratio) && raw.ratio > 0 ? { ratio: raw.ratio } : {}),
      mode: raw.mode === 'stacked' ? 'stacked' : raw.mode === 'area' ? 'area' : 'line',
      curve: raw.curve === 'step' ? 'step' : raw.curve === 'straight' ? 'straight' : 'smooth',
      look: SECTION_LOOKS.find((l) => l === raw.look) ?? 'plain',
      height: Math.min(SECTION_HEIGHT.max, Math.max(SECTION_HEIGHT.min, height)),
      ports: Array.isArray(raw.ports) ? [...new Set(raw.ports.filter((p): p is string => typeof p === 'string' && portIds.has(p)))] : [],
      ops: [],
      accumulate: raw.accumulate === true,
      warnBelowZero: typeof raw.warnBelowZero === 'boolean' ? raw.warnBelowZero : raw.accumulate === true,
      ...(typeof raw.stopAt === 'number' && Number.isFinite(raw.stopAt) ? { stopAt: raw.stopAt } : {}),
    });
  }
  // Formulas last, once every section exists, in order, so a loop is cut at
  // the formula that would have closed it.
  for (const section of out) {
    const raw = rawOps.get(section.id);
    if (!Array.isArray(raw)) continue;
    for (const o of raw) {
      if (!isRecord(o) || typeof o.section !== 'string' || !seen.has(o.section)) continue;
      if (o.op !== 'add' && o.op !== 'subtract') continue;
      if (section.ops.some((x) => x.section === o.section) || wouldCreateCycle(out, section.id, o.section)) continue;
      section.ops.push({ op: o.op, section: o.section });
    }
  }
  return out;
}

/** The list with one more section (empty, to be given ports), or null when full. */
export function withNewSection(sections: GraphSection[]): GraphSection[] | null {
  if (sections.length >= MAX_SECTIONS) return null;
  const used = new Set(sections.map((s) => s.id));
  let n = 1;
  while (used.has(`s${n}`)) n++;
  return [...sections, { id: `s${n}`, label: `Section ${sections.length + 1}`, mode: 'line', curve: 'smooth', look: 'plain', height: SECTION_HEIGHT.default, ports: [], ops: [], accumulate: false, warnBelowZero: false }];
}

/** Sections mode: the graph draws its card as stacked sections on one grid. */
export const sectionsModeOf = (config: Record<string, unknown>): boolean => portsModeOf(config) && graphSectionsOf(config).length > 0;

// ---- Scale -------------------------------------------------------------------

export const SCALE_MODES = ['own', 'shared', 'fixed'] as const;
export type ScaleMode = (typeof SCALE_MODES)[number];

/** How the sections are scaled: each fitted on its own (default), one shared
 * ratio fitted to the biggest section, or one fixed ratio for all. */
export const scaleModeOf = (config: Record<string, unknown>): ScaleMode => SCALE_MODES.find((m) => m === config.scaleMode) ?? 'own';

/** The fixed ratio (money units per unit of height) when the scale is fixed; 1 = "1:1". */
export const scaleRatioOf = (config: Record<string, unknown>): number =>
  typeof config.scaleRatio === 'number' && Number.isFinite(config.scaleRatio) && config.scaleRatio > 0 ? config.scaleRatio : 1;

/** Looking back: the card shows the record only up to this day (0 = up to now). */
export const viewUntilOf = (config: Record<string, unknown>): number =>
  typeof config.viewUntil === 'number' && Number.isFinite(config.viewUntil) && config.viewUntil >= 1 ? Math.round(config.viewUntil) : 0;

// ---- Axis labels -------------------------------------------------------------

export const AXIS_UNITS = ['day', 'week', 'month', 'year', 'date'] as const;
export type AxisUnit = (typeof AXIS_UNITS)[number];

/** The project-wide axis default (View tab): what graphs that follow the project label their columns with. */
export interface ProjectAxis {
  unit?: AxisUnit;
  startDate?: string;
}

/** A graph's own choice, or the project's when the graph follows it (the default). */
export const axisUnitOf = (config: Record<string, unknown>, project: ProjectAxis = {}): AxisUnit =>
  AXIS_UNITS.find((u) => u === config.axisUnit) ?? AXIS_UNITS.find((u) => u === project.unit) ?? 'day';

/** The calendar day Day 1 falls on, for date labels (default 1 January 2026). */
export function startDateOf(config: Record<string, unknown>, project: ProjectAxis = {}): Date {
  const own = typeof config.startDate === 'string' ? config.startDate : project.startDate;
  const m = typeof own === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(own) : null;
  const d = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
  return d && !Number.isNaN(d.getTime()) ? d : new Date(Date.UTC(2026, 0, 1));
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The label under a column that starts on day `from` and spans `period` days.
 * Days count from 1; weeks are 7 days, months 30, years 365; dates count from the start date. */
export function periodLabel(config: Record<string, unknown>, from: number, period: number, project: ProjectAxis = {}): string {
  switch (axisUnitOf(config, project)) {
    case 'week':
      return `W${Math.floor((from - 1) / 7) + 1}`;
    case 'month':
      return `M${Math.floor((from - 1) / 30) + 1}`;
    case 'year':
      return `Y${Math.floor((from - 1) / 365) + 1}`;
    case 'date': {
      const d = new Date(startDateOf(config, project).getTime() + (from - 1) * 86_400_000);
      const year = d.getUTCFullYear();
      if (period >= 365) return String(year);
      if (period >= 28) return `${MONTH_NAMES[d.getUTCMonth()]} ${year}`;
      return `${d.getUTCDate()} ${MONTH_NAMES[d.getUTCMonth()]} ${year}`;
    }
    default:
      return String(from);
  }
}

/** The caption at the start of the axis row. */
export const axisCaptionOf = (config: Record<string, unknown>, project: ProjectAxis = {}): string => ({ day: 'Day', week: 'Week', month: 'Month', year: 'Year', date: 'Date' })[axisUnitOf(config, project)];

/** The "now" playhead on the card; hidden unless switched on. */
export const showPlayheadOf = (config: Record<string, unknown>): boolean => config.showPlayhead === true;

/** The card's look: the dark glow card, or a plain white one. */
export const cardThemeOf = (config: Record<string, unknown>): 'dark' | 'light' => (config.cardTheme === 'light' ? 'light' : 'dark');

/** World units one period is wide. */
export const columnWidthOf = (config: Record<string, unknown>): number =>
  typeof config.columnWidth === 'number' && Number.isFinite(config.columnWidth) ? Math.min(COLUMN_WIDTH.max, Math.max(COLUMN_WIDTH.min, config.columnWidth)) : COLUMN_WIDTH.default;

/** How many of the latest periods the card shows (0 = all of them). */
export const windowPeriodsOf = (config: Record<string, unknown>): number =>
  typeof config.windowPeriods === 'number' && Number.isFinite(config.windowPeriods) && config.windowPeriods >= 1 ? Math.round(config.windowPeriods) : 0;

/** The flags on the grid, in day order. */
export function graphMarkersOf(config: Record<string, unknown>): GraphMarker[] {
  if (!Array.isArray(config.markers)) return [];
  const out: GraphMarker[] = [];
  for (const m of config.markers) {
    if (!isRecord(m) || typeof m.day !== 'number' || !Number.isFinite(m.day) || m.day < 1) continue;
    if (out.length >= MAX_MARKERS) break;
    out.push({ day: Math.round(m.day), label: text(m.label, 'Event'), color: text(m.color, '#fbbf24') });
  }
  return out.sort((a, b) => a.day - b.day);
}

// ---- Period ----------------------------------------------------------------

const wholeDays = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= 1 ? Math.min(MAX_PERIOD, Math.round(v)) : undefined;

/** Days per grid column: the project's period, unless this card has been
 * told not to follow it. */
export function periodOf(config: Record<string, unknown>, projectPeriod = 1): number {
  const own = config.followProjectPeriod === false ? wholeDays(config.period) : undefined;
  return own ?? wholeDays(projectPeriod) ?? 1;
}

export interface AxisPeriod {
  /** First and last calendar day it covers. */
  from: number;
  to: number;
  /** Indices into `history.days` of the recorded days inside it. */
  first: number;
  last: number;
}

export interface PeriodAxis {
  period: number;
  periods: AxisPeriod[];
}

/** The shared time grid: the recorded days grouped into periods counted from
 * Day 1, the last `windowPeriods` of them (0 = all). The last period may still
 * be filling up. */
/** No more columns than this are drawn at once. */
export const MAX_COLUMNS = 100;

/** The period lengths, in days, a long record is merged into: week, month,
 * quarter, year and on. */
export const PERIOD_STEPS = [1, 7, 30, 90, 365, 730, 1825, 3650] as const;

/** Past the column limit the card merges into longer periods, unless switched off. */
export const autoPeriodOf = (config: Record<string, unknown>): boolean => config.autoPeriod !== false;

/** The first column (names, ratio, scale) stays in view while the camera pans. */
export const freezeColumnOf = (config: Record<string, unknown>): boolean => config.freezeColumn !== false;

/** The shortest period, from `base` up, that keeps the record from `firstDay`
 * to `lastDay` within `maxColumns` columns. */
export function fitPeriod(base: number, firstDay: number, lastDay: number, maxColumns = MAX_COLUMNS): number {
  const sizes = [base, ...PERIOD_STEPS.filter((s) => s > base)];
  const columns = (size: number): number => Math.floor((Math.max(1, lastDay) - 1) / size) - Math.floor((Math.max(1, firstDay) - 1) / size) + 1;
  return sizes.find((size) => columns(size) <= maxColumns) ?? sizes[sizes.length - 1]!;
}

/** The grid a graph draws: its chosen period, merged into longer ones past
 * the column limit (or cut to the latest columns when merging is off or a
 * window is set), never more than MAX_COLUMNS wide. */
export function axisOf(config: Record<string, unknown>, fullHistory: ProgressHistory, projectPeriod = 1): PeriodAxis {
  // Looking back: only the days up to the chosen one (a prefix, so indices still match the record).
  const until = viewUntilOf(config);
  const history = until > 0 ? { ...fullHistory, days: fullHistory.days.filter((d) => d <= until) } : fullHistory;
  const base = periodOf(config, projectPeriod);
  const window = windowPeriodsOf(config);
  if (window > 0) return periodAxis(history, base, Math.min(window, MAX_COLUMNS));
  if (autoPeriodOf(config)) return periodAxis(history, fitPeriod(base, history.days[0] ?? 1, history.days[history.days.length - 1] ?? 1), 0);
  return periodAxis(history, base, MAX_COLUMNS);
}

export function periodAxis(history: ProgressHistory, period: number, windowPeriods = 0): PeriodAxis {
  const size = Math.max(1, Math.round(period));
  const periods: AxisPeriod[] = [];
  history.days.forEach((day, i) => {
    const from = Math.floor((Math.max(1, day) - 1) / size) * size + 1;
    const open = periods[periods.length - 1];
    if (open && open.from === from) open.last = i;
    else periods.push({ from, to: from + size - 1, first: i, last: i });
  });
  return { period: size, periods: windowPeriods > 0 ? periods.slice(-windowPeriods) : periods };
}

/** One port's figure for each period of the axis: the closing value, the sum of
 * what came in or went out, or the two taken together. Null where it has no
 * figure (not linked yet). */
export function portPeriodValues(history: ProgressHistory, port: GraphPort, axis: PeriodAxis): (number | null)[] {
  const closing = (p: AxisPeriod): number | null => {
    const row = history.series[port.id];
    if (!row) return null;
    for (let i = p.last; i >= p.first; i--) if (row[i] !== null && row[i] !== undefined) return row[i]!;
    return null;
  };
  const sum = (row: number[] | undefined, p: AxisPeriod): number | null => {
    if (!row) return null;
    let total = 0;
    for (let i = p.first; i <= p.last; i++) total += row[i] ?? 0;
    return round(total);
  };
  return axis.periods.map((p) => {
    if (port.metric === 'value') return closing(p);
    const into = sum(history.inflow[port.id], p);
    const out = sum(history.outflow[port.id], p);
    if (port.metric === 'inflow') return into;
    if (port.metric === 'outflow') return out;
    return into === null && out === null ? null : round((into ?? 0) - (out ?? 0));
  });
}

// ---- Section math ------------------------------------------------------------

export interface SectionSegment {
  /** A port id, or `ops` for the result of the section's formulas. */
  key: string;
  values: (number | null)[];
}

export interface SectionResult {
  /** What a stacked section draws, one band each; a line section draws `total`. */
  segments: SectionSegment[];
  total: (number | null)[];
}

const OPS_KEY = 'ops';

const sumOf = (columns: (number | null)[][], length: number): (number | null)[] =>
  Array.from({ length }, (_, i) => {
    let total: number | null = null;
    for (const col of columns) if (col[i] !== null && col[i] !== undefined) total = (total ?? 0) + col[i]!;
    return total === null ? null : round(total);
  });

/** Running total; a gap keeps the balance reached so far instead of dropping. */
function running(values: (number | null)[]): (number | null)[] {
  let acc: number | null = null;
  return values.map((v) => {
    if (v !== null) acc = round((acc ?? 0) + v);
    return acc;
  });
}

/** Every section's figures over the axis. A section's own ports come first,
 * then each formula adds or takes away another section's total for the same
 * period. A reference that would loop (which a saved config never has) counts
 * as nothing. */
export function computeSections(
  sections: readonly GraphSection[],
  ports: readonly GraphPort[],
  history: ProgressHistory,
  axis: PeriodAxis,
  frozen: Readonly<Record<string, number>> = {},
): Record<string, SectionResult> {
  const byId = new Map(sections.map((s) => [s.id, s]));
  const portById = new Map(ports.map((p) => [p.id, p]));
  const done = new Map<string, SectionResult>();
  const visiting = new Set<string>();
  const length = axis.periods.length;

  const compute = (section: GraphSection): SectionResult => {
    const known = done.get(section.id);
    if (known) return known;
    visiting.add(section.id);
    const segments: SectionSegment[] = [];
    for (const id of section.ports) {
      const port = portById.get(id);
      if (port) segments.push({ key: id, values: portPeriodValues(history, port, axis) });
    }
    const signed: (number | null)[][] = [];
    for (const op of section.ops) {
      const other = byId.get(op.section);
      if (!other || visiting.has(other.id)) continue;
      const sign = op.op === 'subtract' ? -1 : 1;
      signed.push(compute(other).total.map((v) => (v === null ? null : sign * v)));
    }
    if (signed.length > 0) segments.push({ key: OPS_KEY, values: sumOf(signed, length) });
    const counted = section.accumulate ? segments.map((s) => ({ key: s.key, values: running(s.values) })) : segments;
    // A section that hit its limit stays where it was from that period on.
    const day = frozen[section.id];
    const at = day === undefined ? -1 : axis.periods.findIndex((p) => day >= p.from && day <= p.to);
    const shown = at < 0 ? counted : counted.map((s) => ({ key: s.key, values: s.values.map((v, i) => (i > at ? (s.values[at] ?? null) : v)) }));
    visiting.delete(section.id);
    const result: SectionResult = { segments: shown, total: sumOf(shown.map((s) => s.values), length) };
    done.set(section.id, result);
    return result;
  };

  const all: Record<string, SectionResult> = {};
  for (const section of sections) all[section.id] = compute(section);
  return all;
}

/** The day each section first hit its limit, from the graph's saved record of hits. */
export function frozenOf(stops: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!Array.isArray(stops)) return out;
  for (const s of stops) {
    if (isRecord(s) && typeof s.section === 'string' && typeof s.day === 'number' && out[s.section] === undefined) out[s.section] = s.day;
  }
  return out;
}

/** The sections that have just fallen to their limit, given which were above
 * it before (`armed`). A section only counts once it has been above its
 * limit, so one that starts at zero does not hit it on Day 1; one that has
 * already hit it (`frozen`) is not checked again. Returns the new armed set
 * and the ids that hit now. */
export function stopCheck(
  sections: readonly GraphSection[],
  ports: readonly GraphPort[],
  history: ProgressHistory,
  armed: Readonly<Record<string, boolean>>,
  frozen: Readonly<Record<string, number>> = {},
): { armed: Record<string, boolean>; hit: string[] } {
  const watched = sections.filter((s) => s.stopAt !== undefined && frozen[s.id] === undefined);
  const next: Record<string, boolean> = {};
  const hit: string[] = [];
  if (watched.length === 0 || history.days.length === 0) return { armed: next, hit };
  const results = computeSections(sections, ports, history, periodAxis(history, 1, 0));
  for (const section of watched) {
    const total = results[section.id]?.total ?? [];
    const now = total[total.length - 1];
    if (now === null || now === undefined) {
      next[section.id] = armed[section.id] === true;
      continue;
    }
    if (now > section.stopAt!) next[section.id] = true;
    else {
      next[section.id] = false;
      if (armed[section.id] === true) hit.push(section.id);
    }
  }
  return { armed: next, hit };
}

/** The config patch that sets one section's height, kept within its limits. */
export function withSectionHeight(config: Record<string, unknown>, sectionId: string, height: number): Record<string, unknown> {
  const h = Math.round(Math.min(SECTION_HEIGHT.max, Math.max(SECTION_HEIGHT.min, height)));
  const sections = Array.isArray(config.sections) ? config.sections.map((s) => (isRecord(s) && s.id === sectionId ? { ...s, height: h } : s)) : config.sections;
  return { sections };
}

/** The config patch that sets the shared column width, kept within its limits. */
export const withColumnWidth = (width: number): Record<string, unknown> => ({
  columnWidth: Math.round(Math.min(COLUMN_WIDTH.max, Math.max(COLUMN_WIDTH.min, width))),
});
