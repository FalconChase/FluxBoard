import type { Mood } from '../core/nodes/mood';
import type { CustomIconDef } from './customIconLibrary';
import { PAPER_TOKEN, svgToDataUrl } from './reactiveSvg';

/**
 * Company, Bank and Exchange buildings in a drafting-sketch hand, as ordinary
 * multi-state SVG files. Every form gets a heavier contour on its shadow side,
 * a loose second pencil line and some hatching. Ink is `currentColor` and the
 * fill is PAPER_TOKEN, so the canvas can turn a drawing into chalk on a dark
 * board.
 */

type P = readonly [number, number];

const INK = 'currentColor';
const ACCENT: Record<Exclude<Mood, 'neutral'>, string> = { happy: '#16a34a', worried: '#d97706', sad: '#dc2626' };

const n = (v: number): string => String(Math.round(v * 10) / 10);
const at = ([x, y]: P): string => `${n(x)} ${n(y)}`;
const add = (a: P, x: number, y: number): P => [a[0] + x, a[1] + y];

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
      stroke('M100 18V2', 1.8) +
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

export const BUILDING_CHARACTERS: readonly CustomIconDef[] = (Object.keys(BUILDING_NAMES) as Building[]).map((kind) => ({ id: `builtin-${kind}`, name: BUILDING_NAMES[kind], dataUrl: svgToDataUrl(buildingFile(kind)) }));

export const isBuilding = (id: string): boolean => BUILDING_CHARACTERS.some((c) => c.id === id);
