import { describe, expect, it } from 'vitest';
import type { Actor } from '../crowd';
import { doorOpening } from '../crowdDraw';
import { sharedDoors, track, type Wall } from '../track';

const left: Wall = { x: -55, y: -45, w: 110, h: 90 };
const right: Wall = { x: 345, y: 155, w: 110, h: 90 };
const raw = [{ x: 0, y: 0 }, { x: 400, y: 200 }];

describe('path tracks', () => {
  it('leaves and enters through the middle of a wall', () => {
    const { points, doors } = track(raw, [left, right]);
    expect(doors).toEqual([{ x: 55, y: 0, upright: true }, { x: 345, y: 200, upright: true }]);
    expect(points[0]).toEqual({ x: 55, y: 0 });
    expect(points.at(-1)).toEqual({ x: 345, y: 200 });
  });

  it('turns gently: no corner is sharper than a rounded step', () => {
    const { points } = track(raw, [left, right]);
    const heading = points.slice(1).map((p, i) => Math.atan2(p.y - points[i]!.y, p.x - points[i]!.x));
    for (let i = 1; i < heading.length; i++) expect(Math.abs(heading[i]! - heading[i - 1]!)).toBeLessThan(Math.PI / 4);
  });

  it('gives the same line every time', () => {
    expect(track(raw, [left, right])).toEqual(track(raw, [left, right]));
  });

  it('keeps a free end where it was dragged', () => {
    const { points, doors } = track([{ x: 0, y: 0 }, { x: 300, y: 0 }], []);
    expect(points).toEqual([{ x: 0, y: 0 }, { x: 300, y: 0 }]);
    expect(doors).toEqual([]);
  });
});

describe('chamber doors', () => {
  const home = (x: number): Wall => ({ x, y: -45, w: 110, h: 90, sides: true, home: true });
  const homes = [home(-55), home(55), home(165)];

  it('uses a side wall even when the other chamber is straight above', () => {
    const rooms: Wall[] = [{ ...left, sides: true }, { x: -55, y: -345, w: 110, h: 90, sides: true }];
    const { doors } = track([{ x: 0, y: 0 }, { x: 0, y: -300 }], rooms);
    expect(doors.map((d) => [d.x, d.upright])).toEqual([[55, true], [55, true]]);
  });

  it('takes a path from a middle home out through the end of the row', () => {
    const shop: Wall = { x: 445, y: -45, w: 110, h: 90, sides: true };
    expect(track([{ x: 110, y: 0 }, { x: 500, y: 0 }], [...homes, shop]).doors[0]).toEqual({ x: 275, y: 40, upright: true, style: 'sliding' });
  });

  it('puts an inner door in each shared wall', () => {
    expect(sharedDoors(homes).map((d) => d.x)).toEqual([55, 165]);
  });
});

describe('floor-level doors', () => {
  const door = { x: 100, y: 80, upright: true, style: 'sliding' as const };
  const walker = (x: number) => ({ key: 'w', x, y: 80, walking: true }) as Actor;

  it('stands chamber doors on the floor', () => {
    const rooms: Wall[] = [{ ...left, sides: true }, { ...right, sides: true }];
    expect(track(raw, rooms).doors.map((d) => d.y)).toEqual([40, 240]);
  });

  it('opens as a walker comes up and shuts behind them', () => {
    const openings = [0, 70, 100, 130, 200].map((x) => doorOpening(door, [walker(x)]));
    expect(openings[0]).toBe(0);
    expect(openings[2]).toBe(1);
    expect(openings[1]).toBeGreaterThan(0);
    expect(openings[4]).toBe(0);
  });
});
