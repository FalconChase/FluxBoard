import type { EdgeDef, Item } from '../types';
import type { NodeBehavior, OnItemArrival, PerTickHook, Action } from './contract';
import { pesoToCentavos } from '../money';
import { monthlyFromAnnualPct } from './yield';

/**
 * Debt (Economics, Falcon 2026-10-28) -- a loan with interest and terms.
 *
 * ONE port. Wire it to the borrower (an Account) with a path that
 * runs borrower -> debt (two-way is recommended: it draws the arrows
 * both ways). Repayments travel forward along it; the loan itself (and
 * any overpayment change) travels BACK along the very same path, and
 * the borrower's Account deposits it (Account returns default to
 * 'deposit' -- see returnHandling.ts). With no input wire but an
 * OUTPUT wire, the loan and change go out through that instead.
 *
 *  - SEND LOAN (manual): the panel's button bumps `config.loanSeq`; each
 *    bump lends `config.loanAmount` pesos, but only while nothing is owed
 *    (one loan at a time -- repay it to take another).
 *  - INTEREST: every 30 days after the loan day, interest =
 *    round((principal + unpaid interest) x effective monthly rate)
 *    is ADDED to what's owed (it compounds). Rate is typed annual or
 *    monthly exactly like Yield.
 *  - REPAYMENT: a valued item arriving pays unpaid interest first,
 *    then principal. More than what's owed: the debt clears and the
 *    excess goes straight back as a new item (nothing is lost). A
 *    repayment while nothing is owed is refused (so a two-way path
 *    sends it back).
 *  - TERMS: `config.termMonths` + the rate fix a monthly installment
 *    (amortized, in centavos) at loan time. Each 30 days that much
 *    more is DUE (everything owed is due once the term ends); the node
 *    is OVERDUE while total paid is less than total due. No late fee.
 *
 *  - MARGIN: wired with a Market Agent, the loan funds its trading and
 *    its forced-sale repayments come back along the same path (margin.ts).
 *    `config.lendAtStart` lends once by itself on each run from Day 1, so
 *    a replay borrows again.
 *
 * State (integer centavos): principal, interest, paidTotal, dueTotal,
 * installment, loanDay, loanPending, lastDay, lastLoanSeq.
 */
const MONTH_DAYS = 30;

export function debtMonthlyRate(config: Record<string, unknown>): number {
  const rate = typeof config.rate === 'number' && Number.isFinite(config.rate) ? config.rate : 0;
  const pct = config.rateInput === 'monthly' ? rate : monthlyFromAnnualPct(rate);
  return pct / 100;
}

export function debtTermMonths(config: Record<string, unknown>): number {
  const t = typeof config.termMonths === 'number' && Number.isFinite(config.termMonths) ? Math.round(config.termMonths) : 12;
  return Math.max(1, t);
}

/** Level monthly installment (centavos) that retires `principal` over `months` at `monthlyRate`. */
export function debtInstallment(principal: number, monthlyRate: number, months: number): number {
  if (principal <= 0 || months <= 0) return 0;
  if (monthlyRate <= 0) return Math.round(principal / months);
  return Math.round((principal * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -months)));
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

export function debtOwed(state: Record<string, unknown>): number {
  return num(state.principal) + num(state.interest);
}

export function debtOverdue(state: Record<string, unknown>): number {
  return Math.max(0, num(state.dueTotal) - num(state.paidTotal));
}

const onItemArrival: OnItemArrival = (item, _node, state, _out, arrivalEdge, makeItemId) => {
  // Only money can repay; nothing owed -> refuse (a two-way path sends it back).
  if (typeof item.value !== 'number' || item.value <= 0) return { newState: state, actions: [], accepted: false };
  let principal = num(state.principal);
  let interest = num(state.interest);
  const owed = principal + interest;
  if (owed <= 0) return { newState: state, actions: [], accepted: false };

  const pay = Math.min(item.value, owed);
  const toInterest = Math.min(pay, interest);
  interest -= toInterest;
  principal -= pay - toInterest;
  const change = item.value - pay;

  const actions: Action[] = [{ type: 'consume', item }];
  if (change > 0) {
    const back: Item = { ...item, id: makeItemId(), value: change };
    actions.push({ type: 'sendBack', edgeId: arrivalEdge.id, item: back });
  }
  const paidTotal = num(state.paidTotal) + pay;
  // A Market Agent counts these to know its repayment has landed.
  const counted = item.repayFrom
    ? { repayments: { ...(state.repayments as Record<string, number> | undefined), [item.repayFrom]: num((state.repayments as Record<string, number> | undefined)?.[item.repayFrom]) + 1 } }
    : {};
  const cleared = principal + interest <= 0;
  return {
    newState: cleared
      ? { ...state, ...counted, principal: 0, interest: 0, paidTotal: 0, dueTotal: 0, installment: 0, loanDay: undefined, lastPaid: pay }
      : { ...state, ...counted, principal, interest, paidTotal, lastPaid: pay },
    actions,
  };
};

const onTick: PerTickHook = (node, state, outputEdges, _dt, makeItemId, ctx) => {
  if (!ctx?.getDay) return { newState: state, actions: [] };
  const day = ctx.getDay();
  const lastDay = typeof state.lastDay === 'number' ? state.lastDay : day - 1;

  // The loan travels on the input wire (back toward the borrower);
  // with none, on the output wire.
  const inEdge: EdgeDef | undefined = (ctx.getInputEdges?.(node.id) ?? [])
    .filter((e) => e.active && e.edgeKind !== 'signal' && e.edgeKind !== 'dock')
    .sort((a, b) => a.targetPort - b.targetPort)[0];
  const outEdge: EdgeDef | undefined = outputEdges
    .filter((e) => e.active && e.edgeKind !== 'signal' && e.edgeKind !== 'dock')
    .sort((a, b) => a.sourcePort - b.sourcePort)[0];
  const lane = inEdge ?? outEdge;
  const back = !!inEdge;

  let principal = num(state.principal);
  let interest = num(state.interest);
  let paidTotal = num(state.paidTotal);
  let dueTotal = num(state.dueTotal);
  let installment = num(state.installment);
  let loanDay = typeof state.loanDay === 'number' ? state.loanDay : undefined;
  let loanPending = num(state.loanPending);
  const rate = debtMonthlyRate(node.config);
  const term = debtTermMonths(node.config);

  // Month boundaries since the loan day: interest first, then what's due.
  if (loanDay !== undefined) {
    for (let d = Math.max(lastDay + 1, loanDay + 1); d <= day; d++) {
      if ((d - loanDay) % MONTH_DAYS !== 0 || principal + interest <= 0) continue;
      const months = (d - loanDay) / MONTH_DAYS;
      interest += Math.max(0, Math.round((principal + interest) * rate));
      const owed = principal + interest;
      dueTotal = months >= term ? paidTotal + owed : Math.min(dueTotal + installment, paidTotal + owed);
    }
  }

  // Manual loan: one per bump of config.loanSeq, only while nothing is owed.
  const seq = typeof node.config.loanSeq === 'number' ? node.config.loanSeq : 0;
  const lastSeq = typeof state.lastLoanSeq === 'number' ? state.lastLoanSeq : seq;
  const lend = (): boolean => {
    if (principal + interest > 0 || loanPending > 0) return false;
    const amount = pesoToCentavos(typeof node.config.loanAmount === 'number' ? node.config.loanAmount : 0);
    if (amount <= 0) return false;
    principal = amount;
    interest = 0;
    paidTotal = 0;
    dueTotal = 0;
    loanDay = day;
    installment = debtInstallment(amount, rate, term);
    loanPending = amount;
    return true;
  };
  if (seq > lastSeq && lane) {
    for (let i = lastSeq; i < seq; i++) lend();
  }
  let autoLent = state.autoLent === true;
  if (!autoLent && node.config.lendAtStart === true && lane) autoLent = lend();

  const actions: Action[] = [];
  if (lane && loanPending > 0) {
    const itemType = typeof node.config.itemType === 'string' ? node.config.itemType : 'money';
    if (!ctx.edgeHasRoom || ctx.edgeHasRoom(lane.id, itemType)) {
      const item: Item = { id: makeItemId(), type: itemType, value: loanPending, loanFrom: node.id };
      const label = node.config.currencyLabel;
      if (label === 'peso' || label === 'dollar') item.currency = label;
      if (node.config.showTokenValue === false) item.hideValue = true;
      actions.push(back ? { type: 'sendBack', edgeId: lane.id, item } : { type: 'send', edgeId: lane.id, item });
      loanPending = 0;
    }
  }

  return {
    newState: {
      ...state,
      ...(autoLent ? { autoLent } : {}),
      lastDay: day,
      lastLoanSeq: seq,
      principal,
      interest,
      paidTotal,
      dueTotal,
      installment,
      loanDay,
      loanPending,
    },
    actions,
  };
};

export const debtBehavior: NodeBehavior = { onItemArrival, onTick };
