/**
 * Where scene-following text falls on the Timeline, and where the
 * Timeline's content ends. Pure -- no DOM. (textTiming.ts builds the clips.)
 *
 * A text box assigned to scenes animates in once per STREAK of consecutive
 * assigned scenes (it stays up across them instead of
 * replaying), so a block is produced for the first scene of each streak:
 * it starts at that scene's start + the box's delay and lasts its duration.
 */
import { timingMode, type Annotation } from './annotationLayer';
import { cameraSceneTimings, type CameraScene } from './cameraScenes';
import { TEXT_ANIM_DEFAULT_DURATION_MS, TEXT_ANIM_DEFAULT_KIND, type TextAnimKind } from './textAnimation';

export interface SceneSpan {
  id: string;
  startSec: number;
  endSec: number;
}

export interface TextBlock {
  annotationId: string;
  label: string;
  kind: TextAnimKind;
  sceneId: string;
  /** Start of the scene this block hangs off (the drag origin for the delay). */
  sceneStartSec: number;
  startSec: number;
  durationSec: number;
  lane: number;
}

export function computeTextBlocks(annotations: readonly Annotation[], scenes: readonly SceneSpan[]): TextBlock[] {
  const blocks: Omit<TextBlock, 'lane'>[] = [];
  for (const a of annotations) {
    if ((a.kind !== 'text' && a.kind !== 'frame') || !a.sceneIds || a.sceneIds.length === 0 || timingMode(a) === 'always') continue;
    const ids = a.sceneIds;
    scenes.forEach((s, i) => {
      if (!ids.includes(s.id)) return;
      const prev = scenes[i - 1];
      if (prev && ids.includes(prev.id)) return; // continuation of a streak
      blocks.push({
        annotationId: a.id,
        label: a.label || (a.kind === 'frame' ? 'Frame' : 'Text'),
        kind: a.animIn ?? TEXT_ANIM_DEFAULT_KIND,
        sceneId: s.id,
        sceneStartSec: s.startSec,
        startSec: s.startSec + Math.max(0, a.animDelayMs ?? 0) / 1000,
        durationSec: Math.max(0, a.animDurationMs ?? TEXT_ANIM_DEFAULT_DURATION_MS) / 1000,
      });
    });
  }
  // Greedy lane packing so blocks that overlap in time stack in rows.
  const order = blocks.map((b, i) => i).sort((x, y) => blocks[x]!.startSec - blocks[y]!.startSec || x - y);
  const laneEnds: number[] = [];
  const laneOf = new Map<number, number>();
  for (const i of order) {
    const b = blocks[i]!;
    const visualEnd = b.startSec + Math.max(b.durationSec, MIN_BLOCK_SEC);
    let lane = laneEnds.findIndex((end) => end <= b.startSec + 1e-6);
    if (lane < 0) {
      lane = laneEnds.length;
      laneEnds.push(visualEnd);
    } else laneEnds[lane] = visualEnd;
    laneOf.set(i, lane);
  }
  return blocks.map((b, i) => ({ ...b, lane: laneOf.get(i) ?? 0 }));
}

/** Blocks shorter than this still draw at least this wide, so an instant
 * (0 ms) animation stays grabbable. */
export const MIN_BLOCK_SEC = 0.3;

export function textBlocksEndSec(blocks: readonly TextBlock[]): number {
  return blocks.reduce((m, b) => Math.max(m, b.startSec + b.durationSec), 0);
}

export const OPEN_CAPTION_HOLD_SEC = 3;
export const LATE_TEXT_HOLD_SEC = 1;

/** Where the timeline's content ends: the furthest right edge across scenes,
 * timeframe-bounded annotations, guide audio and scene text animations.
 * 0 = nothing timed. Shared by the Timeline panel and App's end-of-timeline
 * stop so they can't disagree. */
export function timelineContentEndSec(scenes: CameraScene[], annotations: readonly Annotation[], guideEndSec: number): number {
  const timings = cameraSceneTimings(scenes);
  const sceneEnd = timings.length > 0 ? timings[timings.length - 1]!.endSec : 0;
  const annotationEnd = annotations.reduce((m, a) => {
    if (timingMode(a) === 'always' || (a.startTimeSec === undefined && a.endTimeSec === undefined)) return m;
    // A caption with only a start stays up long enough to be read.
    return Math.max(m, a.endTimeSec ?? a.startTimeSec! + OPEN_CAPTION_HOLD_SEC);
  }, 0);
  const animEnd = textBlocksEndSec(
    computeTextBlocks(annotations, timings.map((t) => ({ id: t.scene.id, startSec: t.startSec, endSec: t.endSec }))),
  );
  // Text still animating in when the last scene ends gets reading time too.
  const textEnd = animEnd > sceneEnd ? animEnd + LATE_TEXT_HOLD_SEC : animEnd;
  return Math.max(sceneEnd, annotationEnd, guideEndSec, textEnd);
}
