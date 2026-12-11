import { describe, expect, it } from 'vitest';
import { connection, crowdAt, newOffice, newWalkway, officeLayout, type Actor, type Office, type Walkway } from '../crowd';
import { joints, working } from '../peopleRig';

const office = (patch: Partial<Office> = {}): Office => ({ ...newOffice(), id: 'o1', position: { x: 400, y: 0 }, ...patch });
/** Runs from far left to just inside the default office's left wall. */
const walkway = (patch: Partial<Walkway> = {}): Walkway => {
  const room = officeLayout(office());
  return { ...newWalkway(), id: 'w1', position: { x: 0, y: 0 }, points: [{ x: 0, y: 0 }, { x: room.x + 5, y: 0 }], ...patch };
};

const STEP = 1 / 30;
/** Everybody, every frame, for a few minutes. */
function watch(walkways: Walkway[], offices: Office[], seconds = 150): Actor[][] {
  return Array.from({ length: Math.round(seconds / STEP) }, (_, i) => crowdAt(walkways, offices, i * STEP));
}

/** Nobody may jump: between frames they move at most a stride, unless they
 * were just fading in or out at the open end of the walkway. */
function expectSmooth(frames: Actor[][]): void {
  for (let i = 1; i < frames.length; i++) {
    for (const now of frames[i]!) {
      const was = frames[i - 1]!.find((a) => a.key === now.key);
      if (!was) expect(now.alpha).toBeLessThan(0.2);
      else if (Math.min(was.alpha, now.alpha) > 0.2) expect(Math.hypot(now.x - was.x, now.y - was.y)).toBeLessThan(6);
    }
  }
}

describe('walkways', () => {
  it('lead to an office when either end is in the room', () => {
    expect(connection(walkway(), [office()])?.office.id).toBe('o1');
    const backwards = walkway({ points: [...walkway().points].reverse() });
    // The far end is the one outside, whichever way the line was drawn.
    expect(connection(backwards, [office()])?.route[0]).toEqual(walkway().points[0]);
    expect(connection(walkway({ points: [{ x: 0, y: 0 }, { x: 50, y: 0 }] }), [office()])).toBeUndefined();
  });

  it('stop at the wall however far into the room the end was dragged', () => {
    const room = officeLayout(office());
    const deep = walkway({ points: [{ x: 0, y: 0 }, { x: office().position.x, y: 0 }] });
    const door = connection(deep, [office()])!.route.at(-1)!;
    expect(door.x).toBeLessThan(room.x);
    expect(door.x).toBeGreaterThan(room.x - deep.height * 0.2);
  });

  it('keep people moving along an open line, the same way every time', () => {
    const open = walkway({ people: 4 });
    const frames = watch([open], [], 30);
    expectSmooth(frames);
    expect(frames[300]!.length).toBeGreaterThanOrEqual(3);
    expect(crowdAt([open], [], 10)).toEqual(crowdAt([open], [], 10));
  });

  it('turn people round when set to there and back', () => {
    const frames = watch([walkway({ people: 1, bothWays: true })], [], 30);
    expect(new Set(frames.map((f) => f[0]!.facing))).toEqual(new Set([1, -1]));
    expectSmooth(frames);
  });
});

describe('offices', () => {
  it('give everyone a desk to themselves and let them walk in and out', () => {
    const frames = watch([walkway({ people: 3 })], [office({ desks: 3 })]);
    expectSmooth(frames);
    for (const frame of frames) {
      const desks = frame.flatMap((a) => (a.desk ? [a.desk.index] : []));
      expect(new Set(desks).size).toBe(desks.length);
    }
    expect(new Set(frames.flatMap((f) => f.flatMap((a) => (a.desk ? [a.desk.index] : []))))).toEqual(new Set([0, 1, 2]));
  });

  it('queue people at the door when there are more of them than desks', () => {
    const frames = watch([walkway({ people: 5 })], [office({ desks: 2 })]);
    expectSmooth(frames);
    for (const frame of frames) {
      const desks = frame.flatMap((a) => (a.desk ? [a.desk.index] : []));
      expect(new Set(desks).size).toBe(desks.length);
    }
    const door = walkway().points[1]!;
    const queued = frames.map((f) => f.filter((a) => !a.desk && Math.abs(a.x - door.x) < 90 && Math.abs(a.y - door.y) < 1).length);
    expect(Math.max(...queued)).toBeGreaterThanOrEqual(2);
  });

  it('puts the hands on the desk while typing and at the chin while thinking', () => {
    const typing = joints(working(1000));
    const thinking = joints(working(7000));
    expect(typing.armFront[2][1]).toBeGreaterThan(typing.head[1] + 60);
    expect(Math.hypot(thinking.armFront[2][0] - thinking.head[0], thinking.armFront[2][1] - thinking.head[1])).toBeLessThan(50);
  });
});
