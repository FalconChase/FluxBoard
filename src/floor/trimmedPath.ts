/** The first part of a path, from its start: what a route being drawn on
 * shows. Works for any EdgePath, so every route shape draws the same way. */
import type { EdgePath, Point } from './bezier';

export class TrimmedPath implements EdgePath {
  readonly totalLength: number;

  constructor(
    private readonly base: EdgePath,
    private readonly fraction: number,
  ) {
    this.totalLength = base.totalLength * fraction;
  }

  getPointAtProgress(progress: number): Point {
    return this.base.getPointAtProgress(progress * this.fraction);
  }

  getTangentAngleAtProgress(progress: number): number {
    return this.base.getTangentAngleAtProgress(progress * this.fraction);
  }
}
