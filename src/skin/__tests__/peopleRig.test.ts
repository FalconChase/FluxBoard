import { describe, expect, it } from 'vitest';
import { MOODS } from '../../core/nodes/mood';
import { GROUND, PERSON_POSES, REST, blend, characterRig, joints, resting, travellerRig, walking, type Rig } from '../peopleRig';
import { LINE_CHARACTERS, PICTOGRAM_CHARACTERS } from '../people';
import { svgFromDataUrl } from '../reactiveSvg';

const everyJoint = (rig: Rig): number[] => Object.values(joints(rig)).flat(2) as number[];
const furthest = (a: Rig, b: Rig): number => Math.max(...everyJoint(a).map((v, i) => Math.abs(v - everyJoint(b)[i]!)));

describe('people rig', () => {
  it('keeps the lower foot on the floor and bobs the body as it walks', () => {
    const hips: number[] = [];
    for (let phase = 0; phase < 1; phase += 0.05) {
      const rig = walking(phase);
      const at = joints(rig);
      expect(Math.max(at.legBack[2][1], at.legFront[2][1])).toBeCloseTo(GROUND, 5);
      hips.push(rig.hip[1]);
    }
    const bob = Math.max(...hips) - Math.min(...hips);
    expect(bob).toBeGreaterThan(2);
    expect(bob).toBeLessThan(16);
  });

  it('moves every pose, the same way for the same time', () => {
    for (const pose of PERSON_POSES) {
      for (const mood of MOODS) {
        const moments = [0, 400, 900, 1600, 2500].map((ms) => characterRig(pose, mood, ms));
        expect(moments.some((rig) => furthest(rig, moments[0]!) > 0.5)).toBe(true);
        expect(characterRig(pose, mood, 900)).toEqual(moments[2]);
      }
    }
  });

  it('never jumps from one frame to the next', () => {
    for (const pose of PERSON_POSES) {
      for (let ms = 0; ms < 15000; ms += 1000 / 60) expect(furthest(resting(pose, ms), resting(pose, ms + 1000 / 60))).toBeLessThan(4);
    }
  });

  it('settles from a stride into the waiting pose without a jump', () => {
    const gait = { phase: 0.3, ms: 500 };
    let last = travellerRig('sit', { ...gait, walk: 1 });
    expect(last).toEqual(walking(0.3));
    for (let walk = 0.95; walk >= -0.001; walk -= 0.05) {
      const next = travellerRig('sit', { ...gait, walk });
      expect(furthest(last, next)).toBeLessThan(14);
      last = next;
    }
    expect(furthest(last, resting('sit', 500))).toBeLessThan(0.001);
    expect(blend(REST.stand, REST.sit, 0.5).seat).toBe(0.5);
  });

  it('is written to SVG as nested limbs turning at their joints', () => {
    for (const c of [...PICTOGRAM_CHARACTERS, ...LINE_CHARACTERS]) {
      const svg = svgFromDataUrl(c.dataUrl)!;
      for (const part of ['upper-arm-front', 'lower-arm-front', 'upper-leg-back', 'lower-leg-back', 'torso', 'head']) expect(svg).toContain(`id="neutral-${part}"`);
      const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});
