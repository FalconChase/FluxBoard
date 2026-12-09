/**
 * Ties a Multi-Section Graph node to its card: what size it is right now (it
 * grows a column for every period recorded) and the figures to draw. Pure; the
 * drawing itself is sectionsSkin.ts.
 */
import { progressHistory } from '../core/nodes/progress';
import {
  cardThemeOf,
  columnWidthOf,
  computeSections,
  graphMarkersOf,
  graphPortsOf,
  graphSectionsOf,
  periodAxis,
  periodOf,
  sectionsModeOf,
  windowPeriodsOf,
} from '../core/nodes/progressSections';
import type { RuntimeState } from '../core/NodeRuntimeState';
import type { NodeDef } from '../core/types';
import type { SectionsCardData } from './sectionsSkin';
import { sectionsCardSize } from './sectionsLayout';

/** The node's config with its card's size filled in, for a graph in sections
 * mode; any other config comes back as it is. */
export function sectionsCardConfig(node: NodeDef, state: RuntimeState, projectPeriod = 1): Record<string, unknown> {
  if (!sectionsModeOf(node.config)) return node.config;
  const axis = periodAxis(progressHistory(state), periodOf(node.config, projectPeriod), windowPeriodsOf(node.config));
  const size = sectionsCardSize(graphSectionsOf(node.config), columnWidthOf(node.config), axis.periods.length);
  return { ...node.config, cardWidth: size.w, cardHeight: size.h, cardUnbounded: true };
}

/** Everything drawSectionsCard needs, from the node and its runtime state. */
export function sectionsCardData(node: NodeDef, state: RuntimeState, symbol: string, elapsedMs: number, projectPeriod = 1): SectionsCardData {
  const ports = graphPortsOf(node.config);
  const sections = graphSectionsOf(node.config, ports);
  const history = progressHistory(state);
  const axis = periodAxis(history, periodOf(node.config, projectPeriod), windowPeriodsOf(node.config));
  return {
    nodeId: node.id,
    title: typeof node.config.title === 'string' && node.config.title.trim() ? node.config.title.trim() : 'Progress',
    sections,
    ports,
    results: computeSections(sections, ports, history, axis),
    axis,
    columnWidth: columnWidthOf(node.config),
    markers: graphMarkersOf(node.config),
    symbol,
    elapsedMs,
    theme: cardThemeOf(node.config),
  };
}
