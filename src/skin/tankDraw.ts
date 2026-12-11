/** Draws a Tank: a glass beaker of liquid, or a stacked cost tank with a
 * ruler and an optional silhouette filled with the same slices. Levels ease
 * on the frame clock (about 300 ms), so an export draws what the preview did. */
import { sliceColor, tankSlices, tankSettings } from '../core/nodes/tank';
import type { RuntimeState } from '../core/NodeRuntimeState';
import type { NodeDef } from '../core/types';
import { roundRectPath } from './canvasUtil';
import { MARKET_ITEMS, type MarketShape } from './marketItems';
import type { NumberAnimator } from './numberAnimator';

export const TANK_W = 70;
export const TANK_H = 110;

const EASE = { countMode: 'diminish', speed: 12 } as const;
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

export interface TankView {
  light: boolean;
  background: string;
  selected: boolean;
  animator: NumberAnimator;
  elapsedMs: number;
}

/** "$12", "12¢", "250 mL". */
export function tankReadout(value: number, unit: string): string {
  const number = value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (/^[$€£¥₱₩₹฿]$/.test(unit)) return unit + number;
  return unit === '' || unit === '¢' || unit === '%' ? number + unit : `${number} ${unit}`;
}

let layers: [HTMLCanvasElement, HTMLCanvasElement] | undefined;

/** A silhouette filled from the bottom with the tank's slices. */
function silhouette(ctx: CanvasRenderingContext2D, shape: MarketShape, x: number, y: number, size: number, bands: { share: number; color: string }[], ghost: string): void {
  layers ??= [document.createElement('canvas'), document.createElement('canvas')];
  const [art, mask] = layers;
  const px = Math.max(8, Math.ceil(size * 2));
  for (const c of layers) {
    c.width = px;
    c.height = px;
  }
  const m = mask.getContext('2d')!;
  m.translate(px / 2, px / 2);
  m.scale(px / 2, px / 2);
  m.fillStyle = '#000';
  m.strokeStyle = '#000';
  // The packet icon is a pair; beside a tank one egg reads better.
  if (shape === 'egg') {
    m.beginPath();
    m.moveTo(0, -0.84);
    m.bezierCurveTo(0.44, -0.84, 0.68, -0.14, 0.68, 0.24);
    m.bezierCurveTo(0.68, 0.64, 0.38, 0.84, 0, 0.84);
    m.bezierCurveTo(-0.38, 0.84, -0.68, 0.64, -0.68, 0.24);
    m.bezierCurveTo(-0.68, -0.14, -0.44, -0.84, 0, -0.84);
    m.fill();
  } else {
    // Cut-outs are left solid: this is a silhouette.
    MARKET_ITEMS[shape].paint(m, 'rgba(0,0,0,0)');
  }
  const a = art.getContext('2d')!;
  a.fillStyle = ghost;
  a.fillRect(0, 0, px, px);
  let bottom = px * 0.92;
  for (const band of bands) {
    const h = px * 0.84 * band.share;
    a.fillStyle = band.color;
    a.fillRect(0, bottom - h, px, h);
    bottom -= h;
  }
  a.globalCompositeOperation = 'destination-in';
  a.drawImage(mask, 0, 0);
  ctx.drawImage(art, x - size / 2, y - size / 2, size, size);
}

export function drawTank(ctx: CanvasRenderingContext2D, node: NodeDef, state: RuntimeState, at: { x: number; y: number }, zoom: number, view: TankView): void {
  const settings = tankSettings(node.config);
  const ink = view.light ? '#0f172a' : '#e2e8f0';
  const held = tankSlices(node.config, state);
  // Every slice eases on its own, including one that has just emptied.
  const types = [...new Set([...held.map((s) => s.type), ...((state.slices as { type: string }[] | undefined) ?? []).map((s) => s.type), ...Object.keys(settings.segmentColors)])];
  const bands: { share: number; color: string }[] = [];
  let filled = 0;
  types.forEach((type, i) => {
    const key = `tank:${node.id}:${type}`;
    view.animator.syncValue(key, (held.find((s) => s.type === type)?.cents ?? 0) / 100, view.elapsedMs, EASE);
    const share = Math.min(1 - filled, Math.max(0, (view.animator.displayValue(key) ?? 0) / settings.capacity));
    if (share <= 0.001) return;
    filled += share;
    bands.push({ share, color: settings.mode === 'stacked' ? sliceColor(settings, type, i) : settings.fillColor });
  });

  const w = TANK_W * zoom;
  const h = TANK_H * zoom;
  const left = at.x - w / 2;
  const top = at.y - h / 2;
  const radius = (settings.mode === 'liquid' ? 14 : 4) * zoom;
  const body = (): void => {
    ctx.beginPath();
    ctx.moveTo(left, top);
    ctx.lineTo(left, top + h - radius);
    ctx.quadraticCurveTo(left, top + h, left + radius, top + h);
    ctx.lineTo(left + w - radius, top + h);
    ctx.quadraticCurveTo(left + w, top + h, left + w, top + h - radius);
    ctx.lineTo(left + w, top);
  };

  ctx.save();
  // Opaque, so the routes ending inside do not show through the glass.
  body();
  ctx.fillStyle = view.background;
  ctx.fill();
  ctx.save();
  body();
  ctx.clip();
  let bottom = top + h;
  const usable = h - 4 * zoom;
  bands.forEach((band, i) => {
    const tall = band.share * usable;
    ctx.fillStyle = band.color;
    if (settings.mode === 'liquid' && i === bands.length - 1) {
      // A gently moving surface.
      const wave = Math.min(2 * zoom, tall / 2);
      ctx.beginPath();
      ctx.moveTo(left, bottom);
      for (let step = 0; step <= 24; step++) {
        const x = left + (w * step) / 24;
        ctx.lineTo(x, bottom - tall + Math.sin(step / 3.5 + view.elapsedMs / 260) * wave);
      }
      ctx.lineTo(left + w, bottom);
      ctx.fill();
    } else ctx.fillRect(left, bottom - tall - 0.5, w, tall + 0.5);
    bottom -= tall;
  });
  if (settings.mode === 'liquid') {
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(left + w * 0.72, top, w * 0.09, h);
  }
  ctx.restore();

  ctx.strokeStyle = view.selected ? '#2563eb' : ink;
  ctx.lineWidth = Math.max(1, 2.4 * zoom);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  body();
  ctx.stroke();
  // The lip.
  ctx.beginPath();
  ctx.moveTo(left - 5 * zoom, top);
  ctx.lineTo(left, top);
  ctx.moveTo(left + w, top);
  ctx.lineTo(left + w + 5 * zoom, top);
  ctx.stroke();

  ctx.fillStyle = ink;
  if (settings.showRuler) {
    const outside = settings.mode === 'stacked';
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(0.5, zoom);
    ctx.font = `600 ${7 * zoom}px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= 10; i++) {
      const y = top + h - (usable * i) / 10;
      const long = i % 5 === 0;
      const from = outside ? left - 3 * zoom : left;
      const length = (long ? 10 : 6) * zoom * (outside ? -1 : 1);
      ctx.beginPath();
      ctx.moveTo(from, y);
      ctx.lineTo(from + length, y);
      ctx.stroke();
      if (long && i > 0) ctx.fillText(String(Math.round((settings.capacity * i) / 10)), left - (outside ? 15 : 7) * zoom, y);
    }
  }
  if (settings.mode === 'stacked' && settings.silhouetteIcon in MARKET_ITEMS) {
    silhouette(ctx, settings.silhouetteIcon as MarketShape, left + w + 34 * zoom, top + h - 30 * zoom, 60 * zoom, bands, view.light ? '#cbd5e1' : '#475569');
  }

  const title = typeof node.config.title === 'string' ? node.config.title : '';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  if (title) {
    ctx.font = `700 ${11 * zoom}px ${FONT}`;
    ctx.fillStyle = ink;
    ctx.fillText(title, at.x, top - 5 * zoom);
  }

  // The live figure under the tank.
  const total = held.reduce((sum, s) => sum + s.cents, 0) / 100;
  const shown = tankReadout(total, settings.unitLabel);
  const font = `800 ${14 * zoom}px ${FONT}`;
  ctx.font = font;
  const width = ctx.measureText(shown).width;
  const y = top + h + 13 * zoom;
  ctx.fillStyle = view.background;
  roundRectPath(ctx, at.x - width / 2 - 5 * zoom, y - 9 * zoom, width + 10 * zoom, 18 * zoom, 5 * zoom);
  ctx.fill();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const countMode = (node.config.numberStyle as { countMode?: unknown } | undefined)?.countMode;
  view.animator.drawAnimatedNumber(ctx, `tank:${node.id}`, shown, total, at.x - width / 2, y, {
    font,
    color: ink,
    elapsedMs: view.elapsedMs,
    style: { countMode: countMode === 'instant' || countMode === 'diminish' ? countMode : 'odometer' },
    state,
  });
  ctx.restore();
}
