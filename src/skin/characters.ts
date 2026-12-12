import type { CustomIconDef } from './customIconLibrary';
import { BUILDING_CHARACTERS } from './figures';
import { currentCharacterId } from './legacyAssets';
import { ARCHITECTURAL_CHARACTERS, EDITORIAL_CHARACTERS, STUDIO_CHARACTERS, LINE_CHARACTERS, PICTOGRAM_CHARACTERS } from './people';
import { svgToDataUrl } from './reactiveSvg';

/**
 * The built-in reactive characters. They are ordinary multi-state SVG
 * files (reactiveSvg.ts), the same format an imported one uses, so any of
 * them can be copied as a starting point.
 */

const svg = (body: string): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">${body}</svg>`;

const INK = '#1f2937';
const states = (layers: Record<'neutral' | 'happy' | 'worried' | 'sad', string>): string =>
  Object.entries(layers)
    .map(([mood, body]) => `<g data-state="${mood}">${body}</g>`)
    .join('');

/* ----------------------------------------------------------- sentiment gauge */

const arc = (from: number, to: number, color: string): string => {
  const at = (deg: number): string => `${(100 + 76 * Math.cos((deg * Math.PI) / 180)).toFixed(1)} ${(118 - 76 * Math.sin((deg * Math.PI) / 180)).toFixed(1)}`;
  return `<path d="M${at(from)} A76 76 0 0 1 ${at(to)}" fill="none" stroke="${color}" stroke-width="26"/>`;
};

const needle = (deg: number, color: string, word: string): string =>
  `<g transform="rotate(${90 - deg} 100 118)"><path d="M94 118 L100 44 L106 118Z" fill="${INK}"/></g>` +
  `<circle cx="100" cy="118" r="14" fill="${color}" stroke="${INK}" stroke-width="4"/>` +
  `<rect x="38" y="156" width="124" height="32" rx="4" fill="${color}" stroke="${INK}" stroke-width="2"/>` +
  `<text x="100" y="178" text-anchor="middle" font-family="Arial, sans-serif" font-size="19" font-weight="700" fill="${INK}">${word}</text>`;

const gauge = svg(
  `<circle cx="100" cy="100" r="98" fill="#ffffff" stroke="#cbd5e1" stroke-width="3"/>` +
    arc(180, 135, '#ef4444') + arc(135, 90, '#f59e0b') + arc(90, 45, '#cbd5e1') + arc(45, 0, '#22c55e') +
    states({
      neutral: needle(78, '#e2e8f0', 'STEADY'),
      happy: needle(22, '#86efac', 'GREED'),
      worried: needle(112, '#fcd34d', 'NERVOUS'),
      sad: needle(158, '#fca5a5', 'PANIC'),
    }),
);

const sentimentGauge: CustomIconDef = { id: 'builtin-gauge', name: 'Sentiment gauge', dataUrl: svgToDataUrl(gauge) };

/** What INSERT > Landmarks offers. People are in the packs (people.ts). */
export const FEATURED_CHARACTERS: readonly CustomIconDef[] = [...BUILDING_CHARACTERS, sentimentGauge];

export const BUILTIN_CHARACTERS: readonly CustomIconDef[] = [...FEATURED_CHARACTERS, ...PICTOGRAM_CHARACTERS, ...LINE_CHARACTERS, ...ARCHITECTURAL_CHARACTERS, ...EDITORIAL_CHARACTERS, ...STUDIO_CHARACTERS];

export const isBuiltinCharacter = (id: string): boolean => BUILTIN_CHARACTERS.some((c) => c.id === currentCharacterId(id));
