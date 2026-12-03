import { describe, expect, it } from 'vitest';
import { SceneTextClock, SCENE_TEXT_LINGER_MS } from '../sceneTextClock';
import { sceneTextAnimState, textAnimProgress, textAnimStateAt } from '../textAnimation';

function mk() {
  let t = 1000;
  const clock = new SceneTextClock(() => t);
  return { clock, advance: (ms: number) => (t += ms), at: () => t };
}

describe('SceneTextClock', () => {
  it('is idle (null run) before playback', () => {
    expect(mk().clock.getRun(['a'])).toBeNull();
  });
  it('reports not-entered, entered, then exited', () => {
    const { clock, advance } = mk();
    clock.startScene('s1');
    clock.beginFrame();
    expect(clock.getRun(['s2'])).toEqual({});
    expect(clock.getRun(['s1'])).toEqual({ enterMs: 1000 });
    advance(500);
    clock.startScene('s2');
    clock.beginFrame();
    expect(clock.getRun(['s1'])).toEqual({ enterMs: 1000, exitMs: 1500 });
    expect(clock.getRun(['s2'])).toEqual({ enterMs: 1500 });
  });
  it('does not retrigger across consecutive assigned scenes', () => {
    const { clock, advance } = mk();
    clock.startScene('s1');
    clock.beginFrame();
    advance(500);
    clock.startScene('s2');
    clock.beginFrame();
    expect(clock.getRun(['s1', 's2'])).toEqual({ enterMs: 1000 });
  });
  it('re-enters after a gap', () => {
    const { clock, advance } = mk();
    clock.startScene('s1');
    advance(100);
    clock.startScene('s2');
    advance(100);
    clock.startScene('s3');
    expect(clock.getRun(['s1', 's3'])).toEqual({ enterMs: 1200 });
  });
  it('holds the final state after finish, then lingers out', () => {
    const { clock, advance } = mk();
    clock.startScene('s1');
    clock.beginFrame();
    advance(200);
    clock.finish();
    advance(SCENE_TEXT_LINGER_MS - 1);
    expect(clock.getRun(['s1'])).toEqual({ enterMs: 1000 });
    advance(10);
    expect(clock.getRun(['s1'])).toBeNull();
  });
  it('starts counting from the first drawn frame, not from startScene', () => {
    const { clock, advance } = mk();
    clock.startScene('s1');
    advance(300); // a stall before the first frame draws
    clock.beginFrame();
    expect(clock.getRun(['s1'])).toEqual({ enterMs: 1300 });
    advance(100);
    expect(clock.getRun(['s1'])).toEqual({ enterMs: 1300 });
  });
  it('reset returns to idle; a new run starts clean', () => {
    const { clock } = mk();
    clock.startScene('s1');
    clock.reset();
    expect(clock.getRun(['s1'])).toBeNull();
    clock.startScene('s2');
    expect(clock.getRun(['s1'])).toEqual({});
  });
});

describe('text animation maths', () => {
  const base = { sceneIds: ['s1'], animDurationMs: 1000 };
  it('is plainly visible when idle or unassigned', () => {
    expect(sceneTextAnimState({ ...base, animIn: 'fade' }, null, 0).alpha).toBe(1);
    expect(sceneTextAnimState({ animIn: 'fade' }, {}, 0).alpha).toBe(1);
  });
  it('hides before entry and honours the delay', () => {
    expect(textAnimProgress(base, {}, 5000)).toBe(0);
    const a = { ...base, animDelayMs: 500 };
    expect(textAnimProgress(a, { enterMs: 1000 }, 1400)).toBe(0);
    expect(textAnimProgress(a, { enterMs: 1000 }, 2000)).toBeCloseTo(0.5);
    expect(textAnimProgress(a, { enterMs: 1000 }, 9000)).toBe(1);
  });
  it('handles each exit mode', () => {
    const run = { enterMs: 0, exitMs: 5000 };
    expect(textAnimProgress({ ...base, animExit: 'stay' }, run, 9000)).toBe(1);
    expect(textAnimProgress({ ...base, animExit: 'cut' }, run, 5001)).toBe(0);
    expect(textAnimProgress({ ...base, animExit: 'animate' }, run, 5500)).toBeCloseTo(0.5);
    expect(textAnimProgress({ ...base, animExit: 'animate' }, run, 7000)).toBe(0);
  });
  it('zero duration is instant', () => {
    expect(textAnimProgress({ sceneIds: ['s1'], animDurationMs: 0 }, { enterMs: 0 }, 0)).toBe(1);
  });
  it('shapes each kind', () => {
    expect(textAnimStateAt('fade', 0).alpha).toBe(0);
    expect(textAnimStateAt('fade', 1).alpha).toBe(1);
    expect(textAnimStateAt('typewriter', 0.5).chars).toBe(0.5);
    expect(textAnimStateAt('typewriter', 0).alpha).toBe(0);
    const s0 = textAnimStateAt('slide', 0);
    expect(s0.dyEm).toBeGreaterThan(0);
    expect(textAnimStateAt('slide', 1).dyEm).toBe(0);
    expect(textAnimStateAt('pop', 0).scale).toBe(0);
    expect(textAnimStateAt('pop', 1).scale).toBeCloseTo(1);
    expect(textAnimStateAt('pop', 1).alpha).toBe(1);
  });
});
