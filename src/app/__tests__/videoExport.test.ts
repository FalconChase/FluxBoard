import { describe, expect, it } from 'vitest';
import { captureLayout, captureSize, DEFAULT_VIDEO_FORMAT } from '../videoExport';

describe('capture sizing', () => {
  it('starts new and opened boards in 16:9 widescreen', () => {
    expect(captureSize(DEFAULT_VIDEO_FORMAT, 600, 900, 1)).toEqual({ width: 1920, height: 1080 });
  });

  it('renders fixed formats at their exact output size whatever the window is', () => {
    expect(captureSize('short', 800, 600, 1)).toEqual({ width: 1080, height: 1920 });
    expect(captureSize('youtube', 333, 777, 2)).toEqual({ width: 1920, height: 1080 });
  });

  it('keeps the window format at screen resolution with even dimensions', () => {
    expect(captureSize('window', 801, 601, 1.25)).toEqual({ width: 1000, height: 750 });
  });

  it('maps the centered frame of the view onto the whole output', () => {
    const { scale, offsetX, offsetY } = captureLayout(1600, 960, { width: 1080, height: 1920 });
    expect(scale).toBeCloseTo(2);
    // A 540 x 960 frame centred in 1600 x 960 starts at x = 530.
    expect(offsetX).toBeCloseTo(-1060);
    expect(offsetY).toBeCloseTo(0);
  });
});
