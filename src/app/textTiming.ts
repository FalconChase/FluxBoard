/**
 * When each annotation is on screen, worked out from the Timeline clock
 * alone, so scrubbing, playback, Preview and export always agree. Pure.
 *
 * An annotation is either 'always' on the board or 'timeline'd. A timelined
 * one gets its window(s) from its own Start/End, or -- for text that follows
 * camera scenes -- one window per run of consecutive scenes it belongs to.
 */
import { timingMode, type Annotation } from './annotationLayer';
import {
  TEXT_ANIM_DEFAULT_DURATION_MS,
  TEXT_ANIM_DEFAULT_KIND,
  TEXT_ANIM_VISIBLE,
  textAnimProgress,
  textAnimStateAt,
  type TextAnimState,
} from './textAnimation';
import { MIN_BLOCK_SEC, type SceneSpan } from './textTimeline';

export const DEFAULT_CLIP_SEC = 3;
export const NEW_TEXT_ANIM_MS = 400;
export const MIN_CLIP_SEC = 0.2;

const round2 = (x: number): number => Math.round(x * 100) / 100;
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Timing for a text box dropped (or switched to Timelined) at `nowSec`. */
export function newTextTiming(nowSec: number): Partial<Annotation> {
  const startTimeSec = Math.max(0, Math.round(nowSec * 10) / 10);
  return {
    timing: 'timeline',
    startTimeSec,
    endTimeSec: round2(startTimeSec + DEFAULT_CLIP_SEC),
    animIn: 'fade',
    animExit: 'animate',
    animDurationMs: NEW_TEXT_ANIM_MS,
  };
}

export interface TimeWindow {
  startSec: number;
  /** Infinity = stays until the end. */
  endSec: number;
  /** Set when the window comes from camera scenes: the first scene of the
   * run, and when that run begins and ends. */
  sceneId?: string;
  sceneStartSec?: number;
  sceneEndSec?: number;
}

/** Which annotations can take their timing from camera scenes. */
export const canFollowScenes = (a: Pick<Annotation, 'kind'>): boolean => a.kind === 'text' || a.kind === 'frame';

/** True when it takes its timing from scenes that still exist. */
export function followsScenes(a: Annotation, scenes: readonly SceneSpan[]): boolean {
  return canFollowScenes(a) && !!a.sceneIds && scenes.some((s) => a.sceneIds!.includes(s.id));
}

function sceneWindows(a: Annotation, scenes: readonly SceneSpan[]): TimeWindow[] {
  const ids = a.sceneIds!;
  const runs: { first: SceneSpan; endSec: number; reachesLast: boolean }[] = [];
  scenes.forEach((s, i) => {
    if (!ids.includes(s.id)) return;
    const reachesLast = i === scenes.length - 1;
    const prev = scenes[i - 1];
    const run = prev && ids.includes(prev.id) ? runs[runs.length - 1] : undefined;
    if (run) {
      run.endSec = s.endSec;
      run.reachesLast = reachesLast;
    } else runs.push({ first: s, endSec: s.endSec, reachesLast });
  });
  const delaySec = Math.max(0, a.animDelayMs ?? 0) / 1000;
  const durationSec = Math.max(0, a.animDurationMs ?? TEXT_ANIM_DEFAULT_DURATION_MS) / 1000;
  const exit = a.animExit ?? 'stay';
  return runs.map((run, i) => {
    let startSec = run.first.startSec + delaySec;
    let endSec = Infinity;
    if (!run.reachesLast) {
      if (exit === 'cut') endSec = run.endSec;
      else if (exit === 'animate') endSec = run.endSec + durationSec;
      else {
        // Stays up until its next run of scenes starts it over.
        endSec = runs[i + 1]?.first.startSec ?? Infinity;
        startSec = Math.min(startSec, run.endSec);
      }
    }
    return { startSec, endSec, sceneId: run.first.id, sceneStartSec: run.first.startSec, sceneEndSec: run.endSec };
  });
}

/** Each annotation's windows, worked out once per (annotation, scene list)
 * and indexed by both. Annotations are replaced, never edited in place, and
 * the scene list is a fresh array whenever scenes change, so an entry never
 * goes stale. Redraws ask for these several times per annotation per frame. */
const windowIndex = new WeakMap<readonly SceneSpan[], WeakMap<Annotation, TimeWindow[] | null>>();

/** null = on screen at every moment. */
export function annotationWindows(a: Annotation, scenes: readonly SceneSpan[]): TimeWindow[] | null {
  let byAnnotation = windowIndex.get(scenes);
  if (!byAnnotation) windowIndex.set(scenes, (byAnnotation = new WeakMap()));
  if (byAnnotation.has(a)) return byAnnotation.get(a)!;
  const windows = computeWindows(a, scenes);
  byAnnotation.set(a, windows);
  return windows;
}

function computeWindows(a: Annotation, scenes: readonly SceneSpan[]): TimeWindow[] | null {
  if (timingMode(a) === 'always') return null;
  const { startTimeSec, endTimeSec } = a;
  if (followsScenes(a, scenes)) {
    // Older boards could set a time frame as well; both still apply.
    return sceneWindows(a, scenes)
      .map((w) => ({ ...w, startSec: Math.max(w.startSec, startTimeSec ?? 0), endSec: Math.min(w.endSec, endTimeSec ?? Infinity) }))
      .filter((w) => w.endSec >= w.startSec);
  }
  if (startTimeSec === undefined && endTimeSec === undefined) return null;
  return [{ startSec: startTimeSec ?? 0, endSec: endTimeSec ?? Infinity }];
}

function animationAt(a: Annotation, w: TimeWindow, sec: number): TextAnimState {
  if (!canFollowScenes(a)) return TEXT_ANIM_VISIBLE;
  if (w.sceneId !== undefined) {
    const sceneOver = w.endSec !== Infinity && sec > w.sceneEndSec!;
    const run = { enterMs: w.sceneStartSec! * 1000, ...(sceneOver ? { exitMs: w.sceneEndSec! * 1000 } : {}) };
    return textAnimStateAt(a.animIn ?? TEXT_ANIM_DEFAULT_KIND, textAnimProgress(a, run, sec * 1000), a.animDir);
  }
  // Own Start/End: animate in from Start and, if asked, out so as to be
  // gone exactly at End. Older captions without an animation just appear.
  if (!a.animIn || a.animIn === 'none') return TEXT_ANIM_VISIBLE;
  const animateOut = a.animExit === 'animate' && w.endSec !== Infinity;
  const length = w.endSec - w.startSec;
  const duration = Math.min(Math.max(0, a.animDurationMs ?? TEXT_ANIM_DEFAULT_DURATION_MS) / 1000, animateOut ? length / 2 : length);
  if (duration <= 0) return TEXT_ANIM_VISIBLE;
  const entering = clamp01((sec - w.startSec) / duration);
  const leaving = animateOut ? clamp01((w.endSec - sec) / duration) : 1;
  const p = Math.min(entering, leaving);
  return p >= 1 ? TEXT_ANIM_VISIBLE : textAnimStateAt(a.animIn, p, a.animDir);
}

export interface AnnotationDisplay {
  /** Off its time window, drawn faintly so it can still be found. */
  dimmed: boolean;
  anim: TextAnimState;
}

/**
 * How to draw `a` at `sec`; null = not at all. `live` is playback, Preview
 * or recording: there only the window counts. While editing a paused board
 * everything is shown without animation, faintly when off its window (but see
 * hiddenWhileEditing).
 */
export function annotationDisplay(a: Annotation, scenes: readonly SceneSpan[], sec: number, live: boolean): AnnotationDisplay | null {
  const windows = annotationWindows(a, scenes);
  if (windows === null) return { dimmed: false, anim: TEXT_ANIM_VISIBLE };
  let current: TimeWindow | undefined;
  for (const w of windows) if (sec >= w.startSec - 1e-6 && sec <= w.endSec + 1e-6) current = w;
  if (!current) return live ? null : { dimmed: true, anim: TEXT_ANIM_VISIBLE };
  return { dimmed: false, anim: live ? animationAt(a, current, sec) : TEXT_ANIM_VISIBLE };
}

/** While editing a paused board, anything timed that is off its window is
 * not drawn, whether fixed to the frame or placed on the board: a long video
 * of timed frames would otherwise pile up as ghosts. The selected one still
 * shows, so it can be worked on from the Timeline, and `showGhosts` brings
 * the rest back, dimmed. */
export function hiddenWhileEditing(a: Annotation, scenes: readonly SceneSpan[], sec: number, selected: boolean, showGhosts = false): boolean {
  return !selected && !showGhosts && !!annotationDisplay(a, scenes, sec, false)?.dimmed;
}

export interface TextClip extends TimeWindow {
  key: string;
  annotationId: string;
  label: string;
  onScreen: boolean;
  lane: number;
}

export function clipLabel(a: Annotation): string {
  if (a.label) return a.label;
  if (a.kind === 'text') return 'Text';
  if (a.kind === 'calendar') return 'Calendar';
  if (a.kind === 'callout') return 'Circle callout';
  if (a.kind === 'frame') return a.label?.trim() || a.media?.name || 'Frame';
  if (a.kind === 'media') return a.media?.name ?? 'Media';
  return a.kind === 'custom' ? 'Custom icon' : (a.icon ?? 'Icon');
}

/** Every timelined item as a bar on the Timeline, stacked where they overlap. */
export function computeClips(annotations: readonly Annotation[], scenes: readonly SceneSpan[]): TextClip[] {
  const clips = annotations.flatMap((a) =>
    (annotationWindows(a, scenes) ?? []).map((w, i) => ({
      ...w,
      key: `${a.id}:${i}`,
      annotationId: a.id,
      label: clipLabel(a),
      onScreen: a.anchorMode === 'screen',
      lane: 0,
    })),
  );
  const laneEnds: number[] = [];
  for (const c of [...clips].sort((x, y) => x.startSec - y.startSec)) {
    const end = Math.max(c.endSec, c.startSec + MIN_BLOCK_SEC);
    let lane = laneEnds.findIndex((e) => e <= c.startSec + 1e-6);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = end;
    c.lane = lane;
  }
  return clips;
}

export type ClipDrag = 'move' | 'start' | 'end';

/** The nearest snap point within `range`, as the shift needed to reach it. */
function snapShift(edge: number, points: readonly number[], range: number): number | undefined {
  let best: number | undefined;
  for (const p of points) {
    const d = p - edge;
    if (Math.abs(d) <= range && (best === undefined || Math.abs(d) < Math.abs(best))) best = d;
  }
  return best;
}

/** New Start/End after dragging a clip by `deltaSec` from its original
 * position. `end` is undefined for a clip with no end. */
export function dragClip(
  original: { start: number; end: number | undefined },
  mode: ClipDrag,
  deltaSec: number,
  snapPoints: readonly number[],
  snapRangeSec: number,
): { startTimeSec: number; endTimeSec: number | undefined } {
  const { start, end } = original;
  if (mode === 'move') {
    let next = start + deltaSec;
    const shifts = [snapShift(next, snapPoints, snapRangeSec), end === undefined ? undefined : snapShift(end + deltaSec, snapPoints, snapRangeSec)]
      .filter((s): s is number => s !== undefined)
      .sort((x, y) => Math.abs(x) - Math.abs(y));
    next = Math.max(0, next + (shifts[0] ?? 0));
    return { startTimeSec: round2(next), endTimeSec: end === undefined ? undefined : round2(next + (end - start)) };
  }
  const edge = (mode === 'start' ? start : (end ?? start)) + deltaSec;
  const snapped = edge + (snapShift(edge, snapPoints, snapRangeSec) ?? 0);
  if (mode === 'start') {
    const latest = end === undefined ? Infinity : end - MIN_CLIP_SEC;
    return { startTimeSec: round2(Math.max(0, Math.min(snapped, latest))), endTimeSec: end };
  }
  return { startTimeSec: start, endTimeSec: round2(Math.max(start + MIN_CLIP_SEC, snapped)) };
}
