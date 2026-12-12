/**
 * One project that previews what FluxBoard can do. Twelve exhibits sit on a
 * grid of one dark board, each built with the same stores a drawn board uses;
 * the camera scenes are a guided tour: an overview, then a stop at each
 * exhibit. Everything runs at once from Day 1, so the whole file is also a
 * soak test of the board with all of it live.
 */
import type { CueAction } from '../core/cues';
import { account, board, money, salary, shot } from './builtinTemplates';
import type { CameraScene } from './cameraScenes';
import type { SavedFile } from './persistence';
import type { TimelineCue } from './timelineCues';

export const SHOWCASE_NAME = 'FluxBoard Capability Preview';

const LIGHT = '#f1f5f9';
const DIM = '#94a3b8';
const CELL_W = 1100;
const CELL_H = 700;
const COLUMNS = 4;
/** Seconds the tour holds on each stop. */
export const STOP_SEC = 6;

type Board = ReturnType<typeof board>;

interface Exhibit {
  title: string;
  blurb: string;
  build: (b: Board) => void;
  /** Where the camera sits, from the cell's centre, and how far out. */
  view?: { dy?: number; zoom?: number };
}

/** The reading wire from a node into a graph's numbered port. */
const portWire = (b: Board, name: string, from: string, graph: string): string => {
  b.read(name, from, graph);
  return b.id(name);
};

const exhibits: Exhibit[] = [
  {
    title: '01 · Tanks',
    blurb: 'Liquid fills with money. Stacked tanks keep one slice per cost.',
    build: (b) => {
      b.node('pay', 'salary', -400, 0, { periodPreset: 'custom', customDays: 2, amount: 20, firstPaydayNow: true, ...money });
      b.node('beaker', 'tank', -210, 10, { tankMode: 'liquid', title: 'Savings', capacity: 100, unitLabel: '$', fillColor: '#10b981', drainEvery: 0 });
      b.path('pay', 'beaker', '#16a34a');
      b.node('costs', 'tank', 290, 10, { tankMode: 'stacked', title: 'Cost per egg', capacity: 60, unitLabel: '¢', silhouetteIcon: 'egg', drainEvery: 0, segmentColors: { opex: '#1e3a8a', feeds: '#d946ef', transport: '#06b6d4' } });
      const costs = ['opex', 'feeds', 'transport'];
      costs.forEach((type, i) => {
        b.node(type, 'source', 40, -90 + i * 100, { itemType: type, cooldown: 2 });
        b.path(type, 'costs', ['#1e3a8a', '#d946ef', '#06b6d4'][i]!);
      });
      b.text('Liquid · money fills it', -210, -110, 14, { bold: true });
      b.text('Stacked · a slice per cost', 290, -130, 14, { bold: true });
    },
  },
  {
    title: '02 · Routes and packets',
    blurb: 'Six path looks, each carrying its own kind of packet.',
    build: (b) => {
      const rows: [string, string, string, Record<string, unknown>?][] = [
        ['crop', 'conveyor', '#84cc16'],
        ['goods', 'glassTube', '#38bdf8'],
        ['product', 'trace', '#f59e0b'],
        ['money', 'glow', '#4ade80'],
        ['egg', 'transparent', '#fde68a'],
        ['gold', 'conveyor', '#facc15', { itemOrientation: 'circling' }],
      ];
      rows.forEach(([type, style, color, extra], i) => {
        const y = -140 + i * 66;
        b.node(`s${i}`, 'source', -250, y, { itemType: type, cooldown: 2 });
        b.node(`k${i}`, 'sink', 330, y, {});
        b.path(`s${i}`, `k${i}`, color);
        b.skin.setEdgeSkin(`${b.id(`s${i}`)}-${b.id(`k${i}`)}`, { style: style as 'conveyor', color, strokeWidth: 12, ...extra });
        b.text(`${type} · ${style}`, -410, y, 13, { bold: true });
      });
    },
  },
  {
    title: '03 · Triggers',
    blurb: 'A silo fills, a sensor reads it, a command opens the gate.',
    build: (b) => {
      b.node('src', 'source', -400, 70, { itemType: 'item', cooldown: 1 });
      b.node('silo', 'buffer', -270, 70, { capacity: 12 });
      b.node('valve', 'gate', -110, 70, { manualOpen: false });
      b.node('count', 'counter', 40, 70, {});
      b.node('out', 'sink', 180, 70, {});
      b.node('eye', 'sensor', -270, -80, { metric: 'queueLength', comparator: 'gte', threshold: 5 });
      b.node('cmd', 'command', -110, -80, { verb: 'open', duration: 'latch' });
      b.path('src', 'silo', '#38bdf8');
      b.path('silo', 'valve', '#38bdf8');
      b.path('valve', 'count', '#38bdf8');
      b.path('count', 'out', '#38bdf8');
      b.read('w1', 'silo', 'eye');
      b.read('w2', 'eye', 'cmd');
      b.read('w3', 'cmd', 'valve');
      b.text('Silo', -270, 120, 13, { bold: true });
      b.text('Sensor: 5 or more', -270, -130, 13, { bold: true });
      b.text('Command: open', -110, -130, 13, { bold: true });
      b.text('Gate', -110, 120, 13, { bold: true });
      b.text('Dashed copper wires carry signals, not items.', 330, -80, 13, { color: DIM, bold: false });
    },
  },
  {
    title: '04 · Savings engine',
    blurb: 'Pay is split, rent leaves on a schedule, savings earn interest. A basic chart watches.',
    build: (b) => {
      b.node('pay', 'salary', -410, -30, salary(4000));
      b.node('split', 'allocator', -300, -30, { weights: {} });
      b.node('checking', 'account', -180, -110, account());
      b.node('invest', 'yield', -180, 50, { rate: 8, rateInput: 'annual', ...money });
      b.node('rent', 'sink', -40, -110, {});
      b.path('pay', 'split', '#16a34a');
      b.path('split', 'checking', '#17b3a3');
      b.path('split', 'invest', '#f2a93c');
      b.path('checking', 'rent', '#f87171');
      b.split('split', { checking: 70, invest: 30 });
      const rent = b.graph.getEdge(`${b.id('checking')}-${b.id('rent')}`)!;
      b.graph.getNode(b.id('checking'))!.config.schedules = { [String(rent.sourcePort)]: { kind: 'every', days: 30, amount: 900 } };
      b.node('chart', 'progress', 110, -170, { title: 'Balances', chartStyle: 'line' });
      b.read('w1', 'checking', 'chart');
      b.read('w2', 'invest', 'chart');
      b.text('Checking', -180, -160, 13, { bold: true });
      b.text('Savings (8%)', -180, 100, 13, { bold: true });
      b.text('Rent $900', -40, -160, 13, { bold: true });
    },
  },
  {
    title: '05 · A village on the ground',
    blurb: 'Chambers, workers who walk between them, storage and swing doors.',
    build: (b) => {
      b.chamber('home1', 'residential', -400, 90, { tasks: [b.id('farm'), b.id('factory')], doorStyle: 'swing' });
      b.chamber('home2', 'residential', -280, 90, { tasks: [b.id('shop')] });
      b.chamber('farm', 'agricultural', -160, 90);
      b.chamber('store', 'storage', -40, 90, { capacity: 12, accepts: 'crop' });
      b.chamber('factory', 'industrial', 80, 90, { doorStyle: 'swing' });
      b.chamber('shop', 'commercial', 200, 90);
      b.fly('farm', 'store', '#65a30d');
      b.fly('store', 'factory', '#65a30d');
      b.fly('factory', 'shop', '#d97706');
      b.fly('shop', 'home1', '#16a34a');
      b.walkway('home1', 'farm');
      b.walkway('farm', 'factory');
      b.walkway('home2', 'shop');
      b.text('Farm → Storage → Factory → Shop → wages home', -100, 20, 14, { color: DIM, bold: false });
    },
  },
  {
    title: '06 · A tower and a two-lane route',
    blurb: 'Rooms stack into a building with a lift. Goods go out one lane, money comes back the other.',
    build: (b) => {
      b.chamber('shopL', 'commercial', -300, 150);
      b.chamber('homeL', 'residential', -190, 150, { tasks: [b.id('office')] });
      b.chamber('office', 'office', -300, 60);
      b.chamber('pay', 'payroll', -190, 60);
      b.chamber('home2', 'residential', -300, -30, { tasks: [b.id('office')] });
      b.chamber('lift', 'elevator', -105, 150);
      b.chamber('fac', 'industrial', 90, 150);
      b.chamber('shopR', 'commercial', 300, 150);
      b.fly('fac', 'shopR', '#d97706');
      b.fly('shopR', 'fac', '#16a34a');
      b.graph.getEdge(`${b.id('shopR')}-${b.id('fac')}`)!.laneOf = `${b.id('fac')}-${b.id('shopR')}`;
      b.text('Goods →', 195, 100, 13, { bold: true });
      b.text('← Money', 195, 205, 13, { bold: true });
      b.text('Three floors, one lift', -230, -90, 13, { color: DIM, bold: false });
    },
  },
  {
    title: '07 · A city with live books',
    blurb: 'The fund pays the city and a treasury. A Collector feeds a live graph.',
    view: { dy: 60, zoom: 0.78 },
    build: (b) => {
      b.chamber('hand', 'residential', -330, 30, { tasks: [b.id('farm')] });
      b.chamber('farm', 'agricultural', -210, 30);
      b.chamber('clerk', 'residential', -70, 30, { tasks: [b.id('shop'), b.id('payroll')] });
      b.chamber('shop', 'commercial', 50, 30);
      b.chamber('payroll', 'payroll', 50, -60);
      b.fly('farm', 'shop', '#d97706');
      b.walkway('hand', 'farm');
      b.walkway('clerk', 'shop');
      b.node('fund', 'salary', 250, -150, { periodPreset: 'custom', customDays: 8, amount: 100, firstPaydayNow: true, ...money });
      b.node('town', 'allocator', 250, -70, { weights: {} });
      b.node('treasury', 'account', 350, 10, account());
      b.fly('fund', 'town', '#a21caf');
      b.fly('town', 'payroll', '#a21caf');
      b.fly('town', 'treasury', '#16a34a');
      b.split('town', { payroll: 60, treasury: 40 });
      b.node('gather', 'collector', 350, 100, {});
      b.read('r1', 'treasury', 'gather');
      b.read('r2', 'town', 'gather');
      b.node('books', 'progress', -330, 130, {
        title: 'City books',
        ports: [
          { id: 'p1', label: 'Treasury', color: '#4ade80', metric: 'value', edgeId: b.id('g1'), via: b.id('treasury') },
          { id: 'p2', label: 'Fund split', color: '#f0abfc', metric: 'value', edgeId: b.id('g2'), via: b.id('town') },
        ],
        sections: [
          { id: 's1', label: 'TREASURY', mode: 'area', curve: 'smooth', look: 'glow', height: 110, ports: ['p1'], ops: [], accumulate: false, warnBelowZero: false },
          { id: 's2', label: 'FUND SPLIT', mode: 'line', curve: 'step', look: 'plain', height: 80, ports: ['p2'], ops: [], accumulate: false, warnBelowZero: false },
        ],
        showPlayhead: true,
        cardTheme: 'dark',
      });
      portWire(b, 'g1', 'gather', 'books');
      portWire(b, 'g2', 'gather', 'books');
    },
  },
  {
    title: '08 · Characters and cues',
    blurb: 'A character reacts to its money. Timeline cues set its mood and make it cheer.',
    build: (b) => {
      b.node('pay', 'salary', -320, 40, { periodPreset: 'custom', customDays: 3, amount: 50, firstPaydayNow: true, ...money });
      b.node('bank', 'account', -20, 40, account());
      b.node('vault', 'account', 280, 40, account());
      b.path('pay', 'bank', '#16a34a');
      b.path('bank', 'vault', '#17b3a3');
      b.skin.setNodeIcon(b.id('pay'), { icon: 'moneyStack' });
      b.skin.setNodeCharacter(b.id('bank'), { character: 'builtin-line-stand', size: 90 });
      b.skin.setNodeIcon(b.id('vault'), { icon: 'piggyBank' });
      b.skin.setNodeSound(b.id('bank'), 'cash');
      b.text('Cues: burst · worried · happy · agree · pop', -20, -120, 14, { color: DIM, bold: false });
    },
  },
  {
    title: '09 · Cash runway',
    blurb: 'Sales cannot cover rent. The graph shades the dip below zero and flags the day.',
    build: (b) => {
      b.node('sales', 'salary', -420, -20, { periodPreset: 'custom', customDays: 5, amount: 700, firstPaydayNow: true, ...money });
      b.node('cash', 'account', -290, -20, { ...account(), allowOverdraft: true, overdraftLimit: 100000 });
      b.node('rent', 'sink', -290, 110, {});
      b.path('sales', 'cash', '#16a34a');
      b.path('cash', 'rent', '#f87171');
      const out = b.graph.getEdge(`${b.id('cash')}-${b.id('rent')}`)!;
      b.graph.getNode(b.id('cash'))!.config.schedules = { [String(out.sourcePort)]: { kind: 'every', days: 5, amount: 1100 } };
      b.node('books', 'progress', -150, -200, {
        title: 'Runway',
        ports: [
          { id: 'p1', label: 'Cash', color: '#4ade80', metric: 'value', edgeId: b.id('g1') },
          { id: 'p2', label: 'Rent paid', color: '#f87171', metric: 'value', edgeId: b.id('g2') },
        ],
        sections: [
          { id: 's1', label: 'CASH', mode: 'area', curve: 'smooth', look: 'plain', height: 130, ports: ['p1'], ops: [], accumulate: false, warnBelowZero: true },
          { id: 's2', label: 'RENT PAID', mode: 'line', curve: 'step', look: 'plain', height: 80, ports: ['p2'], ops: [], accumulate: false, warnBelowZero: false },
        ],
        markers: [{ day: 25, label: 'Runs dry?', color: '#f87171' }],
        showPlayhead: true,
        cardTheme: 'dark',
      });
      portWire(b, 'g1', 'cash', 'books');
      portWire(b, 'g2', 'rent', 'books');
      b.text('Sales $700 / 5 days', -420, -70, 13, { bold: true });
      b.text('Rent $1,100 / 5 days', -290, 160, 13, { bold: true });
    },
  },
  {
    title: '10 · Graph looks',
    blurb: 'One split, four ways to draw it: plain, coins, liquid and glow.',
    view: { dy: 40, zoom: 0.85 },
    build: (b) => {
      b.node('pay', 'salary', -440, -30, { periodPreset: 'custom', customDays: 3, amount: 400, firstPaydayNow: true, ...money });
      b.node('split', 'allocator', -350, -30, { weights: {} });
      const names = ['a', 'b', 'c', 'd'];
      names.forEach((n, i) => {
        b.node(n, 'account', -240, -150 + i * 85, account());
        b.path('split', n, ['#fef08a', '#f87171', '#6366f1', '#4ade80'][i]!);
      });
      b.path('pay', 'split', '#16a34a');
      b.split('split', { a: 40, b: 30, c: 20, d: 10 });
      const looks = ['plain', 'coins', 'liquid', 'glow'] as const;
      b.node('looks', 'progress', -70, -190, {
        title: 'Four looks',
        ports: names.map((n, i) => ({ id: `p${i + 1}`, label: looks[i], color: ['#fef08a', '#f87171', '#a5b4fc', '#4ade80'][i], metric: 'value', edgeId: b.id(`g${i + 1}`) })),
        sections: looks.map((look, i) => ({ id: `s${i + 1}`, label: look.toUpperCase(), mode: look === 'glow' ? 'area' : look === 'plain' ? 'line' : 'stacked', curve: 'smooth', look, height: 80, ports: [`p${i + 1}`], ops: [], accumulate: false, warnBelowZero: false })),
        showPlayhead: true,
        cardTheme: 'dark',
      });
      names.forEach((n, i) => portWire(b, `g${i + 1}`, n, 'looks'));
    },
  },
  {
    title: '11 · The Collector trunk',
    blurb: 'Two chained Collectors gather four accounts into one trunk that fans out to a graph.',
    view: { dy: 30, zoom: 0.9 },
    build: (b) => {
      b.node('pay', 'salary', -470, -10, { periodPreset: 'custom', customDays: 3, amount: 600, firstPaydayNow: true, ...money });
      b.node('split', 'allocator', -400, -10, { weights: {} });
      const names = ['a', 'b', 'c', 'd'];
      const colors = ['#fef08a', '#f87171', '#6366f1', '#4ade80'];
      names.forEach((n, i) => {
        b.node(n, 'account', -300, -130 + i * 80, account());
        b.path('split', n, colors[i]!);
      });
      b.path('pay', 'split', '#16a34a');
      b.split('split', Object.fromEntries(names.map((n) => [n, 1])));
      b.node('c1', 'collector', -180, -60, {});
      b.node('c2', 'collector', -60, 30, {});
      names.slice(0, 2).forEach((n) => b.read(`r-${n}`, n, 'c1'));
      names.slice(2).forEach((n) => b.read(`r-${n}`, n, 'c2'));
      b.read('r-c1', 'c1', 'c2');
      b.node('trunk', 'progress', 60, -200, {
        title: 'One trunk, four readings',
        ports: names.map((n, i) => ({ id: `p${i + 1}`, label: n.toUpperCase(), color: colors[i], metric: 'value', edgeId: b.id(`g${i + 1}`), via: b.id(n) })),
        sections: [{ id: 's1', label: 'ALL FOUR', mode: 'area', curve: 'smooth', look: 'plain', height: 160, ports: names.map((_, i) => `p${i + 1}`), ops: [], accumulate: false, warnBelowZero: false }],
        showPlayhead: true,
        cardTheme: 'dark',
      });
      names.forEach((_, i) => portWire(b, `g${i + 1}`, 'c2', 'trunk'));
    },
  },
  {
    title: '12 · And there is more',
    blurb: 'Not on this board, but in the app:',
    build: (b) => {
      const more = [
        'Currency exchange with rate cues and breaks',
        'Trading desk, order book, traders and margin calls',
        'Debt and loans, yields and overdrafts',
        'SkyCity: floating islands with level paths',
        'Camera scenes: glide, focus and follow',
        'Timed captions, images, GIFs and video overlays',
        'Node sounds, number effects and 28 currencies',
        'Voiceover timing and fast offline MP4 export',
      ];
      more.forEach((line, i) => b.text(line, 0, -110 + i * 38, 16, { bold: false }));
    },
  },
];

export function capabilityShowcase(): SavedFile {
  const b = board();
  b.ground();
  const scenes: CameraScene[] = [];
  const cues: TimelineCue[] = [];
  const middle = { x: ((COLUMNS - 1) * CELL_W) / 2, y: CELL_H };
  scenes.push(shot('overview', 'Overview', middle.x, middle.y, 0.2, STOP_SEC));
  exhibits.forEach((exhibit, i) => {
    const cx = (i % COLUMNS) * CELL_W;
    const cy = Math.floor(i / COLUMNS) * CELL_H;
    b.at(cx, cy, `e${i + 1}_`, LIGHT);
    b.text(exhibit.title, 0, -235, 26, { bold: true });
    b.text(exhibit.blurb, 0, -203, 14, { color: DIM, bold: false });
    exhibit.build(b);
    scenes.push(shot(`stop${i + 1}`, exhibit.title, cx, cy + (exhibit.view?.dy ?? 0), exhibit.view?.zoom ?? 1, STOP_SEC));
  });

  /** A cue on an exhibit's node, a few seconds into the tour's stop there. */
  const cue = (exhibit: number, plus: number, local: string, action: string, value?: number): void => {
    cues.push({ id: `tour-${cues.length + 1}`, atSec: STOP_SEC * exhibit + plus, target: `e${exhibit}_${local}`, action: action as CueAction, ...(value !== undefined ? { value } : {}) });
  };
  cue(1, 2, 'beaker', 'do:pop');
  cue(1, 4, 'beaker', 'do:level', 90);
  cue(8, 0.5, 'pay', 'do:burst');
  cue(8, 1.5, 'bank', 'mood:worried');
  cue(8, 3, 'bank', 'mood:happy');
  cue(8, 4, 'bank', 'gesture:agree');
  cue(8, 5, 'vault', 'do:pop');

  b.at(0, 0, '', LIGHT);
  const saved = b.finish(scenes, { canvasBackground: 'dark' });
  return { ...saved, cues };
}
