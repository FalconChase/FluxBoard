import { describe, expect, it } from 'vitest';
import { MOODS } from '../../core/nodes/mood';
import { LINE_CHARACTERS, PERSON_SHAPES, PICTOGRAM_CHARACTERS, personInk } from '../people';
import { ObjectRegistry } from '../ObjectRegistry';
import { boardTone, freeCharacterSize } from '../reactiveCharacter';
import { moodImageUrl, svgFromDataUrl } from '../reactiveSvg';

describe('people packs', () => {
  it('offer four poses in each style, each reacting to every mood', () => {
    expect(PICTOGRAM_CHARACTERS.map((c) => c.id)).toEqual(['builtin-picto-stand', 'builtin-picto-walk', 'builtin-picto-sit', 'builtin-picto-think']);
    expect(LINE_CHARACTERS).toHaveLength(4);
    for (const c of [...PICTOGRAM_CHARACTERS, ...LINE_CHARACTERS]) {
      expect(new Set(MOODS.map((m) => moodImageUrl(c.dataUrl, m))).size).toBe(4);
      expect(freeCharacterSize(c.id)).toBe(160);
    }
  });

  it('turns pictograms light on a dark board and keeps line figures white', () => {
    const dark = boardTone('#15181d');
    const picto = svgFromDataUrl(moodImageUrl(PICTOGRAM_CHARACTERS[0]!.dataUrl, 'neutral', dark))!;
    expect(picto).toContain(dark.ink);
    const line = svgFromDataUrl(moodImageUrl(LINE_CHARACTERS[0]!.dataUrl, 'neutral', dark))!;
    expect(line).toContain('#ffffff');
    expect(line).toContain('#1f2937');
    expect(personInk('picto-walk', '#111827', dark)).toBe(dark.ink);
    expect(personInk('picto-walk', '#111827', boardTone('#ffffff'))).toBe('#111827');
    expect(personInk('picto-walk', '#dc2626', dark)).toBe('#dc2626');
    expect(personInk('line-walk', '#111827', dark)).toBe('#111827');
  });

  it('can all travel along a path as item types', () => {
    const listed = new ObjectRegistry().listWithEconomics();
    for (const id of PERSON_SHAPES) expect(listed.find((t) => t.id === id)?.shape).toBe(id);
  });
});
