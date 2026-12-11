/**
 * Pure maths for enter/exit animations of text and media frames
 * (textTiming.ts says when).
 * No canvas, no DOM -- FluxCanvas applies the result.
 */

/** Where an animated text stands against its time window, in ms. */
export interface SceneTextRun {
  /** When it came on; absent = not yet. */
  enterMs?: number;
  /** When its scenes ended; absent = still in them. */
  exitMs?: number;
}

export type TextAnimKind = 'none' | 'fade' | 'typewriter' | 'slide' | 'pop' | 'zoom';
/** The side a slide comes in from (and leaves by). */
export type SlideFrom = 'left' | 'right' | 'top' | 'bottom';
export type TextAnimExit = 'stay' | 'animate' | 'cut';

export const TEXT_ANIM_KINDS: { id: TextAnimKind; label: string }[] = [
  { id: 'none', label: 'None (just appear)' },
  { id: 'fade', label: 'Fade in / out' },
  { id: 'typewriter', label: 'Typewriter' },
  { id: 'slide', label: 'Slide + fade' },
  { id: 'pop', label: 'Pop / scale' },
  { id: 'zoom', label: 'Zoom' },
];
/** A media frame has no letters to type. */
export const FRAME_ANIM_KINDS = TEXT_ANIM_KINDS.filter((k) => k.id !== 'typewriter');
export const SLIDE_FROMS: { id: SlideFrom; label: string }[] = [
  { id: 'bottom', label: 'From the bottom' },
  { id: 'top', label: 'From the top' },
  { id: 'left', label: 'From the left' },
  { id: 'right', label: 'From the right' },
];
const SLIDE_VECTORS: Record<SlideFrom, { x: number; y: number }> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
};
/** How far out a slide starts, in font sizes. A frame reads the same offset
 * as a share of this and travels half its own size. */
export const SLIDE_EM = 1.2;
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
  /** Slide only; absent = from the bottom. */
  animDir?: SlideFrom;
}

export interface TextAnimState {
  /** 0..1 multiplier on the text's alpha. */
  alpha: number;
  /** Offset in multiples of the font size (positive = right, down). */
  dxEm: number;
  dyEm: number;
  /** Scale about the text's anchor point. */
  scale: number;
  /** Fraction (0..1) of the characters shown (typewriter); 1 for other kinds. */
  chars: number;
}

export const TEXT_ANIM_VISIBLE: TextAnimState = { alpha: 1, dxEm: 0, dyEm: 0, scale: 1, chars: 1 };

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
export function textAnimStateAt(kind: TextAnimKind, p: number, from: SlideFrom = 'bottom'): TextAnimState {
  const q = clamp01(p);
  const still = { dxEm: 0, dyEm: 0, scale: 1, chars: 1 };
  switch (kind) {
    case 'none':
      return { ...still, alpha: q > 0 ? 1 : 0 };
    case 'typewriter':
      return { ...still, alpha: q > 0 ? 1 : 0, chars: q };
    case 'slide': {
      const left = (1 - easeOut(q)) * SLIDE_EM;
      const v = SLIDE_VECTORS[from];
      // "|| 0" keeps the still axis from reading -0.
      return { ...still, alpha: easeOut(q), dxEm: v.x * left || 0, dyEm: v.y * left || 0 };
    }
    case 'pop':
      return { ...still, alpha: clamp01(q * 3), scale: q <= 0 ? 0 : 0.5 + 0.5 * easeOutBack(q) };
    case 'zoom':
      return { ...still, alpha: easeOut(q), scale: 0.2 + 0.8 * easeOut(q) };
    case 'fade':
    default:
      return { ...still, alpha: easeOut(q) };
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
  return textAnimStateAt(a.animIn ?? TEXT_ANIM_DEFAULT_KIND, textAnimProgress(a, run, nowMs), a.animDir);
}
