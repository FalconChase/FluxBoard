/**
 * Editorial ink: a slender faceless figure in a hand-inked line, with one
 * flowing curve to each arm, long straight legs and tiny pointed shoes. Only
 * clothes and hair carry a muted wash; head, hands and legs stay the board's
 * colour.
 */
import { GROUND, joints, type P, type Rig } from '../peopleRig';
import { add, along, capsule, frontness, mix, shape, unit, type Pen, type Trace } from './architectural';
import { SEAT, type FigureLook, type Hair, type Role } from './figureParts';
import { foot } from './pictogram';

export const EDITORIAL_INK = '#1e242b';
export const EDITORIAL_CHALK = '#eae6df';

/** Garment and hair washes, by how dark the board is. */
export const WASH = { light: { cloth: '#a8afa6', hair: '#9aa398' }, dark: { cloth: '#46514a', hair: '#5a675e' } } as const;

export const ROLE_HAIR: Record<Role, Hair> = { borrower: 'sidePart', banker: 'crop', worker: 'ponytail', advisor: 'bun' };

/** Stands the figure as tall as the other styles despite its smaller head. */
const TALL = 1.08;
const HEAD_X = 11.5;
const HEAD_Y = 15.5;
const HEAD_UP = 23;

/** Whether a board (or badge) colour is dark enough to want the dark washes. */
export function isDark(paper: string): boolean {
  const hex = /^#([0-9a-f]{6})$/i.exec(paper)?.[1];
  if (!hex) return false;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r! + 0.587 * g! + 0.114 * b! < 128;
}

/** Start, then (control, control, end) for each curve, in head halves. */
type Curves = readonly (readonly [number, number])[];
export interface HairShape {
  side: Curves;
  front: Curves;
}

export const CAP: HairShape = {
  side: [[0.86, -0.56], [0.6, -1.3], [-0.6, -1.38], [-1.06, -0.5], [-1.2, -0.1], [-1.08, 0.36], [-0.72, 0.56], [-0.6, 0.3], [-0.42, 0.04], [-0.24, -0.2], [0.02, -0.5], [0.45, -0.62], [0.6, -0.6], [0.7, -0.58], [0.78, -0.57], [0.86, -0.56]],
  front: [[1.04, -0.08], [1.14, -1.02], [0.6, -1.3], [0, -1.26], [-0.65, -1.3], [-1.16, -0.98], [-1.04, -0.05], [-0.96, -0.28], [-0.86, -0.42], [-0.66, -0.6], [-0.3, -0.56], [0.05, -0.62], [0.3, -0.72], [0.62, -0.62], [0.9, -0.42], [1.04, -0.08]],
};
/** Cut close: the same head line, lifted only a little off the skull. */
export const CROP: HairShape = {
  side: [[0.8, -0.66], [0.5, -1.14], [-0.55, -1.2], [-0.98, -0.45], [-1.08, -0.15], [-1.0, 0.14], [-0.8, 0.3], [-0.66, 0.06], [-0.5, -0.16], [-0.3, -0.34], [0, -0.62], [0.4, -0.72], [0.55, -0.72], [0.66, -0.69], [0.74, -0.68], [0.8, -0.66]],
  front: [[0.99, -0.22], [1.02, -0.92], [0.55, -1.13], [0, -1.12], [-0.55, -1.13], [-1.02, -0.92], [-0.99, -0.22], [-0.92, -0.4], [-0.82, -0.56], [-0.62, -0.66], [-0.3, -0.7], [0, -0.7], [0.3, -0.7], [0.62, -0.66], [0.84, -0.52], [0.99, -0.22]],
};
export const PONY: HairShape = {
  side: [[-0.82, -0.5], [-1.7, -0.6], [-1.85, 0.4], [-1.55, 1.25], [-1.5, 0.6], [-1.2, 0.15], [-0.85, 0.05]],
  front: [[0.75, -0.5], [1.55, -0.5], [1.75, 0.5], [1.4, 1.35], [1.35, 0.7], [1.15, 0.3], [0.9, 0.1]],
};
export const BUN_AT = { side: [-0.95, -0.72] as const, front: [0, -1.34] as const };

export function paintEditorial(ctx: Pen, rig: Rig, ink: string, paper: string, look: FigureLook = {}, width = 4): void {
  const at = joints(rig);
  const front = frontness(rig);
  const role = look.role ?? 'borrower';
  const hair = look.hair ?? ROLE_HAIR[role];
  const tone = WASH[isDark(paper) ? 'dark' : 'light'];
  const cloth = look.wash ?? tone.cloth;
  const locks = look.wash ?? tone.hair;
  const S = ([x, y]: P): P => [100 + (x - 100) * TALL, GROUND + (y - GROUND) * TALL];

  /** Inks every piece, then fills them all, so joins inside leave no line. */
  const part = (fill: string, ...pieces: Trace[]): void => {
    ctx.lineWidth = width * 2;
    ctx.strokeStyle = ink;
    for (const piece of pieces) {
      piece(ctx);
      ctx.stroke();
    }
    ctx.fillStyle = fill;
    for (const piece of pieces) {
      piece(ctx);
      ctx.fill();
    }
  };
  /** A line drawn on top: straight runs through the points. */
  const seam = (points: readonly P[], weight = 0.75): void => {
    ctx.beginPath();
    points.map(S).forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.lineWidth = width * weight;
    ctx.strokeStyle = ink;
    ctx.stroke();
  };
  const dot = ([x, y]: P, r: number): void => {
    const [px, py] = S([x, y]);
    ctx.beginPath();
    ctx.arc(px, py, r * TALL, 0, Math.PI * 2);
    ctx.fillStyle = ink;
    ctx.fill();
  };
  const limb = (a: P, ra: number, b: P, rb: number): Trace => capsule(S(a), ra * TALL, S(b), rb * TALL);
  const poly = (points: readonly P[]): Trace => shape(points.map(S));

  /** One tapering curve through a root, a soft joint and an end. */
  const flow = ([a, joint, b]: readonly [P, P, P], ra: number, rb: number, bend: number): Trace => {
    const control: P = [joint[0] + (joint[0] - (a[0] + b[0]) / 2) * bend, joint[1] + (joint[1] - (a[1] + b[1]) / 2) * bend];
    const spine: P[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      spine.push([(1 - t) ** 2 * a[0] + 2 * (1 - t) * t * control[0] + t ** 2 * b[0], (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * control[1] + t ** 2 * b[1]]);
    }
    const left: P[] = [];
    const right: P[] = [];
    spine.forEach((p, i) => {
      const way = unit(spine[Math.max(0, i - 1)]!, spine[Math.min(12, i + 1)]!);
      const r = mix(ra, rb, i / 12);
      left.push([p[0] - way[1] * r, p[1] + way[0] * r]);
      right.push([p[0] + way[1] * r, p[1] - way[0] * r]);
    });
    return poly([...left, ...right.reverse()]);
  };

  const { neck } = at;
  const down = unit(neck, rig.hip);
  const side: P = [down[1], -down[0]];
  const length = Math.hypot(rig.hip[0] - neck[0], rig.hip[1] - neck[1]);
  const on = (t: number, across: number): P => along(along(neck, down, length * t), side, across);
  const shoulder = Math.max(11.5, rig.spread[0] - 7);
  const waist = Math.max(8.5, rig.spread[1]);

  // From the front the rig hangs the arms wide of this slender body.
  const tucked = (arm: readonly [P, P, P], way: 1 | -1): readonly [P, P, P] => [add(arm[0], -way * 8 * front, 0), add(arm[1], -way * 7 * front, 0), add(arm[2], -way * 5 * front, 0)];
  const armBack = tucked(at.armBack, -1);
  const armFront = tucked(at.armFront, 1);
  /** Seen from the front, a hand brought across the body goes over it. */
  const crosses = ([, , wrist]: readonly [P, P, P]): boolean => Math.abs(wrist[0] - neck[0]) < shoulder && wrist[1] > neck[1] - 16 && wrist[1] < rig.hip[1];
  const arm = (points: readonly [P, P, P]): void => {
    const [, elbow, wrist] = points;
    const way = unit(elbow, wrist);
    part(paper, flow(points, 5.2, 2.8, 0.7), limb(wrist, 2.9, along(wrist, way, 9), 1.3));
  };
  const leg = (points: readonly [P, P, P], way: 1 | -1): void => {
    const [ankle, toe] = foot(rig, points, way);
    const ahead = unit(ankle, toe);
    // Knees show side-on; from the front the legs stay close to straight.
    part(paper, flow(points, 7.8, 3.6, mix(0.45, -0.35, front)));
    part(ink, poly([along(ankle, ahead, -3.5), add(ankle, 0, -3), along(toe, ahead, -3), along(ankle, ahead, -2)]));
  };

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (rig.seat > 0.01) {
    ctx.save();
    ctx.globalAlpha *= rig.seat;
    for (const [a, b] of SEAT) part(paper, limb(a!, 2, b!, 2));
    ctx.restore();
  }

  const facing = front > 0.5;
  const backOver = facing && crosses(armBack);
  const frontOver = !facing || crosses(armFront);
  if (!backOver) arm(armBack);
  if (!frontOver) arm(armFront);
  leg(at.legBack, -1);
  leg(at.legFront, 1);

  /* Head geometry, needed early: a tail or bun sits behind the head. */
  const tilt = rig.head.a;
  const centre = add(neck, Math.sin(tilt) * HEAD_UP, -Math.cos(tilt) * HEAD_UP);
  const head = (x: number, y: number): P => S(add(centre, x * HEAD_X * Math.cos(tilt) - y * HEAD_Y * Math.sin(tilt), x * HEAD_X * Math.sin(tilt) + y * HEAD_Y * Math.cos(tilt)));
  const curves =
    ({ side: sideOn, front: ahead }: HairShape): Trace =>
    (pen) => {
      const p = sideOn.map(([x, y], i) => head(mix(x, ahead[i]![0], front), mix(y, ahead[i]![1], front)));
      pen.beginPath();
      pen.moveTo(p[0]![0], p[0]![1]);
      for (let i = 1; i + 2 < p.length; i += 3) pen.bezierCurveTo(p[i]![0], p[i]![1], p[i + 1]![0], p[i + 1]![1], p[i + 2]![0], p[i + 2]![1]);
      pen.closePath();
    };
  if (hair === 'ponytail') part(locks, curves(PONY));
  if (hair === 'bun') {
    const [x, y] = head(mix(BUN_AT.side[0], BUN_AT.front[0], front), mix(BUN_AT.side[1], BUN_AT.front[1], front));
    part(locks, capsule([x, y], 6.5 * TALL, [x, y], 6.5 * TALL));
  }

  part(paper, limb(add(neck, 0, 5), 4, centre, 3.6));

  /* The clothes, built along the spine. `edge` is the near side of an opening:
     down the middle from the front, toward the chest side-on. */
  const edge = (t: number, sideOn: number, ahead = 0): P => on(t, mix(sideOn, ahead, front));
  const body = (hemAt: number, hemHalf: number, neckline: number): Trace =>
    poly([on(-0.02, -5), on(0.07, -shoulder), on(0.66, -waist), on(hemAt, -hemHalf), on(hemAt, hemHalf), on(0.66, waist), on(0.07, shoulder), on(-0.02, 5), on(neckline, mix(2, 0, front))]);

  if (role === 'worker') {
    // A sleeveless tunic to the knee, following the thighs.
    const thighs = [at.legBack, at.legFront].map(([root, knee]) => {
      const dx = mix(root[0], knee[0], 0.74) - rig.hip[0];
      const dy = mix(root[1], knee[1], 0.74) - rig.hip[1];
      return { across: dx * side[0] + dy * side[1], depth: dx * down[0] + dy * down[1] };
    });
    const drop = Math.max(14, Math.min(40, (thighs[0]!.depth + thighs[1]!.depth) / 2));
    const hem = (across: number): P => along(along(rig.hip, down, drop), side, across);
    const left = Math.min(-waist - 7, ...thighs.map((t) => t.across - 9));
    const right = Math.max(waist + 7, ...thighs.map((t) => t.across + 9));
    part(cloth, poly([on(-0.02, -5), on(0.1, -shoulder * 0.86), on(0.62, -waist), hem(left), hem(right), on(0.62, waist), on(0.1, shoulder * 0.86), on(-0.02, 5), on(0.12, 0)]));
    seam([on(0.6, -waist - 0.5), on(0.6, waist + 0.5)]);
    seam([on(0.69, -waist - 1), on(0.69, waist + 1)]);
  } else if (role === 'advisor') {
    part(paper, body(1.02, waist + 1, 0.04));
    // An open jacket: two panels that part all the way down.
    const hemAt = 1.16;
    part(cloth, poly([on(-0.02, -5), on(0.07, -shoulder), on(0.66, -waist), on(hemAt, -waist - 3), edge(hemAt, 3, -3), edge(0.45, 3, -4), edge(0.02, 1, -5)]));
    part(cloth, poly([on(-0.02, 5), on(0.07, shoulder), on(0.66, waist), on(hemAt, waist + 3), edge(hemAt, 8, 3), edge(0.45, 7, 4), edge(0.02, 4, 5)]));
    const pocket = (x: number, y: number): P => add(edge(0.3, -5, -shoulder * 0.55), x, y);
    seam([pocket(-4, 0), pocket(-1.5, -4), pocket(0.5, -1), pocket(3, -3.5), pocket(4, 0), pocket(-4, 0)], 0.6);
  } else if (role === 'banker') {
    part(paper, body(1.04, waist + 1.5, 0.02));
    const tie = (t: number, x: number): P => add(edge(t, 6), x, 0);
    part(cloth, poly([tie(0.08, -2.2), tie(0.08, 2.2), tie(0.62, 3.6), tie(0.72, 0), tie(0.62, -3.6)]));
    seam([on(-0.02, -5), tie(0.16, -3), tie(0.08, 0), tie(0.16, 3), on(-0.02, 5)]);
    seam([on(1.0, -waist - 1.5), on(1.0, waist + 1.5)]);
  } else {
    part(paper, body(1.02, waist + 1, 0.04));
    const neckline = edge(0.36, 7);
    part(cloth, poly([on(0.03, -shoulder * 0.55), on(0.14, -shoulder * 0.72), on(0.66, -waist), on(0.96, -waist - 1), edge(1.14, 6), on(0.96, waist + 1), on(0.66, waist), on(0.14, shoulder * 0.72), on(0.03, shoulder * 0.55), neckline]));
    seam([neckline, edge(1.14, 6)]);
    for (const t of [0.52, 0.68, 0.84]) dot(edge(t, 9.5, 2.5), 1.5);
  }

  part(paper, (pen) => {
    const k = 0.5523;
    const curve = (a: P, b: P, c: P): void => pen.bezierCurveTo(a[0], a[1], b[0], b[1], c[0], c[1]);
    pen.beginPath();
    const top = head(0, -1);
    pen.moveTo(top[0], top[1]);
    curve(head(k, -1), head(1, -k), head(1, 0));
    curve(head(1, k), head(k, 1), head(0, 1));
    curve(head(-k, 1), head(-1, k), head(-1, 0));
    curve(head(-1, -k), head(-k, -1), head(0, -1));
    pen.closePath();
  });
  part(locks, curves(hair === 'crop' ? CROP : CAP));
  if (hair === 'sidePart') {
    const p = (a: P, b: P): P => head(mix(a[0], b[0], front), mix(a[1], b[1], front));
    const [from, over, to] = [p([0.5, -0.7], [0.42, -1.14]), p([0.1, -1.1], [0.38, -0.9]), p([-0.45, -0.9], [0.24, -0.66])];
    ctx.beginPath();
    ctx.moveTo(from[0], from[1]);
    ctx.quadraticCurveTo(over[0], over[1], to[0], to[1]);
    ctx.lineWidth = width * 0.75;
    ctx.strokeStyle = ink;
    ctx.stroke();
  }

  if (backOver) arm(armBack);
  if (frontOver) arm(armFront);
}
