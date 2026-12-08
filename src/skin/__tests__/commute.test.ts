import { describe, expect, it } from 'vitest';
import { building, snapPiece, type Piece } from '../building';
import { commuteActors, commuteLines, peopleMap, piecesOf, stationRect, STATION_W, type Board } from '../commute';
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
    expect(commuteLines(board()).map((l) => [l.a, l.b])).toEqual([['h2', 'shop'], ['h1', 'h2']]);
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

  it('snaps up to four homes into a row', () => {
    const homes: Piece[] = [{ id: '0', position: { x: 0, y: 0 }, lift: false }];
    for (let i = 1; i < 4; i++) homes.push({ id: `${i}`, position: snapPiece({ id: `${i}`, position: { x: i * STATION_W + 10, y: 5 }, lift: false }, homes)!, lift: false });
    expect(homes.map((h) => h.position.x)).toEqual([0, 1, 2, 3].map((i) => i * STATION_W));
    expect(snapPiece({ id: '4', position: { x: 4 * STATION_W + 10, y: 0 }, lift: false }, homes)).toBeUndefined();
  });
});

describe('a building with an elevator', () => {
  const tower = (lift: boolean): Board => ({
    stations: [
      { id: 'ground', position: { x: 0, y: 0 }, config: { sector: 'residential' } },
      { id: 'upper', position: { x: 0, y: -90 }, config: { sector: 'residential', tasks: ['shop'] } },
      ...(lift ? [{ id: 'lift', position: { x: 85, y: 0 }, config: { sector: 'elevator' } }] : []),
      { id: 'shop', position: { x: 500, y: 0 }, config: { sector: 'commercial' } },
    ],
    walkways: [{ ...newWalkway(), id: 'p', position: { x: 0, y: 0 }, points: [{ x: 0, y: -90 }, { x: 500, y: 0 }] }],
  });

  it('leaves from the ground floor, past the shaft', () => {
    const line = commuteLines(tower(true)).find((l) => l.walkway.id === 'p')!;
    expect(line.a).toBe('ground');
    expect(line.route[0]).toEqual({ x: 115, y: 40 });
  });

  it('joins the floors only by the elevator', () => {
    expect(commuteLines(tower(false)).map((l) => l.walkway.id)).toEqual(['p']);
    expect(commuteLines(tower(true)).map((l) => l.walkway.id)).toContain('lift:lift:ground:upper');
  });

  it('carries a worker down in the cab', () => {
    const workers = { 'home:upper': { home: 'upper', goal: 'shop', tasks: ['shop'], step: 0, now: { kind: 'walk' as const, link: 'lift:lift:ground:upper', from: 'upper', to: 'ground', since: 0, ticks: 10 } } };
    const rider = commuteActors(tower(true), workers, 5, 0.4).find((a) => a.key === 'home:upper')!;
    expect(rider.x).toBe(85);
    expect(rider.cab).toEqual({ lift: 'lift', y: rider.y });
    expect(rider.y).toBeGreaterThan(-50);
    expect(rider.y).toBeLessThan(40);
  });

  it('moves as one block', () => {
    expect(building('upper', piecesOf(tower(true).stations)).map((p) => p.id).sort()).toEqual(['ground', 'lift', 'upper']);
  });
});
