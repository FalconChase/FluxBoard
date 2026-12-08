import type { CustomIconDef } from './customIconLibrary';
import { FIGURE_CHARACTERS } from './figures';
import { LINE_CHARACTERS, PICTOGRAM_CHARACTERS } from './people';
import { svgToDataUrl } from './reactiveSvg';

/**
 * The built-in reactive characters. They are ordinary multi-state SVG
 * files (reactiveSvg.ts), the same format an imported one uses, so any of
 * them can be copied as a starting point.
 */

const svg = (body: string): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">${body}</svg>`;

const INK = '#1f2937';
const line = (d: string, width = 5, color = INK): string =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const dot = (x: number, y: number, r: number, fill = INK): string => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const drop = (x: number, y: number): string =>
  `<path d="M${x} ${y} q9 13 9 19 a9 9 0 1 1 -18 0 q0 -6 9 -19z" fill="#60a5fa" stroke="#2563eb" stroke-width="2"/>`;
const spark = (x: number, y: number, s: number): string =>
  `<path d="M${x} ${y - s} L${x + s * 0.28} ${y - s * 0.28} L${x + s} ${y} L${x + s * 0.28} ${y + s * 0.28} L${x} ${y + s} L${x - s * 0.28} ${y + s * 0.28} L${x - s} ${y} L${x - s * 0.28} ${y - s * 0.28}Z" fill="#facc15" stroke="#ca8a04" stroke-width="2" stroke-linejoin="round"/>`;
const states = (layers: Record<'neutral' | 'happy' | 'worried' | 'sad', string>): string =>
  Object.entries(layers)
    .map(([mood, body]) => `<g data-state="${mood}">${body}</g>`)
    .join('');

/* ------------------------------------------------------------------ trader */

const arrowBadge = (color: string, up: boolean): string =>
  `<circle cx="166" cy="42" r="26" fill="${color}"/>` +
  line(up ? 'M154 52 L166 40 L172 46 L179 31 M168 30 L179 31 L179 42' : 'M154 31 L166 43 L172 37 L179 52 M168 53 L179 52 L179 41', 5, '#ffffff');

const trader = svg(
  `<path d="M34 196 C36 150 66 138 100 138 C134 138 164 150 166 196Z" fill="#1e3a5f"/>` +
    `<path d="M80 140 L100 178 L120 140Z" fill="#f8fafc"/>` +
    `<rect x="88" y="122" width="24" height="24" rx="8" fill="#e8b48c"/>` +
    `<circle cx="52" cy="86" r="10" fill="#f2c29b"/><circle cx="148" cy="86" r="10" fill="#f2c29b"/>` +
    `<rect x="52" y="30" width="96" height="104" rx="44" fill="#f6cba6"/>` +
    states({
      neutral:
        `<path d="M51 74 C46 34 74 18 104 20 C136 20 154 42 149 74 C138 52 118 48 98 52 C80 56 62 58 51 74Z" fill="#3f2a1d"/>` +
        `<path d="M100 144 L92 152 L97 186 L100 190 L103 186 L108 152Z" fill="#2563eb"/>` +
        line('M70 68 L88 68 M112 68 L130 68', 4) + dot(79, 82, 5.5) + dot(121, 82, 5.5) + line('M86 110 L114 110'),
      happy:
        `<path d="M51 72 C46 32 74 14 106 18 C140 18 154 42 149 72 C138 48 118 42 98 48 C80 52 62 54 51 72Z" fill="#3f2a1d"/>` +
        `<path d="M100 144 L92 152 L97 186 L100 190 L103 186 L108 152Z" fill="#16a34a"/>` +
        line('M69 66 Q79 58 89 66 M111 66 Q121 58 131 66', 4) +
        line('M70 85 Q79 74 88 85 M112 85 Q121 74 130 85') +
        `<path d="M78 100 Q100 134 122 100 Z" fill="#7f1d1d" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>` +
        `<path d="M84 102 L116 102 L112 108 L88 108Z" fill="#ffffff"/>` +
        dot(66, 98, 8, '#f9a8a8') + dot(134, 98, 8, '#f9a8a8') +
        arrowBadge('#16a34a', true) + spark(28, 52, 15) + spark(44, 22, 9),
      worried:
        `<path d="M51 76 C44 36 72 18 104 22 C138 20 156 44 149 76 C140 56 126 56 116 46 C108 60 78 54 51 76Z" fill="#3f2a1d"/>` +
        `<path d="M100 144 L90 154 L101 184 L106 187 L108 182 L108 153Z" fill="#d97706"/>` +
        line('M70 70 L89 61 M111 61 L130 70', 4) +
        `<circle cx="79" cy="82" r="9" fill="#ffffff" stroke="${INK}" stroke-width="3"/><circle cx="121" cy="82" r="9" fill="#ffffff" stroke="${INK}" stroke-width="3"/>` +
        dot(80, 83, 3.5) + dot(120, 83, 3.5) +
        line('M82 112 Q88 104 94 112 T106 112 T118 112', 4) +
        drop(148, 46),
      sad:
        `<path d="M51 80 C42 40 70 20 102 24 C140 22 158 48 149 82 C142 66 134 70 130 56 C124 66 116 52 108 62 C102 48 88 66 80 52 C74 68 60 62 51 80Z" fill="#3f2a1d"/>` +
        `<path d="M100 148 L86 156 L84 186 L89 191 L96 188 L106 156Z" fill="#dc2626"/>` +
        line('M69 74 L89 63 M111 63 L131 74', 4) +
        line('M71 83 Q79 90 87 83 M113 83 Q121 90 129 83') +
        line('M82 119 Q100 102 118 119') +
        drop(72, 92) + arrowBadge('#dc2626', false),
    }),
);

/* ------------------------------------------------------------------- piggy */

const coin = (x: number, y: number, r: number): string =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="#fbbf24" stroke="#b45309" stroke-width="3"/>` +
  `<circle cx="${x}" cy="${y}" r="${r * 0.55}" fill="none" stroke="#b45309" stroke-width="2"/>`;

const pig = (body: string, edge: string): string =>
  `<path d="M52 68 L40 30 L82 48Z" fill="${body}" stroke="${edge}" stroke-width="4" stroke-linejoin="round"/>` +
  `<path d="M148 68 L160 30 L118 48Z" fill="${body}" stroke="${edge}" stroke-width="4" stroke-linejoin="round"/>` +
  `<rect x="58" y="160" width="22" height="28" rx="8" fill="${body}" stroke="${edge}" stroke-width="4"/>` +
  `<rect x="120" y="160" width="22" height="28" rx="8" fill="${body}" stroke="${edge}" stroke-width="4"/>` +
  `<ellipse cx="100" cy="112" rx="74" ry="64" fill="${body}" stroke="${edge}" stroke-width="4"/>` +
  `<rect x="82" y="55" width="36" height="8" rx="4" fill="${edge}"/>` +
  `<ellipse cx="100" cy="122" rx="28" ry="21" fill="#fbcfe8" stroke="${edge}" stroke-width="4"/>` +
  dot(90, 122, 5, edge) + dot(110, 122, 5, edge);

const piggy = svg(
  states({
    neutral: pig('#f9a8d4', '#be185d') + dot(74, 92, 6) + dot(126, 92, 6) + line('M90 156 Q100 160 110 156', 4),
    happy:
      pig('#f9a8d4', '#be185d') +
      line('M64 95 Q74 82 84 95 M116 95 Q126 82 136 95') +
      `<path d="M84 150 Q100 176 116 150Z" fill="#831843" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>` +
      dot(52, 114, 9, '#f472b6') + dot(148, 114, 9, '#f472b6') +
      coin(100, 28, 18) + coin(150, 22, 11) + spark(34, 80, 13) + spark(178, 70, 10),
    worried:
      pig('#f5b8cf', '#9d4d6f') +
      line('M62 80 L84 72 M116 72 L138 80', 4) +
      `<circle cx="74" cy="94" r="9" fill="#ffffff" stroke="${INK}" stroke-width="3"/><circle cx="126" cy="94" r="9" fill="#ffffff" stroke="${INK}" stroke-width="3"/>` +
      dot(75, 95, 3.5) + dot(125, 95, 3.5) +
      line('M84 157 Q89 150 95 157 T106 157 T117 157', 4) +
      drop(164, 58) + coin(100, 30, 12),
    sad:
      pig('#d8c3cc', '#6b5560') +
      line('M62 84 L84 74 M116 74 L138 84', 4) +
      line('M66 93 Q74 100 82 93 M118 93 Q126 100 134 93') +
      line('M86 164 Q100 150 114 164', 4) +
      line('M136 60 L128 78 L142 90 L132 106 L146 118', 4, '#4b3a43') +
      drop(66, 102) +
      `<g transform="rotate(-24 36 182)">${coin(36, 182, 10)}</g>`,
  }),
);

/* ----------------------------------------------------------- sentiment gauge */

const arc = (from: number, to: number, color: string): string => {
  const at = (deg: number): string => `${(100 + 76 * Math.cos((deg * Math.PI) / 180)).toFixed(1)} ${(118 - 76 * Math.sin((deg * Math.PI) / 180)).toFixed(1)}`;
  return `<path d="M${at(from)} A76 76 0 0 1 ${at(to)}" fill="none" stroke="${color}" stroke-width="26"/>`;
};

const needle = (deg: number, color: string, word: string, mouth: string): string =>
  `<g transform="rotate(${90 - deg} 100 118)"><path d="M93 118 L100 50 L107 118Z" fill="${INK}"/></g>` +
  `<circle cx="100" cy="118" r="27" fill="${color}" stroke="${INK}" stroke-width="4"/>` +
  dot(91, 112, 4) + dot(109, 112, 4) + line(mouth, 4) +
  `<rect x="38" y="156" width="124" height="32" rx="16" fill="${color}" stroke="${INK}" stroke-width="3"/>` +
  `<text x="100" y="178" text-anchor="middle" font-family="Arial, sans-serif" font-size="19" font-weight="700" fill="${INK}">${word}</text>`;

const gauge = svg(
  `<circle cx="100" cy="100" r="98" fill="#ffffff" stroke="#cbd5e1" stroke-width="3"/>` +
    arc(180, 135, '#ef4444') + arc(135, 90, '#f59e0b') + arc(90, 45, '#cbd5e1') + arc(45, 0, '#22c55e') +
    states({
      neutral: needle(78, '#e2e8f0', 'STEADY', 'M90 129 L110 129'),
      happy: needle(22, '#86efac', 'GREED', 'M89 125 Q100 138 111 125'),
      worried: needle(112, '#fcd34d', 'NERVOUS', 'M89 130 Q94 124 100 130 T111 130'),
      sad: needle(158, '#fca5a5', 'PANIC', 'M89 134 Q100 122 111 134'),
    }),
);

const sentimentGauge: CustomIconDef = { id: 'builtin-gauge', name: 'Sentiment gauge', dataUrl: svgToDataUrl(gauge) };

/** The first, rounder pair. Still drawn and selectable; not on the ribbon. */
export const CARTOON_CHARACTERS: readonly CustomIconDef[] = [
  { id: 'builtin-trader', name: 'Trader (cartoon)', dataUrl: svgToDataUrl(trader) },
  { id: 'builtin-piggy', name: 'Piggy bank (cartoon)', dataUrl: svgToDataUrl(piggy) },
];

/** What INSERT > Characters / Figures offers. */
export const FEATURED_CHARACTERS: readonly CustomIconDef[] = [...FIGURE_CHARACTERS, sentimentGauge];

export const BUILTIN_CHARACTERS: readonly CustomIconDef[] = [...FEATURED_CHARACTERS, ...PICTOGRAM_CHARACTERS, ...LINE_CHARACTERS, ...CARTOON_CHARACTERS];

export const isCartoon = (id: string): boolean => CARTOON_CHARACTERS.some((c) => c.id === id);

export const isBuiltinCharacter = (id: string): boolean => BUILTIN_CHARACTERS.some((c) => c.id === id);
