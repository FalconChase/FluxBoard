import { describe, expect, it, vi } from 'vitest';
import { CHARACTER_ACTIONS } from '../../core/actions';
import { MOODS } from '../../core/nodes/mood';
import { actionRig, REST } from '../peopleRig';
import { HAIRS, PERSONA_NAMES, type FigureLook } from '../styles/figureParts';
import { blinking, paintStudio, PERSONAS, RIM, wardrobe, type StudioFace } from '../styles/studio';
import { svgPen } from '../styles/svgPen';

vi.stubGlobal('Image', class {});
const { STUDIO_CHARACTERS, characterShape, drawPerson, drawPersonFrame, presetLook } = await import('../people');

/** What the canvas painters fill with. */
const fills = (run: (ctx: CanvasRenderingContext2D) => void): string => {
  const { pen, svg } = svgPen();
  run(Object.assign(pen, { getTransform: () => ({ a: 1, b: 0 }), scale() {}, translate() {} }) as unknown as CanvasRenderingContext2D);
  return svg();
};

const draw = (rig = REST.stand, look?: FigureLook, face?: StudioFace, dark = false, width = 3): string => {
  const { pen, svg } = svgPen();
  paintStudio(pen, rig, '#14171c', dark, look, face, width);
  return svg();
};

describe('graphic studio figure', () => {
  it('offers the four presets and the other poses', () => {
    expect(STUDIO_CHARACTERS.map((c) => [characterShape(c.id), presetLook(c.id)?.persona])).toEqual([
      ['studio-stand', undefined],
      ['studio-stand', 'analyst'],
      ['studio-stand', 'founder'],
      ['studio-stand', 'saver'],
      ['studio-walk', undefined],
      ['studio-sit', undefined],
      ['studio-think', undefined],
    ]);
  });

  it('draws every action, preset and mood, the same way each time', () => {
    for (const action of CHARACTER_ACTIONS) {
      for (const persona of PERSONA_NAMES) {
        for (const mood of MOODS) {
          const out = draw(actionRig(action, 430), { persona }, { mood, ms: 500 });
          expect(out).not.toMatch(/NaN|Infinity/);
          expect(draw(actionRig(action, 430), { persona }, { mood, ms: 500 })).toBe(out);
        }
      }
    }
  });

  it('shows each mood on the face', () => {
    expect(new Set(MOODS.map((mood) => draw(REST.stand, {}, { mood }))).size).toBe(MOODS.length);
  });

  it('blinks on a fixed beat of the timeline', () => {
    expect(blinking(undefined)).toBe(false);
    expect([0, 139, 140, 3799, 3800].map(blinking)).toEqual([true, true, false, false, true]);
    expect(draw(REST.stand, {}, { ms: 10 })).not.toBe(draw(REST.stand, {}, { ms: 1000 }));
    expect(draw(REST.stand, {}, { ms: 1000 })).toBe(draw(REST.stand));
  });

  it('leaves the face off a figure too small to read', () => {
    expect(draw(REST.stand, {}, { mood: 'sad' }, false, 30)).toBe(draw(REST.stand, {}, { mood: 'happy' }, false, 30));
  });

  it('dresses each preset, and takes chosen colours and hair', () => {
    expect(new Set(PERSONA_NAMES.map((persona) => draw(REST.stand, { persona }))).size).toBe(PERSONA_NAMES.length);
    expect(new Set(HAIRS.map((hair) => draw(REST.stand, { hair }))).size).toBe(HAIRS.length);
    const out = draw(REST.stand, { top: '#010203', bottom: '#040506', skin: '#070809', hairColor: '#0a0b0c' });
    for (const colour of ['#010203', '#040506', '#070809', '#0a0b0c']) expect(out).toContain(`fill="${colour}"`);
    expect(wardrobe({ persona: 'saver' })).toEqual({ ...PERSONAS.saver, persona: 'saver' });
  });

  it('keeps a preset colour on a character, whatever the board inks with', () => {
    const out = fills((ctx) => drawPersonFrame(ctx, { rig: REST.stand, style: 'studio', pose: 'stand', mood: 'neutral', ink: '#ece7da', paper: '#15181d' }));
    expect(out).toContain(`fill="${PERSONAS.investor.top}"`);
  });

  it('lets a bright path type tint the top', () => {
    expect(fills((ctx) => drawPerson(ctx, 'studio-walk', 20, '#f2a93c'))).toContain('fill="#f2a93c"');
    expect(fills((ctx) => drawPerson(ctx, 'studio-walk', 20, '#111827'))).toContain(`fill="${PERSONAS.investor.top}"`);
  });

  it('rims the figure only on a dark board', () => {
    expect(draw(REST.stand, {}, {}, true)).toContain(RIM);
    expect(draw()).not.toContain(RIM);
  });
});
