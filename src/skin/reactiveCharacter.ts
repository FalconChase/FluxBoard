import { MoodTracker, commandedMood, moodSubject, readMood, MOODS, type Mood, type MoodDeps, type MoodSetting } from '../core/nodes/mood';
import type { EdgeId, NodeId } from '../core/types';
import { BUILTIN_CHARACTERS, isBuiltinCharacter } from './characters';
import { currentCharacterId } from './legacyAssets';
import type { FigureLook } from './styles/figureParts';
import { findMap } from './maps';
import { isBuilding } from './figures';
import { characterShape, drawPersonFrame, isPersonCharacter, presetLook, type PersonFrame, type PersonStyle } from './people';
import { actionRig, blend, characterRig, ease, expressing, type PersonPose, type Rig } from './peopleRig';
import { isFullBodyAction, type ActionState, type CharacterAction, type Playing } from '../core/actions';
import type { CustomIconDef, CustomIconLibrary } from './customIconLibrary';
import type { CueGesture } from '../core/cues';
import { gestureMotion, moodMotion, STILL, type MoodMotion } from './moodMotion';
import { INK_ON_PAPER, imageStates, moodImageUrl, type Tone } from './reactiveSvg';
import { darkenHex } from './canvasUtil';

/**
 * Reactive characters: which picture shows for which mood, and drawing it.
 */

/** How a character decides its mood and which pictures it uses. */
export interface ReactiveSettings {
  /** Unset = 'auto'. */
  mood?: MoodSetting;
  /** A separate library picture for a mood, instead of the main file's. */
  slots?: Partial<Record<Mood, string>>;
  /** The node it reacts to. Unset: a node's character uses its own node
   * (or one wired to it); a free-standing one follows nothing. */
  follow?: NodeId;
  /** False holds it still. */
  motion?: boolean;
  /** Balance in pesos at which an Account or Yield counts as there. */
  goal?: number;
  /** Jointed figures only: what it does when no cue or scene says. */
  action?: CharacterAction;
  /** Jointed figures only. Unset: right. */
  facing?: 'left' | 'right';
  /** Pictograms only: colours, hands, feet and depth. */
  look?: FigureLook;
  /** Jointed figures on a badge: show the whole body, not just knees up. */
  fullBody?: boolean;
}

/** A character attached to a node (SkinConfig). */
export interface NodeCharacter extends ReactiveSettings {
  character: string;
  /** Diameter in world units. */
  size?: number;
  badge?: boolean;
}

export const NODE_CHARACTER_DEFAULT_SIZE = 64;
/** The size a character dropped on empty canvas starts at. */
export const FREE_CHARACTER_SIZE = 90;
/** People stand taller than an icon. */
/** A character inserted as a preset wears it unless told otherwise. */
function withPreset(character: string, look: FigureLook | undefined): FigureLook | undefined {
  const preset = presetLook(character);
  return preset ? { ...preset, ...look } : look;
}

const standsTall = (id: string): boolean => isBuilding(currentCharacterId(id)) || isPersonCharacter(id);
export const freeCharacterSize = (id: string): number => (standsTall(id) ? 160 : FREE_CHARACTER_SIZE);

/** Pencil on a light board, chalk on a dark one. */
export function boardTone(background: string): Tone {
  const hex = /^#([0-9a-f]{6})$/i.exec(background)?.[1];
  if (!hex) return INK_ON_PAPER;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
  // Green screen: keep a white fill, or the figure would be keyed out too.
  if (g > 200 && r < 60 && b < 60) return INK_ON_PAPER;
  return 0.299 * r + 0.587 * g + 0.114 * b < 128 ? { ink: '#ece7da', paper: background } : INK_ON_PAPER;
}

export const MOOD_BADGE: Record<Mood, string> = { neutral: '#ffffff', happy: '#dcfce7', worried: '#fef3c7', sad: '#fee2e2' };

export function findPicture(library: CustomIconLibrary, id: string): CustomIconDef | undefined {
  const current = currentCharacterId(id);
  return BUILTIN_CHARACTERS.find((c) => c.id === current) ?? findMap(id) ?? library.get(id);
}

/** Whether a library picture changes with mood by itself. */
export function isMultiState(library: CustomIconLibrary, id: string): boolean {
  if (isBuiltinCharacter(id)) return true;
  const entry = library.get(id);
  return !!entry && imageStates(entry.dataUrl).length > 0;
}

/** What to load for a mood: that mood's own slot, else the main file. */
export function moodPicture(library: CustomIconLibrary, id: string, slots: ReactiveSettings['slots'], mood: Mood, tone?: Tone): string | undefined {
  const slot = slots?.[mood];
  const entry = (slot ? findPicture(library, slot) : undefined) ?? findPicture(library, id);
  return entry && moodImageUrl(entry.dataUrl, mood, tone);
}

export interface CharacterFrame {
  mood: Mood;
  image: HTMLImageElement | undefined;
  motion: MoodMotion;
  /** A whole person or building: a node's badge frames it from the knees up. */
  tall?: boolean;
  /** A jointed person, drawn live instead of from `image`. */
  person?: PersonFrame;
  /** Set for a sketched figure: the ink for the ground under its feet. */
  ground?: string;
  /** 0 framed for a badge, 1 the whole body; in between while changing. */
  full?: number;
}

export interface MoodClock {
  tick: number;
  nowMs: number;
  /** The clock cycles run by: Timeline time, so takes match. Unset: `nowMs`.
   * `nowMs` still times how long ago something happened. */
  phaseMs?: number;
  running: boolean;
}

export interface CharacterSources extends MoodDeps {
  getEdge: (id: EdgeId) => { active: boolean } | undefined;
}

/** How long a person takes to change posture with its mood. */
const POSTURE_MS = 600;

const hash = (s: string): number => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
};

/** One per canvas: remembers moods and keeps the pictures loaded. */
export class CharacterDirector {
  private tracker = new MoodTracker();
  private images = new Map<string, HTMLImageElement>();
  /** The last gesture cue each character has seen, and when it began. */
  private gestures = new Map<string, { seq: number; sinceMs: number }>();

  /** Each person's mood, the one before it, and when it changed. */
  private postures = new Map<string, { mood: Mood; from: Mood; at: number }>();

  constructor(private library: CustomIconLibrary) {}

  /** Forgets everything seen, so a take starts the same way every time. */
  reset(): void {
    this.tracker.clear();
    this.gestures.clear();
    this.postures.clear();
  }

  private person(key: string, character: string, mood: Mood, still: boolean, clock: MoodClock, ink: string, action: ActionState | undefined): PersonFrame | undefined {
    const shape = characterShape(character);
    if (!shape) return undefined;
    const [style, pose] = shape.split('-') as [PersonStyle, PersonPose];
    const now = clock.phaseMs ?? clock.nowMs;
    let held = this.postures.get(key);
    // Set by hand while paused, or the clock wound back: no easing into it.
    if (!held || !clock.running || now < held.at) held = { mood, from: mood, at: -Infinity };
    else if (held.mood !== mood) held = { mood, from: held.mood, at: now };
    this.postures.set(key, held);
    const ms = still ? undefined : now + (hash(key) % 4000);
    const t = still ? 1 : ease((now - held.at) / POSTURE_MS);
    const from = held.from;
    const posture = (): Rig => (t >= 1 ? characterRig(pose, mood, ms) : blend(characterRig(pose, from, ms), characterRig(pose, mood, ms), t));
    const offset = hash(key) % 4000;
    const rigOf = (p: Playing): Rig => {
      if (!p.action) return posture();
      // Motion off holds an unprompted action still; a cued one still plays.
      const at = p.ambient ? (still ? 0 : p.ms + offset) : p.ms;
      const acting = actionRig(p.action, at);
      // The mood moves the head and back; the limbs stay with the action.
      return t >= 1 ? expressing(acting, mood) : blend(expressing(acting, from), expressing(acting, mood), t);
    };
    const rig = !action ? posture() : !action.from ? rigOf(action.to) : blend(rigOf(action.from), rigOf(action.to), ease(action.t));
    return { rig, style, pose, mood, ink, ms };
  }

  private image(url: string): HTMLImageElement {
    let img = this.images.get(url);
    if (!img) {
      img = new Image();
      img.src = url;
      this.images.set(url, img);
    }
    return img;
  }

  /** The mood to show: set by hand, else by a Command, else read from the
   * money it watches. `host` is the node it sits on, if any. */
  mood(key: string, settings: ReactiveSettings, host: NodeId | undefined, src: CharacterSources, clock: MoodClock): Mood {
    const watched = settings.follow && src.getNode(settings.follow) ? settings.follow : host;
    const subject = watched === undefined ? undefined : moodSubject(watched, src);
    // Read even when overridden, so letting go picks up where things stand.
    const auto = this.tracker.auto(key, subject === undefined ? {} : readMood(subject, src, settings.goal), clock.tick, clock.nowMs);
    if (settings.mood && settings.mood !== 'auto') return settings.mood;
    const live = (edge: EdgeId): boolean => src.getEdge(edge)?.active === true;
    for (const id of [host, watched, subject]) {
      const commanded = id === undefined ? undefined : commandedMood(src.getState(id) ?? {}, live);
      if (commanded) return commanded;
    }
    return auto;
  }

  /** Call once a frame for every character, on screen or not, so none
   * misses what happened to the money it watches. */
  frame(
    key: string,
    character: string,
    settings: ReactiveSettings & { fullBody?: boolean },
    host: NodeId | undefined,
    src: CharacterSources,
    clock: MoodClock,
    tone: Tone = INK_ON_PAPER,
    gesture?: CueGesture,
    action?: ActionState,
  ): CharacterFrame {
    const mood = this.mood(key, settings, host, src, clock);
    const since = this.tracker.since(key, mood, clock.tick, clock.nowMs, clock.running);
    // Load every mood up front, so a switch never flashes empty mid-recording.
    for (const m of MOODS) {
      const url = moodPicture(this.library, character, settings.slots, m, tone);
      if (url) this.image(url);
    }
    const url = moodPicture(this.library, character, settings.slots, mood, tone);
    // Cycles and ages are read off the phase clock, so they match between takes.
    const phase = clock.phaseMs ?? clock.nowMs;
    const inPhase = (ms: number): number => phase - (clock.nowMs - ms);
    // Every character is remembered with or without a gesture, so its first
    // one plays. One already there when first seen is old news.
    const played = this.gestures.get(key);
    const seq = gesture?.seq ?? 0;
    if (!played || played.seq !== seq) this.gestures.set(key, { seq, sinceMs: played && seq > played.seq ? clock.nowMs : -Infinity });
    const playing = gesture ? this.gestures.get(key) : undefined;
    const active = gesture && playing && Number.isFinite(playing.sinceMs) ? { kind: gesture.kind, sinceMs: inPhase(playing.sinceMs) } : undefined;
    const base = settings.motion === false ? STILL : moodMotion(mood, phase, inPhase(since), hash(key) % 1500, active);
    const motion = settings.motion === false && active ? moodMotion('neutral', phase, -Infinity, 0, active) : base;
    // A picture chosen for this mood replaces the jointed figure.
    const person = settings.slots?.[mood] ? undefined : this.person(key, character, mood, settings.motion === false, clock, tone.ink, action);
    if (person) {
      // Its joints do the moving; only a cued gesture moves the whole figure.
      const gestured = active ? gestureMotion(active.kind, phase - active.sinceMs) : STILL;
      const whole = (p: Playing | undefined): number => (settings.fullBody || isFullBodyAction(p?.action) ? 1 : 0);
      const full = !action?.from ? whole(action?.to) : whole(action.from) + (whole(action.to) - whole(action.from)) * ease(action.t);
      const dressed = { ...person, flip: settings.facing === 'left', look: withPreset(character, settings.look), paper: tone.paper };
      return { mood, image: undefined, person: dressed, motion: gestured, tall: true, full };
    }
    return { mood, image: url ? this.image(url) : undefined, motion, tall: standsTall(character), ground: isBuilding(currentCharacterId(character)) ? tone.ink : undefined };
  }
}

/** A few drafting strokes for the floor. They stay put while the figure moves. */
function drawGround(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, ink: string): void {
  ctx.save();
  ctx.strokeStyle = ink;
  ctx.lineCap = 'round';
  const line = (x0: number, y0: number, x1: number, y1: number, width: number, alpha: number): void => {
    ctx.globalAlpha *= alpha;
    ctx.lineWidth = Math.max(0.5, w * width);
    ctx.beginPath();
    ctx.moveTo(x + w * x0, y + w * y0);
    ctx.lineTo(x + w * x1, y + w * y1);
    ctx.stroke();
    ctx.globalAlpha /= alpha;
  };
  line(-0.42, -0.015, 0.4, -0.02, 0.008, 0.7);
  line(-0.3, 0.012, 0.47, 0.004, 0.004, 0.45);
  for (let i = 0; i < 7; i++) line(-0.22 + i * 0.085, -0.012, -0.27 + i * 0.085, 0.028, 0.004, 0.4);
  ctx.restore();
}

/** A whole figure is too thin to read inside a node's badge, so there it is
 * framed from the knees up. The square of the drawing shown, in its own
 * 200 x 262 units. */
const PORTRAIT = { x: 22, y: 6, side: 172, width: 200 };

function drawPortrait(ctx: CanvasRenderingContext2D, img: HTMLImageElement, motion: MoodMotion, x: number, y: number, size: number): void {
  const unit = img.naturalWidth / PORTRAIT.width;
  const { dx, dy, rot, sx, sy } = motion;
  ctx.beginPath();
  ctx.arc(x, y, size / 2 - 1, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(x + dx * size, y + size / 2 + dy * size);
  ctx.rotate(rot);
  ctx.scale(sx, sy);
  ctx.drawImage(img, PORTRAIT.x * unit, PORTRAIT.y * unit, PORTRAIT.side * unit, PORTRAIT.side * unit, -size / 2, -size, size, size);
}

/** The same framing as a pictured figure: whole, or from the knees up on a
 * badge. `full` eases between the two, the circle's crop opening with it. */
function drawLivePerson(ctx: CanvasRenderingContext2D, person: PersonFrame, motion: MoodMotion, x: number, y: number, size: number, badge: string | undefined, full: number): void {
  const { dx, dy, rot, sx, sy } = motion;
  const onBadge = badge !== undefined;
  if (onBadge && full < 1) {
    ctx.beginPath();
    ctx.arc(x, y, size / 2 - 1 + full * size, 0, Math.PI * 2);
    ctx.clip();
  }
  ctx.translate(x + dx * size, y + size / 2 + dy * size);
  ctx.rotate(rot);
  ctx.scale(sx, sy);
  // How much of the drawing is framed: the portrait square, or all of it.
  const crop = onBadge ? 1 - full : 0;
  const mix = (whole: number, portrait: number): number => whole + (portrait - whole) * crop;
  const unit = size / mix(262, PORTRAIT.side);
  ctx.scale(unit, unit);
  ctx.translate(-mix(100, PORTRAIT.x + PORTRAIT.side / 2), -mix(262, PORTRAIT.y + PORTRAIT.side));
  // The badge is light, so there the figure is always in dark ink.
  drawPersonFrame(ctx, badge ? { ...person, ink: INK_ON_PAPER.ink, paper: badge } : person);
}

/** Draws the character into a `size` box centred on (x, y), moving about
 * the middle of its bottom edge. `badge` is the circle's colour. */
export function drawCharacter(ctx: CanvasRenderingContext2D, frame: CharacterFrame, x: number, y: number, size: number, badge?: string): void {
  ctx.save();
  if (badge) {
    ctx.beginPath();
    ctx.arc(x, y, size / 2, 0, Math.PI * 2);
    ctx.fillStyle = badge;
    ctx.fill();
    ctx.strokeStyle = darkenHex(badge, 0.25);
    ctx.lineWidth = Math.max(1, size / 40);
    ctx.stroke();
  }
  const img = frame.image;
  const ready = !!img && img.complete && img.naturalWidth > 0;
  if (frame.person) {
    drawLivePerson(ctx, frame.person, frame.motion, x, y, size, badge, frame.full ?? 0);
  } else if (ready && badge && frame.tall) {
    drawPortrait(ctx, img, frame.motion, x, y, size);
  } else if (ready) {
    const box = badge ? size * 0.82 : size;
    const aspect = img.naturalWidth / img.naturalHeight;
    const w = aspect >= 1 ? box : box * aspect;
    const h = aspect >= 1 ? box / aspect : box;
    const { dx, dy, rot, sx, sy } = frame.motion;
    if (frame.ground) drawGround(ctx, x, y + h / 2, w, frame.ground);
    ctx.translate(x + dx * size, y + h / 2 + dy * size);
    ctx.rotate(rot);
    ctx.scale(sx, sy);
    ctx.drawImage(img, -w / 2, -h, w, h);
  } else {
    // Still loading, or the picture was removed from the library.
    ctx.beginPath();
    ctx.arc(x, y, size * 0.3, 0, Math.PI * 2);
    ctx.strokeStyle = '#9aa1ab';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}
