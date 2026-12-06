import { describe, it, expect } from 'vitest';
import { pesoToCentavos, centavosToPeso, formatPeso, splitCentavos } from '../money';
import { salaryBehavior, salaryPeriodDays, salaryNextPayday } from '../nodes/salary';
import type { EdgeDef, NodeDef } from '../types';

const edge = (over: Partial<EdgeDef> = {}): EdgeDef => ({
  id: 'e1', source: 's', target: 't', sourcePort: 0, targetPort: 0, flowRate: 1, active: true, ...over,
});
const node = (config: Record<string, unknown> = {}): NodeDef => ({ id: 's', kind: 'salary', config });
let n = 0;
const mk = () => `i${++n}`;

describe('money', () => {
  it('rounds pesos to 2 decimals as integer centavos', () => {
    expect(pesoToCentavos(1000)).toBe(100000);
    expect(pesoToCentavos(1000.5)).toBe(100050);
    expect(pesoToCentavos(0.1 + 0.2)).toBe(30);
    expect(pesoToCentavos(1.005)).toBe(101);
    expect(pesoToCentavos(12.3456)).toBe(1235);
    expect(pesoToCentavos(NaN)).toBe(0);
    expect(centavosToPeso(100050)).toBe(1000.5);
  });
  it('formats', () => {
    expect(formatPeso(100000)).toBe('$1,000');
    expect(formatPeso(100050)).toBe('$1,000.50');
    expect(formatPeso(-5)).toBe('-$0.05');
    expect(formatPeso(100000, '₱')).toBe('₱1,000');
  });
  it('splits with no centavo lost', () => {
    const s = splitCentavos(100001, [1, 4, 3, 2]);
    expect(s.reduce((a, b) => a + b, 0)).toBe(100001);
    expect(s[0]).toBe(10001);
  });
});

const dayCtx = (day: number, extra: Record<string, unknown> = {}) => ({ getDay: () => day, ...extra }) as never;

describe('salary', () => {
  it('period presets', () => {
    expect(salaryPeriodDays({})).toBe(30);
    expect(salaryPeriodDays({ periodPreset: 'weekly' })).toBe(7);
    expect(salaryPeriodDays({ periodPreset: 'custom', customDays: 10 })).toBe(10);
  });
  it('pays on day 1 with a valued item, then every period on the shared calendar', () => {
    const cfg = { periodPreset: 'weekly', amount: 1000.5 };
    let state: Record<string, unknown> = {};
    const paidDays: number[] = [];
    for (let day = 1; day <= 22; day++) {
      const r = salaryBehavior.trySpawn!(node(cfg), state, [edge()], 1, mk, dayCtx(day));
      state = r.newState;
      const a = r.actions[0];
      if (a && a.type === 'send') {
        paidDays.push(day);
        expect(a.item.value).toBe(100050);
      }
    }
    expect(paidDays).toEqual([1, 8, 15, 22]);
  });
  it('keeps the payday pending when blocked, then releases it', () => {
    const cfg = { periodPreset: 'weekly' };
    const blocked = salaryBehavior.trySpawn!(node(cfg), {}, [edge()], 1, mk, dayCtx(1, { edgeHasRoom: () => false }));
    expect(blocked.actions).toHaveLength(0);
    expect(blocked.newState.pending).toBe(1);
    const freed = salaryBehavior.trySpawn!(node(cfg), blocked.newState, [edge()], 1, mk, dayCtx(2));
    expect(freed.actions).toHaveLength(1);
    expect(freed.newState.pending).toBe(0);
  });
  it('firstPaydayNow=false skips day 1', () => {
    const r = salaryBehavior.trySpawn!(node({ periodPreset: 'weekly', firstPaydayNow: false }), {}, [edge()], 1, mk, dayCtx(1));
    expect(r.actions).toHaveLength(0);
    expect(r.newState.nextDay).toBe(8);
  });
});

import { allocatorBehavior } from '../nodes/allocator';

describe('allocator', () => {
  const outs = (n: number): EdgeDef[] =>
    Array.from({ length: n }, (_, i) => edge({ id: `o${i}`, sourcePort: i, target: `t${i}` }));
  const alloc = (state: Record<string, unknown>, value: number, weights: Record<string, number> = {}, n = 3) =>
    allocatorBehavior.onItemArrival!(
      { id: 'x', type: 'item', value },
      { id: 'a', kind: 'allocator', config: { weights } },
      state,
      outs(n),
      edge(),
      mk,
    );
  const sent = (r: ReturnType<typeof alloc>) =>
    r.actions.flatMap((a) => (a.type === 'send' ? [a.item.value as number] : []));

  it('1,1,1 of 100 centavos gives 33,33,33 and carries 1', () => {
    const r = alloc({}, 100);
    expect(sent(r)).toEqual([33, 33, 33]);
    expect(r.newState.carry).toBe(1);
  });
  it('carry is added to the next value and no centavo is lost', () => {
    let state: Record<string, unknown> = {};
    let total = 0;
    for (let i = 0; i < 3; i++) {
      const r = alloc(state, 100);
      total += sent(r).reduce((a, b) => a + b, 0);
      state = r.newState;
    }
    expect(total + (state.carry as number)).toBe(300);
    expect(state.carry).toBe(0);
  });
  it('honors weights and skips zero-weight outputs', () => {
    const r = alloc({}, 1000, { '0': 1, '1': 0, '2': 4 });
    expect(sent(r)).toEqual([200, 800]);
  });
  it('refuses when blocked and leaves state unchanged', () => {
    const r = allocatorBehavior.onItemArrival!(
      { id: 'x', type: 'item', value: 100 },
      { id: 'a', kind: 'allocator', config: {} },
      { carry: 5 },
      outs(2),
      edge(),
      mk,
      { edgeHasRoom: () => false } as never,
    );
    expect(r.accepted).toBe(false);
    expect(r.newState.carry).toBe(5);
  });
});

describe('token money label', () => {
  it('salary stamps currency/hideValue on its item and allocator shares inherit them', () => {
    const r = salaryBehavior.trySpawn!(node({ currencyLabel: 'dollar', showTokenValue: false }), {}, [edge()], 1, mk, dayCtx(1));
    const item = (r.actions[0] as { item: { currency?: string; hideValue?: boolean } }).item;
    expect(item.currency).toBe('dollar');
    expect(item.hideValue).toBe(true);
    const plain = salaryBehavior.trySpawn!(node({}), {}, [edge()], 1, mk, dayCtx(1));
    const p = (plain.actions[0] as { item: { currency?: string; hideValue?: boolean } }).item;
    expect(p.currency).toBeUndefined();
    expect(p.hideValue).toBeUndefined();
  });
});

import { accountBehavior, isScheduleDue } from '../nodes/account';

describe('account', () => {
  const schedules = { '0': { kind: 'every', days: 3, amount: 300 }, '1': { kind: 'monthday', day: 15, amount: 500 } };
  const outs: EdgeDef[] = [edge({ id: 'o0', sourcePort: 0 }), edge({ id: 'o1', sourcePort: 1 })];
  const mkNode = (extra: Record<string, unknown> = {}): NodeDef => ({
    id: 'a',
    kind: 'account',
    config: { schedules, ...extra },
  });

  it('schedule math', () => {
    expect(isScheduleDue({ kind: 'every', days: 3 }, 6)).toBe(true);
    expect(isScheduleDue({ kind: 'every', days: 3 }, 7)).toBe(false);
    expect(isScheduleDue({ kind: 'monthday', day: 15 }, 15)).toBe(true);
    expect(isScheduleDue({ kind: 'monthday', day: 15 }, 45)).toBe(true);
    expect(isScheduleDue({ kind: 'monthday', day: 15 }, 16)).toBe(false);
  });
  it('stores inflow, pays on schedule and conserves money', () => {
    const an = mkNode();
    let state: Record<string, unknown> = accountBehavior.onItemArrival!(
      { id: 'i', type: 'item', value: 1000000 }, an, {}, outs, edge(), mk,
    ).newState;
    expect(state.balance).toBe(1000000);
    let paid = 0;
    for (let day = 1; day <= 15; day++) {
      const r = accountBehavior.onTick!(an, state, outs, 1, mk, dayCtx(day));
      state = r.newState;
      paid += r.actions.reduce((s2, a) => s2 + (a.type === 'send' ? (a.item.value as number) : 0), 0);
    }
    expect(paid).toBe(150000 + 50000);
    expect((state.balance as number) + paid).toBe(1000000);
  });
  it('in-order: pays 100 and 300 then holds the 500 that cannot be afforded', () => {
    const sch = { '0': { kind: 'every', days: 1, amount: 100 }, '1': { kind: 'every', days: 1, amount: 300 }, '2': { kind: 'every', days: 1, amount: 500 } };
    const o3: EdgeDef[] = [0, 1, 2].map((i) => edge({ id: `o${i}`, sourcePort: i }));
    const an: NodeDef = { id: 'a', kind: 'account', config: { schedules: sch } };
    const r = accountBehavior.onTick!(an, { balance: 45000, lastDay: 0 }, o3, 1, mk, dayCtx(1));
    expect(r.actions.map((a) => (a.type === 'send' ? a.item.value : 0))).toEqual([10000, 30000]);
    expect(r.newState.balance).toBe(5000);
    expect((r.newState.queue as unknown[]).length).toBe(1);
  });
  it('in-order is strict: a big payout holds smaller ones behind it; independent lets them pass', () => {
    const sch = { '0': { kind: 'every', days: 1, amount: 500 }, '1': { kind: 'every', days: 1, amount: 100 } };
    const o2: EdgeDef[] = [0, 1].map((i) => edge({ id: `o${i}`, sourcePort: i }));
    const strict: NodeDef = { id: 'a', kind: 'account', config: { schedules: sch } };
    const indep: NodeDef = { id: 'a', kind: 'account', config: { schedules: sch, payoutOrder: 'independent' } };
    const rs = accountBehavior.onTick!(strict, { balance: 20000, lastDay: 0 }, o2, 1, mk, dayCtx(1));
    expect(rs.actions).toHaveLength(0);
    const ri = accountBehavior.onTick!(indep, { balance: 20000, lastDay: 0 }, o2, 1, mk, dayCtx(1));
    expect(ri.actions).toHaveLength(1);
    expect(ri.newState.balance).toBe(10000);
  });
});

import { yieldBehavior, yieldMonthlyRate, annualFromMonthlyPct, monthlyFromAnnualPct } from '../nodes/yield';

describe('yield', () => {
  const yn = (config: Record<string, unknown>): NodeDef => ({ id: 'y', kind: 'yield', config });

  it('annual <-> monthly effective conversion is bidirectional', () => {
    expect(annualFromMonthlyPct(monthlyFromAnnualPct(6))).toBeCloseTo(6, 9);
    expect(yieldMonthlyRate({ rateInput: 'monthly', rate: 1 })).toBeCloseTo(0.01, 12);
    expect(Math.pow(1 + yieldMonthlyRate({ rateInput: 'annual', rate: 12 }), 12)).toBeCloseTo(1.12, 9);
  });
  it('compounds into capital when there is no output wire', () => {
    const node = yn({ rateInput: 'monthly', rate: 1 });
    let state: Record<string, unknown> = { balance: 1000000 };
    for (let day = 1; day <= 91; day++) state = yieldBehavior.onTick!(node, state, [], 1, mk, dayCtx(day)).newState;
    // 3 credits (days 31, 61, 91): 10000, 10100, 10201
    expect(state.balance).toBe(1000000 + 10000 + 10100 + 10201);
  });
  it('pays interest out through the wire and leaves capital alone', () => {
    const node = yn({ rateInput: 'monthly', rate: 1 });
    const out = [edge({ id: 'o0', sourcePort: 0 })];
    let state: Record<string, unknown> = { balance: 1000000 };
    let paid = 0;
    for (let day = 1; day <= 61; day++) {
      const r = yieldBehavior.onTick!(node, state, out, 1, mk, dayCtx(day));
      state = r.newState;
      paid += r.actions.reduce((s2, a) => s2 + (a.type === 'send' ? (a.item.value as number) : 0), 0);
    }
    expect(state.balance).toBe(1000000);
    expect(paid).toBe(20000);
  });
});

describe('yield withdrawal', () => {
  const out = [edge({ id: 'o0', sourcePort: 0 })];
  const run = (config: Record<string, unknown>, balance: number) => {
    const node: NodeDef = { id: 'y', kind: 'yield', config: { rateInput: 'monthly', rate: 0, ...config } };
    let state: Record<string, unknown> = yieldBehavior.onTick!(node, { balance }, out, 1, mk, dayCtx(1)).newState;
    node.config = { ...node.config, withdrawSeq: 1 };
    const r = yieldBehavior.onTick!(node, state, out, 1, mk, dayCtx(2));
    return { balance: r.newState.balance as number, sent: r.actions.map((a) => (a.type === 'send' ? (a.item.value as number) : 0)) };
  };
  it('amount, capped at the capital', () => {
    expect(run({ withdrawMode: 'amount', withdrawAmount: 250.5 }, 1000000)).toEqual({ balance: 974950, sent: [25050] });
    expect(run({ withdrawMode: 'amount', withdrawAmount: 99999 }, 1000000)).toEqual({ balance: 0, sent: [1000000] });
  });
  it('percent and all', () => {
    expect(run({ withdrawMode: 'percent', withdrawPercent: 25 }, 1000000)).toEqual({ balance: 750000, sent: [250000] });
    expect(run({ withdrawMode: 'all' }, 123456)).toEqual({ balance: 0, sent: [123456] });
  });
  it('does nothing without an output wire', () => {
    const node: NodeDef = { id: 'y', kind: 'yield', config: { rateInput: 'monthly', rate: 0, withdrawMode: 'all', withdrawSeq: 1 } };
    const r = yieldBehavior.onTick!(node, { balance: 5000, lastWithdrawSeq: 0 }, [], 1, mk, dayCtx(2));
    expect(r.newState.balance).toBe(5000);
    expect(r.actions).toEqual([]);
  });
});

import { priceBehavior } from '../nodes/price';

describe('price', () => {
  const out = [edge({ id: 'o0', sourcePort: 0 })];
  const pn = (config: Record<string, unknown>): NodeDef => ({ id: 'p', kind: 'price', config });
  const fwd = (config: Record<string, unknown>, type: string) => {
    const r = priceBehavior.onItemArrival!({ id: 'i', type }, pn(config), {}, out, edge(), mk, undefined as never);
    const a = r.actions[0];
    return a && a.type === 'forward' ? a.item : undefined;
  };
  it('converts goods/services into a money item worth the price', () => {
    const cfg = { prices: { goods: 55.5 }, defaultPrice: 10, currencyLabel: 'peso' };
    expect(fwd(cfg, 'goods')).toEqual({ id: 'i', type: 'money', value: 5550, currency: 'peso' });
    expect(fwd(cfg, 'services')).toMatchObject({ type: 'money', value: 1000 });
  });
  it('converts everything: a zero price makes money worth 0', () => {
    expect(fwd({ prices: {}, defaultPrice: 0 }, 'goods')).toEqual({ id: 'i', type: 'money', value: 0 });
  });
  it('account and yield refuse unvalued items (only Price makes money)', () => {
    const an: NodeDef = { id: 'a', kind: 'account', config: {} };
    expect(accountBehavior.onItemArrival!({ id: 'i', type: 'goods' }, an, {}, [], edge(), mk, undefined as never).accepted).toBe(false);
    const yn: NodeDef = { id: 'y', kind: 'yield', config: {} };
    expect(yieldBehavior.onItemArrival!({ id: 'i', type: 'goods' }, yn, {}, [], edge(), mk, undefined as never).accepted).toBe(false);
  });
});

describe('salary start day', () => {
  it('pays from the start day, every period after, and can be adjusted', () => {
    const cfg = { periodPreset: 'weekly', startDay: 10 };
    let state: Record<string, unknown> = {};
    const paidDays: number[] = [];
    for (let day = 1; day <= 30; day++) {
      const r = salaryBehavior.trySpawn!(node(cfg), state, [edge()], 1, mk, dayCtx(day));
      state = r.newState;
      if (r.actions.length) paidDays.push(day);
    }
    expect(paidDays).toEqual([10, 17, 24]);
    expect(salaryNextPayday(cfg, 3)).toBe(10);
    expect(salaryNextPayday(cfg, 10)).toBe(17);
    expect(salaryNextPayday({ ...cfg, firstPaydayNow: false }, 3)).toBe(17);
  });
});

describe('salary: first payday in this period', () => {
  it('pays on the chosen day of each period (the 15th of a 30-day month)', () => {
    const cfg = { periodPreset: 'monthly', firstPayday: 'period', payDay: 15 };
    let state: Record<string, unknown> = {};
    const paidDays: number[] = [];
    for (let day = 1; day <= 75; day++) {
      const r = salaryBehavior.trySpawn!(node(cfg), state, [edge()], 1, mk, dayCtx(day));
      state = r.newState;
      if (r.actions.length) paidDays.push(day);
    }
    expect(paidDays).toEqual([15, 45, 75]);
    expect(salaryNextPayday(cfg, 3)).toBe(15);
    expect(salaryNextPayday(cfg, 15)).toBe(45);
  });
});

import { fixedShares, deductiveBehavior } from '../nodes/deductive';

describe('deductive (fixed amounts + overflow)', () => {
  const outs3 = [0, 1, 2].map((i) => edge({ id: `o${i}`, sourcePort: i }));
  it('fixed ports get their amount, the blank port gets the rest', () => {
    const r = fixedShares(outs3, { '0': 500, '1': 300 }, 1000000);
    expect(r.shares).toEqual([50000, 30000, 920000]);
    expect(r.leftover).toBe(0);
  });
  it('runs out in port order and keeps surplus when there is no overflow', () => {
    expect(fixedShares(outs3, { '0': 500, '1': 300 }, 60000).shares).toEqual([50000, 10000, 0]);
    const noOverflow = fixedShares(outs3, { '0': 100, '1': 100, '2': 100 }, 40000);
    expect(noOverflow.shares).toEqual([10000, 10000, 10000]);
    expect(noOverflow.leftover).toBe(10000);
  });
  it('the deductive node sends the split as separate items and conserves money', () => {
    const an: NodeDef = { id: 'a', kind: 'deductive', config: { amounts: { '0': 500, '1': 300 } } };
    const r = deductiveBehavior.onItemArrival!({ id: 'i', type: 'money', value: 1000000 }, an, {}, outs3, edge(), mk, undefined as never);
    const sent = r.actions.filter((a) => a.type === 'send').map((a) => (a.type === 'send' ? (a.item.value as number) : 0));
    expect(sent).toEqual([50000, 30000, 920000]);
    expect(sent.reduce((x, y) => x + y, 0) + (r.newState.carry as number)).toBe(1000000);
  });
});

import { scheduleMonthDays } from '../nodes/account';

describe('account monthday schedule with several days', () => {
  it('pays on every listed day of each month', () => {
    const s = { kind: 'monthday' as const, monthDays: [9, 1, 4, 7, 4] };
    expect(scheduleMonthDays(s)).toEqual([1, 4, 7, 9]);
    const due = [1, 4, 7, 9, 31, 34, 37, 39, 61].filter((d) => isScheduleDue(s, d));
    expect(due).toEqual([1, 4, 7, 9, 31, 34, 37, 39, 61]);
    expect([2, 3, 5, 6, 8, 10, 30, 32].some((d) => isScheduleDue(s, d))).toBe(false);
  });
  it('falls back to the single day, and clamps to 1-30', () => {
    expect(scheduleMonthDays({ day: 15 })).toEqual([15]);
    expect(scheduleMonthDays({})).toEqual([1]);
    expect(scheduleMonthDays({ monthDays: [] , day: 8 })).toEqual([8]);
    expect(scheduleMonthDays({ monthDays: [0, 45] })).toEqual([1, 30]);
  });
});

import { scheduleAmounts } from '../nodes/account';

describe('account rotating amounts', () => {
  it('lists the rotation, falling back to the single amount', () => {
    expect(scheduleAmounts({ amounts: [1300, 400, 500] })).toEqual([1300, 400, 500]);
    expect(scheduleAmounts({ amount: 250 })).toEqual([250]);
    expect(scheduleAmounts({})).toEqual([0]);
    expect(scheduleAmounts({ amounts: [], amount: 90 })).toEqual([90]);
  });
  it('pays 1300, 400, 500, 1300... one per payout, independent of the days', () => {
    const node = {
      id: 'a', kind: 'account' as const,
      config: { schedules: { '0': { kind: 'monthday', monthDays: [1, 4, 7, 9], amounts: [1300, 400, 500] } }, payoutOrder: 'independent' },
    };
    const out = edge({ id: 'o', source: 'a', sourcePort: 0 });
    let state: Record<string, unknown> = { balance: 100000000 };
    const paid: number[] = [];
    for (let day = 1; day <= 12; day++) {
      const r = accountBehavior.onTick!(node, state, [out], 1, mk, dayCtx(day));
      state = r.newState;
      for (const a of r.actions) if (a.type === 'send' && typeof a.item.value === 'number') paid.push(a.item.value / 100);
    }
    expect(paid).toEqual([1300, 400, 500, 1300]);
  });
});

import { accountOverdraftLimit } from '../nodes/account';

describe('account overdraft', () => {
  const mkNode = (config: Record<string, unknown>) => ({
    id: 'a', kind: 'account' as const,
    config: { schedules: { '0': { kind: 'every', days: 1, amount: 400 } }, payoutOrder: 'inOrder', ...config },
  });
  const run = (config: Record<string, unknown>, balance: number, days: number) => {
    const out = edge({ id: 'o', source: 'a', sourcePort: 0 });
    let state: Record<string, unknown> = { balance };
    const paid: number[] = [];
    for (let day = 1; day <= days; day++) {
      const r = accountBehavior.onTick!(mkNode(config), state, [out], 1, mk, dayCtx(day));
      state = r.newState;
      for (const a of r.actions) if (a.type === 'send' && typeof a.item.value === 'number') paid.push(a.item.value / 100);
    }
    return { paid, balance: (state.balance as number) / 100 };
  };
  it('limit is 0 unless allowOverdraft is on', () => {
    expect(accountOverdraftLimit({ overdraftLimit: 500 })).toBe(0);
    expect(accountOverdraftLimit({ allowOverdraft: true, overdraftLimit: 500 })).toBe(50000);
    expect(accountOverdraftLimit({ allowOverdraft: true })).toBe(0);
  });
  it('without overdraft, a payout the balance cannot cover waits', () => {
    expect(run({}, 50000, 3)).toEqual({ paid: [400], balance: 100 });
  });
  it('with overdraft, payouts continue down to minus the limit, then stop', () => {
    // 500 balance, 400 per day, limit 600: 500 -> 100 -> -300 -> next would be -700 (below -600): stops
    expect(run({ allowOverdraft: true, overdraftLimit: 600 }, 50000, 5)).toEqual({ paid: [400, 400], balance: -300 });
    expect(run({ allowOverdraft: true, overdraftLimit: 700 }, 50000, 5)).toEqual({ paid: [400, 400, 400], balance: -700 });
  });
});
