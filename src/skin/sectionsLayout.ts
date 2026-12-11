/**
 * Geometry for the Multi-Section Graph card (no drawing): how big the card is,
 * where each section sits, which period columns are on screen, and how a
 * section's money figures map onto its drawn height. All in the card's own
 * units, origin at its top-left.
 */
import { niceTicks } from './progressSkin';

export const SECTION_LAYOUT = {
  pad: 10,
  /** Left strip with each section's name, ratio and formula. */
  gutter: 84,
  header: 30,
  /** Bottom strip with the period labels. */
  axis: 22,
  gap: 6,
  /** A key of the layers' names under the axis, when a section has layers. */
  legend: 16,
  /** The grid never starts narrower than this many columns. */
  minColumns: 8,
} as const;

/** The card's size: the gutter plus one column per period, and the sections
 * stacked under the header, each as tall as it was set. */
export function sectionsCardSize(sections: readonly { height: number }[], columnWidth: number, periodCount: number, legend = false): { w: number; h: number } {
  const L = SECTION_LAYOUT;
  const columns = Math.max(L.minColumns, periodCount);
  const stack = sections.reduce((sum, s) => sum + s.height, 0) + L.gap * Math.max(0, sections.length - 1);
  return { w: L.gutter + columns * columnWidth + L.pad, h: L.header + stack + L.axis + L.pad / 2 + (legend ? L.legend : 0) };
}

export interface SectionRect {
  id: string;
  /** From the card's top. */
  y: number;
  h: number;
}

export function sectionRects(sections: readonly { id: string; height: number }[]): SectionRect[] {
  let y: number = SECTION_LAYOUT.header;
  return sections.map((s) => {
    const rect = { id: s.id, y, h: s.height };
    y += s.height + SECTION_LAYOUT.gap;
    return rect;
  });
}

/** Left edge of column `index`. */
export const columnX = (index: number, columnWidth: number): number => SECTION_LAYOUT.gutter + index * columnWidth;

/** The first and last column inside the card-local x range [minX, maxX], so a
 * very long graph only draws what is on screen. Empty is [0, -1]. */
export function visibleColumns(count: number, columnWidth: number, minX: number, maxX: number): [number, number] {
  if (count <= 0 || maxX < SECTION_LAYOUT.gutter) return [0, -1];
  const first = Math.max(0, Math.floor((minX - SECTION_LAYOUT.gutter) / columnWidth));
  const last = Math.min(count - 1, Math.ceil((maxX - SECTION_LAYOUT.gutter) / columnWidth));
  return first > last ? [0, -1] : [first, last];
}

export interface SectionScale {
  /** Where a figure sits on the card, in the section's own plot. */
  yOf: (v: number) => number;
  zeroY: number;
  /** The range the plot covers. */
  lo: number;
  hi: number;
  /** Money units per unit of drawn height: what the "1:N" label says. */
  ratio: number;
  ticks: number[];
  /** True when a figure runs past the plot (only with a set ratio). */
  clips: (v: number) => boolean;
}

/** Maps the figures in `[min, max]` onto a plot `plotH` tall starting at
 * `plotTop`. Automatic (no `ratio`): the range is fitted to the figures with
 * round gridlines. With a ratio: that many money units per drawn unit, with
 * room below zero for what is negative, and anything beyond the plot clipped. */
/** The one ratio that lets the biggest of several sections just fit its plot
 * (with the same headroom the automatic scale leaves), rounded up to a clean
 * number. Sections with no figures are ignored; with none at all it is 1. */
export function sharedRatio(sections: readonly { min: number; max: number; plotH: number }[]): number {
  let need = 0;
  for (const s of sections) {
    if (s.plotH <= 0) continue;
    need = Math.max(need, ((Math.max(0, s.max) - Math.min(0, s.min)) * 1.06) / s.plotH);
  }
  if (!(need > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(need));
  return Number((power * ([1, 2, 2.5, 5, 10].find((m) => m * power >= need - 1e-12) ?? 10)).toPrecision(12));
}

export function sectionScale(min: number, max: number, plotTop: number, plotH: number, ratio?: number): SectionScale {
  const count = plotH < 90 ? 2 : 4;
  if (ratio === undefined) {
    let top = Math.max(0, max);
    const bottom = Math.min(0, min);
    if (top === bottom) top = bottom + 10;
    const ticks = niceTicks(bottom, top + (top - bottom) * 0.06, count);
    const lo = ticks[0]!;
    const hi = ticks[ticks.length - 1]!;
    const yOf = (v: number): number => plotTop + ((hi - v) / (hi - lo)) * plotH;
    return { yOf, zeroY: yOf(0), lo, hi, ratio: (hi - lo) / plotH, ticks, clips: () => false };
  }
  const below = Math.min(Math.max(0, -min) / ratio, plotH / 2);
  const zeroY = plotTop + plotH - below;
  const lo = -below * ratio;
  const hi = (plotH - below) * ratio;
  const yOf = (v: number): number => Math.min(plotTop + plotH, Math.max(plotTop, zeroY - v / ratio));
  return { yOf, zeroY, lo, hi, ratio, ticks: niceTicks(lo, hi, count).filter((t) => t >= lo - 1e-9 && t <= hi + 1e-9), clips: (v) => v > hi + 1e-9 || v < lo - 1e-9 };
}

const significant = (v: number): string => {
  if (v >= 100) return String(Math.round(v / 10) * 10);
  if (v >= 10) return String(Math.round(v));
  return String(Math.round(v * 10) / 10);
};

/** "1:50" for 50 money units per drawn unit; "2:1" for half a unit each. */
export function formatRatio(ratio: number): string {
  if (!(ratio > 0) || !Number.isFinite(ratio)) return '1:1';
  return ratio >= 1 ? `1:${significant(ratio)}` : `${significant(1 / ratio)}:1`;
}

/** The lowest and highest figure a section draws: its total, or for bands the
 * positive and negative stacks. */
export function sectionExtent(total: readonly (number | null)[], segments: readonly { values: readonly (number | null)[] }[], stacked: boolean): { min: number; max: number } {
  let min = 0;
  let max = 0;
  for (let i = 0; i < total.length; i++) {
    if (stacked) {
      let up = 0;
      let down = 0;
      for (const s of segments) {
        const v = s.values[i];
        if (v === null || v === undefined) continue;
        if (v >= 0) up += v;
        else down += v;
      }
      max = Math.max(max, up);
      min = Math.min(min, down);
    } else if (total[i] !== null && total[i] !== undefined) {
      max = Math.max(max, total[i]!);
      min = Math.min(min, total[i]!);
    }
  }
  return { min, max };
}

/** What a drag on the card would resize. */
export type SectionGrip = { kind: 'height'; sectionId: string } | { kind: 'width'; column: number };

/** The grip under `local` (card units, origin at the card's top-left), or
 * undefined. A section's height is dragged by the strip along its lower edge;
 * the column width by the period-label row, grabbed at the column edge nearest
 * the pointer. `tolerance` is how far from a line still counts. */
export function sectionGripAt(
  local: { x: number; y: number },
  sections: readonly { id: string; height: number }[],
  cardWidth: number,
  cardHeight: number,
  columnWidth: number,
  tolerance: number,
): SectionGrip | undefined {
  const L = SECTION_LAYOUT;
  if (local.x < 0 || local.x > cardWidth || local.y < 0 || local.y > cardHeight || sections.length === 0) return undefined;
  const rects = sectionRects(sections);
  for (const r of rects) {
    if (Math.abs(local.y - (r.y + r.h + L.gap / 2)) <= tolerance) return { kind: 'height', sectionId: r.id };
  }
  const last = rects[rects.length - 1]!;
  if (local.x >= L.gutter && local.y > last.y + last.h + L.gap / 2 + tolerance) {
    return { kind: 'width', column: Math.max(1, Math.round((local.x - L.gutter) / columnWidth)) };
  }
  return undefined;
}

/** Where "now" is on the grid, in card units from its left: inside the open
 * (last) period, as far along it as the days recorded so far. */
export function playheadX(periods: readonly { from: number; to: number }[], lastDay: number, columnWidth: number): number | undefined {
  const open = periods[periods.length - 1];
  if (!open) return undefined;
  const length = Math.max(1, open.to - open.from + 1);
  const done = Math.min(1, Math.max(0, (lastDay - open.from + 1) / length));
  return columnX(periods.length - 1, columnWidth) + columnWidth * done;
}
