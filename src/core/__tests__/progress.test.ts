import { describe, expect, it } from 'vitest';
import { SkinConfig } from '../../skin/SkinConfig';
import { formatAmount, formatAxis, goalProgress, niceTicks, progressHeading, progressSeries, progressSymbol, type ProgressSeries } from '../../skin/progressSkin';
import { GraphModel } from '../GraphModel';
import { SimEngine } from '../SimEngine';
import { MAX_DAYS, MAX_DAYS_SECTIONS, MAX_ENTRIES, flowBuckets, progressHistory, progressWiringError, recordReading, trackedValue, windowStart, type ProgressHistory } from '../nodes/progress';
import type { NodeDef, NodeKind } from '../types';

const node = (id: string, kind: NodeKind, config: Record<string, unknown> = {}): NodeDef => ({ id, kind, config });

let edgeSeq = 0;
function link(graph: GraphModel, source: string, target: string, observer = false): string {
  const id = `e${edgeSeq++}`;
  graph.addEdge({ id, source, target, sourcePort: 0, targetPort: 0, flowRate: 1, active: true });
  if (observer) graph.setEdgeKind(id, 'signal');
  return id;
}

/** A salary paying 100.00 a day into a savings account, with a graph. */
function savings(): { graph: GraphModel; engine: SimEngine } {
  const graph = new GraphModel();
  graph.addNode(node('pay', 'salary', { amount: 100, periodPreset: 'custom', customDays: 1 }));
  graph.addNode(node('save', 'account', { currencyLabel: 'peso' }));
  graph.addNode(node('chart', 'progress'));
  link(graph, 'pay', 'save');
  return { graph, engine: new SimEngine(graph) };
}

const run = (engine: SimEngine, ticks: number): void => {
  for (let i = 0; i < ticks; i++) engine.tick(1);
};

const historyOf = (engine: SimEngine): ProgressHistory => progressHistory(engine.getNodeState('chart') ?? {});
const balanceOf = (engine: SimEngine): number => Number(engine.getNodeState('save')?.balance ?? 0);

describe('progress graph tracking', () => {
  it('records a balance without taking anything from the node', () => {
    const plain = savings();
    run(plain.engine, 20);
    const tracked = savings();
    link(tracked.graph, 'save', 'chart', true);
    run(tracked.engine, 20);
    expect(balanceOf(tracked.engine)).toBeGreaterThan(0);
    expect(balanceOf(tracked.engine)).toBe(balanceOf(plain.engine));
    expect(tracked.engine.getItemsInFlight().every((i) => tracked.graph.getEdge(i.edgeId)!.target !== 'chart')).toBe(true);
    const history = historyOf(tracked.engine);
    expect(history.days.length).toBeGreaterThanOrEqual(19);
    expect(history.series.save!.at(-1)).toBe(balanceOf(tracked.engine) / 100);
    expect(history.money.save).toBe(true);
  });

  it('clears on reset and replays the same curve', () => {
    const { graph, engine } = savings();
    link(graph, 'save', 'chart', true);
    run(engine, 15);
    const first = historyOf(engine);
    engine.resetState();
    expect(historyOf(engine).days).toEqual([]);
    run(engine, 15);
    expect(historyOf(engine)).toEqual(first);
    const copy = new SimEngine(graph);
    copy.importState(engine.exportState());
    expect(historyOf(copy)).toEqual(first);
  });

  it('pads a series linked mid-run and drops one unlinked', () => {
    const { graph, engine } = savings();
    graph.addNode(node('tally', 'counter'));
    const first = link(graph, 'save', 'chart', true);
    run(engine, 3);
    link(graph, 'tally', 'chart', true);
    run(engine, 2);
    expect(historyOf(engine).series.tally).toEqual([null, null, null, 0, 0]);
    graph.removeEdge(first);
    run(engine, 1);
    expect(Object.keys(historyOf(engine).series)).toEqual(['tally']);
  });

  it('rolls the oldest days and entries off the end', () => {
    let history = progressHistory({});
    for (let day = 1; day <= MAX_DAYS + 50; day++) history = recordReading(history, day, new Map([['a', { value: day, money: false }]]));
    expect(history.days).toHaveLength(MAX_DAYS);
    expect(history.days[0]).toBe(51);
    expect(history.series.a).toEqual(history.days);
    expect(history.inflow.a).toHaveLength(MAX_DAYS);
    expect(history.entries).toHaveLength(MAX_ENTRIES);
    expect(history.days[windowStart(history.days, 30)]).toBe(MAX_DAYS + 21);
  });

  it('keeps a passbook of money in and out, even both on one day', () => {
    const reading = (value: number, totalIn: number, totalOut: number) => new Map([['a', { value, money: true, totalIn, totalOut }]]);
    let history = recordReading(progressHistory({}), 1, reading(0, 0, 0));
    history = recordReading(history, 2, reading(1000, 1000, 0));
    history = recordReading(history, 3, reading(1200, 1500, 300));
    // A second tick of the same day adds to that day.
    history = recordReading(history, 3, reading(1100, 1500, 400));
    expect(history.days).toEqual([1, 2, 3]);
    expect(history.inflow.a).toEqual([0, 1000, 500]);
    expect(history.outflow.a).toEqual([0, 0, 400]);
    expect(history.entries.map((e) => [e.day, e.amount, e.balance])).toEqual([[2, 1000, 1000], [3, 500, 1500], [3, -300, 1200], [3, -100, 1100]]);
    expect(flowBuckets(history, ['a'], 0, 7)).toEqual([{ from: 1, to: 7, into: 1500, out: 400 }]);
    expect(flowBuckets(history, ['a'], 1, 1)).toEqual([{ from: 3, to: 3, into: 500, out: 400 }]);
  });

  it('records an account paying out on a schedule', () => {
    const { graph, engine } = savings();
    graph.addNode(node('rent', 'sink'));
    link(graph, 'save', 'rent');
    graph.updateNodeConfig('save', { schedules: { '0': { kind: 'every', days: 3, amount: 150 } } });
    link(graph, 'save', 'chart', true);
    run(engine, 15);
    const history = historyOf(engine);
    const total = (list: number[]) => list.reduce((a, b) => a + b, 0);
    expect(total(history.outflow.save!)).toBeGreaterThan(0);
    expect(history.entries.some((e) => e.amount === -150)).toBe(true);
    expect(total(history.inflow.save!) - total(history.outflow.save!)).toBe(balanceOf(engine) / 100 - history.series.save![0]!);
  });

  it('reads each kind of node', () => {
    expect(trackedValue(node('d', 'debt'), { principal: 500000, interest: 2500 })).toEqual({ value: 5025, money: true });
    expect(trackedValue(node('s', 'buffer'), { queue: [{ value: 150 }, { value: 50 }] })).toEqual({ value: 2, money: true });
    expect(trackedValue(node('s', 'buffer'), { queue: [{}, {}, {}] })).toEqual({ value: 3, money: false });
    expect(trackedValue(node('s', 'buffer'), { queue: [] }, true)).toEqual({ value: 0, money: true });
    expect(trackedValue(node('y', 'yield'), { balance: 12345 })).toEqual({ value: 123.45, money: true, totalIn: 0, totalOut: 0 });
    expect(trackedValue(node('l', 'allocator'), { allocatedCount: 2, allocatedTotal: 900 })).toEqual({ value: 9, money: true });
    expect(trackedValue(node('k', 'sink'), { consumedCount: 4 })).toEqual({ value: 4, money: false });
  });

  it('only accepts up to three trackable nodes, each once', () => {
    const graph = new GraphModel();
    graph.addNode(node('chart', 'progress'));
    const chart = graph.getNode('chart')!;
    for (const id of ['a', 'b', 'c', 'd']) graph.addNode(node(id, 'account'));
    graph.addNode(node('g', 'gate'));
    const check = (id: string) => progressWiringError(graph.getNode(id)!, chart, graph.inputEdges('chart'));
    expect(check('a')).toBeUndefined();
    expect(check('g')).toMatch(/tracks/);
    expect(progressWiringError(chart, graph.getNode('a')!, [])).toMatch(/only listens/);
    link(graph, 'a', 'chart', true);
    expect(check('a')).toMatch(/already/);
    link(graph, 'b', 'chart', true);
    link(graph, 'c', 'chart', true);
    expect(check('d')).toMatch(/up to 3/);
  });
});

describe('progress graph chart', () => {
  it('names and colors each series, and takes the symbol from the tracked node', () => {
    const { graph, engine } = savings();
    graph.addNode(node('rent', 'account'));
    graph.updateNodeConfig('chart', { seriesStyles: { rent: { label: 'Rent fund' } } });
    link(graph, 'save', 'chart', true);
    link(graph, 'rent', 'chart', true);
    run(engine, 4);
    const series = progressSeries(graph.getNode('chart')!, graph, new SkinConfig(), (id) => engine.getNodeState(id));
    expect(series.map((s) => s.label)).toEqual(['Account', 'Rent fund']);
    expect(series[0]!.color).not.toBe(series[1]!.color);
    const tracked = series.map((s) => graph.getNode(s.id)!);
    expect(progressSymbol({ currencyLabel: 'auto' }, tracked)).toBe('₱');
    expect(progressSymbol({ currencyLabel: 'dollar' }, tracked)).toBe('$');
    expect(progressSymbol({ currencyLabel: 'none' }, tracked)).toBe('');
  });

  it('formats figures and picks round gridlines', () => {
    expect(formatAmount(-1250.5, '$')).toBe('-$1,250.5');
    expect([formatAxis(50000, '₱'), formatAxis(1500000, '$'), formatAxis(750, '')]).toEqual(['₱50K', '$1.5M', '750']);
    expect(niceTicks(0, 53000)).toEqual([0, 20000, 40000, 60000]);
    const ticks = niceTicks(-300, 900);
    expect(ticks[0]).toBeLessThanOrEqual(-300);
    expect(ticks.at(-1)).toBeGreaterThanOrEqual(900);
  });

  it('measures progress toward a savings goal or a debt payoff', () => {
    const series = (current: number, values: number[]) => ({ current, values }) as ProgressSeries;
    expect(goalProgress(series(12500, [0, 5000]), 50000)).toEqual({ percent: 25, reached: false });
    // Overshooting the target still counts as reaching it.
    expect(goalProgress(series(36000, [0, 5000, 20000]), 12000)).toEqual({ percent: 100, reached: true });
    expect(goalProgress(series(2500, [0, 10000, 6000]), 0)).toEqual({ percent: 75, reached: false });
    expect(goalProgress(series(0, [10000]), 0)).toEqual({ percent: 100, reached: true });
    expect(goalProgress(series(0, [0]), 0)).toBeUndefined();
  });
});

describe('progress graph total', () => {
  const figure = (id: string, current: number): ProgressSeries => ({ id, label: id, defaultLabel: id, color: '#fff', money: true, current, values: [] });
  it('adds the tracked figures into the title only when asked', () => {
    const series = [figure('a', 1000), figure('b', 900), figure('c', 8099.6)];
    expect(progressHeading({ title: 'Total' }, series, '$')).toBe('Total');
    expect(progressHeading({ title: 'Total', showTotal: true }, series, '$')).toBe('Total: $10,000');
    expect(progressHeading({ title: 'Total', showTotal: true }, [], '$')).toBe('Total');
  });
});

describe('how long the record is kept', () => {
  const run = (maxDays: number | undefined, days: number): ProgressHistory => {
    let history = progressHistory({});
    for (let day = 1; day <= days; day++) history = recordReading(history, day, new Map([['a', { value: day, money: false }]]), maxDays);
    return history;
  };

  it('keeps 720 days by default and ten years for a graph with numbered ports', () => {
    expect(run(undefined, MAX_DAYS + 100).days).toHaveLength(MAX_DAYS);
    const long = run(MAX_DAYS_SECTIONS, MAX_DAYS + 100);
    expect(long.days).toHaveLength(MAX_DAYS + 100);
    expect(long.days[0]).toBe(1);
    expect(long.series.a).toHaveLength(MAX_DAYS + 100);
  });

  it('still lets the oldest days go past the longer limit', () => {
    const history = run(MAX_DAYS_SECTIONS, MAX_DAYS_SECTIONS + 20);
    expect(history.days).toHaveLength(MAX_DAYS_SECTIONS);
    expect(history.days[0]).toBe(21);
    expect(history.series.a![0]).toBe(21);
  });
});
