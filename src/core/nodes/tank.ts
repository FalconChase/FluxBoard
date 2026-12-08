/** Tank: holds a level that rises with what arrives and drains into what it
 * sends. The level is kept in slices, one per item type, so a stacked tank
 * can show what it is made of. Amounts are in hundredths of a unit: a money
 * item adds its own value, anything else adds `unitPerItem`. */
import type { CurrencyCode } from '../money';
import type { RuntimeState } from '../NodeRuntimeState';
import type { Item, NodeDef } from '../types';
import { targetCannotAcceptForward } from './backpressure';
import type { NodeBehavior, OnItemArrival, PerTickHook } from './contract';

export interface TankSlice {
  /** Item type; '' for the starting fill. */
  type: string;
  cents: number;
}

export interface TankSettings {
  mode: 'liquid' | 'stacked';
  capacity: number;
  initialLevel: number;
  unitPerItem: number;
  /** Seconds between items sent out; 0 holds everything. */
  drainEvery: number;
  drainAmount: number;
  fillColor: string;
  segmentColors: Record<string, string>;
  showRuler: boolean;
  unitLabel: string;
  silhouetteIcon: string;
}

/** Slice colours when the board names none. */
export const DEFAULT_SEGMENT_COLORS: Record<string, string> = {
  opex: '#1e3a8a',
  transport: '#06b6d4',
  feeds: '#d946ef',
  vaccines: '#22c55e',
  wastage: '#eab308',
  markup: '#ef4444',
};
const SPARE_COLORS = ['#6366f1', '#f97316', '#14b8a6', '#8b5cf6', '#84cc16', '#0ea5e9'];

const atLeast = (v: unknown, min: number, otherwise: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= min ? v : otherwise);
const text = (v: unknown, otherwise: string): string => (typeof v === 'string' ? v : otherwise);

export function tankSettings(config: Record<string, unknown>): TankSettings {
  const unitPerItem = atLeast(config.unitPerItem, 0.01, 1);
  return {
    mode: config.tankMode === 'stacked' ? 'stacked' : 'liquid',
    capacity: atLeast(config.capacity, 0.01, 100),
    initialLevel: atLeast(config.initialLevel, 0, 0),
    unitPerItem,
    drainEvery: atLeast(config.drainEvery, 0, 1),
    drainAmount: atLeast(config.drainAmount, 0.01, unitPerItem),
    fillColor: text(config.fillColor, '#10b981'),
    segmentColors: config.segmentColors && typeof config.segmentColors === 'object' ? (config.segmentColors as Record<string, string>) : {},
    showRuler: config.showRuler !== false,
    unitLabel: text(config.unitLabel, ''),
    silhouetteIcon: text(config.silhouetteIcon, ''),
  };
}

const hundredths = (units: number): number => Math.round(units * 100);

/** What is in the tank, bottom first: the starting fill, then the types named
 * in `segmentColors` in that order, then the rest as they first arrived. */
export function tankSlices(config: Record<string, unknown>, state: RuntimeState): TankSlice[] {
  const { initialLevel, segmentColors } = tankSettings(config);
  const held = Array.isArray(state.slices) ? (state.slices as TankSlice[]) : initialLevel > 0 ? [{ type: '', cents: hundredths(initialLevel) }] : [];
  const named = Object.keys(segmentColors);
  const rank = (s: TankSlice): number => (s.type === '' ? -1 : named.includes(s.type) ? named.indexOf(s.type) : named.length);
  return [...held].sort((a, b) => rank(a) - rank(b));
}

export const tankCents = (config: Record<string, unknown>, state: RuntimeState): number => tankSlices(config, state).reduce((sum, s) => sum + s.cents, 0);

export function sliceColor(settings: TankSettings, type: string, index: number): string {
  if (type === '') return settings.fillColor;
  return settings.segmentColors[type] ?? DEFAULT_SEGMENT_COLORS[type] ?? SPARE_COLORS[index % SPARE_COLORS.length]!;
}

function added(slices: TankSlice[], type: string, cents: number): TankSlice[] {
  return slices.some((s) => s.type === type) ? slices.map((s) => (s.type === type ? { type, cents: s.cents + cents } : s)) : [...slices, { type, cents }];
}

/** Takes from the top slice down. */
function removed(slices: TankSlice[], cents: number): TankSlice[] {
  const left = [...slices];
  let owed = cents;
  while (owed > 0 && left.length > 0) {
    const top = left[left.length - 1]!;
    const taken = Math.min(owed, top.cents);
    owed -= taken;
    if (taken === top.cents) left.pop();
    else left[left.length - 1] = { type: top.type, cents: top.cents - taken };
  }
  return left;
}

/** The `do:level` cue: raises with plain fill, lowers from the top. */
export function setTankLevel(config: Record<string, unknown>, state: RuntimeState, units: number): RuntimeState {
  const slices = tankSlices(config, state);
  const change = hundredths(Math.max(0, units)) - tankCents(config, state);
  return { ...state, slices: change >= 0 ? (change === 0 ? slices : added(slices, '', change)) : removed(slices, -change) };
}

const onItemArrival: OnItemArrival = (item, node, state) => {
  const settings = tankSettings(node.config);
  if (tankCents(node.config, state) >= hundredths(settings.capacity)) return { newState: state, actions: [], accepted: false };
  const money = typeof item.value === 'number' && item.value > 0;
  const slices = added(tankSlices(node.config, state), item.type, money ? item.value! : hundredths(settings.unitPerItem));
  return {
    newState: { ...state, slices, ...(money ? { money: true, ...(item.currency ? { currency: item.currency } : {}) } : {}) },
    actions: [{ type: 'consume', item }],
  };
};

const tryDrain: PerTickHook = (node: NodeDef, state, outputEdges, dt, makeItemId, ctx) => {
  const settings = tankSettings(node.config);
  const routes = outputEdges.filter((e) => e.active && e.edgeKind !== 'signal');
  const slices = tankSlices(node.config, state);
  const top = slices[slices.length - 1];
  if (routes.length === 0 || settings.drainEvery === 0 || !top) return { newState: state, actions: [] };
  const waited = (typeof state.waited === 'number' ? state.waited : 0) + dt;
  if (waited < settings.drainEvery) return { newState: { ...state, waited }, actions: [] };
  const cents = Math.min(hundredths(settings.drainAmount), top.cents);
  const currency = state.currency as CurrencyCode | undefined;
  const item: Item = {
    id: makeItemId(),
    type: top.type || (state.money ? 'money' : 'item'),
    ...(state.money ? { value: cents, ...(currency ? { currency } : {}) } : {}),
  };
  const turn = typeof state.turn === 'number' ? state.turn : 0;
  const route = routes
    .map((_, i) => routes[(turn + i) % routes.length]!)
    .find((e) => (ctx?.edgeHasRoom?.(e.id, item.type) ?? true) && !targetCannotAcceptForward(e, item, ctx));
  if (!route) return { newState: { ...state, waited }, actions: [] };
  return {
    newState: { ...state, waited: 0, turn: turn + 1, slices: removed(slices, cents) },
    actions: [{ type: 'send', edgeId: route.id, item }],
  };
};

export const tankBehavior: NodeBehavior = { onItemArrival, tryDrain };
