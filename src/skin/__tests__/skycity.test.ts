import { describe, expect, it } from 'vitest';
import { builtinTemplates } from '../../app/builtinTemplates';
import { building } from '../building';
import { commuteLines, piecesOf, wallsOf, type Board } from '../commute';
import { islands } from '../skyDraw';

const saved = () => builtinTemplates().find((t) => t.name === 'SkyCity')!.saved;

const board = (): Board => {
  const s = saved();
  return {
    sky: true,
    stations: s.nodes.flatMap((n) => (n.kind === 'station' ? [{ id: n.id, position: s.nodePositions[n.id]!, config: n.config }] : [])),
    walkways: (s.annotations ?? []).flatMap((a) => (a.walkway ? [{ ...a.walkway, id: a.id, position: a.position }] : [])),
  };
};

describe('SkyCity', () => {
  it('joins different sectors into one building, never a farm', () => {
    const pieces = piecesOf(board().stations);
    expect(building('shop', pieces).map((p) => p.id).sort()).toEqual(['lift2', 'payroll', 'shop']);
    expect(pieces.map((p) => p.id)).not.toContain('farm');
  });

  it('stands on three islands', () => {
    expect(islands(wallsOf(board().stations))).toHaveLength(3);
  });

  it('walks only on the level', () => {
    for (const line of commuteLines(board())) {
      if (line.walkway.id.startsWith('tpl-walk')) expect(line.route[0]!.y).toBe(line.route.at(-1)!.y);
    }
    const slope: Board = {
      sky: true,
      stations: board().stations,
      walkways: [{ ...board().walkways[0]!, id: 'up', position: { x: 0, y: 0 }, points: [{ x: -520, y: 170 }, { x: -60, y: 0 }] }],
    };
    expect(commuteLines(slope).map((l) => l.walkway.id)).not.toContain('up');
  });

  it('is built the same every time', () => {
    expect(saved()).toEqual(saved());
  });
});
