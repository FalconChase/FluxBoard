/**
 * Keeps the wires of numbered-port graphs on their port dots. A wire belongs
 * to the dot of the port that reads it, so when ports are added, removed,
 * reordered, folded, or the card changes height, the wires follow.
 */
import type { GraphModel } from '../core/GraphModel';
import { graphPortsOf, portsModeOf } from '../core/nodes/progressSections';
import type { EdgeId } from '../core/types';
import type { FloorLayout } from '../floor/floorLayout';
import { portDotsOf } from '../skin/sectionsCard';

/** Dot index of the first numbered-port dot (the octagon has 0-7). */
export const FIRST_PORT_DOT = 8;

/** What the last sync saw for each graph, so an unchanged one costs nothing. */
export type PortDotSignatures = Map<string, string>;

export function syncPortDots(graph: GraphModel, floorLayout: FloorLayout, seen: PortDotSignatures): void {
  for (const node of graph.getAllNodes()) {
    if (node.kind !== 'progress' || !portsModeOf(node.config)) {
      seen.delete(node.id);
      continue;
    }
    const center = floorLayout.getNodePosition(node.id);
    const dots = center && portDotsOf(node, center);
    if (!center || !dots) continue;
    const live = new Set(graph.inputEdges(node.id).map((e) => e.id));
    const wanted = new Map<EdgeId, number>();
    graphPortsOf(node.config).forEach((p, k) => {
      if (p.edgeId && live.has(p.edgeId)) wanted.set(p.edgeId, FIRST_PORT_DOT + k);
    });
    const signature = [dots.rect.x - center.x, dots.rect.y - center.y, dots.rect.h, dots.open, [...wanted].join(','), [...live].join(',')].join('|');
    if (seen.get(node.id) === signature) continue;
    seen.set(node.id, signature);
    floorLayout.placeExtraAnchors(node.id, wanted);
  }
}
