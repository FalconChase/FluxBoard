/**
 * Ties a Multi-Section Graph node to its card: what size it is right now (it
 * grows a column for every period recorded) and the figures to draw. Pure; the
 * drawing itself is sectionsSkin.ts.
 */
import { progressHistory } from '../core/nodes/progress';
import { marketCardRect, type CardRect } from './marketSkin';
import {
  cardThemeOf,
  columnWidthOf,
  computeSections,
  graphMarkersOf,
  graphPortsOf,
  graphSectionsOf,
  legendEntries,
  axisCaptionOf,
  axisOf,
  freezeColumnOf,
  scaleModeOf,
  scaleRatioOf,
  frozenOf,
  periodLabel,
  viewUntilOf,
  portsModeOf,
  portsOpenOf,
  showPlayheadOf,
  periodOf,
  sectionsModeOf,
  windowPeriodsOf,
} from '../core/nodes/progressSections';
import type { RuntimeState } from '../core/NodeRuntimeState';
import type { NodeDef } from '../core/types';
import type { Point } from '../floor/bezier';
import type { SectionsCardData } from './sectionsSkin';
import type { GraphMarker, GraphSection, ProjectAxis } from '../core/nodes/progressSections';
import { SECTION_LAYOUT, playheadX, sectionsCardSize } from './sectionsLayout';

/** The node's config with its card's size filled in, for a graph in sections
 * mode; any other config comes back as it is. */
export function sectionsCardConfig(node: NodeDef, state: RuntimeState, projectPeriod = 1): Record<string, unknown> {
  if (!sectionsModeOf(node.config)) return node.config;
  const axis = axisOf(node.config, progressHistory(state), projectPeriod);
  const sections = graphSectionsOf(node.config);
  const size = sectionsCardSize(sections, columnWidthOf(node.config), axis.periods.length, legendEntries(sections, graphPortsOf(node.config)).length > 0);
  return { ...node.config, cardWidth: size.w, cardHeight: size.h, cardUnbounded: true };
}

/** Index of the last period when its final day has not been reached yet. */
export function openPeriodOf(axis: { periods: readonly { to: number }[] }, history: { days: readonly number[] }): number | undefined {
  const day = history.days[history.days.length - 1];
  const i = axis.periods.length - 1;
  return day !== undefined && i >= 0 && day < axis.periods[i]!.to ? i : undefined;
}

/** The "now" playhead: how far along the card it is (card units from its left)
 * and the last day recorded. Undefined before anything is recorded. */
export function playheadOf(node: NodeDef, state: RuntimeState, projectPeriod = 1): { x: number; day: number } | undefined {
  if (!sectionsModeOf(node.config) || viewUntilOf(node.config) > 0) return undefined;
  const history = progressHistory(state);
  const day = history.days[history.days.length - 1];
  const axis = axisOf(node.config, history, projectPeriod);
  const x = day === undefined ? undefined : playheadX(axis.periods, day, columnWidthOf(node.config));
  return x === undefined || day === undefined ? undefined : { x, day };
}

/** A red flag on each day a section stopped the simulation (while that day is on the card). */
function stopFlags(state: RuntimeState, sections: readonly GraphSection[], axis: { periods: readonly { from: number; to: number }[] }): GraphMarker[] {
  const stops = ((state.stops as { day: number; label: string; section: string }[] | undefined) ?? []).filter((s) => limitedIds(sections).has(s.section));
  const last = axis.periods[axis.periods.length - 1]?.to ?? 0;
  const first = axis.periods[0]?.from ?? 1;
  return stops.filter((s) => s.day >= first && s.day <= last).map((s) => ({ day: s.day, label: `${s.label} hit its limit`, color: '#ef4444' }));
}

/** The sections that still have a limit set: hits recorded for one whose limit was removed no longer count. */
const limitedIds = (sections: readonly GraphSection[]): Set<string> => new Set(sections.filter((s) => s.stopAt !== undefined).map((s) => s.id));

/** Everything drawSectionsCard needs, from the node and its runtime state. */
export function sectionsCardData(node: NodeDef, state: RuntimeState, symbol: string, elapsedMs: number, projectPeriod = 1, projectAxis: ProjectAxis = {}): SectionsCardData {
  const ports = graphPortsOf(node.config);
  const sections = graphSectionsOf(node.config, ports);
  const history = progressHistory(state);
  const axis = axisOf(node.config, history, projectPeriod);
  return {
    nodeId: node.id,
    title: typeof node.config.title === 'string' && node.config.title.trim() ? node.config.title.trim() : 'Progress',
    sections,
    ports,
    results: computeSections(sections, ports, history, axis, Object.fromEntries(Object.entries(frozenOf(state.stops)).filter(([id]) => limitedIds(sections).has(id)))),
    axis,
    columnWidth: columnWidthOf(node.config),
    markers: [...graphMarkersOf(node.config), ...stopFlags(state, sections, axis)],
    labels: axis.periods.map((p) => periodLabel(node.config, p.from, axis.period, projectAxis)),
    caption: axisCaptionOf(node.config, projectAxis),
    scale: { mode: scaleModeOf(node.config), ratio: scaleRatioOf(node.config) },
    symbol,
    elapsedMs,
    theme: cardThemeOf(node.config),
    freezeColumn: freezeColumnOf(node.config),
    ...(openPeriodOf(axis, history) === undefined ? {} : { openPeriod: openPeriodOf(axis, history) }),
    ...(showPlayheadOf(node.config) ? { playhead: playheadOf(node, state, projectPeriod) } : {}),
  };
}

/** Where a graph's numbered-port wiring dots sit. */
export interface PortDots {
  /** The card's rectangle on the board. */
  rect: CardRect;
  /** One dot per port, on the card's left edge; all on `toggle` when folded. */
  points: Point[];
  open: boolean;
  /** The + / − button that folds the dots away. */
  toggle: Point;
}

/** The dots of a graph with numbered ports, or undefined for any other node.
 * They depend only on the card's top-left and height, never on its width. */
export function portDotsOf(node: NodeDef, center: Point): PortDots | undefined {
  if (node.kind !== 'progress' || !portsModeOf(node.config)) return undefined;
  const rect = marketCardRect(center, sectionsCardConfig(node, {}));
  const open = portsOpenOf(node.config);
  const toggle = { x: rect.x, y: rect.y + 15 };
  const count = graphPortsOf(node.config).length;
  const first = rect.y + SECTION_LAYOUT.header + 10;
  const step = Math.min(18, Math.max(9, (rect.h - SECTION_LAYOUT.header - 22) / Math.max(1, count)));
  const points = Array.from({ length: count }, (_, k) => (open ? { x: rect.x, y: first + k * step } : toggle));
  return { rect, points, open, toggle };
}
