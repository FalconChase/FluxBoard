import { describe, expect, it, vi } from 'vitest';
import { CHARACTER_ACTIONS } from '../../core/actions';
import { actionRig, REST } from '../peopleRig';
import { contourWidth } from '../styles/architectural';
import { isDark, paintEditorial } from '../styles/editorial';
import { HAIRS, ROLES, type FigureLook } from '../styles/figureParts';
import { svgPen } from '../styles/svgPen';

vi.stubGlobal('Image', class {});
const { EDITORIAL_CHARACTERS, characterShape, personInk, presetLook } = await import('../people');

const draw = (rig = REST.stand, look?: FigureLook, paper = '#ffffff', ink = '#1e242b'): string => {
  const { pen, svg } = svgPen();
  paintEditorial(pen, rig, ink, paper, look);
  return svg();
};
const colours = (svg: string): Set<string> => new Set([...svg.matchAll(/(?:fill|stroke)="(#[0-9a-f]+)"/g)].map((m) => m[1]!));

describe('editorial figure', () => {
  it('offers the four presets and the other poses', () => {
    expect(EDITORIAL_CHARACTERS.map((c) => [characterShape(c.id), presetLook(c.id)?.role])).toEqual([
      ['editorial-stand', undefined],
      ['editorial-stand', 'banker'],
      ['editorial-stand', 'worker'],
      ['editorial-stand', 'advisor'],
      ['editorial-walk', undefined],
      ['editorial-sit', undefined],
      ['editorial-think', undefined],
    ]);
  });

  it('draws every action in every preset and hair, the same way each time', () => {
    for (const action of CHARACTER_ACTIONS) {
      for (const role of ROLES) {
        for (const hair of HAIRS) {
          const out = draw(actionRig(action, 430), { role, hair });
          expect(out).not.toMatch(/NaN|Infinity/);
          expect(draw(actionRig(action, 430), { role, hair })).toBe(out);
        }
      }
    }
  });

  it('tells the presets and hair apart', () => {
    expect(new Set(ROLES.map((role) => draw(REST.stand, { role }))).size).toBe(ROLES.length);
    expect(new Set(HAIRS.map((hair) => draw(REST.stand, { hair }))).size).toBe(HAIRS.length);
    expect(draw(REST.stand)).toBe(draw(REST.stand, { role: 'borrower', hair: 'sidePart' }));
  });

  it('washes only clothes and hair, in sage or slate by the board', () => {
    expect(colours(draw())).toEqual(new Set(['#1e242b', '#ffffff', '#a8afa6', '#9aa398']));
    expect(colours(draw(REST.stand, {}, '#15181d', '#eae6df'))).toEqual(new Set(['#eae6df', '#15181d', '#46514a', '#5a675e']));
    expect(colours(draw(REST.stand, { wash: '#aa5500' }))).toEqual(new Set(['#1e242b', '#ffffff', '#aa5500']));
  });

  it('keeps a two pixel line', () => {
    expect(contourWidth(1, 2) * 1).toBeCloseTo(2);
    expect(contourWidth(0.1, 2) * 0.1).toBeCloseTo(1.25);
  });

  it('takes charcoal or cream from the board', () => {
    expect(personInk('editorial-walk', '#111827', { ink: '#1f2430', paper: '#ffffff' })).toBe('#1e242b');
    expect(personInk('editorial-walk', '#111827', { ink: '#ece7da', paper: '#15181d' })).toBe('#eae6df');
  });

  it('counts a tinted badge as light', () => {
    expect(isDark('#dcfce7')).toBe(false);
    expect(isDark('#15181d')).toBe(true);
  });
});
