/**
 * Bold solid pictogram: a detached round head, a block torso and thick
 * rounded limbs. With no look set it draws one flat ink silhouette; colours,
 * hands, feet and depth are each opt-in.
 */
import { GROUND, joints, type P, type Posed, type Rig } from '../peopleRig';
import { ARM, HEAD, LEG, SEAT, SEAT_BAR, line, torso, trace } from './figureParts';

export interface PictoLook {
  /** #rrggbb. Unset: the board's ink. */
  ink?: string;
  /** Torso and arms. Unset: the ink. */
  top?: string;
  /** Legs. Unset: the ink. */
  bottom?: string;
  /** Mitten hands. */
  hands?: boolean;
  feet?: boolean;
  /** A ground shadow and a lit top-left edge. */
  depth?: boolean;
}

const HAND = ARM * 1.3;
const HAND_REACH = 8;
const FOOT = 17;
const FOOT_LENGTH = 16;
/** How far the lit edge shows past the silhouette. */
const RIM: P = [-3, -2.5];

/** `color` mixed toward white by `t`; a colour it can't read is left alone. */
export function lighten(color: string, t: number): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1];
  if (!hex) return color;
  const mixed = [0, 2, 4].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - t) + 255 * t));
  return `#${mixed.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** A mitten: a short, fatter stroke carrying on past the wrist. */
export function hand([, elbow, wrist]: readonly [P, P, P]): readonly [P, P] {
  const length = Math.hypot(wrist[0] - elbow[0], wrist[1] - elbow[1]) || 1;
  const ux = (wrist[0] - elbow[0]) / length;
  const uy = (wrist[1] - elbow[1]) / length;
  return [
    [wrist[0] + ux, wrist[1] + uy],
    [wrist[0] + ux * HAND_REACH, wrist[1] + uy * HAND_REACH],
  ];
}

/** A boot from the ankle. Side-on it points the way the figure faces and
 * tips with the shin; seen from the front the two point outward. */
export function foot(rig: Rig, [, knee, ankle]: readonly [P, P, P], side: 1 | -1): readonly [P, P] {
  const front = Math.max(0, Math.min(1, (rig.spread[0] - 6) / 21));
  const tip = Math.atan2(ankle[0] - knee[0], ankle[1] - knee[1]) * (1 - front);
  const way = 1 + (side - 1) * front;
  const x = ankle[0] + Math.cos(tip) * way * FOOT_LENGTH;
  // A toe never digs below the floor.
  const y = Math.min(ankle[1] + 1 - Math.sin(tip) * FOOT_LENGTH, Math.max(ankle[1] + 1, GROUND + 1));
  return [
    [ankle[0], ankle[1] + 1],
    [x, y],
  ];
}

interface Inks {
  ink: string;
  top: string;
  bottom: string;
}

function silhouette(ctx: CanvasRenderingContext2D, rig: Rig, at: Posed, inks: Inks, look: PictoLook): void {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const arm = (points: readonly [P, P, P]): void => {
    line(ctx, points, ARM, inks.top);
    if (look.hands) line(ctx, hand(points), HAND, inks.ink);
  };
  const leg = (points: readonly [P, P, P], side: 1 | -1): void => {
    line(ctx, points, LEG, inks.bottom);
    if (look.feet) line(ctx, foot(rig, points, side), FOOT, inks.ink);
  };

  if (rig.seat > 0.01) {
    ctx.save();
    ctx.globalAlpha *= rig.seat;
    for (const bar of SEAT) line(ctx, bar, SEAT_BAR, inks.ink);
    ctx.restore();
  }
  arm(at.armBack);
  leg(at.legBack, -1);
  leg(at.legFront, 1);
  trace(ctx, torso(rig, at.neck), true);
  ctx.lineWidth = 10;
  ctx.strokeStyle = ctx.fillStyle = inks.top;
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(at.head[0], at.head[1], HEAD, 0, Math.PI * 2);
  ctx.fillStyle = inks.ink;
  ctx.fill();
  arm(at.armFront);
}

/** Smaller and fainter the higher the lower foot is off the floor. */
function shadow(ctx: CanvasRenderingContext2D, rig: Rig, at: Posed, dark: boolean): void {
  const lift = Math.max(0, GROUND - Math.max(at.legBack[2][1], at.legFront[2][1]));
  const size = 1 - Math.min(0.5, lift / 80);
  ctx.beginPath();
  ctx.ellipse(rig.hip[0], GROUND + 9, 48 * size, 7 * size, 0, 0, Math.PI * 2);
  ctx.fillStyle = dark ? 'rgba(0, 0, 0, 0.55)' : 'rgba(15, 23, 42, 0.18)';
  ctx.fill();
}

/** Draws in drawing units. `color` is the ink when the look names none. */
export function paintPictogram(ctx: CanvasRenderingContext2D, rig: Rig, color: string, look: PictoLook = {}, dark = false): void {
  const at = joints(rig);
  const ink = look.ink ?? color;
  const inks: Inks = { ink, top: look.top ?? ink, bottom: look.bottom ?? ink };
  if (look.depth) {
    shadow(ctx, rig, at, dark);
    const lit = dark ? 0.55 : 0.45;
    ctx.save();
    // The light stays top-left when the figure is mirrored to face left.
    ctx.translate(ctx.getTransform().a < 0 ? -RIM[0] : RIM[0], RIM[1]);
    silhouette(ctx, rig, at, { ink: lighten(inks.ink, lit), top: lighten(inks.top, lit), bottom: lighten(inks.bottom, lit) }, look);
    ctx.restore();
  }
  silhouette(ctx, rig, at, inks, look);
}
