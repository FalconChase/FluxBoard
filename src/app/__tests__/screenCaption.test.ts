import { describe, expect, it } from 'vitest';
import { captionFontPx, exportFrame, frameFraction, layoutCaption, screenScale, wrapText } from '../screenCaption';

/** Every character is 10 px wide. */
const measure = (s: string): number => s.length * 10;

describe('export frame', () => {
  it('is the centred crop for a fixed format and the whole view for window', () => {
    expect(exportFrame(1600, 960, 9 / 16)).toEqual({ x: 530, y: 0, w: 540, h: 960 });
    expect(exportFrame(1600, 960)).toEqual({ x: 0, y: 0, w: 1600, h: 960 });
  });
  it('sizes text from the short side, so both orientations match', () => {
    const tall = { x: 0, y: 0, w: 1080, h: 1920 };
    const wide = { x: 0, y: 0, w: 1920, h: 1080 };
    expect(screenScale(tall)).toBe(screenScale(wide));
    expect(captionFontPx(14, tall)).toBe(42);
  });
  it('clamps positions to the frame', () => {
    expect(frameFraction({ x: 100, y: 0, w: 200, h: 400 }, { x: 0, y: 500 })).toEqual({ x: 0, y: 1 });
  });
});

describe('wrapText', () => {
  it('wraps on words and keeps explicit line breaks', () => {
    expect(wrapText('where does money go\nnext', 100, measure)).toEqual(['where does', 'money go', 'next']);
  });
  it('splits a word that cannot fit', () => {
    expect(wrapText('abcdefgh', 30, measure)).toEqual(['abc', 'def', 'gh']);
  });
});

describe('layoutCaption', () => {
  const frame = { x: 100, y: 0, w: 200, h: 400 };

  it('wraps to the percentage width and centres on the anchor', () => {
    const l = layoutCaption({ position: { x: 0.5, y: 0.5 }, maxWidthPct: 0.5 }, 'where does money go', 20, frame, measure);
    expect(l.lines).toEqual(['where does', 'money go']);
    expect(l.box).toEqual({ x: 150, y: 175, w: 100, h: 50 });
  });
  it('grows downwards from the Top preset', () => {
    const l = layoutCaption({ position: { x: 0.5, y: 0.08 }, screenPreset: 'top' }, 'hi', 20, frame, measure);
    expect(l.box.y).toBeCloseTo(32);
  });
  it('keeps text inside the safe margins wherever it is anchored', () => {
    const l = layoutCaption({ position: { x: 1, y: 1 } }, 'hello', 20, frame, measure);
    expect(l.box.x + l.box.w).toBeCloseTo(290);
    expect(l.box.y + l.box.h).toBeCloseTo(380);
  });
});
