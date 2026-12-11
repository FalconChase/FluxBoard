import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pictureImage, warmPictures } from '../pictureCache';

const loaded: string[] = [];
class FakeImage {
  set src(value: string) {
    loaded.push(value);
  }
}

describe('pictureCache', () => {
  beforeEach(() => {
    loaded.length = 0;
    vi.stubGlobal('Image', FakeImage);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('loads every picture up front, so a later draw reuses it', () => {
    const library = new Map([['a', { id: 'a', dataUrl: 'data:a' }], ['b', { id: 'b', dataUrl: 'data:b' }]]);
    warmPictures([{ kind: 'custom', customIconId: 'a' }, { kind: 'text' }, { kind: 'custom', customIconId: 'b' }, { kind: 'custom', customIconId: 'gone' }], (id) => library.get(id));
    expect(loaded).toEqual(['data:a', 'data:b']);
    pictureImage('a', 'data:a');
    expect(loaded).toHaveLength(2);
  });

  it('reloads when an id is given new artwork', () => {
    pictureImage('c', 'data:old');
    pictureImage('c', 'data:new');
    expect(loaded).toEqual(['data:old', 'data:new']);
  });
});
