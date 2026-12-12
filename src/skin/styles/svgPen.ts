/** Writes a Pen's drawing as SVG paths, so a thumbnail is drawn by the same
 * code as the canvas. Only what the figure painters use. */
import type { Pen } from './architectural';

const n = (v: number): string => String(Math.round(v * 10) / 10);

export function svgPen(): { pen: Pen; svg: () => string } {
  let d = '';
  let out = '';
  const pen = {
    fillStyle: '' as string,
    strokeStyle: '' as string,
    lineWidth: 1,
    lineCap: 'butt' as CanvasLineCap,
    lineJoin: 'miter' as CanvasLineJoin,
    globalAlpha: 1,
    save() {},
    restore() {},
    beginPath() {
      d = '';
    },
    moveTo(x: number, y: number) {
      d += `M${n(x)} ${n(y)}`;
    },
    lineTo(x: number, y: number) {
      d += `L${n(x)} ${n(y)}`;
    },
    quadraticCurveTo(a: number, b: number, x: number, y: number) {
      d += `Q${n(a)} ${n(b)} ${n(x)} ${n(y)}`;
    },
    bezierCurveTo(a: number, b: number, c: number, e: number, x: number, y: number) {
      d += `C${n(a)} ${n(b)} ${n(c)} ${n(e)} ${n(x)} ${n(y)}`;
    },
    /** Clockwise only; a full turn is written as two halves. */
    arc(x: number, y: number, r: number, from: number, to: number) {
      const turn = to - from >= Math.PI * 2 ? Math.PI * 2 : (((to - from) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const at = (a: number): string => `${n(x + r * Math.cos(a))} ${n(y + r * Math.sin(a))}`;
      const piece = (a: number, sweep: number): string => `A${n(r)} ${n(r)} 0 ${sweep > Math.PI ? 1 : 0} 1 ${at(a + sweep)}`;
      d += `${d ? 'L' : 'M'}${at(from)}${turn >= Math.PI * 2 ? piece(from, Math.PI) + piece(from + Math.PI, Math.PI) : piece(from, turn)}`;
    },
    closePath() {
      d += 'Z';
    },
    fill() {
      out += `<path d="${d}" fill="${pen.fillStyle}"/>`;
    },
    stroke() {
      out += `<path d="${d}" fill="none" stroke="${pen.strokeStyle}" stroke-width="${n(pen.lineWidth)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    },
  };
  return { pen, svg: () => out };
}
