import type { EdgeDef, Item } from '../types';
import type { NodeBehavior, OnItemArrival, PerTickHook } from './contract';
import { pesoToCentavos } from '../money';

/**
 * Yield (Economics, Falcon 2026-10-24) — holds capital and earns
 * interest on it every month.
 *
 *  - INFLOW: any valued item arriving is consumed and added to the
 *    capital (`state.balance`, integer centavos). No starting capital.
 *  - INTEREST: once per 30-day month on the shared calendar (at the
 *    start of day 31, 61, ...), interest = round(capital x effective
 *    monthly rate) in whole centavos.
 *      * With an output wire: the interest is released as one valued
 *        item and the capital stays untouched.
 *      * With no output wire: the interest is added to the capital as
 *        new capital, i.e. it compounds.
 *    Interest waiting for a blocked output wire is held in
 *    `state.pending` (it does not compound until the wire is removed).
 *  - RATE: `config.rate` is a percent, `config.rateInput` says whether
 *    it was typed per 'annual' or 'monthly'. Both are EFFECTIVE rates
 *    and convert both ways: monthly = (1 + annual)^(1/12) - 1.
 *  - WITHDRAWAL (manual, Falcon 2026-10-24): the panel's "Withdraw
 *    now" button bumps `config.withdrawSeq`; each bump withdraws once,
 *    by `config.withdrawMode`: 'amount' (config.withdrawAmount pesos),
 *    'percent' (config.withdrawPercent of the capital at that moment)
 *    or 'all'. Never more than the capital. The money leaves as one
 *    valued item on the output wire (held in `state.withdrawPending`
 *    until the wire has room); with no output wire a press does
 *    nothing. Withdrawals go out before waiting interest.
 */
const MONTH_DAYS = 30;

export function monthlyFromAnnualPct(annualPct: number): number {
  return (Math.pow(1 + annualPct / 100, 1 / 12) - 1) * 100;
}

export function annualFromMonthlyPct(monthlyPct: number): number {
  return (Math.pow(1 + monthlyPct / 100, 12) - 1) * 100;
}

/** Effective monthly rate as a fraction (0.01 = 1%/month). */
export function yieldMonthlyRate(config: Record<string, unknown>): number {
  const rate = typeof config.rate === 'number' && Number.isFinite(config.rate) ? config.rate : 0;
  const pct = config.rateInput === 'monthly' ? rate : monthlyFromAnnualPct(rate);
  return pct / 100;
}

const onItemArrival: OnItemArrival = (item, _node, state) => {
  // Only money (a valued item) can be stored: goods/services must go
  // through a Price node first.
  if (typeof item.value !== 'number') return { newState: state, actions: [], accepted: false };
  const balance = typeof state.balance === 'number' ? state.balance : 0;
  const added = typeof item.value === 'number' ? item.value : 0;
  return {
    newState: { ...state, balance: balance + added, totalIn: (typeof state.totalIn === 'number' ? state.totalIn : 0) + added },
    actions: [{ type: 'consume', item }],
  };
};

const onTick: PerTickHook = (node, state, outputEdges, _dt, makeItemId, ctx) => {
  if (!ctx?.getDay) return { newState: state, actions: [] };
  const day = ctx.getDay();
  const lastDay = typeof state.lastDay === 'number' ? state.lastDay : day - 1;
  const edge: EdgeDef | undefined = outputEdges
    .filter((e) => e.active && e.edgeKind !== 'signal')
    .sort((a, b) => a.sourcePort - b.sourcePort)[0];

  let balance = typeof state.balance === 'number' ? state.balance : 0;
  let pending = typeof state.pending === 'number' ? state.pending : 0;
  let earned = typeof state.earned === 'number' ? state.earned : 0;
  const rate = yieldMonthlyRate(node.config);
  // Gross totals, for the Progress Graph's records.
  let totalIn = typeof state.totalIn === 'number' ? state.totalIn : 0;
  let totalOut = typeof state.totalOut === 'number' ? state.totalOut : 0;

  for (let d = lastDay + 1; d <= day; d++) {
    if (d > 1 && (d - 1) % MONTH_DAYS === 0) {
      const interest = Math.max(0, Math.round(balance * rate));
      earned += interest;
      if (edge) pending += interest;
      else {
        balance += interest;
        totalIn += interest;
      }
    }
  }
  // Wire removed while interest was waiting: it becomes capital.
  if (!edge && pending > 0) {
    balance += pending;
    totalIn += pending;
    pending = 0;
  }

  // Manual withdrawals: one per bump of config.withdrawSeq.
  const seq = typeof node.config.withdrawSeq === 'number' ? node.config.withdrawSeq : 0;
  const lastSeq = typeof state.lastWithdrawSeq === 'number' ? state.lastWithdrawSeq : seq;
  let withdrawPending = typeof state.withdrawPending === 'number' ? state.withdrawPending : 0;
  if (seq > lastSeq && edge) {
    const mode = node.config.withdrawMode;
    for (let i = lastSeq; i < seq; i++) {
      let want = 0;
      if (mode === 'all') want = balance;
      else if (mode === 'percent') {
        const pct = typeof node.config.withdrawPercent === 'number' ? node.config.withdrawPercent : 0;
        want = Math.round((balance * Math.min(100, Math.max(0, pct))) / 100);
      } else {
        want = pesoToCentavos(typeof node.config.withdrawAmount === 'number' ? node.config.withdrawAmount : 0);
      }
      const take = Math.max(0, Math.min(balance, want));
      balance -= take;
      totalOut += take;
      withdrawPending += take;
    }
  }

  const actions: { type: 'send'; edgeId: string; item: Item }[] = [];
  const amountOut = withdrawPending > 0 ? withdrawPending : edge ? pending : 0;
  if (edge && amountOut > 0) {
    const itemType = typeof node.config.itemType === 'string' ? node.config.itemType : 'money';
    if (!ctx.edgeHasRoom || ctx.edgeHasRoom(edge.id, itemType)) {
      const item: Item = { id: makeItemId(), type: itemType, value: amountOut };
      const label = node.config.currencyLabel;
      if (label === 'peso' || label === 'dollar') item.currency = label;
      if (node.config.showTokenValue === false) item.hideValue = true;
      actions.push({ type: 'send', edgeId: edge.id, item });
      if (withdrawPending > 0) withdrawPending = 0;
      else pending = 0;
    }
  }

  const totals = totalIn > 0 || totalOut > 0 ? { totalIn, totalOut } : {};
  return {
    newState: { ...state, ...totals, lastDay: day, balance, pending, earned, withdrawPending, lastWithdrawSeq: seq },
    actions,
  };
};

export const yieldBehavior: NodeBehavior = { onItemArrival, onTick };
