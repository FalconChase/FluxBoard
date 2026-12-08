import type { Mood } from '../core/nodes/mood';
import type { CustomIconDef } from './customIconLibrary';
import { svgToDataUrl, type Tone } from './reactiveSvg';

/**
 * Two simple people packs from one pose skeleton: solid pictograms, and
 * white line-art figures with a thin dark outline.
 *
 * A pose is a few joints. `parts` turns it into limbs, a torso and a head,
 * which are written out as SVG (the placeable characters) or drawn straight
 * to the canvas (people moving along a path). Both face right.
 */

export const PERSON_POSES = ['stand', 'walk', 'sit', 'think'] as const;
export type PersonPose = (typeof PERSON_POSES)[number];
export type PersonStyle = 'picto' | 'line';
export type PersonShape = `${PersonStyle}-${PersonPose}`;

export const PERSON_SHAPES: readonly PersonShape[] = (['picto', 'line'] as const).flatMap((style) => PERSON_POSES.map((pose): PersonShape => `${style}-${pose}`));

export const isPersonShape = (shape: string): shape is PersonShape => (PERSON_SHAPES as readonly string[]).includes(shape);

const POSE_NAMES: Record<PersonPose, string> = { stand: 'standing', walk: 'walking', sit: 'sitting', think: 'thinking' };
const STYLE_NAMES: Record<PersonStyle, string> = { picto: 'Pictogram', line: 'Line figure' };

export const personName = (shape: PersonShape): string => {
  const [style, pose] = shape.split('-') as [PersonStyle, PersonPose];
  return `${STYLE_NAMES[style]} ${POSE_NAMES[pose]}`;
};

/* ---------------------------------------------------------------- skeleton */

type P = readonly [number, number];
/** Elbow and hand, or knee and foot. */
type Limb = readonly [P, P];

interface Skeleton {
  head: P;
  neck: P;
  hip: P;
  /** Half the shoulder and hip spread: wide seen from the front, narrow side-on. */
  spread: readonly [number, number];
  armBack: Limb;
  armFront: Limb;
  legBack: Limb;
  legFront: Limb;
  seat?: boolean;
}

const SKELETONS: Record<PersonPose, Skeleton> = {
  stand: {
    head: [100, 40], neck: [100, 76], hip: [100, 148], spread: [27, 11],
    armBack: [[69, 124], [67, 162]], armFront: [[131, 124], [133, 162]],
    legBack: [[88, 198], [85, 246]], legFront: [[112, 198], [115, 246]],
  },
  walk: {
    head: [108, 40], neck: [104, 76], hip: [96, 146], spread: [6, 3],
    armBack: [[76, 108], [62, 140]], armFront: [[126, 112], [150, 134]],
    legBack: [[80, 196], [56, 240]], legFront: [[120, 192], [132, 246]],
  },
  sit: {
    head: [84, 66], neck: [82, 100], hip: [82, 172], spread: [5, 3],
    armBack: [[92, 142], [120, 160]], armFront: [[98, 144], [130, 158]],
    legBack: [[130, 174], [130, 244]], legFront: [[140, 180], [144, 246]],
    seat: true,
  },
  think: {
    head: [102, 41], neck: [99, 77], hip: [99, 148], spread: [22, 11],
    armBack: [[70, 126], [128, 126]], armFront: [[148, 114], [118, 68]],
    legBack: [[88, 198], [86, 246]], legFront: [[110, 198], [114, 246]],
  },
};

/** A stride at `step` turns of the walk cycle (one turn is two steps). */
function striding(step: number): Skeleton {
  const base = SKELETONS.walk;
  const turn = step * Math.PI * 2;
  const swing = Math.cos(turn);
  const [hx, hy] = base.hip;
  const [nx, ny] = base.neck;
  // The foot travelling forward comes off the ground.
  const leg = (reach: number, lift: number): Limb => {
    const foot: P = [hx + 38 * reach, 246 - lift];
    return [[(hx + foot[0]) / 2 + 9, (hy + foot[1]) / 2 - lift * 0.3], foot];
  };
  const arm = (reach: number): Limb => [[nx + 24 * reach, ny + 34], [nx + 44 * reach + 4, ny + 62]];
  return {
    ...base,
    legFront: leg(swing, Math.max(0, -Math.sin(turn)) * 18),
    legBack: leg(-swing, Math.max(0, Math.sin(turn)) * 18),
    armFront: arm(-swing * 0.9),
    armBack: arm(swing * 0.9),
  };
}

/* ------------------------------------------------------------------- parts */

type Part =
  | { kind: 'limb'; points: readonly P[]; width: number }
  | { kind: 'body'; points: readonly P[] }
  | { kind: 'head'; at: P; r: number };

const ARM = 15;
const LEG = 19;
const HEAD = 23;

/** The figure from back to front. */
function parts(s: Skeleton): Part[] {
  const [wide, narrow] = s.spread;
  const [nx, ny] = s.neck;
  const [hx, hy] = s.hip;
  const arm = (side: 1 | -1, [elbow, hand]: Limb): Part => ({ kind: 'limb', points: [[nx + side * wide, ny + 6], elbow, hand], width: ARM });
  const leg = (side: 1 | -1, [knee, foot]: Limb): Part => ({ kind: 'limb', points: [[hx + side * narrow, hy], knee, foot], width: LEG });
  const torso: Part = { kind: 'body', points: [[nx - 17, ny], [nx + 17, ny], [hx + 14, hy], [hx - 14, hy]] };
  return [arm(-1, s.armBack), leg(-1, s.legBack), leg(1, s.legFront), torso, { kind: 'head', at: s.head, r: HEAD }, arm(1, s.armFront)];
}

/** The stool under a seated figure. */
const SEAT: readonly (readonly P[])[] = [
  [[52, 118], [52, 246]],
  [[52, 191], [108, 191]],
  [[104, 191], [104, 246]],
];

/* --------------------------------------------------------------------- svg */

const LINE_INK = '#1f2937';
const LINE_FILL = '#ffffff';
/** Thickness of a line figure's outline, in drawing units. */
const OUTLINE = 3.2;

const n = (v: number): string => String(Math.round(v * 10) / 10);
const path = (points: readonly P[], close = false): string => `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}${close ? 'Z' : ''}`;
const strokeSvg = (d: string, width: number, color: string, fill = 'none'): string =>
  `<path d="${d}" fill="${fill}" stroke="${color}" stroke-width="${n(width)}" stroke-linecap="round" stroke-linejoin="round"/>`;

function partSvg(part: Part, style: PersonStyle): string {
  // Pictograms take the board's ink, so they turn light on a dark board.
  if (style === 'picto') {
    if (part.kind === 'limb') return strokeSvg(path(part.points), part.width, 'currentColor');
    if (part.kind === 'body') return strokeSvg(path(part.points, true), 10, 'currentColor', 'currentColor');
    return `<circle cx="${n(part.at[0])}" cy="${n(part.at[1])}" r="${part.r}" fill="currentColor"/>`;
  }
  if (part.kind === 'limb') return strokeSvg(path(part.points), part.width + OUTLINE * 2, LINE_INK) + strokeSvg(path(part.points), part.width, LINE_FILL);
  if (part.kind === 'body') return strokeSvg(path(part.points, true), 10 + OUTLINE * 2, LINE_INK, LINE_INK) + strokeSvg(path(part.points, true), 10, LINE_FILL, LINE_FILL);
  return `<circle cx="${n(part.at[0])}" cy="${n(part.at[1])}" r="${part.r}" fill="${LINE_FILL}" stroke="${LINE_INK}" stroke-width="${OUTLINE}"/>`;
}

const seatSvg = (style: PersonStyle): string =>
  SEAT.map((leg) => (style === 'picto' ? strokeSvg(path(leg), 9, 'currentColor') : strokeSvg(path(leg), 9 + OUTLINE * 2, LINE_INK) + strokeSvg(path(leg), 9, LINE_FILL))).join('');

const MOOD_COLOR: Record<Exclude<Mood, 'neutral'>, string> = { happy: '#16a34a', worried: '#d97706', sad: '#dc2626' };

/** A small coloured mark by the head, so a figure can still react. */
function moodMark(mood: Mood, [x, y]: P): string {
  if (mood === 'neutral') return '';
  const marks = {
    happy: `M${n(x + 30)} ${n(y - 6)}l14 -10M${n(x + 20)} ${n(y - 24)}l8 -13M${n(x + 34)} ${n(y + 10)}l17 -1`,
    worried: `M${n(x + 38)} ${n(y - 26)}v20M${n(x + 38)} ${n(y + 5)}v0.1`,
    sad: `M${n(x + 34)} ${n(y - 16)}v13M${n(x + 47)} ${n(y - 6)}v13M${n(x + 34)} ${n(y + 8)}v8`,
  };
  return strokeSvg(marks[mood], 7, MOOD_COLOR[mood]);
}

/** The dots of a thought, over a thinking figure with nothing else to show. */
const thought = ([x, y]: P): string =>
  [[32, -8, 4], [42, -22, 6], [58, -32, 8]].map(([dx, dy, r]) => `<circle cx="${x + dx!}" cy="${y + dy!}" r="${r}" fill="#94a3b8"/>`).join('');

function personSvg(style: PersonStyle, pose: PersonPose): string {
  const layers = (['neutral', 'happy', 'worried', 'sad'] as const).map((mood) => {
    const base = SKELETONS[pose];
    // Downcast when sad: the head sinks and leans forward.
    const s: Skeleton = mood === 'sad' && pose !== 'think' ? { ...base, head: [base.head[0] + 8, base.head[1] + 9] } : base;
    const figure = parts(s).map((p) => partSvg(p, style)).join('');
    const extra = mood === 'neutral' ? (pose === 'think' ? thought(s.head) : '') : moodMark(mood, s.head);
    return `<g id="state-${mood}">${s.seat ? seatSvg(style) : ''}${figure}${extra}</g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 262">${layers.join('')}</svg>`;
}

const pack = (style: PersonStyle): CustomIconDef[] =>
  PERSON_POSES.map((pose) => ({ id: `builtin-${style}-${pose}`, name: personName(`${style}-${pose}`), dataUrl: svgToDataUrl(personSvg(style, pose)) }));

export const PICTOGRAM_CHARACTERS: readonly CustomIconDef[] = pack('picto');
export const LINE_CHARACTERS: readonly CustomIconDef[] = pack('line');

export const isPersonCharacter = (id: string): boolean => id.startsWith('builtin-') && isPersonShape(id.slice('builtin-'.length));

/* ------------------------------------------------------------------ canvas */

/** A near-black pictogram would vanish on a dark board, so there it takes the
 * board's chalk. A line figure carries its own white fill. */
export function personInk(shape: PersonShape, color: string, tone: Tone): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1];
  const dim = !!hex && [0, 2, 4].every((i) => parseInt(hex.slice(i, i + 2), 16) < 90);
  // Ink on paper is the only tone with a white fill.
  return shape.startsWith('picto') && dim && tone.paper !== '#ffffff' ? tone.ink : color;
}

function trace(ctx: CanvasRenderingContext2D, points: readonly P[], close = false): void {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  if (close) ctx.closePath();
}

function line(ctx: CanvasRenderingContext2D, points: readonly P[], width: number, color: string): void {
  trace(ctx, points);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
}

/**
 * A person on a path, centred on the origin and facing right. `r` is the
 * packet's size in screen pixels; the figure stands about four of them tall.
 * `color` fills a pictogram and outlines a line figure. A walking figure
 * strides when given `step`, in turns of the walk cycle.
 */
export function drawPerson(ctx: CanvasRenderingContext2D, shape: PersonShape, r: number, color: string, step?: number): void {
  const [style, pose] = shape.split('-') as [PersonStyle, PersonPose];
  const s = pose === 'walk' && step !== undefined ? striding(step) : SKELETONS[pose];
  // Drawn small, a hairline outline would vanish.
  const scale = (r * 4) / 240;
  const outline = Math.max(OUTLINE, 1 / scale);
  const solid = style === 'picto';

  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-100, -137);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const limb = (points: readonly P[], width: number): void => {
    if (!solid) line(ctx, points, width + outline * 2, color);
    line(ctx, points, width, solid ? color : LINE_FILL);
  };
  if (s.seat) for (const leg of SEAT) limb(leg, 9);
  for (const part of parts(s)) {
    if (part.kind === 'limb') limb(part.points, part.width);
    else if (part.kind === 'body') {
      if (!solid) {
        trace(ctx, part.points, true);
        ctx.lineWidth = 10 + outline * 2;
        ctx.strokeStyle = ctx.fillStyle = color;
        ctx.fill();
        ctx.stroke();
      }
      trace(ctx, part.points, true);
      ctx.lineWidth = 10;
      ctx.strokeStyle = ctx.fillStyle = solid ? color : LINE_FILL;
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(part.at[0], part.at[1], part.r, 0, Math.PI * 2);
      ctx.fillStyle = solid ? color : LINE_FILL;
      ctx.fill();
      if (!solid) {
        ctx.lineWidth = outline;
        ctx.strokeStyle = color;
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}
