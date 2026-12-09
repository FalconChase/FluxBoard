/** A simple drawing of a board's export frame, for templates that have no
 * snapshot of the canvas (the built-in ones). It knows the board's look: a
 * dark sky for game boards, chambers as coloured blocks, a Collector as a
 * glowing diamond and a graph as its card, with a curve per section. */
import { graphPortsOf, graphSectionsOf } from '../core/nodes/progressSections';
import type { SavedFile } from './persistence';
import type { TemplateCamera } from './templates';

const NODE_COLORS: Record<string, string> = { salary: '#16a34a', allocator: '#f2a93c', account: '#3d7fff', agent: '#7c3aed', orderbook: '#0f172a', desk: '#475569', debt: '#dc2626' };
const SECTOR_COLORS: Record<string, string> = {
  residential: '#60a5fa',
  agricultural: '#84cc16',
  industrial: '#f59e0b',
  office: '#a78bfa',
  commercial: '#fb7185',
  payroll: '#e879f9',
  elevator: '#94a3b8',
};

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (x: number): number => Math.round(x * 10) / 10;

/** The card of a graph under its node: dark, one band per section, a rising
 * curve in the colour of the section's first port. */
function graphCard(config: Record<string, unknown>, x: number, y: number): string {
  const ports = graphPortsOf(config);
  const sections = graphSectionsOf(config, ports);
  const width = 300;
  const parts: string[] = [];
  let top = y + 26;
  for (const section of sections) {
    const h = Math.min(90, section.height * 0.7);
    const color = ports.find((p) => p.id === section.ports[0])?.color ?? '#4ade80';
    const points = Array.from({ length: 9 }, (_, i) => {
      const t = i / 8;
      const lift = section.curve === 'step' ? Math.floor(t * 4) / 4 : t * t * 0.6 + t * 0.35;
      return `${n(x + 8 + t * (width - 16))},${n(top + h - 6 - lift * (h - 14))}`;
    });
    parts.push(`<rect x="${n(x + 6)}" y="${n(top)}" width="${width - 12}" height="${n(h)}" rx="3" fill="#1e293b"/>`);
    if (section.mode !== 'line') parts.push(`<polygon points="${n(x + 8)},${n(top + h - 6)} ${points.join(' ')} ${n(x + width - 8)},${n(top + h - 6)}" fill="${esc(color)}" opacity="0.35"/>`);
    parts.push(`<polyline points="${points.join(' ')}" fill="none" stroke="${esc(color)}" stroke-width="3" stroke-linejoin="round"/>`);
    parts.push(`<text x="${n(x + 12)}" y="${n(top + 11)}" font-size="9" font-family="system-ui,sans-serif" font-weight="700" fill="#94a3b8">${esc(section.label)}</text>`);
    top += h + 6;
  }
  const height = top - y + 2;
  return `<rect x="${n(x)}" y="${n(y)}" width="${width}" height="${n(height)}" rx="8" fill="#0f172a" stroke="#334155" stroke-width="2"/>${parts.join('')}`;
}

export function schematicThumbnail(saved: SavedFile, camera: TemplateCamera): string {
  const w = camera.viewW / camera.zoom;
  const h = camera.viewH / camera.zoom;
  const left = camera.x - w / 2;
  const top = camera.y - h / 2;
  const dark = saved.settings?.canvasBackground === 'dark';
  const paths = saved.edges.map((e) => {
    const a = saved.nodePositions[e.source];
    const b = saved.nodePositions[e.target];
    const color = saved.edgeSkin[e.id]?.color ?? (dark ? '#64748b' : '#9ca3af');
    if (!a || !b) return '';
    const reading = e.edgeKind === 'signal';
    return `<line x1="${n(a.x)}" y1="${n(a.y)}" x2="${n(b.x)}" y2="${n(b.y)}" stroke="${esc(reading ? '#f59e0b' : color)}" stroke-width="${reading ? 3 : 10}" ${reading ? 'stroke-dasharray="6 5"' : ''} opacity="${dark ? 0.9 : 0.7}"/>`;
  });
  const cards: string[] = [];
  const nodes = saved.nodes.map((node) => {
    const p = saved.nodePositions[node.id];
    if (!p) return '';
    if (node.kind === 'station') {
      const fill = SECTOR_COLORS[String(node.config.sector)] ?? '#94a3b8';
      return `<rect x="${n(p.x - 24)}" y="${n(p.y - 18)}" width="48" height="36" rx="6" fill="${fill}" stroke="#0f172a" stroke-width="3"/>`;
    }
    if (node.kind === 'collector') return `<rect x="${n(p.x - 17)}" y="${n(p.y - 17)}" width="34" height="34" fill="#22d3ee" stroke="#ecfeff" stroke-width="3" transform="rotate(45 ${n(p.x)} ${n(p.y)})"/>`;
    if (node.kind === 'progress') {
      cards.push(graphCard(node.config, p.x - 20, p.y + 26));
      return `<rect x="${n(p.x - 22)}" y="${n(p.y - 22)}" width="44" height="44" rx="8" fill="#0f172a" stroke="${dark ? '#a5b4fc' : '#334155'}" stroke-width="3"/>`;
    }
    return `<circle cx="${n(p.x)}" cy="${n(p.y)}" r="22" fill="${NODE_COLORS[node.kind] ?? '#6b7280'}"/>`;
  });
  const ink = dark ? '#f8fafc' : '#111827';
  const texts = (saved.annotations ?? []).flatMap((a) => {
    if (a.kind !== 'text') return [];
    const onScreen = a.anchorMode === 'screen';
    const x = onScreen ? left + a.position.x * w : a.position.x;
    const y = onScreen ? top + a.position.y * h : a.position.y;
    const size = onScreen ? ((a.fontSize ?? 14) * Math.min(w, h)) / 360 : (a.fontSize ?? 14);
    return [`<text x="${n(x)}" y="${n(y)}" font-size="${n(size)}" font-family="system-ui,sans-serif" font-weight="${a.bold ? 700 : 400}" fill="${esc(a.color ?? ink)}" text-anchor="middle" dominant-baseline="middle">${esc(a.label ?? '')}</text>`];
  });
  const sky = dark
    ? `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1020"/><stop offset="1" stop-color="#1e2a4a"/></linearGradient></defs><rect x="${n(left)}" y="${n(top)}" width="${n(w)}" height="${n(h)}" fill="url(#sky)"/>`
    : `<rect x="${n(left)}" y="${n(top)}" width="${n(w)}" height="${n(h)}" fill="#ffffff"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(left)} ${n(top)} ${n(w)} ${n(h)}" width="${n(w)}" height="${n(h)}">${sky}${paths.join('')}${nodes.join('')}${cards.join('')}${texts.join('')}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
