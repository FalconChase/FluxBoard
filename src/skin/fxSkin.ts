/** The Currency Exchange card: the live rate, how the quote currency's value
 * has moved, the tug-of-war between the two, and a peg's reserves. */
import type { RuntimeState } from '../core/NodeRuntimeState';
import { currencySymbol, formatPeso } from '../core/money';
import { formatRate, fxBroken, fxHistory, fxRate, fxReserves, fxSettings } from '../core/nodes/fx';
import type { NodeDef } from '../core/types';
import type { Point } from '../floor/bezier';
import { numberInText, numberStyleOf, type NumberDrawContext } from './numberAnimator';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const TEXT = '#e2e8f0';
const DIM = '#94a3b8';
const UP = '#22c55e';
const DOWN = '#ef4444';
const BASE = '#38bdf8';
const QUOTE = '#fbbf24';

/** A move of this size takes the rope's flag all the way to one end. */
const ROPE_FULL = Math.log(1.6);

/** Where the flag sits, -1 (quote side won) to 1 (base side won): more quote
 * units per base means the base is pulling harder. */
export function ropePull(rate: number, start: number): number {
  return Math.max(-1, Math.min(1, Math.log(rate / start) / ROPE_FULL));
}

/** What the card's line plots: the quote currency's value against its start,
 * 100 = where it began, so a falling line is always a weakening currency. */
export const quoteValueIndex = (rate: number, start: number): number => (start / rate) * 100;

function text(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'left', weight = 600): void {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(value, x, y);
}

function box(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawFxCard(
  ctx: CanvasRenderingContext2D,
  node: NodeDef,
  state: RuntimeState,
  topLeft: Point,
  zoom: number,
  w: number,
  h: number,
  numbers?: NumberDrawContext,
): void {
  const s = fxSettings(node.config);
  const rate = fxRate(node, state);
  const broken = fxBroken(state);
  const base = currencySymbol(s.base).trim();
  const quote = currencySymbol(s.quote).trim();
  const change = quoteValueIndex(rate, s.rate) - 100;
  const moveColor = change > 0.005 ? UP : change < -0.005 ? DOWN : TEXT;

  ctx.save();
  ctx.translate(topLeft.x, topLeft.y);
  ctx.scale(zoom, zoom);
  box(ctx, 0, 0, w, h, 10);
  ctx.fillStyle = '#0f172a';
  ctx.fill();
  ctx.strokeStyle = s.mode === 'peg' && broken ? DOWN : '#334155';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Header: the pair and what is holding the rate.
  const own = typeof node.config.title === 'string' ? node.config.title.trim() : '';
  text(ctx, own || `${base} / ${quote}`, 12, 16, 13, TEXT, 'left', 700);
  const mode = s.mode === 'peg' ? (broken ? 'PEG BROKEN' : 'PEGGED') : s.mode === 'pressure' ? 'FLOATING' : 'RATE';
  const modeColor = mode === 'PEG BROKEN' ? DOWN : mode === 'PEGGED' ? QUOTE : DIM;
  text(ctx, mode, w - 12, 16, 11, modeColor, 'right', 800);

  // The rate, as large as the card allows.
  const big = Math.max(18, Math.min(34, h * 0.14));
  const rateY = 28 + big / 2;
  const lead = `${base}1 = `;
  text(ctx, lead, 12, rateY, big * 0.7, DIM, 'left', 700);
  const leadW = ctx.measureText(lead).width;
  const shown = formatRate(rate, s.quote);
  const style = numberStyleOf(node.config.numberStyle);
  if (numbers && (style || typeof state.cuePopSeq === 'number')) {
    numbers.animator.drawAnimatedNumber(ctx, `fx:${node.id}`, shown, numberInText(shown)?.value ?? NaN, 12 + leadW, rateY, {
      align: 'left',
      baseline: 'middle',
      font: `800 ${big}px ${FONT}`,
      color: TEXT,
      elapsedMs: numbers.elapsedMs,
      style,
      state,
    });
  } else text(ctx, shown, 12 + leadW, rateY, big, TEXT, 'left', 800);
  const noteY = rateY + big / 2 + 10;
  const note = Math.abs(change) < 0.005 ? `${quote} unchanged` : `${quote} ${change > 0 ? '▲ stronger' : '▼ weaker'} ${Math.abs(change).toFixed(1)}%`;
  text(ctx, note, 12, noteY, 12, moveColor, 'left', 700);

  const ropeY = h - 24;
  const top = noteY + 14;
  const bottom = ropeY - 22;
  const tankW = s.mode === 'peg' ? Math.max(54, Math.min(90, w * 0.2)) : 0;
  const right = w - 12 - (tankW ? tankW + 10 : 0);

  // The line: the quote currency's value, 100 where it started.
  if (bottom - top > 20) {
    const values = fxHistory(state).map((r) => quoteValueIndex(r, s.rate));
    const points = [100, ...values];
    const spread = Math.max(5, ...points.map((v) => Math.abs(v - 100))) * 1.15;
    const yOf = (v: number): number => (top + bottom) / 2 - ((v - 100) / spread) * ((bottom - top) / 2);
    ctx.beginPath();
    ctx.setLineDash([4, 4]);
    ctx.moveTo(12, yOf(100));
    ctx.lineTo(right, yOf(100));
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    points.forEach((v, i) => {
      const x = 12 + ((right - 12) * i) / Math.max(1, points.length - 1);
      if (i === 0) ctx.moveTo(x, yOf(v));
      else ctx.lineTo(x, yOf(v));
    });
    ctx.strokeStyle = moveColor === TEXT ? BASE : moveColor;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.stroke();
    text(ctx, `value of ${quote}`, right, top + 5, 10, DIM, 'right', 600);
  }

  // The tank: what is left to defend the peg with.
  if (tankW && bottom - top > 20) {
    const x = w - 12 - tankW;
    const held = fxReserves(node, state);
    const full = Math.max(1, s.reserves, held);
    const level = held / full;
    const tankH = bottom - top - 14;
    box(ctx, x, top, tankW, tankH, 6);
    ctx.strokeStyle = DIM;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    if (level > 0) {
      const fill = Math.max(2, (tankH - 4) * level);
      box(ctx, x + 2, top + tankH - 2 - fill, tankW - 4, fill, Math.min(4, fill / 2));
      ctx.fillStyle = level > 0.25 ? BASE : DOWN;
      ctx.fill();
    }
    text(ctx, formatPeso(held, currencySymbol(s.base)), x + tankW / 2, top + tankH / 2, 11, '#ffffff', 'center', 800);
    text(ctx, 'reserves', x + tankW / 2, bottom - 5, 10, DIM, 'center', 600);
  }

  // The rope: base on the left, quote on the right, the flag drawn toward
  // whichever is winning.
  const left = 40;
  const end = w - 40;
  const mid = (left + end) / 2;
  const flagX = mid - ropePull(rate, s.rate) * ((end - left) / 2);
  text(ctx, base, 20, ropeY, 15, BASE, 'center', 800);
  text(ctx, quote, w - 20, ropeY, 15, QUOTE, 'center', 800);
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(left, ropeY);
  ctx.lineTo(flagX, ropeY);
  ctx.strokeStyle = BASE;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(flagX, ropeY);
  ctx.lineTo(end, ropeY);
  ctx.strokeStyle = QUOTE;
  ctx.stroke();
  ctx.fillStyle = '#334155';
  ctx.fillRect(mid - 1, ropeY - 8, 2, 16);
  ctx.beginPath();
  ctx.moveTo(flagX, ropeY - 2);
  ctx.lineTo(flagX - 8, ropeY - 15);
  ctx.lineTo(flagX + 8, ropeY - 15);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();
}
