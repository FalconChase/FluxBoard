/**
 * Node sound effects: how a node sounds when it receives an item. The three
 * sounds are worked out in code (no files), and everything here is pure so the
 * speakers, a live recording and the fast export all get the same samples.
 */

export type SfxId = 'pop' | 'chime' | 'cash' | 'bubble' | 'tap' | 'morse';

export const SFX_OPTIONS: readonly { id: SfxId; label: string }[] = [
  { id: 'pop', label: 'Pop' },
  { id: 'chime', label: 'Chime' },
  { id: 'cash', label: 'Cash click' },
  { id: 'bubble', label: 'Bubble' },
  { id: 'tap', label: 'Soft tap' },
  { id: 'morse', label: 'Morse code' },
];

export const isSfxId = (value: unknown): value is SfxId => SFX_OPTIONS.some((o) => o.id === value);

/** What a node plays until another sound is picked for it. */
export const DEFAULT_SFX: SfxId = 'pop';
/** A sink starts at full volume; every other node starts off. */
export const defaultSfxVolume = (nodeKind: string): number => (nodeKind === 'sink' ? 1 : 0);

/** A node's sound and volume: what was set for it, else the defaults. */
export function nodeSfx(
  settings: { getNodeSound(id: string): SfxId | undefined; getNodeSoundVolume(id: string): number | undefined },
  node: { id: string; kind: string },
): { sound: SfxId; volume: number } {
  return { sound: settings.getNodeSound(node.id) ?? DEFAULT_SFX, volume: settings.getNodeSoundVolume(node.id) ?? defaultSfxVolume(node.kind) };
}

export const SFX_RATE = 48_000;
/** A node stays quiet this long after sounding, so a fast queue ticks instead of buzzing. */
export const SFX_COOLDOWN_SEC = 0.12;
/** Most effects heard at once, across the whole board. */
export const SFX_MAX_VOICES = 6;
/** Loudest sample of one effect: all voices at once still stay inside full scale. */
export const SFX_PEAK = 0.16;

const TAU = Math.PI * 2;

/** Morse "di-di-dah": [start, end] of each beep, in seconds. */
const MORSE: readonly [number, number][] = [[0, 0.05], [0.09, 0.14], [0.18, 0.32]];

/** Seconds, the wave at time `t`, and for a longer pattern the time a node
 * waits before starting it again. */
const SHAPES: Record<SfxId, { sec: number; rest?: number; wave: (t: number, noise: number) => number }> = {
  // A short blip that drops in pitch.
  pop: {
    sec: 0.09,
    wave: (t) => Math.sin(TAU * (520 * t - 2000 * t * t)) * Math.exp(-t * 45),
  },
  // Two bell tones a fifth apart.
  chime: {
    sec: 0.5,
    wave: (t) => (Math.sin(TAU * 1046.5 * t) + 0.6 * Math.sin(TAU * 1568 * t) * Math.exp(-t * 4)) * Math.exp(-t * 9),
  },
  // A dry click, then a coin ring.
  cash: {
    sec: 0.28,
    wave: (t, noise) =>
      noise * Math.exp(-t * 260) + (t < 0.045 ? 0 : (Math.sin(TAU * 2093 * t) + 0.7 * Math.sin(TAU * 3136 * t)) * Math.exp(-(t - 0.045) * 18)),
  },
  // A round blip that rises in pitch.
  bubble: {
    sec: 0.14,
    wave: (t) => Math.sin(TAU * (300 * t + 2600 * t * t)) * Math.sin(Math.PI * Math.min(1, t / 0.14)),
  },
  // A low, dull knock: the one that stays out of a voice's way.
  tap: {
    sec: 0.06,
    wave: (t) => (Math.sin(TAU * 190 * t) + 0.25 * Math.sin(TAU * 410 * t)) * Math.exp(-t * 70),
  },
  // Two short beeps and a long one, keyed softly so they don't click.
  morse: {
    sec: 0.32,
    rest: 0.45,
    wave: (t) => {
      const beep = MORSE.find(([from, to]) => t >= from && t < to);
      return beep ? Math.sin(TAU * 700 * t) * Math.min(1, (t - beep[0]) / 0.005, (beep[1] - t) / 0.005) : 0;
    },
  },
};

export const sfxDurationSec = (id: SfxId): number => SHAPES[id].sec;

const cache = new Map<string, Float32Array>();

/** The samples of one effect: mono, peaking at SFX_PEAK, the same every time. */
export function sfxSamples(id: SfxId, rate = SFX_RATE): Float32Array {
  const key = `${id}@${rate}`;
  const known = cache.get(key);
  if (known) return known;
  const { sec, wave } = SHAPES[id];
  const out = new Float32Array(Math.round(sec * rate));
  let seed = 1;
  let top = 0;
  // A few milliseconds in and out, so neither end snaps.
  const attack = rate * 0.002;
  const release = rate * 0.008;
  for (let i = 0; i < out.length; i++) {
    seed = (seed * 16807) % 2147483647;
    const edge = Math.min(1, i / attack, (out.length - 1 - i) / release);
    const value = wave(i / rate, (seed / 2147483647) * 2 - 1) * edge;
    out[i] = value;
    top = Math.max(top, Math.abs(value));
  }
  if (top > 0) for (let i = 0; i < out.length; i++) out[i] = (out[i]! / top) * SFX_PEAK;
  cache.set(key, out);
  return out;
}

/** The sounds a camera scene change can make. */
export type TransitionSfxId = 'whoosh' | 'chime' | 'click';
export type SceneSound = TransitionSfxId | 'off';

export const SCENE_SOUND_OPTIONS: readonly { id: SceneSound; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'whoosh', label: 'Whoosh' },
  { id: 'chime', label: 'Chime' },
  { id: 'click', label: 'Click' },
];
export const SCENE_SOUND_VOLUME = 0.7;
export const isSceneSound = (value: unknown): value is SceneSound => SCENE_SOUND_OPTIONS.some((o) => o.id === value);

const WHOOSH_SEC = 0.55;
const CLICK_SEC = 0.04;
/** Loudest sample of a whoosh or click: a touch above a node effect, as only
 * one is ever heard at a time. */
const TRANSITION_PEAK = 0.22;

/** Noise through a low-pass that opens and closes again: air going past. */
function whoosh(rate: number): Float32Array {
  const out = new Float32Array(Math.round(WHOOSH_SEC * rate));
  let seed = 1;
  let low = 0;
  let lower = 0;
  for (let i = 0; i < out.length; i++) {
    seed = (seed * 16807) % 2147483647;
    const noise = (seed / 2147483647) * 2 - 1;
    const swell = Math.sin(Math.PI * (i / (out.length - 1)));
    const k = 1 - Math.exp((-TAU * (250 + 2600 * swell * swell)) / rate);
    low += k * (noise - low);
    lower += k * (low - lower);
    out[i] = lower * swell * swell;
  }
  return out;
}

/** A single dry tick. */
function click(rate: number): Float32Array {
  const out = new Float32Array(Math.round(CLICK_SEC * rate));
  let seed = 1;
  for (let i = 0; i < out.length; i++) {
    seed = (seed * 16807) % 2147483647;
    const t = i / rate;
    const edge = Math.min(1, i / (rate * 0.001), (out.length - 1 - i) / (rate * 0.008));
    out[i] = (0.6 * ((seed / 2147483647) * 2 - 1) * Math.exp(-t * 600) + Math.sin(TAU * 1800 * t) * Math.exp(-t * 180)) * edge;
  }
  return out;
}

export const transitionDurationSec = (id: TransitionSfxId): number => (id === 'whoosh' ? WHOOSH_SEC : id === 'click' ? CLICK_SEC : sfxDurationSec('chime'));

/** The samples of one transition sound, mono, the same every time. */
export function transitionSamples(id: TransitionSfxId, rate = SFX_RATE): Float32Array {
  if (id === 'chime') return sfxSamples('chime', rate);
  const key = `transition-${id}@${rate}`;
  const known = cache.get(key);
  if (known) return known;
  const out = id === 'whoosh' ? whoosh(rate) : click(rate);
  let top = 0;
  for (const v of out) top = Math.max(top, Math.abs(v));
  if (top > 0) for (let i = 0; i < out.length; i++) out[i] = (out[i]! / top) * TRANSITION_PEAK;
  cache.set(key, out);
  return out;
}

/** A sound placed at a known time in the video. */
export interface OneShot {
  atSec: number;
  samples: Float32Array;
  level: number;
}

/** Quieter than this is not worth a voice. */
export const SFX_SILENT = 0.02;
// Shares of the video frame's short side that a 44 px node fills in a 1080p
// video: at zoom 200% it is heard in full, at 100% (a usual scene) at about a
// third, at 50% (the whole board) not at all.
export const NEAR_SHARE = 88 / 1080;
export const FAR_SHARE = 22 / 1080;
/** How loud a node at the very edge of the frame is, against one in the middle. */
const EDGE_LEVEL = 0.2;
/** Out from the middle this far (0..1) a node keeps its full level. */
const MIDDLE = 0.25;

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** "Follow camera": 0..1 for a node drawn at (x, y), `diameter` screen pixels
 * wide, seen through the video `frame`. Zoomed in on it and centred is full,
 * zoomed out or off to the side is softer, out of the picture is silent. */
export function cameraLevel(x: number, y: number, diameter: number, frame: { x: number; y: number; w: number; h: number }): number {
  if (frame.w <= 0 || frame.h <= 0) return 0;
  // 0 in the middle of the frame, 1 on its edge.
  const dx = Math.abs(x - (frame.x + frame.w / 2)) / (frame.w / 2);
  const dy = Math.abs(y - (frame.y + frame.h / 2)) / (frame.h / 2);
  const out = Math.max(dx, dy);
  if (out > 1) return 0;
  const centred = 1 - (1 - EDGE_LEVEL) * clamp01((out - MIDDLE) / (1 - MIDDLE));
  // Counted in zoom steps, so every notch of the wheel is heard alike.
  const steps = clamp01(Math.log(diameter / Math.min(frame.w, frame.h) / FAR_SHARE) / Math.log(NEAR_SHARE / FAR_SHARE));
  return centred * steps ** 1.5;
}

/** Decides which arrivals are heard: a rest per node and a cap on voices. */
export class SfxLimiter {
  private lastByNode = new Map<string, number>();
  private ends: number[] = [];
  private latest = -Infinity;

  /** `nowSec` is any steadily rising clock. One that jumps back starts over. */
  allow(nodeId: string, id: SfxId, nowSec: number): boolean {
    if (nowSec < this.latest) this.reset();
    this.latest = nowSec;
    const last = this.lastByNode.get(nodeId);
    if (last !== undefined && nowSec - last < (SHAPES[id].rest ?? SFX_COOLDOWN_SEC) - 1e-9) return false;
    this.ends = this.ends.filter((end) => end > nowSec);
    if (this.ends.length >= SFX_MAX_VOICES) return false;
    this.ends.push(nowSec + sfxDurationSec(id));
    this.lastByNode.set(nodeId, nowSec);
    return true;
  }

  reset(): void {
    this.lastByNode.clear();
    this.ends = [];
    this.latest = -Infinity;
  }
}

/** Adds an effect into channels already holding other sound, starting at
 * sample `at`, clamped so the sum never leaves full scale. */
export function mixInto(channels: readonly Float32Array[], samples: Float32Array, at: number, level = 1): void {
  for (const channel of channels) {
    const end = Math.min(samples.length, channel.length - at);
    for (let i = Math.max(0, -at); i < end; i++) channel[at + i] = Math.max(-1, Math.min(1, channel[at + i]! + samples[i]! * level));
  }
}

/** The effects of one fast export, written straight into its sound mix. */
export class SfxTrack {
  private channels: Float32Array[] = [];
  private rate = SFX_RATE;
  private nowSec = 0;
  private limiter = new SfxLimiter();

  attach(channels: Float32Array[], rate: number): void {
    this.channels = channels;
    this.rate = rate;
  }

  /** The video time set for the current frame. */
  getTime(): number {
    return this.nowSec;
  }

  /** The video time of the frame about to be drawn. */
  setTime(sec: number): void {
    this.nowSec = sec;
  }

  play(nodeId: string, id: SfxId, level = 1): void {
    if (this.channels.length === 0 || !this.limiter.allow(nodeId, id, this.nowSec)) return;
    mixInto(this.channels, sfxSamples(id, this.rate), Math.round(this.nowSec * this.rate), level);
  }
}
