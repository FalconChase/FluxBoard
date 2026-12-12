import { describe, expect, it } from 'vitest';
import { AnnotationLayer } from '../../app/annotationLayer';
import { BUILTIN_CHARACTERS, isBuiltinCharacter } from '../characters';
import { CustomIconLibrary } from '../customIconLibrary';
import { LEGACY_CHARACTERS } from '../legacyAssets';
import { characterShape, presetLook } from '../people';
import { findPicture, isMultiState } from '../reactiveCharacter';
import { SkinConfig } from '../SkinConfig';

describe('removed art', () => {
  const library = new CustomIconLibrary();

  it('is gone from every built-in list', () => {
    for (const id of Object.keys(LEGACY_CHARACTERS)) expect(BUILTIN_CHARACTERS.map((c) => c.id)).not.toContain(id);
  });

  it('every old id still finds a stand-in that reacts to mood', () => {
    for (const [old, now] of Object.entries(LEGACY_CHARACTERS)) {
      expect(findPicture(library, old)?.id).toBe(now);
      expect(isBuiltinCharacter(old)).toBe(true);
      expect(isMultiState(library, old)).toBe(true);
    }
  });

  it('keeps the saved id, so the stand-in can be improved later', () => {
    const skin = new SkinConfig();
    skin.setNodeCharacter('n', { character: 'builtin-sam', slots: { sad: 'builtin-piggy' } });
    expect(skin.getNodeCharacter('n')).toMatchObject({ character: 'builtin-sam', slots: { sad: 'builtin-piggy' } });
    const layer = new AnnotationLayer();
    layer.add({ id: 'a', position: { x: 0, y: 0 }, kind: 'custom', customIconId: 'builtin-investor' });
    expect(layer.get('a')).toMatchObject({ customIconId: 'builtin-investor' });
  });

  it('every removed person can act, as a jointed figure', () => {
    const stands = ['builtin-investor', 'builtin-saver', 'builtin-founder', 'builtin-sam', 'builtin-trader'].map((id) => [characterShape(id), presetLook(id)]);
    expect(stands).toEqual([
      ['studio-stand', undefined],
      ['studio-stand', { persona: 'saver' }],
      ['studio-stand', { persona: 'founder' }],
      ['editorial-stand', undefined],
      ['studio-stand', { persona: 'analyst' }],
    ]);
    expect(characterShape('builtin-piggy')).toBeUndefined();
  });
});
