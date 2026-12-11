import { describe, expect, it } from 'vitest';
import { FloorLayout, type NodePose } from '../floorLayout';

function board(): FloorLayout {
  const floor = new FloorLayout();
  floor.setNodePosition('a', { x: 0, y: 0 });
  floor.setNodePosition('b', { x: 200, y: 0 });
  floor.setNodePosition('c', { x: 200, y: 200 });
  floor.setEdgeCurve('ab', 'a', 'b');
  floor.setEdgeCurve('ac', 'a', 'c', 0.3);
  return floor;
}

const pose = (x: number, y: number, scale = 1, rotation = 0): NodePose => ({ x, y, scale, rotation, opacity: 1 });

describe('posed view', () => {
  it('is the resting board, same objects, when nothing is posed', () => {
    const floor = board();
    floor.setPose(new Map(), new Map());
    expect(floor.getShownCurve('ab')).toBe(floor.getEdgeCurve('ab'));
    expect(floor.getShownPosition('a')).toEqual({ x: 0, y: 0 });
  });

  it('keeps paths on their ports as a node moves and grows, without touching rest', () => {
    const floor = board();
    const restLength = floor.getEdgeCurve('ab')!.totalLength;
    const anchors = floor.getEdgeAnchors('ab')!;
    floor.setPose(new Map([['b', pose(400, 100, 2)]]), new Map());
    const end = floor.getShownCurve('ab')!.getPointAtProgress(1);
    const port = floor.getAnchorPoint('b', anchors.targetAnchor)!;
    expect(end.x).toBeCloseTo(400 + (port.x - 200) * 2);
    expect(end.y).toBeCloseTo(100 + (port.y - 0) * 2);
    expect(floor.getNodePosition('b')).toEqual({ x: 200, y: 0 });
    expect(floor.getEdgeCurve('ab')!.totalLength).toBe(restLength);
    expect(floor.getShownCurve('ac')).toBe(floor.getEdgeCurve('ac'));
  });

  it('bends a straight path and leaves it straight at zero', () => {
    const floor = board();
    floor.setPose(new Map([['b', pose(300, 0)]]), new Map());
    const straight = floor.getShownCurve('ab')!;
    const [from, mid, to] = [0, 0.5, 1].map((t) => straight.getPointAtProgress(t));
    expect(mid!.y).toBeCloseTo((from!.y + to!.y) / 2);
    floor.setPose(new Map(), new Map([['ab', 0.5]]));
    expect(Math.abs(floor.getShownCurve('ab')!.getPointAtProgress(0.5).y)).toBeGreaterThan(20);
  });

  it('stretches routed paths between the posed ports', () => {
    const floor = board();
    floor.setEdgeRouteKind('ac', 'pcb');
    floor.setPose(new Map([['c', pose(300, 200)]]), new Map());
    const anchors = floor.getEdgeAnchors('ac')!;
    const port = floor.getAnchorPoint('c', anchors.targetAnchor)!;
    const end = floor.getShownCurve('ac')!.getPointAtProgress(1);
    expect(end.x).toBeCloseTo(port.x + 100);
    expect(end.y).toBeCloseTo(port.y);
  });
});
