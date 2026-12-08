import { describe, expect, it } from 'vitest';
import { FloorLayout } from '../floorLayout';

const board = (): FloorLayout => {
  const layout = new FloorLayout();
  layout.isChamber = (id) => id.startsWith('c');
  layout.setNodePosition('c1', { x: 0, y: 0 });
  layout.setNodePosition('c2', { x: 300, y: 0 });
  return layout;
};

describe('chamber route ports', () => {
  const vertical = (layout: FloorLayout): void => {
    const anchors = layout.getEdgeAnchors('e')!;
    for (const [id, port] of [['c1', anchors.sourceAnchor], ['c2', anchors.targetAnchor]] as const) {
      expect(layout.getAnchorPoint(id, port)!.y).toBe(-45);
    }
  };

  it('picks the ceiling for a new route between level chambers', () => {
    const layout = board();
    layout.setEdgeCurve('e', 'c1', 'c2');
    vertical(layout);
  });

  it('moves a saved side port to the ceiling', () => {
    const layout = board();
    layout.restoreEdgeCurve('e', 'c1', 0, 'c2', 4, 0);
    vertical(layout);
  });

  it('keeps even a saved bottom port on the ceiling', () => {
    const layout = board();
    layout.restoreEdgeCurve('e', 'c1', 2, 'c2', 1, 0);
    vertical(layout);
  });

  it('refuses to move an end onto a side wall', () => {
    const layout = board();
    layout.setEdgeCurve('e', 'c1', 'c2');
    expect(layout.reassignAnchor('e', 'source', 0)).toBe(false);
  });
});
