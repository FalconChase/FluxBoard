import type { P, Rig } from '../peopleRig';

/** What a figure wears beyond its style. Everything is opt-in. */
export interface FigureLook {
  /** #rrggbb. Unset: the board's ink. */
  ink?: string;
  /** Pictogram or studio torso and arms. Unset: the ink, or the preset's. */
  top?: string;
  /** Pictogram or studio legs. Unset: the ink, or the preset's. */
  bottom?: string;
  /** Pictogram mitten hands. */
  hands?: boolean;
  feet?: boolean;
  /** Pictogram ground shadow and lit top-left edge. */
  depth?: boolean;
  /** Architectural clothes. Unset: casual. */
  outfit?: Outfit;
  /** Editorial preset. Unset: the one the figure was inserted as, else borrower. */
  role?: Role;
  /** Editorial or studio hair style. Unset: the preset's own. */
  hair?: Hair;
  /** Editorial clothes and hair colour, #rrggbb. Unset: sage for the board. */
  wash?: string;
  /** Graphic Studio preset. Unset: the one the figure was inserted as, else investor. */
  persona?: Persona;
  /** Studio skin and hair colours, #rrggbb. */
  skin?: string;
  hairColor?: string;
}

export const PERSONA_NAMES = ['investor', 'analyst', 'founder', 'saver'] as const;
export type Persona = (typeof PERSONA_NAMES)[number];

export const ROLES = ['borrower', 'banker', 'worker', 'advisor'] as const;
export type Role = (typeof ROLES)[number];
export const HAIRS = ['sidePart', 'crop', 'ponytail', 'bun'] as const;
export type Hair = (typeof HAIRS)[number];

export const OUTFITS = ['casual', 'commuter', 'analyst'] as const;
export type Outfit = (typeof OUTFITS)[number];

/** Sizes and shapes the figure styles share, in the rig's drawing units. */
export const ARM = 15;
export const LEG = 19;
export const HEAD = 23;
export const SEAT_BAR = 9;

/** The stool under a seated figure. */
export const SEAT: readonly (readonly P[])[] = [
  [[52, 118], [52, 246]],
  [[52, 191], [108, 191]],
  [[104, 191], [104, 246]],
];

export const torso = (rig: Rig, neck: P): readonly P[] => [
  [neck[0] - 17, neck[1]],
  [neck[0] + 17, neck[1]],
  [rig.hip[0] + 14, rig.hip[1]],
  [rig.hip[0] - 14, rig.hip[1]],
];

export function trace(ctx: CanvasRenderingContext2D, points: readonly P[], close = false): void {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  if (close) ctx.closePath();
}

export function line(ctx: CanvasRenderingContext2D, points: readonly P[], width: number, color: string): void {
  trace(ctx, points);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
}
