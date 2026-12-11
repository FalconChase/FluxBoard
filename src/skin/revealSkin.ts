/** Drawing for reveal and hide: fading and popping a whole thing at once, and
 * the light on the end of a route being drawn. */
import type { Point } from '../floor/bezier';
import { hexWithAlpha } from './canvasUtil';

export interface RevealLook {
  alpha: number;
  scale: number;
}

/**
 * Draws something on a layer of its own and puts it down faded and scaled
 * about `pivot`. Needed because much of the skin sets its own opacity, which
 * would undo a fade set around it. One layer open at a time.
 */
export class RevealLayer {
  private scratch?: HTMLCanvasElement;
  private open?: { main: CanvasRenderingContext2D; look: RevealLook; pivot: Point };

  /** Returns what to draw on until end(). */
  begin(main: CanvasRenderingContext2D, look: RevealLook, pivot: Point): CanvasRenderingContext2D {
    const scratch = (this.scratch ??= document.createElement('canvas'));
    const ctx = scratch.getContext('2d');
    if (!ctx) return main;
    if (scratch.width !== main.canvas.width || scratch.height !== main.canvas.height) {
      scratch.width = main.canvas.width;
      scratch.height = main.canvas.height;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, scratch.width, scratch.height);
    ctx.setTransform(main.getTransform());
    this.open = { main, look, pivot };
    return ctx;
  }

  /** Puts the layer down and returns the canvas it went onto. */
  end(): CanvasRenderingContext2D | undefined {
    const open = this.open;
    if (!open || !this.scratch) return undefined;
    this.open = undefined;
    const { main, look, pivot } = open;
    const m = main.getTransform();
    const x = m.a * pivot.x + m.c * pivot.y + m.e;
    const y = m.b * pivot.x + m.d * pivot.y + m.f;
    main.save();
    main.setTransform(1, 0, 0, 1, 0, 0);
    main.globalAlpha *= Math.max(0, Math.min(1, look.alpha));
    main.translate(x, y);
    main.scale(look.scale, look.scale);
    main.drawImage(this.scratch, -x, -y);
    main.restore();
    return main;
  }
}

/** The light leading a route as it draws on, at `at` in screen pixels. */
export function drawGlowTip(ctx: CanvasRenderingContext2D, at: Point, color: string, zoom: number): void {
  const reach = Math.max(8, 16 * zoom);
  const halo = ctx.createRadialGradient(at.x, at.y, 0, at.x, at.y, reach);
  const tint = /^#[0-9a-f]{6}$/i.test(color) ? color : '#8a8a93';
  halo.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
  halo.addColorStop(0.28, hexWithAlpha(tint, 0.9));
  halo.addColorStop(1, hexWithAlpha(tint, 0));
  ctx.save();
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(at.x, at.y, reach, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
