import { describe, expect, it } from 'vitest';
import { AnnotationLayer } from '../../app/annotationLayer';
import { BUILTIN_CHARACTERS, isBuiltinCharacter } from '../characters';
import { CustomIconLibrary } from '../customIconLibrary';
import { LEGACY_CHARACTERS } from '../legacyAssets';
import { findPicture, isMultiState } from '../reactiveCharacter';
import { SkinConfig } from '../SkinConfig';

describe('removed cartoon art', () => {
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

  it('a saved node character is renamed, per-mood pictures too', () => {
    const skin = new SkinConfig();
    skin.setNodeCharacter('n', { character: 'builtin-trader', slots: { sad: 'builtin-piggy' } });
    expect(skin.getNodeCharacter('n')).toMatchObject({ character: 'builtin-investor', slots: { sad: 'builtin-bank' } });
  });

  it('a saved character on the canvas is renamed', () => {
    const layer = new AnnotationLayer();
    layer.add({ id: 'a', position: { x: 0, y: 0 }, kind: 'custom', customIconId: 'builtin-piggy', reactive: { slots: { happy: 'builtin-trader' } } });
    expect(layer.get('a')).toMatchObject({ customIconId: 'builtin-bank', reactive: { slots: { happy: 'builtin-investor' } } });
  });
});
