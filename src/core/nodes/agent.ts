import type { RuntimeState } from '../NodeRuntimeState';
import type { Item, NodeDef, OrderLeg } from '../types';
import { bookPace, commandSignals, hashText, marketSettings, type CommandSignals, type Market, type RestingOrder, type Side } from '../market';
import { pesoToCentavos } from '../money';
import type { Action, NodeBehavior, OnItemArrival, PerTickHook } from './contract';
import { debtOwed } from './debt';
import { marketRoute } from './desk';
import { lendersOf, marginView, repaymentInFlight, type Liquidation, type Repaying } from './margin';

/**
 * Market Agent: a trader with its own cash and units, wired to one Order
 * Book. It keeps resting limit orders in the book (its positions), and takes
 * a "turn" when it is triggered or, in Automated mode, every
 * `config.periodTicks` ticks: its trade style decides whether to buy or sell
 * at market, and it tops its resting orders back up. Orders travel along the
 * path as tokens.
 *
 * Cash or units are set aside when an order leaves; the book pays back fills
 * and expiries through its ledger, which the Agent collects. Money arriving
 * on an input is added to its cash.
 *
 * Margin (margin.ts): money lent by a Debt is traded like its own cash but
 * still owed. When the price reaches the liquidation price the Agent stops,
 * force-sells everything and sends the proceeds back to the Debt along the
 * path that joins them.
 *
 * Its automatic rhythm is counted in `state.ticks`, which advances by its
 * book's pace, so a slowed book slows its Agents with it.
 *
 * Triggers and Auto On/Off come from `state.command` (market.ts), written by
 * a Command wire or a Properties button, either on the Agent or on its Order
 * Book (which reaches every Agent wired to it).
 */

export type AgentRole = 'retail' | 'trader' | 'company' | 'noise' | 'dumper' | 'whale';
export type AgentBehavior = 'buyer' | 'seller' | 'trend' | 'value' | 'maker' | 'noise' | 'dump' | 'pump';
export type AgentMode = 'manual' | 'auto';
/** Which resting orders it keeps; 'match' follows the trade style. */
export type RestSides = 'match' | 'both' | 'buy' | 'sell';
export type AgentTurn = 'step' | 'buy' | 'sell';

export const AGENT_BEHAVIORS: { value: AgentBehavior; label: string; hint: string }[] = [
  { value: 'buyer', label: 'Buyer / Accumulator', hint: 'Step buys, while it has cash.' },
  { value: 'seller', label: 'Seller / Distributor', hint: 'Step sells what it holds.' },
  { value: 'trend', label: 'Trend Follower', hint: 'Step buys if the price has been rising, sells if it has been falling, otherwise waits.' },
  { value: 'value', label: 'Value / Mean-Reversion', hint: 'Step buys below its target price, sells above it, otherwise waits.' },
  { value: 'maker', label: 'Market Maker', hint: 'Step only refreshes its resting buy and sell orders.' },
  { value: 'noise', label: 'Random (noise)', hint: 'Step buys or sells at random, the same way on every replay.' },
  { value: 'dump', label: 'Block Sell (shock)', hint: 'Step dumps a whole order size at any price: the price drops even if nobody is bidding.' },
  { value: 'pump', label: 'Block Buy (shock)', hint: 'Step buys a whole order size at up to 30% above the price: the price jumps.' },
];

export interface RoleDefaults {
  label: string;
  hint: string;
  behavior: AgentBehavior;
  /** Pesos/dollars. */
  startCash: number;
  startShares: number;
  orderQty: number;
  periodTicks: number;
  restLevels: number;
  spreadPct: number;
  /** Automated mode waits until this tick for its first turn. */
  startAfter?: number;
  /** Automated turns it takes in all; 0 or absent is no limit. */
  maxTurns?: number;
}

export const AGENT_ROLES: Record<AgentRole, RoleDefaults> = {
  retail: { label: 'Retail', hint: 'An everyday investor: small orders, set wide of the price.', behavior: 'buyer', startCash: 5000, startShares: 40, orderQty: 5, periodTicks: 6, restLevels: 2, spreadPct: 2 },
  trader: { label: 'Trader', hint: 'An active trader: medium orders close to the price, follows the trend.', behavior: 'trend', startCash: 20000, startShares: 150, orderQty: 20, periodTicks: 5, restLevels: 3, spreadPct: 1 },
  company: { label: 'Company', hint: 'The issuer: holds many shares and sells them in big blocks.', behavior: 'seller', startCash: 50000, startShares: 1000, orderQty: 100, periodTicks: 10, restLevels: 3, spreadPct: 3 },
  noise: { label: 'Market (Noise)', hint: 'Everyone else: frequent small orders in random directions.', behavior: 'noise', startCash: 20000, startShares: 200, orderQty: 8, periodTicks: 4, restLevels: 3, spreadPct: 1.5 },
  dumper: { label: 'Shock: Company Dump', hint: 'A company unloading a massive block. Preprogrammed: on Automated it sells 3 blocks from tick 25.', behavior: 'dump', startCash: 0, startShares: 1800, orderQty: 600, periodTicks: 6, restLevels: 0, spreadPct: 2, startAfter: 25, maxTurns: 3 },
  whale: { label: 'Shock: Big Buyer', hint: 'A fund buying a massive block. Preprogrammed: on Automated it buys 3 blocks from tick 25.', behavior: 'pump', startCash: 300000, startShares: 0, orderQty: 600, periodTicks: 6, restLevels: 0, spreadPct: 2, startAfter: 25, maxTurns: 3 },
};

export const isShockRole = (role: unknown): boolean => role === 'dumper' || role === 'whale';

export interface AgentSettings {
  role: AgentRole;
  behavior: AgentBehavior;
  mode: AgentMode;
  /** Centavos. */
  startCash: number;
  startShares: number;
  orderQty: number;
  periodTicks: number;
  /** Resting price levels kept on each side; 0 keeps nothing in the book. */
  restLevels: number;
  restSides: RestSides;
  /** Distance between the closest resting buy and sell, as a % of price. */
  spreadPct: number;
  /** Centavos. */
  targetPrice: number;
  bandPct: number;
  trendPct: number;
  lookbackTicks: number;
  startAfter: number;
  maxTurns: number;
}

const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

export function agentRoleOf(config: Record<string, unknown>): AgentRole {
  const role = config.role;
  return typeof role === 'string' && role in AGENT_ROLES ? (role as AgentRole) : 'retail';
}

/** An Agent's config, with its role's defaults filled in. */
export function agentSettings(config: Record<string, unknown>): AgentSettings {
  const role = agentRoleOf(config);
  const d = AGENT_ROLES[role];
  return {
    role,
    behavior: AGENT_BEHAVIORS.find((b) => b.value === config.behavior)?.value ?? d.behavior,
    mode: config.mode === 'auto' ? 'auto' : 'manual',
    startCash: Math.max(0, pesoToCentavos(num(config.startCash, d.startCash))),
    startShares: Math.max(0, Math.round(num(config.startShares, d.startShares))),
    orderQty: Math.max(1, Math.round(num(config.orderQty, d.orderQty))),
    periodTicks: Math.max(1, Math.round(num(config.periodTicks, d.periodTicks))),
    restLevels: Math.min(6, Math.max(0, Math.round(num(config.restLevels, d.restLevels)))),
    restSides: config.restSides === 'both' || config.restSides === 'buy' || config.restSides === 'sell' ? config.restSides : 'match',
    spreadPct: Math.max(0.1, num(config.spreadPct, d.spreadPct)),
    targetPrice: Math.max(1, pesoToCentavos(num(config.targetPrice, 100))),
    bandPct: Math.max(0, num(config.bandPct, 2)),
    trendPct: Math.max(0, num(config.trendPct, 1)),
    lookbackTicks: Math.max(1, Math.round(num(config.lookbackTicks, 8))),
    startAfter: Math.max(0, Math.round(num(config.startAfter, d.startAfter ?? 0))),
    maxTurns: Math.max(0, Math.round(num(config.maxTurns, d.maxTurns ?? 0))),
  };
}

export interface AgentAccount {
  cash: number;
  shares: number;
}

/** What the Agent has free to spend right now. */
export function agentAccount(config: Record<string, unknown>, state: RuntimeState): AgentAccount {
  const s = agentSettings(config);
  return { cash: num(state.cash, s.startCash), shares: num(state.shares, s.startShares) };
}

/** An order ticket still on its way to the book: what it set aside, and the
 * units it will rest on each side. */
interface Pending {
  n: number;
  cash: number;
  shares: number;
  bids: number;
  asks: number;
}

const pendingOf = (state: RuntimeState): Pending[] => (state.pending as Pending[] | undefined) ?? [];

/** Everything the Agent owns: free, resting in the book, and on the way. */
export function agentHoldings(agentId: string, config: Record<string, unknown>, state: RuntimeState, book: Market | undefined): AgentAccount {
  const total = agentAccount(config, state);
  if (!book || state.connected !== true) return total;
  for (const o of book.bids) if (o.owner === agentId) total.cash += o.price * o.qty;
  for (const o of book.asks) if (o.owner === agentId) total.shares += o.qty;
  const arrived = book.received?.[agentId] ?? 0;
  for (const p of pendingOf(state)) {
    if (p.n > arrived) {
      total.cash += p.cash;
      total.shares += p.shares;
    }
  }
  // Fills the book has paid out that the Agent hasn't collected yet.
  const collected = state.collected as { cash: number; shares: number } | undefined;
  const owed = book.ledger[agentId];
  if (owed) {
    total.cash += owed.cash - (collected?.cash ?? 0);
    total.shares += owed.shares - (collected?.shares ?? 0);
  }
  return total;
}

/** Whether it is trading on its own right now. */
export function agentIsAuto(config: Record<string, unknown>, state: RuntimeState): boolean {
  const mode = agentSettings(config).mode;
  const override = state.override as boolean | undefined;
  // A mode picked in Properties since the last tick wins over an old signal.
  if (override === undefined || (state.configMode !== undefined && state.configMode !== mode)) return mode === 'auto';
  return override;
}

/** What the Agent last did. */
export type AgentAction = 'buy' | 'sell' | 'post' | 'wait' | 'liquidate';

export interface Quote {
  last: number;
  trail: number[];
  bids: readonly RestingOrder[];
  asks: readonly RestingOrder[];
}

/** Which way a triggered "Step" goes for this trade style. */
export function decideSide(s: AgentSettings, quote: Quote, agentId: string, turn: number): Side | undefined {
  switch (s.behavior) {
    case 'buyer':
    case 'pump':
      return 'buy';
    case 'seller':
    case 'dump':
      return 'sell';
    case 'trend': {
      const then = quote.trail[Math.max(0, quote.trail.length - 1 - s.lookbackTicks)] ?? quote.last;
      const change = then > 0 ? ((quote.last - then) / then) * 100 : 0;
      if (change === 0) return undefined;
      return change >= s.trendPct ? 'buy' : change <= -s.trendPct ? 'sell' : undefined;
    }
    case 'value':
      if (quote.last <= s.targetPrice * (1 - s.bandPct / 100)) return 'buy';
      return quote.last >= s.targetPrice * (1 + s.bandPct / 100) ? 'sell' : undefined;
    case 'noise':
      return (hashText(`${agentId}:${turn}`) >>> 11) & 1 ? 'buy' : 'sell';
    case 'maker':
      return undefined;
  }
}

/** A market order: priced just far enough into the other side to fill. */
export function takeLeg(s: AgentSettings, account: AgentAccount, quote: Quote, agentId: string, side: Side): OrderLeg | undefined {
  if (s.behavior === 'dump' || s.behavior === 'pump') {
    const limit = side === 'buy' ? Math.max(1, Math.round(quote.last * 1.3)) : 1;
    const qty = Math.min(s.orderQty, side === 'buy' ? Math.floor(account.cash / limit) : account.shares);
    return qty > 0 ? { side, qty, limit, block: true } : undefined;
  }
  let reach = quote.last;
  let found = 0;
  for (const o of side === 'buy' ? quote.asks : quote.bids) {
    if (o.owner === agentId) continue;
    reach = o.price;
    found += o.qty;
    if (found >= s.orderQty) break;
  }
  // A little past it, in case the book moves while the order travels.
  const limit = Math.max(1, Math.round(reach * (side === 'buy' ? 1.005 : 0.995)));
  const qty = Math.min(s.orderQty, side === 'buy' ? Math.floor(account.cash / limit) : account.shares);
  return qty > 0 ? { side, qty, limit } : undefined;
}

/** The sides it keeps resting orders on: by default a Buyer only offers to
 * buy and a Seller only to sell, and every other style does both. */
export function sidesToRest(s: AgentSettings): Side[] {
  const buys = s.behavior === 'buyer' || s.behavior === 'pump';
  const sells = s.behavior === 'seller' || s.behavior === 'dump';
  const choice = s.restSides !== 'match' ? s.restSides : buys ? 'buy' : sells ? 'sell' : 'both';
  return choice === 'both' ? ['buy', 'sell'] : [choice];
}

/** The resting orders needed to bring the Agent's positions near the price
 * back up to `restLevels` x `orderQty` on each of its sides, counting what is already
 * on the way. One order's worth of cash and units is kept free for the next
 * trigger. */
export function restLegs(s: AgentSettings, account: AgentAccount, quote: Quote, agentId: string, coming = { bids: 0, asks: 0 }): OrderLeg[] {
  const legs: OrderLeg[] = [];
  const step = s.spreadPct / 200;
  const reach = quote.last * step * (s.restLevels + 1);
  let cash = account.cash - s.orderQty * quote.last;
  let shares = account.shares - s.orderQty;
  for (const side of sidesToRest(s)) {
    let missing = s.restLevels * s.orderQty - (side === 'buy' ? coming.bids : coming.asks);
    for (const o of side === 'buy' ? quote.bids : quote.asks) {
      if (o.owner === agentId && Math.abs(o.price - quote.last) <= reach) missing -= o.qty;
    }
    for (let level = 1; level <= s.restLevels && missing > 0; level++) {
      const limit = Math.max(1, Math.round(quote.last * (side === 'buy' ? 1 - step * level : 1 + step * level)));
      const qty = Math.min(s.orderQty, missing, side === 'buy' ? Math.floor(cash / limit) : shares);
      if (qty <= 0) break;
      legs.push({ side, qty, limit, post: true });
      missing -= qty;
      if (side === 'buy') cash -= qty * limit;
      else shares -= qty;
    }
  }
  return legs;
}

function spend(account: AgentAccount, leg: OrderLeg): void {
  if (leg.side === 'buy') account.cash -= leg.qty * leg.limit;
  else account.shares -= leg.qty;
}

function quoteOf(book: NodeDef, state: RuntimeState | undefined): Quote {
  const m = state?.market as Market | undefined;
  if (m) return m;
  const last = marketSettings(book.config).startPrice;
  return { last, trail: [last], bids: [], asks: [] };
}

const onItemArrival: OnItemArrival = (item, node, state) => {
  if (typeof item.value !== 'number' || item.order) return { newState: state, actions: [], accepted: false };
  const account = agentAccount(node.config, state);
  const newState: RuntimeState = { ...state, cash: account.cash + item.value, shares: account.shares };
  if (item.loanFrom) {
    newState.lenders = [...new Set([...lendersOf(state), item.loanFrom])];
    // Fresh margin after a margin call: back to trading.
    if (state.liquidation) Object.assign(newState, { liquidation: undefined, posted: false, action: undefined });
  }
  return { newState, actions: [{ type: 'consume', item }] };
};

const MAX_QUEUE = 8;

type Seen = Pick<CommandSignals, 'step' | 'buy' | 'sell' | 'autoSeq'>;
const NOTHING_SEEN: Seen = { step: 0, buy: 0, sell: 0, autoSeq: 0 };
const seenOf = (s: CommandSignals): Seen => ({ step: s.step, buy: s.buy, sell: s.sell, autoSeq: s.autoSeq });

const onTick: PerTickHook = (node, state, outputEdges, _dt, makeItemId, ctx) => {
  const s = agentSettings(node.config);
  const account = agentAccount(node.config, state);
  // Balances are only stored once something has moved them, so until then an
  // edit to the role or starting amounts shows straight away.
  const start = agentAccount(node.config, {});
  const held = (): Partial<AgentAccount> =>
    state.cash !== undefined || account.cash !== start.cash || account.shares !== start.shares ? { ...account } : {};

  const route = ctx && marketRoute(outputEdges, ctx.getNode, ctx.getOutputEdges ?? (() => []));
  const edge = route?.edge;
  const book = route?.book;
  const bookState = book ? ctx?.getNodeState(book.id) : undefined;
  const m = bookState?.market as Market | undefined;
  const pace = book ? bookPace(book.config, bookState) : 1;
  const ticks = Math.round((num(state.ticks, 0) + pace) * 1000) / 1000;

  // Instructions, from this Agent's own Command wire and from its book's.
  const own = commandSignals(state);
  const shared = commandSignals(bookState);
  const seenOwn = (state.seenOwn as Seen | undefined) ?? NOTHING_SEEN;
  const lastBook = state.seenBook as (Seen & { id: string }) | undefined;
  // An Agent wired up mid-run doesn't replay the book's old triggers.
  const seenBook: Seen =
    lastBook && lastBook.id === book?.id ? lastBook : num(bookState?.age, m?.ticks ?? 0) <= 1 ? NOTHING_SEEN : { ...seenOf(shared), autoSeq: 0 };

  let override = state.override as boolean | undefined;
  if (state.configMode !== undefined && state.configMode !== s.mode) override = undefined;
  if (own.autoSeq > seenOwn.autoSeq) override = own.auto;
  if (book && shared.autoSeq > seenBook.autoSeq) override = shared.auto;
  const auto = override ?? s.mode === 'auto';

  const queue = [...((state.queue as AgentTurn[] | undefined) ?? [])];
  for (const turn of ['step', 'buy', 'sell'] as const) {
    let fresh = Math.max(0, own[turn] - seenOwn[turn]);
    if (book) fresh += Math.max(0, shared[turn] - seenBook[turn]);
    for (let i = 0; i < fresh && queue.length < MAX_QUEUE; i++) queue.push(turn);
  }

  const next: RuntimeState = { ...state, ticks, connected: !!book, configMode: s.mode, override, auto, queue, seenOwn: seenOf(own) };
  // A trigger with no book to send to is dropped, not saved up.
  if (!route || !edge || !book) return { newState: { ...next, queue: [], posted: false, nextAuto: undefined }, actions: [] };
  next.seenBook = { id: book.id, ...seenOf(shared) };

  // Collect what the book has paid back.
  const previous = state.collected as { bookId: string; cash: number; shares: number } | undefined;
  const sameBook = previous?.bookId === book.id;
  const collected = sameBook ? previous : { bookId: book.id, cash: 0, shares: 0 };
  const owed = m?.ledger[node.id] ?? { cash: 0, shares: 0 };
  account.cash += owed.cash - collected.cash;
  account.shares += owed.shares - collected.shares;
  next.collected = { bookId: book.id, cash: owed.cash, shares: owed.shares };

  // Orders still travelling. Nothing sent along an old path is still coming.
  const arrived = m?.received?.[node.id] ?? 0;
  const samePath = state.edgeId === route.key;
  const sent = samePath ? num(state.sent, 0) : arrived;
  const pending = samePath ? pendingOf(state).filter((p) => p.n > arrived) : [];
  const posted = sameBook && state.posted === true;
  const autoDue = auto ? num(state.nextAuto, ticks) : undefined;
  Object.assign(next, { edgeId: route.key, sent, pending, posted, nextAuto: autoDue });

  if (ctx && (lendersOf(state).length > 0 || state.liquidation)) {
    const now: RuntimeState = { ...next, ...account };
    let liq = state.liquidation as Liquidation | undefined;
    if (!liq) {
      const view = marginView(node, now, m, ctx.getNode, ctx.getNodeState);
      if (view.called && view.liqPrice !== undefined) liq = { stage: 'selling', price: m!.last, trigger: view.liqPrice, repaid: 0, shortfall: 0 };
    }
    if (liq) {
      liq = { ...liq };
      const actions: Action[] = [];
      const resting = !!m && [...m.bids, ...m.asks].some((o) => o.owner === node.id);
      Object.assign(next, { queue: [], posted: true, nextAuto: undefined, action: 'liquidate' });
      if (liq.stage !== 'closed' && (account.shares > 0 || resting || pending.length > 0)) {
        liq.stage = 'selling';
        const onTheWay = liq.ticket !== undefined && liq.ticket > arrived;
        const room = !ctx.edgeHasRoom || ctx.edgeHasRoom(edge.id, 'order-liquidate');
        if (!onTheWay && room && (account.shares > 0 || resting)) {
          const ticket: Pending = { n: sent + 1, cash: 0, shares: account.shares, bids: 0, asks: 0 };
          const legs: OrderLeg[] = account.shares > 0 ? [{ side: 'sell', qty: account.shares, limit: 0 }] : [];
          actions.push({ type: 'send', edgeId: edge.id, item: { id: makeItemId(), type: 'order-liquidate', order: { agentId: node.id, legs, ttl: 0, liquidate: true } } });
          account.shares = 0;
          liq.ticket = ticket.n;
          Object.assign(next, { sent: ticket.n, pending: [...pending, ticket] });
        }
      } else if (liq.stage !== 'closed') {
        // Sold out: hand the cash back to each lender, one repayment at a time.
        liq.stage = 'repaying';
        const repaying = { ...(state.repaying as Record<string, Repaying> | undefined) };
        let waiting = false;
        let owedLeft = 0;
        for (const id of lendersOf(state)) {
          const lender = ctx.getNode(id);
          if (lender?.kind !== 'debt') continue;
          const lenderState = ctx.getNodeState(id) ?? {};
          const owed = debtOwed(lenderState);
          if (repaymentInFlight(node.id, state, id, lenderState)) {
            waiting = true;
            continue;
          }
          owedLeft += owed;
          const amount = Math.min(account.cash, owed);
          if (amount <= 0) continue;
          const forward = outputEdges.find((e) => e.active && e.edgeKind !== 'signal' && e.target === id);
          const backward = forward ? undefined : ctx.getInputEdges?.(node.id).find((e) => e.active && e.edgeKind !== 'signal' && e.source === id);
          const lane = forward ?? backward;
          if (!lane) continue;
          waiting = true;
          if (forward && ctx.edgeHasRoom && !ctx.edgeHasRoom(forward.id, 'money')) continue;
          const label = lender.config.currencyLabel;
          const item: Item = { id: makeItemId(), type: typeof lender.config.itemType === 'string' ? lender.config.itemType : 'money', value: amount, repayFrom: node.id };
          if (label === 'peso' || label === 'dollar') item.currency = label;
          actions.push({ type: forward ? 'send' : 'sendBack', edgeId: lane.id, item });
          account.cash -= amount;
          liq.repaid += amount;
          const done = (lenderState.repayments as Record<string, number> | undefined)?.[node.id] ?? 0;
          repaying[id] = { n: done + 1, amount };
        }
        next.repaying = repaying;
        if (!waiting) Object.assign(liq, { stage: 'closed', shortfall: owedLeft });
      }
      next.liquidation = liq;
      return { newState: { ...next, ...account }, actions };
    }
  }

  // The first thing an Agent sends is its resting positions; turns follow.
  const autoTurns = num(state.autoTurns, 0);
  const due = autoDue !== undefined && ticks >= autoDue - 1e-6 && (s.maxTurns === 0 || autoTurns < s.maxTurns);
  const turn: AgentTurn | undefined = !posted ? undefined : (queue[0] ?? (due ? 'step' : undefined));
  if (posted && !turn) return { newState: { ...next, ...held() }, actions: [] };
  const fromQueue = turn !== undefined && queue.length > 0;

  const quote = quoteOf(book, bookState);
  const turns = num(state.turns, 0) + (turn ? 1 : 0);
  const side = turn === 'step' ? decideSide(s, quote, node.id, turns) : turn;
  const free = { ...account };
  const legs: OrderLeg[] = [];
  const take = side ? takeLeg(s, free, quote, node.id, side) : undefined;
  if (take) {
    legs.push(take);
    spend(free, take);
  }
  const coming = { bids: pending.reduce((sum, p) => sum + p.bids, 0), asks: pending.reduce((sum, p) => sum + p.asks, 0) };
  for (const leg of restLegs(s, free, quote, node.id, coming)) {
    legs.push(leg);
    spend(free, leg);
  }

  const type = take ? `order-${take.block ? 'block-' : ''}${take.side}` : 'order-post';
  // Path full: keep the turn and try again next tick.
  if (legs.length > 0 && ctx?.edgeHasRoom && !ctx.edgeHasRoom(edge.id, type)) return { newState: { ...next, ...held() }, actions: [] };

  const action: AgentAction = take ? take.side : legs.length > 0 && (!turn || s.behavior === 'maker') ? 'post' : 'wait';
  Object.assign(next, {
    posted: true,
    turns,
    queue: fromQueue ? queue.slice(1) : queue,
    // A manual trigger doesn't push back the automatic rhythm.
    nextAuto: !auto ? undefined : fromQueue ? autoDue : !turn && s.startAfter > ticks ? s.startAfter : ticks + s.periodTicks,
    ...(turn && !fromQueue ? { autoTurns: autoTurns + 1 } : {}),
    ...(turn || legs.length > 0 ? { action } : {}),
  });
  if (legs.length === 0) return { newState: { ...next, ...held() }, actions: [] };

  const units = (wanted: Side): number => legs.reduce((sum, l) => sum + (l.post && l.side === wanted ? l.qty : 0), 0);
  const ticket: Pending = { n: sent + 1, cash: account.cash - free.cash, shares: account.shares - free.shares, bids: units('buy'), asks: units('sell') };
  account.cash = free.cash;
  account.shares = free.shares;
  const item: Item = { id: makeItemId(), type, order: { agentId: node.id, legs, ttl: Math.max(24, s.periodTicks * 4) } };
  Object.assign(next, { sent: ticket.n, pending: [...pending, ticket] });
  return { newState: { ...next, ...held() }, actions: [{ type: 'send', edgeId: edge.id, item }] };
};

export const agentBehavior: NodeBehavior = { onItemArrival, onTick };
