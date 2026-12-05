import { queuedEmits } from '../cues';
import { pesoToCentavos } from '../money';
import type { RuntimeState } from '../NodeRuntimeState';
import type { EdgeDef, Item, NodeDef } from '../types';
import { accountOverdraftLimit, scheduleAmounts, type AccountSchedule } from './account';
import type { Action, NodeTickContext } from './contract';

/**
 * What a Fire cue sends, whatever the node's own timing or switch says.
 * A Source or Salary sends one of its items. An Account pays one scheduled
 * amount down each wired path that its balance covers, so it never invents
 * money. With no room or not enough money the Fire waits for the next tick.
 */
export function emitOne(
  node: NodeDef,
  state: RuntimeState,
  outputEdges: EdgeDef[],
  makeItemId: () => string,
  ctx: NodeTickContext,
): { newState: RuntimeState; actions: Action[] } {
  const done = { ...state, emitQueue: queuedEmits(state) - 1 };
  const wired = outputEdges.filter((e) => e.active && e.edgeKind !== 'signal').sort((a, b) => a.sourcePort - b.sourcePort);
  const fallback = node.kind === 'source' ? 'item' : 'money';
  const itemType = typeof node.config.itemType === 'string' ? node.config.itemType : fallback;
  const hasRoom = (edge: EdgeDef): boolean => ctx.edgeHasRoom?.(edge.id, itemType) ?? true;
  const valued = (amount: number): Item => {
    const item: Item = { id: makeItemId(), type: itemType, value: amount };
    const label = node.config.currencyLabel;
    if (label === 'peso' || label === 'dollar') item.currency = label;
    if (node.config.showTokenValue === false) item.hideValue = true;
    return item;
  };
  const first = wired[0];
  if (!first) return { newState: done, actions: [] };

  if (node.kind === 'source' || node.kind === 'salary') {
    if (!hasRoom(first)) return { newState: state, actions: [] };
    if (node.kind === 'source') {
      const spawned = typeof state.spawnedCount === 'number' ? state.spawnedCount : 0;
      return { newState: { ...done, spawnedCount: spawned + 1 }, actions: [{ type: 'send', edgeId: first.id, item: { id: makeItemId(), type: itemType } }] };
    }
    const amount = typeof node.config.amount === 'number' ? node.config.amount : 1000;
    return { newState: done, actions: [{ type: 'send', edgeId: first.id, item: valued(pesoToCentavos(amount)) }] };
  }

  if (node.kind !== 'account') return { newState: done, actions: [] };
  const schedules = (node.config.schedules ?? {}) as Record<string, AccountSchedule | undefined>;
  const overdraft = accountOverdraftLimit(node.config);
  let balance = typeof state.balance === 'number' ? state.balance : 0;
  const actions: Action[] = [];
  const ports = new Set<number>();
  let scheduled = false;
  for (const edge of wired) {
    const schedule = schedules[String(edge.sourcePort)];
    if (!schedule || ports.has(edge.sourcePort)) continue;
    ports.add(edge.sourcePort);
    const amount = pesoToCentavos(scheduleAmounts(schedule)[0] ?? 0);
    if (amount <= 0) continue;
    scheduled = true;
    if (balance + overdraft < amount || !hasRoom(edge)) continue;
    balance -= amount;
    actions.push({ type: 'send', edgeId: edge.id, item: valued(amount) });
  }
  if (actions.length === 0) return { newState: scheduled ? state : done, actions };
  const sent = actions.reduce((sum, a) => sum + (a.type === 'send' ? (a.item.value ?? 0) : 0), 0);
  const totalOut = (typeof state.totalOut === 'number' ? state.totalOut : 0) + sent;
  return { newState: { ...done, balance, totalOut }, actions };
}
