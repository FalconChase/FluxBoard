import { describe, expect, it } from 'vitest';
import { BACKDROP_DEFAULTS, BACKDROP_LIMITS, CORNERS, backdropBox, backdropPicture, backdropSettings, blueprintSvg, cornerAt, cornerPoint, inBox, pictureAspect, resizeFromCorner } from '../backdrop';
import { CustomIconLibrary } from '../customIconLibrary';
import { MAPS, findMap } from '../maps';
import { findPicture } from '../reactiveCharacter';
import { INK_ON_PAPER, svgFromDataUrl, svgToDataUrl } from '../reactiveSvg';

const settings = backdropSettings({ width: 800 });
/** A downloaded country map: its own colours, no viewBox. */
const country = '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><style>.a{fill:#000}</style><path class="a" style="fill:#123456" d="M0 0H300V200Z"/></svg>';

describe('the map pack', () => {
  it('has the five built-in maps, inked with currentColor', () => {
    expect(MAPS.map((m) => m.name)).toEqual(['World', 'Philippines', 'United States', 'Japan', 'Thailand']);
    for (const map of MAPS) {
      const svg = svgFromDataUrl(map.dataUrl)!;
      expect(svg).toContain('stroke="currentColor"');
      expect(svg).toContain('class="guide"');
      expect(svg).not.toMatch(/NaN|undefined/);
      // Every coastline point lands inside the drawing.
      const [, , w, h] = /viewBox="([^"]*)"/.exec(svg)![1]!.split(' ').map(Number);
      const land = /<path d="([^"]*)" fill="none" fill-rule/.exec(svg)![1]!;
      const points = land.split(/[MLZ]/).filter(Boolean).map((p) => p.split(' ').map(Number));
      expect(points.length).toBeGreaterThan(80);
      for (const [x, y] of points) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(w!);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(h!);
      }
    }
  });

  it('is found like any other built-in picture', () => {
    expect(findPicture(new CustomIconLibrary(), 'map-usa')).toBe(findMap('map-usa'));
  });
});

describe('backdrop settings', () => {
  it('fills in defaults and keeps values in range', () => {
    expect(settings).toEqual({ width: 800, locked: false, restyle: true, ...BACKDROP_DEFAULTS });
    expect(backdropSettings({ width: 1, lineOpacity: 7, fillOpacity: -1, tint: 'red' })).toMatchObject({ width: BACKDROP_LIMITS.minW, lineOpacity: 1, fillOpacity: 0, tint: BACKDROP_DEFAULTS.tint });
  });

  it('centres the board box on its position', () => {
    const box = backdropBox({ x: 100, y: 50 }, { width: 400 }, 2);
    expect(box).toEqual({ x: -100, y: -50, w: 400, h: 200 });
    expect(inBox(box, { x: 0, y: 0 })).toBe(true);
    expect(inBox(box, { x: 301, y: 0 })).toBe(false);
  });
});

describe('grabbing a scaled map', () => {
  const aspect = pictureAspect(MAPS[0]!.dataUrl)!;

  it('knows the picture’s shape before it loads', () => {
    expect(aspect).toBeCloseTo(1000 / 389);
    expect(pictureAspect(svgToDataUrl(country))).toBeCloseTo(1.5);
    expect(pictureAspect('data:image/png;base64,AAAA')).toBeUndefined();
  });

  it('takes the whole rectangle, empty ocean included, at any width', () => {
    for (const width of [BACKDROP_LIMITS.minW, 900, 3000, BACKDROP_LIMITS.maxW]) {
      const box = backdropBox({ x: 40, y: -25 }, { width }, aspect);
      for (const fx of [0, 0.01, 0.35, 0.5, 0.99, 1]) {
        for (const fy of [0, 0.01, 0.5, 0.99, 1]) expect(inBox(box, { x: box.x + box.w * fx, y: box.y + box.h * fy })).toBe(true);
      }
      expect(inBox(box, { x: box.x - 1, y: box.y })).toBe(false);
      expect(inBox(box, { x: box.x + box.w / 2, y: box.y + box.h + 1 })).toBe(false);
    }
  });

  it('has a handle on each of the four corners', () => {
    const box = { x: 0, y: 0, w: 400, h: 200 };
    for (const corner of CORNERS) {
      const at = cornerPoint(box, corner);
      expect(cornerAt(box, { x: at.x + 6, y: at.y - 6 }, 14)).toBe(corner);
    }
    expect(cornerAt(box, { x: 200, y: 100 }, 14)).toBeUndefined();
    expect(cornerAt(box, { x: 200, y: 0 }, 14)).toBeUndefined();
  });

  it('resizes from any corner with the opposite one pinned', () => {
    const start = { x: -200, y: -100, w: 400, h: 200 };
    const opposite = { nw: 'se', ne: 'sw', sw: 'ne', se: 'nw' } as const;
    for (const corner of CORNERS) {
      const from = cornerPoint(start, corner);
      // Twice as far from the middle on both axes.
      const { width, position } = resizeFromCorner(start, corner, { x: from.x * 3, y: from.y * 3 });
      expect(width).toBe(800);
      const box = backdropBox(position, { width }, 2);
      expect(cornerPoint(box, opposite[corner])).toEqual(cornerPoint(start, opposite[corner]));
    }
  });

  it('stops at the smallest width, even dragged past the pinned corner', () => {
    const start = { x: 0, y: 0, w: 400, h: 200 };
    expect(resizeFromCorner(start, 'se', { x: -900, y: -900 })).toEqual({ width: BACKDROP_LIMITS.minW, position: { x: 40, y: 20 } });
    expect(resizeFromCorner(start, 'se', { x: 1e6, y: 0 }).width).toBe(BACKDROP_LIMITS.maxW);
  });
});

describe('restyling an SVG', () => {
  it('redraws any country map in ink and tint, sized from width and height', () => {
    const out = blueprintSvg(country, '#101010', { ...settings, lineOpacity: 0.4, fillOpacity: 0.2, tint: '#ff0000' })!;
    expect(out).toContain('viewBox="0 0 300 200"');
    expect(out).toContain('width="2000" height="1333"');
    expect(out).toContain('fill:#ff0000!important;fill-opacity:0.2!important');
    expect(out).toContain('stroke:#101010!important;stroke-opacity:0.4!important');
    // After the file's own styles, so it wins over them.
    expect(out.lastIndexOf('<style>')).toBeGreaterThan(out.indexOf('<path'));
    expect(out.endsWith('</svg>')).toBe(true);
  });

  it('gives up on a file with no size', () => {
    expect(blueprintSvg('<svg xmlns="http://www.w3.org/2000/svg"></svg>', '#000000', settings)).toBeUndefined();
  });

  it('takes the board’s ink, and can leave a file’s own colours alone', () => {
    const light = backdropPicture(MAPS[0]!.dataUrl, { width: 900 }, { ink: '#ece7da', paper: '#000000' });
    expect(svgFromDataUrl(light.url)).not.toContain('currentColor');
    expect(svgFromDataUrl(light.url)).toContain('#ece7da');
    expect(light.alpha).toBe(1);
    const own = svgToDataUrl(country);
    expect(backdropPicture(own, { width: 900, restyle: false, lineOpacity: 0.3 }, INK_ON_PAPER)).toEqual({ url: own, alpha: 0.3 });
    expect(backdropPicture('data:image/png;base64,AAAA', { width: 900 }, INK_ON_PAPER).alpha).toBe(BACKDROP_DEFAULTS.lineOpacity);
  });
});
