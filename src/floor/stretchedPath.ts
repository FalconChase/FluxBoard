/** A path whose ends have moved: every point shifts by a mix of the two ends'
 * shifts, so it stays attached to both and keeps its general shape. */
import type { EdgePath, Point } from './bezier';

const SAMPLES = 64;

export class StretchedPath implements EdgePath {
  readonly totalLength: number;

  constructor(
    private readonly base: EdgePath,
    private readonly startShift: Point,
    private readonly endShift: Point,
  ) {
    let length = 0;
    let last = this.getPointAtProgress(0);
    for (let i = 1; i <= SAMPLES; i++) {
      const next = this.getPointAtProgress(i / SAMPLES);
      length += Math.hypot(next.x - last.x, next.y - last.y);
      last = next;
    }
    this.totalLength = length;
  }

  getPointAtProgress(progress: number): Point {
    const t = Math.max(0, Math.min(1, progress));
    const p = this.base.getPointAtProgress(t);
    return { x: p.x + this.startShift.x * (1 - t) + this.endShift.x * t, y: p.y + this.startShift.y * (1 - t) + this.endShift.y * t };
  }

  getTangentAngleAtProgress(progress: number): number {
    const a = this.getPointAtProgress(progress - 0.002);
    const b = this.getPointAtProgress(progress + 0.002);
    return Math.atan2(b.y - a.y, b.x - a.x);
  }
}
