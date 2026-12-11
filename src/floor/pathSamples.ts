/** Evenly spaced points along a path, computed once per path object.
 * FloorLayout builds a new path whenever an edge's shape changes, so the
 * cache can never go stale and old entries are garbage collected. */
import type { EdgePath, Point } from './bezier';

export const PATH_SAMPLES = 40;

const cache = new WeakMap<EdgePath, Map<number, readonly Point[]>>();

export function samplePoints(path: EdgePath, count = PATH_SAMPLES): readonly Point[] {
  let byCount = cache.get(path);
  if (!byCount) cache.set(path, (byCount = new Map()));
  let points = byCount.get(count);
  if (!points) {
    points = Array.from({ length: count + 1 }, (_, i) => path.getPointAtProgress(i / count));
    byCount.set(count, points);
  }
  return points;
}
