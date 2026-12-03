import type { NodeBehavior, OnItemArrival } from './contract';

const onItemArrival: OnItemArrival = (item, _node, state) => {
  const consumedCount = typeof state.consumedCount === 'number' ? state.consumedCount : 0;
  // Money taken in is also totalled, for the Progress Graph.
  const valued = typeof item.value === 'number' ? { consumedValue: (typeof state.consumedValue === 'number' ? state.consumedValue : 0) + item.value } : {};
  return {
    newState: { ...state, ...valued, consumedCount: consumedCount + 1 },
    actions: [{ type: 'consume', item }],
  };
};

export const sinkBehavior: NodeBehavior = { onItemArrival };
