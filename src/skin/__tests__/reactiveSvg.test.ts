/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import { MOODS } from '../../core/nodes/mood';
import { BUILTIN_CHARACTERS } from '../characters';
import { FIGURE_CHARACTERS } from '../figures';
import { boardTone } from '../reactiveCharacter';
import { findStateLayers, imageStates, moodImageUrl, svgForMood, svgFromDataUrl, svgStates, svgToDataUrl } from '../reactiveSvg';
import { moodMotion } from '../moodMotion';

const file = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50">
  <!-- <g data-state="sad"> in a comment is ignored -->
  <circle id="body" r="9"/>
  <g data-state="neutral"><g><path d="M0 0"/></g><text>calm</text></g>
  <g id="state-happy" style="display:none;fill:red"><rect/>glad</g>
  <g id="state-worried_2_" display="none">uneasy</g>
</svg>`;

describe('multi-state SVG files', () => {
  it('finds layers however they are marked', () => {
    expect(svgStates(file)).toEqual(['neutral', 'happy', 'worried']);
    expect(findStateLayers(file)).toHaveLength(3);
  });

  it('keeps shared parts and one layer, unhidden', () => {
    const happy = svgForMood(file, 'happy');
    expect(happy).toContain('id="body"');
    expect(happy).toContain('glad');
    expect(happy).not.toContain('calm');
    expect(happy).not.toContain('uneasy');
    expect(happy).not.toContain('display:none');
    expect(happy).toContain('fill:red');
    // Sized for a crisp raster, shape kept.
    expect(happy).toContain('<svg width="1024" height="512"');
  });

  it('borrows the closest layer a file has', () => {
    expect(svgForMood(file, 'sad')).toContain('uneasy');
    expect(svgForMood(file, 'worried')).not.toContain('display="none"');
  });

  it('reads base64 and encoded data URLs, and leaves other images alone', () => {
    const base64 = `data:image/svg+xml;base64,${btoa(file)}`;
    expect(svgFromDataUrl(base64)).toBe(file);
    expect(svgFromDataUrl(svgToDataUrl(file))).toBe(file);
    expect(imageStates(base64)).toHaveLength(3);
    const png = 'data:image/png;base64,AAAA';
    expect(imageStates(png)).toEqual([]);
    expect(moodImageUrl(png, 'sad')).toBe(png);
  });

  it('ships characters with all four states', () => {
    for (const c of BUILTIN_CHARACTERS) {
      expect(imageStates(c.dataUrl)).toEqual([...MOODS]);
      expect(new Set(MOODS.map((m) => moodImageUrl(c.dataUrl, m))).size).toBe(4);
    }
  });
});

describe('architectural figures', () => {
  it('use the state-* layer ids', () => {
    expect(FIGURE_CHARACTERS.map((c) => c.id)).toEqual(['builtin-investor', 'builtin-saver', 'builtin-founder', 'builtin-sam', 'builtin-company', 'builtin-bank', 'builtin-exchange']);
    for (const c of FIGURE_CHARACTERS) {
      for (const mood of MOODS) expect(svgFromDataUrl(c.dataUrl)).toContain(`id="state-${mood}"`);
    }
  });

  it('are pencil on a light board and chalk on a dark one', () => {
    const dark = boardTone('#15181d');
    expect(dark.paper).toBe('#15181d');
    expect(boardTone('#00ff00').paper).toBe('#ffffff');
    for (const tone of [boardTone('#ffffff'), dark]) {
      const svg = svgFromDataUrl(moodImageUrl(FIGURE_CHARACTERS[0]!.dataUrl, 'sad', tone))!;
      expect(svg).toContain(tone.ink);
      expect(svg).not.toMatch(/currentColor|#fdfcf8/i);
      expect(svg).not.toContain('NaN');
    }
  });
});

describe('the example file in docs', () => {
  it('has all four states', async () => {
    const example = (await import('../../../docs/reactive-svg-example.svg?raw')).default;
    expect(svgStates(example)).toEqual([...MOODS]);
  });
});

describe('mood motion', () => {
  it('is a pure function of the clock, and differs by mood', () => {
    for (const mood of MOODS) expect(moodMotion(mood, 1234, 0)).toEqual(moodMotion(mood, 1234, 0));
    expect(moodMotion('happy', 260, -Infinity).dy).toBeLessThan(-0.05);
    expect(moodMotion('sad', 5000, -Infinity).sy).toBeLessThan(1);
    expect(Math.abs(moodMotion('worried', 22, -Infinity).dx)).toBeGreaterThan(0.004);
    // The cartoons keep their bigger bounce.
    expect(moodMotion('happy', 220, -Infinity, 0, true).dy).toBeLessThan(-0.1);
    expect(moodMotion('neutral', 850, -Infinity).dy).toBe(0);
  });
});
