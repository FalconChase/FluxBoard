import { describe, expect, it } from 'vitest';
import { captionRect, defaultFrame, frameHandles, pannedOffsets, pictureRect, shapeSize, toFrameLocal } from '../mediaFrameSkin';

describe('media frames', () => {
  it('takes the proportions of its shape', () => {
    expect(shapeSize('cutout', 200, 0.5)).toEqual({ width: 200, height: 400 });
    expect(shapeSize('oval', 200, 3)).toEqual({ width: 200, height: 200 });
    expect(shapeSize('book', 200, 1)).toEqual({ width: 200, height: 300 });
  });

  it('covers a cropped shape and keeps it covered however far it is panned', () => {
    const frame = { ...defaultFrame('oval', 100, 2), offsetX: 1 };
    const r = pictureRect(frame, 400, 200);
    expect(r).toEqual({ x: -50, y: -50, w: 200, h: 100 });
    expect(pictureRect({ ...frame, offsetX: -5 }, 400, 200).x).toBe(-150);
  });

  it('shows the whole picture when fitted inside', () => {
    const r = pictureRect(defaultFrame('cutout', 100, 0.5), 50, 100);
    expect(r).toEqual({ x: -50, y: -100, w: 100, h: 200 });
  });

  it('turns a drag into offsets only where the picture has room', () => {
    const frame = defaultFrame('oval', 100, 2);
    expect(pannedOffsets(frame, 400, 200, 25, 25)).toEqual({ offsetX: 0.5, offsetY: 0 });
  });

  it('puts the pill over the bottom edge and plain text below it', () => {
    const frame = defaultFrame('book', 200, 1);
    expect(captionRect(frame, 60).y).toBeLessThan(frame.height / 2);
    expect(captionRect({ ...frame, captionStyle: 'under' }, 60).y).toBeGreaterThan(frame.height / 2);
  });

  it('finds a point on a turned frame', () => {
    const quarter = Math.PI / 2;
    const handles = frameHandles({ x: 10, y: 10 }, 20, 40, quarter);
    const local = toFrameLocal(handles.corners[0]!, { x: 10, y: 10 }, quarter, 2);
    expect(local.x).toBeCloseTo(-10);
    expect(local.y).toBeCloseTo(-20);
  });
});
