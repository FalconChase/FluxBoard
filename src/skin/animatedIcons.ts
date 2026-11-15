/**
 * Animated icons (Falcon, 2026-11-15: "machine pack animated icons like
 * factory or industry"). An animated icon is a normal icon glyph whose
 * draw function also reads a tiny animation context -- the clock and
 * which clip (idle / working / blocked) to show -- so it plugs into the
 * existing icon slots (node icon override, annotations, icon library)
 * without changing their draw-function signature.
 *
 * Skin-owned and purely cosmetic: nothing here touches the logic layer.
 * Time comes from the caller (FluxCanvas's sim-driven clock), never from
 * `performance.now()`, so a paused sim freezes the animation and video
 * export renders the same frames every run.
 *
 * `phaseMs` is "how long this icon has been running": it advances while
 * the machine is working and holds still while idle, so a machine stops
 * exactly where it was instead of snapping to a rest pose. `timeMs` is
 * the plain clock, used only for the blocked-state shudder.
 */

import { roundRectPath } from './canvasUtil';

export type IconClip = 'idle' | 'working' | 'blocked';

export interface IconAnimContext {
  timeMs: number;
  phaseMs: number;
  clip: IconClip;
}

/** What static previews (icon library, ribbon) show: a mid-motion pose
 * rather than the degenerate phase-0 pose, so the icon reads clearly. */
const PREVIEW_CONTEXT: IconAnimContext = { timeMs: 0, phaseMs: 350, clip: 'idle' };

let current: IconAnimContext = PREVIEW_CONTEXT;

/** Set by the renderer right before drawing an animated icon. */
export function setIconAnimContext(ctx: IconAnimContext): void {
  current = ctx;
}

/** Back to the static preview pose -- call after drawing so the next
 * plain draw (icon library thumbnails etc.) isn't affected. */
export function resetIconAnimContext(): void {
  current = PREVIEW_CONTEXT;
}

export function getIconAnimContext(): IconAnimContext {
  return current;
}

export type AnimatedIconDrawFn = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  anim: IconAnimContext,
) => void;

/** Small sideways shake used by the "blocked" clip: the machine
 * strains against something. Deterministic in `timeMs`. */
function shudder(anim: IconAnimContext, amount: number): number {
  return anim.clip === 'blocked' ? Math.sin(anim.timeMs * 0.045) * amount : 0;
}

/** Gear -- a toothed wheel with a hub hole, turning steadily. */
const gear: AnimatedIconDrawFn = (ctx, cx, cy, size, anim) => {
  const u = size * 0.5;
  const outer = u * 0.92;
  const root = outer * 0.76;
  const teeth = 8;
  const angle = anim.phaseMs * 0.0024 + shudder(anim, 0.05);
  const step = (Math.PI * 2) / teeth;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.beginPath();
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    // One tooth: root -> rise -> flat top -> fall -> root.
    ctx.lineTo(Math.cos(a - step * 0.3) * root, Math.sin(a - step * 0.3) * root);
    ctx.lineTo(Math.cos(a - step * 0.16) * outer, Math.sin(a - step * 0.16) * outer);
    ctx.lineTo(Math.cos(a + step * 0.16) * outer, Math.sin(a + step * 0.16) * outer);
    ctx.lineTo(Math.cos(a + step * 0.3) * root, Math.sin(a + step * 0.3) * root);
  }
  ctx.closePath();
  ctx.moveTo(root * 0.38, 0);
  ctx.arc(0, 0, root * 0.38, 0, Math.PI * 2, true);
  ctx.fill('evenodd');
  ctx.restore();
};

/** Piston press -- a frame with a ram that stamps down on a workpiece. */
const press: AnimatedIconDrawFn = (ctx, cx, cy, size, anim) => {
  const u = size * 0.5;
  const left = cx - u * 0.8;
  const right = cx + u * 0.8;
  const top = cy - u * 0.9;
  const bottom = cy + u * 0.9;
  const post = u * 0.2;
  const baseH = u * 0.22;
  // 0 = ram fully up, 1 = ram fully down (stamping).
  const stroke = (1 - Math.cos(anim.phaseMs * 0.0055)) / 2;
  const jitter = shudder(anim, u * 0.025);

  ctx.save();
  // Frame: two posts, a top beam and a base plate.
  ctx.fillRect(left, top, post, bottom - top);
  ctx.fillRect(right - post, top, post, bottom - top);
  ctx.fillRect(left, top, right - left, u * 0.22);
  ctx.fillRect(left - u * 0.08, bottom - baseH, right - left + u * 0.16, baseH);

  // Workpiece sitting on the base.
  ctx.globalAlpha = 0.55;
  ctx.fillRect(cx - u * 0.38, bottom - baseH - u * 0.16, u * 0.76, u * 0.16);
  ctx.globalAlpha = 1;

  // Ram: a rod hanging from the beam, ending in a wide head.
  const headH = u * 0.26;
  const rest = top + u * 0.22 + u * 0.08;
  const travel = bottom - baseH - u * 0.16 - headH - rest;
  const headY = rest + travel * (anim.clip === 'blocked' ? 0.55 : stroke) + jitter;
  ctx.fillRect(cx - u * 0.07, top + u * 0.22, u * 0.14, headY - (top + u * 0.22));
  ctx.fillRect(cx - u * 0.42, headY, u * 0.84, headH);
  ctx.restore();
};

/** Conveyor -- a belt on two rollers carrying boxes along. */
const conveyor: AnimatedIconDrawFn = (ctx, cx, cy, size, anim) => {
  const u = size * 0.5;
  const beltW = u * 1.9;
  const beltH = u * 0.5;
  const x0 = cx - beltW / 2;
  const beltY = cy + u * 0.18;
  const move = anim.phaseMs * 0.00045; // belt travel in belt-widths per ms*... (wraps)

  ctx.save();
  // Belt body (stadium).
  ctx.lineWidth = Math.max(1, u * 0.12);
  roundRectPath(ctx, x0, beltY, beltW, beltH, beltH / 2);
  ctx.stroke();

  // Rollers at both ends, with a spoke so the rotation is visible.
  const rr = beltH * 0.28;
  for (const rx of [x0 + beltH / 2, x0 + beltW - beltH / 2]) {
    const ry = beltY + beltH / 2;
    ctx.beginPath();
    ctx.arc(rx, ry, rr, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = Math.max(1, u * 0.07);
    ctx.strokeStyle = '#ffffff';
    const a = anim.phaseMs * 0.006;
    ctx.beginPath();
    ctx.moveTo(rx - Math.cos(a) * rr * 0.9, ry - Math.sin(a) * rr * 0.9);
    ctx.lineTo(rx + Math.cos(a) * rr * 0.9, ry + Math.sin(a) * rr * 0.9);
    ctx.stroke();
    ctx.restore();
  }

  // Boxes riding the top of the belt, wrapping around.
  const boxW = u * 0.4;
  const boxH = u * 0.36;
  const lane = beltW - beltH; // usable travel between the rollers
  const boxes = 2;
  for (let i = 0; i < boxes; i++) {
    const p = (((move + i / boxes) % 1) + 1) % 1;
    const bx = x0 + beltH / 2 + p * lane - boxW / 2 + shudder(anim, u * 0.03);
    // Fade in/out near the ends so boxes don't pop in and out.
    const edge = Math.min(p, 1 - p);
    ctx.globalAlpha = Math.min(1, edge * 6);
    ctx.fillRect(bx, beltY - boxH - u * 0.04, boxW, boxH);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
};

/** Furnace -- a kiln body with a flickering flame; only embers when idle. */
const furnace: AnimatedIconDrawFn = (ctx, cx, cy, size, anim) => {
  const u = size * 0.5;
  ctx.save();
  ctx.translate(shudder(anim, u * 0.03), 0);
  ctx.lineWidth = Math.max(1, u * 0.13);
  ctx.lineJoin = 'round';
  roundRectPath(ctx, cx - u * 0.8, cy - u * 0.75, u * 1.6, u * 1.6, u * 0.22);
  ctx.stroke();
  ctx.fillRect(cx - u * 0.5, cy - u * 0.95, u * 1.0, u * 0.16);

  const baseY = cy + u * 0.62;
  const scale = anim.clip === 'idle' ? 0.34 : 1;
  const flick = Math.sin(anim.phaseMs * 0.011) * 0.16 + Math.sin(anim.phaseMs * 0.027) * 0.08;
  const h = u * (0.9 + flick) * scale;
  const w = u * 0.42 * scale;
  const tipX = cx + Math.sin(anim.phaseMs * 0.009) * u * 0.06 * scale;
  const flame = (hh: number, ww: number): void => {
    ctx.beginPath();
    ctx.moveTo(tipX, baseY - hh);
    ctx.quadraticCurveTo(cx + ww, baseY - hh * 0.3, cx, baseY);
    ctx.quadraticCurveTo(cx - ww, baseY - hh * 0.3, tipX, baseY - hh);
    ctx.closePath();
    ctx.fill();
  };
  flame(h, w);
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = '#ffffff';
  flame(h * 0.55, w * 0.5);
  ctx.restore();
};

/** Smokestack -- a tall chimney with puffs of smoke drifting up. */
const smokestack: AnimatedIconDrawFn = (ctx, cx, cy, size, anim) => {
  const u = size * 0.5;
  ctx.save();
  ctx.translate(shudder(anim, u * 0.03), 0);
  ctx.beginPath();
  ctx.moveTo(cx - u * 0.22, cy - u * 0.1);
  ctx.lineTo(cx + u * 0.22, cy - u * 0.1);
  ctx.lineTo(cx + u * 0.36, cy + u * 0.7);
  ctx.lineTo(cx - u * 0.36, cy + u * 0.7);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(cx - u * 0.28, cy - u * 0.22, u * 0.56, u * 0.14);
  ctx.fillRect(cx - u * 0.7, cy + u * 0.7, u * 1.4, u * 0.2);
  ctx.save();
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(cx - u * 0.28, cy + u * 0.1, u * 0.56, u * 0.12);
  ctx.fillRect(cx - u * 0.32, cy + u * 0.42, u * 0.64, u * 0.12);
  ctx.restore();

  const strength = anim.clip === 'idle' ? 0.25 : 1;
  for (let i = 0; i < 3; i++) {
    const p = (((anim.phaseMs * 0.0006 + i / 3) % 1) + 1) % 1;
    const px = cx + p * u * 0.2 + Math.sin(p * 5 + i) * u * 0.07;
    const py = cy - u * 0.3 - p * u * 0.45;
    ctx.globalAlpha = (1 - p) * 0.8 * strength;
    ctx.beginPath();
    ctx.arc(px, py, u * (0.09 + 0.16 * p), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
};

/** Drill -- a motor and a spinning bit biting into the ground. */
const drill: AnimatedIconDrawFn = (ctx, cx, cy, size, anim) => {
  const u = size * 0.5;
  const bob = Math.sin(anim.phaseMs * 0.014) * u * 0.05;
  ctx.save();
  ctx.translate(shudder(anim, u * 0.035), bob);
  ctx.fillRect(cx - u * 0.36, cy - u * 0.92, u * 0.72, u * 0.55);
  ctx.fillRect(cx - u * 0.16, cy - u * 0.37, u * 0.32, u * 0.17);
  const top = cy - u * 0.2;
  const tip = cy + u * 0.72;
  const hw = u * 0.26;
  ctx.beginPath();
  ctx.moveTo(cx - hw, top);
  ctx.lineTo(cx + hw, top);
  ctx.lineTo(cx, tip);
  ctx.closePath();
  ctx.fill();
  // Spiral flutes: slanted lines sliding down the bit read as spinning.
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = '#ffffff';
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = Math.max(1, u * 0.07);
  const frac = (anim.phaseMs * 0.004) % 1;
  const step = u * 0.2;
  for (let k = -1; k < 6; k++) {
    const y = top + (k + frac) * step;
    ctx.beginPath();
    ctx.moveTo(cx - hw * 1.2, y);
    ctx.lineTo(cx + hw * 1.2, y + u * 0.12);
    ctx.stroke();
  }
  ctx.restore();
  ctx.restore();

  // Ground and flying debris.
  ctx.save();
  ctx.globalAlpha = 0.55;
  ctx.fillRect(cx - u * 0.85, cy + u * 0.8, u * 1.7, u * 0.12);
  if (anim.clip !== 'idle') {
    for (let i = 0; i < 3; i++) {
      const p = (((anim.phaseMs * 0.0009 + i / 3) % 1) + 1) % 1;
      const dx = (i - 1) * u * 0.3 + (p - 0.5) * u * 0.1;
      const dy = cy + u * 0.78 - Math.sin(p * Math.PI) * u * 0.3;
      ctx.beginPath();
      ctx.arc(cx + dx, dy, u * 0.045, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
};

/** Robot arm -- a two-segment arm swinging with an opening gripper. */
const robotArm: AnimatedIconDrawFn = (ctx, cx, cy, size, anim) => {
  const u = size * 0.5;
  const t = anim.phaseMs * 0.004;
  const bx = cx - u * 0.45;
  const by = cy + u * 0.72;
  const a1 = -Math.PI / 2 + 0.55 * Math.sin(t) + shudder(anim, 0.06);
  const a2 = a1 + 0.2 + 0.95 * Math.sin(t + 1.3);
  const l1 = u * 0.85;
  const l2 = u * 0.7;
  const j1x = bx + Math.cos(a1) * l1;
  const j1y = by + Math.sin(a1) * l1;
  const j2x = j1x + Math.cos(a2) * l2;
  const j2y = j1y + Math.sin(a2) * l2;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.fillRect(bx - u * 0.4, by, u * 0.8, u * 0.2);
  ctx.lineWidth = u * 0.17;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(j1x, j1y);
  ctx.lineTo(j2x, j2y);
  ctx.stroke();
  for (const [x, y] of [
    [bx, by],
    [j1x, j1y],
  ] as const) {
    ctx.beginPath();
    ctx.arc(x, y, u * 0.14, 0, Math.PI * 2);
    ctx.fill();
  }
  // Gripper: two prongs that open and close.
  const fx = Math.cos(a2);
  const fy = Math.sin(a2);
  const nx = -fy;
  const ny = fx;
  const open = 0.1 + 0.07 * (1 + Math.sin(t * 2)) / 2;
  ctx.lineWidth = u * 0.09;
  for (const side of [-1, 1]) {
    const sx = j2x + nx * u * open * side * 1.4;
    const sy = j2y + ny * u * open * side * 1.4;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + fx * u * 0.22, sy + fy * u * 0.22);
    ctx.stroke();
  }
  ctx.restore();
};

/** Mixer -- a drum with a rotating paddle and sloshing contents. */
const mixer: AnimatedIconDrawFn = (ctx, cx, cy, size, anim) => {
  const u = size * 0.5;
  const ang = anim.phaseMs * 0.0045 + shudder(anim, 0.06);
  const r = u * 0.78;
  const my = cy + u * 0.1;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1, u * 0.12);
  ctx.beginPath();
  ctx.arc(cx, my, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillRect(cx - u * 0.1, cy - u * 0.9, u * 0.2, u * 0.24);
  ctx.fillRect(cx - u * 0.3, cy - u * 0.98, u * 0.6, u * 0.18);
  // Contents: a gently travelling wave.
  ctx.save();
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = Math.max(1, u * 0.07);
  ctx.beginPath();
  for (let i = 0; i <= 12; i++) {
    const x = cx - u * 0.62 + (i / 12) * u * 1.24;
    const y = my + u * 0.18 + Math.sin(i * 0.9 + anim.phaseMs * 0.006) * u * 0.05;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
  // Paddle.
  ctx.translate(cx, my);
  ctx.rotate(ang);
  ctx.lineWidth = u * 0.15;
  ctx.beginPath();
  ctx.moveTo(-u * 0.55, 0);
  ctx.lineTo(u * 0.55, 0);
  ctx.stroke();
  ctx.globalAlpha = 0.5;
  ctx.beginPath();
  ctx.moveTo(0, -u * 0.4);
  ctx.lineTo(0, u * 0.4);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(0, 0, u * 0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
};

/** Tank -- a vessel whose contents rise and fall; brim-full when blocked. */
const tank: AnimatedIconDrawFn = (ctx, cx, cy, size, anim) => {
  const u = size * 0.5;
  const x0 = cx - u * 0.52;
  const w = u * 1.04;
  const y0 = cy - u * 0.85;
  const h = u * 1.5;
  const level = anim.clip === 'blocked' ? 0.95 : 0.52 + 0.36 * Math.sin(anim.phaseMs * 0.0032);
  ctx.save();
  ctx.translate(shudder(anim, u * 0.035), 0);
  ctx.save();
  roundRectPath(ctx, x0, y0, w, h, u * 0.3);
  ctx.clip();
  ctx.globalAlpha = 0.6;
  ctx.fillRect(x0, y0 + h * (1 - level), w, h * level);
  ctx.restore();
  ctx.lineWidth = Math.max(1, u * 0.12);
  roundRectPath(ctx, x0, y0, w, h, u * 0.3);
  ctx.stroke();
  ctx.fillRect(x0 + u * 0.12, y0 + h, u * 0.16, u * 0.2);
  ctx.fillRect(x0 + w - u * 0.28, y0 + h, u * 0.16, u * 0.2);
  for (let i = 0; i < 3; i++) {
    ctx.fillRect(x0 + w + u * 0.07, y0 + h * (0.25 + i * 0.25), u * 0.14, u * 0.06);
  }
  ctx.restore();
};

/** Pump -- a spinning impeller moving droplets through the pipes. */
const pump: AnimatedIconDrawFn = (ctx, cx, cy, size, anim) => {
  const u = size * 0.5;
  const ang = anim.phaseMs * 0.007 + shudder(anim, 0.06);
  const hx = cx + u * 0.1;
  const hy = cy + u * 0.2;
  const hr = u * 0.5;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1, u * 0.12);
  ctx.beginPath();
  ctx.arc(hx, hy, hr, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillRect(cx - u * 0.95, hy - u * 0.1, u * 0.45, u * 0.2);
  ctx.fillRect(hx - u * 0.1, cy - u * 0.9, u * 0.2, u * 0.5);
  ctx.lineWidth = u * 0.13;
  for (let i = 0; i < 3; i++) {
    const a = ang + (i * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(hx + Math.cos(a) * hr * 0.75, hy + Math.sin(a) * hr * 0.75);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(hx, hy, u * 0.1, 0, Math.PI * 2);
  ctx.fill();
  if (anim.clip !== 'idle') {
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 3; i++) {
      const p = (((anim.phaseMs * 0.0008 + i / 3) % 1) + 1) % 1;
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.85;
      ctx.beginPath();
      ctx.arc(hx, cy - u * 0.4 - p * u * 0.5, u * 0.06, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx - u * 0.95 + p * u * 0.45, hy, u * 0.06, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
};

/** Fan / turbine -- four leaf blades spinning inside a ring. */
const fan: AnimatedIconDrawFn = (ctx, cx, cy, size, anim) => {
  const u = size * 0.5;
  const ang = anim.phaseMs * 0.0075 + shudder(anim, 0.06);
  ctx.save();
  ctx.lineWidth = Math.max(1, u * 0.1);
  ctx.beginPath();
  ctx.arc(cx, cy, u * 0.9, 0, Math.PI * 2);
  ctx.stroke();
  ctx.translate(cx, cy);
  ctx.rotate(ang);
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 2);
    ctx.beginPath();
    ctx.ellipse(u * 0.42, 0, u * 0.36, u * 0.14, 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.beginPath();
  ctx.arc(0, 0, u * 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
};

/** Crane -- a tower crane whose trolley travels and hook raises a load. */
const crane: AnimatedIconDrawFn = (ctx, cx, cy, size, anim) => {
  const u = size * 0.5;
  const t = anim.phaseMs;
  const mastX = cx - u * 0.2;
  const jibY = cy - u * 0.72;
  const swing = shudder(anim, u * 0.05);
  ctx.save();
  ctx.fillRect(mastX - u * 0.45, cy + u * 0.8, u * 0.9, u * 0.14);
  ctx.fillRect(mastX - u * 0.07, jibY, u * 0.14, cy + u * 0.8 - jibY);
  ctx.fillRect(mastX - u * 0.55, jibY - u * 0.08, u * 1.55, u * 0.16);
  ctx.fillRect(mastX - u * 0.55, jibY + u * 0.08, u * 0.26, u * 0.22);
  const tx = mastX + u * 0.45 + Math.sin(t * 0.0035) * u * 0.3;
  const cable = u * 0.4 + u * 0.3 * ((1 + Math.sin(t * 0.005)) / 2);
  ctx.fillRect(tx - u * 0.08, jibY + u * 0.08, u * 0.16, u * 0.1);
  const hookX = tx + swing;
  const hookY = jibY + u * 0.18 + cable;
  ctx.lineWidth = Math.max(1, u * 0.05);
  ctx.beginPath();
  ctx.moveTo(tx, jibY + u * 0.18);
  ctx.lineTo(hookX, hookY);
  ctx.stroke();
  ctx.fillRect(hookX - u * 0.1, hookY, u * 0.2, u * 0.12);
  ctx.globalAlpha = 0.6;
  ctx.fillRect(hookX - u * 0.2, hookY + u * 0.12, u * 0.4, u * 0.26);
  ctx.restore();
};

// ---------------------------------------------------------------------
// People at work (Falcon, 2026-11-15: "the working animation like people
// working"). Bold stick figures facing right: round-capped limbs, a
// filled head and (for site workers) a hard hat. Angles are measured
// from "straight down", positive swinging forward (to the right), so
// 0 = hanging, PI/2 = pointing forward, PI = straight up.
// Idle and blocked show a still, neutral pose (hands down); only the
// working clip moves.
// ---------------------------------------------------------------------

/** Round-capped stroke settings shared by every figure. */
function personStyle(ctx: CanvasRenderingContext2D, u: number): void {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(1, u * 0.13);
}

/** Strokes a jointed limb from (x, y) through [angle, length] segments
 * and returns the end point (a hand or foot). */
function limb(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  segs: readonly (readonly [number, number])[],
): { x: number; y: number } {
  ctx.beginPath();
  ctx.moveTo(x, y);
  for (const [a, l] of segs) {
    x += Math.sin(a) * l;
    y += Math.cos(a) * l;
    ctx.lineTo(x, y);
  }
  ctx.stroke();
  return { x, y };
}

function personHead(ctx: CanvasRenderingContext2D, x: number, y: number, u: number, hat: boolean): void {
  ctx.beginPath();
  ctx.arc(x, y, u * 0.17, 0, Math.PI * 2);
  ctx.fill();
  if (!hat) return;
  ctx.beginPath();
  ctx.arc(x, y - u * 0.02, u * 0.22, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(x - u * 0.3, y - u * 0.04, u * 0.6, u * 0.06);
  ctx.save();
  ctx.strokeStyle = '#ffffff';
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = Math.max(1, u * 0.035);
  ctx.beginPath();
  ctx.moveTo(x - u * 0.3, y + u * 0.03);
  ctx.lineTo(x + u * 0.3, y + u * 0.03);
  ctx.stroke();
  ctx.restore();
}

/** Walk-cycle legs: front and back legs swing in opposition. */
function walkLegs(ctx: CanvasRenderingContext2D, x: number, hipY: number, u: number, swing: number): void {
  limb(ctx, x, hipY, [
    [swing, u * 0.35],
    [swing * 0.3, u * 0.35],
  ]);
  limb(ctx, x, hipY, [
    [-swing, u * 0.35],
    [-swing * 0.3 - 0.1, u * 0.35],
  ]);
}

/** Moving ground ticks that scroll backwards as a figure walks. */
function groundTicks(ctx: CanvasRenderingContext2D, cx: number, cy: number, u: number, phaseMs: number, moving: boolean): void {
  ctx.save();
  ctx.globalAlpha = 0.5;
  const span = u * 1.9;
  const shift = moving ? (phaseMs * 0.0006) % 1 : 0;
  for (let k = 0; k < 4; k++) {
    const x = cx - u * 0.95 + ((((k / 4 - shift) % 1) + 1) % 1) * span;
    ctx.fillRect(x, cy + u * 0.93, u * 0.14, u * 0.05);
  }
  ctx.fillRect(cx - u * 0.95, cy + u * 0.9, span, u * 0.03);
  ctx.restore();
}

/** Builder hammering a nail into a post. */
const workerHammer: AnimatedIconDrawFn = (ctx, cx, cy, size, anim) => {
  const u = size * 0.5;
  const work = anim.clip === 'working';
  // r: 1 = hammer raised, 0 = strike.
  const r = work ? Math.pow((1 + Math.sin(anim.phaseMs * 0.009)) / 2, 2) : 0;
  const x0 = cx - u * 0.4;
  const hipY = cy + u * 0.2;
  const lean = work ? 0.12 * (1 - r) : 0;
  ctx.save();
  ctx.translate(shudder(anim, u * 0.03), 0);
  personStyle(ctx, u);
  // Post being hit.
  ctx.fillRect(cx + u * 0.49, cy - u * 0.02, u * 0.18, u * 0.92);
  // Body.
  const sh = limb(ctx, x0, hipY, [[Math.PI - lean, u * 0.6]]);
  limb(ctx, x0, hipY, [
    [-0.2, u * 0.35],
    [-0.1, u * 0.35],
  ]);
  limb(ctx, x0, hipY, [
    [0.2, u * 0.35],
    [0.1, u * 0.35],
  ]);
  personHead(ctx, sh.x + Math.sin(lean) * u * 0.24, sh.y - Math.cos(lean) * u * 0.24, u, true);
  // Hammer arm: strike pose <-> raised pose; hanging when not working.
  const a1 = work ? 1.25 + (2.0 - 1.25) * r : 0.15;
  const a2 = work ? 1.15 + (2.3 - 1.15) * r : 0.2;
  const hand = limb(ctx, sh.x, sh.y, [
    [a1, u * 0.36],
    [a2, u * 0.36],
  ]);
  const hx = hand.x + Math.sin(a2) * u * 0.26;
  const hy = hand.y + Math.cos(a2) * u * 0.26;
  ctx.beginPath();
  ctx.moveTo(hand.x, hand.y);
  ctx.lineTo(hx, hy);
  ctx.stroke();
  ctx.save();
  ctx.lineWidth = u * 0.17;
  ctx.beginPath();
  ctx.moveTo(hx - Math.cos(a2) * u * 0.13, hy + Math.sin(a2) * u * 0.13);
  ctx.lineTo(hx + Math.cos(a2) * u * 0.13, hy - Math.sin(a2) * u * 0.13);
  ctx.stroke();
  ctx.restore();
  // Other hand steadies the work.
  limb(ctx, sh.x, sh.y, work ? [[1.35, u * 0.34], [1.5, u * 0.3]] : [[0.1, u * 0.36], [0.15, u * 0.36]]);
  // Impact sparks.
  if (work && r < 0.12) {
    ctx.save();
    ctx.lineWidth = Math.max(1, u * 0.05);
    for (const a of [-0.9, -0.3, 0.3]) {
      ctx.beginPath();
      ctx.moveTo(cx + u * 0.58, cy - u * 0.04);
      ctx.lineTo(cx + u * 0.58 + Math.cos(a) * u * 0.2, cy - u * 0.04 + Math.sin(a) * u * 0.2);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
};

/** Worker digging with a shovel and tossing dirt. */
const workerShovel: AnimatedIconDrawFn = (ctx, cx, cy, size, anim) => {
  const u = size * 0.5;
  const work = anim.clip === 'working';
  // w: 1 = shovel lifted/swung, 0 = blade in the ground.
  const w = work ? (1 + Math.sin(anim.phaseMs * 0.007)) / 2 : 0;
  const lean = work ? 0.1 + 0.28 * (1 - w) : 0.05;
  const x0 = cx - u * 0.45;
  const hipY = cy + u * 0.2;
  ctx.save();
  ctx.translate(shudder(anim, u * 0.03), 0);
  personStyle(ctx, u);
  ctx.save();
  ctx.globalAlpha = 0.55;
  ctx.fillRect(cx - u * 0.95, cy + u * 0.9, u * 1.9, u * 0.1);
  ctx.restore();
  limb(ctx, x0, hipY, [
    [-0.25, u * 0.35],
    [-0.12, u * 0.35],
  ]);
  limb(ctx, x0, hipY, [
    [0.3, u * 0.35],
    [0.15, u * 0.35],
  ]);
  const sh = limb(ctx, x0, hipY, [[Math.PI - lean, u * 0.6]]);
  personHead(ctx, sh.x + Math.sin(lean) * u * 0.24, sh.y - Math.cos(lean) * u * 0.24, u, true);
  const hand = limb(ctx, sh.x, sh.y, [
    [0.6, u * 0.17],
    [1.1, u * 0.15],
  ]);
  // Shovel: handle through the hands, blade at the far end.
  const b = work ? 0.2 + 0.9 * w : 0.35;
  const dx = Math.sin(b);
  const dy = Math.cos(b);
  const tx = hand.x + dx * u * 0.55;
  const ty = hand.y + dy * u * 0.55;
  ctx.beginPath();
  ctx.moveTo(hand.x - dx * u * 0.18, hand.y - dy * u * 0.18);
  ctx.lineTo(tx, ty);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(tx + dy * u * 0.11, ty - dx * u * 0.11);
  ctx.lineTo(tx - dy * u * 0.11, ty + dx * u * 0.11);
  ctx.lineTo(tx + dx * u * 0.26, ty + dy * u * 0.26);
  ctx.closePath();
  ctx.fill();
  // Flying dirt while the shovel swings up.
  if (work && w > 0.45) {
    for (let i = 0; i < 3; i++) {
      const p = (((anim.phaseMs * 0.0012 + i / 3) % 1) + 1) % 1;
      ctx.save();
      ctx.globalAlpha = 1 - p;
      ctx.beginPath();
      ctx.arc(tx + p * u * 0.35, ty - Math.sin(p * Math.PI) * u * 0.3 + p * u * 0.1, u * 0.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  ctx.restore();
};

/** Worker pushing a loaded wheelbarrow along the ground. */
const workerBarrow: AnimatedIconDrawFn = (ctx, cx, cy, size, anim) => {
  const u = size * 0.5;
  const work = anim.clip === 'working';
  const ph = anim.phaseMs * 0.009;
  const swing = work ? Math.sin(ph) * 0.5 : 0;
  const bob = work ? Math.abs(Math.sin(ph)) * u * 0.03 : 0;
  const x0 = cx - u * 0.55;
  const hipY = cy + u * 0.2;
  const lean = work ? 0.15 : 0.05;
  ctx.save();
  ctx.translate(shudder(anim, u * 0.03), 0);
  groundTicks(ctx, cx, cy, u, anim.phaseMs, work);
  personStyle(ctx, u);
  walkLegs(ctx, x0, hipY, u, swing);
  ctx.translate(0, -bob);
  const sh = limb(ctx, x0, hipY, [[Math.PI - lean, u * 0.6]]);
  personHead(ctx, sh.x + Math.sin(lean) * u * 0.24, sh.y - Math.cos(lean) * u * 0.24, u, true);
  const hand = limb(ctx, sh.x, sh.y, [
    [1.0, u * 0.3],
    [1.5, u * 0.3],
  ]);
  ctx.translate(0, bob);
  // Barrow: handle, tray, load, leg and wheel.
  ctx.beginPath();
  ctx.moveTo(hand.x, hand.y);
  ctx.lineTo(cx + u * 0.3, cy + u * 0.18);
  ctx.stroke();
  ctx.save();
  ctx.globalAlpha = 0.75;
  ctx.beginPath();
  ctx.moveTo(cx + u * 0.05, cy + u * 0.12);
  ctx.lineTo(cx + u * 0.85, cy + u * 0.02);
  ctx.lineTo(cx + u * 0.7, cy + u * 0.5);
  ctx.lineTo(cx + u * 0.2, cy + u * 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  for (const [lx, ly, lr] of [
    [0.3, 0.0, 0.14],
    [0.5, -0.08, 0.17],
    [0.7, -0.02, 0.12],
  ] as const) {
    ctx.beginPath();
    ctx.arc(cx + u * lx, cy + u * ly + bob, u * lr, 0, Math.PI * 2);
    ctx.fill();
  }
  const wx = cx + u * 0.8;
  const wy = cy + u * 0.72;
  ctx.beginPath();
  ctx.moveTo(cx + u * 0.75, cy + u * 0.42);
  ctx.lineTo(wx, wy);
  ctx.stroke();
  ctx.save();
  ctx.lineWidth = Math.max(1, u * 0.07);
  ctx.beginPath();
  ctx.arc(wx, wy, u * 0.2, 0, Math.PI * 2);
  ctx.stroke();
  const wa = work ? anim.phaseMs * 0.012 : 0;
  ctx.beginPath();
  ctx.moveTo(wx - Math.cos(wa) * u * 0.2, wy - Math.sin(wa) * u * 0.2);
  ctx.lineTo(wx + Math.cos(wa) * u * 0.2, wy + Math.sin(wa) * u * 0.2);
  ctx.stroke();
  ctx.restore();
  ctx.restore();
};

/** Office worker seated at a desk, typing on a laptop. */
const workerDesk: AnimatedIconDrawFn = (ctx, cx, cy, size, anim) => {
  const u = size * 0.5;
  const work = anim.clip === 'working';
  const x0 = cx - u * 0.45;
  const hipY = cy + u * 0.3;
  ctx.save();
  ctx.translate(shudder(anim, u * 0.03), 0);
  personStyle(ctx, u);
  // Chair.
  ctx.save();
  ctx.globalAlpha = 0.55;
  ctx.fillRect(x0 - u * 0.3, hipY + u * 0.08, u * 0.42, u * 0.07);
  ctx.fillRect(x0 - u * 0.3, cy - u * 0.2, u * 0.07, hipY + u * 0.15 - (cy - u * 0.2));
  ctx.fillRect(x0 - u * 0.12, hipY + u * 0.15, u * 0.07, u * 0.45);
  ctx.fillRect(x0 - u * 0.35, cy + u * 0.9, u * 0.5, u * 0.06);
  ctx.restore();
  // Desk and laptop.
  ctx.fillRect(cx - u * 0.05, cy + u * 0.2, u * 1.0, u * 0.1);
  ctx.fillRect(cx + u * 0.8, cy + u * 0.3, u * 0.1, u * 0.62);
  ctx.fillRect(cx + u * 0.3, cy + u * 0.14, u * 0.4, u * 0.06);
  ctx.beginPath();
  ctx.moveTo(cx + u * 0.6, cy + u * 0.14);
  ctx.lineTo(cx + u * 0.72, cy - u * 0.34);
  ctx.lineTo(cx + u * 0.8, cy - u * 0.32);
  ctx.lineTo(cx + u * 0.68, cy + u * 0.14);
  ctx.closePath();
  ctx.fill();
  // Seated body.
  limb(ctx, x0, hipY, [
    [Math.PI / 2, u * 0.38],
    [0.05, u * 0.56],
  ]);
  const sh = limb(ctx, x0, hipY, [[Math.PI - 0.08, u * 0.6]]);
  const nod = work ? Math.sin(anim.phaseMs * 0.012) * u * 0.02 : 0;
  personHead(ctx, sh.x + u * 0.04, sh.y - u * 0.24 + nod, u, false);
  // Arms: forearms alternate up and down on the keys.
  const type = (k: number): number => (work ? 0.12 * Math.sin(anim.phaseMs * 0.025 + k * Math.PI) : 0);
  ctx.save();
  ctx.globalAlpha = 0.6;
  limb(ctx, sh.x, sh.y, [
    [0.8, u * 0.45],
    [1.3 + type(1), u * 0.45],
  ]);
  ctx.restore();
  limb(ctx, sh.x, sh.y, [
    [0.8, u * 0.45],
    [1.3 + type(0), u * 0.45],
  ]);
  ctx.restore();
};

/** Worker walking while carrying a box in both arms. */
const workerCarrier: AnimatedIconDrawFn = (ctx, cx, cy, size, anim) => {
  const u = size * 0.5;
  const work = anim.clip === 'working';
  const ph = anim.phaseMs * 0.009;
  const swing = work ? Math.sin(ph) * 0.5 : 0;
  const bob = work ? Math.abs(Math.sin(ph)) * u * 0.03 : 0;
  const x0 = cx - u * 0.45;
  const hipY = cy + u * 0.2;
  ctx.save();
  ctx.translate(shudder(anim, u * 0.03), 0);
  groundTicks(ctx, cx, cy, u, anim.phaseMs, work);
  personStyle(ctx, u);
  walkLegs(ctx, x0, hipY, u, swing);
  ctx.translate(0, -bob);
  const sh = limb(ctx, x0, hipY, [[Math.PI - 0.05, u * 0.6]]);
  personHead(ctx, sh.x + u * 0.012, sh.y - u * 0.24, u, true);
  limb(ctx, sh.x, sh.y, [
    [0.9, u * 0.3],
    [1.5, u * 0.25],
  ]);
  ctx.save();
  ctx.globalAlpha = 0.7;
  ctx.fillRect(cx + u * 0.1, cy - u * 0.35, u * 0.5, u * 0.4);
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = '#ffffff';
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = Math.max(1, u * 0.05);
  ctx.beginPath();
  ctx.moveTo(cx + u * 0.35, cy - u * 0.35);
  ctx.lineTo(cx + u * 0.35, cy + u * 0.05);
  ctx.stroke();
  ctx.restore();
  ctx.restore();
};

// ---------------------------------------------------------------------
// Outline / draw-on style (Falcon, 2026-11-15: a line-art clipboard that
// writes itself, "on our own version"). Instead of moving solid shapes,
// strokes grow in sequence and then the sheet clears and starts again.
// ---------------------------------------------------------------------

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
const easeOut = (x: number): number => 1 - Math.pow(1 - x, 3);

/** Strokes the first `f` (0..1) of a polyline's total length. */
function strokePartial(ctx: CanvasRenderingContext2D, pts: readonly (readonly [number, number])[], f: number): void {
  const lens: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
    lens.push(l);
    total += l;
  }
  let remaining = total * clamp01(f);
  ctx.beginPath();
  ctx.moveTo(pts[0]![0], pts[0]![1]);
  for (let i = 1; i < pts.length && remaining > 0; i++) {
    const l = lens[i - 1]!;
    const k = Math.min(1, remaining / l);
    ctx.lineTo(pts[i - 1]![0] + (pts[i]![0] - pts[i - 1]![0]) * k, pts[i - 1]![1] + (pts[i]![1] - pts[i - 1]![1]) * k);
    remaining -= l;
  }
  ctx.stroke();
}

/** Checklist -- a clipboard whose items write themselves in one by one
 * and get ticked, then the sheet wobbles, clears and starts over.
 * Like the machines, it holds its current frame when idle. */
const checklist: AnimatedIconDrawFn = (ctx, cx, cy, size, anim) => {
  const u = size * 0.5;
  const cycle = 3000;
  const t = (((anim.phaseMs % cycle) + cycle) % cycle) / cycle;
  // After the last tick: a small settling wobble, then the sheet clears.
  const wob = t > 0.66 && t < 0.86 ? Math.sin(((t - 0.66) / 0.2) * Math.PI * 3) * 0.06 * (1 - (t - 0.66) / 0.2) : 0;
  const fade = t > 0.86 ? clamp01(1 - (t - 0.86) / 0.08) : 1;
  ctx.save();
  ctx.translate(cx + shudder(anim, u * 0.03), cy);
  ctx.rotate(wob);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(1, u * 0.12);
  roundRectPath(ctx, -u * 0.62, -u * 0.78, u * 1.24, u * 1.68, u * 0.16);
  ctx.stroke();
  roundRectPath(ctx, -u * 0.22, -u * 0.95, u * 0.44, u * 0.3, u * 0.09);
  ctx.fill();

  ctx.globalAlpha = fade;
  for (let i = 0; i < 3; i++) {
    const y = -u * 0.3 + i * u * 0.43;
    const start = 0.04 + i * 0.2;
    // The text line grows left to right...
    const p = easeOut(clamp01((t - start) / 0.12));
    if (p > 0) {
      ctx.lineWidth = Math.max(1, u * 0.09);
      ctx.beginPath();
      ctx.moveTo(-u * 0.1, y);
      ctx.lineTo(-u * 0.1 + u * 0.5 * p, y);
      ctx.stroke();
    }
    // ...then its tick draws on with a little pop.
    const q = clamp01((t - (start + 0.1)) / 0.1);
    if (q > 0) {
      const sc = 0.6 + 0.4 * easeOut(q) + 0.15 * Math.sin(q * Math.PI);
      ctx.save();
      ctx.translate(-u * 0.32, y);
      ctx.scale(sc, sc);
      ctx.strokeStyle = '#16a34a';
      ctx.lineWidth = Math.max(1, u * 0.13);
      strokePartial(
        ctx,
        [
          [-u * 0.14, 0],
          [-u * 0.03, u * 0.1],
          [u * 0.15, -u * 0.12],
        ],
        easeOut(q),
      );
      ctx.restore();
    }
  }
  ctx.restore();
};

/** Teal accent used by the outline-style characters. */
const OUTLINE_ACCENT = '#14b8a6';

/** Laptop worker -- an outline figure typing at a laptop with a mug of
 * coffee beside them; the person bobs, the lid tilts, steam drifts up. */
const laptopWorker: AnimatedIconDrawFn = (ctx, cx, cy, size, anim) => {
  const u = size * 0.5;
  const ph = anim.phaseMs;
  const bob = Math.sin(ph * 0.006) * u * 0.02;
  const lapTilt = Math.sin(ph * 0.004) * 0.035;
  const headTilt = Math.sin(ph * 0.0035 + 1) * 0.05;
  ctx.save();
  ctx.translate(cx - u * 0.08 + shudder(anim, u * 0.03), cy + u * 0.05);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(1, u * 0.1);

  // Person: shoulders and a head that tilts a little as they type.
  ctx.save();
  ctx.translate(0, bob);
  ctx.beginPath();
  ctx.ellipse(-u * 0.1, u * 0.1, u * 0.5, u * 0.26, 0, Math.PI, Math.PI * 2);
  ctx.stroke();
  ctx.translate(-u * 0.1, -u * 0.12);
  ctx.rotate(headTilt);
  ctx.translate(u * 0.1, u * 0.12);
  ctx.beginPath();
  ctx.arc(-u * 0.1, -u * 0.44, u * 0.3, 0, Math.PI * 2);
  ctx.stroke();
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(-u * 0.1 + side * u * 0.3, -u * 0.44, u * 0.07, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.save();
  ctx.strokeStyle = OUTLINE_ACCENT;
  ctx.lineWidth = Math.max(1, u * 0.12);
  ctx.beginPath();
  ctx.arc(-u * 0.1, -u * 0.44, u * 0.37, Math.PI * 1.02, Math.PI * 1.98);
  ctx.stroke();
  ctx.restore();
  ctx.restore();

  // Laptop (seen from the back) tilting on its base, logo pulsing.
  ctx.save();
  ctx.translate(-u * 0.1, u * 0.68);
  ctx.rotate(lapTilt);
  ctx.translate(u * 0.1, -u * 0.68);
  roundRectPath(ctx, -u * 0.6, u * 0.1, u * 1.0, u * 0.5, u * 0.07);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-u * 0.72, u * 0.68);
  ctx.lineTo(u * 0.52, u * 0.68);
  ctx.stroke();
  ctx.save();
  ctx.strokeStyle = OUTLINE_ACCENT;
  ctx.lineWidth = Math.max(1, u * 0.07);
  ctx.beginPath();
  ctx.arc(-u * 0.1, u * 0.35, u * 0.09 * (1 + 0.15 * Math.sin(ph * 0.012)), 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  ctx.restore();

  // Mug and rising steam.
  roundRectPath(ctx, u * 0.62, u * 0.34, u * 0.26, u * 0.3, u * 0.04);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(u * 0.9, u * 0.49, u * 0.08, -Math.PI / 2, Math.PI / 2);
  ctx.stroke();
  ctx.save();
  ctx.strokeStyle = OUTLINE_ACCENT;
  ctx.lineWidth = Math.max(1, u * 0.06);
  for (let i = 0; i < 3; i++) {
    const p = (((ph * 0.0005 + i / 3) % 1) + 1) % 1;
    const x = u * 0.75 + (i - 1) * u * 0.1 + Math.sin(p * 6 + i * 2) * u * 0.03;
    const y = u * 0.28 - p * u * 0.4;
    ctx.globalAlpha = Math.sin(p * Math.PI);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - u * 0.1);
    ctx.stroke();
  }
  ctx.restore();
  ctx.restore();
};

/** Support agent -- a headset face that tilts as if listening to a
 * caller, blinks, and sends little sound waves from the mic. */
const supportAgent: AnimatedIconDrawFn = (ctx, cx, cy, size, anim) => {
  const u = size * 0.5;
  const ph = anim.phaseMs;
  const tilt = Math.sin(ph * 0.0045) * 0.13;
  const blink = ph % 2400 < 120 ? 0.2 : 1;
  ctx.save();
  ctx.translate(cx + shudder(anim, u * 0.03), cy - u * 0.1);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(1, u * 0.1);
  // Neck / shoulders stay still.
  ctx.beginPath();
  ctx.moveTo(-u * 0.22, u * 0.46);
  ctx.lineTo(-u * 0.22, u * 0.8);
  ctx.lineTo(u * 0.22, u * 0.8);
  ctx.lineTo(u * 0.22, u * 0.46);
  ctx.stroke();
  // Head and headset tilt together about the neck.
  ctx.translate(0, u * 0.55);
  ctx.rotate(tilt);
  ctx.translate(0, -u * 0.55);
  ctx.beginPath();
  ctx.ellipse(0, u * 0.02, u * 0.42, u * 0.5, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, u * 0.6, Math.PI, Math.PI * 2);
  ctx.stroke();
  roundRectPath(ctx, -u * 0.68, -u * 0.2, u * 0.16, u * 0.36, u * 0.06);
  ctx.stroke();
  roundRectPath(ctx, u * 0.52, -u * 0.2, u * 0.16, u * 0.36, u * 0.06);
  ctx.stroke();
  // Hairline with a little cowlick.
  ctx.beginPath();
  ctx.moveTo(-u * 0.4, -u * 0.16);
  ctx.lineTo(u * 0.06, -u * 0.18);
  ctx.lineTo(u * 0.14, -u * 0.3);
  ctx.lineTo(u * 0.2, -u * 0.17);
  ctx.lineTo(u * 0.4, -u * 0.15);
  ctx.stroke();
  // Eyes (they blink now and then).
  for (const ex of [-u * 0.16, u * 0.16]) {
    ctx.beginPath();
    ctx.ellipse(ex, -u * 0.02, u * 0.05, u * 0.05 * blink, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Mic boom, mic and (while working) sound waves.
  ctx.beginPath();
  ctx.moveTo(-u * 0.52, u * 0.1);
  ctx.quadraticCurveTo(-u * 0.5, u * 0.32, -u * 0.22, u * 0.32);
  ctx.stroke();
  ctx.save();
  ctx.strokeStyle = OUTLINE_ACCENT;
  ctx.lineWidth = Math.max(1, u * 0.08);
  ctx.translate(-u * 0.12, u * 0.32);
  ctx.rotate(-0.08);
  roundRectPath(ctx, -u * 0.14, -u * 0.06, u * 0.28, u * 0.12, u * 0.05);
  ctx.stroke();
  ctx.restore();
  if (anim.clip === 'working') {
    ctx.save();
    ctx.strokeStyle = OUTLINE_ACCENT;
    ctx.lineWidth = Math.max(1, u * 0.05);
    for (let k = 0; k < 2; k++) {
      ctx.globalAlpha = 0.5 + 0.5 * Math.sin(ph * 0.012 - k * 1.2);
      ctx.beginPath();
      ctx.arc(-u * 0.12, u * 0.32, u * (0.26 + k * 0.1), -0.6, 0.6);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
};

export const ANIMATED_ICON_DEFS = {
  machineGear: { label: 'Gear (animated)', color: '#64748b', draw: gear },
  machinePress: { label: 'Piston press (animated)', color: '#b45309', draw: press },
  machineConveyor: { label: 'Conveyor (animated)', color: '#0e7490', draw: conveyor },
  machineFurnace: { label: 'Furnace (animated)', color: '#dc2626', draw: furnace },
  machineSmokestack: { label: 'Smokestack (animated)', color: '#475569', draw: smokestack },
  machineDrill: { label: 'Drill (animated)', color: '#ca8a04', draw: drill },
  machineRobotArm: { label: 'Robot arm (animated)', color: '#2563eb', draw: robotArm },
  machineMixer: { label: 'Mixer (animated)', color: '#7c3aed', draw: mixer },
  machineTank: { label: 'Tank (animated)', color: '#0369a1', draw: tank },
  machinePump: { label: 'Pump (animated)', color: '#0d9488', draw: pump },
  machineFan: { label: 'Fan / turbine (animated)', color: '#16a34a', draw: fan },
  machineCrane: { label: 'Crane (animated)', color: '#ea580c', draw: crane },
  workerHammer: { label: 'Builder hammering (animated)', color: '#ea580c', draw: workerHammer },
  workerShovel: { label: 'Digger (animated)', color: '#a16207', draw: workerShovel },
  workerBarrow: { label: 'Wheelbarrow worker (animated)', color: '#0891b2', draw: workerBarrow },
  workerDesk: { label: 'Desk worker typing (animated)', color: '#4f46e5', draw: workerDesk },
  workerCarrier: { label: 'Carrier (animated)', color: '#be185d', draw: workerCarrier },
  checklist: { label: 'Checklist (animated)', color: '#334155', draw: checklist },
  characterLaptop: { label: 'Laptop worker (animated)', color: '#334155', draw: laptopWorker },
  characterSupport: { label: 'Support agent (animated)', color: '#334155', draw: supportAgent },
} as const;

export type AnimatedIconKey = keyof typeof ANIMATED_ICON_DEFS;

export const ANIMATED_ICON_KEYS = Object.keys(ANIMATED_ICON_DEFS) as AnimatedIconKey[];

export function isAnimatedIcon(kind: string): kind is AnimatedIconKey {
  return Object.prototype.hasOwnProperty.call(ANIMATED_ICON_DEFS, kind);
}

/** Same signature as every other annotation icon, so these drop into
 * the existing icon map; they read the clock/clip from the shared
 * context the renderer sets just before drawing. */
export const animatedIconDrawFns = Object.fromEntries(
  ANIMATED_ICON_KEYS.map((k) => [
    k,
    (ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) =>
      ANIMATED_ICON_DEFS[k].draw(ctx, cx, cy, size, getIconAnimContext()),
  ]),
) as Record<AnimatedIconKey, (ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) => void>;

export const animatedIconColors = Object.fromEntries(
  ANIMATED_ICON_KEYS.map((k) => [k, ANIMATED_ICON_DEFS[k].color]),
) as Record<AnimatedIconKey, string>;

export const animatedIconLabels = Object.fromEntries(
  ANIMATED_ICON_KEYS.map((k) => [k, ANIMATED_ICON_DEFS[k].label]),
) as Record<AnimatedIconKey, string>;
