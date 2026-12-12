/**
 * Architectural scale figure: about seven heads tall, faceless, drawn as one
 * uniform thin contour and filled with the board's own colour. It turns the
 * same joints as every other style.
 */
import { GROUND, joints, type P, type Rig } from '../peopleRig';
import { SEAT, type Outfit } from './figureParts';
import { foot } from './pictogram';

/** The drawing calls used, so a thumbnail can be written with the same code. */
export type Pen = Pick<
  CanvasRenderingContext2D,
  'beginPath' | 'moveTo' | 'lineTo' | 'quadraticCurveTo' | 'bezierCurveTo' | 'arc' | 'closePath' | 'fill' | 'stroke' | 'save' | 'restore' | 'fillStyle' | 'strokeStyle' | 'lineWidth' | 'lineCap' | 'lineJoin' | 'globalAlpha'
>;

export const ARCH_INK = '#1e293b';
export const ARCH_CHALK = '#e2e8f0';

/** Stands the figure as tall as the other styles despite its smaller head. */
const TALL = 1.08;
const HEAD_X = 11.5;
const HEAD_Y = 15;
/** Neck joint to the middle of the head. */
const HEAD_UP = 23;

/** A contour in drawing units: `pixels` on screen, never so heavy that a small
 * figure clots, never under 0.625 of it. */
export const contourWidth = (pixelsPerUnit: number, pixels = 1.6): number => Math.max(Math.min(pixels / pixelsPerUnit, pixels * 2.8125), (pixels * 0.625) / pixelsPerUnit);

export const add = (p: P, x: number, y: number): P => [p[0] + x, p[1] + y];
export const along = (p: P, d: P, k: number): P => [p[0] + d[0] * k, p[1] + d[1] * k];
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const unit = (from: P, to: P): P => {
  const l = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  return [(to[0] - from[0]) / l, (to[1] - from[1]) / l];
};

/** 0 seen from the side .. 1 from the front. */
export const frontness = (rig: Rig): number => Math.max(0, Math.min(1, (rig.spread[0] - 6) / 21));

export type Trace = (ctx: Pen) => void;

/** A tapered limb segment: two circles and the lines that touch both. */
export const capsule =
  (a: P, ra: number, b: P, rb: number): Trace =>
  (ctx) => {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    ctx.beginPath();
    if (d <= Math.abs(ra - rb) + 0.01) {
      const [c, r] = ra > rb ? [a, ra] : [b, rb];
      ctx.arc(c[0], c[1], r, 0, Math.PI * 2);
    } else {
      const axis = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const open = Math.acos((ra - rb) / d);
      ctx.arc(a[0], a[1], ra, axis + open, axis - open + Math.PI * 2);
      ctx.arc(b[0], b[1], rb, axis - open, axis + open);
    }
    ctx.closePath();
  };

export const shape =
  (points: readonly P[]): Trace =>
  (ctx) => {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
  };

export function paintArchitectural(ctx: Pen, rig: Rig, ink: string, paper: string, outfit: Outfit = 'casual', width = 4): void {
  const at = joints(rig);
  const front = frontness(rig);
  // Everything is measured in the rig's units, then stood TALL about the floor.
  const S = ([x, y]: P): P => [100 + (x - 100) * TALL, GROUND + (y - GROUND) * TALL];

  /** Outlines every piece, then fills them all, so joins inside leave no line. */
  const part = (...pieces: Trace[]): void => {
    ctx.lineWidth = width * 2;
    ctx.strokeStyle = ink;
    for (const piece of pieces) {
      piece(ctx);
      ctx.stroke();
    }
    ctx.fillStyle = paper;
    for (const piece of pieces) {
      piece(ctx);
      ctx.fill();
    }
  };
  /** A seam or fold inside the silhouette. */
  const seam = (points: readonly P[]): void => {
    const p = points.map(S);
    ctx.beginPath();
    ctx.moveTo(p[0]![0], p[0]![1]);
    for (let i = 1; i + 1 < p.length; i += 2) ctx.quadraticCurveTo(p[i]![0], p[i]![1], p[i + 1]![0], p[i + 1]![1]);
    if (p.length % 2 === 0) ctx.lineTo(p.at(-1)![0], p.at(-1)![1]);
    ctx.lineWidth = width * 0.8;
    ctx.strokeStyle = ink;
    ctx.stroke();
  };
  const limb = (a: P, ra: number, b: P, rb: number): Trace => capsule(S(a), ra * TALL, S(b), rb * TALL);
  const poly = (points: readonly P[]): Trace => shape(points.map(S));

  const { neck } = at;
  const shoulder = Math.max(12.5, rig.spread[0] - 5);
  const hipsAt = rig.hip[1];
  // From the front the rig hangs the arms wide of this narrower jacket.
  const tucked = (arm: readonly [P, P, P], way: 1 | -1): readonly [P, P, P] => [add(arm[0], -way * 6 * front, 0), add(arm[1], -way * 5 * front, 0), add(arm[2], -way * 3 * front, 0)];
  const armBack = tucked(at.armBack, -1);
  const armFront = tucked(at.armFront, 1);
  /** Seen from the front, a hand brought across the body goes over it. */
  const crosses = ([, , wrist]: readonly [P, P, P]): boolean => Math.abs(wrist[0] - neck[0]) < shoulder && wrist[1] > neck[1] - 16 && wrist[1] < hipsAt;
  const wholeArm = (arm: readonly [P, P, P]): void => {
    const tip = along(arm[2], unit(arm[1], arm[2]), 9);
    part(limb(arm[2], 3.4, tip, 2.2));
    part(limb(arm[0], 6, arm[1], 4.8), limb(arm[1], 4.8, arm[2], 3.4));
  };
  const leg = (points: readonly [P, P, P], side: 1 | -1): void => {
    const [ankle, toe] = foot(rig, points, side);
    const way = unit(ankle, toe);
    part(limb(along(ankle, way, -3), 4.2, along(ankle, way, 13), 1.8));
    part(limb(points[0], 9.5, points[1], 6.8), limb(points[1], 6.8, points[2], 4.2));
  };

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (rig.seat > 0.01) {
    ctx.save();
    ctx.globalAlpha *= rig.seat;
    for (const [a, b] of SEAT) part(limb(a!, 2.5, b!, 2.5));
    ctx.restore();
  }

  // Side-on the far arm is behind the jacket and the near one over it. From
  // the front both sit behind it unless they reach across.
  const facing = front > 0.5;
  const backOver = facing && crosses(armBack);
  const frontOver = !facing || crosses(armFront);
  if (!backOver) wholeArm(armBack);
  if (!frontOver) wholeArm(armFront);
  leg(at.legBack, -1);
  leg(at.legFront, 1);

  /* The head hangs off the neck joint by the head's own tilt. */
  const tilt = rig.head.a;
  const centre = add(at.neck, Math.sin(tilt) * HEAD_UP, -Math.cos(tilt) * HEAD_UP);
  part(limb(add(at.neck, 0, 4), 5, centre, 4.5));

  /* The jacket, built along the spine. */
  const down = unit(neck, rig.hip);
  const side: P = [down[1], -down[0]];
  const length = Math.hypot(rig.hip[0] - neck[0], rig.hip[1] - neck[1]);
  const on = (t: number, across: number): P => along(along(neck, down, length * t), side, across);
  const waist = Math.max(10, rig.spread[1] + 2);
  const hemHalf = waist + 3;

  let drop = outfit === 'analyst' ? 13 : 5;
  let left = -hemHalf;
  let right = hemHalf;
  if (outfit === 'commuter') {
    // A long coat follows the thighs.
    const thighs = [at.legBack, at.legFront].map(([root, knee]) => {
      const q: P = [mix(root[0], knee[0], 0.76), mix(root[1], knee[1], 0.76)];
      const dx = q[0] - rig.hip[0];
      const dy = q[1] - rig.hip[1];
      return { across: dx * side[0] + dy * side[1], depth: dx * down[0] + dy * down[1] };
    });
    drop = Math.max(14, Math.min(40, (thighs[0]!.depth + thighs[1]!.depth) / 2));
    left = Math.min(-hemHalf - 3, ...thighs.map((t) => t.across - 10));
    right = Math.max(hemHalf + 3, ...thighs.map((t) => t.across + 10));
  }
  const hem = (across: number): P => along(along(rig.hip, down, drop), side, across);
  part(
    poly([
      on(-0.02, -6),
      on(0.05, -shoulder * 0.82),
      on(0.16, -shoulder),
      on(0.68, -waist),
      hem(left),
      hem(right),
      on(0.68, waist),
      on(0.16, shoulder),
      on(0.05, shoulder * 0.82),
      on(-0.02, 6),
    ]),
  );

  // The opening runs down the middle from the front, nearer the chest side-on.
  const opening = (t: number, sideOn: number): P => on(t, mix(sideOn, 0, front));
  const button = opening(outfit === 'casual' ? 0.24 : 0.46, 7);
  seam([opening(0.02, 4), button]);
  seam([button, hem(mix(5, 0, front))]);
  if (outfit !== 'casual') seam([on(0.02, mix(-2, -6, front)), opening(0.3, 1), button]);
  if (outfit === 'analyst') seam([on(0.3, mix(-3, 9, front)), on(0.3, mix(3, 15, front))]);
  if (outfit === 'commuter') seam([on(0.7, -waist), on(0.7, waist)]);

  if (outfit === 'commuter') {
    const bag = along(along(rig.hip, down, 4), side, mix(2, 17, front));
    const corner = (x: number, y: number): P => along(along(bag, side, x), down, y);
    seam([on(0.08, mix(-2, -shoulder * 0.7, front)), corner(-6, -9)]);
    part(poly([corner(-12, -9), corner(12, -9), corner(12, 7), corner(9, 10), corner(-9, 10), corner(-12, 7)]));
    seam([corner(-12, -2), corner(0, 1), corner(12, -2)]);
  }

  /* An oval head and the line of the hair, no face. */
  const head = (x: number, y: number): P => S(add(centre, x * HEAD_X * Math.cos(tilt) - y * HEAD_Y * Math.sin(tilt), x * HEAD_X * Math.sin(tilt) + y * HEAD_Y * Math.cos(tilt)));
  const oval: Trace = (pen) => {
    const k = 0.5523;
    const curve = (a: P, b: P, c: P): void => pen.bezierCurveTo(a[0], a[1], b[0], b[1], c[0], c[1]);
    pen.beginPath();
    pen.moveTo(...(head(0, -1) as [number, number]));
    curve(head(k, -1), head(1, -k), head(1, 0));
    curve(head(1, k), head(k, 1), head(0, 1));
    curve(head(-k, 1), head(-1, k), head(-1, 0));
    curve(head(-1, -k), head(-k, -1), head(0, -1));
    pen.closePath();
  };
  part(oval);
  const hair = (sideOn: P, ahead: P): P => head(mix(sideOn[0], ahead[0], front), mix(sideOn[1], ahead[1], front));
  const hairline = [hair([0.82, -0.56], [-0.98, -0.12]), hair([0.05, -0.55], [-0.55, -0.72]), hair([-0.3, -0.02], [0, -0.6]), hair([-0.55, 0.36], [0.55, -0.55]), hair([-0.94, 0.34], [0.98, -0.12])];
  ctx.beginPath();
  ctx.moveTo(hairline[0]![0], hairline[0]![1]);
  ctx.quadraticCurveTo(hairline[1]![0], hairline[1]![1], hairline[2]![0], hairline[2]![1]);
  ctx.quadraticCurveTo(hairline[3]![0], hairline[3]![1], hairline[4]![0], hairline[4]![1]);
  ctx.lineWidth = width * 0.8;
  ctx.strokeStyle = ink;
  ctx.stroke();

  if (backOver) wholeArm(armBack);

  if (outfit === 'analyst') {
    const [, elbow, wrist] = armBack;
    const way = unit(elbow, wrist);
    const across: P = [way[1], -way[0]];
    const corner = (x: number, y: number): P => along(along(wrist, across, x), way, y);
    part(poly([corner(-9, -4), corner(9, -4), corner(9, 20), corner(-9, 20)]));
    seam([corner(-5, 2), corner(5, 2)]);
    seam([corner(-5, 8), corner(5, 8)]);
  }

  if (frontOver) wholeArm(armFront);
}
