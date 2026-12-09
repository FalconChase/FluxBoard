import { describe, expect, it } from 'vitest';
import { GraphModel } from '../../core/GraphModel';
import { SimEngine } from '../../core/SimEngine';
import type { NodeDef, NodeKind } from '../../core/types';
import { progressHistory, recordReading } from '../../core/nodes/progress';
import { marketCardRect } from '../marketSkin';
import { openPeriodOf, playheadOf, sectionsCardConfig, sectionsCardData } from '../sectionsCard';
import { SECTION_LAYOUT, sharedRatio, formatRatio, playheadX, sectionExtent, sectionGripAt, sectionRects, sectionScale, sectionsCardSize, visibleColumns } from '../sectionsLayout';
import { COLUMN_WIDTH, SECTION_HEIGHT, withColumnWidth, withSectionHeight } from '../../core/nodes/progressSections';
import { cardThemeOf } from '../../core/nodes/progressSections';
import { PALETTES, drawSectionsCard, sectionAccent } from '../sectionsSkin';

const node = (id: string, kind: NodeKind, config: Record<string, unknown> = {}): NodeDef => ({ id, kind, config });

describe('sections layout', () => {
  const sections = [{ id: 'a', height: 100 }, { id: 'b', height: 60 }];

  it('sizes the card from its sections and periods, never narrower than the minimum grid', () => {
    const L = SECTION_LAYOUT;
    expect(sectionsCardSize(sections, 28, 20)).toEqual({ w: L.gutter + 20 * 28 + L.pad, h: L.header + 160 + L.gap + L.axis + L.pad / 2 });
    expect(sectionsCardSize(sections, 28, 2).w).toBe(L.gutter + L.minColumns * 28 + L.pad);
    expect(sectionsCardSize([], 28, 0).h).toBe(L.header + L.axis + L.pad / 2);
  });

  it('stacks the sections under the header with a gap', () => {
    const L = SECTION_LAYOUT;
    expect(sectionRects(sections)).toEqual([{ id: 'a', y: L.header, h: 100 }, { id: 'b', y: L.header + 100 + L.gap, h: 60 }]);
  });

  it('finds the columns on screen, so a long graph draws only those', () => {
    const g = SECTION_LAYOUT.gutter;
    expect(visibleColumns(1000, 28, g + 28 * 10, g + 28 * 14)).toEqual([10, 14]);
    expect(visibleColumns(1000, 28, -500, 5)).toEqual([0, -1]);
    expect(visibleColumns(5, 28, 0, 99999)).toEqual([0, 4]);
    expect(visibleColumns(0, 28, 0, 100)).toEqual([0, -1]);
  });

  it('fits the figures automatically, with round gridlines and zero on the scale', () => {
    const scale = sectionScale(0, 10000, 10, 100);
    expect(scale.lo).toBe(0);
    expect(scale.hi).toBeGreaterThanOrEqual(10000);
    expect(scale.yOf(scale.hi)).toBeCloseTo(10);
    expect(scale.yOf(scale.lo)).toBeCloseTo(110);
    expect(scale.zeroY).toBeCloseTo(110);
    expect(scale.ratio).toBeCloseTo((scale.hi - scale.lo) / 100);
    expect(scale.clips(1e9)).toBe(false);
    const both = sectionScale(-300, 900, 0, 100);
    expect(both.lo).toBeLessThanOrEqual(-300);
    expect(both.yOf(0)).toBeGreaterThan(0);
    expect(both.yOf(0)).toBeLessThan(100);
    // All zero still gets a drawable range.
    expect(sectionScale(0, 0, 0, 100).hi).toBeGreaterThan(0);
  });

  it('keeps a set ratio and clips what runs past the plot', () => {
    const scale = sectionScale(0, 5000, 0, 80, 50);
    expect(scale.ratio).toBe(50);
    expect(scale.hi).toBe(4000);
    expect(scale.yOf(2000)).toBeCloseTo(40);
    expect(scale.yOf(5000)).toBe(0);
    expect(scale.clips(5000)).toBe(true);
    expect(scale.clips(3999)).toBe(false);
    // Room is made below zero for a negative figure.
    const negative = sectionScale(-1000, 1000, 0, 80, 50);
    expect(negative.zeroY).toBeCloseTo(80 - 20);
    expect(negative.lo).toBe(-1000);
  });

  it('writes a ratio the way the card labels it', () => {
    expect([formatRatio(50), formatRatio(47.3), formatRatio(1234), formatRatio(1), formatRatio(0.5), formatRatio(0), formatRatio(NaN)]).toEqual(['1:50', '1:47', '1:1230', '1:1', '2:1', '1:1', '1:1']);
  });

  it('reads the height a section needs: the total, or the stacks of its bands', () => {
    expect(sectionExtent([5, -3, null, 9], [], false)).toEqual({ min: -3, max: 9 });
    const bands = [{ values: [4, -1] }, { values: [6, -2] }, { values: [-3, 5] }];
    expect(sectionExtent([7, 2], bands, true)).toEqual({ min: -3, max: 10 });
    expect(sectionExtent([], [], false)).toEqual({ min: 0, max: 0 });
  });
});

describe('the sections card', () => {
  function board(sectionsConfig: Record<string, unknown>[] | undefined): { engine: SimEngine; chart: NodeDef } {
    const graph = new GraphModel();
    graph.addNode(node('pay', 'salary', { amount: 100, periodPreset: 'custom', customDays: 1 }));
    graph.addNode(node('save', 'account', { currencyLabel: 'peso' }));
    graph.addNode(node('rent', 'sink'));
    graph.addNode(node('chart', 'progress'));
    graph.addEdge({ id: 'pay-save', source: 'pay', target: 'save', sourcePort: 0, targetPort: 0, flowRate: 1, active: true });
    graph.addEdge({ id: 'save-rent', source: 'save', target: 'rent', sourcePort: 1, targetPort: 0, flowRate: 1, active: true });
    for (const id of ['a', 'b']) {
      graph.addEdge({ id, source: 'save', target: 'chart', sourcePort: 0, targetPort: 0, flowRate: 1, active: true });
      graph.setEdgeKind(id, 'signal');
    }
    graph.updateNodeConfig('save', { schedules: { '1': { kind: 'every', days: 3, amount: 150 } } });
    graph.updateNodeConfig('chart', {
      title: 'Business',
      markers: [{ day: 5, label: 'Capital injected' }],
      ports: [{ id: 'p1', metric: 'value', edgeId: 'a' }, { id: 'p2', metric: 'inflow', edgeId: 'b' }, { id: 'p3', metric: 'outflow', edgeId: 'b' }],
      ...(sectionsConfig ? { sections: sectionsConfig } : {}),
    });
    const engine = new SimEngine(graph);
    for (let i = 0; i < 20; i++) engine.tick(1);
    return { engine, chart: graph.getNode('chart')! };
  }

  const full = [
    { id: 's1', label: 'CASH', ports: ['p1'], accumulate: true, warnBelowZero: true, curve: 'step' },
    { id: 's2', label: 'SALES', ports: ['p2'] },
    { id: 's3', label: 'OPEX', ports: ['p3'], mode: 'stacked', ratio: 10 },
    { id: 's4', label: 'NET', ops: [{ op: 'add', section: 's2' }, { op: 'subtract', section: 's3' }] },
  ];

  it('leaves a graph without sections exactly as it is', () => {
    const { engine, chart } = board(undefined);
    const state = engine.getNodeState('chart') ?? {};
    expect(sectionsCardConfig(chart, state)).toBe(chart.config);
    expect(marketCardRect({ x: 0, y: 0 }, chart.config).w).toBe(380);
  });

  it('grows the card a column for each period, past the usual card limits', () => {
    const { engine, chart } = board(full);
    const state = engine.getNodeState('chart') ?? {};
    const config = sectionsCardConfig(chart, state);
    const columns = Math.max(SECTION_LAYOUT.minColumns, sectionsCardData(chart, state, '', 0).axis.periods.length);
    expect(config.cardWidth).toBe(SECTION_LAYOUT.gutter + columns * 28 + SECTION_LAYOUT.pad);
    expect(config.cardUnbounded).toBe(true);
    const wide = marketCardRect({ x: 0, y: 0 }, { ...config, cardWidth: 5000 });
    expect(wide.w).toBe(5000);
    const day = sectionsCardConfig(chart, state, 7);
    expect(day.cardWidth).toBeLessThan(config.cardWidth as number);
  });

  it('computes every section over the shared grid, and a formula from the others', () => {
    const { engine, chart } = board(full);
    const data = sectionsCardData(chart, engine.getNodeState('chart') ?? {}, '₱', 0);
    expect(data.sections.map((s) => s.label)).toEqual(['CASH', 'SALES', 'OPEX', 'NET']);
    const n = data.axis.periods.length;
    expect(n).toBeGreaterThan(5);
    for (const section of data.sections) expect(data.results[section.id]!.total).toHaveLength(n);
    const sales = data.results.s2!.total;
    const opex = data.results.s3!.total;
    expect(data.results.s4!.total).toEqual(sales.map((v, i) => Math.round(((v ?? 0) - (opex[i] ?? 0)) * 100) / 100));
    expect(data.markers[0]).toMatchObject({ day: 5, label: 'Capital injected' });
  });

  it('draws without throwing, for sections, a half-empty graph and no figures at all', () => {
    const calls: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (target, prop: string) => (prop === 'measureText' ? (t: string) => ({ width: t.length * 5 }) : prop in target ? target[prop] : (...args: unknown[]) => void calls.push(`${prop}:${args.length}`)),
      set: (target, prop: string, value) => ((target[prop] = value), true),
    }) as unknown as CanvasRenderingContext2D;
    const { engine, chart } = board(full);
    const state = engine.getNodeState('chart') ?? {};
    const data = sectionsCardData(chart, state, '₱', 0);
    const size = sectionsCardConfig(chart, state);
    expect(() => drawSectionsCard(ctx, data, { x: 0, y: 0 }, 1, size.cardWidth as number, size.cardHeight as number)).not.toThrow();
    expect(calls.length).toBeGreaterThan(100);
    // Only part of the card on screen: far fewer strokes.
    const before = calls.length;
    drawSectionsCard(ctx, data, { x: 0, y: 0 }, 1, size.cardWidth as number, size.cardHeight as number, { minX: 0, maxX: 120 });
    expect(calls.length - before).toBeLessThan(before);
    // Later frames ease the open period; an earlier clock snaps back.
    expect(() => drawSectionsCard(ctx, { ...data, elapsedMs: 100 }, { x: 0, y: 0 }, 1, 500, 400)).not.toThrow();
    expect(() => drawSectionsCard(ctx, { ...data, elapsedMs: 0 }, { x: 0, y: 0 }, 1, 500, 400)).not.toThrow();
    const empty = board([{ id: 's1', label: 'EMPTY' }]);
    const blank = sectionsCardData(empty.chart, {}, '', 0);
    expect(() => drawSectionsCard(ctx, blank, { x: 0, y: 0 }, 1, 300, 200)).not.toThrow();
  });

  it('has a dark glow look by default and a plain white one on request', () => {
    expect([cardThemeOf({}), cardThemeOf({ cardTheme: 'light' }), cardThemeOf({ cardTheme: 'neon' })]).toEqual(['dark', 'light', 'dark']);
    const { engine, chart } = board(full);
    const state = engine.getNodeState('chart') ?? {};
    expect(sectionsCardData(chart, state, '', 0).theme).toBe('dark');
    const light = sectionsCardData({ ...chart, config: { ...chart.config, cardTheme: 'light' } }, state, '', 0);
    expect(light.theme).toBe('light');
    const fills: unknown[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (target, prop: string) => (prop === 'measureText' ? (t: string) => ({ width: t.length * 5 }) : prop in target ? target[prop] : () => undefined),
      set: (target, prop: string, value) => {
        if (prop === 'fillStyle') fills.push(value);
        target[prop] = value;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    drawSectionsCard(ctx, light, { x: 0, y: 0 }, 1, 600, 400);
    expect(fills[0]).toBe('#ffffff');
    expect(fills).not.toContain(PALETTES.dark.bg);
    fills.length = 0;
    drawSectionsCard(ctx, { ...light, theme: 'dark' }, { x: 0, y: 0 }, 1, 600, 400);
    expect(fills[0]).toBe(PALETTES.dark.bg);
    // Accents are darker on white so names and lines still read.
    expect(sectionAccent(0, 'light')).not.toBe(sectionAccent(0, 'dark'));
    expect(sectionAccent(8, 'light')).toBe(sectionAccent(0, 'light'));
  });
});

describe('sections card grips and placement', () => {
  const sections = [{ id: 'a', height: 100 }, { id: 'b', height: 60 }];
  const L = SECTION_LAYOUT;
  const size = sectionsCardSize(sections, 28, 20);
  const at = (x: number, y: number) => sectionGripAt({ x, y }, sections, size.w, size.h, 28, 4);

  it('finds a section height grip on its lower edge, in the gutter or the plot', () => {
    const edge = L.header + 100 + L.gap / 2;
    expect(at(10, edge)).toEqual({ kind: 'height', sectionId: 'a' });
    expect(at(300, edge + 3)).toEqual({ kind: 'height', sectionId: 'a' });
    expect(at(300, L.header + 100 + L.gap + 60 + L.gap / 2)).toEqual({ kind: 'height', sectionId: 'b' });
    expect(at(300, L.header + 50)).toBeUndefined();
  });

  it('finds the column-width grip on the period-label row, counting columns from the grab', () => {
    const y = size.h - 6;
    expect(at(L.gutter + 28 * 5 + 3, y)).toEqual({ kind: 'width', column: 5 });
    expect(at(L.gutter + 2, y)).toEqual({ kind: 'width', column: 1 });
    expect(at(20, y)).toBeUndefined();
  });

  it('finds nothing outside the card or on a card with no sections', () => {
    expect(at(-5, 40)).toBeUndefined();
    expect(at(size.w + 5, 40)).toBeUndefined();
    expect(sectionGripAt({ x: 50, y: 40 }, [], 300, 100, 28, 4)).toBeUndefined();
  });

  it('keeps a dragged height and column width within their limits', () => {
    const config = { sections: [{ id: 'a', label: 'A', height: 96 }, { id: 'b', label: 'B', height: 96 }] };
    const grown = withSectionHeight(config, 'a', 140.4).sections as { id: string; height: number }[];
    expect(grown.map((s) => s.height)).toEqual([140, 96]);
    expect((withSectionHeight(config, 'b', -50).sections as { height: number }[])[1]!.height).toBe(SECTION_HEIGHT.min);
    expect((withSectionHeight(config, 'b', 9999).sections as { height: number }[])[1]!.height).toBe(SECTION_HEIGHT.max);
    expect(withColumnWidth(31.6)).toEqual({ columnWidth: 32 });
    expect(withColumnWidth(0)).toEqual({ columnWidth: COLUMN_WIDTH.min });
    expect(withColumnWidth(1e6)).toEqual({ columnWidth: COLUMN_WIDTH.max });
  });

  it('hangs a sections card under its node by its top-left, whatever side is set, so it grows right and down', () => {
    const config = { cardUnbounded: true, cardWidth: 600, cardHeight: 300, cardSide: 'above' };
    const a = marketCardRect({ x: 100, y: 50 }, config);
    const b = marketCardRect({ x: 100, y: 50 }, { ...config, cardWidth: 1200, cardHeight: 500, cardSide: 'left' });
    expect([b.x, b.y]).toEqual([a.x, a.y]);
    expect(a.y).toBeGreaterThan(50);
    expect(a.x).toBeLessThan(100);
  });
});

describe('section looks', () => {
  function board(sections: Record<string, unknown>[]): { engine: SimEngine; chart: NodeDef } {
    const graph = new GraphModel();
    graph.addNode(node('pay', 'salary', { amount: 100, periodPreset: 'custom', customDays: 1 }));
    graph.addNode(node('save', 'account', { currencyLabel: 'peso' }));
    graph.addNode(node('chart', 'progress'));
    graph.addEdge({ id: 'pay-save', source: 'pay', target: 'save', sourcePort: 0, targetPort: 0, flowRate: 1, active: true });
    for (const id of ['a', 'b']) {
      graph.addEdge({ id, source: 'save', target: 'chart', sourcePort: 0, targetPort: 0, flowRate: 1, active: true });
      graph.setEdgeKind(id, 'signal');
    }
    graph.updateNodeConfig('chart', { ports: [{ id: 'p1', metric: 'value', edgeId: 'a' }, { id: 'p2', metric: 'inflow', edgeId: 'b' }], sections });
    const engine = new SimEngine(graph);
    for (let i = 0; i < 20; i++) engine.tick(1);
    return { engine, chart: graph.getNode('chart')! };
  }
  const sectionsWith = (look: string, mode: string) => [
    { id: 's1', label: 'CASH', ports: ['p1'], mode, look },
    { id: 's2', label: 'OUT', ports: ['p2'], mode: 'stacked', look },
  ];
  const recorder = () => {
    const calls: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (target, prop: string) => (prop === 'measureText' ? (t: string) => ({ width: t.length * 5 }) : prop in target ? target[prop] : (...args: unknown[]) => { calls.push(prop); void args; }),
      set: (target, prop: string, value) => {
        target[prop] = value;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    return { ctx, calls };
  };

  it.each(['plain', 'coins', 'liquid', 'glow'])('draws the %s look for a line section and a stacked one', (look) => {
    for (const mode of ['line', 'stacked']) {
      const { engine, chart } = board(sectionsWith(look, mode));
      const state = engine.getNodeState('chart') ?? {};
      const data = sectionsCardData(chart, state, '', 0);
      expect(data.sections.map((s) => s.look)).toEqual([look, look]);
      const { ctx, calls } = recorder();
      const size = sectionsCardConfig(chart, state);
      expect(() => drawSectionsCard(ctx, data, { x: 0, y: 0 }, 1, size.cardWidth as number, size.cardHeight as number)).not.toThrow();
      expect(calls.length).toBeGreaterThan(20);
    }
  });

  it('gives coins and liquid their own strokes: rounded discs, an ellipse surface', () => {
    const coins = recorder();
    const liquid = recorder();
    for (const [look, rec] of [['coins', coins], ['liquid', liquid]] as const) {
      const { engine, chart } = board(sectionsWith(look, 'stacked'));
      const state = engine.getNodeState('chart') ?? {};
      const size = sectionsCardConfig(chart, state);
      drawSectionsCard(rec.ctx, sectionsCardData(chart, state, '', 0), { x: 0, y: 0 }, 1, size.cardWidth as number, size.cardHeight as number);
    }
    expect(coins.calls.filter((c) => c === 'roundRect').length).toBeGreaterThan(5);
    expect(liquid.calls).toContain('ellipse');
    expect(liquid.calls).toContain('clip');
  });
});

describe('the now playhead', () => {
  it('sits inside the open period, as far along as the days recorded', () => {
    const periods = [{ from: 1, to: 3 }, { from: 4, to: 6 }];
    const cw = 24;
    const start = playheadX(periods, 4, cw)!;
    expect(playheadX(periods, 5, cw)! - start).toBeCloseTo(cw / 3);
    expect(playheadX(periods, 6, cw)! - start).toBeCloseTo((cw * 2) / 3);
    expect(playheadX([], 1, cw)).toBeUndefined();
  });

  it('is hidden until switched on, then drawn on a sections card, with the day in a flag', () => {
    const graph = new GraphModel();
    graph.addNode(node('pay', 'salary', { amount: 100, periodPreset: 'custom', customDays: 1 }));
    graph.addNode(node('save', 'account', { currencyLabel: 'peso' }));
    graph.addNode(node('chart', 'progress'));
    graph.addEdge({ id: 'pay-save', source: 'pay', target: 'save', sourcePort: 0, targetPort: 0, flowRate: 1, active: true });
    graph.addEdge({ id: 'a', source: 'save', target: 'chart', sourcePort: 0, targetPort: 0, flowRate: 1, active: true });
    graph.setEdgeKind('a', 'signal');
    graph.updateNodeConfig('chart', { ports: [{ id: 'p1', metric: 'value', edgeId: 'a' }], sections: [{ id: 's1', label: 'CASH', ports: ['p1'] }] });
    const engine = new SimEngine(graph);
    for (let i = 0; i < 10; i++) engine.tick(1);
    const chart = graph.getNode('chart')!;
    const state = engine.getNodeState('chart') ?? {};
    const now = playheadOf(chart, state);
    expect(now?.day).toBeGreaterThan(0);
    expect(sectionsCardData(chart, state, '', 0).playhead).toBeUndefined();
    graph.updateNodeConfig('chart', { showPlayhead: true });
    expect(sectionsCardData(graph.getNode('chart')!, state, '', 0).playhead).toEqual(now);
    graph.updateNodeConfig('chart', { showPlayhead: false });
    expect(sectionsCardData(graph.getNode('chart')!, state, '', 0).playhead).toBeUndefined();
  });
});

describe('the open period', () => {
  const axis = { periods: [{ to: 3 }, { to: 6 }] };
  it('is the last period only while its final day is not reached', () => {
    expect(openPeriodOf(axis, { days: [1, 2, 3, 4] })).toBe(1);
    expect(openPeriodOf(axis, { days: [1, 2, 3, 4, 5, 6] })).toBeUndefined();
    expect(openPeriodOf({ periods: [] }, { days: [] })).toBeUndefined();
  });
});

describe('the frozen first column', () => {
  function build() {
    const graph = new GraphModel();
    graph.addNode(node('pay', 'salary', { amount: 100, periodPreset: 'custom', customDays: 1 }));
    graph.addNode(node('save', 'account', { currencyLabel: 'peso' }));
    graph.addNode(node('chart', 'progress'));
    graph.addEdge({ id: 'pay-save', source: 'pay', target: 'save', sourcePort: 0, targetPort: 0, flowRate: 1, active: true });
    graph.addEdge({ id: 'a', source: 'save', target: 'chart', sourcePort: 0, targetPort: 0, flowRate: 1, active: true });
    graph.setEdgeKind('a', 'signal');
    graph.updateNodeConfig('chart', { period: 1, followProjectPeriod: false, autoPeriod: false, windowPeriods: 40, ports: [{ id: 'p1', metric: 'value', edgeId: 'a' }], sections: [{ id: 's1', label: 'CASH', ports: ['p1'] }] });
    const engine = new SimEngine(graph);
    for (let i = 0; i < 60; i++) engine.tick(1);
    return { chart: graph.getNode('chart')!, state: engine.getNodeState('chart') ?? {} };
  }
  const draw = (frozen: boolean, freezeX: number | undefined) => {
    const { chart, state } = build();
    const texts: { text: string; x: number }[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (target, prop: string) => (prop === 'measureText' ? (t: string) => ({ width: t.length * 5 }) : prop === 'fillText' ? (t: string, x: number) => texts.push({ text: t, x }) : prop in target ? target[prop] : () => undefined),
      set: (target, prop: string, value) => {
        target[prop] = value;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    const size = sectionsCardConfig(chart, state);
    const data = { ...sectionsCardData(chart, state, '$', 0), freezeColumn: frozen };
    drawSectionsCard(ctx, data, { x: 0, y: 0 }, 1, size.cardWidth as number, size.cardHeight as number, freezeX === undefined ? undefined : { minX: freezeX, maxX: freezeX + 300, freezeX });
    return texts;
  };

  it('is on unless switched off, and only the data carries the choice', () => {
    expect(sectionsCardData(build().chart, build().state, '', 0).freezeColumn).toBe(true);
  });

  it('draws the section name again at the screen edge when the card is scrolled', () => {
    const still = draw(true, undefined).filter((t) => t.text === 'CASH');
    const scrolled = draw(true, 400).filter((t) => t.text === 'CASH');
    expect(still).toHaveLength(1);
    expect(scrolled).toHaveLength(2);
    expect(scrolled.map((t) => t.x).sort((a, b) => a - b)[1]).toBeGreaterThan(400);
  });

  it('does nothing extra when switched off or not scrolled', () => {
    expect(draw(false, 400).filter((t) => t.text === 'CASH')).toHaveLength(1);
    expect(draw(true, 0).filter((t) => t.text === 'CASH')).toHaveLength(1);
  });
});

describe('the stacked area shape', () => {
  function build(mode: string, curve: string) {
    const graph = new GraphModel();
    graph.addNode(node('pay', 'salary', { amount: 100, periodPreset: 'custom', customDays: 1 }));
    graph.addNode(node('save', 'account', { currencyLabel: 'peso' }));
    graph.addNode(node('chart', 'progress'));
    graph.addEdge({ id: 'pay-save', source: 'pay', target: 'save', sourcePort: 0, targetPort: 0, flowRate: 1, active: true });
    for (const id of ['a', 'b']) {
      graph.addEdge({ id, source: 'save', target: 'chart', sourcePort: 0, targetPort: 0, flowRate: 1, active: true });
      graph.setEdgeKind(id, 'signal');
    }
    graph.updateNodeConfig('chart', {
      period: 3,
      followProjectPeriod: false,
      ports: [{ id: 'p1', metric: 'value', edgeId: 'a', label: 'Labor' }, { id: 'p2', metric: 'inflow', edgeId: 'b', label: 'Rent' }],
      sections: [{ id: 's1', label: 'OPEX', ports: ['p1', 'p2'], mode, curve }],
    });
    const engine = new SimEngine(graph);
    for (let i = 0; i < 24; i++) engine.tick(1);
    return { chart: graph.getNode('chart')!, state: engine.getNodeState('chart') ?? {} };
  }
  const recorder = () => {
    const calls: string[] = [];
    const texts: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (target, prop: string) => (prop === 'measureText' ? (t: string) => ({ width: t.length * 5 }) : prop === 'fillText' ? (t: string) => texts.push(t) : prop in target ? target[prop] : () => { calls.push(prop); }),
      set: (target, prop: string, value) => {
        target[prop] = value;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    return { ctx, calls, texts };
  };
  const drawn = (mode: string, curve: string) => {
    const { chart, state } = build(mode, curve);
    const size = sectionsCardConfig(chart, state);
    const rec = recorder();
    drawSectionsCard(rec.ctx, sectionsCardData(chart, state, '$', 0), { x: 0, y: 0 }, 1, size.cardWidth as number, size.cardHeight as number);
    return { ...rec, size, chart, state };
  };

  it('draws each curve as joined layers, not columns', () => {
    const smooth = drawn('area', 'smooth');
    const straight = drawn('area', 'straight');
    const step = drawn('area', 'step');
    expect(smooth.calls).toContain('bezierCurveTo');
    expect(straight.calls).not.toContain('bezierCurveTo');
    expect(straight.calls.filter((c) => c === 'lineTo').length).toBeGreaterThan(smooth.calls.filter((c) => c === 'lineTo').length);
    expect(step.calls).toContain('closePath');
    expect(drawn('stacked', 'smooth').calls).not.toContain('bezierCurveTo');
  });

  it('names the layers in a key under the card, and makes room for it', () => {
    const area = drawn('area', 'straight');
    expect(area.texts).toEqual(expect.arrayContaining(['Labor', 'Rent']));
    const line = drawn('line', 'smooth');
    expect(line.texts).not.toContain('Labor');
    expect((area.size.cardHeight as number) - (line.size.cardHeight as number)).toBe(SECTION_LAYOUT.legend);
  });
});

describe('axis labels, look-back and stop flags on the card', () => {
  const chart = (config: Record<string, unknown>): NodeDef => ({ id: 'chart', kind: 'progress', config: { ports: [{ id: 'p1', metric: 'value' }], sections: [{ id: 's1', ports: ['p1'], stopAt: 0 }], period: 7, followProjectPeriod: false, ...config } });
  let history = progressHistory({});
  for (let day = 1; day <= 30; day++) history = recordReading(history, day, new Map([['p1', { value: day, money: true }]]));
  const state = { history, stops: [{ day: 12, label: 'CASH', section: 's1' }] };

  it('labels each column and captions the axis', () => {
    const data = sectionsCardData(chart({ axisUnit: 'week' }), state, '', 0);
    expect(data.labels).toEqual(['W1', 'W2', 'W3', 'W4', 'W5']);
    expect(data.caption).toBe('Week');
    expect(sectionsCardData(chart({ axisUnit: 'date', startDate: '2025-01-01' }), state, '', 0).labels![1]).toBe('8 Jan 2025');
  });

  it('flags the day a section stopped the run, in red', () => {
    expect(sectionsCardData(chart({}), state, '', 0).markers).toEqual([{ day: 12, label: 'CASH hit its limit', color: '#ef4444' }]);
    expect(sectionsCardData(chart({ viewUntil: 7 }), state, '', 0).markers).toEqual([]);
  });

  it('flatlines a section from the day it hit its limit, and only while it has one', () => {
    const totals = (config: Record<string, unknown>) => sectionsCardData(chart(config), state, '', 0).results['s1']!.total;
    const held = totals({ period: 1 });
    expect(held[10]).toBe(11);
    expect(held.slice(11)).toEqual(Array(19).fill(12));
    const noLimit = totals({ period: 1, sections: [{ id: 's1', ports: ['p1'] }] });
    expect(noLimit[29]).toBe(30);
  });

  it('shows the past without the playhead or the open period', () => {
    const past = sectionsCardData(chart({ viewUntil: 14, showPlayhead: true }), state, '', 0);
    expect(past.axis.periods.at(-1)!.to).toBe(14);
    expect(past.playhead).toBeUndefined();
    expect(past.openPeriod).toBeUndefined();
  });
});

describe('the project axis on the card', () => {
  let history = progressHistory({});
  for (let day = 1; day <= 14; day++) history = recordReading(history, day, new Map([['p1', { value: day, money: true }]]));
  const base = { ports: [{ id: 'p1', metric: 'value' }], sections: [{ id: 's1', ports: ['p1'] }], period: 7, followProjectPeriod: false };
  it('labels a graph that follows the project, and leaves one that chose its own', () => {
    const project = { unit: 'week' } as const;
    const follows = sectionsCardData({ id: 'c', kind: 'progress', config: base }, { history }, '', 0, 1, project);
    expect(follows.labels).toEqual(['W1', 'W2']);
    expect(follows.caption).toBe('Week');
    const own = sectionsCardData({ id: 'c', kind: 'progress', config: { ...base, axisUnit: 'day' } }, { history }, '', 0, 1, project);
    expect(own.labels).toEqual(['1', '8']);
  });
});

describe('one scale for every section', () => {
  it('picks the ratio that lets the biggest section just fit, rounded up to a clean number', () => {
    // 1000 over a 78-high plot with 6% headroom needs 13.6 per unit: next clean step is 20.
    expect(sharedRatio([{ min: 0, max: 1000, plotH: 78 }, { min: 0, max: 100, plotH: 78 }])).toBe(20);
    expect(sharedRatio([{ min: -500, max: 500, plotH: 100 }])).toBe(20);
    expect(sharedRatio([{ min: 0, max: 0, plotH: 78 }])).toBe(1);
    expect(sharedRatio([])).toBe(1);
    expect(sharedRatio([{ min: 0, max: 5, plotH: 78 }])).toBe(0.1);
  });

  let history = progressHistory({});
  for (let day = 1; day <= 6; day++) history = recordReading(history, day, new Map([['p1', { value: day * 200, money: true }], ['p2', { value: day * 20, money: true }]]));
  const config = (extra: Record<string, unknown>) => ({
    ports: [{ id: 'p1', metric: 'value' }, { id: 'p2', metric: 'value' }],
    sections: [{ id: 'big', label: 'BIG', ports: ['p1'] }, { id: 'small', label: 'SMALL', ports: ['p2'] }],
    ...extra,
  });
  const ratios = (extra: Record<string, unknown>): string[] => {
    const texts: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, prop: string) => (prop === 'measureText' ? (x: string) => ({ width: x.length * 5 }) : prop === 'fillText' ? (x: string) => texts.push(x) : prop in t ? t[prop] : () => undefined),
      set: (t, prop: string, v) => ((t[prop] = v), true),
    }) as unknown as CanvasRenderingContext2D;
    const n: NodeDef = { id: 'c', kind: 'progress', config: config(extra) };
    const size = sectionsCardConfig(n, { history });
    drawSectionsCard(ctx, sectionsCardData(n, { history }, '', 0), { x: 0, y: 0 }, 1, size.cardWidth as number, size.cardHeight as number);
    return texts.filter((t) => /^\(1:/.test(t));
  };

  it('keeps each section on its own scale by default', () => {
    const own = ratios({});
    expect(own).toHaveLength(2);
    expect(own[0]).not.toBe(own[1]);
  });

  it('draws every section at the same ratio when shared, fixed or custom', () => {
    const shared = ratios({ scaleMode: 'shared' });
    expect(shared[0]).toBe(shared[1]);
    expect(ratios({ scaleMode: 'fixed' })).toEqual(['(1:1)', '(1:1)']);
    expect(ratios({ scaleMode: 'fixed', scaleRatio: 25 })).toEqual(['(1:25)', '(1:25)']);
  });

  it('lets a section with its own ratio keep it', () => {
    const mixed = ratios({ scaleMode: 'fixed', scaleRatio: 25, sections: [{ id: 'big', label: 'BIG', ports: ['p1'], ratio: 5 }, { id: 'small', label: 'SMALL', ports: ['p2'] }] });
    expect(mixed).toEqual(['(1:5)', '(1:25)']);
  });

  it('reads the setting back, falling to the default for nonsense', () => {
    const data = (extra: Record<string, unknown>) => sectionsCardData({ id: 'c', kind: 'progress', config: config(extra) }, { history }, '', 0).scale;
    expect(data({})).toEqual({ mode: 'own', ratio: 1 });
    expect(data({ scaleMode: 'shared' })).toEqual({ mode: 'shared', ratio: 1 });
    expect(data({ scaleMode: 'fixed', scaleRatio: 0 })).toEqual({ mode: 'fixed', ratio: 1 });
    expect(data({ scaleMode: 'weird', scaleRatio: 'x' })).toEqual({ mode: 'own', ratio: 1 });
  });
});
