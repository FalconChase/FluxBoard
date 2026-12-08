import { describe, expect, it } from 'vitest';
import { commuteActors, commuteLines, peopleMap, snapHome, stationRect, STATION_W, type Board } from '../commute';
import { newWalkway } from '../crowd';

const board = (): Board => ({
  stations: [
    { id: 'h1', position: { x: 0, y: 0 }, config: { sector: 'residential', tasks: ['shop'] } },
    { id: 'h2', position: { x: STATION_W, y: 0 }, config: { sector: 'residential' } },
    { id: 'shop', position: { x: 400, y: 0 }, config: { sector: 'commercial' } },
  ],
  walkways: [{ ...newWalkway(), id: 'p', position: { x: 0, y: 0 }, points: [{ x: 0, y: 0 }, { x: 400, y: 0 }] }],
});

describe('the commute', () => {
  it('joins chambers by their paths, and touching homes by an inner door', () => {
    expect(commuteLines(board()).map((l) => [l.a, l.b])).toEqual([['h1', 'shop'], ['h1', 'h2']]);
  });

  it('ends each path at a chamber wall', () => {
    const line = commuteLines(board())[0]!;
    expect(line.route[0]!.x).toBe(stationRect({ x: STATION_W, y: 0 }).x + STATION_W);
    expect(line.route.at(-1)!.x).toBe(stationRect({ x: 400, y: 0 }).x);
  });

  it('spawns one worker per home and nowhere else', () => {
    expect(peopleMap(board(), 0.4).workers.map((w) => w.home)).toEqual(['h1', 'h2']);
    expect(commuteActors(board(), {}, 0, 0.4)).toHaveLength(2);
  });

  it('snaps up to four homes into a block', () => {
    const homes = [{ x: 0, y: 0 }];
    for (let i = 1; i < 4; i++) homes.push(snapHome({ x: i * STATION_W + 10, y: 5 }, homes)!);
    expect(homes.map((h) => h.x)).toEqual([0, 1, 2, 3].map((i) => i * STATION_W));
    expect(snapHome({ x: 4 * STATION_W + 10, y: 0 }, homes)).toBeUndefined();
  });
});
