import type { RuntimeState } from '../NodeRuntimeState';
import { currencySymbol, isCurrency, pesoToCentavos, type CurrencyCode } from '../money';
import type { EdgeDef, Item, NodeDef, NodeId } from '../types';
import { targetCannotAcceptForward } from './backpressure';
import type { NodeBehavior, OnItemArrival, PerTickHook } from './contract';

/**
 * Currency Exchange: money of one currency goes in, money of the other comes
 * out, converted at the rate of the moment.
 *
 * A pair is `base` and `quote`; the rate is quote units for ONE base unit
 * (dollar / yen at 150 means $1 = ¥150). Base money arriving leaves as quote
 * money and quote money leaves as base money. Money with no currency label
 * counts as base. Anything else (goods, a third currency) is refused.
 *
 * Three modes:
 *  - 'set': the rate is `config.rate` until a Timeline cue sets another.
 *  - 'pressure': every conversion also moves the rate by `config.stepPct`
 *    toward whoever is being bought, so more buyers of one side win.
 *  - 'peg': the rate is held at `config.rate` out of a pile of base-currency
 *    reserves, which pays out when the quote currency is sold and fills when
 *    it is bought. The first sale it cannot cover breaks the peg: the rate
 *    jumps by `config.breakJumpPct` and from then on moves like 'pressure'.
 *
 * A packet is converted at the rate it meets, then moves it.
 */

export type FxMode = 'set' | 'pressure' | 'peg';
export type FxSide = 'base' | 'quote';

export interface FxSettings {
  mode: FxMode;
  base: CurrencyCode;
  quote: CurrencyCode;
  rate: number;
  stepPct: number;
  /** In base-currency minor units. */
  reserves: number;
  breakJumpPct: number;
}

const positive = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback);
const atLeastZero = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback);

export function fxSettings(config: Record<string, unknown>): FxSettings {
  return {
    mode: config.mode === 'pressure' || config.mode === 'peg' ? config.mode : 'set',
    base: isCurrency(config.base) ? config.base : 'dollar',
    quote: isCurrency(config.quote) ? config.quote : 'yen',
    rate: positive(config.rate, 100),
    stepPct: Math.min(50, atLeastZero(config.stepPct, 1)),
    reserves: pesoToCentavos(atLeastZero(config.reserves, 1000)),
    breakJumpPct: Math.min(500, atLeastZero(config.breakJumpPct, 20)),
  };
}

export const fxRate = (node: NodeDef, state: RuntimeState): number => positive(state.rate, fxSettings(node.config).rate);
export const fxReserves = (node: NodeDef, state: RuntimeState): number => atLeastZero(state.reserves, fxSettings(node.config).reserves);
export const fxBroken = (state: RuntimeState): boolean => state.broken === true;
export const fxHistory = (state: RuntimeState): number[] => (Array.isArray(state.history) ? (state.history as number[]) : []);

/** Rate points kept for the card's line, one per tick. */
export const FX_HISTORY_MAX = 1200;

/** The coin packet each currency leaves as, unless the node names another. */
export const coinItemType = (code: CurrencyCode): string => `coin-${code}`;

/** "¥150" for one base unit, with enough decimals for a small rate. */
export function formatRate(rate: number, quote: CurrencyCode): string {
  const decimals = rate >= 1000 ? 0 : rate >= 1 ? 2 : 4;
  return `${currencySymbol(quote)}${rate.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

/**
 * Which side each outgoing path carries: what Properties says, else what the
 * node at its far end is labelled in, else the first path wired takes the
 * quote currency and the next the base.
 */
export function fxOutputSides(
  node: NodeDef,
  outputEdges: EdgeDef[],
  getNode: (id: NodeId) => NodeDef | undefined,
): Map<string, FxSide> {
  const { base, quote } = fxSettings(node.config);
  const chosen = (node.config.sides ?? {}) as Record<string, unknown>;
  const paths = outputEdges.filter((e) => e.active && e.edgeKind !== 'signal');
  const sides = new Map<string, FxSide>();
  for (const e of paths) {
    const own = chosen[e.id];
    const label = getNode(e.target)?.config.currencyLabel;
    const side = own === 'base' || own === 'quote' ? own : label === quote ? 'quote' : label === base ? 'base' : undefined;
    if (side) sides.set(e.id, side);
  }
  for (const e of paths) {
    if (sides.has(e.id)) continue;
    sides.set(e.id, [...sides.values()].includes('quote') ? 'base' : 'quote');
  }
  return sides;
}

const onItemArrival: OnItemArrival = (item, node, state, outputEdges, _arrivalEdge, _makeItemId, ctx) => {
  const refuse = { newState: state, actions: [], accepted: false };
  const s = fxSettings(node.config);
  if (typeof item.value !== 'number') return refuse;
  if (item.currency && item.currency !== s.base && item.currency !== s.quote) return refuse;
  const buying: FxSide = item.currency === s.quote && s.base !== s.quote ? 'base' : 'quote';

  const sides = fxOutputSides(node, outputEdges, (id) => ctx?.getNode(id));
  const paths = outputEdges.filter((e) => sides.has(e.id));
  // One path out takes everything; otherwise each side has its own.
  const target = paths.length === 1 ? paths[0] : paths.find((e) => sides.get(e.id) === buying);
  if (!target) return refuse;

  let rate = fxRate(node, state);
  let reserves = fxReserves(node, state);
  let broken = fxBroken(state);
  const defending = s.mode === 'peg' && !broken;
  if (defending && buying === 'base') {
    const owed = Math.round(item.value / rate);
    if (owed > reserves) {
      broken = true;
      rate *= 1 + s.breakJumpPct / 100;
    } else reserves -= owed;
  } else if (defending) {
    reserves += item.value;
  }

  const value = Math.round(buying === 'quote' ? item.value * rate : item.value / rate);
  const code = buying === 'quote' ? s.quote : s.base;
  const named = buying === 'quote' ? node.config.quoteItemType : node.config.baseItemType;
  const out: Item = { id: item.id, type: typeof named === 'string' && named ? named : coinItemType(code), value, currency: code };
  if (node.config.showTokenValue === false) out.hideValue = true;
  if (targetCannotAcceptForward(target, out, ctx)) return refuse;

  // The side being bought gains: fewer quote units per base buys the quote.
  if (s.mode === 'pressure' || (s.mode === 'peg' && broken)) {
    const step = 1 + s.stepPct / 100;
    rate = buying === 'quote' ? rate / step : rate * step;
  }

  const converted = buying === 'quote' ? 'toQuote' : 'toBase';
  return {
    newState: {
      ...state,
      rate,
      ...(s.mode === 'peg' ? { reserves, broken } : {}),
      [converted]: (typeof state[converted] === 'number' ? (state[converted] as number) : 0) + 1,
    },
    actions: [{ type: 'forward', edgeId: target.id, item: out }],
  };
};

/** A Break Peg cue waits here for the node's own settings. */
const onTick: PerTickHook = (node, state) => {
  if (state.breakQueued !== true) return { newState: state, actions: [] };
  const { breakQueued: _done, ...rest } = state;
  const s = fxSettings(node.config);
  if (s.mode !== 'peg' || fxBroken(state)) return { newState: rest, actions: [] };
  return { newState: { ...rest, broken: true, rate: fxRate(node, state) * (1 + s.breakJumpPct / 100) }, actions: [] };
};

/** Runs after every conversion of the tick, so the line ends on the figure shown. */
const observe: PerTickHook = (node, state) => {
  const history = [...fxHistory(state), fxRate(node, state)].slice(-FX_HISTORY_MAX);
  return { newState: { ...state, history }, actions: [] };
};

export const fxBehavior: NodeBehavior = { onItemArrival, onTick, observe };
