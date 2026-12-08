import type { EdgePath } from './bezier';

/** Distance between the two lanes of a two-lane route. */
export const LANE_GAP = 17;

/**
 * One lane of a two-lane route: the route's own line moved half a lane to one
 * side. The returning lane runs the other way down the other side.
 */
export class LanePath implements EdgePath {
  readonly totalLength: number;

  constructor(
    private readonly base: EdgePath,
    private readonly returning: boolean,
  ) {
    this.totalLength = base.totalLength;
  }

  getPointAtProgress(progress: number): { x: number; y: number } {
    const along = this.returning ? 1 - progress : progress;
    const point = this.base.getPointAtProgress(along);
    const angle = this.base.getTangentAngleAtProgress(along);
    const aside = (this.returning ? -LANE_GAP : LANE_GAP) / 2;
    return { x: point.x - Math.sin(angle) * aside, y: point.y + Math.cos(angle) * aside };
  }

  getTangentAngleAtProgress(progress: number): number {
    return this.returning ? this.base.getTangentAngleAtProgress(1 - progress) + Math.PI : this.base.getTangentAngleAtProgress(progress);
  }
}
