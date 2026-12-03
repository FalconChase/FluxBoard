/** A simple drawing of a board's export frame, for templates that have no
 * snapshot of the canvas (the built-in ones). */
import type { SavedFile } from './persistence';
import type { TemplateCamera } from './templates';

const NODE_COLORS: Record<string, string> = { salary: '#16a34a', allocator: '#f2a93c', account: '#3d7fff' };

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (x: number): number => Math.round(x * 10) / 10;

export function schematicThumbnail(saved: SavedFile, camera: TemplateCamera): string {
  const w = camera.viewW / camera.zoom;
  const h = camera.viewH / camera.zoom;
  const left = camera.x - w / 2;
  const top = camera.y - h / 2;
  const paths = saved.edges.map((e) => {
    const a = saved.nodePositions[e.source];
    const b = saved.nodePositions[e.target];
    const color = saved.edgeSkin[e.id]?.color ?? '#9ca3af';
    return a && b ? `<line x1="${n(a.x)}" y1="${n(a.y)}" x2="${n(b.x)}" y2="${n(b.y)}" stroke="${esc(color)}" stroke-width="10" opacity="0.7"/>` : '';
  });
  const nodes = saved.nodes.map((node) => {
    const p = saved.nodePositions[node.id];
    return p ? `<circle cx="${n(p.x)}" cy="${n(p.y)}" r="22" fill="${NODE_COLORS[node.kind] ?? '#6b7280'}"/>` : '';
  });
  const texts = (saved.annotations ?? []).map((a) => {
    const onScreen = a.anchorMode === 'screen';
    const x = onScreen ? left + a.position.x * w : a.position.x;
    const y = onScreen ? top + a.position.y * h : a.position.y;
    const size = onScreen ? ((a.fontSize ?? 14) * Math.min(w, h)) / 360 : (a.fontSize ?? 14);
    return `<text x="${n(x)}" y="${n(y)}" font-size="${n(size)}" font-family="system-ui,sans-serif" font-weight="${a.bold ? 700 : 400}" fill="${esc(a.color ?? '#111827')}" text-anchor="middle" dominant-baseline="middle">${esc(a.label ?? '')}</text>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(left)} ${n(top)} ${n(w)} ${n(h)}" width="${n(w)}" height="${n(h)}"><rect x="${n(left)}" y="${n(top)}" width="${n(w)}" height="${n(h)}" fill="#ffffff"/>${paths.join('')}${nodes.join('')}${texts.join('')}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
