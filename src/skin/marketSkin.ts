/**
 * Drawing for the market nodes: the Order Book's chart card (candles or
 * line, optional depth ladder), the Agent's balance readout and the order
 * tokens on their paths. A view of the Logic layer's state only.
 */
import type { NodeDef } from '../core/types';
import type { RuntimeState } from '../core/NodeRuntimeState';
import { cueView } from '../core/cues';
import { bookPace, createMarket, depthLevels, formatMarket, marketSettings, marketSymbol, type Candle, type Market } from '../core/market';
import { AGENT_ROLES, agentHoldings, agentIsAuto, agentRoleOf } from '../core/nodes/agent';
import { formatLeverage, type Liquidation, type MarginView } from '../core/nodes/margin';
import { NODE_RADIUS } from '../floor/floorLayout';
import type { Point } from '../floor/bezier';
import { roundRectPath } from './canvasUtil';
import { numberInText, numberStyleOf, type NumberDrawContext } from './numberAnimator';
import { drawOrderBlocks, ladderSettings, type LadderAnimator, type LadderSettings } from './orderBlocks';

export type CardSide = 'above' | 'below' | 'left' | 'right';
export type ChartStyle = 'candles' | 'line';

export const CARD_LIMITS = { minW: 240, maxW: 900, minH: 150, maxH: 600, defaultW: 380, defaultH: 230 } as const;
const CARD_GAP = NODE_RADIUS + 14;

export interface CardRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const clamp = (v: unknown, lo: number, hi: number, fallback: number): number =>
  Math.min(hi, Math.max(lo, typeof v === 'number' && Number.isFinite(v) ? v : fallback));

export function cardSideOf(config: Record<string, unknown>): CardSide {
  const side = config.cardSide;
  return side === 'below' || side === 'left' || side === 'right' ? side : 'above';
}

/** The chart card's place in world units, beside its node. */
/** How far a sections card's left edge sits left of its node (its top is just under the node). */
const SECTIONS_CARD_LEFT = 40;

export function marketCardRect(node: Point, config: Record<string, unknown>): CardRect {
  // A Multi-Section Graph sizes its own card from its sections and periods
  // (sectionsCard.ts), far past the usual limits.
  const own = config.cardUnbounded === true;
  const w = own ? clamp(config.cardWidth, 60, 40000, CARD_LIMITS.defaultW) : clamp(config.cardWidth, CARD_LIMITS.minW, CARD_LIMITS.maxW, CARD_LIMITS.defaultW);
  const h = own ? clamp(config.cardHeight, 60, 6000, CARD_LIMITS.defaultH) : clamp(config.cardHeight, CARD_LIMITS.minH, CARD_LIMITS.maxH, CARD_LIMITS.defaultH);
  // A graph of sections grows a column per period and its sections can be
  // dragged taller: it is pinned by its top-left corner under the node (where
  // the port dots are) and grows right and down, whatever side is set.
  if (own) return { x: node.x - SECTIONS_CARD_LEFT, y: node.y + CARD_GAP, w, h };
  switch (cardSideOf(config)) {
    case 'above':
      return { x: node.x - w / 2, y: node.y - CARD_GAP - h, w, h };
    case 'below':
      return { x: node.x - w / 2, y: node.y + CARD_GAP, w, h };
    case 'left':
      return { x: node.x - CARD_GAP - w, y: node.y - h / 2, w, h };
    case 'right':
      return { x: node.x + CARD_GAP, y: node.y - h / 2, w, h };
  }
}

/** The corner that is dragged to resize: the one furthest from the node. */
export function cardHandlePoint(node: Point, config: Record<string, unknown>): Point {
  const r = marketCardRect(node, config);
  const side = cardSideOf(config);
  return { x: side === 'left' ? r.x : r.x + r.w, y: side === 'above' ? r.y : r.y + r.h };
}

/** The card size that puts the resize corner at `point`. */
export function cardSizeFor(node: Point, config: Record<string, unknown>, point: Point): { cardWidth: number; cardHeight: number } {
  const side = cardSideOf(config);
  // Centred cards grow both ways; side cards grow away from the node.
  const w = side === 'above' || side === 'below' ? Math.abs(point.x - node.x) * 2 : Math.abs(point.x - node.x) - CARD_GAP;
  const h = side === 'above' ? node.y - CARD_GAP - point.y : side === 'below' ? point.y - node.y - CARD_GAP : Math.abs(point.y - node.y) * 2;
  return {
    cardWidth: Math.round(clamp(w, CARD_LIMITS.minW, CARD_LIMITS.maxW, CARD_LIMITS.defaultW)),
    cardHeight: Math.round(clamp(h, CARD_LIMITS.minH, CARD_LIMITS.maxH, CARD_LIMITS.defaultH)),
  };
}

export function marketOf(node: NodeDef, state: RuntimeState): Market {
  return (state.market as Market | undefined) ?? createMarket(marketSettings(node.config), node.id);
}

const UP = '#22c55e';
const DOWN = '#ef4444';
const TEXT = '#e2e8f0';
const DIM = '#94a3b8';
const GRID = 'rgba(148, 163, 184, 0.16)';
const FONT = 'system-ui, sans-serif';

function text(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'left', weight = 500): void {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(value, x, y);
}

/** What the Order Blocks ladder needs to animate. */
export interface LadderClock {
  animator: LadderAnimator;
  /** Animated numbers (numberAnimator.ts); the card's price follows the
   * node's `numberStyle` when this is given. */
  numbers?: NumberDrawContext['animator'];
  nowMs: number;
  running: boolean;
}

/** Where the chart and the ladder go inside a card. */
export function cardLayout(w: number, h: number, settings: LadderSettings, showDepth: boolean): { chart: CardRect | undefined; ladder: CardRect | undefined } {
  const body = { x: 0, y: 48, w, h: h - 48 };
  if (settings.view === 'ladder') return { chart: undefined, ladder: body };
  const full = { x: 0, y: 52, w, h: h - 52 - 10 };
  if (!showDepth) return { chart: full, ladder: undefined };
  if (settings.style === 'blocks' && settings.layout === 'horizontal') {
    // Sideways rungs need the width: the ladder goes under the chart.
    const ladderH = Math.round(body.h * 0.64);
    return { chart: { ...full, h: h - ladderH - 52 - 4 }, ladder: { x: 0, y: h - ladderH, w, h: ladderH } };
  }
  const ladderW = settings.style === 'blocks' ? Math.round(w * 0.46) : Math.min(112, Math.round(w * 0.3));
  return { chart: { ...full, w: w - ladderW }, ladder: { x: w - ladderW, y: 48, w: ladderW, h: h - 48 } };
}

/** Draws the card at `topLeft` (screen pixels), `zoom` screen pixels per
 * world unit; everything inside is laid out in world units. */
export function drawMarketCard(ctx: CanvasRenderingContext2D, node: NodeDef, state: RuntimeState, topLeft: Point, zoom: number, w: number, h: number, clock: LadderClock): void {
  const m = marketOf(node, state);
  // A Timeline cue's view settings sit over the node's own.
  const config: NodeDef['config'] = { ...node.config, ...cueView(state) };
  const sym = marketSymbol(config);
  const money = (cents: number): string => formatMarket(cents, sym);
  const symbol = typeof config.symbol === 'string' && config.symbol.trim() ? config.symbol.trim() : 'ACME';
  const settings = ladderSettings(config);
  const layout = cardLayout(w, h, settings, config.showDepth !== false);
  const style: ChartStyle = config.chartStyle === 'line' ? 'line' : 'candles';

  ctx.save();
  ctx.translate(topLeft.x, topLeft.y);
  ctx.scale(zoom, zoom);
  roundRectPath(ctx, 0, 0, w, h, 10);
  ctx.fillStyle = '#0b1220';
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = '#334155';
  ctx.stroke();
  ctx.clip();

  const open = m.open ?? m.candles[0]!.o;
  const change = open > 0 ? ((m.last - open) / open) * 100 : 0;
  const changeColor = change >= 0 ? UP : DOWN;

  // Header: name and current price, then the change since Day 1 and the
  // units traded since Day 1.
  text(ctx, symbol, 10, 17, 13, TEXT, 'left', 700);
  const nameW = ctx.measureText(symbol).width;
  const price = money(m.last);
  const priceStyle = numberStyleOf(node.config.numberStyle);
  if (clock.numbers && (priceStyle || typeof state.cuePopSeq === 'number')) {
    clock.numbers.drawAnimatedNumber(ctx, `price:${node.id}`, price, numberInText(price)?.value ?? NaN, 18 + nameW, 17, {
      align: 'left',
      baseline: 'middle',
      font: `800 18px ${FONT}`,
      color: changeColor,
      elapsedMs: clock.nowMs,
      style: priceStyle,
      state,
    });
  } else text(ctx, price, 18 + nameW, 17, 18, changeColor, 'left', 800);
  const sign = m.last >= open ? '+' : '-';
  const delta = `${m.last >= open ? '▲' : '▼'} ${sign}${money(Math.abs(m.last - open))} (${sign}${Math.abs(change).toFixed(2)}%)`;
  text(ctx, delta, 10, 37, 11, changeColor, 'left', 700);
  const deltaW = ctx.measureText(delta).width;
  text(ctx, `Vol ${m.volume.toLocaleString('en-US')}`, 22 + deltaW, 37, 11, TEXT, 'left', 600);
  const pace = bookPace(config, state);
  ctx.font = `800 18px ${FONT}`;
  const priceEnd = 18 + nameW + ctx.measureText(money(m.last)).width;
  drawHeaderTags(ctx, w, priceEnd, config.simulator === true, pace < 1 && config.showPaceBadge !== false ? pace : undefined);

  if (layout.chart) drawChart(ctx, m, layout.chart, { style, change, money, simulated: config.simulator === true });
  if (layout.ladder) {
    if (layout.ladder.y > 48) {
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(layout.ladder.x, layout.ladder.y);
      ctx.lineTo(layout.ladder.x + layout.ladder.w, layout.ladder.y);
      ctx.stroke();
    }
    if (settings.style === 'bars') drawLadder(ctx, m, layout.ladder, money);
    else {
      const view = clock.animator.view(node.id, m, settings, clock.nowMs, clock.running, pace);
      if (layout.ladder.w < w) {
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(layout.ladder.x, layout.ladder.y);
        ctx.lineTo(layout.ladder.x, layout.ladder.y + layout.ladder.h);
        ctx.stroke();
      }
      text(ctx, `1 block = ${view.unit.toLocaleString('en-US')} sh`, w - 10, 37, 9, DIM, 'right', 700);
      drawOrderBlocks(ctx, view, layout.ladder, settings, money);
      if (view.rungs.length === 0) text(ctx, 'Waiting for orders', layout.ladder.x + layout.ladder.w / 2, layout.ladder.y + layout.ladder.h * 0.3, 11, DIM, 'center', 600);
    }
  }
  ctx.restore();
}

/** The header's right corner: the slow-motion badge, then "SIMULATOR" beside
 * it while there is room clear of the price (which ends at `priceEnd`). */
function drawHeaderTags(ctx: CanvasRenderingContext2D, w: number, priceEnd: number, simulator: boolean, pace: number | undefined): void {
  let right = w - 10;
  if (pace !== undefined) {
    ctx.font = `800 8px ${FONT}`;
    const long = `SLOW-MO ${pace}×`;
    const value = right - ctx.measureText(long).width - 10 > priceEnd + 6 ? long : `${pace}×`;
    const width = ctx.measureText(value).width + 10;
    roundRectPath(ctx, right - width, 10, width, 14, 7);
    ctx.fillStyle = '#facc15';
    ctx.fill();
    text(ctx, value, right - width / 2, 17.5, 8, '#0b1220', 'center', 800);
    right -= width + 6;
  }
  if (!simulator) return;
  ctx.font = `700 8px ${FONT}`;
  if (pace === undefined || right - ctx.measureText('SIMULATOR').width > priceEnd + 6) text(ctx, 'SIMULATOR', right, 17, 8, DIM, 'right', 700);
}

function drawChart(ctx: CanvasRenderingContext2D, m: Market, area: CardRect, o: { style: ChartStyle; change: number; money: (cents: number) => string; simulated: boolean }): void {
  const { style, change, money } = o;
  const changeColor = change >= 0 ? UP : DOWN;
  const axisW = 46;
  const plot = { x: 10, y: area.y, w: area.w - 10 - axisW - 4, h: area.h };
  const slot = 8;
  const count = Math.max(2, Math.floor(plot.w / slot));
  const candles: Candle[] = m.candles.slice(-count);

  let hi = Math.max(...candles.map((c) => c.h));
  let lo = Math.min(...candles.map((c) => c.l));
  const pad = Math.max((hi - lo) * 0.12, hi * 0.005, 1);
  hi += pad;
  lo -= pad;
  const volumeH = plot.h * 0.16;
  const priceH = plot.h - volumeH - 4;
  const yOf = (p: number): number => plot.y + ((hi - p) / (hi - lo)) * priceH;
  const xOf = (i: number): number => plot.x + (count - candles.length + i) * (plot.w / count) + plot.w / count / 2;

  ctx.lineWidth = 1;
  for (let i = 0; i <= 3; i++) {
    const p = hi - ((hi - lo) * i) / 3;
    const y = yOf(p);
    ctx.strokeStyle = GRID;
    ctx.beginPath();
    ctx.moveTo(plot.x, y);
    ctx.lineTo(plot.x + plot.w, y);
    ctx.stroke();
    text(ctx, money(Math.round(p)), plot.x + plot.w + 4, y, 9, DIM);
  }

  const maxVol = Math.max(1, ...candles.map((c) => c.v));
  const body = Math.max(2, plot.w / count - 2.5);
  candles.forEach((c, i) => {
    const x = xOf(i);
    const color = c.c >= c.o ? UP : DOWN;
    const vh = (c.v / maxVol) * volumeH;
    ctx.fillStyle = c.c >= c.o ? 'rgba(34, 197, 94, 0.35)' : 'rgba(239, 68, 68, 0.35)';
    ctx.fillRect(x - body / 2, plot.y + plot.h - vh, body, vh);
    if (style !== 'candles') return;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x, yOf(c.h));
    ctx.lineTo(x, yOf(c.l));
    ctx.stroke();
    ctx.fillStyle = color;
    const top = yOf(Math.max(c.o, c.c));
    ctx.fillRect(x - body / 2, top, body, Math.max(1.2, yOf(Math.min(c.o, c.c)) - top));
  });

  if (style === 'line') {
    const points = candles.map((c, i) => ({ x: xOf(i), y: yOf(c.c) }));
    const trace = (): void => {
      ctx.beginPath();
      points.forEach((p, i) => {
        if (i === 0) return ctx.moveTo(p.x, p.y);
        const before = points[i - 1]!;
        const mid = (before.x + p.x) / 2;
        ctx.bezierCurveTo(mid, before.y, mid, p.y, p.x, p.y);
      });
    };
    if (points.length > 1) {
      const fill = ctx.createLinearGradient(0, plot.y, 0, plot.y + priceH);
      fill.addColorStop(0, change >= 0 ? 'rgba(34, 197, 94, 0.35)' : 'rgba(239, 68, 68, 0.35)');
      fill.addColorStop(1, 'rgba(15, 23, 42, 0)');
      trace();
      ctx.lineTo(points[points.length - 1]!.x, plot.y + priceH);
      ctx.lineTo(points[0]!.x, plot.y + priceH);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      trace();
      ctx.strokeStyle = changeColor;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
  }

  // Last price marker.
  const lastY = yOf(m.last);
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = changeColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(plot.x, lastY);
  ctx.lineTo(plot.x + plot.w, lastY);
  ctx.stroke();
  ctx.setLineDash([]);
  roundRectPath(ctx, plot.x + plot.w + 1, lastY - 7, axisW - 2, 14, 3);
  ctx.fillStyle = changeColor;
  ctx.fill();
  text(ctx, money(m.last), plot.x + plot.w + 4, lastY + 0.5, 9, '#0b1220', 'left', 700);

  if (m.volume === 0 && !o.simulated) {
    const waiting = m.bids.length + m.asks.length === 0 ? 'Waiting for orders' : 'No trades yet';
    text(ctx, waiting, plot.x + plot.w / 2, plot.y + priceH / 2 - 14, 12, DIM, 'center', 600);
  }
}

function drawLadder(ctx: CanvasRenderingContext2D, m: Market, box: CardRect, money: (cents: number) => string): void {
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(box.x, box.y);
  ctx.lineTo(box.x, box.y + box.h);
  ctx.stroke();
  const rows = Math.max(2, Math.min(6, Math.floor((box.h - 34) / 28)));
  const asks = depthLevels(m.asks, rows);
  const bids = depthLevels(m.bids, rows);
  const max = Math.max(1, ...asks.map((l) => l.qty), ...bids.map((l) => l.qty));
  const rowH = Math.min(15, (box.h - 34) / (rows * 2));
  const middle = box.y + 14 + rows * rowH + 7;
  text(ctx, 'PRICE', box.x + 7, box.y + 6, 8, DIM, 'left', 700);
  text(ctx, 'SIZE', box.x + box.w - 7, box.y + 6, 8, DIM, 'right', 700);
  const row = (level: { price: number; qty: number }, y: number, color: string, tint: string): void => {
    const width = (level.qty / max) * (box.w - 8);
    ctx.fillStyle = tint;
    ctx.fillRect(box.x + box.w - 4 - width, y - rowH / 2 + 1, width, rowH - 2);
    text(ctx, money(level.price), box.x + 7, y, 9, color, 'left', 600);
    text(ctx, String(level.qty), box.x + box.w - 7, y, 9, TEXT, 'right');
  };
  asks.forEach((l, i) => row(l, middle - 7 - (i + 0.5) * rowH, DOWN, 'rgba(239, 68, 68, 0.22)'));
  bids.forEach((l, i) => row(l, middle + 7 + (i + 0.5) * rowH, UP, 'rgba(34, 197, 94, 0.22)'));
  const spread = asks[0] && bids[0] ? `spread ${money(asks[0].price - bids[0].price)}` : 'no spread';
  text(ctx, spread, box.x + box.w / 2, middle, 8.5, DIM, 'center', 600);
}

/** The resize grip, shown while the Order Book is selected. */
export function drawCardHandle(ctx: CanvasRenderingContext2D, at: Point, zoom: number): void {
  const r = Math.max(4, 6 * zoom);
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#2563eb';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.rect(at.x - r, at.y - r, r * 2, r * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

const ACTION_BADGE: Record<string, { label: string; color: string }> = {
  buy: { label: 'BUY', color: '#16a34a' },
  sell: { label: 'SELL', color: '#dc2626' },
  post: { label: 'LIMIT ORDERS', color: '#4f46e5' },
  wait: { label: 'WAIT', color: '#64748b' },
};

/** A margin trader's loan, as the readout shows it. */
export interface MarginBadge {
  view: MarginView;
  liquidation: Liquidation | undefined;
  /** Wall clock for the warning's flash. */
  elapsedMs: number;
}

function pill(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, size: number, fill: string, color: string, stroke?: string, animate?: { numbers: NumberDrawContext; key: string; state: RuntimeState; style: ReturnType<typeof numberStyleOf> }): void {
  ctx.font = `700 ${size}px ${FONT}`;
  const w = ctx.measureText(value).width + size;
  const h = size * 1.55;
  roundRectPath(ctx, x - w / 2, y - h / 2, w, h, h / 2);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  if (animate) {
    animate.numbers.animator.drawAnimatedNumber(ctx, animate.key, value, numberInText(value)?.value ?? NaN, x, y + 0.5, {
      align: 'center',
      baseline: 'middle',
      font: `700 ${size}px ${FONT}`,
      color,
      elapsedMs: animate.numbers.elapsedMs,
      style: animate.style,
      state: animate.state,
    });
  } else text(ctx, value, x, y + 0.5, size, color, 'center', 700);
}

/** What the Agent owns under it (in its Order Book's unit), its role and mode
 * below that, and its latest move above it. */
export function drawAgentReadout(
  ctx: CanvasRenderingContext2D,
  node: NodeDef,
  state: RuntimeState,
  book: { node: NodeDef; state: RuntimeState } | undefined,
  center: Point,
  radius: number,
  zoom: number,
  margin?: MarginBadge,
  numbers?: NumberDrawContext,
): void {
  if (zoom < 0.35) return;
  // A margin call is shown even on an Agent whose holdings are hidden.
  if (margin?.liquidation) drawMarginCall(ctx, margin, book ? marketSymbol(book.node.config) : '', center, radius, zoom);
  if (node.config.hideBadge === true) return;
  const held = agentHoldings(node.id, node.config, state, book?.state.market as Market | undefined);
  const sym = book ? marketSymbol(book.node.config) : '';
  const size = Math.max(8, 10.5 * zoom);
  const auto = agentIsAuto(node.config, state);
  ctx.save();
  const style = numberStyleOf(node.config.numberStyle);
  const animate = numbers && (style || typeof state.cuePopSeq === 'number') ? { numbers, key: `holdings:${node.id}`, state, style } : undefined;
  pill(ctx, `${formatMarket(held.cash, sym)} · ${held.shares} sh`, center.x, center.y + radius + size * 1.2, size, '#ffffff', '#0f172a', '#334155', animate);
  const title = typeof node.config.title === 'string' && node.config.title.trim() ? node.config.title.trim() : AGENT_ROLES[agentRoleOf(node.config)].label;
  pill(ctx, `${title} · ${auto ? 'AUTO' : 'MANUAL'}`, center.x, center.y + radius + size * 3, size * 0.85, 'rgba(15, 23, 42, 0.8)', '#e2e8f0');
  const badge = !book ? { label: 'NO BOOK', color: '#b45309' } : ACTION_BADGE[String(state.action)];
  if (badge && !margin?.liquidation) pill(ctx, badge.label, center.x, center.y - radius - size, size * 0.9, badge.color, '#ffffff');
  if (margin && margin.view.borrowed > 0 && !margin.liquidation) {
    const { view } = margin;
    const price = view.liqPrice === undefined ? 'covered by cash' : `liq ${formatMarket(view.liqPrice, sym)}`;
    // Nothing bought yet: there is no leverage to quote.
    pill(ctx, view.shares === 0 ? `borrowed ${formatMarket(view.borrowed, sym)}` : `${formatLeverage(view.leverage)} · ${price}`, center.x, center.y + radius + size * 4.8, size, '#fef3c7', '#92400e', '#f59e0b');
  }
  ctx.restore();
}

/** The flashing MARGIN CALL warning, then what came of it. */
function drawMarginCall(ctx: CanvasRenderingContext2D, margin: MarginBadge, sym: string, center: Point, radius: number, zoom: number): void {
  const liq = margin.liquidation!;
  const size = Math.max(9, 12 * zoom);
  const y = center.y - radius - size * 1.1;
  ctx.save();
  if (liq.stage === 'closed') {
    pill(ctx, 'LIQUIDATED', center.x, y, size, '#7f1d1d', '#ffffff', '#fecaca');
    const result = liq.shortfall > 0 ? `${formatMarket(liq.shortfall, sym)} unpaid` : 'loan repaid';
    pill(ctx, result, center.x, center.y + radius + size * 4.4, size * 0.9, '#fee2e2', '#7f1d1d', '#dc2626');
  } else {
    const lit = margin.elapsedMs % 600 < 360;
    const beat = (margin.elapsedMs % 900) / 900;
    ctx.globalAlpha = 0.7 * (1 - beat);
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = Math.max(1.5, 3 * zoom);
    ctx.beginPath();
    ctx.arc(center.x, center.y, radius * (1.15 + beat * 0.8), 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    pill(ctx, '\u26A0 MARGIN CALL', center.x, y, size, lit ? '#dc2626' : '#fbbf24', lit ? '#ffffff' : '#450a0a', '#ffffff');
    pill(ctx, liq.stage === 'selling' ? 'forced sell' : 'repaying lender', center.x, center.y + radius + size * 4.4, size * 0.9, '#fee2e2', '#7f1d1d', '#dc2626');
  }
  ctx.restore();
}

export const ORDER_COLORS: Record<string, string> = { 'order-buy': '#16a34a', 'order-sell': '#dc2626', 'order-post': '#4f46e5', 'order-liquidate': '#b91c1c', 'order-block-buy': '#15803d', 'order-block-sell': '#b91c1c' };
const ORDER_LABELS: Record<string, string> = { 'order-buy': 'BUY', 'order-sell': 'SELL', 'order-post': 'LIMIT', 'order-liquidate': 'FORCED SELL', 'order-block-buy': 'BLOCK BUY', 'order-block-sell': 'BLOCK SELL' };

export const isOrderType = (type: string): boolean => type in ORDER_COLORS;

/** An order on its way: a pulsing BUY, SELL or LIMIT label. */
export function drawOrderToken(ctx: CanvasRenderingContext2D, at: Point, zoom: number, type: string, elapsedMs: number): void {
  const color = ORDER_COLORS[type] ?? '#4f46e5';
  const label = ORDER_LABELS[type] ?? 'ORDER';
  // Resting orders are quieter than ones that are about to trade.
  const resting = type === 'order-post';
  const size = Math.max(7, (resting ? 8 : 10.5) * zoom);
  const beat = (elapsedMs % 700) / 700;
  ctx.save();
  ctx.font = `800 ${size}px ${FONT}`;
  const w = ctx.measureText(label).width + size * 1.2;
  const h = size * 1.7;
  if (!resting) {
    const grow = h * 0.4 * beat;
    ctx.globalAlpha = 0.6 * (1 - beat);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, 2 * zoom);
    roundRectPath(ctx, at.x - w / 2 - grow, at.y - h / 2 - grow, w + grow * 2, h + grow * 2, h / 2 + grow);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  roundRectPath(ctx, at.x - w / 2, at.y - h / 2, w, h, h / 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1, 1.4 * zoom);
  ctx.stroke();
  text(ctx, label, at.x, at.y + 0.5, size, '#ffffff', 'center', 800);
  ctx.restore();
}
