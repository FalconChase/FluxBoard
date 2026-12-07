/** The Glow stream path style: no belt or tube, just a faint guide, with each
 * real packet drawn as its own light. Packets drift off the guide mid-way and
 * gather again at both ends, so a burst fans out and stays countable. */
import type { EdgePath, Point } from '../floor/bezier';
import type { Camera, Viewport } from '../floor/camera';
import { hexWithAlpha } from './canvasUtil';

/** Packets on one path before its halos start to dim. */
const CALM_FROM = 12;

/** How strong each halo is on a path carrying `crowd` packets: a busy path
 * would otherwise merge into one solid beam. */
export function glowStrength(crowd: number): number {
  return Math.max(0.25, Math.min(1, Math.sqrt(CALM_FROM / Math.max(1, crowd))));
}

/** Bright: wide soft halos. Crisp: thinner and
 * further apart, so single packets can be counted. */
export type GlowLook = 'bright' | 'crisp';

/** `tail` is in world units; `drift` multiplies the path's width setting. */
const LOOKS = {
  bright: { tail: 46, drift: 1.6, core: 0.9, rim: 0.35, trail: 0.75, width: 1.1, reach: 4, flare: 2 },
  crisp: { tail: 30, drift: 2.2, core: 0.5, rim: 0.14, trail: 0.5, width: 0.8, reach: 2.6, flare: 3 },
} as const;
/** Strokes per tail: few, because a busy board carries a thousand glows. */
const TAIL_STEPS = 3;
/** The part of the path, at the far end, over which an arrival flares. */
const FLARE_FROM = 0.9;

/** A stable number in -1..1 for a packet, so it keeps its lane on every frame,
 * replay and export. */
export function glowLane(itemId: string): number {
  let h = 2166136261;
  for (let i = 0; i < itemId.length; i++) h = Math.imul(h ^ itemId.charCodeAt(i), 16777619);
  h ^= h >>> 13;
  h = Math.imul(h, 1274126177);
  return (((h ^ (h >>> 16)) >>> 0) / 4294967295) * 2 - 1;
}

/** How far to the side of the guide a packet is, in world units. */
export function glowOffset(lane: number, progress: number, spread: number): number {
  return lane * spread * Math.sin(Math.PI * Math.max(0, Math.min(1, progress)));
}

function pointAt(curve: EdgePath, progress: number, lane: number, spread: number): Point {
  const p = curve.getPointAtProgress(progress);
  const offset = glowOffset(lane, progress, spread);
  // Heading taken over a short stretch, so a lane turns a corner smoothly
  // instead of jumping at each bend of an angled route.
  const reach = Math.min(0.5, 18 / curve.totalLength);
  const a = curve.getPointAtProgress(Math.max(0, progress - reach));
  const b = curve.getPointAtProgress(Math.min(1, progress + reach));
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  return { x: p.x - Math.sin(angle) * offset, y: p.y + Math.cos(angle) * offset };
}

const halos = new Map<string, HTMLCanvasElement | null>();

/** A soft round light in `color`, made once and stamped for every packet. */
function halo(color: string, look: GlowLook): HTMLCanvasElement | null {
  let sprite = halos.get(look + color);
  if (sprite === undefined) {
    sprite = typeof document === 'undefined' ? null : document.createElement('canvas');
    const g = sprite?.getContext('2d');
    if (sprite && g) {
      sprite.width = sprite.height = 64;
      const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      fade.addColorStop(0, hexWithAlpha(color, LOOKS[look].core));
      fade.addColorStop(0.3, hexWithAlpha(color, LOOKS[look].rim));
      fade.addColorStop(1, hexWithAlpha(color, 0));
      g.fillStyle = fade;
      g.fillRect(0, 0, 64, 64);
    }
    halos.set(look + color, sprite);
  }
  return sprite;
}

const dots = new Map<string, HTMLCanvasElement | null>();

/** The packet itself, a colored disc with a white heart, also made once. */
function dot(color: string): HTMLCanvasElement | null {
  let sprite = dots.get(color);
  if (sprite === undefined) {
    sprite = typeof document === 'undefined' ? null : document.createElement('canvas');
    const g = sprite?.getContext('2d');
    if (sprite && g) {
      sprite.width = sprite.height = 32;
      for (const [fill, r] of [[color, 15], ['#ffffff', 7.2]] as const) {
        g.fillStyle = fill;
        g.beginPath();
        g.arc(16, 16, r, 0, Math.PI * 2);
        g.fill();
      }
    }
    dots.set(color, sprite);
  }
  return sprite;
}

export interface GlowOptions {
  itemId: string;
  progress: number;
  /** Travelling back toward the path's start. */
  returning?: boolean;
  color: string;
  /** The packet's ObjectRegistry size, world units. */
  size: number;
  /** The path's width setting: how far packets may drift. */
  spread: number;
  /** Absent = bright. */
  look?: GlowLook;
  /** On a pale board: light barely shows there, so it is toned down and a
   * mini item gets a soft shadow to lift it off the page. */
  light?: boolean;
  /** Draw only the light and tail: the caller draws the packet itself. */
  bare?: boolean;
  /** Packets this path is carrying now. */
  crowd?: number;
  /** A path trading both ways: going and returning keep to opposite sides. */
  split?: boolean;
}

/** Returns where the packet is on screen, and its lane (-1..1). */
export function drawGlow(ctx: CanvasRenderingContext2D, curve: EdgePath, camera: Camera, viewport: Viewport, o: GlowOptions): { head: Point; lane: number } | undefined {
  if (curve.totalLength === 0) return undefined;
  const zoom = camera.zoom;
  const own = glowLane(o.itemId);
  const lane = o.split ? (o.returning ? -1 : 1) + own * 0.3 : own;
  const name = o.look ?? 'bright';
  const look = LOOKS[name];
  const screenAt = (p: number): Point => camera.worldToScreen(pointAt(curve, p, lane, o.spread * look.drift), viewport);
  const radius = o.size * zoom * 0.55;
  const back = (o.returning ? 1 : -1) * (look.tail / curve.totalLength / TAIL_STEPS);

  // Plain painting, never additive light: stacked glows keep their color
  // instead of burning out to white.
  const strength = glowStrength(o.crowd ?? 1);
  ctx.save();
  const alpha = ctx.globalAlpha;
  ctx.lineCap = 'round';
  ctx.strokeStyle = o.color;
  let from = screenAt(o.progress);
  const head = from;
  for (let i = 1; i <= TAIL_STEPS; i++) {
    const p = o.progress + back * i;
    if (p < 0 || p > 1) break;
    const to = screenAt(p);
    const left = 1 - (i - 1) / TAIL_STEPS;
    // Behind a mini item the tail is only a thin streak: a thick one reads as
    // a stick glued to the coin.
    ctx.globalAlpha = alpha * left * look.trail * strength * (o.bare ? 0.55 : 1);
    ctx.lineWidth = Math.max(0.5, radius * look.width * left * (o.bare ? 0.3 : 1));
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    from = to;
  }

  const shade = o.light && o.bare ? halo('#000000', 'crisp') : null;
  if (shade) {
    const r = radius * 3;
    ctx.globalAlpha = alpha * 0.45;
    ctx.drawImage(shade, head.x - r, head.y - r + radius * 0.7, r * 2, r * 2);
  }
  ctx.globalAlpha = alpha * strength * (o.light ? (o.bare ? 0.25 : 0.7) : 1);
  const light = halo(o.color, name);
  const arriving = o.returning ? 0 : Math.max(0, (o.progress - FLARE_FROM) / (1 - FLARE_FROM));
  const reach = radius * (look.reach + arriving * look.flare) * (0.55 + 0.45 * strength);
  if (light) ctx.drawImage(light, head.x - reach, head.y - reach, reach * 2, reach * 2);
  ctx.globalAlpha = alpha;
  const body = o.bare ? null : dot(o.color);
  const r = radius * 0.75;
  if (body) ctx.drawImage(body, head.x - r, head.y - r, r * 2, r * 2);
  ctx.restore();
  return { head, lane };
}
