import { describe, expect, it, vi } from 'vitest';
import { CHARACTER_ACTIONS } from '../../core/actions';
import { actionRig, REST } from '../peopleRig';
import { contourWidth, paintArchitectural } from '../styles/architectural';
import { OUTFITS, type Outfit } from '../styles/figureParts';
import { svgPen } from '../styles/svgPen';

vi.stubGlobal('Image', class {});
const { ARCHITECTURAL_CHARACTERS, characterShape, personInk } = await import('../people');

const draw = (rig = REST.stand, outfit?: Outfit, ink = '#1e293b', paper = '#ffffff'): string => {
  const { pen, svg } = svgPen();
  paintArchitectural(pen, rig, ink, paper, outfit);
  return svg();
};
/** Every coordinate written, as [x, y] of each path command's end point. */
const ys = (svg: string): number[] => [...svg.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[2]));

describe('architectural figure', () => {
  it('can be picked, in every pose', () => {
    expect(ARCHITECTURAL_CHARACTERS.map((c) => characterShape(c.id))).toEqual(['architectural-stand', 'architectural-walk', 'architectural-sit', 'architectural-think']);
    expect(decodeURIComponent(ARCHITECTURAL_CHARACTERS[0]!.dataUrl)).toContain('state-neutral');
  });

  it('draws every action in every outfit, the same way each time', () => {
    for (const action of CHARACTER_ACTIONS) {
      for (const outfit of OUTFITS) {
        const out = draw(actionRig(action, 430), outfit);
        expect(out).not.toMatch(/NaN|Infinity/);
        expect(draw(actionRig(action, 430), outfit)).toBe(out);
      }
    }
  });

  it('uses only the ink and the board colour', () => {
    const out = draw(REST.walk, 'commuter', '#e2e8f0', '#15181d');
    expect(new Set([...out.matchAll(/(?:fill|stroke)="(#[0-9a-f]+)"/g)].map((m) => m[1]))).toEqual(new Set(['#e2e8f0', '#15181d']));
  });

  it('stands about seven heads tall', () => {
    const all = ys(draw());
    const height = Math.max(...all) - Math.min(...all);
    expect(height / (30 * 1.08)).toBeGreaterThan(6.6);
    expect(height / (30 * 1.08)).toBeLessThan(7.6);
  });

  it('dresses each outfit differently', () => {
    expect(new Set(OUTFITS.map((o) => draw(REST.stand, o))).size).toBe(OUTFITS.length);
    expect(draw(REST.stand)).toBe(draw(REST.stand, 'casual'));
  });

  it('keeps a thin contour: 1.6 pixels, lighter when small', () => {
    expect(contourWidth(1) * 1).toBeCloseTo(1.6);
    expect(contourWidth(0.3) * 0.3).toBeCloseTo(1.35);
    expect(contourWidth(0.1) * 0.1).toBeCloseTo(1);
    expect(contourWidth(4) * 4).toBeCloseTo(1.6);
  });

  it('takes charcoal or off-white from the board, and keeps a chosen colour', () => {
    const light = { ink: '#1f2430', paper: '#ffffff' };
    const dark = { ink: '#ece7da', paper: '#15181d' };
    expect(personInk('architectural-stand', '#111827', light)).toBe('#1e293b');
    expect(personInk('architectural-stand', '#111827', dark)).toBe('#e2e8f0');
    expect(personInk('architectural-stand', '#f2a93c', dark)).toBe('#f2a93c');
  });
});
