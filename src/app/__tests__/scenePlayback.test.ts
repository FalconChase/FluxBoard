import { describe, expect, it } from 'vitest';
import { advancePlayback, advanceScenes, sceneIndexAt } from '../scenePlayback';

const spans = [
  { startSec: 0, endSec: 2 },
  { startSec: 2, endSec: 3.5 },
  { startSec: 3.5, endSec: 6 },
];

describe('scene playback', () => {
  it('picks the scene the clock is inside, switching exactly on its start', () => {
    expect(sceneIndexAt(spans, 0)).toBe(0);
    expect(sceneIndexAt(spans, 1.999)).toBe(0);
    expect(sceneIndexAt(spans, 2)).toBe(1);
    expect(sceneIndexAt(spans, 6)).toBe(-1);
  });

  it('reports nothing new while a scene is still running', () => {
    expect(advanceScenes(spans, 0, 1)).toEqual({ entered: [], index: 0 });
  });

  it('reports every scene passed over after a stalled frame', () => {
    expect(advanceScenes(spans, 0, 4)).toEqual({ entered: [1, 2], index: 2 });
  });

  it('ends once the last scene is over', () => {
    expect(advanceScenes(spans, 2, 6)).toEqual({ entered: [], index: null });
    expect(advanceScenes(spans, 1, 9)).toEqual({ entered: [2], index: null });
  });
});

describe('advancePlayback', () => {
  it('holds the last scene until later captions are done', () => {
    expect(advancePlayback(spans, 2, 7, 9)).toEqual({ entered: [], index: 2 });
    expect(advancePlayback(spans, 2, 9, 9)).toEqual({ entered: [], index: null });
    expect(advancePlayback(spans, 2, 6)).toEqual({ entered: [], index: null });
  });
});
