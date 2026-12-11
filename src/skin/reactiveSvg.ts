import { MOODS, type Mood } from '../core/nodes/mood';

/**
 * Multi-state SVG files.
 *
 * One .svg holds every mood as a layer, marked in any of these ways:
 *   <g data-state="happy">     <g id="state-happy">
 *   <g data-name="state-happy">     <g inkscape:label="state-happy">
 * Anything outside a state layer is drawn in every mood. For one mood the
 * other layers are cut out of the text and what's left is loaded as an
 * ordinary image.
 *
 * Plain string work rather than DOMParser, so it runs headless in tests.
 */

export interface StateLayer {
  mood: Mood;
  /** The element's whole span, and where its opening tag ends. */
  start: number;
  openEnd: number;
  end: number;
}

const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\/?[A-Za-z_][^\s/>]*(?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*\s*\/?>/g;
const ATTR = /([^\s=/<>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const LAYER_NAME = /^state[-_ ]?(neutral|happy|worried|sad)(?:[-_]\d+_?)?$/i;

function attributes(tag: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of tag.matchAll(ATTR)) out.set(m[1]!.toLowerCase(), m[2] ?? m[3] ?? '');
  return out;
}

function layerMood(tag: string): Mood | undefined {
  const attrs = attributes(tag);
  const direct = attrs.get('data-state')?.trim().toLowerCase();
  if (direct && (MOODS as readonly string[]).includes(direct)) return direct as Mood;
  for (const key of ['id', 'data-name', 'inkscape:label']) {
    const match = LAYER_NAME.exec(attrs.get(key)?.trim() ?? '');
    if (match) return match[1]!.toLowerCase() as Mood;
  }
  return undefined;
}

/** The outermost state layers, in document order. */
export function findStateLayers(svg: string): StateLayer[] {
  const layers: StateLayer[] = [];
  let open: { mood: Mood; start: number; openEnd: number; depth: number } | undefined;
  let depth = 0;
  for (const m of svg.matchAll(TOKEN)) {
    const tag = m[0];
    if (tag.startsWith('<!')) continue;
    const end = m.index! + tag.length;
    if (tag.startsWith('</')) {
      depth -= 1;
      if (open && depth === open.depth) {
        layers.push({ mood: open.mood, start: open.start, openEnd: open.openEnd, end });
        open = undefined;
      }
      continue;
    }
    const selfClosing = tag.endsWith('/>');
    if (!open) {
      const mood = layerMood(tag);
      if (mood) {
        if (selfClosing) layers.push({ mood, start: m.index!, openEnd: end, end });
        else open = { mood, start: m.index!, openEnd: end, depth };
      }
    }
    if (!selfClosing) depth += 1;
  }
  return layers;
}

/** The moods a file has its own layer for. */
export function svgStates(svg: string): Mood[] {
  const found = new Set(findStateLayers(svg).map((l) => l.mood));
  return MOODS.filter((m) => found.has(m));
}

const FALLBACK: Record<Mood, readonly Mood[]> = {
  neutral: ['neutral'],
  happy: ['happy', 'neutral'],
  worried: ['worried', 'sad', 'neutral'],
  sad: ['sad', 'worried', 'neutral'],
};

/** Editors save hidden layers; the one being shown must not stay hidden. */
function unhide(tag: string): string {
  return tag
    .replace(/\s(?:display|visibility|opacity)\s*=\s*(?:"(?:none|hidden|0)"|'(?:none|hidden|0)')/gi, '')
    .replace(/(\sstyle\s*=\s*)(["'])(.*?)\2/i, (_all, head: string, quote: string, body: string) => {
      const kept = body
        .split(';')
        .filter((rule) => !/^\s*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0)\s*$/i.test(rule))
        .join(';');
      return `${head}${quote}${kept}${quote}`;
    });
}

/** Images are rasterized from the root's size, so give it a generous one. */
const RASTER_SIZE = 1024;

function sizeRoot(svg: string): string {
  return svg.replace(/<svg\b(?:[^>"']|"[^"]*"|'[^']*')*>/i, (tag) => {
    const attrs = attributes(tag);
    const box = attrs.get('viewbox')?.trim().split(/[\s,]+/).map(Number);
    let w = box?.[2] ?? parseFloat(attrs.get('width') ?? '');
    let h = box?.[3] ?? parseFloat(attrs.get('height') ?? '');
    if (!(w > 0 && h > 0)) return tag;
    const scale = RASTER_SIZE / Math.max(w, h);
    const viewBox = box ? '' : ` viewBox="0 0 ${w} ${h}"`;
    w = Math.round(w * scale);
    h = Math.round(h * scale);
    const bare = tag.replace(/\s(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');
    return bare.replace(/^<svg/i, `<svg width="${w}" height="${h}"${viewBox}`);
  });
}

/** The file as it looks in one mood. A mood with no layer borrows the
 * closest one it does have. */
export function svgForMood(svg: string, mood: Mood): string {
  const layers = findStateLayers(svg);
  const shown = FALLBACK[mood].find((m) => layers.some((l) => l.mood === m));
  let out = '';
  let at = 0;
  for (const layer of layers) {
    out += svg.slice(at, layer.start);
    if (layer.mood === shown) out += unhide(svg.slice(layer.start, layer.openEnd)) + svg.slice(layer.openEnd, layer.end);
    at = layer.end;
  }
  return sizeRoot(out + svg.slice(at));
}

export const svgToDataUrl = (svg: string): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** The SVG text inside a data URL; undefined for any other image. */
export function svgFromDataUrl(dataUrl: string): string | undefined {
  const match = /^data:image\/svg\+xml((?:;[^,;]*)*),([\s\S]*)$/i.exec(dataUrl);
  if (!match) return undefined;
  try {
    if (/;base64/i.test(match[1]!)) {
      const bytes = Uint8Array.from(atob(match[2]!), (c) => c.charCodeAt(0));
      return new TextDecoder().decode(bytes);
    }
    return decodeURIComponent(match[2]!);
  } catch {
    return undefined;
  }
}

const cache = new Map<string, { states: Mood[]; urls: Map<string, string>; svg: string | undefined }>();

function parsed(dataUrl: string) {
  let entry = cache.get(dataUrl);
  if (!entry) {
    const svg = svgFromDataUrl(dataUrl);
    entry = { svg, states: svg ? svgStates(svg) : [], urls: new Map() };
    cache.set(dataUrl, entry);
  }
  return entry;
}

/** The moods an imported image has layers for (none for a plain one). */
export const imageStates = (dataUrl: string): Mood[] => parsed(dataUrl).states;

/** How a themable drawing is inked: `currentColor` becomes the ink and
 * PAPER_TOKEN the fill that hides the lines behind it. */
export interface Tone {
  ink: string;
  paper: string;
}

export const PAPER_TOKEN = '#fdfcf8';
export const INK_ON_PAPER: Tone = { ink: '#1f2430', paper: '#ffffff' };

const themable = /currentColor|#fdfcf8/i;

/** The picture to load for one mood. A plain image is its own. */
export function moodImageUrl(dataUrl: string, mood: Mood, tone: Tone = INK_ON_PAPER): string {
  const entry = parsed(dataUrl);
  const tinted = !!entry.svg && themable.test(entry.svg);
  if (entry.states.length === 0 && !tinted) return dataUrl;
  const key = tinted ? `${mood}|${tone.ink}|${tone.paper}` : mood;
  let url = entry.urls.get(key);
  if (!url) {
    let svg = svgForMood(entry.svg!, mood);
    if (tinted) svg = svg.replace(/currentColor/gi, tone.ink).replace(/#fdfcf8/gi, tone.paper);
    url = svgToDataUrl(svg);
    entry.urls.set(key, url);
  }
  return url;
}
