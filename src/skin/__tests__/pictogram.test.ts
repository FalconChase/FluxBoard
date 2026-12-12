import { describe, expect, it } from 'vitest';
import { actionRig, joints, REST, travellerRig, GROUND, type Rig } from '../peopleRig';
import type { FigureLook } from '../styles/figureParts';
import { foot, hand, lighten, paintPictogram } from '../styles/pictogram';

/** A context that writes down what it is asked to draw. */
function recorder(mirrored = false) {
  const ops: string[] = [];
  const target: Record<string, unknown> = { globalAlpha: 1 };
  const ctx = new Proxy(target, {
    get: (t, key: string) => {
      if (key === 'getTransform') return () => ({ a: mirrored ? -1 : 1 });
      if (key in t) return t[key];
      return (...args: unknown[]) => ops.push(`${key}(${args.map((v) => (typeof v === 'number' ? v.toFixed(2) : String(v))).join(',')})`);
    },
    set: (t, key: string, value) => {
      t[key] = value;
      ops.push(`${key}=${String(value)}`);
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, ops };
}

const draw = (rig: Rig, look?: FigureLook, dark = false, mirrored = false): string[] => {
  const r = recorder(mirrored);
  paintPictogram(r.ctx, rig, '#1f2937', look, dark);
  return r.ops;
};
const inks = (ops: string[]): Set<string> => new Set(ops.filter((o) => /^(stroke|fill)Style=/.test(o)).map((o) => o.split('=')[1]!));

describe('pictogram look', () => {
  it('draws one flat ink until something is asked for', () => {
    expect(inks(draw(REST.stand))).toEqual(new Set(['#1f2937']));
    expect(draw(REST.stand, {})).toEqual(draw(REST.stand));
    expect(draw(REST.stand).some((o) => o.startsWith('ellipse') || o.startsWith('translate'))).toBe(false);
  });

  it('splits the top from the trousers', () => {
    expect(inks(draw(REST.stand, { ink: '#000000', top: '#aa0000', bottom: '#00aa00' }))).toEqual(new Set(['#000000', '#aa0000', '#00aa00']));
  });

  it('adds two hands and two feet', () => {
    const strokes = (look: FigureLook): number => draw(REST.stand, look).filter((o) => o.startsWith('stroke(')).length;
    expect(strokes({ hands: true }) - strokes({})).toBe(2);
    expect(strokes({ feet: true }) - strokes({})).toBe(2);
  });

  it('lights the same side of a mirrored figure', () => {
    const offset = (mirrored: boolean): string => draw(REST.stand, { depth: true }, true, mirrored).find((o) => o.startsWith('translate'))!;
    expect(offset(false)).toBe('translate(-3.00,-2.50)');
    expect(offset(true)).toBe('translate(3.00,-2.50)');
  });

  it('keeps hands on the wrists and boots off the floor in every action', () => {
    const rigs = (['walk', 'run', 'jump', 'dance', 'point', 'celebrate'] as const).flatMap((a) => [0, 200, 450, 700, 1100].map((ms) => actionRig(a, ms)));
    rigs.push(travellerRig('walk', { walk: 1, phase: 0.3, ms: 0 }));
    for (const rig of rigs) {
      const at = joints(rig);
      for (const arm of [at.armBack, at.armFront]) {
        const [from, to] = hand(arm);
        expect(Math.hypot(from[0] - arm[2][0], from[1] - arm[2][1])).toBeLessThan(2);
        expect(Math.hypot(to[0] - arm[2][0], to[1] - arm[2][1])).toBeCloseTo(8);
      }
      for (const [leg, side] of [[at.legBack, -1], [at.legFront, 1]] as const) {
        const [heel, toe] = foot(rig, leg, side);
        expect(toe[1]).toBeLessThanOrEqual(Math.max(heel[1], GROUND + 1) + 0.001);
      }
    }
  });

  it('turns the boots out when seen from the front', () => {
    const at = joints(REST.stand);
    const front: Rig = { ...REST.stand, spread: [27, 27] };
    expect(foot(front, at.legBack, -1)[1][0]).toBeLessThan(at.legBack[2][0]);
    expect(foot(front, at.legFront, 1)[1][0]).toBeGreaterThan(at.legFront[2][0]);
  });

  it('lightens a hex colour and leaves anything else alone', () => {
    expect(lighten('#000000', 0.5)).toBe('#808080');
    expect(lighten('red', 0.5)).toBe('red');
  });
});
