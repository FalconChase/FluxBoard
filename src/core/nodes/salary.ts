import { burstLags, roll, rolledBurst, variation, vary } from './burst';
import type { Item } from '../types';
import type { NodeBehavior, PerTickHook } from './contract';
import { pesoToCentavos, isCurrency } from '../money';

/**
 * Salary (Economics, Falcon 2026-10-24) — Source-like, but periodic:
 * releases ONE valued item (`item.value`, integer centavos) each
 * payday. Zero inputs.
 *
 * Runs on the SHARED calendar (`ctx.getDay`, 30-day months, length set
 * by the project-wide "seconds per day"), so it stays in step with
 * every Account. Paydays fall on S, S+N, S+2N... where S is
 * `config.startDay` (default 1, adjustable any time, even mid-run;
 * a missed first payday is paid right away, never later ones) and N the period;
 * `firstPaydayNow: false` skips S itself. `firstPayday: 'period'` +
 * `payDay: 15` pays on the 15th day of each period (S+14, S+14+N...). `showCountdown: false`
 * hides the "Nd" badge.
 *
 * Config: periodPreset ('weekly' 7 | 'semimonthly' 15 | 'monthly' 30 |
 * 'custom' = customDays), amount (pesos, 2 decimals), itemType,
 * firstPaydayNow (default true), currencyLabel, showTokenValue.
 *
 * A payday that can't be released (no active output, or no room on
 * the path) stays in `state.pending` and goes out as soon as it can.
 */
const PRESET_DAYS: Record<string, number> = { weekly: 7, semimonthly: 15, monthly: 30 };

export function salaryStartDay(config: Record<string, unknown>): number {
  return typeof config.startDay === 'number' && config.startDay >= 1 ? Math.round(config.startDay) : 1;
}

export type SalaryFirstPayday = 'now' | 'later' | 'period';

/** 'now' = on the start day, 'later' = after one full period,
 * 'period' = on a chosen day INSIDE each period (e.g. the 15th). */
export function salaryFirstPayday(config: Record<string, unknown>): SalaryFirstPayday {
  const v = config.firstPayday;
  if (v === 'now' || v === 'later' || v === 'period') return v;
  return config.firstPaydayNow === false ? 'later' : 'now';
}

/** Day inside the period the pay lands on (1 = first day of the period). */
export function salaryPayDayInPeriod(config: Record<string, unknown>): number {
  const period = salaryPeriodDays(config);
  const raw = typeof config.payDay === 'number' && config.payDay >= 1 ? Math.round(config.payDay) : 1;
  return Math.min(raw, period);
}

/** The calendar day of the first pay slot (paydays are anchor + k*period). */
export function salaryAnchorDay(config: Record<string, unknown>): number {
  const start = salaryStartDay(config);
  return salaryFirstPayday(config) === 'period' ? start + salaryPayDayInPeriod(config) - 1 : start;
}

/** First payday strictly after `day`. */
export function salaryNextPayday(config: Record<string, unknown>, day: number): number {
  const period = salaryPeriodDays(config);
  const anchor = salaryAnchorDay(config);
  const skipFirst = salaryFirstPayday(config) === 'later';
  if (day < anchor) return skipFirst ? anchor + period : anchor;
  return anchor + (Math.floor((day - anchor) / period) + 1) * period;
}

export function salaryPeriodDays(config: Record<string, unknown>): number {
  const preset = typeof config.periodPreset === 'string' ? config.periodPreset : 'monthly';
  if (preset === 'custom') {
    return typeof config.customDays === 'number' && config.customDays >= 1 ? Math.round(config.customDays) : 30;
  }
  return PRESET_DAYS[preset] ?? 30;
}

const trySpawn: PerTickHook = (node, state, outputEdges, _dt, makeItemId, ctx) => {
  const periodDays = salaryPeriodDays(node.config);
  const itemType = typeof node.config.itemType === 'string' ? node.config.itemType : 'money';
  const amount = typeof node.config.amount === 'number' ? node.config.amount : 1000;
  const mode = salaryFirstPayday(node.config);
  const firstNow = mode !== 'later';
  const startDay = salaryAnchorDay(node.config);

  const day = ctx?.getDay ? ctx.getDay() : (typeof state.day === 'number' ? state.day : 0) + 1;
  const lastDay = typeof state.lastDay === 'number' ? state.lastDay : day - 1;
  let pending = typeof state.pending === 'number' ? state.pending : 0;
  const paidCount = typeof state.paidCount === 'number' ? state.paidCount : 0;

  for (let d = lastDay + 1; d <= day; d++) {
    if (d >= startDay && (d - startDay) % periodDays === 0 && !(d === startDay && !firstNow)) pending += 1;
  }
  // Catch-up: a Salary dropped in (or edited) while the calendar is
  // already past its start day would otherwise wait a whole period for
  // its first pay. With "On the start day", the first pay goes out right
  // away; later paydays stay anchored to the start day.
  if (mode === 'now' && paidCount === 0 && pending === 0 && day >= startDay) pending = 1;
  const nextDay = salaryNextPayday(node.config, day);

  const target = outputEdges.find((e) => e.active && e.edgeKind !== 'signal');
  const hasRoom = target ? (ctx?.edgeHasRoom ? ctx.edgeHasRoom(target.id, itemType) : true) : false;
  const base = { ...state, day, lastDay: day, nextDay };

  if (pending > 0 && target && hasRoom) {
    // A burst splits the payday: the same money in more packets.
    const paid = vary(amount, variation(node.config, 'amountVariation'), roll(node.id, node.config, paidCount, 'amount'));
    const total = pesoToCentavos(paid);
    const count = Math.max(1, Math.min(rolledBurst(node.id, node.config, paidCount), total));
    const lags = burstLags(node.id, node.config, paidCount, count);
    const share = Math.floor(total / count);
    const label = node.config.currencyLabel;
    const actions = Array.from({ length: count }, (_, i) => {
      const item: Item = { id: makeItemId(), type: itemType, value: i === 0 ? total - share * (count - 1) : share };
      if (isCurrency(label)) item.currency = label;
      if (node.config.showTokenValue === false) item.hideValue = true;
      return { type: 'send' as const, edgeId: target.id, item, lag: lags[i] };
    });
    return {
      newState: { ...base, pending: pending - 1, paidCount: paidCount + 1 },
      actions,
    };
  }
  return { newState: { ...base, pending, paidCount }, actions: [] };
};

export const salaryBehavior: NodeBehavior = { trySpawn };
