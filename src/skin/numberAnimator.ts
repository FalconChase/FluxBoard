/**
 * Animated numbers (Scale Pop / Emphasis Punch, Fast Diminish / Crunch,
 * Odometer Roll). Same shape as NodeIconAnimator: a purely skin-side
 * observer. It is handed the current value each frame together with the
 * sim-driven clock (`elapsedMs`, which freezes while the sim is paused),
 * keeps a little per-key track of what is on screen, and draws. It never
 * writes to runtime state and knows nothing about node kinds.
 *
 * Counts animate the number INSIDE a formatted string ("₱1,234.50"): the
 * first number in the text is found, its decimals and thousands grouping
 * are kept, and the prefix/suffix stay as they are.
 */

export type NumberCountMode = 'instant' | 'diminish' | 'odometer';
export type NumberPopMode = 'none' | 'punch' | 'hold';

/** Saved per node (`config.numberStyle`) or per caption. All optional, so
 * anything saved before this existed reads as "instant, no pop". */
export interface NumberStyleConfig {
  countMode?: NumberCountMode;
  /** Catch-up rate (higher = faster). */
  speed?: number;
  motionBlur?: boolean;
  popOnChange?: boolean;
  popScale?: number;
  popDurationMs?: number;
}

/** What a draw function needs to animate its numbers. */
export interface NumberDrawContext {
  animator: NumberAnimator;
  elapsedMs: number;
}

export const DEFAULT_DIMINISH_SPEED = 10;
export const DEFAULT_ODOMETER_SPEED = 6;
export const DEFAULT_POP_SCALE = 1.35;
export const DEFAULT_POP_DURATION_MS = 320;

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
/** Matches easeOutBack in app/textAnimation.ts. */
export function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}
const easeInOut = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

export function isCountMode(v: unknown): v is NumberCountMode {
  return v === 'instant' || v === 'diminish' || v === 'odometer';
}

/** Reads `config.numberStyle` defensively: old saves have none. */
export function numberStyleOf(raw: unknown): NumberStyleConfig | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  return {
    countMode: isCountMode(r.countMode) ? r.countMode : undefined,
    speed: num(r.speed),
    motionBlur: r.motionBlur === true ? true : undefined,
    popOnChange: r.popOnChange === true ? true : undefined,
    popScale: num(r.popScale),
    popDurationMs: num(r.popDurationMs),
  };
}

// --- The number inside a formatted string ---------------------------------

export interface NumberInText {
  start: number;
  end: number;
  value: number;
  decimals: number;
  grouped: boolean;
}

const NUMBER_RE = /\d[\d,]*(?:\.\d+)?/;

/** The first number in `text` ("₱1,234.50 · 3 sh" finds 1234.5). A minus
 * sign directly before it counts as part of it. */
export function numberInText(text: string): NumberInText | undefined {
  const m = NUMBER_RE.exec(text);
  if (!m) return undefined;
  let start = m.index;
  const end = start + m[0].length;
  const raw = m[0];
  let value = Number(raw.replace(/,/g, ''));
  if (!Number.isFinite(value)) return undefined;
  if (start > 0 && text[start - 1] === '-') {
    start -= 1;
    value = -value;
  }
  const dot = raw.indexOf('.');
  return { start, end, value, decimals: dot < 0 ? 0 : raw.length - dot - 1, grouped: raw.includes(',') };
}

export function formatLike(value: number, decimals: number, grouped: boolean): string {
  return value.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: grouped });
}

/** `text` with its number replaced by `value`, formatted the same way. */
export function withNumber(text: string, value: number): string {
  const found = numberInText(text);
  if (!found) return text;
  return text.slice(0, found.start) + formatLike(value, found.decimals, found.grouped) + text.slice(found.end);
}

// --- Pop -------------------------------------------------------------------

interface Pop {
  mode: 'punch' | 'hold';
  startMs: number;
  scale: number;
  durationMs: number;
}

/** Scale of a pop `nowMs` after it started: punch overshoots then settles
 * back to 1; hold eases up and stays. */
export function popScaleAt(pop: Pop, nowMs: number): number {
  const p = clamp01((nowMs - pop.startMs) / Math.max(1, pop.durationMs));
  const extra = pop.scale - 1;
  if (pop.mode === 'hold') return 1 + extra * easeOutBack(p);
  const rise = 0.4;
  if (p < rise) return 1 + extra * easeOutBack(p / rise);
  return 1 + extra * (1 - easeInOut((p - rise) / (1 - rise)));
}

// --- Odometer --------------------------------------------------------------

/**
 * Reel position (0..10) of every digit of `value` printed with `decimals`
 * places, least significant first. The last digit rolls continuously; a
 * higher digit only starts rolling once the digits under it are nearly
 * about to wrap, like a real odometer.
 */
export function reelPositions(value: number, decimals: number, digits: number): number[] {
  const scaled = Math.abs(value) * Math.pow(10, decimals) + 1e-9;
  const out: number[] = [];
  for (let k = 0; k < digits; k++) {
    const q = scaled / Math.pow(10, k);
    if (k === 0) {
      out.push(q % 10);
      continue;
    }
    // Turns only while the digits below go from all nines to all zeros, so a
    // number at rest (103.19) never leaves a digit stuck half way.
    const unit = Math.pow(10, k);
    const carry = clamp01((scaled % unit) - (unit - 1));
    out.push((Math.floor(q) % 10) + carry);
  }
  return out;
}

// --- Tracks ----------------------------------------------------------------

interface NumberTrack {
  target: number;
  display: number;
  velocity: number;
  lastMs: number;
  /** Last `cuePopSeq` seen, so each cue pops exactly once. */
  cueSeq: number;
  pop?: Pop;
}

const SNAP_GAP = 0.001;
const BLUR_FLOOR = 30;
const BLUR_RANGE = 600;
const BLUR_MAX = 0.35;

export interface DrawNumberOptions {
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
  font: string;
  color: string;
  elapsedMs: number;
  style?: NumberStyleConfig;
  /** Runtime state of whatever this number belongs to: a Timeline cue's
   * pop is read from `cuePopSeq` / `cuePopMode`. */
  state?: Record<string, unknown>;
  /** False when the caller has already applied the pop transform (a badge
   * that scales its pill and its text together). */
  applyPop?: boolean;
}

export class NumberAnimator {
  private tracks = new Map<string, NumberTrack>();

  private track(key: string, elapsedMs: number): NumberTrack {
    let t = this.tracks.get(key);
    if (!t) {
      t = { target: NaN, display: NaN, velocity: 0, lastMs: elapsedMs, cueSeq: 0 };
      this.tracks.set(key, t);
    }
    return t;
  }

  /** Call once per number per frame with the sim-driven clock. */
  syncValue(key: string, targetValue: number, elapsedMs: number, style?: NumberStyleConfig): void {
    const t = this.track(key, elapsedMs);
    const dt = Math.max(0, elapsedMs - t.lastMs);
    // Clock went backwards (sim reset): start over.
    if (elapsedMs < t.lastMs) {
      t.pop = undefined;
      t.cueSeq = 0;
      t.display = targetValue;
      t.velocity = 0;
    }
    t.lastMs = elapsedMs;
    if (!Number.isFinite(targetValue)) return;
    if (!Number.isFinite(t.target) || !Number.isFinite(t.display)) {
      t.target = targetValue;
      t.display = targetValue;
      t.velocity = 0;
      return;
    }
    if (style?.popOnChange && targetValue !== t.target) {
      this.triggerPop(key, elapsedMs, 'punch', style.popScale, style.popDurationMs);
    }
    t.target = targetValue;
    const mode = style?.countMode ?? 'instant';
    if (mode === 'instant') {
      t.display = targetValue;
      t.velocity = 0;
      return;
    }
    const speed = style?.speed && style.speed > 0 ? style.speed : mode === 'odometer' ? DEFAULT_ODOMETER_SPEED : DEFAULT_DIMINISH_SPEED;
    const gap = targetValue - t.display;
    if (Math.abs(gap) < SNAP_GAP) {
      t.display = targetValue;
      t.velocity = 0;
      return;
    }
    const step = gap * (1 - Math.exp((-speed * dt) / 1000));
    t.display += step;
    t.velocity = dt > 0 ? (Math.abs(step) / dt) * 1000 : t.velocity;
  }

  /** Starts a pop on `key` at `clockMs`. */
  triggerPop(key: string, clockMs: number, mode: 'punch' | 'hold', scale = DEFAULT_POP_SCALE, durationMs = DEFAULT_POP_DURATION_MS): void {
    this.track(key, clockMs).pop = { mode, startMs: clockMs, scale: Math.max(1, scale), durationMs: Math.max(1, durationMs) };
  }

  /** Fires a pop when a Timeline cue has bumped `state.cuePopSeq` since the
   * last look. A first look never pops, and a Reset (the counter going back
   * down) lets go of a held pop. */
  syncCue(key: string, state: Record<string, unknown> | undefined, elapsedMs: number, style?: NumberStyleConfig): void {
    const t = this.track(key, elapsedMs);
    const seq = typeof state?.cuePopSeq === 'number' ? state.cuePopSeq : 0;
    if (seq < t.cueSeq) t.pop = undefined;
    else if (seq > t.cueSeq) {
      this.triggerPop(key, elapsedMs, state?.cuePopMode === 'hold' ? 'hold' : 'punch', style?.popScale, style?.popDurationMs);
    }
    t.cueSeq = seq;
  }

  /** Current pop scale of `key` (1 when there is none). */
  popScale(key: string, elapsedMs: number): number {
    const pop = this.tracks.get(key)?.pop;
    return pop ? popScaleAt(pop, elapsedMs) : 1;
  }

  /** What is on screen now (the target until a count has started). */
  displayValue(key: string): number | undefined {
    const v = this.tracks.get(key)?.display;
    return v === undefined || !Number.isFinite(v) ? undefined : v;
  }

  velocityOf(key: string): number {
    return this.tracks.get(key)?.velocity ?? 0;
  }

  /** Forgets every track (a new project). */
  clear(): void {
    this.tracks.clear();
  }

  /**
   * Draws `formattedText` at (x, y) with the pop, count and blur applied.
   * `numericValue` is what the text shows; pass NaN to read it out of the
   * text itself.
   */
  drawAnimatedNumber(ctx: CanvasRenderingContext2D, key: string, formattedText: string, numericValue: number, x: number, y: number, opts: DrawNumberOptions): void {
    const style = opts.style;
    const found = numberInText(formattedText);
    const target = Number.isFinite(numericValue) ? numericValue : (found?.value ?? NaN);
    this.syncValue(key, target, opts.elapsedMs, style);
    this.syncCue(key, opts.state, opts.elapsedMs, style);

    const mode = style?.countMode ?? 'instant';
    const track = this.tracks.get(key)!;
    const shown = Number.isFinite(track.display) ? track.display : target;
    const scale = opts.applyPop === false ? 1 : this.popScale(key, opts.elapsedMs);

    ctx.save();
    if (scale !== 1) {
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      ctx.translate(-x, -y);
    }
    ctx.font = opts.font;
    ctx.fillStyle = opts.color;
    ctx.textAlign = opts.align ?? 'left';
    ctx.textBaseline = opts.baseline ?? 'alphabetic';

    if (mode === 'odometer' && found && Number.isFinite(shown)) {
      drawOdometer(ctx, formattedText, found, shown, x, y, opts);
    } else {
      const text = mode === 'diminish' && found && Number.isFinite(shown) ? withNumber(formattedText, shown) : formattedText;
      const blur = mode === 'diminish' && style?.motionBlur ? clamp01((track.velocity - BLUR_FLOOR) / BLUR_RANGE) * BLUR_MAX : 0;
      if (blur > 0.01) drawCrunch(ctx, text, x, y, blur, opts);
      else ctx.fillText(text, x, y);
    }
    ctx.restore();
  }
}

function fontPxOf(font: string): number {
  const m = /(\d+(?:\.\d+)?)px/.exec(font);
  return m ? Number(m[1]) : 12;
}

/** A fast count: stretched upright, with faint ghosts above and below. */
function drawCrunch(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, blur: number, opts: DrawNumberOptions): void {
  const px = fontPxOf(opts.font);
  const spread = blur * px * 0.45;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, 1 + blur);
  const alpha = ctx.globalAlpha;
  ctx.globalAlpha = alpha * 0.22;
  ctx.fillText(text, 0, -spread);
  ctx.fillText(text, 0, spread);
  ctx.globalAlpha = alpha;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function drawOdometer(ctx: CanvasRenderingContext2D, text: string, found: NumberInText, shown: number, x: number, y: number, opts: DrawNumberOptions): void {
  const px = fontPxOf(opts.font);
  const h = px * 1.15;
  const align = opts.align ?? 'left';
  const total = ctx.measureText(text).width;
  const left = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  const baseline = opts.baseline ?? 'alphabetic';
  const top = baseline === 'top' ? y : baseline === 'bottom' ? y - h : baseline === 'alphabetic' ? y - px * 0.85 : y - h / 2;

  let digitsLeft = 0;
  for (let i = found.start; i < found.end; i++) if (/\d/.test(text[i]!)) digitsLeft++;
  const reels = reelPositions(shown, found.decimals, digitsLeft);

  ctx.textAlign = 'left';
  let k = digitsLeft;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    const cx = left + ctx.measureText(text.slice(0, i)).width;
    if (i < found.start || i >= found.end || !/\d/.test(ch)) {
      ctx.fillText(ch, cx, y);
      continue;
    }
    k -= 1;
    const pos = reels[k]!;
    const lo = Math.floor(pos);
    const t = pos - lo;
    const cw = ctx.measureText(ch).width;
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx - 0.5, top, cw + 1, h);
    ctx.clip();
    ctx.fillText(String(lo % 10), cx, y - t * h);
    if (t > 0.001) ctx.fillText(String((lo + 1) % 10), cx, y + (1 - t) * h);
    ctx.restore();
  }
}
