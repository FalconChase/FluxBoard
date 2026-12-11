/**
 * Backdrops: a map or illustration drawn behind every node and wire. An
 * SVG can be restyled to the blueprint look (ink lines, soft fill) whatever
 * colours it came with, so any country map matches the built-in pack.
 */
import { svgFromDataUrl, svgToDataUrl, type Tone } from './reactiveSvg';

export interface BackdropSettings {
  /** Width on the board, in board units; height follows the picture. */
  width: number;
  /** Ignores clicks and drags, so the board is built on top of it. */
  locked?: boolean;
  /** 0..1 */
  lineOpacity?: number;
  /** #rrggbb fill for the shapes. */
  tint?: string;
  /** 0..1; 0 leaves the shapes unfilled. */
  fillOpacity?: number;
  /** Redraw an SVG as ink lines and tint; false keeps its own colours. */
  restyle?: boolean;
}

export const BACKDROP_LIMITS = { minW: 80, maxW: 6000, defaultW: 800 } as const;
export const BACKDROP_DEFAULTS = { lineOpacity: 0.55, tint: '#60a5fa', fillOpacity: 0.12 } as const;

const unit = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback);

export function clampBackdropWidth(width: number): number {
  return Number.isFinite(width) ? Math.round(Math.min(BACKDROP_LIMITS.maxW, Math.max(BACKDROP_LIMITS.minW, width))) : BACKDROP_LIMITS.defaultW;
}

export function backdropSettings(b: BackdropSettings): Required<BackdropSettings> {
  return {
    width: clampBackdropWidth(b.width),
    locked: b.locked === true,
    lineOpacity: unit(b.lineOpacity, BACKDROP_DEFAULTS.lineOpacity),
    tint: /^#[0-9a-f]{6}$/i.test(b.tint ?? '') ? b.tint! : BACKDROP_DEFAULTS.tint,
    fillOpacity: unit(b.fillOpacity, BACKDROP_DEFAULTS.fillOpacity),
    restyle: b.restyle !== false,
  };
}

/** Pixels across that a restyled SVG is laid out at. */
const LAYOUT_W = 2000;
/** Line weight, in those pixels. */
const LINE_W = 2.4;

const SHAPES = ['path:not(.guide)', 'polygon', 'polyline', 'rect', 'circle', 'ellipse', 'line'].join(',');

const attr = (tag: string, name: string): string | undefined => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(tag)?.[1];

/** The SVG with every shape redrawn in `ink` over a tinted fill. Returns
 * undefined if it has no readable size to lay out against. */
export function blueprintSvg(svg: string, ink: string, settings: Required<BackdropSettings>): string | undefined {
  const root = /<svg\b[^>]*>/i.exec(svg);
  if (!root) return undefined;
  const tag = root[0];
  let box = attr(tag, 'viewBox');
  if (!box) {
    const w = parseFloat(attr(tag, 'width') ?? '');
    const h = parseFloat(attr(tag, 'height') ?? '');
    if (!(w > 0 && h > 0)) return undefined;
    box = `0 0 ${w} ${h}`;
  }
  const [, , vw, vh] = box.trim().split(/[\s,]+/).map(Number);
  if (!(vw! > 0 && vh! > 0)) return undefined;
  const height = Math.round((LAYOUT_W * vh!) / vw!);
  const bare = tag.replace(/\s(width|height|viewBox)\s*=\s*("[^"]*"|'[^']*')/gi, '').replace(/\/?>$/, '');
  const open = `${bare} viewBox="${box}" width="${LAYOUT_W}" height="${height}">`;
  const style =
    `<style>${SHAPES}{fill:${settings.tint}!important;fill-opacity:${settings.fillOpacity}!important;` +
    `stroke:${ink}!important;stroke-opacity:${settings.lineOpacity}!important;stroke-width:${LINE_W}px!important;` +
    `stroke-linejoin:round!important;vector-effect:non-scaling-stroke!important;opacity:1!important}</style>`;
  const body = svg.slice(root.index + tag.length);
  // The style goes last, so it also outranks the file's own stylesheet.
  const end = body.lastIndexOf('</svg>');
  if (end < 0) return undefined;
  return (svg.slice(0, root.index) + open + body.slice(0, end) + style + body.slice(end)).replace(/currentColor/gi, ink);
}

export interface BackdropPicture {
  url: string;
  /** Opacity still to be applied when drawing. */
  alpha: number;
}

const cache = new Map<string, Map<string, BackdropPicture>>();
const MAX_VARIANTS = 12;

/** What to load and how to draw it, for one backdrop on one board colour. */
export function backdropPicture(dataUrl: string, backdrop: BackdropSettings, tone: Tone): BackdropPicture {
  const s = backdropSettings(backdrop);
  let variants = cache.get(dataUrl);
  if (!variants) cache.set(dataUrl, (variants = new Map()));
  const key = `${tone.ink}|${s.restyle}|${s.tint}|${s.fillOpacity}|${s.lineOpacity}`;
  let picture = variants.get(key);
  if (!picture) {
    const svg = svgFromDataUrl(dataUrl);
    const redrawn = svg && s.restyle ? blueprintSvg(svg, tone.ink, s) : undefined;
    if (redrawn) picture = { url: svgToDataUrl(redrawn), alpha: 1 };
    else if (svg && /currentColor/i.test(svg)) picture = { url: svgToDataUrl(svg.replace(/currentColor/gi, tone.ink)), alpha: s.lineOpacity };
    else picture = { url: dataUrl, alpha: s.lineOpacity };
    // Dragging a slider makes many of these; keep only the recent ones.
    if (variants.size >= MAX_VARIANTS) variants.delete(variants.keys().next().value!);
    variants.set(key, picture);
  }
  return picture;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The backdrop's place on the board, centred on `at`. `aspect` = w / h. */
export function backdropBox(at: { x: number; y: number }, backdrop: BackdropSettings, aspect: number): Box {
  const w = clampBackdropWidth(backdrop.width);
  const h = w / (aspect > 0 ? aspect : 1.6);
  return { x: at.x - w / 2, y: at.y - h / 2, w, h };
}

export const inBox = (box: Box, p: { x: number; y: number }): boolean => p.x >= box.x && p.x <= box.x + box.w && p.y >= box.y && p.y <= box.y + box.h;

/** An SVG's width / height as the file declares it, so the board box is
 * right before the picture has loaded. Undefined for other images. */
export function pictureAspect(dataUrl: string): number | undefined {
  const known = aspects.get(dataUrl);
  if (known !== undefined) return known || undefined;
  const tag = /<svg\b[^>]*>/i.exec(svgFromDataUrl(dataUrl) ?? '')?.[0];
  let aspect = 0;
  if (tag) {
    const box = attr(tag, 'viewBox')?.trim().split(/[\s,]+/).map(Number);
    const w = box ? box[2]! : parseFloat(attr(tag, 'width') ?? '');
    const h = box ? box[3]! : parseFloat(attr(tag, 'height') ?? '');
    if (w > 0 && h > 0) aspect = w / h;
  }
  aspects.set(dataUrl, aspect);
  return aspect || undefined;
}

const aspects = new Map<string, number>();

export const CORNERS = ['nw', 'ne', 'sw', 'se'] as const;
export type Corner = (typeof CORNERS)[number];

export const cornerPoint = (box: Box, corner: Corner): { x: number; y: number } => ({
  x: corner.endsWith('w') ? box.x : box.x + box.w,
  y: corner.startsWith('n') ? box.y : box.y + box.h,
});

/** The corner whose handle is within `reach` of the point, nearest first. */
export function cornerAt(box: Box, p: { x: number; y: number }, reach: number): Corner | undefined {
  let best: Corner | undefined;
  let nearest = reach;
  for (const corner of CORNERS) {
    const at = cornerPoint(box, corner);
    const d = Math.max(Math.abs(p.x - at.x), Math.abs(p.y - at.y));
    if (d <= nearest) {
      best = corner;
      nearest = d;
    }
  }
  return best;
}

/** Dragging one corner of `start` to `p`: the opposite corner stays put and
 * the shape is kept. Returns the new width and centre. */
export function resizeFromCorner(start: Box, corner: Corner, p: { x: number; y: number }): { width: number; position: { x: number; y: number } } {
  const sx = corner.endsWith('w') ? -1 : 1;
  const sy = corner.startsWith('n') ? -1 : 1;
  const anchor = { x: start.x + (sx < 0 ? start.w : 0), y: start.y + (sy < 0 ? start.h : 0) };
  const aspect = start.w / start.h;
  const width = clampBackdropWidth(Math.max((p.x - anchor.x) * sx, (p.y - anchor.y) * sy * aspect, BACKDROP_LIMITS.minW));
  return { width, position: { x: anchor.x + (sx * width) / 2, y: anchor.y + (sy * width) / aspect / 2 } };
}
