import { MOODS, type Mood } from '../core/nodes/mood';
import type { CustomIconDef } from './customIconLibrary';
import { svgToDataUrl, type Tone } from './reactiveSvg';
import { PERSON_POSES, REST, characterRig, joints, travellerRig, type Gait, type P, type PersonPose, type Rig, type Segment } from './peopleRig';

/**
 * Two simple people packs from one pose skeleton: solid pictograms, and
 * white line-art figures with a thin dark outline.
 *
 * The skeleton and its animations are in peopleRig.ts. This draws it: as
 * layered SVG (thumbnails, and a file to copy) and straight onto the canvas
 * (everything that moves).
 */

export { PERSON_POSES, type PersonPose };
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

const split = (shape: PersonShape): [PersonStyle, PersonPose] => shape.split('-') as [PersonStyle, PersonPose];

/* ------------------------------------------------------------------- parts */

const ARM = 15;
const LEG = 19;
const HEAD = 23;
const SEAT_BAR = 9;
/** The stool under a seated figure. */
const SEAT: readonly (readonly P[])[] = [
  [[52, 118], [52, 246]],
  [[52, 191], [108, 191]],
  [[104, 191], [104, 246]],
];

const torso = (rig: Rig, neck: P): readonly P[] => [
  [neck[0] - 17, neck[1]],
  [neck[0] + 17, neck[1]],
  [rig.hip[0] + 14, rig.hip[1]],
  [rig.hip[0] - 14, rig.hip[1]],
];

const MOOD_COLOR: Record<Exclude<Mood, 'neutral'>, string> = { happy: '#16a34a', worried: '#d97706', sad: '#dc2626' };
const MARK_WIDTH = 7;

/** A small coloured mark by the head, so a figure can still react. */
function moodMark(mood: Exclude<Mood, 'neutral'>, [x, y]: P): string {
  const marks = {
    happy: `M${n(x + 30)} ${n(y - 6)}l14 -10M${n(x + 20)} ${n(y - 24)}l8 -13M${n(x + 34)} ${n(y + 10)}l17 -1`,
    worried: `M${n(x + 38)} ${n(y - 26)}v20M${n(x + 38)} ${n(y + 5)}v0.1`,
    sad: `M${n(x + 34)} ${n(y - 16)}v13M${n(x + 47)} ${n(y - 6)}v13M${n(x + 34)} ${n(y + 8)}v8`,
  };
  return marks[mood];
}

/** Offsets and radius of the dots of a thought. */
const THOUGHT: readonly (readonly [number, number, number])[] = [[32, -8, 4], [42, -22, 6], [58, -32, 8]];
const THOUGHT_COLOR = '#94a3b8';

/* --------------------------------------------------------------------- svg */

const LINE_INK = '#1f2937';
const LINE_FILL = '#ffffff';
/** Thickness of a line figure's outline, in drawing units. */
const OUTLINE = 3.2;

const n = (v: number): string => String(Math.round(v * 10) / 10);
const deg = (radians: number): string => n((radians * 180) / Math.PI);

/**
 * One limb as nested groups, each turning about its own origin: the joint.
 * It carries no paint of its own, so it can be painted twice.
 */
function limbRig(id: string, name: 'arm' | 'leg', side: 'back' | 'front', root: P, [first, second]: readonly [Segment, Segment]): string {
  // Segments hang down from the joint, and SVG turns the other way round.
  return (
    `<g id="${id}-upper-${name}-${side}" transform="translate(${n(root[0])} ${n(root[1])}) rotate(${deg(-first.a)})">` +
    `<path d="M0 0V${n(first.l)}"/>` +
    `<g id="${id}-lower-${name}-${side}" transform="translate(0 ${n(first.l)}) rotate(${deg(first.a - second.a)})">` +
    `<path d="M0 0V${n(second.l)}"/></g></g>`
  );
}

/** The whole figure as layers, back to front. */
function figureSvg(rig: Rig, style: PersonStyle, prefix: string): string {
  const solid = style === 'picto';
  // Pictograms take the board's ink, so they turn light on a dark board.
  const ink = solid ? 'currentColor' : LINE_INK;
  const paint = solid ? 'currentColor' : LINE_FILL;
  const at = joints(rig);
  const stroked = (href: string, width: number, color: string): string =>
    `<use href="#${href}" fill="none" stroke="${color}" stroke-width="${n(width)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const limb = (name: 'arm' | 'leg', side: 'back' | 'front', root: P, segments: readonly [Segment, Segment]): string => {
    const id = `${prefix}-${name}-${side}`;
    const width = name === 'arm' ? ARM : LEG;
    const outline = solid ? '' : stroked(id, width + OUTLINE * 2, ink);
    return `<defs><g id="${id}">${limbRig(prefix, name, side, root, segments)}</g></defs>${outline}${stroked(id, width, paint)}`;
  };
  const body = `M${torso(rig, at.neck).map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}Z`;
  const shape = (d: string, width: number, color: string): string => `<path d="${d}" fill="${color}" stroke="${color}" stroke-width="${n(width)}" stroke-linejoin="round"/>`;
  const seat = rig.seat > 0
    ? SEAT.map(([a, b]) => {
        const d = `M${a![0]} ${a![1]}L${b![0]} ${b![1]}`;
        const bar = (width: number, color: string): string => `<path d="${d}" stroke="${color}" stroke-width="${n(width)}" stroke-linecap="round"/>`;
        return (solid ? '' : bar(SEAT_BAR + OUTLINE * 2, ink)) + bar(SEAT_BAR, paint);
      }).join('')
    : '';
  const head = `<circle cx="${n(at.head[0])}" cy="${n(at.head[1])}" r="${HEAD}" fill="${paint}"${solid ? '' : ` stroke="${ink}" stroke-width="${OUTLINE}"`}/>`;
  return (
    (seat && `<g id="${prefix}-seat">${seat}</g>`) +
    limb('arm', 'back', at.armBack[0], rig.armBack) +
    limb('leg', 'back', at.legBack[0], rig.legBack) +
    limb('leg', 'front', at.legFront[0], rig.legFront) +
    `<g id="${prefix}-torso">${solid ? '' : shape(body, 10 + OUTLINE * 2, ink)}${shape(body, 10, paint)}</g>` +
    `<g id="${prefix}-head">${head}</g>` +
    limb('arm', 'front', at.armFront[0], rig.armFront)
  );
}

function personSvg(style: PersonStyle, pose: PersonPose): string {
  const layers = MOODS.map((mood) => {
    const rig = characterRig(pose, mood);
    const head = joints(rig).head;
    const extra =
      mood !== 'neutral'
        ? `<path d="${moodMark(mood, head)}" fill="none" stroke="${MOOD_COLOR[mood]}" stroke-width="${MARK_WIDTH}" stroke-linecap="round"/>`
        : pose === 'think'
          ? THOUGHT.map(([x, y, r]) => `<circle cx="${n(head[0] + x)}" cy="${n(head[1] + y)}" r="${r}" fill="${THOUGHT_COLOR}"/>`).join('')
          : '';
    return `<g id="state-${mood}">${figureSvg(rig, style, mood)}${extra}</g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 262">${layers.join('')}</svg>`;
}

const pack = (style: PersonStyle): CustomIconDef[] =>
  PERSON_POSES.map((pose) => ({ id: `builtin-${style}-${pose}`, name: personName(`${style}-${pose}`), dataUrl: svgToDataUrl(personSvg(style, pose)) }));

export const PICTOGRAM_CHARACTERS: readonly CustomIconDef[] = pack('picto');
export const LINE_CHARACTERS: readonly CustomIconDef[] = pack('line');

export const isPersonCharacter = (id: string): boolean => id.startsWith('builtin-') && isPersonShape(id.slice('builtin-'.length));

/** The shape a placed character draws, if it is one of these. */
export const characterShape = (id: string): PersonShape | undefined => (isPersonCharacter(id) ? (id.slice('builtin-'.length) as PersonShape) : undefined);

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

/** Draws a rig in drawing units. `outline` is the line figures' edge. */
function paintRig(ctx: CanvasRenderingContext2D, rig: Rig, style: PersonStyle, color: string, outline: number): void {
  const solid = style === 'picto';
  const paint = solid ? color : LINE_FILL;
  const at = joints(rig);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const limb = (points: readonly P[], width: number): void => {
    if (!solid) line(ctx, points, width + outline * 2, color);
    line(ctx, points, width, paint);
  };
  const body = (width: number, ink: string): void => {
    trace(ctx, torso(rig, at.neck), true);
    ctx.lineWidth = width;
    ctx.strokeStyle = ctx.fillStyle = ink;
    ctx.fill();
    ctx.stroke();
  };

  if (rig.seat > 0.01) {
    ctx.save();
    ctx.globalAlpha *= rig.seat;
    for (const bar of SEAT) limb(bar, SEAT_BAR);
    ctx.restore();
  }
  limb(at.armBack, ARM);
  limb(at.legBack, LEG);
  limb(at.legFront, LEG);
  if (!solid) body(10 + outline * 2, color);
  body(10, paint);
  ctx.beginPath();
  ctx.arc(at.head[0], at.head[1], HEAD, 0, Math.PI * 2);
  ctx.fillStyle = paint;
  ctx.fill();
  if (!solid) {
    ctx.lineWidth = outline;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  limb(at.armFront, ARM);
}

/**
 * A figure standing on the origin, `height` screen pixels tall. `color` as for
 * drawPerson.
 */
export function drawFigure(ctx: CanvasRenderingContext2D, rig: Rig, style: PersonStyle, color: string, height: number): void {
  const scale = height / 240;
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-100, -246);
  paintRig(ctx, rig, style, color, Math.max(OUTLINE, 1 / scale));
  ctx.restore();
}

/** The chair a seated figure sits on, in the same frame as drawFigure. */
export function drawChair(ctx: CanvasRenderingContext2D, style: PersonStyle, color: string, height: number): void {
  const scale = height / 240;
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-100, -246);
  ctx.lineCap = 'round';
  for (const bar of SEAT) {
    if (style === 'line') line(ctx, bar, SEAT_BAR + OUTLINE * 2, color);
    line(ctx, bar, SEAT_BAR, style === 'line' ? LINE_FILL : color);
  }
  ctx.restore();
}

/**
 * A person on a path, centred on the origin and facing right. `r` is the
 * packet's size in screen pixels; the figure stands about four of them tall.
 * `color` fills a pictogram and outlines a line figure. Without a `gait` it
 * is the still pose.
 */
export function drawPerson(ctx: CanvasRenderingContext2D, shape: PersonShape, r: number, color: string, gait?: Gait): void {
  const [style, pose] = split(shape);
  const scale = (r * 4) / 240;
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-100, -137);
  // Drawn small, a hairline outline would vanish.
  paintRig(ctx, gait ? travellerRig(pose, gait) : REST[pose], style, color, Math.max(OUTLINE, 1 / scale));
  ctx.restore();
}

/** A packet of size `r` takes this much ground, per world unit of size, for
 * one turn of the walk cycle: what the legs actually reach, so feet don't skate. */
export const STRIDE_PER_SIZE = 2.9;

/** A placed character, in the 200 x 262 units its SVG file uses. */
export interface PersonFrame {
  rig: Rig;
  style: PersonStyle;
  pose: PersonPose;
  mood: Mood;
  ink: string;
}

export function drawPersonFrame(ctx: CanvasRenderingContext2D, person: PersonFrame): void {
  const { rig, style, pose, mood, ink } = person;
  ctx.save();
  paintRig(ctx, rig, style, style === 'picto' ? ink : LINE_INK, OUTLINE);
  const [x, y] = joints(rig).head;
  if (mood !== 'neutral') {
    ctx.lineWidth = MARK_WIDTH;
    ctx.lineCap = 'round';
    ctx.strokeStyle = MOOD_COLOR[mood];
    ctx.stroke(new Path2D(moodMark(mood, [x, y])));
  } else if (pose === 'think') {
    ctx.fillStyle = THOUGHT_COLOR;
    for (const [dx, dy, r] of THOUGHT) {
      ctx.beginPath();
      ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}
