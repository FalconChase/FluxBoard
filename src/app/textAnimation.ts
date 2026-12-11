/**
 * Pure maths for text enter/exit animations (textTiming.ts says when).
 * No canvas, no DOM -- FluxCanvas applies the result.
 */

/** Where an animated text stands against its time window, in ms. */
export interface SceneTextRun {
  /** When it came on; absent = not yet. */
  enterMs?: number;
  /** When its scenes ended; absent = still in them. */
  exitMs?: number;
}

export type TextAnimKind = 'none' | 'fade' | 'typewriter' | 'slide' | 'pop';
export type TextAnimExit = 'stay' | 'animate' | 'cut';

export const TEXT_ANIM_KINDS: { id: TextAnimKind; label: string }[] = [
  { id: 'none', label: 'None (just appear)' },
  { id: 'fade', label: 'Fade in / out' },
  { id: 'typewriter', label: 'Typewriter' },
  { id: 'slide', label: 'Slide + fade' },
  { id: 'pop', label: 'Pop / scale' },
];
export const TEXT_ANIM_EXITS: { id: TextAnimExit; label: string }[] = [
  { id: 'stay', label: 'Stay visible' },
  { id: 'animate', label: 'Animate out' },
  { id: 'cut', label: 'Disappear instantly' },
];

export const TEXT_ANIM_DEFAULT_KIND: TextAnimKind = 'fade';
export const TEXT_ANIM_DEFAULT_DURATION_MS = 700;

export interface TextAnimFields {
  sceneIds?: string[];
  animIn?: TextAnimKind;
  animDurationMs?: number;
  animDelayMs?: number;
  animExit?: TextAnimExit;
}

export interface TextAnimState {
  /** 0..1 multiplier on the text's alpha. */
  alpha: number;
  /** Vertical offset in multiples of the font size (positive = down). */
  dyEm: number;
  /** Scale about the text's anchor point. */
  scale: number;
  /** Fraction (0..1) of the characters shown (typewriter); 1 for other kinds. */
  chars: number;
}

export const TEXT_ANIM_VISIBLE: TextAnimState = { alpha: 1, dyEm: 0, scale: 1, chars: 1 };

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const easeOut = (t: number): number => 1 - (1 - t) * (1 - t) * (1 - t);
function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

export function hasSceneTextAnimation(a: TextAnimFields): boolean {
  return !!a.sceneIds && a.sceneIds.length > 0;
}

/** Shape of an animation at progress p (0 = hidden, 1 = fully shown). */
export function textAnimStateAt(kind: TextAnimKind, p: number): TextAnimState {
  const q = clamp01(p);
  switch (kind) {
    case 'none':
      return { alpha: q > 0 ? 1 : 0, dyEm: 0, scale: 1, chars: 1 };
    case 'typewriter':
      return { alpha: q > 0 ? 1 : 0, dyEm: 0, scale: 1, chars: q };
    case 'slide':
      return { alpha: easeOut(q), dyEm: (1 - easeOut(q)) * 1.2, scale: 1, chars: 1 };
    case 'pop':
      return { alpha: clamp01(q * 3), dyEm: 0, scale: q <= 0 ? 0 : 0.5 + 0.5 * easeOutBack(q), chars: 1 };
    case 'fade':
    default:
      return { alpha: easeOut(q), dyEm: 0, scale: 1, chars: 1 };
  }
}

/** Overall progress for a text box given where its scenes stand. */
export function textAnimProgress(a: TextAnimFields, run: SceneTextRun, nowMs: number): number {
  const dur = Math.max(0, a.animDurationMs ?? TEXT_ANIM_DEFAULT_DURATION_MS);
  if (run.enterMs === undefined) return 0;
  if (run.exitMs !== undefined) {
    const exit = a.animExit ?? 'stay';
    if (exit === 'stay') return 1;
    if (exit === 'cut') return 0;
    return dur === 0 ? 0 : 1 - clamp01((nowMs - run.exitMs) / dur);
  }
  const start = run.enterMs + Math.max(0, a.animDelayMs ?? 0);
  if (nowMs < start) return 0;
  return dur === 0 ? 1 : clamp01((nowMs - start) / dur);
}

/** null run (idle / not scene-driven) => plainly visible. */
export function sceneTextAnimState(a: TextAnimFields, run: SceneTextRun | null, nowMs: number): TextAnimState {
  if (!hasSceneTextAnimation(a) || run === null) return TEXT_ANIM_VISIBLE;
  return textAnimStateAt(a.animIn ?? TEXT_ANIM_DEFAULT_KIND, textAnimProgress(a, run, nowMs));
}
