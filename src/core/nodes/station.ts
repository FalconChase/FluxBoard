import type { RuntimeState } from '../NodeRuntimeState';
import { pesoToCentavos, type CurrencyCode } from '../money';
import type { Item, NodeDef } from '../types';
import { targetCannotAcceptForward } from './backpressure';
import type { NodeBehavior, OnItemArrival, PerTickHook } from './contract';

/**
 * Chamber node: one of the economy's sectors. Money and goods arrive and leave
 * along Routes under an Input -> Output rule. Where the rule needs a worker, it
 * runs once each time one finishes a shift there (see ../people.ts).
 */

export type Sector = 'residential' | 'commercial' | 'industrial' | 'office' | 'agricultural' | 'payroll' | 'storage' | 'elevator';
export type Flow = 'nothing' | 'money' | 'goods';

export interface StationSettings {
  sector: Sector;
  takes: Flow;
  /** Integer centavos for money, a count for goods. */
  takeQty: number;
  gives: Flow;
  giveQty: number;
  /** Item type of the goods sent out. */
  giveItem: string;
  needsWorker: boolean;
  /** Seconds of one shift; at a home, the time spent there between rounds. */
  workSec: number;
}

interface SectorInfo {
  value: Sector;
  label: string;
  color: string;
  title: string;
  rule: Omit<StationSettings, 'sector' | 'workSec'>;
}

/** Quantities here are as typed: pesos or a count. */
export const SECTORS: SectorInfo[] = [
  { value: 'residential', label: 'Residential', color: '#16a34a', title: 'Home of one worker. Up to 4 snap together.', rule: { takes: 'money', takeQty: 100, gives: 'money', giveQty: 100, giveItem: 'box', needsWorker: false } },
  { value: 'commercial', label: 'Commercial', color: '#2563eb', title: 'Shop: goods in, money out', rule: { takes: 'goods', takeQty: 1, gives: 'money', giveQty: 100, giveItem: 'box', needsWorker: true } },
  { value: 'industrial', label: 'Industrial', color: '#d97706', title: 'Factory: goods in, goods out', rule: { takes: 'goods', takeQty: 2, gives: 'goods', giveQty: 1, giveItem: 'product', needsWorker: true } },
  { value: 'office', label: 'Office', color: '#7c3aed', title: 'Workplace: money in, a wage out for each shift', rule: { takes: 'money', takeQty: 100, gives: 'money', giveQty: 100, giveItem: 'box', needsWorker: true } },
  { value: 'agricultural', label: 'Agricultural', color: '#65a30d', title: 'Farm: grows goods from nothing', rule: { takes: 'nothing', takeQty: 1, gives: 'goods', giveQty: 1, giveItem: 'crop', needsWorker: true } },
  { value: 'payroll', label: 'Payroll', color: '#a21caf', title: 'Money in, a wage out for each shift worked', rule: { takes: 'money', takeQty: 100, gives: 'money', giveQty: 100, giveItem: 'box', needsWorker: true } },
  { value: 'storage', label: 'Storage', color: '#0f766e', title: 'Warehouse: holds surplus and releases it when there is room ahead', rule: { takes: 'nothing', takeQty: 1, gives: 'nothing', giveQty: 1, giveItem: 'box', needsWorker: false } },
  { value: 'elevator', label: 'Elevator', color: '#0891b2', title: 'Lift shaft: place it beside stacked homes', rule: { takes: 'nothing', takeQty: 1, gives: 'nothing', giveQty: 1, giveItem: 'box', needsWorker: false } },
];

export const sectorInfo = (sector: Sector): SectorInfo => SECTORS.find((s) => s.value === sector)!;

const FLOWS: Flow[] = ['nothing', 'money', 'goods'];
const positive = (v: unknown, otherwise: number): number => (typeof v === 'number' && v > 0 ? v : otherwise);

export function stationSettings(config: Record<string, unknown>): StationSettings {
  const info = SECTORS.find((s) => s.value === config.sector) ?? sectorInfo('commercial');
  const takes = FLOWS.includes(config.takes as Flow) ? (config.takes as Flow) : info.rule.takes;
  const gives = FLOWS.includes(config.gives as Flow) ? (config.gives as Flow) : info.rule.gives;
  const quantity = (v: unknown, otherwise: number, flow: Flow): number => {
    const n = positive(v, otherwise);
    return flow === 'money' ? pesoToCentavos(n) : Math.max(1, Math.round(n));
  };
  return {
    sector: info.value,
    takes,
    takeQty: quantity(config.takeQty, info.rule.takeQty, takes),
    gives,
    giveQty: quantity(config.giveQty, info.rule.giveQty, gives),
    giveItem: typeof config.giveItem === 'string' && config.giveItem.trim() ? config.giveItem.trim() : info.rule.giveItem,
    needsWorker: typeof config.needsWorker === 'boolean' ? config.needsWorker : info.rule.needsWorker,
    workSec: positive(config.workSec, info.value === 'residential' ? 4 : 3),
  };
}

type Output = Pick<Item, 'type' | 'value' | 'currency'>;

export const stationBalance = (state: RuntimeState): number => (typeof state.balance === 'number' ? state.balance : 0);
export const stationGoods = (state: RuntimeState): number => (typeof state.goods === 'number' ? state.goods : 0);
/** Made and not yet on a route. */
export const stationOutbox = (state: RuntimeState): Output[] => (Array.isArray(state.outbox) ? (state.outbox as Output[]) : []);

/** A chamber with this much still waiting for a route stops producing. */
const OUTBOX_LIMIT = 20;

/** The rule run once, or undefined when the input is short or the way out full. */
export function runRule(config: Record<string, unknown>, state: RuntimeState): RuntimeState | undefined {
  const rule = stationSettings(config);
  const outbox = stationOutbox(state);
  if (outbox.length >= OUTBOX_LIMIT) return undefined;
  const next: RuntimeState = { ...state };
  if (rule.takes === 'money') {
    if (stationBalance(state) < rule.takeQty) return undefined;
    next.balance = stationBalance(state) - rule.takeQty;
  } else if (rule.takes === 'goods') {
    if (stationGoods(state) < rule.takeQty) return undefined;
    next.goods = stationGoods(state) - rule.takeQty;
  } else if (rule.gives === 'nothing') {
    return undefined;
  }
  if (rule.gives === 'money') {
    // Money keeps the look of what came in, where money came in.
    const received = state.money as Output | undefined;
    const currency = received?.currency ?? (config.currencyLabel as CurrencyCode | undefined);
    next.outbox = [...outbox, { type: received?.type ?? 'money', value: rule.giveQty, ...(currency ? { currency } : {}) }];
  } else if (rule.gives === 'goods') {
    next.outbox = [...outbox, ...Array.from({ length: Math.min(rule.giveQty, OUTBOX_LIMIT) }, () => ({ type: rule.giveItem }))];
  }
  next.runs = (typeof state.runs === 'number' ? state.runs : 0) + 1;
  return next;
}

/** Takes only what its rule asks for; anything else waits on the route. */
const onItemArrival: OnItemArrival = (item, node, state) => {
  const { takes, sector } = stationSettings(node.config);
  if (sector === 'storage') {
    const { capacity, accepts } = storageSettings(node.config);
    if (stationOutbox(state).length >= capacity || !stores(accepts, item)) return { newState: state, actions: [], accepted: false };
    const kept: Output = { type: item.type, ...(item.value ? { value: item.value } : {}), ...(item.currency ? { currency: item.currency } : {}) };
    return { newState: { ...state, outbox: [...stationOutbox(state), kept] }, actions: [{ type: 'consume', item }] };
  }
  const valued = typeof item.value === 'number' && item.value > 0;
  if (takes === 'money' && valued) {
    const money: Output = { type: item.type, ...(item.currency ? { currency: item.currency } : {}) };
    return { newState: { ...state, balance: stationBalance(state) + item.value!, money }, actions: [{ type: 'consume', item }] };
  }
  if (takes === 'goods' && !valued) {
    return { newState: { ...state, goods: stationGoods(state) + 1 }, actions: [{ type: 'consume', item }] };
  }
  return { newState: state, actions: [], accepted: false };
};

export type Accepts = 'any' | 'goods' | 'crop' | 'product' | 'money';
const ACCEPTS: Accepts[] = ['any', 'goods', 'crop', 'product', 'money'];

/** What a Storage chamber holds. */
export function storageSettings(config: Record<string, unknown>): { capacity: number; accepts: Accepts } {
  return {
    capacity: Math.max(1, Math.min(500, Math.round(positive(config.capacity, 20)))),
    accepts: ACCEPTS.includes(config.accepts as Accepts) ? (config.accepts as Accepts) : 'any',
  };
}

const isMoney = (item: Item | Output): boolean => typeof item.value === 'number' && item.value > 0;

function stores(accepts: Accepts, item: Item): boolean {
  if (accepts === 'any') return true;
  if (accepts === 'money') return isMoney(item);
  return !isMoney(item) && (accepts === 'goods' || item.type === accepts);
}

/** Whether a node has any use for this item; only chambers are choosy. */
function wanted(target: NodeDef | undefined, item: Item): boolean {
  if (target?.kind !== 'station') return true;
  if (stationSettings(target.config).sector === 'storage') return stores(storageSettings(target.config).accepts, item);
  return stationSettings(target.config).takes === (isMoney(item) ? 'money' : 'goods');
}

/** Room ahead, counting what is already on the way. A warehouse has room until
 * full. `onDemand` is for a warehouse's own releases: a working chamber is only
 * topped up to two runs' worth, so the surplus stays in store. */
function hasSpace(target: NodeDef | undefined, item: Item, ctx: Parameters<PerTickHook>[5], onDemand: boolean): boolean {
  if (target?.kind !== 'station') return true;
  const rule = stationSettings(target.config);
  const state = ctx?.getNodeState(target.id) ?? {};
  const coming = (ctx?.getInputEdges?.(target.id) ?? []).reduce((sum, e) => sum + (ctx?.itemsOnEdge?.(e.id) ?? 0), 0);
  if (rule.sector === 'storage') return stationOutbox(state).length + coming < storageSettings(target.config).capacity;
  if (!onDemand) return true;
  const held = rule.takes === 'money' ? stationBalance(state) + coming * (item.value ?? 0) : stationGoods(state) + coming;
  return held < rule.takeQty * 2;
}

/** Runs a rule that needs nobody, then sends one waiting item a tick. */
const tryDrain: PerTickHook = (node, state, outputEdges, _dt, makeItemId, ctx) => {
  // With no route out, what arrives simply stays, so a home shows its savings.
  const wayOut = outputEdges.some((e) => e.active && e.edgeKind !== 'signal');
  const idle = wayOut && !stationSettings(node.config).needsWorker && stationOutbox(state).length === 0;
  const settled = idle ? (runRule(node.config, state) ?? state) : state;
  const [next, ...rest] = stationOutbox(settled);
  if (!next) return { newState: settled, actions: [] };
  const item: Item = { id: makeItemId(), ...next };
  const route = outputEdges.find(
    (e) => e.active && e.edgeKind !== 'signal' && wanted(ctx?.getNode(e.target), item) && hasSpace(ctx?.getNode(e.target), item, ctx, stationSettings(node.config).sector === 'storage') && (ctx?.edgeHasRoom?.(e.id, item.type) ?? true) && !targetCannotAcceptForward(e, item, ctx),
  );
  if (!route) return { newState: settled, actions: [] };
  return { newState: { ...settled, outbox: rest }, actions: [{ type: 'send', edgeId: route.id, item }] };
};

export const stationBehavior: NodeBehavior = { onItemArrival, tryDrain };
