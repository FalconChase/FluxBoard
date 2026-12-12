import type { CharacterAction } from '../core/actions';
import type { Mood } from '../core/nodes/mood';

/**
 * The people packs' joint rig. A figure is a hip, a spine, a head and two
 * segments to each arm and leg, every segment an angle and a length. The
 * animations here only turn joints, and are pure functions of the time they
 * are given, so the same run always moves the same way.
 *
 * Drawing units: 200 wide x 262 tall, feet on GROUND, facing right.
 */

export const PERSON_POSES = ['stand', 'walk', 'sit', 'think'] as const;
export type PersonPose = (typeof PERSON_POSES)[number];

export type P = readonly [number, number];

/** A limb segment: radians from straight down (the spine and head: from
 * straight up), positive toward the way the figure faces. */
export interface Segment {
  a: number;
  l: number;
}
export type Limb = readonly [Segment, Segment];

export interface Rig {
  hip: P;
  spine: Segment;
  head: Segment;
  /** Half the shoulder and hip spread: wide from the front, narrow side-on. */
  spread: readonly [number, number];
  armBack: Limb;
  armFront: Limb;
  legBack: Limb;
  legFront: Limb;
  /** How much of the stool is there, 0..1. */
  seat: number;
  /** Stretched tall (+) or squashed (-) about the feet; kept very slight. */
  squash?: number;
}

export const GROUND = 246;

/* -------------------------------------------------------------- rest poses */

interface Joints {
  head: P;
  neck: P;
  hip: P;
  spread: readonly [number, number];
  armBack: readonly [P, P];
  armFront: readonly [P, P];
  legBack: readonly [P, P];
  legFront: readonly [P, P];
  seat?: boolean;
}

/** Drawn as joint positions, which are easier to design by eye. */
const DRAWN: Record<PersonPose, Joints> = {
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

const down = (from: P, to: P): Segment => ({ a: Math.atan2(to[0] - from[0], to[1] - from[1]), l: Math.hypot(to[0] - from[0], to[1] - from[1]) });
const up = (from: P, to: P): Segment => ({ a: Math.atan2(to[0] - from[0], from[1] - to[1]), l: Math.hypot(to[0] - from[0], to[1] - from[1]) });

function rigged(j: Joints): Rig {
  const [wide, narrow] = j.spread;
  const shoulder = (side: 1 | -1): P => [j.neck[0] + side * wide, j.neck[1] + 6];
  const hip = (side: 1 | -1): P => [j.hip[0] + side * narrow, j.hip[1]];
  const limb = (root: P, [mid, end]: readonly [P, P]): Limb => [down(root, mid), down(mid, end)];
  return {
    hip: j.hip,
    spine: up(j.hip, j.neck),
    head: up(j.neck, j.head),
    spread: j.spread,
    armBack: limb(shoulder(-1), j.armBack),
    armFront: limb(shoulder(1), j.armFront),
    legBack: limb(hip(-1), j.legBack),
    legFront: limb(hip(1), j.legFront),
    seat: j.seat ? 1 : 0,
  };
}

export const REST: Record<PersonPose, Rig> = { stand: rigged(DRAWN.stand), walk: rigged(DRAWN.walk), sit: rigged(DRAWN.sit), think: rigged(DRAWN.think) };

/* --------------------------------------------------------------- kinematics */

const below = ([x, y]: P, s: Segment): P => [x + s.l * Math.sin(s.a), y + s.l * Math.cos(s.a)];
const above = ([x, y]: P, s: Segment): P => [x + s.l * Math.sin(s.a), y - s.l * Math.cos(s.a)];

export interface Posed {
  neck: P;
  head: P;
  /** Root, middle joint, end: shoulder-elbow-hand or hip-knee-foot. */
  armBack: readonly [P, P, P];
  armFront: readonly [P, P, P];
  legBack: readonly [P, P, P];
  legFront: readonly [P, P, P];
}

/** Where every joint ends up. */
export function joints(rig: Rig): Posed {
  const neck = above(rig.hip, rig.spine);
  const [wide, narrow] = rig.spread;
  const limb = (root: P, [first, second]: Limb): readonly [P, P, P] => {
    const mid = below(root, first);
    return [root, mid, below(mid, second)];
  };
  return {
    neck,
    head: above(neck, rig.head),
    armBack: limb([neck[0] - wide, neck[1] + 6], rig.armBack),
    armFront: limb([neck[0] + wide, neck[1] + 6], rig.armFront),
    legBack: limb([rig.hip[0] - narrow, rig.hip[1]], rig.legBack),
    legFront: limb([rig.hip[0] + narrow, rig.hip[1]], rig.legFront),
  };
}

/* ----------------------------------------------------------------- blending */

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
/** The short way round. */
const turn = (a: number, b: number, t: number): number => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
const segment = (a: Segment, b: Segment, t: number): Segment => ({ a: turn(a.a, b.a, t), l: mix(a.l, b.l, t) });
const limbs = (a: Limb, b: Limb, t: number): Limb => [segment(a[0], b[0], t), segment(a[1], b[1], t)];

export const ease = (t: number): number => {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
};

export function blend(from: Rig, to: Rig, t: number): Rig {
  if (t <= 0) return from;
  if (t >= 1) return to;
  return {
    hip: [mix(from.hip[0], to.hip[0], t), mix(from.hip[1], to.hip[1], t)],
    spine: segment(from.spine, to.spine, t),
    head: segment(from.head, to.head, t),
    spread: [mix(from.spread[0], to.spread[0], t), mix(from.spread[1], to.spread[1], t)],
    armBack: limbs(from.armBack, to.armBack, t),
    armFront: limbs(from.armFront, to.armFront, t),
    legBack: limbs(from.legBack, to.legBack, t),
    legFront: limbs(from.legFront, to.legFront, t),
    seat: mix(from.seat, to.seat, t),
    squash: mix(from.squash ?? 0, to.squash ?? 0, t),
  };
}

/* --------------------------------------------------------------- animations */

const wave = (ms: number, periodMs: number): number => Math.sin((ms / periodMs) * Math.PI * 2);

const bend = (s: Segment, by: number): Segment => ({ a: s.a + by, l: s.l });
/** Turns a whole limb, the second segment by `more` on top of the first. */
const swing = ([a, b]: Limb, by: number, more = 0): Limb => [bend(a, by), bend(b, by + more)];

/** A 0..1..0 swell lasting `lastMs`, once every `everyMs`. */
const every = (ms: number, everyMs: number, lastMs: number): number => {
  const into = ((ms % everyMs) + everyMs) % everyMs;
  return into < lastMs ? Math.sin((into / lastMs) * Math.PI) : 0;
};

const THIGH = 50;
const SHIN = 50;
const UPPER_ARM = 40;
const FOREARM = 38;

/**
 * One stride cycle (two steps) per turn of `phase`. The caller derives the
 * phase from the ground covered. The hip rides on whichever leg reaches
 * lowest, which gives the vertical bob and keeps that foot on the floor.
 */
export function walking(phase: number): Rig {
  const angle = phase * Math.PI * 2;
  const leg = (at: number): Limb => {
    const thigh = 0.46 * Math.sin(at);
    // The knee folds only while the leg is swinging forward.
    const fold = 0.85 * Math.max(0, Math.cos(at)) ** 2 + 0.06;
    return [{ a: thigh, l: THIGH }, { a: thigh - fold, l: SHIN }];
  };
  const arm = (at: number): Limb => {
    const shoulder = -0.55 * Math.sin(at);
    return [{ a: shoulder, l: UPPER_ARM }, { a: shoulder + 0.35 + 0.25 * Math.max(0, -Math.sin(at)), l: FOREARM }];
  };
  const rig: Rig = {
    hip: [96, 0],
    spine: { a: 0.11, l: REST.walk.spine.l },
    head: { a: 0.09, l: REST.walk.head.l },
    spread: REST.walk.spread,
    armFront: arm(angle),
    armBack: arm(angle + Math.PI),
    legFront: leg(angle),
    legBack: leg(angle + Math.PI),
    seat: 0,
  };
  const depth = (l: Limb): number => l[0].l * Math.cos(l[0].a) + l[1].l * Math.cos(l[1].a);
  return { ...rig, hip: [96, GROUND - Math.max(depth(rig.legFront), depth(rig.legBack))] };
}

/** Breathing, and a tilt of the head now and then. */
function idle(rest: Rig, ms: number): Rig {
  const breath = wave(ms, 3400);
  const side = Math.floor(ms / 7000) % 2 === 0 ? 1 : -1;
  return {
    ...rest,
    spine: { a: rest.spine.a, l: rest.spine.l + 1.7 * breath },
    head: bend(rest.head, side * 0.24 * every(ms, 7000, 1900)),
    armFront: swing(rest.armFront, 0.025 * breath),
    armBack: swing(rest.armBack, -0.025 * breath),
  };
}

/** A gentle sway from the hips, and two taps of the front foot. */
function seated(rest: Rig, ms: number): Rig {
  const sway = wave(ms, 4600);
  const tap = every(ms, 3600, 900) * Math.abs(wave(ms % 3600, 900));
  return {
    ...rest,
    spine: bend(rest.spine, 0.055 * sway),
    head: bend(rest.head, 0.04 * wave(ms - 500, 4600)),
    armFront: swing(rest.armFront, -0.04 * sway),
    legFront: [rest.legFront[0], bend(rest.legFront[1], 0.2 * tap)],
  };
}

/** A slow nod, the hand working at the chin. `keen` makes both bigger. */
function thinking(rest: Rig, ms: number, keen: number): Rig {
  const nod = wave(ms, 3200);
  const rub = wave(ms, 1600) * every(ms, 6400, 3200);
  return {
    ...rest,
    spine: { a: rest.spine.a, l: rest.spine.l + 1.2 * wave(ms, 3400) },
    head: bend(rest.head, 0.13 * keen * nod),
    armFront: [rest.armFront[0], bend(rest.armFront[1], keen * (0.035 * nod + 0.045 * rub))],
  };
}

/** At a desk: typing, then stopping to think, over and over. */
export function working(ms: number): Rig {
  const into = ((ms % 9000) + 9000) % 9000;
  // Eases into thought at 5.5 s and out again before the next round.
  const pondering = ease((into - 5500) / 500) - ease((into - 8500) / 500);
  const tap = (offset: number): number => 0.11 * wave(ms + offset, 310) * Math.max(0, wave(ms + offset * 3, 1700) + 0.6);
  const typing: Rig = {
    ...REST.sit,
    spine: bend(REST.sit.spine, 0.1),
    head: bend(REST.sit.head, 0.14),
    armFront: [REST.sit.armFront[0], bend(REST.sit.armFront[1], tap(0))],
    armBack: [REST.sit.armBack[0], bend(REST.sit.armBack[1], tap(155))],
    // The room draws the chair, so it stays when nobody is on it.
    seat: 0,
  };
  if (pondering <= 0) return typing;
  const nod = wave(ms, 3200);
  const thought: Rig = {
    ...typing,
    spine: bend(REST.sit.spine, -0.04),
    head: bend(REST.sit.head, -0.05 + 0.12 * nod),
    armFront: [{ a: 0.85, l: REST.sit.armFront[0].l }, { a: 3.3 + 0.05 * nod, l: REST.sit.armFront[1].l }],
  };
  return blend(typing, thought, pondering);
}

/** Standing, a hand held out to give or take something. */
export function reaching(ms: number): Rig {
  const stand = idle(REST.stand, ms);
  return { ...stand, head: bend(stand.head, 0.12), armFront: REST.sit.armFront };
}

/** A pose held still, but alive. */
export function resting(pose: PersonPose, ms: number, keen = 1): Rig {
  if (pose === 'sit') return seated(REST.sit, ms);
  if (pose === 'think') return thinking(REST.think, ms, keen);
  return idle(REST.stand, ms);
}

/* ------------------------------------------------------------------ actions */

/* Each is a cycle and a pure function of the time into it. The head and spine
 * run a little behind the limbs (follow-through). */

/** How far down a leg reaches below its hip. */
const reach = (l: Limb): number => l[0].l * Math.cos(l[0].a) + l[1].l * Math.cos(l[1].a);
/** Puts the lower foot on the ground, `lift` above it when airborne. */
const planted = (rig: Rig, lift = 0): Rig => ({ ...rig, hip: [rig.hip[0], GROUND - Math.max(reach(rig.legFront), reach(rig.legBack)) - lift] });

/** A stand-rest limb bent out by `b`, in the front view. `side` -1 is the back limb. */
const crooked = ([a, c]: Limb, side: 1 | -1, b: number): Limb => [bend(a, side * 0.7 * b), bend(c, -side * 0.6 * b)];
const held = (side: 1 | -1, upper: number, fore: number): Limb => [{ a: side * upper, l: UPPER_ARM }, { a: side * fore, l: FOREARM }];

const cycle = (ms: number, periodMs: number): number => (((ms % periodMs) + periodMs) % periodMs) / periodMs;

function running(ms: number): Rig {
  const angle = (ms / 640) * Math.PI * 2;
  const leg = (at: number): Limb => {
    const thigh = 0.1 + 0.72 * Math.sin(at);
    const fold = 1.45 * Math.max(0, Math.cos(at)) ** 2 + 0.22;
    return [{ a: thigh, l: THIGH }, { a: thigh - fold, l: SHIN }];
  };
  const arm = (at: number): Limb => {
    const shoulder = -0.9 * Math.sin(at);
    return [{ a: shoulder, l: UPPER_ARM }, { a: shoulder + 1.55, l: FOREARM }];
  };
  const rig: Rig = {
    hip: [96, 0],
    spine: { a: 0.27 + 0.03 * Math.sin(2 * angle - 0.9), l: REST.walk.spine.l },
    head: { a: 0.14 + 0.05 * Math.sin(2 * angle - 1.6), l: REST.walk.head.l },
    spread: REST.walk.spread,
    armFront: arm(angle),
    armBack: arm(angle + Math.PI),
    legFront: leg(angle),
    legBack: leg(angle + Math.PI),
    seat: 0,
    squash: 0.015 * Math.cos(2 * angle),
  };
  // Both feet leave the ground as the legs pass their widest.
  return planted(rig, 10 * Math.sin(angle) ** 2);
}

/** Crouch, spring, hang, land, straighten. */
function jumping(ms: number): Rig {
  const u = cycle(ms, 1400);
  const crouch = (v: number): number => {
    const at = ((v % 1) + 1) % 1;
    if (at < 0.22) return ease(at / 0.22);
    if (at < 0.72) return 1 - ease((at - 0.22) / 0.09);
    return 0.85 * (ease((at - 0.72) / 0.09) - ease((at - 0.82) / 0.18));
  };
  const air = Math.max(0, Math.min(1, (u - 0.27) / 0.45));
  const arc = 4 * air * (1 - air);
  const bent = crouch(u) + 0.35 * arc;
  const raised = ease((u - 0.22) / 0.18) - ease((u - 0.66) / 0.2);
  const stand = REST.stand;
  const arm = (rest: Limb, side: 1 | -1): Limb => blend({ ...stand, armFront: rest }, { ...stand, armFront: held(side, 2.6, 2.9) }, raised).armFront;
  const rig: Rig = {
    ...stand,
    spine: { a: stand.spine.a, l: stand.spine.l - 5 * crouch(u) },
    head: bend(stand.head, 0.14 * crouch(u - 0.06)),
    armFront: arm(stand.armFront, 1),
    armBack: arm(stand.armBack, -1),
    legFront: crooked(stand.legFront, 1, bent),
    legBack: crooked(stand.legBack, -1, bent),
    squash: 0.025 * arc - 0.03 * crouch(u),
  };
  return planted(rig, 32 * arc);
}

/** Hips side to side, a knee lifting on each beat, arms answering. */
function dancing(ms: number): Rig {
  const beat = (ms / 900) * Math.PI * 2;
  const s = Math.sin(beat);
  const stand = REST.stand;
  const leg = (rest: Limb, side: 1 | -1): Limb => swing(crooked(rest, side, 0.8 * Math.max(0, -side * s)), -0.09 * s);
  const rig: Rig = {
    ...stand,
    hip: [stand.hip[0] + 9 * s, stand.hip[1]],
    spine: bend(stand.spine, -0.11 * Math.sin(beat - 0.6)),
    head: bend(stand.head, 0.18 * Math.sin(beat - 1.3)),
    armFront: held(1, 1.7 - 0.7 * s, 2.5 - 0.6 * Math.sin(beat + 0.8)),
    armBack: held(-1, 1.7 + 0.7 * s, 2.5 + 0.6 * Math.sin(beat + 0.8)),
    legFront: leg(stand.legFront, 1),
    legBack: leg(stand.legBack, -1),
    squash: 0.012 * Math.cos(2 * beat),
  };
  return planted(rig);
}

/** Both arms up and pumping, with a small hop. */
function celebrating(ms: number): Rig {
  const beat = (ms / 700) * Math.PI * 2;
  const pump = Math.sin(beat);
  const late = Math.sin(beat - 0.8);
  const hop = Math.sin(beat / 2) ** 2;
  const stand = REST.stand;
  const rig: Rig = {
    ...stand,
    spine: bend(stand.spine, -0.03 * late),
    head: bend(stand.head, -0.14 + 0.06 * late),
    armFront: held(1, 2.45 + 0.25 * pump, 2.8 + 0.3 * late),
    armBack: held(-1, 2.45 + 0.25 * pump, 2.8 + 0.3 * late),
    legFront: crooked(stand.legFront, 1, 0.3 * (1 - hop)),
    legBack: crooked(stand.legBack, -1, 0.3 * (1 - hop)),
    squash: 0.02 * (2 * hop - 1),
  };
  return planted(rig, 14 * hop);
}

/** The front arm out at what's ahead, overshooting once as it arrives. */
function pointing(ms: number): Rig {
  const rest = idle(REST.stand, ms);
  const over = 0.17 * Math.exp(-Math.max(0, ms) / 260) * Math.sin(Math.max(0, ms) / 75);
  const hold = 0.025 * wave(ms, 2600);
  return {
    ...rest,
    spine: bend(rest.spine, 0.05),
    head: bend(rest.head, 0.1),
    armFront: [{ a: 1.5 + over + hold, l: UPPER_ARM }, { a: 1.62 + 1.4 * over + hold, l: FOREARM }],
  };
}

/** The joints of an action `ms` into it. */
export function actionRig(action: CharacterAction, ms: number): Rig {
  switch (action) {
    case 'walk': {
      const rig = walking(ms / 1200);
      return { ...rig, head: bend(rig.head, 0.04 * Math.sin((ms / 600) * Math.PI * 2 - 1)) };
    }
    case 'run':
      return running(ms);
    case 'jump':
      return jumping(ms);
    case 'dance':
      return dancing(ms);
    case 'celebrate':
      return celebrating(ms);
    case 'think':
      return thinking(REST.think, ms, 1.9);
    case 'point':
      return pointing(ms);
    default:
      return idle(REST.stand, ms);
  }
}

/** A mood on top of an action: the spine and head only, the limbs are its own. */
export function expressing(rig: Rig, mood: Mood): Rig {
  if (mood === 'sad') return { ...rig, spine: { a: rig.spine.a + 0.1, l: rig.spine.l - 3 }, head: bend(rig.head, 0.4) };
  if (mood === 'worried') return { ...rig, spine: bend(rig.spine, 0.05), head: bend(rig.head, 0.18) };
  if (mood === 'happy') return { ...rig, head: bend(rig.head, -0.1) };
  return rig;
}

/* -------------------------------------------------------------------- moods */

/** The posture a mood adds, without any movement. */
function postured(rig: Rig, pose: PersonPose, mood: Mood): Rig {
  if (mood === 'sad') {
    return {
      ...rig,
      spine: { a: rig.spine.a + (pose === 'think' ? 0.07 : 0.15), l: rig.spine.l - 3 },
      head: bend(rig.head, pose === 'think' ? 0.22 : 0.5),
    };
  }
  if (mood === 'worried') return { ...rig, spine: bend(rig.spine, 0.07), head: bend(rig.head, 0.2) };
  if (mood === 'happy') {
    const lifted: Rig = { ...rig, spine: bend(rig.spine, -0.04), head: bend(rig.head, -0.14) };
    if (pose !== 'stand') return lifted;
    // Standing and pleased: both arms up.
    const raised = (side: 1 | -1): Limb => [{ a: side * 2.35, l: UPPER_ARM }, { a: side * 2.75, l: FOREARM }];
    return { ...lifted, armFront: raised(1), armBack: raised(-1) };
  }
  return rig;
}

/**
 * A placed character. `ms` undefined is the still drawing. A walking one
 * steps on the spot, slower when downcast.
 */
export function characterRig(pose: PersonPose, mood: Mood, ms?: number): Rig {
  if (ms === undefined) return postured(REST[pose], pose, mood);
  const pace = mood === 'sad' ? 2100 : mood === 'happy' ? 1100 : 1400;
  const base = pose === 'walk' ? walking(ms / pace) : resting(pose, ms, mood === 'neutral' ? 1 : 1.9);
  const rig = postured(base, pose, mood);
  if (mood === 'happy' && pose !== 'sit') {
    const hop = 7 * Math.abs(wave(ms, 1040));
    return { ...rig, hip: [rig.hip[0], rig.hip[1] - hop] };
  }
  if (mood === 'worried') {
    const shiver = wave(ms, 95);
    return { ...rig, spine: bend(rig.spine, 0.012 * shiver), armFront: swing(rig.armFront, 0.03 * shiver), armBack: swing(rig.armBack, -0.03 * shiver) };
  }
  return rig;
}

/** How a person on a path is moving. */
export interface Gait {
  /** 1 striding, 0 stopped; in between while it settles or sets off. */
  walk: number;
  /** Turns of the walk cycle, from the ground covered. */
  phase: number;
  /** Simulation time, offset so neighbours are out of step. */
  ms: number;
}

/** A person on a path: strides while moving, takes its own pose when stopped. */
export function travellerRig(pose: PersonPose, gait: Gait): Rig {
  const t = ease(gait.walk);
  if (t >= 1) return walking(gait.phase);
  return blend(resting(pose, gait.ms), walking(gait.phase), t);
}
