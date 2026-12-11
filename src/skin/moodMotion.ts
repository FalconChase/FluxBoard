import type { Mood } from '../core/nodes/mood';
import type { GestureKind } from '../core/cues';

/**
 * The small procedural movement a character makes in each mood. A pure
 * function of the animation clock, so it holds still while the sim is
 * paused and every recording of the same run moves the same way.
 */

export interface MoodMotion {
  /** Offsets as shares of the character's size. */
  dx: number;
  dy: number;
  /** Radians, about the bottom of the character. */
  rot: number;
  sx: number;
  sy: number;
}

export const STILL: MoodMotion = { dx: 0, dy: 0, rot: 0, sx: 1, sy: 1 };

/** The little "pop" as a new mood arrives. */
const POP_MS = 320;
/** How long a sad character takes to slump. */
const SLUMP_MS = 700;

/** How long a one-shot gesture (agree / disagree) lasts. */
export const GESTURE_MS = 1200;

/**
 * A gesture's extra movement, `age` ms after it began. Zero outside its
 * window. It is added on top of the mood's own motion, never replacing it.
 * Agree dips the whole figure forward twice; disagree rocks it side to side.
 */
export function gestureMotion(kind: GestureKind, age: number): MoodMotion {
  if (!(age >= 0 && age < GESTURE_MS)) return STILL;
  const p = age / GESTURE_MS;
  const env = Math.sin(p * Math.PI); // eases in and out, so it never snaps
  if (kind === 'agree') {
    const nod = Math.abs(Math.sin(p * Math.PI * 2));
    return { dx: 0, dy: 0.012 * env * nod, rot: 0.075 * env * nod, sx: 1, sy: 1 - 0.01 * env * nod };
  }
  return { dx: 0.012 * env * Math.sin(p * Math.PI * 6), dy: 0, rot: 0.06 * env * Math.sin(p * Math.PI * 6), sx: 1, sy: 1 };
}

const wave = (t: number, periodMs: number): number => Math.sin((t / periodMs) * Math.PI * 2);

/** `sinceMs` is when this mood began (-Infinity: it was always there);
 * `offsetMs` keeps neighbouring characters out of step. */
export function moodMotion(mood: Mood, nowMs: number, sinceMs: number, offsetMs = 0, lively = false, gesture?: { kind: GestureKind; sinceMs: number }): MoodMotion {
  const t = nowMs + offsetMs;
  const age = Math.max(0, nowMs - sinceMs);
  let m: MoodMotion;
  if (mood === 'happy' && !lively) {
    // A drawn figure rises onto its toes; it doesn't squash like a ball.
    const up = Math.abs(Math.sin((t / 520) * Math.PI));
    m = { dx: 0, dy: -0.055 * up, rot: 0.012 * wave(t, 1040), sx: 1 - 0.006 * up, sy: 1 + 0.012 * up };
  } else if (mood === 'happy') {
    const up = Math.abs(Math.sin((t / 440) * Math.PI));
    const land = Math.max(0, 1 - up * 4);
    m = { dx: 0, dy: -0.13 * up, rot: 0.06 * wave(t, 880), sx: 1 + 0.07 * land - 0.02 * up, sy: 1 - 0.07 * land + 0.03 * up };
  } else if (mood === 'worried' && !lively) {
    m = { dx: 0.006 * wave(t, 90) + 0.003 * wave(t, 53), dy: 0, rot: 0.012 + 0.005 * wave(t, 110) + 0.008 * wave(t, 2100), sx: 1, sy: 1 + 0.006 * wave(t, 900) };
  } else if (mood === 'worried') {
    m = { dx: 0.016 * wave(t, 90) + 0.007 * wave(t, 53), dy: 0.004 * wave(t, 71), rot: 0.014 * wave(t, 110), sx: 1, sy: 1 + 0.008 * wave(t, 900) };
  } else if (mood === 'sad') {
    const p = Math.min(1, age / SLUMP_MS);
    const slump = 1 - (1 - p) * (1 - p);
    m = lively
      ? { dx: 0, dy: slump * (0.035 + 0.012 * wave(t, 4200)), rot: slump * (0.085 + 0.02 * wave(t, 4200)), sx: 1 + 0.04 * slump, sy: 1 - 0.07 * slump + 0.008 * wave(t, 4200) }
      : { dx: 0, dy: 0, rot: slump * (0.022 + 0.008 * wave(t, 4200)), sx: 1, sy: 1 - slump * (0.035 + 0.012 * wave(t, 4200)) };
  } else {
    const breath = wave(t, 3400);
    m = { dx: 0, dy: 0, rot: 0, sx: 1 - 0.008 * breath, sy: 1 + 0.018 * breath };
  }
  if (age < POP_MS) {
    const pop = Math.sin((age / POP_MS) * Math.PI) * (lively ? 0.14 : 0.05);
    m = { ...m, sx: m.sx * (1 + pop), sy: m.sy * (1 + pop) };
  }
  if (gesture) {
    const g = gestureMotion(gesture.kind, nowMs - gesture.sinceMs);
    m = { dx: m.dx + g.dx, dy: m.dy + g.dy, rot: m.rot + g.rot, sx: m.sx * g.sx, sy: m.sy * g.sy };
  }
  return m;
}
