import type { Mood } from '../core/nodes/mood';
import type { CustomIconDef } from './customIconLibrary';
import { PAPER_TOKEN, svgToDataUrl } from './reactiveSvg';

/**
 * Architectural entourage figures: faceless people in a drafting-sketch
 * hand, four poses each, plus Company / Bank / Exchange buildings in the
 * same line, as ordinary multi-state SVG files.
 *
 * Drawn from a few joints per pose. Every form gets a heavier contour on
 * its shadow side, a loose second pencil line and some hatching. Ink is
 * `currentColor` and the fill is PAPER_TOKEN, so the canvas can turn the
 * same drawing into chalk on a dark board.
 */

type P = readonly [number, number];

const INK = 'currentColor';
const ACCENT: Record<Exclude<Mood, 'neutral'>, string> = { happy: '#16a34a', worried: '#d97706', sad: '#dc2626' };

const n = (v: number): string => String(Math.round(v * 10) / 10);
const at = ([x, y]: P): string => `${n(x)} ${n(y)}`;
const add = (a: P, x: number, y: number): P => [a[0] + x, a[1] + y];
const mix = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** A closed curve through the points; `tension` 0 gives straight sides. */
function curve(points: readonly P[], tension: number): string {
  const get = (i: number): P => points[(i + points.length) % points.length]!;
  let d = `M${at(get(0))}`;
  for (let i = 0; i < points.length; i++) {
    const [p0, p1, p2, p3] = [get(i - 1), get(i), get(i + 1), get(i + 2)];
    const c1 = add(p1, ((p2[0] - p0[0]) * tension) / 6, ((p2[1] - p0[1]) * tension) / 6);
    const c2 = add(p2, (-(p3[0] - p1[0]) * tension) / 6, (-(p3[1] - p1[1]) * tension) / 6);
    d += `C${at(c1)} ${at(c2)} ${at(p2)}`;
  }
  return `${d}Z`;
}

const stroke = (d: string, width: number, opacity = 1, color = INK): string =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}"/>`;

/** A pencil line that thins out: a heavy core and a finer overshoot. */
const taper = (a: P, b: P, width: number, color = INK, opacity = 1): string => {
  const over = mix(a, b, 1.18);
  return stroke(`M${at(a)}L${at(b)}`, width, opacity, color) + stroke(`M${at(mix(a, b, 0.7))}L${at(over)}`, width * 0.45, opacity * 0.8, color);
};

interface Form {
  points: readonly P[];
  tension?: number;
  /** 0 = none; otherwise the gap between hatch lines. */
  hatch?: number;
}

/** One sheet of drawing: collects forms and numbers their hatch clips. */
function sheet(prefix: string) {
  let clips = 0;
  return function form({ points, tension = 0.9, hatch = 0 }: Form): string {
    const d = curve(points, tension);
    let out =
      `<path d="${d}" fill="${INK}" transform="translate(1.9 1.3)"/>` +
      `<path d="${d}" fill="${PAPER_TOKEN}" stroke="${INK}" stroke-width="1.7" stroke-linejoin="round"/>` +
      `<path d="${d}" fill="none" stroke="${INK}" stroke-width="0.8" opacity="0.45" transform="translate(-1.7 0.9)"/>`;
    if (hatch > 0) {
      const xs = points.map((p) => p[0]);
      const ys = points.map((p) => p[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const from = x0 + (x1 - x0) * 0.52;
      let lines = '';
      for (let y = y0; y < y1 + (x1 - from); y += hatch) lines += `M${n(from)} ${n(y)}L${n(x1 + 3)} ${n(y - (x1 + 3 - from))}`;
      const id = `${prefix}${clips++}`;
      out += `<clipPath id="${id}"><path d="${d}"/></clipPath><g clip-path="url(#${id})">${stroke(lines, 0.9, 0.6)}</g>`;
    }
    return out;
  };
}

/** The outline of a limb running through the joints, `widths` across. */
function limb(joints: readonly P[], widths: readonly number[]): P[] {
  const left: P[] = [];
  const right: P[] = [];
  joints.forEach((p, i) => {
    const a = joints[Math.max(0, i - 1)]!;
    const b = joints[Math.min(joints.length - 1, i + 1)]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / len;
    const ny = (b[0] - a[0]) / len;
    const half = widths[i]! / 2;
    left.push(add(p, nx * half, ny * half));
    right.push(add(p, -nx * half, -ny * half));
  });
  return [...left, ...right.reverse()];
}

interface Pose {
  head: P;
  tilt: number;
  chest: P;
  hip: P;
  /** Shoulders sink and round forward. */
  slump: number;
  /** Elbow and hand; `back` is the far arm. */
  back: readonly [P, P];
  front: readonly [P, P];
  /** Knee and ankle. */
  legBack: readonly [P, P];
  legFront: readonly [P, P];
}

const shoulders = (p: Pose): [P, P] => [add(p.chest, -20 + p.slump * 5, 8 + p.slump * 5), add(p.chest, 20 + p.slump, 8 + p.slump * 4)];

type Form_ = ReturnType<typeof sheet>;

const hand = (form: Form_, elbow: P, wrist: P): string => form({ points: limb([wrist, mix(elbow, wrist, 1.14), mix(elbow, wrist, 1.27)], [5.5, 7.5, 3]) });

function arm(form: Form_, shoulder: P, [elbow, wrist]: readonly [P, P], hatch: number): string {
  return form({ points: limb([shoulder, mix(shoulder, elbow, 0.5), elbow, mix(elbow, wrist, 0.5), wrist], [13, 11, 9.5, 8, 5.5]), hatch }) + hand(form, elbow, wrist);
}

function leg(form: Form_, hip: P, [knee, ankle]: readonly [P, P], width: number, hatch: number): string {
  const shoe: P[] = [add(ankle, -5, -2), add(ankle, 4, -3), add(ankle, 16, 3), add(ankle, 16, 7), add(ankle, -6, 7)];
  return form({ points: limb([hip, mix(hip, knee, 0.5), knee, mix(knee, ankle, 0.45), ankle], [width, width * 0.84, width * 0.62, width * 0.6, 7]), hatch }) + form({ points: shoe, tension: 0.5, hatch: 2.6 });
}

type Hair = 'crop' | 'bun' | 'slick' | 'curl';

/** A faceless head: an oval, its construction lines and the hair. */
function head(form: Form_, { head: c, tilt }: Pose, hair: Hair): string {
  const ring: P[] = [[0, -17], [10, -13], [13, -1], [9, 11], [1, 17], [-8, 12], [-13, 0], [-10, -13]].map(([x, y]) => add(c, x!, y!));
  const caps: Record<Hair, number[][]> = {
    crop: [[-12, -2], [-14, -12], [-5, -20], [7, -19], [13, -9], [4, -11], [-5, -8], [-8, 1]],
    slick: [[-12, 3], [-15, -9], [-8, -19], [5, -21], [15, -13], [11, -9], [-1, -12], [-8, -5]],
    curl: [[-13, 4], [-17, -6], [-11, -14], [-12, -21], [-3, -24], [5, -22], [15, -17], [15, -8], [6, -11], [-4, -7], [-8, 0]],
    bun: [[-11, 7], [-20, 3], [-21, -8], [-14, -9], [-10, -18], [5, -20], [13, -10], [2, -12], [-7, -6]],
  };
  const cap: P[] = caps[hair].map(([x, y]) => add(c, x!, y!));
  const guides =
    stroke(`M${at(add(c, 4, -16))}Q${at(add(c, 11, 0))} ${at(add(c, 3, 17))}`, 0.8, 0.5) +
    stroke(`M${at(add(c, -12, 1))}Q${at(add(c, 1, 5))} ${at(add(c, 13, 0))}`, 0.8, 0.4) +
    `<ellipse cx="${n(c[0] + 1)}" cy="${n(c[1] - 1)}" rx="14.5" ry="19" fill="none" stroke="${INK}" stroke-width="0.7" opacity="0.35"/>`;
  return `<g transform="rotate(${tilt} ${at(c)})">${form({ points: ring })}${guides}${form({ points: cap, hatch: 2.2 })}</g>`;
}

const neck = (form: Form_, p: Pose): string => form({ points: limb([add(p.chest, 0, 4), mix(p.chest, p.head, 0.62)], [9, 8]) });

/** The line of action, left on the sheet as construction. */
const action = (p: Pose): string => stroke(`M${at(add(p.legBack[1], 3, 12))}Q${at(add(p.hip, -6, 4))} ${at(p.chest)}T${at(add(p.head, 3, -30))}`, 0.8, 0.28);

function accents(mood: Mood, p: Pose): string {
  if (mood === 'neutral') return '';
  const c = ACCENT[mood];
  const h = p.head;
  if (mood === 'happy') {
    return (
      taper([160, 112], [175, 90], 3.2, c) +
      taper([175, 90], [180, 98], 2.4, c) +
      taper([180, 98], [192, 70], 3.2, c) +
      stroke('M184 72L193 68L195 78', 2.8, 1, c) +
      taper(add(h, -22, -14), add(h, -32, -25), 2.6, c) +
      taper(add(h, -4, -25), add(h, -5, -36), 2.6, c) +
      taper(add(h, 16, -20), add(h, 24, -29), 2.6, c) +
      taper([30, 108], [30, 88], 2.2, c) +
      taper([41, 112], [41, 98], 1.8, c)
    );
  }
  if (mood === 'worried') {
    return (
      taper(add(h, 22, -18), add(h, 33, -24), 2.6, c) +
      taper(add(h, 25, -5), add(h, 39, -6), 2.6, c) +
      taper(add(h, 22, 8), add(h, 33, 13), 2.2, c) +
      stroke(`M${at(add(h, -22, -22))}l5 -6l5 6l5 -6l5 6l5 -6`, 2, 1, c) +
      stroke(`M${at(add(h, -27, -4))}q-5 5 0 10q5 5 0 10`, 1.8, 0.9, c) +
      stroke(`M${at(add(h, -36, 0))}q-4 4 0 8q4 4 0 8`, 1.4, 0.7, c)
    );
  }
  return (
    taper([160, 112], [177, 128], 3.2, c) +
    taper([177, 128], [180, 118], 2.4, c) +
    taper([180, 118], [192, 152], 3.2, c) +
    stroke('M183 151L193 155L197 145', 2.8, 1, c) +
    taper(add(h, -14, -36), add(h, -14, -24), 2.2, c) +
    taper(add(h, -2, -41), add(h, -2, -26), 2.2, c) +
    taper(add(h, 10, -36), add(h, 10, -24), 2.2, c) +
    stroke('M44 258L66 252M58 260L88 252M128 260L150 252M142 261L160 255', 1.3, 0.5)
  );
}

/* ------------------------------------------------------------- the figures */

const STANCE = { legBack: [[91, 195], [87, 243]], legFront: [[110, 195], [114, 243]] } as const;
const BENT = { legBack: [[97, 195], [88, 243]], legFront: [[117, 195], [114, 243]] } as const;
const WALK = { legBack: [[82, 192], [66, 237]], legFront: [[116, 193], [124, 243]] } as const;
const TRUDGE = { legBack: [[92, 196], [78, 242]], legFront: [[116, 197], [114, 243]] } as const;

const UPRIGHT = { head: [101, 38], tilt: 3, chest: [100, 62], hip: [100, 140], slump: 0 } as const;
const LIFTED = { head: [95, 35], tilt: -13, chest: [98, 60], hip: [101, 138], slump: -0.6 } as const;
const TENSE = { head: [120, 50], tilt: 17, chest: [110, 70], hip: [97, 142], slump: 0.6 } as const;
const BOWED = { head: [125, 78], tilt: 40, chest: [110, 86], hip: [94, 148], slump: 1.7 } as const;

const HANGING = { back: [[93, 130], [92, 164]], front: [[132, 132], [134, 168]] } as const;

const POSES: Record<'investor' | 'saver' | 'founder' | 'sam', Record<Mood, Pose>> = {
  investor: {
    neutral: { ...UPRIGHT, ...STANCE, back: [[73, 103], [70, 134]], front: [[130, 106], [124, 117]] },
    happy: { ...LIFTED, ...STANCE, back: [[68, 99], [58, 126]], front: [[137, 60], [150, 29]] },
    worried: { ...TENSE, ...BENT, back: [[92, 119], [124, 113]], front: [[139, 110], [127, 77]] },
    sad: { ...BOWED, ...BENT, ...HANGING },
  },
  saver: {
    neutral: { ...UPRIGHT, ...WALK, back: [[74, 103], [70, 133]], front: [[128, 104], [143, 116]] },
    happy: { ...LIFTED, ...STANCE, back: [[62, 52], [52, 24]], front: [[138, 52], [150, 24]] },
    worried: { ...TENSE, ...TRUDGE, back: [[96, 116], [127, 105]], front: [[148, 86], [138, 48]] },
    sad: { ...BOWED, ...TRUDGE, ...HANGING },
  },
  founder: {
    neutral: { ...UPRIGHT, ...STANCE, back: [[71, 101], [76, 133]], front: [[135, 100], [161, 94]] },
    happy: { ...LIFTED, ...STANCE, back: [[66, 96], [86, 124]], front: [[141, 66], [166, 40]] },
    worried: { ...TENSE, ...BENT, back: [[90, 117], [123, 111]], front: [[137, 112], [128, 77]] },
    sad: { ...BOWED, ...BENT, ...HANGING },
  },
  // Sam: an everyday figure with empty hands, so the story props belong to the others.
  sam: {
    neutral: { ...UPRIGHT, ...STANCE, back: [[76, 104], [82, 136]], front: [[126, 104], [120, 136]] },
    happy: { ...LIFTED, ...STANCE, back: [[64, 70], [54, 40]], front: [[138, 100], [158, 82]] },
    worried: { ...TENSE, ...BENT, back: [[94, 118], [118, 98]], front: [[140, 112], [124, 84]] },
    sad: { ...BOWED, ...BENT, ...HANGING },
  },
};

/* props */

function briefcase(form: Form_, [x, y]: P, tip = 0): string {
  const box: P[] = [[x - 17, y + 10], [x + 17, y + 10], [x + 17, y + 34], [x - 17, y + 34]];
  return `<g transform="rotate(${tip} ${n(x)} ${n(y + 22)})">${stroke(`M${n(x - 7)} ${n(y + 10)}v-7h14v7`, 2.4)}${form({ points: box, tension: 0.25, hatch: 3.4 })}${stroke(`M${n(x - 17)} ${n(y + 19)}h34`, 1.1)}</g>`;
}

function chartSheet(form: Form_, [x, y]: P, mood: Mood, tip: number): string {
  const paper: P[] = [[x - 17, y - 23], [x + 19, y - 23], [x + 19, y + 3], [x - 17, y + 3]];
  const trace: Record<Mood, string> = {
    neutral: 'l7 -3 l7 2 l7 -3 l7 1',
    happy: 'l7 -5 l7 2 l7 -8 l7 -4',
    worried: 'l7 -8 l7 9 l7 -7 l7 8',
    sad: 'l7 4 l7 -2 l7 8 l7 4',
  };
  const start: Record<Mood, number> = { neutral: -9, happy: -3, worried: -9, sad: -17 };
  return `<g transform="rotate(${tip} ${n(x)} ${n(y)})">${form({ points: paper, tension: 0.15 })}${stroke(`M${n(x - 13)} ${n(y - 19)}V${n(y - 1)}H${n(x + 16)}`, 0.9, 0.6)}${stroke(`M${n(x - 12)} ${n(y + start[mood])}${trace[mood]}`, 2, 1, mood === 'neutral' ? INK : ACCENT[mood])}</g>`;
}

function tote(form: Form_, shoulder: P, [x, y]: P): string {
  const bag: P[] = [[x - 11, y], [x + 11, y - 2], [x + 15, y + 28], [x - 15, y + 29]];
  return stroke(`M${at(shoulder)}L${n(x - 8)} ${n(y)}M${at(add(shoulder, 5, 1))}L${n(x + 8)} ${n(y - 2)}`, 1.8) + form({ points: bag, tension: 0.3, hatch: 4 });
}

const cup = (form: Form_, [x, y]: P): string =>
  form({ points: [[x - 5, y - 15], [x + 7, y - 15], [x + 5, y + 1], [x - 3, y + 1]], tension: 0.2 }) + stroke(`M${n(x - 6)} ${n(y - 16)}h14`, 2.4);

/* bodies */

function torso(form: Form_, p: Pose, kind: 'suit' | 'casual' | 'tailored'): string {
  const [sl, sr] = shoulders(p);
  const hem = kind === 'casual' ? 12 : kind === 'tailored' ? 17 : 11;
  const broad = kind === 'tailored' ? 3 : 0;
  const waist = mix(p.chest, p.hip, 0.66);
  const round = p.slump > 0 ? p.slump * 5 : 0;
  const points: P[] = [
    add(p.chest, -6, 0),
    add(p.chest, 7, 0),
    add(sr, broad, -1),
    add(sr, broad - 2, 14),
    add(waist, 13, 0),
    add(p.hip, kind === 'casual' ? 19 : 16, hem),
    add(p.hip, 0, hem + (kind === 'casual' ? 3 : -2)),
    add(p.hip, kind === 'casual' ? -19 : -16, hem),
    add(waist, -13 - round, 0),
    add(sl, -broad + 2 - round, 15),
    add(sl, -broad, -1),
  ];
  const c = p.chest;
  const detail =
    kind === 'casual'
      ? stroke(`M${at(add(c, -9, 1))}Q${at(add(c, 0, 15))} ${at(add(c, 11, 1))}`, 1.5) + stroke(`M${at(add(c, -2, 9))}l-1 17M${at(add(c, 5, 9))}l2 15`, 1) + stroke(`M${at(add(p.hip, -11, -9))}Q${at(add(p.hip, 0, -15))} ${at(add(p.hip, 12, -9))}`, 1)
      : stroke(`M${at(add(c, -6, 1))}L${at(add(waist, 3, -6))}L${at(add(c, 8, 1))}`, 1.5) +
        stroke(`M${at(add(waist, 3, -6))}L${at(add(p.hip, 4, hem - 2))}`, 1.1) +
        `<path d="M${at(add(c, 1, 3))}L${at(add(c, 5, 9))}L${at(add(waist, 4, -11))}L${at(add(c, -2, 10))}L${at(add(c, -3, 3))}Z" fill="${INK}"/>` +
        (kind === 'tailored' ? stroke(`M${at(add(c, 11, 22))}h8l-2 -4l-3 3`, 1.2) : '');
  return form({ points, tension: 0.35, hatch: kind === 'casual' ? 6.5 : 4.2 }) + detail;
}

function figure(who: keyof typeof POSES, mood: Mood): string {
  const p = POSES[who][mood];
  const form = sheet(`${who[0]}${mood[0]}`);
  const [sl, sr] = shoulders(p);
  const legWidth = who === 'saver' ? 17 : 18;
  const hipBack = add(p.hip, -8, 2);
  const hipFront = add(p.hip, 8, 2);

  let behind = '';
  let carried = '';
  let ahead = '';
  if (who === 'investor') {
    if (mood === 'worried') behind = briefcase(form, [56, 212]);
    if (mood === 'sad') behind = briefcase(form, [50, 224], -16) + chartSheet(form, [164, 232], mood, 74);
    if (mood === 'neutral' || mood === 'happy') {
      carried = briefcase(form, add(p.back[1], -2, 2), mood === 'happy' ? 16 : 0);
      ahead = chartSheet(form, add(p.front[1], 6, mood === 'happy' ? -4 : -2), mood, mood === 'happy' ? 12 : -8);
    }
  } else if (who === 'saver') {
    if (mood === 'sad') behind = tote(form, [56, 212], [48, 222]);
    else carried = tote(form, add(sl, 2, 0), add(p.hip, mood === 'happy' ? -34 : -25, mood === 'happy' ? -18 : -12));
    if (mood === 'neutral') ahead = cup(form, add(p.front[1], 6, 0));
    if (mood === 'worried') behind = cup(form, [160, 249]);
  }

  return (
    action(p) +
    behind +
    arm(form, sl, p.back, 3.6) +
    leg(form, hipBack, p.legBack, legWidth, 3.8) +
    leg(form, hipFront, p.legFront, legWidth, who === 'saver' ? 7 : 5) +
    neck(form, p) +
    torso(form, p, who === 'saver' || who === 'sam' ? 'casual' : who === 'founder' ? 'tailored' : 'suit') +
    head(form, p, who === 'saver' ? 'bun' : who === 'founder' ? 'slick' : who === 'sam' ? 'curl' : 'crop') +
    carried +
    arm(form, sr, p.front, 6) +
    ahead +
    accents(mood, p)
  );
}

function file(who: keyof typeof POSES): string {
  const layers = (['neutral', 'happy', 'worried', 'sad'] as const).map((m) => `<g id="state-${m}">${figure(who, m)}</g>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 262">${layers}</svg>`;
}

/* institutions: architectural chalk buildings that share the four-state layers */

type Building = 'company' | 'bank' | 'exchange';

const BUILDING_NAMES: Record<Building, string> = { company: 'Company', bank: 'Bank', exchange: 'Exchange' };

/** Windows: lit (hatched) when things go well, dark when they do not. */
function windowAt(x: number, y: number, w: number, h: number, lit: boolean): string {
  let out = stroke(`M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z`, 1.3);
  if (lit) {
    let lines = '';
    for (let k = 1; k <= 3; k++) lines += `M${n(x)} ${n(y + (h * k) / 3 + 1)}l${n(w)} ${n(-h / 3)}`;
    out += stroke(lines, 1, 0.75);
  }
  return out;
}

const litFor = (mood: Mood, index: number): boolean => (mood === 'happy' ? true : mood === 'neutral' ? index % 3 !== 0 : mood === 'worried' ? index % 2 === 0 : false);

/** A small coloured marker top-right: green up, amber alert, red down. */
function marker(mood: Mood): string {
  if (mood === 'neutral') return '';
  const c = ACCENT[mood];
  const sym = mood === 'happy' ? 'M164 33l8 -13l8 13Z' : mood === 'sad' ? 'M164 19l8 13l8 -13Z' : 'M172 17v10M172 31v1';
  return `<circle cx="172" cy="26" r="17" fill="none" stroke="${c}" stroke-width="2.2"/>${stroke(sym, 2.6, 1, c)}`;
}

/** Hairline cracks running down the facade when the building is in trouble. */
const cracks = (mood: Mood, x: number, y: number): string => (mood === 'sad' ? stroke(`M${x} ${y}l-6 22l9 14l-7 20l8 18`, 2.2, 1, ACCENT.sad) : '');

function building(kind: Building, mood: Mood): string {
  const form = sheet(`${kind[0]}b${mood[0]}`);
  const ground = stroke('M14 250H186', 2) + stroke('M24 255H176', 0.9, 0.5);
  if (kind === 'company') {
    let wins = '';
    let i = 0;
    for (let y = 58; y <= 192; y += 22) for (const x of [79, 95, 111]) wins += windowAt(x, y, 10, 14, litFor(mood, i++));
    return (
      ground +
      stroke('M100 18V3M95 8h10', 1.6) +
      form({ points: [[82, 18], [118, 18], [118, 40], [82, 40]], tension: 0 }) +
      form({ points: [[70, 40], [130, 40], [130, 250], [70, 250]], tension: 0, hatch: 5 }) +
      wins +
      form({ points: [[48, 220], [152, 220], [152, 250], [48, 250]], tension: 0, hatch: 6 }) +
      stroke('M92 250V232h16v18', 1.5) +
      cracks(mood, 124, 62) +
      marker(mood)
    );
  }
  if (kind === 'bank') {
    let cols = '';
    for (const x of [48, 72, 96, 120, 144]) cols += form({ points: [[x, 102], [x + 13, 102], [x + 13, 212], [x, 212]], tension: 0, hatch: 4 }) + stroke(`M${x - 2} 102h17M${x - 2} 212h17`, 2);
    const vault = stroke(`M100 128m-17 0a17 17 0 1 0 34 0a17 17 0 1 0 -34 0M100 128m-8 0a8 8 0 1 0 16 0a8 8 0 1 0 -16 0`, 1.3, mood === 'sad' ? 0.4 : 0.9);
    return (
      ground +
      form({ points: [[28, 90], [100, 40], [172, 90]], tension: 0 }) +
      form({ points: [[32, 90], [168, 90], [168, 102], [32, 102]], tension: 0, hatch: 4 }) +
      cols +
      stroke('M100 52m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M100 47v10M96 49h6a3 3 0 0 1 0 5h-6', 1.4) +
      form({ points: [[26, 212], [174, 212], [174, 226], [26, 226]], tension: 0, hatch: 5 }) +
      form({ points: [[18, 226], [182, 226], [182, 242], [18, 242]], tension: 0, hatch: 6 }) +
      (mood === 'happy' ? vault : '') +
      cracks(mood, 110, 104) +
      marker(mood)
    );
  }
  let cols = '';
  for (const x of [40, 64, 88, 112, 136, 160]) cols += stroke(`M${x} 112V218`, 3.2);
  const board = stroke('M42 100l16 -6l14 5l16 -9l16 7l18 -8l18 6l16 -4', 2, 1, mood === 'neutral' ? INK : ACCENT[mood]);
  const lights = [48, 76, 104, 132, 156].map((x, k) => (litFor(mood, k) ? stroke(`M${x} 130h10`, 1.4, 0.8) : '')).join('');
  return (
    ground +
    stroke('M100 52V28l16 5l-16 5', 1.8) +
    form({ points: [[22, 106], [100, 52], [178, 106]], tension: 0 }) +
    form({ points: [[26, 106], [174, 106], [174, 118], [26, 118]], tension: 0, hatch: 4 }) +
    cols +
    form({ points: [[78, 218], [122, 218], [122, 150], [100, 130], [78, 150]], tension: 0.1, hatch: 5 }) +
    board +
    lights +
    form({ points: [[18, 218], [182, 218], [182, 232], [18, 232]], tension: 0, hatch: 5 }) +
    form({ points: [[10, 232], [190, 232], [190, 248], [10, 248]], tension: 0, hatch: 6 }) +
    cracks(mood, 56, 120) +
    marker(mood)
  );
}

function buildingFile(kind: Building): string {
  const layers = (['neutral', 'happy', 'worried', 'sad'] as const).map((m) => `<g id="state-${m}">${building(kind, m)}</g>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 262">${layers}</svg>`;
}

export const FIGURE_CHARACTERS: readonly CustomIconDef[] = [
  { id: 'builtin-investor', name: 'Investor', dataUrl: svgToDataUrl(file('investor')) },
  { id: 'builtin-saver', name: 'Saver', dataUrl: svgToDataUrl(file('saver')) },
  { id: 'builtin-founder', name: 'Founder', dataUrl: svgToDataUrl(file('founder')) },
  { id: 'builtin-sam', name: 'Sam', dataUrl: svgToDataUrl(file('sam')) },
  ...(Object.keys(BUILDING_NAMES) as Building[]).map((kind) => ({ id: `builtin-${kind}`, name: BUILDING_NAMES[kind], dataUrl: svgToDataUrl(buildingFile(kind)) })),
];

export const isFigure = (id: string): boolean => FIGURE_CHARACTERS.some((c) => c.id === id);
