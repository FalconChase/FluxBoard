/**
 * The Order Blocks ladder: resting orders as stacks of plain green and red
 * blocks, one rung per price. LadderAnimator watches the book from frame to
 * frame and times what changed (a block snapping in, being eaten, being
 * pulled); drawOrderBlocks paints that. Times are the canvas's animation
 * clock, so it all holds still on HOLD and records as it played. A slowed
 * book (market.ts bookPace) stretches every movement by 1 / pace.
 */
import { depthLevels, type Market, type Side } from '../core/market';
import { roundRectPath } from './canvasUtil';

export type LadderStyle = 'blocks' | 'bars';
export type LadderLayout = 'vertical' | 'horizontal';

export interface LadderSettings {
  style: LadderStyle;
  layout: LadderLayout;
  /** 'ladder' hides the chart and gives the ladder the whole card. */
  view: 'both' | 'ladder';
  /** Most price rungs shown per side. */
  rungs: number;
  /** Shares in one block; 0 = chosen to suit the book. */
  blockUnits: number;
}

export const MAX_BLOCKS = 12;
export const MIN_RUNGS = 2;
export const MAX_RUNGS = 8;
export const DEFAULT_RUNGS = 5;

export function ladderSettings(config: Record<string, unknown>): LadderSettings {
  const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
  return {
    style: config.ladderStyle === 'bars' ? 'bars' : 'blocks',
    layout: config.ladderLayout === 'horizontal' ? 'horizontal' : 'vertical',
    view: config.cardView === 'ladder' ? 'ladder' : 'both',
    rungs: Math.min(MAX_RUNGS, Math.max(MIN_RUNGS, Math.round(num(config.ladderRungs, DEFAULT_RUNGS)))),
    blockUnits: Math.max(0, Math.round(num(config.blockUnits, 0))),
  };
}

export const SLIDE_MS = 360;
export const FLASH_MS = 130;
export const POP_MS = 260;
export const FADE_MS = 240;
const SHIFT_MS = 320;
/** Between one block being eaten and the next. */
const EAT_STEP_MS = 95;
/** A big order still gets through the book in about this long, so one tick's
 * eating is nearly over before the next one's starts. */
const EAT_TOTAL_MS = 600;
const ARRIVE_STEP_MS = 45;
/** A longer gap than this many market ticks isn't animated across. */
const MAX_TICK_GAP = 3;

export const blockCount = (qty: number, unit: number): number => (qty > 0 ? Math.ceil(qty / unit) : 0);

/** 1, 2, 5, 10, 20, 50… */
export function niceUnit(value: number): number {
  if (value <= 1) return 1;
  const scale = Math.pow(10, Math.floor(Math.log10(value)));
  const lead = value / scale;
  return (lead <= 1 ? 1 : lead <= 2 ? 2 : lead <= 5 ? 5 : 10) * scale;
}

/** Shares per block: a typical rung should be a handful of blocks. The
 * current unit is kept while it still does that, so blocks don't jump. */
export function chooseUnit(sizes: readonly number[], current: number | undefined): number {
  if (sizes.length === 0) return current ?? 1;
  const sorted = [...sizes].sort((a, b) => a - b);
  const typical = sorted[Math.floor(sorted.length / 2)]!;
  if (current !== undefined && typical / current <= 9 && (typical / current >= 1.5 || current === 1)) return current;
  return niceUnit(typical / 5);
}

interface Moving {
  index: number;
  start: number;
  /** Not moving in: only part of it traded, so it flashes where it is. */
  nibble?: boolean;
  /** How many times longer than normal this movement takes. */
  stretch: number;
}

interface Leaving extends Moving {
  kind: 'fill' | 'cancel';
}

interface Level {
  side: Side;
  price: number;
  qty: number;
  arriving: Moving[];
  leaving: Leaving[];
  rankFrom: number;
  rank: number;
  rankAt: number;
  rankStretch: number;
}

interface Book {
  market: Market;
  unit: number;
  ticks: number;
  trades: number;
  nowMs: number;
  levels: Map<string, Level>;
  /** The price marker follows the eating, one trade at a time. */
  price: number;
  steps: { at: number; price: number; stretch: number }[];
  movedAt: number;
  movedStretch: number;
  /** 1 / the book's pace. */
  stretch: number;
  /** When the eating already under way is done. */
  busyUntil: number;
  direction: 1 | -1;
}

export interface BlockView {
  index: number;
  kind: 'rest' | 'arrive' | 'nibble' | 'fill' | 'cancel';
  /** Milliseconds into that movement. */
  age: number;
}

export interface RungView {
  side: Side;
  price: number;
  qty: number;
  /** 0 = best price; fractional while rungs close up. */
  rank: number;
  blocks: BlockView[];
  /** Resting blocks that don't fit. */
  overflow: number;
  /** Share of a block the last one holds. */
  lastShare: number;
  /** Being eaten right now. */
  hit: boolean;
}

export interface LadderView {
  unit: number;
  rungs: RungView[];
  price: number;
  direction: 1 | -1;
  /** Since the price marker last moved. */
  movedAge: number;
  spread: number | undefined;
}

const ease = (t: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
const keyOf = (side: Side, price: number): string => `${side}:${price}`;
const allLevels = (m: Market, side: Side) => depthLevels(side === 'buy' ? m.bids : m.asks, Number.MAX_SAFE_INTEGER);

const rankNow = (l: Level, nowMs: number): number => l.rankFrom + (l.rank - l.rankFrom) * ease((nowMs - l.rankAt) / (SHIFT_MS * l.rankStretch));

function rankLevels(book: Book, nowMs: number): void {
  for (const side of ['buy', 'sell'] as const) {
    const sorted = [...book.levels.values()].filter((l) => l.side === side).sort((a, b) => (side === 'buy' ? b.price - a.price : a.price - b.price));
    sorted.forEach((l, i) => {
      if (l.rank === i) return;
      // A rung seen for the first time starts in place.
      l.rankFrom = l.rank < 0 ? i : rankNow(l, nowMs);
      l.rank = i;
      l.rankAt = nowMs;
      l.rankStretch = book.stretch;
    });
  }
}

const newLevel = (side: Side, price: number): Level => ({ side, price, qty: 0, arriving: [], leaving: [], rankFrom: 0, rank: -1, rankAt: -Infinity, rankStretch: 1 });

function freshBook(m: Market, unit: number, nowMs: number, stretch: number): Book {
  const book: Book = { market: m, unit, ticks: m.ticks, trades: m.trades, nowMs, levels: new Map(), price: m.last, steps: [], movedAt: -Infinity, movedStretch: 1, stretch, busyUntil: 0, direction: m.last >= m.open ? 1 : -1 };
  for (const side of ['buy', 'sell'] as const) {
    for (const level of allLevels(m, side)) book.levels.set(keyOf(side, level.price), { ...newLevel(side, level.price), qty: level.qty });
  }
  rankLevels(book, nowMs);
  return book;
}

/** Works out what happened between the book last seen and `m`. */
function advance(book: Book, m: Market, nowMs: number): void {
  const unit = book.unit;
  const now = new Map<string, { side: Side; price: number; qty: number }>();
  for (const side of ['buy', 'sell'] as const) for (const l of allLevels(m, side)) now.set(keyOf(side, l.price), { side, ...l });

  const fills = (m.tape ?? []).filter((f) => f.n > book.trades);
  // What each rung had that has now traded, in the order it was eaten.
  const eaten = new Map<string, { qty: number; price: number; side: Side }>();
  for (const f of fills) {
    const key = keyOf(f.side, f.price);
    const had = book.levels.get(key)?.qty ?? 0;
    const sofar = eaten.get(key)?.qty ?? 0;
    eaten.set(key, { qty: Math.min(had, sofar + f.qty), price: f.price, side: f.side });
  }
  let toEat = 0;
  for (const [key, e] of eaten) {
    const had = book.levels.get(key)?.qty ?? 0;
    toEat += blockCount(had, unit) - blockCount(had - e.qty, unit);
  }
  const stretch = book.stretch;
  const slowed = stretch > 1;
  const step = Math.min(EAT_STEP_MS, EAT_TOTAL_MS / Math.max(1, toEat)) * stretch;
  // In slow motion new eating waits for the last lot (never by more than one
  // lot's length), so every block is still seen going in order.
  let clock = slowed ? Math.min(Math.max(nowMs, book.busyUntil), nowMs + EAT_TOTAL_MS * stretch) : nowMs;
  // Newer trades overtake any price walk still queued from before.
  if (fills.length > 0) book.steps = slowed ? book.steps.filter((s) => s.at < clock) : [];
  const doneAt = new Map<string, number>();
  for (const [key, e] of eaten) {
    const level = book.levels.get(key);
    if (!level || e.qty === 0) continue;
    const before = blockCount(level.qty, unit);
    const after = blockCount(level.qty - e.qty, unit);
    book.steps.push({ at: clock, price: e.price, stretch });
    // A nibble that takes no whole block still flashes the last one.
    if (before === after) {
      level.arriving.push({ index: before - 1, start: clock, nibble: true, stretch });
      if (slowed) clock += step;
    }
    for (let i = before - 1; i >= after; i--) {
      level.leaving.push({ index: i, start: clock, kind: 'fill', stretch });
      clock += step;
    }
    level.qty -= e.qty;
    doneAt.set(key, clock);
  }
  if (fills.length > 0) {
    book.steps.push({ at: clock, price: m.last, stretch });
    book.busyUntil = clock;
  } else if (m.last !== book.price && book.steps.length === 0) book.steps.push({ at: nowMs, price: m.last, stretch });

  for (const key of new Set([...book.levels.keys(), ...now.keys()])) {
    const target = now.get(key);
    const level = book.levels.get(key) ?? newLevel(target!.side, target!.price);
    book.levels.set(key, level);
    const before = blockCount(level.qty, unit);
    const after = blockCount(target?.qty ?? 0, unit);
    if (after > before) {
      const from = doneAt.get(key) ?? nowMs;
      level.arriving = level.arriving.filter((a) => a.index < before);
      for (let i = before; i < after; i++) {
        let start = from + (i - before) * ARRIVE_STEP_MS * stretch;
        // A slot still waiting to be eaten is refilled only after its flash.
        if (slowed) for (const l of level.leaving) if (l.index === i && l.kind === 'fill') start = Math.max(start, l.start + FLASH_MS * l.stretch);
        level.arriving.push({ index: i, start, stretch });
      }
    } else if (after < before) {
      for (let i = before - 1; i >= after; i--) level.leaving.push({ index: i, start: nowMs, kind: 'cancel', stretch });
      level.arriving = level.arriving.filter((a) => a.index < after);
    }
    level.qty = target?.qty ?? 0;
  }
  book.market = m;
  book.ticks = m.ticks;
  book.trades = m.trades;
}

const lifeOf = (l: Leaving): number => (l.kind === 'fill' ? FLASH_MS + POP_MS : FADE_MS) * l.stretch;

function settle(book: Book, nowMs: number): void {
  for (const [key, level] of book.levels) {
    level.arriving = level.arriving.filter((a) => nowMs - a.start < SLIDE_MS * a.stretch);
    level.leaving = level.leaving.filter((l) => nowMs - l.start < lifeOf(l));
    if (level.qty === 0 && level.leaving.length === 0) book.levels.delete(key);
  }
  while (book.steps.length > 0 && book.steps[0]!.at <= nowMs) {
    const next = book.steps.shift()!;
    if (next.price !== book.price) {
      book.direction = next.price > book.price ? 1 : -1;
      book.movedAt = next.at;
      book.movedStretch = next.stretch;
      book.price = next.price;
    }
  }
  rankLevels(book, nowMs);
}

function viewOf(book: Book, m: Market, rungs: number, nowMs: number): LadderView {
  const out: RungView[] = [];
  for (const level of book.levels.values()) {
    const rank = rankNow(level, nowMs);
    if (rank > rungs - 0.5) continue;
    const count = blockCount(level.qty, book.unit);
    const blocks: BlockView[] = [];
    for (let i = 0; i < Math.min(count, MAX_BLOCKS); i++) {
      const arriving = level.arriving.find((a) => a.index === i);
      if (!arriving) blocks.push({ index: i, kind: 'rest', age: 0 });
      // Not in yet: it follows the blocks ahead of it.
      else if (nowMs >= arriving.start) blocks.push({ index: i, kind: arriving.nibble ? 'nibble' : 'arrive', age: (nowMs - arriving.start) / arriving.stretch });
      // Part-traded blocks are there all along.
      else if (arriving.nibble) blocks.push({ index: i, kind: 'rest', age: 0 });
    }
    for (const l of level.leaving) {
      if (l.index >= MAX_BLOCKS) continue;
      if (nowMs >= l.start) blocks.push({ index: l.index, kind: l.kind, age: (nowMs - l.start) / l.stretch });
      // Still waiting its turn to be eaten.
      else if (l.index >= count || level.arriving.some((a) => a.index === l.index && !a.nibble && nowMs < a.start)) blocks.push({ index: l.index, kind: 'rest', age: 0 });
    }
    const share = level.qty > 0 ? level.qty / book.unit - (count - 1) : 1;
    out.push({
      side: level.side,
      price: level.price,
      qty: level.qty,
      rank,
      blocks,
      overflow: Math.max(0, count - MAX_BLOCKS),
      lastShare: Math.min(1, share),
      hit: level.leaving.some((l) => l.kind === 'fill' && nowMs >= l.start),
    });
  }
  const ask = m.asks[0]?.price;
  const bid = m.bids[0]?.price;
  return {
    unit: book.unit,
    rungs: out,
    price: book.price,
    direction: book.direction,
    movedAge: (nowMs - book.movedAt) / book.movedStretch,
    spread: ask !== undefined && bid !== undefined ? ask - bid : undefined,
  };
}

function wantedUnit(m: Market, settings: LadderSettings, current: number | undefined): number {
  if (settings.blockUnits > 0) return settings.blockUnits;
  const near = [...depthLevels(m.asks, settings.rungs), ...depthLevels(m.bids, settings.rungs)];
  return chooseUnit(near.map((l) => l.qty), current);
}

/** One per canvas: remembers every book it has drawn. */
export class LadderAnimator {
  private books = new Map<string, Book>();

  /** `pace` below 1 stretches whatever starts from now on. Block ages in the
   * view stay on the normal-speed scale, so drawing needn't know. */
  view(key: string, m: Market, settings: LadderSettings, nowMs: number, running = true, pace = 1): LadderView {
    const stretch = 1 / Math.min(1, Math.max(0.01, pace));
    let book = this.books.get(key);
    const unit = wantedUnit(m, settings, book?.unit);
    const changed = book !== undefined && m !== book.market;
    // After a Reset or a jump, or a change made on HOLD (the animation clock
    // is stopped, so nothing could finish moving), just show the book.
    const jumped = book && (m.ticks < book.ticks || m.trades < book.trades || m.ticks - book.ticks > MAX_TICK_GAP || nowMs < book.nowMs || (changed && !running));
    if (!book || jumped) {
      book = freshBook(m, unit, nowMs, stretch);
      this.books.set(key, book);
    } else {
      if (unit !== book.unit) {
        // A new block size: whatever was moving is measured in the old one.
        book.unit = unit;
        for (const level of book.levels.values()) {
          level.arriving = [];
          level.leaving = [];
        }
        book.busyUntil = 0;
      }
      book.stretch = stretch;
      if (changed) advance(book, m, nowMs);
    }
    book.nowMs = nowMs;
    settle(book, nowMs);
    return viewOf(book, m, settings.rungs, nowMs);
  }

  clear(): void {
    this.books.clear();
  }
}

/* ----------------------------------------------------------------- drawing */

const BUY = { fill: '#22c55e', edge: '#86efac', tint: 'rgba(34, 197, 94, 0.14)' };
const SELL = { fill: '#ef4444', edge: '#fca5a5', tint: 'rgba(239, 68, 68, 0.14)' };
const DIM = '#94a3b8';
const FONT = 'system-ui, sans-serif';

function label(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign, weight = 700): void {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(value, x, y);
}

/** One block in its slot. `from` is the direction new blocks come from. */
function drawBlock(ctx: CanvasRenderingContext2D, b: BlockView, x: number, y: number, w: number, h: number, side: Side, from: { x: number; y: number }): void {
  const color = side === 'buy' ? BUY : SELL;
  let alpha = 1;
  let scale = 1;
  let dx = 0;
  let dy = 0;
  let fill = color.fill;
  if (b.kind === 'arrive') {
    const t = b.age / SLIDE_MS;
    const e = ease(t);
    dx = from.x * (1 - e);
    dy = from.y * (1 - e);
    alpha = Math.min(1, t * 2.5);
    // A small swell as it snaps home.
    scale = 1 + 0.18 * Math.sin(Math.max(0, (t - 0.6) / 0.4) * Math.PI);
  } else if (b.kind === 'nibble') {
    if (b.age < FLASH_MS) fill = '#ffffff';
  } else if (b.kind === 'fill') {
    if (b.age < FLASH_MS) {
      fill = '#ffffff';
      scale = 1 + 0.35 * (b.age / FLASH_MS);
    } else {
      const t = (b.age - FLASH_MS) / POP_MS;
      alpha = 1 - t;
      scale = 1.35 * (1 - ease(t));
      // Chips fly off as it goes.
      ctx.globalAlpha = 1 - t;
      ctx.fillStyle = color.edge;
      const reach = Math.max(w, h) * (0.4 + t);
      for (const [cx, cy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) ctx.fillRect(x + w / 2 + cx * reach * 0.7 - 1.2, y + h / 2 + cy * reach * 0.6 - 1.2, 2.4, 2.4);
    }
  } else if (b.kind === 'cancel') {
    alpha = 1 - b.age / FADE_MS;
    scale = 1 - 0.4 * (b.age / FADE_MS);
  }
  if (alpha <= 0 || scale <= 0) {
    ctx.globalAlpha = 1;
    return;
  }
  const bw = w * scale;
  const bh = h * scale;
  ctx.globalAlpha = alpha;
  roundRectPath(ctx, x + dx + (w - bw) / 2, y + dy + (h - bh) / 2, bw, bh, Math.min(3, bw / 4, bh / 4));
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = color.edge;
  ctx.lineWidth = 0.8;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

function priceMarker(ctx: CanvasRenderingContext2D, view: LadderView, value: string, x: number, y: number, size: number): number {
  const color = view.direction > 0 ? BUY.fill : SELL.fill;
  const bump = view.movedAge < 320 ? Math.sin((view.movedAge / 320) * Math.PI) * 0.18 : 0;
  const s = size * (1 + bump);
  ctx.font = `800 ${s}px ${FONT}`;
  const text = `${view.direction > 0 ? '▲' : '▼'} ${value}`;
  const w = ctx.measureText(text).width + s;
  roundRectPath(ctx, x - w / 2, y - s * 0.75, w, s * 1.5, s * 0.4);
  ctx.fillStyle = color;
  ctx.fill();
  label(ctx, text, x, y + 0.5, s, '#0b1220', 'center', 800);
  return w;
}

/** While rungs close up, two can pass through one place: only the one
 * nearest to settled gets its price written, so the text never piles up. */
function labelled(rungs: readonly RungView[]): Set<RungView> {
  const unsettled = (r: RungView): number => Math.abs(r.rank - Math.round(r.rank)) + (r.qty > 0 ? 0 : 0.01);
  const kept = new Set<RungView>();
  for (const r of [...rungs].sort((a, b) => unsettled(a) - unsettled(b))) {
    if (![...kept].some((k) => k.side === r.side && Math.abs(k.rank - r.rank) < 0.85)) kept.add(r);
  }
  return kept;
}

/** Sell rungs above the price line, buy rungs below, best prices meeting it. */
function drawVertical(ctx: CanvasRenderingContext2D, view: LadderView, box: Box, rungs: number, money: (cents: number) => string): void {
  const band = Math.min(24, Math.max(16, box.h * 0.1));
  const rowH = Math.min(34, (box.h - band - 8) / (rungs * 2));
  const priceW = Math.min(62, Math.max(42, box.w * 0.2));
  const overW = 24;
  const x0 = box.x + priceW + 4;
  const gap = 2;
  const slot = Math.min(rowH * 1.5, (box.x + box.w - overW - x0) / MAX_BLOCKS);
  const middle = box.y + box.h / 2;
  const font = Math.max(7.5, Math.min(13, rowH * 0.55));
  const named = labelled(view.rungs);

  for (const r of view.rungs) {
    if (r.rank > rungs - 0.5) continue;
    const dir = r.side === 'sell' ? -1 : 1;
    const y = middle + dir * (band / 2 + (r.rank + 0.5) * rowH);
    const color = r.side === 'buy' ? BUY : SELL;
    if (r.hit || (Math.abs(r.rank) < 0.5 && r.qty > 0)) {
      ctx.fillStyle = r.hit ? 'rgba(250, 204, 21, 0.18)' : color.tint;
      ctx.fillRect(box.x + 2, y - rowH / 2 + 0.5, box.w - 4, rowH - 1);
    }
    if (named.has(r)) label(ctx, money(r.price), box.x + priceW, y, font, color.edge, 'right');
    for (const b of r.blocks) {
      const w = slot - gap;
      const width = r.qty > 0 && b.index === r.blocks.length - 1 && (b.kind === 'rest' || b.kind === 'nibble') && !r.overflow ? w * Math.max(0.35, r.lastShare) : w;
      drawBlock(ctx, b, x0 + b.index * slot, y - rowH / 2 + 2, width, rowH - 4, r.side, { x: slot * 4, y: 0 });
    }
    if (r.overflow > 0) label(ctx, `+${r.overflow}`, x0 + MAX_BLOCKS * slot + 2, y, Math.min(10, font), color.edge, 'left');
  }

  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = view.direction > 0 ? BUY.fill : SELL.fill;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(box.x + 4, middle);
  ctx.lineTo(box.x + box.w - 4, middle);
  ctx.stroke();
  ctx.setLineDash([]);
  const size = Math.min(14, band * 0.58);
  priceMarker(ctx, view, money(view.price), box.x + box.w / 2, middle, size);
  if (view.spread !== undefined && box.w > 190) label(ctx, `spread ${money(view.spread)}`, box.x + box.w - 6, middle - band * 0.28, 7.5, DIM, 'right', 600);
}

/** Price runs left to right: buy columns on the left, sell columns on the
 * right, best prices meeting at the spread in the middle. */
function drawHorizontal(ctx: CanvasRenderingContext2D, view: LadderView, box: Box, rungs: number, money: (cents: number) => string): void {
  const top = Math.min(26, Math.max(18, box.h * 0.16));
  const foot = 16;
  const spreadW = Math.max(10, box.w * 0.035);
  const colW = Math.min(70, (box.w - spreadW - 12) / (rungs * 2));
  const base = box.y + box.h - foot;
  const gap = 2;
  const slot = Math.min(colW * 0.75, (base - box.y - top - 12) / MAX_BLOCKS);
  const middle = box.x + box.w / 2;
  const font = Math.max(6.5, Math.min(11, colW * 0.22));

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(box.x + 6, base + 1);
  ctx.lineTo(box.x + box.w - 6, base + 1);
  ctx.stroke();
  const named = labelled(view.rungs);

  for (const r of view.rungs) {
    if (r.rank > rungs - 0.5) continue;
    const dir = r.side === 'buy' ? -1 : 1;
    const x = middle + dir * (spreadW / 2 + (r.rank + 0.5) * colW);
    const color = r.side === 'buy' ? BUY : SELL;
    const bw = Math.max(4, colW - 6);
    if (r.hit || (Math.abs(r.rank) < 0.5 && r.qty > 0)) {
      ctx.fillStyle = r.hit ? 'rgba(250, 204, 21, 0.18)' : color.tint;
      ctx.fillRect(x - colW / 2 + 0.5, box.y + top, colW - 1, base - box.y - top);
    }
    for (const b of r.blocks) {
      const h = slot - gap;
      const height = r.qty > 0 && b.index === r.blocks.length - 1 && (b.kind === 'rest' || b.kind === 'nibble') && !r.overflow ? h * Math.max(0.35, r.lastShare) : h;
      drawBlock(ctx, b, x - bw / 2, base - 1 - b.index * slot - height, bw, height, r.side, { x: dir * colW * 3, y: 0 });
    }
    if (r.overflow > 0) label(ctx, `+${r.overflow}`, x, base - MAX_BLOCKS * slot - 6, Math.min(10, font + 1), color.edge, 'center');
    if (named.has(r)) label(ctx, money(r.price), x, base + foot / 2 + 1, font, color.edge, 'center');
  }

  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = view.direction > 0 ? BUY.fill : SELL.fill;
  ctx.beginPath();
  ctx.moveTo(middle, box.y + top);
  ctx.lineTo(middle, base);
  ctx.stroke();
  ctx.setLineDash([]);
  priceMarker(ctx, view, money(view.price), middle, box.y + top / 2 + 1, Math.min(14, top * 0.55));
  label(ctx, 'BUYERS', box.x + 8, box.y + top / 2 + 1, 8, BUY.fill, 'left', 800);
  label(ctx, 'SELLERS', box.x + box.w - 8, box.y + top / 2 + 1, 8, SELL.fill, 'right', 800);
}

export function drawOrderBlocks(ctx: CanvasRenderingContext2D, view: LadderView, box: Box, settings: LadderSettings, money: (cents: number) => string): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x, box.y, box.w, box.h);
  ctx.clip();
  // Fewer rungs than asked for if the card is too small to read them.
  if (settings.layout === 'horizontal') drawHorizontal(ctx, view, box, Math.min(settings.rungs, Math.max(MIN_RUNGS, Math.floor(box.w / 44))), money);
  else drawVertical(ctx, view, box, Math.min(settings.rungs, Math.max(MIN_RUNGS, Math.floor((box.h - 24) / 20))), money);
  ctx.restore();
}
