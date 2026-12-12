/**
 * Graphic studio: a graphic-novel figure about six and a half heads tall, in a
 * bold ink line with angular elbows and knees, a flat muted wardrobe, solid
 * dark shoes and a few spare marks for a face.
 */
import type { Mood } from '../../core/nodes/mood';
import { GROUND, joints, type P, type Rig } from '../peopleRig';
import { add, along, frontness, mix, shape, unit, type Pen, type Trace } from './architectural';
import { BUN_AT, CAP, CROP, PONY, type HairShape } from './editorial';
import { SEAT, type FigureLook, type Hair, type Persona } from './figureParts';
import { foot } from './pictogram';

export const STUDIO_INK = '#14171c';
/** A pale edge that lifts the ink off a dark board. */
export const RIM = '#d9d5cb';

export interface Wardrobe {
  top: string;
  bottom: string;
  skin: string;
  hairColor: string;
  hair: Hair;
}

export const PERSONAS: Record<Persona, Wardrobe> = {
  investor: { top: '#3b4a6b', bottom: '#3a3e46', skin: '#d6a684', hairColor: '#2f2a28', hair: 'crop' },
  analyst: { top: '#a4503f', bottom: '#2f343d', skin: '#b98064', hairColor: '#211c1b', hair: 'bun' },
  founder: { top: '#bd8f2f', bottom: '#333841', skin: '#e0b597', hairColor: '#5a3d29', hair: 'sidePart' },
  saver: { top: '#3f7d78', bottom: '#4d5767', skin: '#c99273', hairColor: '#3b2a22', hair: 'ponytail' },
};

/** What a studio figure wears once its look has been applied. */
export function wardrobe(look: FigureLook = {}): Wardrobe & { persona: Persona } {
  const persona = look.persona ?? 'investor';
  const base = PERSONAS[persona];
  return {
    persona,
    top: look.top ?? base.top,
    bottom: look.bottom ?? base.bottom,
    skin: look.skin ?? base.skin,
    hairColor: look.hairColor ?? base.hairColor,
    hair: look.hair ?? base.hair,
  };
}

const BLINK_EVERY_MS = 3800;
const BLINK_MS = 140;
/** Eyes are shut for a moment at a fixed beat, so a take always blinks alike. */
export const blinking = (ms: number | undefined): boolean => ms !== undefined && ((ms % BLINK_EVERY_MS) + BLINK_EVERY_MS) % BLINK_EVERY_MS < BLINK_MS;

/** Brow ends (outer, inner) and the mouth's corners and middle, as offsets in
 * head halves; down is positive. */
const FACES: Record<Mood, { brow: readonly [number, number]; mouth: readonly [number, number] }> = {
  neutral: { brow: [0, 0], mouth: [0, 0.01] },
  happy: { brow: [-0.05, -0.05], mouth: [-0.07, 0.09] },
  worried: { brow: [0.04, -0.1], mouth: [0.02, -0.03] },
  sad: { brow: [0.09, -0.11], mouth: [0.08, -0.06] },
};

const TALL = 1.08;
const HEAD_X = 13;
const HEAD_Y = 16.5;
const HEAD_UP = 23;

export interface StudioFace {
  mood?: Mood;
  /** Timeline time, for blinking. Unset: eyes open. */
  ms?: number;
}

export function paintStudio(ctx: Pen, rig: Rig, ink: string, dark: boolean, look: FigureLook = {}, face: StudioFace = {}, width = 4): void {
  const at = joints(rig);
  const front = frontness(rig);
  const wear = wardrobe(look);
  const S = ([x, y]: P): P => [100 + (x - 100) * TALL, GROUND + (y - GROUND) * TALL];
  /** Screen pixels a head takes, so a face is only drawn where it can be read. */
  const headPixels = (HEAD_Y * 2 * TALL * 2.5) / width;

  /* Everything is noted first: the rim needs the whole outline before any of
     the figure is drawn over it. */
  const steps: (() => void)[] = [];
  const outlines: Trace[] = [];
  const part = (fill: string, piece: Trace): void => {
    outlines.push(piece);
    steps.push(() => {
      piece(ctx);
      ctx.lineWidth = width * 2;
      ctx.strokeStyle = ink;
      ctx.stroke();
      ctx.fillStyle = fill;
      ctx.fill();
    });
  };
  const flat = (fill: string, piece: Trace): void => {
    steps.push(() => {
      piece(ctx);
      ctx.fillStyle = fill;
      ctx.fill();
    });
  };
  const stroke = (points: readonly P[], weight = 0.45, color = ink): void => {
    const p = points.map(S);
    steps.push(() => {
      ctx.beginPath();
      p.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.lineWidth = width * weight;
      ctx.strokeStyle = color;
      ctx.stroke();
    });
  };
  const poly = (points: readonly P[]): Trace => shape(points.map(S));

  /** A tapered limb with a sharp corner at its joint. */
  const angled = ([a, b, c]: readonly [P, P, P], ra: number, rb: number, rc: number): Trace => {
    const normal = (from: P, to: P): P => {
      const d = unit(from, to);
      return [-d[1], d[0]];
    };
    const n1 = normal(a, b);
    const n2 = normal(b, c);
    const sum: P = [n1[0] + n2[0], n1[1] + n2[1]];
    const l = Math.hypot(sum[0], sum[1]);
    const mitre: P = l < 0.2 ? n1 : [sum[0] / l, sum[1] / l];
    const reach = rb / Math.max(0.65, mitre[0] * n1[0] + mitre[1] * n1[1]);
    return poly([along(a, n1, ra), along(b, mitre, reach), along(c, n2, rc), along(c, n2, -rc), along(b, mitre, -reach), along(a, n1, -ra)]);
  };

  const { neck } = at;
  const down = unit(neck, rig.hip);
  const side: P = [down[1], -down[0]];
  const length = Math.hypot(rig.hip[0] - neck[0], rig.hip[1] - neck[1]);
  const on = (t: number, across: number): P => along(along(neck, down, length * t), side, across);
  const shoulder = Math.max(13.5, rig.spread[0] - 3);
  const waist = Math.max(10.5, rig.spread[1] + 1);

  // From the front the rig hangs the arms wide of this body.
  const tucked = (arm: readonly [P, P, P], way: 1 | -1): readonly [P, P, P] => [add(arm[0], -way * 5 * front, 1), add(arm[1], -way * 4 * front, 0), add(arm[2], -way * 2 * front, 0)];
  const armBack = tucked(at.armBack, -1);
  const armFront = tucked(at.armFront, 1);
  const crosses = ([, , wrist]: readonly [P, P, P]): boolean => Math.abs(wrist[0] - neck[0]) < shoulder && wrist[1] > neck[1] - 16 && wrist[1] < rig.hip[1];

  const arm = (points: readonly [P, P, P]): void => {
    const [, elbow, wrist] = points;
    const way = unit(elbow, wrist);
    const across: P = [-way[1], way[0]];
    const hand = (x: number, y: number): P => along(along(wrist, way, x), across, y);
    part(wear.skin, poly([hand(-1, 3.8), hand(6, 4.4), hand(12, 1.5), hand(11, -2.2), hand(5, -3), hand(7, -5.5), hand(3.5, -5.8), hand(-1, -3.8)]));
    part(wear.top, angled(points, 8, 6.4, 4.8));
    // The cuff, and the fold inside the elbow.
    stroke([along(along(wrist, way, -3.5), across, 4.9), along(along(wrist, way, -3.5), across, -4.9)]);
    stroke([along(elbow, unit(elbow, points[0]), 6), elbow]);
  };
  const leg = (points: readonly [P, P, P], way: 1 | -1): void => {
    const [ankle, toe] = foot(rig, points, way);
    const ahead = unit(ankle, toe);
    part(ink, poly([along(ankle, ahead, -5), add(ankle, -ahead[1] * 4, ahead[0] * 4 - 4), add(toe, 0, -3), along(toe, ahead, 1.5), add(toe, 0, 3), add(along(ankle, ahead, -5), 0, 3)]));
    part(wear.bottom, angled(points, 10.5, 7.6, 5.2));
    const [, knee] = points;
    stroke([along(knee, unit(knee, points[0]), 7), add(knee, unit(points[0], points[2])[1] * -3, 1)]);
  };

  if (rig.seat > 0.01) {
    steps.push(() => {
      ctx.save();
      ctx.globalAlpha *= rig.seat;
      ctx.lineWidth = width * 2;
      ctx.strokeStyle = dark ? RIM : ink;
      for (const bar of SEAT) {
        const [a, b] = bar.map(S);
        ctx.beginPath();
        ctx.moveTo(a![0], a![1]);
        ctx.lineTo(b![0], b![1]);
        ctx.stroke();
      }
      ctx.restore();
    });
  }

  const facing = front > 0.5;
  const backOver = facing && crosses(armBack);
  const frontOver = !facing || crosses(armFront);
  if (!backOver) arm(armBack);
  if (!frontOver) arm(armFront);
  leg(at.legBack, -1);
  leg(at.legFront, 1);
  const narrow = rig.spread[1];
  // The seat of the trousers: no line of its own, or it reads as a second belt.
  flat(wear.bottom, poly([on(0.82, -waist + 1), on(0.82, waist - 1), add(rig.hip, narrow + 5, 7), add(rig.hip, 0, 9), add(rig.hip, -narrow - 5, 7)]));

  const tilt = rig.head.a;
  const centre = add(neck, Math.sin(tilt) * HEAD_UP, -Math.cos(tilt) * HEAD_UP);
  /** A point on the head, in head halves from its middle. */
  const onHead = (x: number, y: number): P => add(centre, x * HEAD_X * Math.cos(tilt) - y * HEAD_Y * Math.sin(tilt), x * HEAD_X * Math.sin(tilt) + y * HEAD_Y * Math.cos(tilt));
  const head = (x: number, y: number): P => S(onHead(x, y));
  /** Between where something sits side-on and seen from the front. */
  const turned = (sideOn: readonly [number, number], ahead: readonly [number, number]): [number, number] => [mix(sideOn[0], ahead[0], front), mix(sideOn[1], ahead[1], front)];
  const curves =
    ({ side: sideOn, front: ahead }: HairShape): Trace =>
    (pen) => {
      const p = sideOn.map((s, i) => head(...turned(s, ahead[i]!)));
      pen.beginPath();
      pen.moveTo(p[0]![0], p[0]![1]);
      for (let i = 1; i + 2 < p.length; i += 3) pen.bezierCurveTo(p[i]![0], p[i]![1], p[i + 1]![0], p[i + 1]![1], p[i + 2]![0], p[i + 2]![1]);
      pen.closePath();
    };

  if (wear.hair === 'ponytail') part(wear.hairColor, curves(PONY));
  if (wear.hair === 'bun') {
    const [x, y] = head(...turned(BUN_AT.side, BUN_AT.front));
    part(wear.hairColor, (pen) => {
      pen.beginPath();
      pen.arc(x, y, 7 * TALL, 0, Math.PI * 2);
      pen.closePath();
    });
  }
  part(wear.skin, poly([add(neck, -5, 6), add(centre, -4.6, 6), add(centre, 4.6, 6), add(neck, 5, 6)]));

  /* The torso: square shoulders, a straight taper, a hem over the hips. */
  const chest = (t: number, sideOn: number, ahead = 0): P => on(t, mix(sideOn, ahead, front));
  part(wear.top, poly([on(-0.03, -6.5), on(0.04, -shoulder * 0.8), on(0.13, -shoulder), on(0.68, -waist), on(1.04, -waist - 1.5), on(1.04, waist + 1.5), on(0.68, waist), on(0.13, shoulder), on(0.04, shoulder * 0.8), on(-0.03, 6.5)]));
  const shirt = '#f2efe8';
  const nape = (x: number): P => on(-0.03, x);

  if (wear.persona === 'investor') {
    flat(shirt, poly([nape(-4.5), nape(4.5), chest(0.4, 8)]));
    flat('#7d2f35', poly([chest(0.05, 3, -2), chest(0.05, 7, 2), chest(0.34, 9, 2.6), chest(0.42, 8), chest(0.34, 7, -2.6)]));
    stroke([nape(-6), chest(0.22, 1, -8), chest(0.19, 3, -5), chest(0.56, 8)]);
    stroke([nape(6), chest(0.22, 12, 8), chest(0.19, 10, 5), chest(0.56, 8)]);
    stroke([chest(0.56, 8), chest(1.02, 7)]);
    stroke([chest(0.7, -waist + 3, -waist + 3), chest(0.7, -1, -4)]);
  } else if (wear.persona === 'analyst') {
    // A crew neck and ribbed hem.
    stroke([nape(-6), chest(0.07, 1, -3), chest(0.08, 6, 0), chest(0.07, 9, 3), nape(6)], 0.6);
    stroke([on(0.93, -waist - 1.2), on(0.93, waist + 1.2)]);
    stroke([chest(0.3, -shoulder * 0.7, -shoulder * 0.6), chest(0.55, -waist * 0.6, -waist * 0.45)]);
  } else if (wear.persona === 'founder') {
    flat(shirt, poly([nape(-5), nape(5), chest(1.03, 11, 4), chest(1.03, 3, -4)]));
    stroke([nape(-5), chest(0.3, 2, -5.5), chest(1.03, 3, -4)]);
    stroke([nape(5), chest(0.3, 10, 5.5), chest(1.03, 11, 4)]);
    stroke([nape(-6), chest(0.16, -4, -10), chest(0.2, 2, -5)]);
    stroke([nape(6), chest(0.16, 13, 10), chest(0.2, 9, 5)]);
    stroke([chest(0.34, -shoulder * 0.75, -shoulder * 0.7), chest(0.34, -shoulder * 0.3, -shoulder * 0.35), chest(0.46, -shoulder * 0.32, -shoulder * 0.37), chest(0.46, -shoulder * 0.73, -shoulder * 0.68)]);
  } else {
    // A button-down: pointed collar, placket and buttons.
    stroke([nape(-6), chest(0.15, -1, -6), chest(0.06, 6, 0), chest(0.15, 12, 6), nape(6)], 0.6);
    stroke([chest(0.06, 6), chest(1.03, 7)]);
    for (const t of [0.3, 0.55, 0.8]) stroke([chest(t, 7), chest(t + 0.015, 7)], 0.9);
  }

  /* Head: a round crown over a squared-off jaw. */
  part(wear.skin, (pen) => {
    const p = (sideOn: readonly [number, number], ahead: readonly [number, number]): [number, number] => head(...turned(sideOn, ahead)) as [number, number];
    pen.beginPath();
    pen.moveTo(...p([0, -1], [0, -1]));
    pen.bezierCurveTo(...p([0.6, -1], [0.6, -1]), ...p([1, -0.65], [1, -0.65]), ...p([1, -0.05], [1, -0.05]));
    pen.lineTo(...p([0.9, 0.55], [0.76, 0.58]));
    pen.lineTo(...p([0.56, 0.98], [0.24, 1]));
    pen.lineTo(...p([0.12, 0.96], [-0.24, 1]));
    pen.lineTo(...p([-0.55, 0.52], [-0.76, 0.58]));
    pen.lineTo(...p([-1, -0.05], [-1, -0.05]));
    pen.bezierCurveTo(...p([-1, -0.65], [-1, -0.65]), ...p([-0.6, -1], [-0.6, -1]), ...p([0, -1], [0, -1]));
    pen.closePath();
  });

  if (headPixels >= 9) {
    const mood = FACES[face.mood ?? 'neutral'];
    const shut = blinking(face.ms);
    /** A line across face points given side-on and from the front. */
    const mark = (points: readonly (readonly [readonly [number, number], readonly [number, number]])[], weight = 0.5): void =>
      stroke(
        points.map(([s, f]) => onHead(...turned(s, f))),
        weight,
        STUDIO_INK,
      );
    const eyes = [
      { side: 0.24, ahead: -0.36, outer: -1 },
      { side: 0.66, ahead: 0.36, outer: 1 },
    ] as const;
    for (const eye of eyes) {
      if (shut) mark([[[eye.side - 0.1, 0], [eye.ahead - 0.11, 0]], [[eye.side + 0.1, 0], [eye.ahead + 0.11, 0]]]);
      else {
        const [x, y] = head(...turned([eye.side, 0], [eye.ahead, 0]));
        flat(STUDIO_INK, (pen) => {
          pen.beginPath();
          pen.arc(x, y, Math.max(1.7, width * 0.42), 0, Math.PI * 2);
          pen.closePath();
        });
      }
      if (headPixels < 14) continue;
      // Side-on both brows run the same way; from the front they mirror.
      const [outer, inner] = mood.brow;
      const sideEnds: [number, number] = [eye.side - 0.15, eye.side + 0.15];
      const frontEnds: [number, number] = [eye.ahead + eye.outer * 0.17, eye.ahead - eye.outer * 0.15];
      mark([[[sideEnds[0], -0.24 + outer], [frontEnds[0], -0.24 + outer]], [[sideEnds[1], -0.24 + inner], [frontEnds[1], -0.24 + inner]]]);
    }
    if (headPixels >= 14) {
      mark([[[0.55, 0.02], [0.02, 0.04]], [[0.82, 0.34], [0.14, 0.34]], [[0.6, 0.36], [-0.04, 0.36]]]);
      const [corner, middle] = mood.mouth;
      mark([[[0.3, 0.62 + corner], [-0.25, 0.62 + corner]], [[0.48, 0.62 + middle], [0, 0.62 + middle]], [[0.66, 0.62 + corner], [0.25, 0.62 + corner]]]);
    }
  }

  part(wear.hairColor, curves(wear.hair === 'crop' ? CROP : CAP));
  if (wear.hair === 'sidePart') stroke([onHead(...turned([0.5, -0.7], [0.42, -1.14])), onHead(...turned([0.1, -1], [0.34, -0.9])), onHead(...turned([-0.4, -0.88], [0.24, -0.66]))], 0.45, dark ? RIM : ink);

  if (backOver) arm(armBack);
  if (frontOver) arm(armFront);

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (dark) {
    ctx.strokeStyle = RIM;
    ctx.lineWidth = width * 3.3;
    for (const piece of outlines) {
      piece(ctx);
      ctx.stroke();
    }
  }
  for (const step of steps) step();
}
