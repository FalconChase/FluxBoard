/** Small, flat drawings of the things that move in a money story: coins,
 * bills, papers and contracts. Drawn at the origin; `r` is the packet's size
 * in screen pixels, the same measure a round packet uses for its radius. */
import type { FigureLook } from './styles/figureParts';
import { darkenHex, roundRectPath } from './canvasUtil';
import { MARKET_SHAPES, drawMarketItem, type MarketShape } from './marketItems';
import { PERSON_SHAPES, drawPerson, isPersonShape, type PersonShape } from './people';
import type { Gait } from './peopleRig';

type PaperShape = 'coin' | 'bill' | 'paper' | 'contract';
export type MiniShape = PaperShape | MarketShape | PersonShape;
export const MINI_SHAPES: readonly MiniShape[] = ['coin', 'bill', 'paper', 'contract', ...MARKET_SHAPES, ...PERSON_SHAPES];

export const isMiniShape = (shape: string): shape is MiniShape => (MINI_SHAPES as readonly string[]).includes(shape);

const PAGE = '#f6f3ec';
const INK = '#8b8f99';
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** A currency sign short enough to sit on a coin. */
function stamp(ctx: CanvasRenderingContext2D, sign: string, size: number, color: string): void {
  const text = sign.trim().slice(0, 3);
  ctx.fillStyle = color;
  ctx.font = `800 ${text.length > 1 ? size * 0.62 : size}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 0, size * 0.06);
}

function disc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
}

function coin(ctx: CanvasRenderingContext2D, r: number, color: string, sign: string): void {
  const rim = darkenHex(color, 0.35);
  disc(ctx, 0, 0, r);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = Math.max(1, r * 0.14);
  ctx.strokeStyle = rim;
  ctx.stroke();
  disc(ctx, 0, 0, r * 0.68);
  ctx.lineWidth = Math.max(0.5, r * 0.08);
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.stroke();
  if (sign) stamp(ctx, sign, r * 1.05, rim);
  else {
    ctx.fillStyle = rim;
    ctx.fillRect(-r * 0.09, -r * 0.38, r * 0.18, r * 0.76);
  }
}

function bill(ctx: CanvasRenderingContext2D, r: number, color: string, sign: string): void {
  const w = r * 2.8;
  const h = r * 1.6;
  const edge = darkenHex(color, 0.35);
  roundRectPath(ctx, -w / 2, -h / 2, w, h, r * 0.2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = Math.max(1, r * 0.12);
  ctx.strokeStyle = edge;
  ctx.stroke();
  ctx.lineWidth = Math.max(0.5, r * 0.07);
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.strokeRect(-w / 2 + r * 0.22, -h / 2 + r * 0.22, w - r * 0.44, h - r * 0.44);
  disc(ctx, 0, 0, r * 0.48);
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fill();
  if (sign) stamp(ctx, sign, r * 0.8, edge);
}

/** A page with a folded corner; `seal` turns it into a signed contract. */
function page(ctx: CanvasRenderingContext2D, r: number, color: string, seal: boolean): void {
  const w = r * 1.8;
  const h = r * 2.3;
  const fold = r * 0.55;
  const left = -w / 2;
  const top = -h / 2;
  ctx.beginPath();
  ctx.moveTo(left, top);
  ctx.lineTo(left + w - fold, top);
  ctx.lineTo(left + w, top + fold);
  ctx.lineTo(left + w, top + h);
  ctx.lineTo(left, top + h);
  ctx.closePath();
  ctx.fillStyle = PAGE;
  ctx.fill();
  // Edged in the type's color, so a cream page still shows on a white board.
  ctx.lineWidth = Math.max(1, r * 0.14);
  ctx.strokeStyle = darkenHex(color, 0.15);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(left + w - fold, top);
  ctx.lineTo(left + w - fold, top + fold);
  ctx.lineTo(left + w, top + fold);
  ctx.stroke();

  // The heading in the type's color, then lines of text.
  ctx.fillStyle = color;
  ctx.fillRect(left + r * 0.28, top + r * 0.32, r * 0.75, r * 0.22);
  ctx.fillStyle = INK;
  const lines = seal ? 3 : 4;
  for (let i = 0; i < lines; i++) {
    ctx.fillRect(left + r * 0.28, top + r * 0.8 + i * r * 0.3, (i === lines - 1 ? 0.65 : 1.2) * r, r * 0.1);
  }
  if (!seal) return;
  ctx.beginPath();
  ctx.moveTo(left + r * 0.25, top + h - r * 0.35);
  ctx.bezierCurveTo(left + r * 0.45, top + h - r * 0.8, left + r * 0.6, top + h - r * 0.1, left + r * 0.9, top + h - r * 0.45);
  ctx.lineWidth = Math.max(0.6, r * 0.09);
  ctx.strokeStyle = '#334155';
  ctx.stroke();
  disc(ctx, left + w - r * 0.4, top + h - r * 0.45, r * 0.34);
  ctx.fillStyle = color;
  ctx.fill();
}

export function drawMiniItem(ctx: CanvasRenderingContext2D, shape: MiniShape, r: number, color: string, sign = '', gait?: Gait, look?: FigureLook, paper?: string): void {
  if (isPersonShape(shape)) drawPerson(ctx, shape, r, color, gait, look, paper);
  else if (shape === 'coin') coin(ctx, r, color, sign);
  else if (shape === 'bill') bill(ctx, r, color, sign);
  else if (shape === 'paper' || shape === 'contract') page(ctx, r, color, shape === 'contract');
  else drawMarketItem(ctx, shape, r, color);
}
