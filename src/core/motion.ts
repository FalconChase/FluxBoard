/**
 * Opt-in living motion for nodes and media frames. Drawing only, and a pure function of the Timeline time, so scrubbing,
 * playing and every export show the same frame.
 */

export type MotionMode = 'none' | 'breathe' | 'beat' | 'sway' | 'float';

export interface MotionSettings {
  mode: MotionMode;
  /** 0..1 */
  intensity: number;
  /** 1 = normal. Not used by the beat, which follows `bpm`. */
  speed: number;
  /** Beat only: beats per minute, and when the first one lands. */
  bpm: number;
  offsetSec: number;
}

export const MOTION_MODES: readonly { id: MotionMode; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'breathe', label: 'Breathing pulse' },
  { id: 'beat', label: 'Beat pop (BPM)' },
  { id: 'sway', label: 'Gentle sway' },
  { id: 'float', label: 'Micro-float' },
];
export const DEFAULT_MOTION: MotionSettings = { mode: 'none', intensity: 0.5, speed: 1, bpm: 120, offsetSec: 0 };
export const MOTION_LIMITS = { speed: { min: 0.25, max: 4 }, bpm: { min: 30, max: 300 } } as const;

/** What motion adds on top of where an element already is. */
export interface MotionOffset {
  /** Multiplies the size. */
  scale: number;
  /** Degrees, added to the turn. */
  rotation: number;
  /** Board units, added to the position. */
  dx: number;
  dy: number;
}

const clamp = (v: number, min: number, max: number, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback);

/** A steady starting point per element, so neighbours don't move in lockstep. */
export function phaseOf(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return (((h >>> 0) % 628) / 100) % (Math.PI * 2);
}

/** Undefined when the element holds still. */
export function motionAt(motion: Partial<MotionSettings> | undefined, sec: number, seed: string): MotionOffset | undefined {
  if (!motion?.mode || motion.mode === 'none') return undefined;
  const intensity = clamp(motion.intensity ?? DEFAULT_MOTION.intensity, 0, 1, DEFAULT_MOTION.intensity);
  if (intensity === 0) return undefined;
  const speed = clamp(motion.speed ?? 1, MOTION_LIMITS.speed.min, MOTION_LIMITS.speed.max, 1);
  const still: MotionOffset = { scale: 1, rotation: 0, dx: 0, dy: 0 };
  // Eases in over the first moments, so 0:00 is the resting board.
  const ease = Math.max(0, Math.min(1, sec / 0.6));
  const wave = (periodSec: number, shift = 0): number => ease * Math.sin((Math.PI * 2 * sec * speed) / periodSec + phaseOf(seed) + shift);
  switch (motion.mode) {
    case 'breathe':
      return { ...still, scale: 1 + 0.08 * intensity * wave(3.2) };
    case 'sway':
      return { ...still, rotation: 6 * intensity * wave(3.6) };
    case 'float': {
      const reach = 2 + 2 * intensity;
      return { ...still, dx: reach * 0.35 * wave(4, Math.PI / 2), dy: reach * wave(4) };
    }
    case 'beat': {
      const period = 60 / clamp(motion.bpm ?? 120, MOTION_LIMITS.bpm.min, MOTION_LIMITS.bpm.max, 120);
      const since = sec - (motion.offsetSec ?? 0);
      if (since < -1e-6) return still;
      // Whole beats are found with a little slack, so a frame landing on one pops.
      const into = since + 1e-6 - Math.floor((since + 1e-6) / period) * period;
      return { ...still, scale: 1 + 0.2 * intensity * Math.exp(-into / Math.min(0.09, period / 4)) };
    }
    default:
      return undefined;
  }
}
