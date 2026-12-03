import { describe, expect, it } from 'vitest';
import { computeTextBlocks, textBlocksEndSec, timelineContentEndSec } from '../textTimeline';
import type { Annotation } from '../annotationLayer';

const scenes = [
  { id: 'a', startSec: 0, endSec: 4 },
  { id: 'b', startSec: 4, endSec: 9 },
  { id: 'c', startSec: 9, endSec: 12 },
];
const t = (id: string, extra: Partial<Annotation>): Annotation => ({ id, kind: 'text', position: { x: 0, y: 0 }, label: id, ...extra });

describe('computeTextBlocks', () => {
  it('places a block at scene start + delay with its duration', () => {
    const [b] = computeTextBlocks([t('x', { sceneIds: ['b'], animDelayMs: 500, animDurationMs: 2000, animIn: 'pop' })], scenes);
    expect(b).toMatchObject({ sceneId: 'b', startSec: 4.5, durationSec: 2, kind: 'pop', lane: 0 });
  });
  it('ignores non-text and unassigned boxes', () => {
    expect(computeTextBlocks([t('x', {}), t('y', { kind: 'icon', sceneIds: ['a'] })], scenes)).toEqual([]);
  });
  it('one block per streak of consecutive scenes', () => {
    const bl = computeTextBlocks([t('x', { sceneIds: ['a', 'b', 'c'] })], scenes);
    expect(bl.map((b) => b.sceneId)).toEqual(['a']);
    const gap = computeTextBlocks([t('x', { sceneIds: ['a', 'c'] })], scenes);
    expect(gap.map((b) => b.sceneId)).toEqual(['a', 'c']);
  });
  it('stacks overlapping blocks into lanes and reuses free lanes', () => {
    const bl = computeTextBlocks(
      [t('x', { sceneIds: ['a'], animDurationMs: 2000 }), t('y', { sceneIds: ['a'], animDurationMs: 1000 }), t('z', { sceneIds: ['b'] })],
      scenes,
    );
    expect(bl.find((b) => b.annotationId === 'x')!.lane).toBe(0);
    expect(bl.find((b) => b.annotationId === 'y')!.lane).toBe(1);
    expect(bl.find((b) => b.annotationId === 'z')!.lane).toBe(0);
    expect(textBlocksEndSec(bl)).toBeCloseTo(4.7);
  });
});

describe('timelineContentEndSec', () => {
  it('runs past the scenes for captions timed after them', () => {
    expect(timelineContentEndSec([], [t('x', { startTimeSec: 1, endTimeSec: 8 })], 0)).toBe(8);
    expect(timelineContentEndSec([], [t('x', { startTimeSec: 5 })], 0)).toBe(8);
    expect(timelineContentEndSec([], [t('x', {})], 0)).toBe(0);
  });
});
