import { describe, it, expect, beforeAll } from 'vitest';
import {
  ANIMATED_ICON_KEYS,
  ANIMATED_ICON_DEFS,
  isAnimatedIcon,
  setIconAnimContext,
  resetIconAnimContext,
  getIconAnimContext,
  type IconClip,
} from '../animatedIcons';

// annotationIcons.ts builds Path2D objects at module load, which the
// node test environment lacks -- stub it, then import dynamically.
type IconsModule = typeof import('../annotationIcons');
let icons: IconsModule;
beforeAll(async () => {
  (globalThis as { Path2D?: unknown }).Path2D ??= class {};
  icons = await import('../annotationIcons');
});

/** A canvas-context stand-in that records every call as a string, so
 * two draws can be compared without a real canvas. */
function recorder(): { ctx: CanvasRenderingContext2D; log: string[] } {
  const log: string[] = [];
  const ctx = new Proxy(
    {},
    {
      get: (_t, prop) => (...args: unknown[]) => {
        log.push(`${String(prop)}(${args.map((a) => (typeof a === 'number' ? a.toFixed(3) : String(a))).join(',')})`);
      },
      set: (_t, prop, value) => {
        log.push(`${String(prop)}=${String(value)}`);
        return true;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
  return { ctx, log };
}

function draw(key: (typeof ANIMATED_ICON_KEYS)[number], phaseMs: number, clip: IconClip, timeMs = 0): string {
  const { ctx, log } = recorder();
  ANIMATED_ICON_DEFS[key].draw(ctx, 0, 0, 40, { timeMs, phaseMs, clip });
  return log.join('\n');
}

describe('animated icon registry', () => {
  it('registers every animated icon as a normal annotation icon with color, label and a category', () => {
    const { annotationIcons, ANNOTATION_ICON_CATEGORIES, ANNOTATION_ICON_LABEL, ANNOTATION_ICON_COLOR } = icons;
    const categorised = new Set(ANNOTATION_ICON_CATEGORIES.flatMap((c) => c.kinds));
    for (const k of ANIMATED_ICON_KEYS) {
      expect(isAnimatedIcon(k)).toBe(true);
      expect(typeof annotationIcons[k]).toBe('function');
      expect(ANNOTATION_ICON_COLOR[k]).toMatch(/^#/);
      expect(ANNOTATION_ICON_LABEL[k].length).toBeGreaterThan(0);
      expect(categorised.has(k)).toBe(true);
    }
    expect(isAnimatedIcon('marker')).toBe(false);
  });
});

describe('animated icon drawing', () => {
  it.each(ANIMATED_ICON_KEYS)('%s draws something and never throws for any clip', (key) => {
    for (const clip of ['idle', 'working', 'blocked'] as IconClip[]) {
      expect(draw(key, 1234, clip, 999).length).toBeGreaterThan(0);
    }
  });

  it.each(ANIMATED_ICON_KEYS)('%s is deterministic for the same clock', (key) => {
    expect(draw(key, 800, 'working')).toBe(draw(key, 800, 'working'));
  });

  it.each(ANIMATED_ICON_KEYS)('%s moves as the phase advances', (key) => {
    expect(draw(key, 100, 'working')).not.toBe(draw(key, 900, 'working'));
  });

  it.each(ANIMATED_ICON_KEYS)('%s holds still while idle at the same phase', (key) => {
    expect(draw(key, 500, 'idle', 0)).toBe(draw(key, 500, 'idle', 7777));
  });

  it.each(ANIMATED_ICON_KEYS)('%s shudders when blocked (time changes the picture)', (key) => {
    expect(draw(key, 500, 'blocked', 0)).not.toBe(draw(key, 500, 'blocked', 40));
  });
});

describe('animation context hand-off', () => {
  it('the registered draw function reads whatever context the renderer set, and resets', () => {
    const { annotationIcons } = icons;
    setIconAnimContext({ timeMs: 1, phaseMs: 900, clip: 'working' });
    const a = recorder();
    annotationIcons.machineGear(a.ctx, 0, 0, 40);
    resetIconAnimContext();
    expect(getIconAnimContext().clip).toBe('idle');
    const b = recorder();
    annotationIcons.machineGear(b.ctx, 0, 0, 40);
    expect(a.log.join('\n')).not.toBe(b.log.join('\n'));
  });
});
