/**
 * A small deterministic limit order book with OHLC price history, the
 * logic behind the Order Book and Market Agent nodes.
 *
 * Prices and cash are integer centavos/cents (money.ts), quantities are
 * whole units. Everything, including the built-in simulator's random
 * numbers, lives in one JSON-safe `Market` object kept in the node's
 * runtime state, so the same board replays the same chart after a reset.
 *
 * Escrow rule: whoever sends a limit order has already set aside the cash
 * (buy) or units (sell) for it. The book only ever pays back, through
 * `ledger`: running totals of cash and units owed to each trader since the
 * start.
 */

import { formatPeso } from './money';
import type { RuntimeState } from './NodeRuntimeState';

export type Side = 'buy' | 'sell';

export interface RestingOrder {
  id: number;
  owner: string;
  price: number;
  qty: number;
  /** Market tick at which it is cancelled. */
  expires: number;
}

export interface Candle {
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export interface Credit {
  cash: number;
  shares: number;
}

/** One trade against a resting order, so the ladder can show it being eaten. */
export interface Fill {
  /** The market's trade count at this trade. */
  n: number;
  /** The side the resting order was on. */
  side: Side;
  price: number;
  qty: number;
}

export const MAX_TAPE = 80;

export interface Market {
  /** Recent trades against the book, oldest first. Absent on older saves. */
  tape?: Fill[];
  /** The Day-1 price, which the change readout is measured from. */
  open: number;
  /** Order tickets received from each trader, so a sender knows when nothing
   * of its own is still on the way. */
  received: Record<string, number>;
  ticks: number;
  seq: number;
  rng: number;
  last: number;
  /** Best first: highest bid. */
  bids: RestingOrder[];
  /** Best first: lowest ask. */
  asks: RestingOrder[];
  candles: Candle[];
  /** Last price at the end of each recent tick, oldest first. */
  trail: number[];
  /** The simulator's idea of a fair price. */
  fair: number;
  ledger: Record<string, Credit>;
  volume: number;
  trades: number;
  shocks: number;
}

export const SIM_OWNER = 'sim';
export const SHOCK_OWNER = 'shock';
export const MAX_CANDLES = 160;
export const MAX_TRAIL = 120;
/** A resting order stays until it trades. */
export const RESTING_TTL = 1_000_000_000;

/** What a Command can tell a Market Agent, or every Agent on an Order Book. */
export const MARKET_VERBS = [
  { value: 'trigger', label: 'Trigger order (Step)' },
  { value: 'buy', label: 'Trigger BUY' },
  { value: 'sell', label: 'Trigger SELL' },
  { value: 'autoOn', label: 'Auto On' },
  { value: 'autoOff', label: 'Auto Off' },
] as const;
export type MarketVerb = (typeof MARKET_VERBS)[number]['value'];
export const isMarketVerb = (v: unknown): v is MarketVerb => MARKET_VERBS.some((o) => o.value === v);

/** Teaching pace: the share of normal speed a book and its Agents trade at. */
export const PACE_PRESETS = [
  { value: 1, label: 'Normal (1.0x)' },
  { value: 0.5, label: 'Teaching (0.5x)' },
  { value: 0.25, label: 'Slow-Mo (0.25x)' },
  { value: 0.1, label: 'Ultra Slow-Mo (0.1x)' },
] as const;
export const MIN_PACE = 0.1;
export const MAX_PACE = 1;
export const DEFAULT_SLOW_PACE = 0.25;

/** What a Command can tell an Order Book about its pace. */
export const PACE_VERBS = [
  { value: 'slowOn', label: 'Slow-Mo On' },
  { value: 'slowOff', label: 'Normal Speed' },
] as const;
/** 'slowRelease' hands the pace back to the book's own setting. */
export type PaceVerb = (typeof PACE_VERBS)[number]['value'] | 'slowRelease';
export const isPaceVerb = (v: unknown): v is PaceVerb => v === 'slowRelease' || PACE_VERBS.some((o) => o.value === v);
export type PaceCue = 'slow' | 'normal';

export const clampPace = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(MAX_PACE, Math.max(MIN_PACE, v)) : fallback;

/** The pace an Order Book is trading at now: its setting, unless a cue
 * (state.paceCue) has switched slow-mo on or off. */
export function bookPace(config: Record<string, unknown>, state: RuntimeState | undefined): number {
  const set = clampPace(config.pace, MAX_PACE);
  const cue = state?.paceCue as PaceCue | undefined;
  if (cue === 'normal') return MAX_PACE;
  if (cue === 'slow') return Math.min(set, clampPace(config.slowPace, DEFAULT_SLOW_PACE));
  return set;
}

/** Commands received since Day 1: counts of triggers, and the last Auto
 * switch. Agents compare them with what they have already acted on. */
export interface CommandSignals {
  step: number;
  buy: number;
  sell: number;
  auto?: boolean;
  autoSeq: number;
}

export function commandSignals(state: RuntimeState | undefined): CommandSignals {
  return (state?.command as CommandSignals | undefined) ?? { step: 0, buy: 0, sell: 0, autoSeq: 0 };
}

/** A node's state after it is told `verb`. */
export function withMarketCommand(state: RuntimeState, verb: MarketVerb | PaceVerb): RuntimeState {
  if (isPaceVerb(verb)) {
    const paceCue: PaceCue | undefined = verb === 'slowOn' ? 'slow' : verb === 'slowOff' ? 'normal' : undefined;
    return { ...state, paceCue };
  }
  const s = { ...commandSignals(state) };
  if (verb === 'trigger') s.step += 1;
  else if (verb === 'buy') s.buy += 1;
  else if (verb === 'sell') s.sell += 1;
  else {
    s.auto = verb === 'autoOn';
    s.autoSeq += 1;
  }
  return { ...state, command: s };
}

/** What an Order Book shows its prices in, chosen on the book and followed by
 * the Agents wired to it. */
export const MARKET_UNITS = [
  { value: 'none', label: 'Plain numbers', symbol: '' },
  { value: 'dollar', label: '$ Dollar', symbol: '$' },
  { value: 'peso', label: '₱ Peso', symbol: '₱' },
  { value: 'euro', label: '€ Euro', symbol: '€' },
  { value: 'pound', label: '£ Pound', symbol: '£' },
  { value: 'yen', label: '¥ Yen', symbol: '¥' },
  { value: 'custom', label: 'My own symbol…', symbol: '' },
] as const;

export function marketSymbol(config: Record<string, unknown>): string {
  if (config.currencyLabel === 'custom') return typeof config.customSymbol === 'string' ? config.customSymbol.slice(0, 4) : '';
  return MARKET_UNITS.find((u) => u.value === config.currencyLabel)?.symbol ?? '';
}

/** "$102.50" with a symbol; "102.5" as a plain number. */
export function formatMarket(cents: number, symbol: string): string {
  const text = formatPeso(cents, symbol);
  return symbol ? text : text.replace(/(\.\d)0$/, '$1');
}
const MAX_ORDERS_PER_SIDE = 200;

/** The companies an Order Book can list. A board holds one book for each. */
export const COMPANIES = [
  { symbol: 'ACME', startPrice: 100 },
  { symbol: 'NOVA', startPrice: 42 },
  { symbol: 'ZENITH', startPrice: 250 },
  { symbol: 'ORCA', startPrice: 18 },
  { symbol: 'PIXEL', startPrice: 75 },
] as const;
export const MAX_ORDER_BOOKS = COMPANIES.length;

/** The first company none of these names has taken. */
export const nextCompany = (taken: readonly unknown[]): (typeof COMPANIES)[number] => COMPANIES.find((c) => !taken.includes(c.symbol)) ?? COMPANIES[0];

export type SimIntensity = 'calm' | 'normal' | 'wild';
const SIM_VOLATILITY: Record<SimIntensity, number> = { calm: 0.005, normal: 0.012, wild: 0.032 };

export interface MarketSettings {
  startPrice: number;
  candleTicks: number;
  simulator: boolean;
  simIntensity: SimIntensity;
  seed: number;
}

const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** An Order Book node's config, with defaults filled in. */
export function marketSettings(config: Record<string, unknown>): MarketSettings {
  const intensity = config.simIntensity;
  return {
    startPrice: Math.max(1, Math.round(num(config.startPrice, 100) * 100)),
    candleTicks: Math.max(1, Math.round(num(config.candleTicks, 4))),
    simulator: config.simulator === true,
    simIntensity: intensity === 'calm' || intensity === 'wild' ? intensity : 'normal',
    seed: Math.round(num(config.seed, 1)),
  };
}

export function hashText(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** mulberry32, with its state kept on the market. Returns 0..1. */
function random(m: Market): number {
  m.rng = (m.rng + 0x6d2b79f5) >>> 0;
  let t = m.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const between = (m: Market, lo: number, hi: number): number => lo + Math.floor(random(m) * (hi - lo + 1));

const flatCandle = (price: number): Candle => ({ o: price, h: price, l: price, c: price, v: 0 });

export function createMarket(settings: MarketSettings, id: string): Market {
  const price = settings.startPrice;
  const m: Market = {
    open: price,
    received: {},
    ticks: 0,
    seq: 0,
    rng: (hashText(id) ^ Math.imul(settings.seed, 2654435761)) >>> 0,
    last: price,
    bids: [],
    asks: [],
    candles: [flatCandle(price)],
    trail: [price],
    fair: price,
    ledger: {},
    volume: 0,
    trades: 0,
    shocks: 0,
  };
  if (settings.simulator) {
    for (let level = 1; level <= 6; level++) {
      rest(m, 'buy', SIM_OWNER, Math.round(price * (1 - level * 0.004)), between(m, 8, 40), 10 + level * 4);
      rest(m, 'sell', SIM_OWNER, Math.round(price * (1 + level * 0.004)), between(m, 8, 40), 10 + level * 4);
    }
  }
  return m;
}

/** A copy that can be changed without touching the original. */
export function cloneMarket(m: Market): Market {
  const ledger: Record<string, Credit> = {};
  for (const [owner, c] of Object.entries(m.ledger)) ledger[owner] = { ...c };
  return {
    ...m,
    bids: m.bids.map((o) => ({ ...o })),
    asks: m.asks.map((o) => ({ ...o })),
    candles: m.candles.map((c) => ({ ...c })),
    trail: [...m.trail],
    ledger,
    tape: [...(m.tape ?? [])],
    // `??`: boards saved before these existed.
    open: m.open ?? m.candles[0]!.o,
    received: { ...m.received },
  };
}

const isTrader = (owner: string): boolean => owner !== SIM_OWNER && owner !== SHOCK_OWNER;

function credit(m: Market, owner: string, cash: number, shares: number): void {
  if (!isTrader(owner) || (cash === 0 && shares === 0)) return;
  const entry = (m.ledger[owner] ??= { cash: 0, shares: 0 });
  entry.cash += cash;
  entry.shares += shares;
}

/** Gives back what a cancelled order had set aside. */
function refund(m: Market, side: Side, order: RestingOrder): void {
  if (side === 'buy') credit(m, order.owner, order.price * order.qty, 0);
  else credit(m, order.owner, 0, order.qty);
}

function rest(m: Market, side: Side, owner: string, price: number, qty: number, ttl: number): void {
  const book = side === 'buy' ? m.bids : m.asks;
  const order: RestingOrder = { id: ++m.seq, owner, price: Math.max(1, price), qty, expires: m.ticks + ttl };
  // Price priority, then time: behind every order at the same price.
  let at = book.findIndex((o) => (side === 'buy' ? o.price < order.price : o.price > order.price));
  if (at < 0) at = book.length;
  book.splice(at, 0, order);
  while (book.length > MAX_ORDERS_PER_SIDE) refund(m, side, book.pop()!);
}

function recordPrice(m: Market, price: number, qty: number): void {
  m.last = price;
  const candle = m.candles[m.candles.length - 1]!;
  candle.h = Math.max(candle.h, price);
  candle.l = Math.min(candle.l, price);
  candle.c = price;
  candle.v += qty;
  m.volume += qty;
}

export interface Order {
  owner: string;
  side: Side;
  qty: number;
  limit?: number;
  ttl?: number;
  /** Only ever rests: priced just short of the other side instead of trading. */
  post?: boolean;
  /** Fill what can be filled up to `limit` now and return the rest, whose
   * cash or units stay with the caller. */
  immediate?: boolean;
}

/**
 * Matches an incoming order against the other side, at the resting price.
 * With a `limit`, what's left rests in the book; without one (a market
 * order) it is returned unfilled.
 */
export function submitOrder(m: Market, order: Order): number {
  const { owner, side } = order;
  let { limit } = order;
  let left = Math.max(0, Math.floor(order.qty));
  const other = side === 'buy' ? m.asks : m.bids;
  let at = 0;
  while (!order.post && left > 0 && at < other.length) {
    const best = other[at]!;
    if (limit !== undefined && (side === 'buy' ? best.price > limit : best.price < limit)) break;
    // Never trade with yourself: your own position stays where it is.
    if (isTrader(owner) && best.owner === owner) {
      at += 1;
      continue;
    }
    const qty = Math.min(left, best.qty);
    if (side === 'buy') {
      credit(m, owner, limit === undefined ? 0 : (limit - best.price) * qty, qty);
      credit(m, best.owner, best.price * qty, 0);
    } else {
      credit(m, owner, best.price * qty, 0);
      credit(m, best.owner, 0, qty);
    }
    left -= qty;
    best.qty -= qty;
    if (best.qty === 0) other.splice(at, 1);
    m.trades += 1;
    const tape = (m.tape ??= []);
    tape.push({ n: m.trades, side: side === 'buy' ? 'sell' : 'buy', price: best.price, qty });
    if (tape.length > MAX_TAPE) tape.shift();
    recordPrice(m, best.price, qty);
  }
  if (left > 0 && limit !== undefined && !order.immediate) {
    // What rests must stop short of the other side (a position that would
    // have traded, or one's own order in the way), so the book never crosses.
    const best = other[0]?.price;
    if (best !== undefined && side === 'buy' && limit >= best) {
      const short = Math.max(1, best - 1);
      credit(m, owner, (limit - short) * left, 0);
      limit = short;
    } else if (best !== undefined && side === 'sell' && limit <= best) limit = best + 1;
    rest(m, side, owner, limit, left, order.ttl ?? 30);
    return 0;
  }
  return left;
}

/** Pulls every resting order of one trader. */
export function cancelOrders(m: Market, owner: string): void {
  for (const side of ['buy', 'sell'] as const) {
    const book = side === 'buy' ? m.bids : m.asks;
    for (let i = book.length - 1; i >= 0; i--) {
      if (book[i]!.owner === owner) refund(m, side, book.splice(i, 1)[0]!);
    }
  }
}

function expireOrders(m: Market): void {
  for (const side of ['buy', 'sell'] as const) {
    const book = side === 'buy' ? m.bids : m.asks;
    for (let i = book.length - 1; i >= 0; i--) {
      if (book[i]!.expires <= m.ticks) refund(m, side, book.splice(i, 1)[0]!);
    }
  }
}

/** Closes a trader's position by force: their resting orders are pulled and
 * `units`, plus whatever they had offered, are sold at market. What the bids
 * can't absorb is taken up below them (1% lower per 100 units, at most 25%),
 * so the position always closes and the price and volume show it. */
export function forceSell(m: Market, owner: string, units: number): void {
  let qty = Math.max(0, Math.floor(units));
  for (let i = m.asks.length - 1; i >= 0; i--) {
    if (m.asks[i]!.owner === owner) qty += m.asks.splice(i, 1)[0]!.qty;
  }
  cancelOrders(m, owner);
  blockTrade(m, owner, 'sell', qty);
}

/** A trader's massive order: it takes what the book holds, and the rest is
 * filled off the book at a price moved 1% per 100 units, at most 25%. A buy
 * has set aside `limit` a unit and gets back what it didn't need. */
export function blockTrade(m: Market, owner: string, side: Side, units: number, limit = 0): void {
  const qty = Math.max(0, Math.floor(units));
  if (qty === 0) return;
  const left = submitOrder(m, { owner, side, qty, ...(side === 'buy' ? { limit, immediate: true } : {}) });
  if (left === 0) return;
  const move = Math.min(0.25, left / 10000);
  const moved = Math.max(1, Math.round(m.last * (side === 'buy' ? 1 + move : 1 - move)));
  const price = side === 'buy' ? Math.min(limit, moved) : moved;
  if (side === 'buy') credit(m, owner, (limit - price) * left, left);
  else credit(m, owner, price * left, 0);
  recordPrice(m, price, left);
  m.fair = price;
}

/** A sudden market order. What the book can't absorb still moves the price:
 * 1% per 100 unfilled units, at most 25%. */
export function applyShock(m: Market, side: Side, units: number): void {
  const qty = Math.max(0, Math.floor(units));
  if (qty === 0) return;
  m.shocks += 1;
  const left = submitOrder(m, { owner: SHOCK_OWNER, side, qty });
  if (left === 0) return;
  const move = Math.min(0.25, left / 10000);
  const price = Math.max(1, Math.round(m.last * (side === 'buy' ? 1 + move : 1 - move)));
  recordPrice(m, price, 0);
  m.fair = price;
}

/** The built-in simulator: liquidity around a wandering fair price, and a
 * few traders crossing it. */
function simulate(m: Market, intensity: SimIntensity): void {
  const vol = SIM_VOLATILITY[intensity];
  // Follows the traded price, so a shock or an agent's move sticks.
  m.fair = Math.max(1, Math.round((m.fair + (m.last - m.fair) * 0.5) * (1 + (random(m) - 0.5) * 2 * vol)));
  for (let i = 0; i < 2; i++) {
    const gap = 0.002 + random(m) * (0.008 + vol);
    submitOrder(m, { owner: SIM_OWNER, side: 'buy', qty: between(m, 5, 30), limit: Math.round(m.fair * (1 - gap)), ttl: 24 });
    submitOrder(m, { owner: SIM_OWNER, side: 'sell', qty: between(m, 5, 30), limit: Math.round(m.fair * (1 + gap)), ttl: 24 });
  }
  const takers = between(m, 1, 2);
  for (let i = 0; i < takers; i++) {
    submitOrder(m, { owner: SIM_OWNER, side: random(m) < 0.5 ? 'buy' : 'sell', qty: between(m, 4, 28) });
  }
}

/** End of one market tick: expiry, the simulator, and the candle clock. */
export function tickMarket(m: Market, settings: MarketSettings): void {
  m.ticks += 1;
  expireOrders(m);
  if (settings.simulator) simulate(m, settings.simIntensity);
  else m.fair = m.last;
  m.trail.push(m.last);
  if (m.trail.length > MAX_TRAIL) m.trail.shift();
  if (m.ticks % settings.candleTicks === 0) {
    m.candles.push(flatCandle(m.last));
    if (m.candles.length > MAX_CANDLES) m.candles.shift();
  }
}

export interface DepthLevel {
  price: number;
  qty: number;
}

/** The best `levels` price levels of one side, best first. */
export function depthLevels(orders: readonly RestingOrder[], levels: number): DepthLevel[] {
  const out: DepthLevel[] = [];
  for (const order of orders) {
    const level = out[out.length - 1];
    if (level && level.price === order.price) level.qty += order.qty;
    else if (out.length < levels) out.push({ price: order.price, qty: order.qty });
    else break;
  }
  return out;
}
