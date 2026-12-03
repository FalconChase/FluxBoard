import type { EdgeDef, Item } from '../types';
import type { NodeBehavior, OnItemArrival, PerTickHook } from './contract';
import { pesoToCentavos } from '../money';

/**
 * Account (Economics, Falcon 2026-10-24) — stores money and pays it
 * out on a schedule per output port.
 *
 *  - INFLOW: any valued item arriving is consumed and added to
 *    `state.balance` (integer centavos). No starting balance. At
 *    least one inflow should be wired (the panel warns otherwise).
 *  - OUTFLOW: each output port (keyed by String(sourcePort), the
 *    compass anchor) has its own schedule in `config.schedules`:
 *      { kind: 'every', days: N, amount }       — every N days
 *      { kind: 'monthday', day: D, amount }     — on day D of each month
 *      { kind: 'monthday', monthDays: [1,4,7], amount } — on each listed day
 *    `amount` is pesos (rounded to 2 decimals -> centavos); `amounts`
 *    is an optional list of pesos paid in rotation, one per payout. A schedule
 *    coming due appends a payout to `state.queue` (oldest day first,
 *    then port order). Payouts are released as one valued item each
 *    when the balance covers them and the path has room; nothing goes
 *    negative and no money is invented.
 *  - `config.payoutOrder` (Falcon: "may option na in order"):
 *      'inOrder' (default) — strict queue: payouts are paid in the
 *        order they came due, and one that can't be afforded yet
 *        holds the ones behind it. With 100, 300 and 500 due and a
 *        balance of 450, it pays 100 and 300 and 500 waits.
 *      'independent' — every payout is paid as soon as ITS OWN amount
 *        is affordable, so a small one can pass a big one.
 *
 * Overdraft: with `allowOverdraft` on, the balance may go below zero down
 * to -`overdraftLimit` (pesos) before payouts stop.
 *
 * Calendar: the shared day from `ctx.getDay` (30-day months, day 1 at
 * sim start, length set by the project-wide "seconds per day").
 */
const MONTH_DAYS = 30;

/** Overdraft (Falcon, 2026-10-26: "allow overdrafts with an overdraft
 * limit before the flow stops"): centavos the balance may go BELOW zero.
 * 0 unless `config.allowOverdraft` is on; a payout is affordable while
 * `balance + overdraftLimit >= amount`, so the balance can sink to
 * -limit and no further -- past that the payout waits like any short
 * payout (and any money flowing in pays the overdraft back first). */
export function accountOverdraftLimit(config: Record<string, unknown>): number {
  if (config.allowOverdraft !== true) return 0;
  const limit = typeof config.overdraftLimit === 'number' && Number.isFinite(config.overdraftLimit) ? config.overdraftLimit : 0;
  return Math.max(0, pesoToCentavos(limit));
}

export interface AccountSchedule {
  kind: 'every' | 'monthday';
  days?: number;
  day?: number;
  /** Falcon, 2026-10-26 ("on day/s of month like 1,4,7,9 etc"): several
   * days of the month for a 'monthday' schedule. Optional so every
   * saved schedule (single `day`) keeps working untouched; when present
   * and non-empty it wins over `day`. `amount` is paid on EACH day. */
  monthDays?: number[];
  amount?: number;
  /** Falcon, 2026-10-26 ("the amount can be 1300,400,500 rotated
   * regardless of the days set"): a list of pesos paid in rotation, one
   * per payout that comes due on this port (1st due -> first amount,
   * 2nd -> second, ... then back to the first), whatever the days are.
   * Optional; when present and non-empty it wins over `amount`. */
  amounts?: number[];
}

/** The pesos a schedule rotates through: `amounts` when it has any
 * valid entry, else the single `amount` (default 0). */
export function scheduleAmounts(schedule: Pick<AccountSchedule, 'amount' | 'amounts'>): number[] {
  if (Array.isArray(schedule.amounts)) {
    const list = schedule.amounts.filter((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0);
    if (list.length > 0) return list;
  }
  return [typeof schedule.amount === 'number' && Number.isFinite(schedule.amount) && schedule.amount >= 0 ? schedule.amount : 0];
}

/** The days of the month (1-30, sorted, no repeats) a 'monthday'
 * schedule pays on: `monthDays` when it has any valid entry, else the
 * single `day` (default 1). */
export function scheduleMonthDays(schedule: Pick<AccountSchedule, 'day' | 'monthDays'>): number[] {
  const clamp = (v: number) => Math.min(MONTH_DAYS, Math.max(1, Math.round(v)));
  if (Array.isArray(schedule.monthDays)) {
    const list = schedule.monthDays.filter((v) => typeof v === 'number' && Number.isFinite(v)).map(clamp);
    if (list.length > 0) return [...new Set(list)].sort((a, b) => a - b);
  }
  return [typeof schedule.day === 'number' && Number.isFinite(schedule.day) ? clamp(schedule.day) : 1];
}

interface QueueEntry {
  port: string;
  due: number;
  /** Centavos this payout was fixed at when it came due (so a rotating
   * list pays the right amount even if the payout waits in the queue).
   * Absent on entries queued before rotation existed. */
  amount?: number;
}

export function isScheduleDue(schedule: AccountSchedule, day: number): boolean {
  if (schedule.kind === 'monthday') {
    return scheduleMonthDays(schedule).includes(((day - 1) % MONTH_DAYS) + 1);
  }
  const n = typeof schedule.days === 'number' && schedule.days >= 1 ? Math.round(schedule.days) : 1;
  return day % n === 0;
}

const onItemArrival: OnItemArrival = (item, _node, state) => {
  // Only money (a valued item) can be stored: goods/services must go
  // through a Price node first.
  if (typeof item.value !== 'number') return { newState: state, actions: [], accepted: false };
  const balance = typeof state.balance === 'number' ? state.balance : 0;
  const received = typeof state.receivedCount === 'number' ? state.receivedCount : 0;
  const added = typeof item.value === 'number' ? item.value : 0;
  return {
    newState: { ...state, balance: balance + added, receivedCount: received + 1, totalIn: (typeof state.totalIn === 'number' ? state.totalIn : 0) + added },
    actions: [{ type: 'consume', item }],
  };
};

const onTick: PerTickHook = (node, state, outputEdges, _dt, makeItemId, ctx) => {
  if (!ctx?.getDay) return { newState: state, actions: [] };
  const day = ctx.getDay();
  const lastDay = typeof state.lastDay === 'number' ? state.lastDay : day - 1;
  const schedules = (node.config.schedules ?? {}) as Record<string, AccountSchedule | undefined>;
  const active = outputEdges
    .filter((e) => e.active && e.edgeKind !== 'signal')
    .sort((a, b) => a.sourcePort - b.sourcePort);
  const byPort = new Map<string, EdgeDef>();
  for (const e of active) if (!byPort.has(String(e.sourcePort))) byPort.set(String(e.sourcePort), e);

  let queue: QueueEntry[] = Array.isArray(state.queue) ? [...(state.queue as QueueEntry[])] : [];
  // How many payouts have come due per port so far -- picks which
  // amount of a rotating list the next one uses.
  const dueCounts: Record<string, number> = { ...((state.dueCounts as Record<string, number> | undefined) ?? {}) };
  for (let d = lastDay + 1; d <= day; d++) {
    for (const edge of active) {
      const key = String(edge.sourcePort);
      const sch = schedules[key];
      if (sch && isScheduleDue(sch, d)) {
        const amounts = scheduleAmounts(sch);
        const count = dueCounts[key] ?? 0;
        dueCounts[key] = count + 1;
        queue.push({ port: key, due: d, amount: pesoToCentavos(amounts[count % amounts.length] ?? 0) });
      }
    }
  }

  const strict = node.config.payoutOrder !== 'independent';
  const overdraft = accountOverdraftLimit(node.config);
  let balance = typeof state.balance === 'number' ? state.balance : 0;
  let paidCount = typeof state.paidCount === 'number' ? state.paidCount : 0;
  const label = node.config.currencyLabel;
  const itemType = typeof node.config.itemType === 'string' ? node.config.itemType : 'money';
  const actions: { type: 'send'; edgeId: string; item: Item }[] = [];
  const usedEdges = new Set<string>();
  const remaining: QueueEntry[] = [];
  let blocked = false;

  for (const entry of queue) {
    const edge = byPort.get(entry.port);
    const sch = schedules[entry.port];
    const amount = typeof entry.amount === 'number' ? entry.amount : sch ? pesoToCentavos(scheduleAmounts(sch)[0] ?? 0) : 0;
    if (!edge || !sch || amount <= 0) continue; // wire/schedule gone or nothing to pay: drop
    if (blocked) {
      remaining.push(entry);
      continue;
    }
    const canPay =
      balance + overdraft >= amount &&
      !usedEdges.has(edge.id) &&
      (!ctx.edgeHasRoom || ctx.edgeHasRoom(edge.id, itemType));
    if (!canPay) {
      remaining.push(entry);
      if (strict) blocked = true;
      continue;
    }
    const item: Item = { id: makeItemId(), type: itemType, value: amount };
    if (label === 'peso' || label === 'dollar') item.currency = label;
    if (node.config.showTokenValue === false) item.hideValue = true;
    balance -= amount;
    paidCount += 1;
    usedEdges.add(edge.id);
    actions.push({ type: 'send', edgeId: edge.id, item });
  }
  queue = remaining;

  // Everything ever paid out, for the Progress Graph's records.
  const sent = actions.reduce((sum, a) => sum + (a.item.value ?? 0), 0);
  const totals = sent > 0 ? { totalOut: (typeof state.totalOut === 'number' ? state.totalOut : 0) + sent } : {};
  return { newState: { ...state, ...totals, lastDay: day, balance, queue, paidCount, dueCounts }, actions };
};

export const accountBehavior: NodeBehavior = { onItemArrival, onTick };
