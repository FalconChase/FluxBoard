import { MOODS, type Mood } from '../core/nodes/mood';
import type { CustomIconDef } from './customIconLibrary';
import { svgToDataUrl, type Tone } from './reactiveSvg';
import { currentCharacterId } from './legacyAssets';
import { ARM, HEAD, LEG, SEAT, SEAT_BAR, line, torso, trace, PERSONA_NAMES, ROLES, type FigureLook, type Persona, type Role } from './styles/figureParts';
import { ARCH_CHALK, ARCH_INK, contourWidth, paintArchitectural } from './styles/architectural';
import { svgPen } from './styles/svgPen';
import { EDITORIAL_CHALK, EDITORIAL_INK, isDark, paintEditorial } from './styles/editorial';
import { STUDIO_INK, paintStudio, type StudioFace } from './styles/studio';
import { paintPictogram } from './styles/pictogram';
import { GROUND, PERSON_POSES, REST, characterRig, joints, travellerRig, type Gait, type P, type PersonPose, type Rig, type Segment } from './peopleRig';

/**
 * Five people packs from one pose skeleton: solid pictograms, white line-art
 * figures with a thin dark outline, architectural scale figures, editorial ink
 * figures and graphic studio figures.
 *
 * The skeleton and its animations are in peopleRig.ts. This draws it: as
 * layered SVG (thumbnails, and a file to copy) and straight onto the canvas
 * (everything that moves).
 */

export { PERSON_POSES, type PersonPose };
export const PERSON_STYLES = ['picto', 'line', 'architectural', 'editorial', 'studio'] as const;
export type PersonStyle = (typeof PERSON_STYLES)[number];
export type PersonShape = `${PersonStyle}-${PersonPose}`;

export const PERSON_SHAPES: readonly PersonShape[] = PERSON_STYLES.flatMap((style) => PERSON_POSES.map((pose): PersonShape => `${style}-${pose}`));

export const isPersonShape = (shape: string): shape is PersonShape => (PERSON_SHAPES as readonly string[]).includes(shape);

const POSE_NAMES: Record<PersonPose, string> = { stand: 'standing', walk: 'walking', sit: 'sitting', think: 'thinking' };
const STYLE_NAMES: Record<PersonStyle, string> = { picto: 'Pictogram', line: 'Line figure', architectural: 'Architectural', editorial: 'Editorial', studio: 'Studio' };

export const personName = (shape: PersonShape): string => {
  const [style, pose] = shape.split('-') as [PersonStyle, PersonPose];
  return `${STYLE_NAMES[style]} ${POSE_NAMES[pose]}`;
};

const split = (shape: PersonShape): [PersonStyle, PersonPose] => shape.split('-') as [PersonStyle, PersonPose];

/* ------------------------------------------------------------------- parts */

const MOOD_COLOR: Record<Exclude<Mood, 'neutral'>, string> = { happy: '#16a34a', worried: '#d97706', sad: '#dc2626' };
const MARK_WIDTH = 7;

/** A small coloured status bar above the head, so a figure can still react. */
function moodMark([x, y]: P): string {
  return `M${n(x - 15)} ${n(y - HEAD - 12)}h30`;
}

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

function personSvg(style: PersonStyle, pose: PersonPose, preset: FigureLook = {}): string {
  const figure = (rig: Rig, mood: Mood): string => {
    if (style === 'picto' || style === 'line') return figureSvg(rig, style, mood);
    const { pen, svg } = svgPen();
    if (style === 'architectural') paintArchitectural(pen, rig, ARCH_INK, '#ffffff', 'casual', 5);
    else if (style === 'editorial') paintEditorial(pen, rig, EDITORIAL_INK, '#ffffff', preset, 5);
    else paintStudio(pen, rig, STUDIO_INK, false, preset, { mood }, 4);
    return svg();
  };
  const layers = MOODS.map((mood) => {
    const rig = characterRig(pose, mood);
    const head = joints(rig).head;
    // A studio figure shows its mood on its face.
    const extra = mood !== 'neutral' && style !== 'studio' ? `<path d="${moodMark(head)}" fill="none" stroke="${MOOD_COLOR[mood]}" stroke-width="${MARK_WIDTH}" stroke-linecap="round"/>` : '';
    return `<g id="state-${mood}">${figure(rig, mood)}${extra}</g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 262">${layers.join('')}</svg>`;
}

const pack = (style: PersonStyle): CustomIconDef[] =>
  PERSON_POSES.map((pose) => ({ id: `builtin-${style}-${pose}`, name: personName(`${style}-${pose}`), dataUrl: svgToDataUrl(personSvg(style, pose)) }));

export const PICTOGRAM_CHARACTERS: readonly CustomIconDef[] = pack('picto');
export const LINE_CHARACTERS: readonly CustomIconDef[] = pack('line');
export const ARCHITECTURAL_CHARACTERS: readonly CustomIconDef[] = pack('architectural');

const ROLE_NAMES: Record<Role, string> = { borrower: 'Borrower', banker: 'Banker', worker: 'Worker', advisor: 'Advisor' };
/** The standing figure is the borrower; the other presets have ids of their own. */
const roleId = (role: Role): string => `builtin-editorial-${role === 'borrower' ? 'stand' : role}`;

export const EDITORIAL_CHARACTERS: readonly CustomIconDef[] = [
  ...ROLES.map((role) => ({ id: roleId(role), name: `Editorial ${ROLE_NAMES[role]}`, dataUrl: svgToDataUrl(personSvg('editorial', 'stand', { role })) })),
  ...pack('editorial').slice(1),
];

const PERSONA_LABELS: Record<Persona, string> = { investor: 'Investor', analyst: 'Analyst', founder: 'Founder', saver: 'Saver' };
const personaId = (persona: Persona): string => `builtin-studio-${persona === 'investor' ? 'stand' : persona}`;

export const STUDIO_CHARACTERS: readonly CustomIconDef[] = [
  ...PERSONA_NAMES.map((persona) => ({ id: personaId(persona), name: `Studio ${PERSONA_LABELS[persona]}`, dataUrl: svgToDataUrl(personSvg('studio', 'stand', { persona })) })),
  ...pack('studio').slice(1),
];

/** What a character was inserted wearing, if it is one of the presets. */
export function presetLook(id: string): FigureLook | undefined {
  const current = currentCharacterId(id);
  const role = ROLES.find((r) => current === `builtin-editorial-${r}`);
  if (role) return { role };
  const persona = PERSONA_NAMES.find((p) => current === `builtin-studio-${p}`);
  return persona ? { persona } : undefined;
}

/** The shape a placed character draws, if it is one of these (or an id of
 * removed art that one of these now stands in for). */
export function characterShape(id: string): PersonShape | undefined {
  const current = currentCharacterId(id);
  const preset = presetLook(current);
  const shape = preset ? (preset.role ? 'editorial-stand' : 'studio-stand') : current.startsWith('builtin-') ? current.slice('builtin-'.length) : '';
  return isPersonShape(shape) ? shape : undefined;
}

export const isPersonCharacter = (id: string): boolean => characterShape(id) !== undefined;

/* ------------------------------------------------------------------ canvas */

const isDim = (color: string): boolean => {
  const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1];
  return !!hex && [0, 2, 4].every((i) => parseInt(hex.slice(i, i + 2), 16) < 90);
};

/** A near-black pictogram would vanish on a dark board, so there it takes the
 * board's chalk. A line figure carries its own white fill. An architectural
 * figure has its own charcoal and off-white. */
export function personInk(shape: PersonShape, color: string, tone: Tone): string {
  const dim = isDim(color);
  // Ink on paper is the only tone with a white fill.
  if (shape.startsWith('editorial') && dim) return tone.paper !== '#ffffff' ? EDITORIAL_CHALK : EDITORIAL_INK;
  if (shape.startsWith('architectural') && dim) return tone.paper !== '#ffffff' ? ARCH_CHALK : ARCH_INK;
  return shape.startsWith('picto') && dim && tone.paper !== '#ffffff' ? tone.ink : color;
}

/** Draws a rig in drawing units. `outline` is the line figures' edge, `paper`
 * the board's colour; line figures ignore both it and the look. */
function paintRig(ctx: CanvasRenderingContext2D, rig: Rig, style: PersonStyle, color: string, outline: number, look?: FigureLook, paper = '#ffffff', face?: StudioFace): void {
  if (style === 'studio') {
    const { a, b } = ctx.getTransform();
    paintStudio(ctx, rig, look?.ink ?? STUDIO_INK, isDark(paper), look, face, contourWidth(Math.hypot(a, b), 2.5));
    return;
  }
  if (style === 'picto') {
    paintPictogram(ctx, rig, color, look, isDark(paper));
    return;
  }
  if (style === 'architectural' || style === 'editorial') {
    const { a, b } = ctx.getTransform();
    const pixels = Math.hypot(a, b);
    if (style === 'architectural') paintArchitectural(ctx, rig, look?.ink ?? color, paper, look?.outfit, contourWidth(pixels));
    else paintEditorial(ctx, rig, look?.ink ?? color, paper, look, contourWidth(pixels, 2));
    return;
  }
  const at = joints(rig);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const limb = (points: readonly P[], width: number): void => {
    line(ctx, points, width + outline * 2, color);
    line(ctx, points, width, LINE_FILL);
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
  body(10 + outline * 2, color);
  body(10, LINE_FILL);
  ctx.beginPath();
  ctx.arc(at.head[0], at.head[1], HEAD, 0, Math.PI * 2);
  ctx.fillStyle = LINE_FILL;
  ctx.fill();
  ctx.lineWidth = outline;
  ctx.strokeStyle = color;
  ctx.stroke();
  limb(at.armFront, ARM);
}

/**
 * A figure standing on the origin, `height` screen pixels tall. `color` as for
 * drawPerson.
 */
export function drawFigure(ctx: CanvasRenderingContext2D, rig: Rig, style: PersonStyle, color: string, height: number, look?: FigureLook, paper?: string, ms?: number): void {
  const scale = height / 240;
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-100, -246);
  paintRig(ctx, rig, style, color, Math.max(OUTLINE, 1 / scale), look, paper, { ms });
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
export function drawPerson(ctx: CanvasRenderingContext2D, shape: PersonShape, r: number, color: string, gait?: Gait, look?: FigureLook, paper?: string): void {
  const [style, pose] = split(shape);
  const scale = (r * 4) / 240;
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-100, -137);
  // A bright type colour tints a studio figure's top; its ink stays ink.
  const worn = style === 'studio' && !isDim(color) ? { ...look, top: look?.top ?? color } : look;
  // Drawn small, a hairline outline would vanish.
  paintRig(ctx, gait ? travellerRig(pose, gait) : REST[pose], style, color, Math.max(OUTLINE, 1 / scale), worn, paper, { ms: gait?.ms });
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
  /** Faces left. */
  flip?: boolean;
  look?: FigureLook;
  /** What is behind the figure: the board, or its badge. */
  paper?: string;
  /** Timeline time, for a face that blinks. Unset: holding still. */
  ms?: number;
}

export function drawPersonFrame(ctx: CanvasRenderingContext2D, person: PersonFrame): void {
  const { rig, style, mood, ink, flip, look, paper, ms } = person;
  ctx.save();
  if (flip) {
    ctx.translate(100, 0);
    ctx.scale(-1, 1);
    ctx.translate(-100, 0);
  }
  // Scale figures keep their proportions.
  if (rig.squash && (style === 'picto' || style === 'line')) {
    ctx.translate(100, GROUND);
    ctx.scale(1 - rig.squash / 2, 1 + rig.squash);
    ctx.translate(-100, -GROUND);
  }
  paintRig(ctx, rig, style, style === 'line' ? LINE_INK : ink, OUTLINE, look, paper, { mood, ms });
  const [x, y] = joints(rig).head;
  if (mood !== 'neutral' && style !== 'studio') {
    ctx.lineWidth = MARK_WIDTH;
    ctx.lineCap = 'round';
    ctx.strokeStyle = MOOD_COLOR[mood];
    ctx.stroke(new Path2D(moodMark([x, y])));
  }
  ctx.restore();
}
