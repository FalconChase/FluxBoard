import { describe, expect, it } from 'vitest';
import { GraphModel } from '../GraphModel';
import { SimEngine } from '../SimEngine';
import { SkinConfig } from '../../skin/SkinConfig';
import { progressSeries } from '../../skin/progressSkin';
import { MAX_PORTS, type GraphPort, type GraphSection, bindEdgeToPort, MAX_COLUMNS, axisOf, axisUnitOf, frozenOf, legendEntries, periodLabel, stopCheck, axisCaptionOf, viewUntilOf, computeSections, fitPeriod, graphPortsOf, graphSectionsOf, migrateToPorts, periodAxis, periodOf, portLabel, portPeriodValues, portSourceId, portsModeOf, portsOpenOf, withNewPort, withoutPort, wouldCreateCycle } from '../nodes/progressSections';
import { progressHistory, progressWiringError, recordReading, type ProgressHistory } from '../nodes/progress';
import type { EdgeDef, NodeDef, NodeKind } from '../types';

const node = (id: string, kind: NodeKind, config: Record<string, unknown> = {}): NodeDef => ({ id, kind, config });

const port = (id: string, metric: GraphPort['metric'] = 'value'): GraphPort => ({ id, color: '#fff', metric });

const section = (id: string, over: Partial<GraphSection> = {}): GraphSection => ({ id, label: id, mode: 'line', curve: 'smooth', look: 'plain', height: 96, ports: [], ops: [], accumulate: false, warnBelowZero: false, ...over });

const signalEdge = (id: string, source: string, active = true): EdgeDef => ({ id, source, target: 'chart', sourcePort: 0, targetPort: 0, flowRate: 1, active, edgeKind: 'signal' });

/** Records days 1..n for ports keyed by id; each gets value(day) and totals that
 * make it come in 10 a day (and the second port go out 4 a day). */
function recorded(days: number): ProgressHistory {
  let history = progressHistory({});
  for (let day = 1; day <= days; day++) {
    history = recordReading(
      history,
      day,
      new Map([
        ['p1', { value: day * 10, money: true, totalIn: day * 10, totalOut: 0 }],
        ['p2', { value: 100 - day * 4, money: true, totalIn: 100, totalOut: day * 4 }],
      ]),
    );
  }
  return history;
}

describe('ports', () => {
  it('tidies stored ports and numbers new ones', () => {
    const config = { ports: [{ id: 'p1', color: '#abc', metric: 'outflow', label: ' ' }, { id: 'p1' }, 'junk', { id: 'p2', metric: 'bogus' }] };
    expect(portsModeOf(config)).toBe(true);
    expect(portsModeOf({})).toBe(false);
    const ports = graphPortsOf(config);
    expect(ports.map((p) => [p.id, p.metric])).toEqual([['p1', 'outflow'], ['p2', 'value']]);
    expect(ports[0]).not.toHaveProperty('label');
    expect(portLabel(ports[1]!, 1)).toBe('Port 2');
    expect(portLabel({ ...ports[1]!, label: 'Rent' }, 1)).toBe('Rent');
    // A deleted port's id is reused, so ids stay short and never collide.
    expect(withNewPort([port('p1'), port('p3')])!.map((p) => p.id)).toEqual(['p1', 'p3', 'p2']);
    expect(withNewPort(Array.from({ length: MAX_PORTS }, (_, i) => port(`p${i + 1}`)))).toBeNull();
  });

  it('upgrades a legacy graph additively, one port per observer link', () => {
    const edges = [signalEdge('e1', 'save'), { ...signalEdge('e2', 'rent'), edgeKind: undefined }, signalEdge('e3', 'debt')];
    const config = { title: 'Mine', seriesStyles: { save: { label: 'Savings', color: '#00ff00' } } };
    const next = migrateToPorts(config, edges);
    expect(next.title).toBe('Mine');
    expect(next.seriesStyles).toBe(config.seriesStyles);
    expect(graphPortsOf(next).map((p) => [p.id, p.label, p.edgeId])).toEqual([['p1', 'Savings', 'e1'], ['p2', undefined, 'e3']]);
    expect(graphPortsOf(next)[0]!.color).toBe('#00ff00');
    expect(migrateToPorts(next, edges)).toBe(next);
    expect(config).not.toHaveProperty('ports');
  });

  it('finds a port source only through its live signal edge', () => {
    const edges = [signalEdge('e1', 'save'), signalEdge('e2', 'idle', false)];
    expect(portSourceId({ ...port('p1'), edgeId: 'e1' }, edges)).toBe('save');
    expect(portSourceId({ ...port('p2'), edgeId: 'e2' }, edges)).toBeUndefined();
    expect(portSourceId(port('p3'), edges)).toBeUndefined();
  });
});

describe('sections', () => {
  it('drops unknown ports and formulas that point nowhere or loop', () => {
    const config = {
      ports: [{ id: 'p1' }],
      sections: [
        { id: 'a', label: 'CASH', ports: ['p1', 'ghost'], ops: [{ op: 'add', section: 'b' }, { op: 'add', section: 'a' }, { op: 'subtract', section: 'zzz' }, { op: 'add', section: 'b' }] },
        { id: 'b', ratio: -5, height: 9999, mode: 'stacked', ops: [{ op: 'subtract', section: 'a' }, { op: 'nope', section: 'a' }] },
        { id: 'a' },
      ],
    };
    const sections = graphSectionsOf(config);
    expect(sections.map((s) => s.id)).toEqual(['a', 'b']);
    expect(sections[0]!.ports).toEqual(['p1']);
    expect(sections[0]!.ops).toEqual([{ op: 'add', section: 'b' }]);
    // b -> a would close the loop a -> b -> a, so it is cut.
    expect(sections[1]!.ops).toEqual([]);
    expect(sections[1]).toMatchObject({ height: 600, mode: 'stacked', curve: 'smooth', warnBelowZero: false });
    expect(sections[1]).not.toHaveProperty('ratio');
    expect(graphSectionsOf({})).toEqual([]);
  });

  it('sees loops through a chain of formulas', () => {
    const chain = [section('a', { ops: [{ op: 'add', section: 'b' }] }), section('b', { ops: [{ op: 'add', section: 'c' }] }), section('c')];
    expect(wouldCreateCycle(chain, 'c', 'a')).toBe(true);
    expect(wouldCreateCycle(chain, 'a', 'c')).toBe(false);
    expect(wouldCreateCycle(chain, 'b', 'b')).toBe(true);
  });
});

describe('period axis', () => {
  it('follows the project period unless the card opts out', () => {
    expect(periodOf({}, 7)).toBe(7);
    expect(periodOf({ period: 30 }, 7)).toBe(7);
    expect(periodOf({ followProjectPeriod: false, period: 30 }, 7)).toBe(30);
    expect(periodOf({ followProjectPeriod: false }, 7)).toBe(7);
    expect(periodOf({ followProjectPeriod: false, period: 9999 })).toBe(365);
    expect(periodOf({}, 0)).toBe(1);
  });

  it('groups days into periods counted from Day 1, the last one still filling', () => {
    const axis = periodAxis(recorded(17), 7);
    expect(axis.periods.map((p) => [p.from, p.to, p.first, p.last])).toEqual([[1, 7, 0, 6], [8, 14, 7, 13], [15, 21, 14, 16]]);
    expect(periodAxis(recorded(17), 7, 2).periods.map((p) => p.from)).toEqual([8, 15]);
    expect(periodAxis(progressHistory({}), 7).periods).toEqual([]);
  });

  it('takes the closing value, or sums what came in and out, per period', () => {
    const history = recorded(17);
    const axis = periodAxis(history, 7);
    expect(portPeriodValues(history, port('p1'), axis)).toEqual([70, 140, 170]);
    // Day 1 is the first reading, so nothing has moved yet: 6, 7 and 3 days of 10 in.
    expect(portPeriodValues(history, port('p1', 'inflow'), axis)).toEqual([60, 70, 30]);
    expect(portPeriodValues(history, port('p2', 'outflow'), axis)).toEqual([24, 28, 12]);
    expect(portPeriodValues(history, port('p2', 'net'), axis)).toEqual([-24, -28, -12]);
    expect(portPeriodValues(history, port('nobody'), axis)).toEqual([null, null, null]);
    expect(portPeriodValues(history, port('nobody', 'net'), axis)).toEqual([null, null, null]);
  });
});

describe('section math', () => {
  const ports = [port('p1', 'inflow'), port('p2', 'outflow')];
  const history = recorded(14);
  const axis = periodAxis(history, 7);

  it('adds the ports a section listens to, and stacks them as bands', () => {
    const result = computeSections([section('sales', { ports: ['p1'] }), section('mix', { mode: 'stacked', ports: ['p1', 'p2'] })], ports, history, axis);
    expect(result.sales!.total).toEqual([60, 70]);
    expect(result.mix!.segments.map((s) => s.key)).toEqual(['p1', 'p2']);
    expect(result.mix!.total).toEqual([84, 98]);
  });

  it('subtracts and adds other sections, and builds a running balance', () => {
    const sections = [
      section('sales', { ports: ['p1'] }),
      section('opex', { ports: ['p2'] }),
      section('net', { ops: [{ op: 'add', section: 'sales' }, { op: 'subtract', section: 'opex' }] }),
      section('cash', { accumulate: true, ops: [{ op: 'add', section: 'sales' }, { op: 'subtract', section: 'opex' }] }),
    ];
    const r = computeSections(sections, ports, history, axis);
    expect(r.net!.total).toEqual([36, 42]);
    expect(r.net!.segments.map((s) => s.key)).toEqual(['ops']);
    expect(r.cash!.total).toEqual([36, 78]);
  });

  it('keeps a gap as a gap, but carries a running balance through it', () => {
    const empty = computeSections([section('a', { ports: ['nobody'] })], [port('nobody')], history, axis);
    expect(empty.a!.total).toEqual([null, null]);
    const carried = computeSections([section('a', { accumulate: true, ports: ['p1'] })], ports, history, axis);
    expect(carried.a!.total).toEqual([60, 130]);
  });

  it('counts a looping reference as nothing instead of recursing forever', () => {
    // graphSectionsOf never lets one through; computeSections must still survive one.
    const loop = [section('a', { ports: ['p1'], ops: [{ op: 'add', section: 'b' }] }), section('b', { ports: ['p2'], ops: [{ op: 'add', section: 'a' }] })];
    const r = computeSections(loop, ports, history, axis);
    expect(r.a!.total).toHaveLength(2);
    expect(r.b!.total).toHaveLength(2);
  });
});

describe('ports on a running graph', () => {
  let edgeSeq = 0;
  function build(): { graph: GraphModel; engine: SimEngine; edge: string } {
    const graph = new GraphModel();
    graph.addNode(node('pay', 'salary', { amount: 100, periodPreset: 'custom', customDays: 1 }));
    graph.addNode(node('save', 'account', { currencyLabel: 'peso' }));
    graph.addNode(node('chart', 'progress'));
    graph.addEdge({ id: 'pay-save', source: 'pay', target: 'save', sourcePort: 0, targetPort: 0, flowRate: 1, active: true });
    const edge = `obs${edgeSeq++}`;
    graph.addEdge({ id: edge, source: 'save', target: 'chart', sourcePort: 0, targetPort: 0, flowRate: 1, active: true });
    graph.setEdgeKind(edge, 'signal');
    return { graph, engine: new SimEngine(graph), edge };
  }
  const run = (engine: SimEngine, ticks: number): void => {
    for (let i = 0; i < ticks; i++) engine.tick(1);
  };

  it('records one node on two ports, keyed by port', () => {
    const { graph, engine, edge } = build();
    graph.updateNodeConfig('chart', { ports: [{ id: 'p1', metric: 'value', edgeId: edge }, { id: 'p2', metric: 'inflow', edgeId: edge }, { id: 'p3', metric: 'value' }] });
    run(engine, 15);
    const history = progressHistory(engine.getNodeState('chart') ?? {});
    expect(Object.keys(history.series).sort()).toEqual(['p1', 'p2']);
    const balance = Number(engine.getNodeState('save')?.balance ?? 0) / 100;
    expect(balance).toBeGreaterThan(0);
    expect(history.series.p1!.at(-1)).toBe(balance);
    const axis = periodAxis(history, 7);
    const into = portPeriodValues(history, { id: 'p2', color: '#fff', metric: 'inflow' }, axis).reduce<number>((a, b) => a + (b ?? 0), 0);
    expect(into).toBe(balance - history.series.p1![0]!);
  });

  it('leaves a legacy graph recording exactly as before', () => {
    const { engine } = build();
    run(engine, 5);
    const history = progressHistory(engine.getNodeState('chart') ?? {});
    expect(Object.keys(history.series)).toEqual(['save']);
  });

  it('lets a ports graph take more than three links and repeat a node', () => {
    const graph = new GraphModel();
    graph.addNode(node('chart', 'progress', { ports: [] }));
    graph.addNode(node('a', 'account'));
    const chart = graph.getNode('chart')!;
    const inputs = Array.from({ length: 5 }, (_, i) => signalEdge(`e${i}`, 'a'));
    expect(progressWiringError(graph.getNode('a')!, chart, inputs)).toBeUndefined();
    expect(progressWiringError(graph.getNode('a')!, chart, Array.from({ length: MAX_PORTS }, (_, i) => signalEdge(`f${i}`, 'a')))).toMatch(/ports/);
    // The original graph still stops at three.
    const legacy = node('old', 'progress');
    expect(progressWiringError(graph.getNode('a')!, legacy, [signalEdge('x', 'b'), signalEdge('y', 'c'), signalEdge('z', 'd')])).toMatch(/up to 3/);
  });
});

describe('plugging wires into ports', () => {
  const live = (...ids: string[]) => new Set(ids);

  it('takes the first free port, reuses one whose wire was deleted, then grows', () => {
    const ports: GraphPort[] = [{ ...port('p1'), edgeId: 'e1' }, port('p2'), { ...port('p3'), edgeId: 'gone' }];
    const first = bindEdgeToPort(ports, 'e2', live('e1', 'e2'));
    expect(first.map((p) => p.edgeId)).toEqual(['e1', 'e2', 'gone']);
    const second = bindEdgeToPort(first, 'e3', live('e1', 'e2', 'e3'));
    expect(second.map((p) => p.edgeId)).toEqual(['e1', 'e2', 'e3']);
    const grown = bindEdgeToPort(second, 'e4', live('e1', 'e2', 'e3', 'e4'));
    expect(grown.map((p) => [p.id, p.edgeId])).toEqual([['p1', 'e1'], ['p2', 'e2'], ['p3', 'e3'], ['p4', 'e4']]);
    expect(bindEdgeToPort(grown, 'e4', live('e4'))).toBe(grown);
  });

  it('stops growing at the port limit', () => {
    const full = Array.from({ length: MAX_PORTS }, (_, i) => ({ ...port(`p${i + 1}`), edgeId: `e${i}` }));
    const all = new Set(full.map((p) => p.edgeId!));
    expect(bindEdgeToPort(full, 'extra', all)).toBe(full);
  });

  it('removes a port from the graph and from every section', () => {
    const config = { ports: [{ id: 'p1' }, { id: 'p2' }], sections: [{ id: 's', ports: ['p1', 'p2'] }, 'keep'] };
    const patch = withoutPort(config, 'p1');
    expect((patch.ports as GraphPort[]).map((p) => p.id)).toEqual(['p2']);
    expect(patch.sections).toEqual([{ id: 's', ports: ['p2'] }, 'keep']);
    expect(withoutPort({ ports: [{ id: 'p1' }] }, 'p1')).not.toHaveProperty('sections');
    expect(portsOpenOf({})).toBe(true);
    expect(portsOpenOf({ portsOpen: false })).toBe(false);
  });
});

describe('the chart card on a ports graph', () => {
  function board(): { graph: GraphModel; engine: SimEngine } {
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
      ports: [
        { id: 'p1', metric: 'value', edgeId: 'a', color: '#111111' },
        { id: 'p2', metric: 'inflow', edgeId: 'b', color: '#222222', label: 'Pay in' },
        { id: 'p3', metric: 'value', color: '#333333' },
      ],
    });
    const engine = new SimEngine(graph);
    for (let i = 0; i < 8; i++) engine.tick(1);
    return { graph, engine };
  }

  it('draws one series per connected port, by its own color, name and reading', () => {
    const { graph, engine } = board();
    const series = progressSeries(graph.getNode('chart')!, graph, new SkinConfig(), (id) => engine.getNodeState(id));
    expect(series.map((s) => [s.id, s.nodeId, s.edgeId, s.color, s.label])).toEqual([
      ['p1', 'save', 'a', '#111111', 'Account'],
      ['p2', 'save', 'b', '#222222', 'Pay in'],
    ]);
    const balance = Number(engine.getNodeState('save')?.balance ?? 0) / 100;
    expect(series[0]!.current).toBe(balance);
    expect(series[0]!.values.at(-1)).toBe(balance);
    // Money in is each day's amount, so the figure of the last day, not the balance.
    expect(series[1]!.current).toBe(series[1]!.values.at(-1));
    expect(series[1]!.current).toBeLessThan(balance);
  });
});

describe('section look', () => {
  it('is plain unless it names one of the four looks', () => {
    const looks = graphSectionsOf(
      { sections: [{ id: 'a', look: 'coins' }, { id: 'b', look: 'liquid' }, { id: 'c', look: 'glow' }, { id: 'd', look: 'sparkles' }, { id: 'e' }] },
      [],
    ).map((s) => s.look);
    expect(looks).toEqual(['coins', 'liquid', 'glow', 'plain', 'plain']);
  });
});

describe('fitting a long record into 100 columns', () => {
  it('picks the shortest period from the chosen one that fits', () => {
    expect(fitPeriod(1, 1, 40)).toBe(1);
    expect(fitPeriod(1, 1, 100)).toBe(1);
    expect(fitPeriod(1, 1, 101)).toBe(7);
    expect(fitPeriod(1, 1, 700)).toBe(7);
    expect(fitPeriod(1, 1, 701)).toBe(30);
    expect(fitPeriod(1, 1, 3650)).toBe(90);
    expect(fitPeriod(7, 1, 7 * 120)).toBe(30);
    expect(fitPeriod(30, 1, 30 * 90)).toBe(30);
    expect(fitPeriod(1, 1, 365 * 30)).toBe(365);
  });

  it('counts only the days still on record', () => {
    expect(fitPeriod(1, 701, 750)).toBe(1);
  });

  it('merges into longer periods by default, keeping balances and summing flows', () => {
    const history = recorded(200);
    const axis = axisOf({ ports: [] }, history);
    expect(axis.period).toBe(7);
    expect(axis.periods.length).toBeLessThanOrEqual(MAX_COLUMNS);
    const sections = [section('s1', { ports: ['p1'] })];
    const result = computeSections(sections, [port('p1')], history, axis)['s1']!;
    expect(result.total.at(-1)).toBe(2000);
    expect(result.total[0]).toBe(70);
  });

  it('keeps the chosen period while it fits, and follows the project period as the base', () => {
    expect(axisOf({ ports: [] }, recorded(40)).period).toBe(1);
    expect(axisOf({ ports: [] }, recorded(40), 7).period).toBe(7);
    expect(axisOf({ ports: [], followProjectPeriod: false, period: 30 }, recorded(40), 7).period).toBe(30);
  });

  it('cuts to the latest 50 columns when merging is off, and honours a smaller window', () => {
    const off = axisOf({ ports: [], autoPeriod: false }, recorded(200));
    expect(off.period).toBe(1);
    expect(off.periods).toHaveLength(MAX_COLUMNS);
    expect(off.periods.at(-1)!.to).toBe(200);
    expect(axisOf({ ports: [], windowPeriods: 12 }, recorded(200)).periods).toHaveLength(12);
    expect(axisOf({ ports: [], windowPeriods: 400 }, recorded(200)).periods).toHaveLength(MAX_COLUMNS);
  });
});

describe('stacked area sections and the key', () => {
  const ports: GraphPort[] = [{ ...port('p1'), label: 'Labor', color: '#6366f1' }, { ...port('p2'), color: '#22c55e' }, { ...port('p3'), label: ' ', color: '#ef4444' }];

  it('knows the area shape and the straight join, and falls back to the old ones', () => {
    const [a, b, c] = graphSectionsOf({ sections: [{ id: 'a', mode: 'area', curve: 'straight' }, { id: 'b', mode: 'stacked' }, { id: 'c', mode: 'bogus', curve: 'bogus' }] }, ports);
    expect([a!.mode, a!.curve]).toEqual(['area', 'straight']);
    expect([b!.mode, b!.curve]).toEqual(['stacked', 'smooth']);
    expect([c!.mode, c!.curve]).toEqual(['line', 'smooth']);
  });

  it('names every layer and band once, in order, with the default port name when none was given', () => {
    const sections = [section('s1', { mode: 'area', ports: ['p1', 'p2'] }), section('s2', { mode: 'stacked', ports: ['p2', 'p3'] }), section('s3', { mode: 'line', ports: ['p1'] })];
    expect(legendEntries(sections, ports)).toEqual([
      { id: 'p1', label: 'Labor', color: '#6366f1' },
      { id: 'p2', label: 'Port 2', color: '#22c55e' },
      { id: 'p3', label: 'Port 3', color: '#ef4444' },
    ]);
    expect(legendEntries([section('s3', { mode: 'line', ports: ['p1'] })], ports)).toEqual([]);
  });
});

describe('axis labels', () => {
  it('counts days by default, then weeks, months and years', () => {
    expect(periodLabel({}, 2341, 1)).toBe('2341');
    expect(periodLabel({ axisUnit: 'week' }, 15, 7)).toBe('W3');
    expect(periodLabel({ axisUnit: 'month' }, 91, 30)).toBe('M4');
    expect(periodLabel({ axisUnit: 'year' }, 366, 365)).toBe('Y2');
    expect(axisCaptionOf({})).toBe('Day');
    expect(axisCaptionOf({ axisUnit: 'week' })).toBe('Week');
  });

  it('turns days into dates from the start date, as short as the column is long', () => {
    const cfg = { axisUnit: 'date', startDate: '2025-01-01' };
    expect(periodLabel(cfg, 1, 1)).toBe('1 Jan 2025');
    expect(periodLabel(cfg, 32, 1)).toBe('1 Feb 2025');
    expect(periodLabel(cfg, 366, 30)).toBe('Jan 2026');
    expect(periodLabel(cfg, 366, 365)).toBe('2026');
    expect(periodLabel({ axisUnit: 'date', startDate: 'nonsense' }, 1, 1)).toBe('1 Jan 2026');
  });
});

describe('looking back', () => {
  it('shows only the record up to the chosen day', () => {
    const history = recorded(60);
    expect(axisOf({ ports: [] }, history).periods.at(-1)!.to).toBeGreaterThanOrEqual(60);
    const past = axisOf({ ports: [], viewUntil: 20 }, history);
    expect(past.periods.length).toBe(20);
    expect(past.periods.at(-1)!.from).toBe(20);
    expect(viewUntilOf({ viewUntil: 0 })).toBe(0);
    expect(viewUntilOf({ viewUntil: -3 })).toBe(0);
  });

  it('merges the past into longer periods when it is long', () => {
    const past = axisOf({ ports: [], viewUntil: 300 }, recorded(400));
    expect(past.period).toBe(7);
    expect(past.periods.at(-1)!.from).toBeLessThanOrEqual(300);
  });
});

describe('stopping at a limit', () => {
  const ports = [port('p1'), port('p2')];
  // p2 runs 96, 92 … and reaches zero on day 25.
  const sections = [section('s1', { ports: ['p1'] }), section('s2', { label: 'CASH', ports: ['p2'], stopAt: 0 })];

  it('stops the day a section falls to its limit, once', () => {
    let armed: Record<string, boolean> = {};
    const hits: number[] = [];
    for (let day = 1; day <= 30; day++) {
      const checked = stopCheck(sections, ports, recorded(day), armed);
      armed = checked.armed;
      if (checked.hit.includes('s2')) hits.push(day);
    }
    expect(hits).toEqual([25]);
  });

  it('does not stop a section that starts at its limit', () => {
    const flat = [section('s2', { ports: ['p2'], stopAt: 1000 })];
    let armed: Record<string, boolean> = {};
    for (let day = 1; day <= 10; day++) {
      const checked = stopCheck(flat, ports, recorded(day), armed);
      armed = checked.armed;
      expect(checked.hit).toEqual([]);
    }
  });

  it('does nothing when no section has a limit', () => {
    expect(stopCheck([section('s1', { ports: ['p2'] })], ports, recorded(30), {})).toEqual({ armed: {}, hit: [] });
  });

  it('keeps the limit when sections are read back', () => {
    expect(graphSectionsOf({ ports: [port('p1')], sections: [{ id: 'a', stopAt: 50 }, { id: 'b', stopAt: 'x' }] })[0]!.stopAt).toBe(50);
    expect(graphSectionsOf({ ports: [port('p1')], sections: [{ id: 'a', stopAt: 'x' }] })[0]!.stopAt).toBeUndefined();
  });
});

describe('the project-wide axis default', () => {
  const project = { unit: 'date', startDate: '2030-06-01' } as const;
  it('is followed unless the graph chose its own', () => {
    expect(axisUnitOf({}, project)).toBe('date');
    expect(axisUnitOf({ axisUnit: 'week' }, project)).toBe('week');
    expect(axisUnitOf({}, {})).toBe('day');
    expect(axisUnitOf({ axisUnit: 'bogus' }, project)).toBe('date');
  });
  it('labels from the project start date, or the graph own one', () => {
    expect(periodLabel({}, 1, 1, project)).toBe('1 Jun 2030');
    expect(periodLabel({}, 32, 1, project)).toBe('2 Jul 2030');
    expect(periodLabel({ startDate: '2025-01-01' }, 1, 1, project)).toBe('1 Jan 2025');
    expect(axisCaptionOf({}, project)).toBe('Date');
  });
});

describe('a section that hit its limit', () => {
  const ports = [port('p1'), port('p2')];
  const history = recorded(10);
  const axis = periodAxis(history, 1, 0);

  it('stays where it was from that day on, and what is built on it follows', () => {
    const sections = [section('s1', { ports: ['p1'] }), section('s2', { ports: ['p2'], ops: [{ op: 'add', section: 's1' }] })];
    const free = computeSections(sections, ports, history, axis);
    const held = computeSections(sections, ports, history, axis, { s1: 4 });
    expect(free['s1']!.total[9]).toBe(100);
    expect(held['s1']!.total).toEqual([10, 20, 30, 40, 40, 40, 40, 40, 40, 40]);
    expect(held['s2']!.total[9]).toBe((free['s2']!.total[9] ?? 0) - 100 + 40);
  });

  it('is only checked until it has hit, and the hits are read back by section', () => {
    const watched = [section('s2', { ports: ['p2'], stopAt: 0 })];
    expect(stopCheck(watched, ports, recorded(30), { s2: true }, { s2: 25 })).toEqual({ armed: {}, hit: [] });
    expect(frozenOf([{ section: 's2', day: 25 }, { section: 's2', day: 40 }, { day: 3 }, 'x'])).toEqual({ s2: 25 });
  });
});
