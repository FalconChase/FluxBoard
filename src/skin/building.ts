import type { Point } from './crowd';
import type { Wall } from './track';

/**
 * Homes and elevators that share walls make one building. This is the geometry
 * of that: what touches what, how far a shaft reaches, and where a piece
 * dropped nearby settles.
 */

export const ROOM_W = 110;
export const ROOM_H = 90;
export const LIFT_W = 60;
export const MAX_ROOMS_WIDE = 4;
export const MAX_FLOORS = 4;
/** How close a dropped piece must be to a free side to snap onto it. */
const SNAP_REACH = 40;

export interface Piece {
  id: string;
  position: Point;
  lift: boolean;
}

export const pieceRect = (p: Piece): Wall => {
  const w = p.lift ? LIFT_W : ROOM_W;
  return { x: p.position.x - w / 2, y: p.position.y - ROOM_H / 2, w, h: ROOM_H };
};

const near = (a: number, b: number): boolean => Math.abs(a - b) < 2;
const sharesSide = (a: Wall, b: Wall): boolean => near(a.x + a.w, b.x) || near(b.x + b.w, a.x);
const beside = (a: Wall, b: Wall): boolean => sharesSide(a, b) && Math.abs(a.y - b.y) < ROOM_H / 2;
const stacked = (a: Wall, b: Wall): boolean => Math.abs(a.x - b.x) < ROOM_W / 2 && (near(a.y + a.h, b.y) || near(b.y + b.h, a.y));

/** A shaft reaches every floor stacked against it, from its own up and down. */
export function shaftOf(lift: Piece, pieces: readonly Piece[]): { rect: Wall; rooms: Piece[] } {
  const own = pieceRect(lift);
  let top = own.y;
  let bottom = own.y + own.h;
  const rooms: Piece[] = [];
  for (let grew = true; grew; ) {
    grew = false;
    for (const p of pieces) {
      if (p.lift || rooms.includes(p)) continue;
      const r = pieceRect(p);
      if (!sharesSide(own, r) || r.y > bottom + 2 || r.y + r.h < top - 2) continue;
      rooms.push(p);
      top = Math.min(top, r.y);
      bottom = Math.max(bottom, r.y + r.h);
      grew = true;
    }
  }
  return { rect: { x: own.x, y: top, w: own.w, h: bottom - top }, rooms };
}

/** Every piece of the building `id` belongs to, itself included. */
export function building(id: string, pieces: readonly Piece[]): Piece[] {
  const start = pieces.find((p) => p.id === id);
  if (!start) return [];
  const touches = (a: Piece, b: Piece): boolean => {
    if (a.lift) return !b.lift && shaftOf(a, pieces).rooms.includes(b);
    if (b.lift) return shaftOf(b, pieces).rooms.includes(a);
    return beside(pieceRect(a), pieceRect(b)) || stacked(pieceRect(a), pieceRect(b));
  };
  const found = [start];
  for (let i = 0; i < found.length; i++) {
    for (const p of pieces) if (!found.includes(p) && touches(found[i]!, p)) found.push(p);
  }
  return found;
}

const overlaps = (a: Wall, b: Wall): boolean => a.x < b.x + b.w - 2 && b.x < a.x + a.w - 2 && a.y < b.y + b.h - 2 && b.y < a.y + a.h - 2;

/** Where a piece dropped at its position should sit to share a wall. */
export function snapPiece(piece: Piece, others: readonly Piece[]): Point | undefined {
  let best: { at: Point; far: number } | undefined;
  for (const other of others) {
    if (piece.lift && other.lift) continue;
    const reach = ((piece.lift ? LIFT_W : ROOM_W) + (other.lift ? LIFT_W : ROOM_W)) / 2;
    const { x, y } = other.position;
    const spots = [{ x: x - reach, y }, { x: x + reach, y }];
    if (!piece.lift && !other.lift) spots.push({ x, y: y - ROOM_H }, { x, y: y + ROOM_H });
    for (const at of spots) {
      const far = Math.hypot(at.x - piece.position.x, at.y - piece.position.y);
      if (far > SNAP_REACH || (best && far >= best.far)) continue;
      const placed = { ...piece, position: at };
      if (others.some((o) => overlaps(pieceRect(placed), o.lift ? shaftOf(o, others).rect : pieceRect(o)))) continue;
      const homes = building(piece.id, [...others, placed]).filter((p) => !p.lift);
      const wide = homes.filter((p) => near(p.position.y, at.y)).length;
      const floors = new Set(homes.map((p) => Math.round(p.position.y / ROOM_H))).size;
      if (wide > MAX_ROOMS_WIDE || floors > MAX_FLOORS) continue;
      best = { at, far };
    }
  }
  return best?.at;
}
