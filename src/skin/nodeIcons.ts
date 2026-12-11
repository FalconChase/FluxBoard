/**
 * Per-NodeKind icon glyphs (design doc §4.5 — "Node icon" is Skin-
 * owned, a cosmetic view of logic state, nothing more). Drawn as
 * simple vector paths rather than an image/sprite so there's no asset
 * pipeline dependency yet — swapping to real Kenney.nl art (design
 * doc §8) later is a one-file change: only this registry's drawFn
 * per kind needs to change, nothing that calls it.
 *
 * Every icon is drawn centered at (cx, cy) sized relative to `size`
 * (roughly the node's own radius) and filled white, so it reads
 * against any of the per-kind body colors in nodeSkin.ts.
 */

import { roundRectPath } from './canvasUtil';

export type IconDrawFn = (ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) => void;

/** Source — a right-pointing "emit" triangle. */
const source: IconDrawFn = (ctx, cx, cy, size) => {
  const s = size * 0.55;
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.5, cy - s * 0.62);
  ctx.lineTo(cx - s * 0.5, cy + s * 0.62);
  ctx.lineTo(cx + s * 0.62, cy);
  ctx.closePath();
  ctx.fill();
};

/** Sink — a downward funnel: everything that enters is consumed. */
const sink: IconDrawFn = (ctx, cx, cy, size) => {
  const s = size * 0.58;
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.62, cy - s * 0.5);
  ctx.lineTo(cx + s * 0.62, cy - s * 0.5);
  ctx.lineTo(cx, cy + s * 0.55);
  ctx.closePath();
  ctx.fill();
};

/** Distributor — one line splitting into two: routes onward. */
const distributor: IconDrawFn = (ctx, cx, cy, size) => {
  const s = size * 0.55;
  ctx.lineWidth = Math.max(1.5, size * 0.14);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.75, cy);
  ctx.lineTo(cx - s * 0.05, cy);
  ctx.lineTo(cx + s * 0.7, cy - s * 0.6);
  ctx.moveTo(cx - s * 0.05, cy);
  ctx.lineTo(cx + s * 0.7, cy + s * 0.6);
  ctx.stroke();
};

/** Merger — the mirror of the distributor icon: two lines converging
 * into one, instead of one splitting into two ("the opposite of
 * distributor," Falcon 2026-09-03). */
const merger: IconDrawFn = (ctx, cx, cy, size) => {
  const s = size * 0.55;
  ctx.lineWidth = Math.max(1.5, size * 0.14);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.7, cy - s * 0.6);
  ctx.lineTo(cx + s * 0.05, cy);
  ctx.moveTo(cx - s * 0.7, cy + s * 0.6);
  ctx.lineTo(cx + s * 0.05, cy);
  ctx.lineTo(cx + s * 0.75, cy);
  ctx.stroke();
};

/** Sorter — a funnel narrowing to a stem, like a filter. */
const sorter: IconDrawFn = (ctx, cx, cy, size) => {
  const s = size * 0.58;
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.62, cy - s * 0.55);
  ctx.lineTo(cx + s * 0.62, cy - s * 0.55);
  ctx.lineTo(cx + s * 0.2, cy + s * 0.12);
  ctx.lineTo(cx + s * 0.2, cy + s * 0.55);
  ctx.lineTo(cx - s * 0.2, cy + s * 0.55);
  ctx.lineTo(cx - s * 0.2, cy + s * 0.12);
  ctx.closePath();
  ctx.fill();
};

/** Mixer — two overlapping rings: combining inputs into one output. */
const mixer: IconDrawFn = (ctx, cx, cy, size) => {
  const r = size * 0.34;
  ctx.lineWidth = Math.max(1.5, size * 0.12);
  ctx.beginPath();
  ctx.arc(cx - r * 0.55, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx + r * 0.55, cy, r, 0, Math.PI * 2);
  ctx.stroke();
};

/** Buffer/overflow — three stacked bars: a queue/tray. */
const buffer: IconDrawFn = (ctx, cx, cy, size) => {
  const w = size * 0.95;
  const h = size * 0.16;
  const gap = size * 0.24;
  for (let i = -1; i <= 1; i++) {
    roundRectPath(ctx, cx - w / 2, cy + i * gap - h / 2, w, h, h * 0.35);
    ctx.fill();
  }
};

/** Gate (design doc §4.8) — a classic pipe-valve "bowtie": two
 * triangles pointing at each other, meeting at the center. Reads as a
 * valve regardless of which of its 2 physical/signal ports face which
 * direction (a Gate's in/out role comes from wiring, not config). */
const gate: IconDrawFn = (ctx, cx, cy, size) => {
  const s = size * 0.55;
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.75, cy - s * 0.5);
  ctx.lineTo(cx, cy);
  ctx.lineTo(cx - s * 0.75, cy + s * 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx + s * 0.75, cy - s * 0.5);
  ctx.lineTo(cx, cy);
  ctx.lineTo(cx + s * 0.75, cy + s * 0.5);
  ctx.closePath();
  ctx.fill();
};

/** Sensor (design doc §4.8 — "like a neuron"): a small dot with two
 * radiating pulse arcs, the familiar radar/signal-strength glyph. */
const sensor: IconDrawFn = (ctx, cx, cy, size) => {
  const dotY = cy + size * 0.25;
  const r = size * 0.16;
  ctx.beginPath();
  ctx.arc(cx, dotY, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.lineWidth = Math.max(1.5, size * 0.12);
  ctx.lineCap = 'round';
  for (let i = 1; i <= 2; i++) {
    ctx.beginPath();
    ctx.arc(cx, dotY, r + i * size * 0.22, -Math.PI * 0.85, -Math.PI * 0.15);
    ctx.stroke();
  }
};

/** Counter (2026-09-10) — classic tally marks: four vertical strokes
 * plus a diagonal fifth crossing them, the universal "counting what
 * passes by" glyph, distinct from buffer's static stacked-bars "tray"
 * read. */
const counter: IconDrawFn = (ctx, cx, cy, size) => {
  const s = size * 0.5;
  ctx.lineWidth = Math.max(1.5, size * 0.12);
  ctx.lineCap = 'round';
  const gap = s * 0.42;
  const startX = cx - gap * 1.5;
  for (let i = 0; i < 4; i++) {
    const x = startX + i * gap;
    ctx.beginPath();
    ctx.moveTo(x, cy - s * 0.62);
    ctx.lineTo(x, cy + s * 0.62);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(startX - gap * 0.35, cy + s * 0.5);
  ctx.lineTo(startX + gap * 3.35, cy - s * 0.5);
  ctx.stroke();
};

/** Command (2026-09-10 follow-up) — the classic power-button glyph: a
 * mostly-closed circle with a gap at the top, and a vertical stroke
 * passing through that gap. Reads as "on/off switch" at a glance,
 * distinct from Sensor's radar-pulse read (Command ACTS, Sensor only
 * senses — Falcon: "sensor node only senses and triggers signal[,]
 * the command node is the one has command on it"). */
const command: IconDrawFn = (ctx, cx, cy, size) => {
  const r = size * 0.42;
  ctx.lineWidth = Math.max(1.5, size * 0.14);
  ctx.lineCap = 'round';
  ctx.beginPath();
  // Circle with a gap at the top (roughly -110°..-70° left open).
  ctx.arc(cx, cy, r, -Math.PI * 0.39, Math.PI * 1.39);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx, cy - r * 1.15);
  ctx.lineTo(cx, cy - r * 0.15);
  ctx.stroke();
};

/** Transform (2026-09-10 — "now i want to introduce the transform
 * node"): a stroked square becoming a filled circle, joined by a short
 * arrow — reads literally as "this shape becomes that shape," distinct
 * from Distributor/Merger's routing-line glyphs above (those are about
 * WHERE an item goes; this is about WHAT it becomes). */
const transform: IconDrawFn = (ctx, cx, cy, size) => {
  const s = size * 0.5;
  const leftX = cx - s * 1.05;
  const rightX = cx + s * 1.05;
  const half = s * 0.42;
  ctx.lineWidth = Math.max(1.5, size * 0.12);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Left: the input shape, outline only (a plain square -- "what
  // arrives").
  ctx.strokeRect(leftX - half, cy - half, half * 2, half * 2);
  // Right: the output shape, filled (a circle -- "what it becomes"),
  // the same fill-vs-outline contrast Sink's solid triangle already
  // uses against Distributor's stroked lines.
  ctx.beginPath();
  ctx.arc(rightX, cy, s * 0.46, 0, Math.PI * 2);
  ctx.fill();
  // A short arrow between the two, reading literally as "becomes."
  const arrowStartX = leftX + half + s * 0.12;
  const arrowEndX = rightX - s * 0.46 - s * 0.12;
  ctx.beginPath();
  ctx.moveTo(arrowStartX, cy);
  ctx.lineTo(arrowEndX, cy);
  ctx.moveTo(arrowEndX - s * 0.22, cy - s * 0.18);
  ctx.lineTo(arrowEndX, cy);
  ctx.lineTo(arrowEndX - s * 0.22, cy + s * 0.18);
  ctx.stroke();
};

/** Time (design doc trigger-system finalization, 2026-09-11) — a
 * classic clock face: a stroked circle with two hands (short/hour,
 * long/minute) reading a few minutes past the hour, the universal
 * "clock/timer" glyph. Distinct from Counter's tally-mark read
 * (Counter counts discrete arrivals; Time reads continuous elapsed
 * seconds) and from Command's power-button read (Time is watchable,
 * never actuating on its own). */
const time: IconDrawFn = (ctx, cx, cy, size) => {
  const r = size * 0.46;
  ctx.lineWidth = Math.max(1.5, size * 0.12);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  // Hour hand: short, pointing up-right.
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + r * 0.42, cy - r * 0.32);
  ctx.stroke();
  // Minute hand: long, pointing straight up.
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx, cy - r * 0.68);
  ctx.stroke();
};

/** Operation (build prompt "Operation Node," 2026-09-17) — two input
 * lines converging (same "merge" read as Merger's icon) into a small
 * diamond "ALU" body carrying a minus glyph (the default operation,
 * Subtract) with one output line continuing on — reads as "two values
 * combine into one computed value," distinct from Merger's plain
 * convergence (no processing implied) and from Mixer's overlapping
 * rings (a recipe, not arithmetic). */
const operation: IconDrawFn = (ctx, cx, cy, size) => {
  const s = size * 0.55;
  ctx.lineWidth = Math.max(1.5, size * 0.13);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Input A / Input B converging toward the diamond body.
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.78, cy - s * 0.55);
  ctx.lineTo(cx - s * 0.18, cy - s * 0.12);
  ctx.moveTo(cx - s * 0.78, cy + s * 0.55);
  ctx.lineTo(cx - s * 0.18, cy + s * 0.12);
  ctx.stroke();
  // Diamond "ALU" body at the merge point.
  ctx.beginPath();
  ctx.moveTo(cx, cy - s * 0.42);
  ctx.lineTo(cx + s * 0.32, cy);
  ctx.lineTo(cx, cy + s * 0.42);
  ctx.lineTo(cx - s * 0.32, cy);
  ctx.closePath();
  ctx.stroke();
  // Minus glyph inside (default operation: Subtract).
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.14, cy);
  ctx.lineTo(cx + s * 0.14, cy);
  ctx.stroke();
  // Output line onward.
  ctx.beginPath();
  ctx.moveTo(cx + s * 0.32, cy);
  ctx.lineTo(cx + s * 0.8, cy);
  ctx.stroke();
};

/** Salary (Economics, 2026-10-24) — a US dollar sign (default currency
 * glyph): an S-curve with one vertical bar through it. */
const salary: IconDrawFn = (ctx, cx, cy, size) => {
  const s = size * 0.5;
  ctx.lineWidth = Math.max(1.5, size * 0.13);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx + s * 0.55, cy - s * 0.55);
  ctx.bezierCurveTo(cx + s * 0.4, cy - s * 0.95, cx - s * 0.6, cy - s * 1.0, cx - s * 0.6, cy - s * 0.4);
  ctx.bezierCurveTo(cx - s * 0.6, cy + s * 0.1, cx + s * 0.6, cy - s * 0.05, cx + s * 0.6, cy + s * 0.45);
  ctx.bezierCurveTo(cx + s * 0.6, cy + s * 1.0, cx - s * 0.4, cy + s * 0.95, cx - s * 0.55, cy + s * 0.55);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx, cy - s * 1.2);
  ctx.lineTo(cx, cy + s * 1.2);
  ctx.stroke();
};

/** Allocator (Economics, 2026-10-24) — one line in splitting into
 * three, the "share it out" read. */
const allocator: IconDrawFn = (ctx, cx, cy, size) => {
  const s = size * 0.5;
  ctx.lineWidth = Math.max(1.5, size * 0.13);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - s, cy);
  ctx.lineTo(cx - s * 0.1, cy);
  ctx.moveTo(cx - s * 0.1, cy);
  ctx.lineTo(cx + s, cy - s * 0.75);
  ctx.moveTo(cx - s * 0.1, cy);
  ctx.lineTo(cx + s, cy);
  ctx.moveTo(cx - s * 0.1, cy);
  ctx.lineTo(cx + s, cy + s * 0.75);
  ctx.stroke();
};

/** Account (Economics, 2026-10-24) — a vault/box with a coin slot
 * line and a dial. */
const account: IconDrawFn = (ctx, cx, cy, size) => {
  const s = size * 0.5;
  ctx.lineWidth = Math.max(1.5, size * 0.13);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.rect(cx - s, cy - s * 0.8, s * 2, s * 1.6);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - s, cy - s * 0.3);
  ctx.lineTo(cx + s, cy - s * 0.3);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy + s * 0.3, s * 0.3, 0, Math.PI * 2);
  ctx.stroke();
};

/** Price (Economics, 2026-10-24) — goods and services: a package box
 * (goods) with a price tag hanging off its corner (the price). */
const priceIcon: IconDrawFn = (ctx, cx, cy, size) => {
  const s = size * 0.5;
  ctx.lineWidth = Math.max(1.5, size * 0.12);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // box
  ctx.beginPath();
  ctx.rect(cx - s, cy - s * 0.55, s * 1.5, s * 1.4);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - s, cy - s * 0.1);
  ctx.lineTo(cx + s * 0.5, cy - s * 0.1);
  ctx.moveTo(cx - s * 0.25, cy - s * 0.55);
  ctx.lineTo(cx - s * 0.25, cy - s * 0.1);
  ctx.stroke();
  // tag
  ctx.beginPath();
  ctx.moveTo(cx + s * 0.2, cy - s * 0.2);
  ctx.lineTo(cx + s * 0.75, cy - s * 0.95);
  ctx.lineTo(cx + s * 1.05, cy - s * 0.95);
  ctx.lineTo(cx + s * 1.05, cy - s * 0.35);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx + s * 0.88, cy - s * 0.78, s * 0.07, 0, Math.PI * 2);
  ctx.fill();
};

/** Deductive (Economics, 2026-10-24) — a source bar pouring into
 * two steps, the last one "overflowing". */
const deductiveIcon: IconDrawFn = (ctx, cx, cy, size) => {
  const s = size * 0.5;
  ctx.lineWidth = Math.max(1.5, size * 0.13);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - s, cy - s * 0.8);
  ctx.lineTo(cx - s * 0.1, cy - s * 0.8);
  ctx.lineTo(cx - s * 0.1, cy - s * 0.1);
  ctx.lineTo(cx + s * 0.55, cy - s * 0.1);
  ctx.lineTo(cx + s * 0.55, cy + s * 0.6);
  ctx.lineTo(cx + s, cy + s * 0.6);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - s, cy + s * 0.9);
  ctx.lineTo(cx + s, cy + s * 0.9);
  ctx.stroke();
};

/** Yield (Economics, 2026-10-24) — a rising line with an arrowhead. */
const yieldIcon: IconDrawFn = (ctx, cx, cy, size) => {
  const s = size * 0.5;
  ctx.lineWidth = Math.max(1.5, size * 0.13);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - s, cy + s * 0.7);
  ctx.lineTo(cx - s * 0.2, cy);
  ctx.lineTo(cx + s * 0.2, cy + s * 0.35);
  ctx.lineTo(cx + s, cy - s * 0.7);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx + s * 0.35, cy - s * 0.7);
  ctx.lineTo(cx + s, cy - s * 0.7);
  ctx.lineTo(cx + s, cy - s * 0.05);
  ctx.stroke();
};

/** Debt (Economics, 2026-10-28) -- a coin with a downward arrow. */
const debtIcon: IconDrawFn = (ctx, cx, cy, size) => {
  const s = size * 0.5;
  ctx.lineWidth = Math.max(1.5, size * 0.12);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.arc(cx - s * 0.2, cy - s * 0.2, s * 0.62, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx + s * 0.55, cy + s * 0.05);
  ctx.lineTo(cx + s * 0.55, cy + s * 0.85);
  ctx.moveTo(cx + s * 0.2, cy + s * 0.5);
  ctx.lineTo(cx + s * 0.55, cy + s * 0.85);
  ctx.lineTo(cx + s * 0.9, cy + s * 0.5);
  ctx.stroke();
};

const agentIcon: IconDrawFn = (ctx, cx, cy, size) => {
  const s = size * 0.5;
  ctx.beginPath();
  ctx.arc(cx, cy - s * 0.38, s * 0.34, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy + s * 0.72, s * 0.66, Math.PI, Math.PI * 2);
  ctx.closePath();
  ctx.fill();
};

/** Three candlesticks. */
const orderBookIcon: IconDrawFn = (ctx, cx, cy, size) => {
  const s = size * 0.5;
  ctx.lineWidth = Math.max(1, size * 0.07);
  for (const [dx, top, bottom] of [
    [-0.55, -0.1, 0.6],
    [0, -0.55, 0.25],
    [0.55, -0.75, -0.05],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * s, cy + (top - 0.18) * s);
    ctx.lineTo(cx + dx * s, cy + (bottom + 0.18) * s);
    ctx.stroke();
    ctx.fillRect(cx + (dx - 0.16) * s, cy + top * s, 0.32 * s, (bottom - top) * s);
  }
};

/** Three seats feeding one line. */
const deskIcon: IconDrawFn = (ctx, cx, cy, size) => {
  const s = size * 0.5;
  ctx.lineWidth = Math.max(1, size * 0.08);
  ctx.beginPath();
  for (const dx of [-0.65, 0, 0.65]) {
    ctx.moveTo(cx + dx * s, cy - 0.45 * s);
    ctx.lineTo(cx, cy + 0.2 * s);
  }
  ctx.moveTo(cx, cy + 0.2 * s);
  ctx.lineTo(cx, cy + 0.75 * s);
  ctx.stroke();
  for (const dx of [-0.65, 0, 0.65]) {
    ctx.beginPath();
    ctx.arc(cx + dx * s, cy - 0.55 * s, 0.2 * s, 0, Math.PI * 2);
    ctx.fill();
  }
};

/** A rising line under a dashed goal. */
const progressIcon: IconDrawFn = (ctx, cx, cy, size) => {
  const s = size * 0.55;
  ctx.lineWidth = Math.max(1.5, size * 0.12);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.75, cy + s * 0.6);
  ctx.lineTo(cx - s * 0.25, cy + s * 0.1);
  ctx.lineTo(cx + s * 0.15, cy + s * 0.35);
  ctx.lineTo(cx + s * 0.75, cy - s * 0.3);
  ctx.stroke();
  ctx.lineWidth = Math.max(1, size * 0.07);
  ctx.setLineDash([size * 0.12, size * 0.14]);
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.75, cy - s * 0.65);
  ctx.lineTo(cx + s * 0.75, cy - s * 0.65);
  ctx.stroke();
  ctx.setLineDash([]);
};

/** Chamber node: a window with a counter under it. */
const stationIcon: IconDrawFn = (ctx, cx, cy, size) => {
  const s = size * 0.5;
  ctx.lineWidth = Math.max(1.5, size * 0.12);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.rect(cx - s * 0.6, cy - s * 0.8, s * 1.2, s * 1.05);
  ctx.moveTo(cx - s * 0.9, cy + s * 0.55);
  ctx.lineTo(cx + s * 0.9, cy + s * 0.55);
  ctx.moveTo(cx - s * 0.65, cy + s * 0.55);
  ctx.lineTo(cx - s * 0.65, cy + s * 0.9);
  ctx.moveTo(cx + s * 0.65, cy + s * 0.55);
  ctx.lineTo(cx + s * 0.65, cy + s * 0.9);
  ctx.stroke();
};

/** Currency Exchange: two arrows swapping places. */
const fxIcon: IconDrawFn = (ctx, cx, cy, size) => {
  const s = size * 0.5;
  ctx.lineWidth = Math.max(1.5, size * 0.13);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.85, cy - s * 0.4);
  ctx.lineTo(cx + s * 0.8, cy - s * 0.4);
  ctx.moveTo(cx + s * 0.4, cy - s * 0.8);
  ctx.lineTo(cx + s * 0.8, cy - s * 0.4);
  ctx.lineTo(cx + s * 0.4, cy);
  ctx.moveTo(cx + s * 0.85, cy + s * 0.4);
  ctx.lineTo(cx - s * 0.8, cy + s * 0.4);
  ctx.moveTo(cx - s * 0.4, cy);
  ctx.lineTo(cx - s * 0.8, cy + s * 0.4);
  ctx.lineTo(cx - s * 0.4, cy + s * 0.8);
  ctx.stroke();
};

export const nodeIcons = {
  source,
  sink,
  distributor,
  merger,
  sorter,
  mixer,
  buffer,
  gate,
  sensor,
  counter,
  command,
  transform,
  time,
  operation,
  salary,
  allocator,
  account,
  yield: yieldIcon,
  price: priceIcon,
  deductive: deductiveIcon,
  debt: debtIcon,
  agent: agentIcon,
  desk: deskIcon,
  orderbook: orderBookIcon,
  progress: progressIcon,
  fx: fxIcon,
  station: stationIcon,
} as const;
