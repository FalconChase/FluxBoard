import { describe, expect, it } from 'vitest';
import { NumberAnimator, formatLike, numberInText, numberStyleOf, popScaleAt, reelPositions, withNumber } from '../numberAnimator';

describe('numberInText', () => {
  it('finds the first number with its format', () => {
    expect(numberInText('₱1,234.50 · 3 sh')).toMatchObject({ value: 1234.5, decimals: 2, grouped: true });
    expect(numberInText('-42')).toMatchObject({ value: -42, decimals: 0, start: 0 });
    expect(numberInText('no digits')).toBeUndefined();
  });
  it('re-formats a value like the original', () => {
    expect(withNumber('₱1,234.50 left', 987.456)).toBe('₱987.46 left');
    expect(withNumber('₱1,234.50', 12345)).toBe('₱12,345.00');
    expect(withNumber('n/a', 5)).toBe('n/a');
    expect(formatLike(5, 0, false)).toBe('5');
  });
});

describe('numberStyleOf', () => {
  it('reads nothing from old saves and drops junk', () => {
    expect(numberStyleOf(undefined)).toBeUndefined();
    expect(numberStyleOf({ countMode: 'bogus', speed: 'x' })).toEqual({ countMode: undefined, speed: undefined, motionBlur: undefined, popOnChange: undefined, popScale: undefined, popDurationMs: undefined });
    expect(numberStyleOf({ countMode: 'odometer', speed: 4 })?.countMode).toBe('odometer');
  });
});

describe('NumberAnimator', () => {
  it('snaps on first sight and never pops then', () => {
    const a = new NumberAnimator();
    a.syncValue('k', 50, 0, { countMode: 'diminish', popOnChange: true });
    expect(a.displayValue('k')).toBe(50);
    expect(a.popScale('k', 10)).toBe(1);
  });

  it('diminish eases toward the target and settles on it', () => {
    const a = new NumberAnimator();
    const style = { countMode: 'diminish' as const, speed: 10 };
    a.syncValue('k', 0, 0, style);
    a.syncValue('k', 100, 16, style);
    const first = a.displayValue('k')!;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(100);
    expect(a.velocityOf('k')).toBeGreaterThan(0);
    for (let t = 32; t < 3000; t += 16) a.syncValue('k', 100, t, style);
    expect(a.displayValue('k')).toBe(100);
    expect(a.velocityOf('k')).toBe(0);
  });

  it('does not count while the clock is frozen', () => {
    const a = new NumberAnimator();
    const style = { countMode: 'odometer' as const };
    a.syncValue('k', 0, 100, style);
    a.syncValue('k', 10, 100, style);
    expect(a.displayValue('k')).toBe(0);
  });

  it('pops when the value changes if asked to', () => {
    const a = new NumberAnimator();
    const style = { popOnChange: true, popScale: 1.5, popDurationMs: 400 };
    a.syncValue('k', 1, 0, style);
    a.syncValue('k', 2, 100, style);
    expect(a.popScale('k', 160)).toBeGreaterThan(1);
    expect(a.popScale('k', 600)).toBeCloseTo(1, 5);
  });

  it('resets when the clock goes backwards', () => {
    const a = new NumberAnimator();
    const style = { countMode: 'diminish' as const };
    a.syncValue('k', 0, 1000, style);
    a.syncValue('k', 100, 1016, style);
    a.syncValue('k', 7, 5, style);
    expect(a.displayValue('k')).toBe(7);
  });

  it('fires a cue pop once per bump, and a Reset lets go of a hold', () => {
    const a = new NumberAnimator();
    a.syncCue('k', {}, 0);
    a.syncCue('k', { cuePopSeq: 1, cuePopMode: 'hold' }, 100);
    expect(a.popScale('k', 2000)).toBeCloseTo(1.35, 5);
    a.syncCue('k', { cuePopSeq: 1, cuePopMode: 'hold' }, 3000);
    expect(a.popScale('k', 3000)).toBeCloseTo(1.35, 5);
    a.syncCue('k', {}, 4000);
    expect(a.popScale('k', 4000)).toBe(1);
  });
});

describe('popScaleAt', () => {
  const punch = { mode: 'punch' as const, startMs: 0, scale: 1.4, durationMs: 300 };
  it('punch overshoots then returns to 1', () => {
    expect(popScaleAt(punch, 0)).toBe(1);
    expect(Math.max(...[30, 60, 90, 120].map((t) => popScaleAt(punch, t)))).toBeGreaterThanOrEqual(1.4);
    expect(popScaleAt(punch, 300)).toBeCloseTo(1, 5);
  });
  it('hold stays at the scale', () => {
    expect(popScaleAt({ ...punch, mode: 'hold' }, 5000)).toBeCloseTo(1.4, 5);
  });
});

describe('reelPositions', () => {
  it('shows whole numbers exactly', () => {
    const r = reelPositions(347, 0, 3);
    expect(r[0]).toBeCloseTo(7, 5);
    expect(r[1]).toBeCloseTo(4, 5);
    expect(r[2]).toBeCloseTo(3, 5);
  });
  it('rests every digit flat when the number below ends in nines', () => {
    const r = reelPositions(103.19, 2, 5);
    [9, 1, 3, 0, 1].forEach((d, i) => expect(r[i]).toBeCloseTo(d, 5));
  });
  it('rolls the last digit continuously and a higher digit only near the wrap', () => {
    const mid = reelPositions(45.5, 0, 2);
    expect(mid[0]).toBeCloseTo(5.5, 5);
    expect(mid[1]).toBeCloseTo(4, 5);
    const nearly = reelPositions(49.95, 0, 2);
    expect(nearly[1]).toBeGreaterThan(4.5);
  });
});

describe('drawing', () => {
  function fakeCtx() {
    const calls: string[] = [];
    const ctx = {
      font: '',
      fillStyle: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      globalAlpha: 1,
      save: () => calls.push('save'),
      restore: () => calls.push('restore'),
      translate: () => {},
      scale: (x: number, y: number) => calls.push(`scale ${x.toFixed(2)} ${y.toFixed(2)}`),
      beginPath: () => {},
      rect: () => {},
      clip: () => calls.push('clip'),
      measureText: (t: string) => ({ width: t.length * 7 }),
      fillText: (t: string) => calls.push(`text ${t}`),
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
  }
  const base = { font: '700 14px sans-serif', color: '#000' };

  it('counts the text down while diminishing, with the same format', () => {
    const a = new NumberAnimator();
    const { ctx, calls } = fakeCtx();
    const style = { countMode: 'diminish' as const };
    a.drawAnimatedNumber(ctx, 'k', '₱1,000', 1000, 0, 0, { ...base, elapsedMs: 0, style });
    a.drawAnimatedNumber(ctx, 'k', '₱0', 0, 0, 0, { ...base, elapsedMs: 50, style });
    const texts = calls.filter((c) => c.startsWith('text '));
    expect(texts[0]).toBe('text ₱1,000');
    expect(texts[1]).toMatch(/^text ₱\d/);
    expect(texts[1]).not.toBe('text ₱0');
  });

  it('rolls each digit inside a clip while in odometer mode', () => {
    const a = new NumberAnimator();
    const { ctx, calls } = fakeCtx();
    a.drawAnimatedNumber(ctx, 'k', '$12', 12, 0, 0, { ...base, elapsedMs: 0, style: { countMode: 'odometer' } });
    expect(calls.filter((c) => c === 'clip')).toHaveLength(2);
    expect(calls).toContain('text $');
  });

  it('applies the cue pop scale around the number', () => {
    const a = new NumberAnimator();
    const { ctx, calls } = fakeCtx();
    a.drawAnimatedNumber(ctx, 'k', '5', 5, 0, 0, { ...base, elapsedMs: 0, state: {} });
    a.drawAnimatedNumber(ctx, 'k', '5', 5, 0, 0, { ...base, elapsedMs: 100, state: { cuePopSeq: 1, cuePopMode: 'punch' } });
    a.drawAnimatedNumber(ctx, 'k', '5', 5, 0, 0, { ...base, elapsedMs: 160, state: { cuePopSeq: 1, cuePopMode: 'punch' } });
    expect(calls.some((c) => c.startsWith('scale') && c !== 'scale 1.00 1.00')).toBe(true);
  });
});
