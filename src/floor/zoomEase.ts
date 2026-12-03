/** Eased wheel zoom: each notch moves a target, and every frame the camera
 * closes part of the remaining gap, keeping the world point under the
 * cursor still. Eased in log space so zooming in and out feel alike. */
import type { Point } from './bezier';
import type { Camera, Viewport } from './camera';

const TIME_CONSTANT_MS = 70;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 8;

export class ZoomEase {
  private target: { zoom: number; anchor: Point } | null = null;

  wheel(camera: Camera, anchor: Point, factor: number): void {
    const from = this.target?.zoom ?? camera.zoom;
    this.target = { zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, from * factor)), anchor };
  }

  step(camera: Camera, viewport: Viewport, deltaMs: number): void {
    if (!this.target) return;
    const { zoom, anchor } = this.target;
    const gap = Math.log(zoom / camera.zoom);
    const done = Math.abs(gap) < 0.002;
    const share = done ? 1 : 1 - Math.exp(-Math.max(0, deltaMs) / TIME_CONSTANT_MS);
    camera.zoomAt(anchor, viewport, Math.exp(gap * share), MIN_ZOOM, MAX_ZOOM);
    if (done) this.target = null;
  }

  cancel(): void {
    this.target = null;
  }

  isActive(): boolean {
    return this.target !== null;
  }
}
