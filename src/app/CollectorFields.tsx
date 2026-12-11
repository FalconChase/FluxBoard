import type { GraphModel } from '../core/GraphModel';
import { collectorSettings, collectorStrands } from '../core/nodes/collector';
import type { NodeDef } from '../core/types';
import { nodeKindLabel } from '../skin/nodeSkin';
import { Check, hintStyle } from './MarketFields';

export function CollectorFields({ node, graph, onChange }: { node: NodeDef; graph: GraphModel; onChange: (fields: Record<string, unknown>) => void }) {
  const strands = collectorStrands(node.id, { node: (id) => graph.getNode(id), inputs: (id) => graph.inputEdges(id) });
  return (
    <>
      <Check label="Always glow, even while paused" checked={collectorSettings(node.config).alwaysGlow} onChange={(on) => onChange({ alwaysGlow: on })} />
      <p style={hintStyle}>
        {strands.length === 0
          ? 'Draw reading wires from Accounts, Yields, Debts and the like into this Collector, then a wire out to a graph with numbered ports.'
          : `Gathers ${strands.length} reading${strands.length === 1 ? '' : 's'}: ${strands.map((id) => `${nodeKindLabel(graph.getNode(id)?.kind ?? 'account')} (${id})`).join(', ')}.`}
      </p>
      <p style={hintStyle}>A Collector holds no money and no items. Each wire out to a graph port takes the next reading in order, or the one you pick on that port. Chain two Collectors to carry the readings further.</p>
    </>
  );
}
