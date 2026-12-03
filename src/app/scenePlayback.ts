/**
 * Where scene playback should be, derived from the timeline clock. The
 * render loop asks every frame, so scenes, text blocks and the playhead
 * share one clock and per-scene scheduling error cannot pile up.
 */
export interface SceneSpan {
  startSec: number;
  endSec: number;
}

/** The scene on screen at `sec`; -1 once every scene has finished. */
export function sceneIndexAt(spans: readonly SceneSpan[], sec: number): number {
  return spans.findIndex((s) => s.endSec > sec + 1e-6);
}

export interface SceneAdvance {
  /** Scenes reached since the last frame, in order (several after a stall). */
  entered: number[];
  /** The scene now on screen, or null when playback is over. */
  index: number | null;
}

export function advanceScenes(spans: readonly SceneSpan[], current: number, sec: number): SceneAdvance {
  const target = sceneIndexAt(spans, sec);
  const last = target < 0 ? spans.length - 1 : target;
  const entered: number[] = [];
  for (let i = current + 1; i <= last; i++) entered.push(i);
  return { entered, index: target < 0 ? null : Math.max(current, target) };
}

/** Scene playback is over once its scenes are -- unless it must also run
 * on to `holdUntilSec` (a recording waiting for late captions), in which
 * case the last scene stays on screen until then. */
export function advancePlayback(spans: readonly SceneSpan[], current: number, sec: number, holdUntilSec = 0): SceneAdvance {
  const step = advanceScenes(spans, current, sec);
  if (step.index === null && sec < holdUntilSec - 1e-6) return { entered: step.entered, index: spans.length - 1 };
  return step;
}
