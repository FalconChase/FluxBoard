import type { RuntimeState } from '../NodeRuntimeState';
import type { NodeDef } from '../types';
import { RESTING_TTL, SHOCK_OWNER, SIM_OWNER, applyShock, blockTrade, bookPace, cancelOrders, cloneMarket, createMarket, forceSell, marketSettings, submitOrder, tickMarket, type Market } from '../market';
import type { NodeBehavior, OnItemArrival, PerTickHook } from './contract';

/**
 * Order Book & Chart: keeps the book and price history (market.ts) in
 * `state.market`. Its traders are Market Agents, wired in directly or
 * through a Trading Desk; their orders are matched or left resting. Boards
 * saved before that rule may still wire other things in:
 *  - money: a demand shock, bought at market for what it's worth;
 *  - any other object: a supply shock, `config.itemUnits` sold at market.
 * A signal wire (from a Command) fires a shock of `config.shockUnits` on
 * each rising edge or pulse, `config.signalShock` 'demand' | 'supply'; its
 * other verbs are relayed to every wired Agent (they read `state.command`).
 * The built-in simulator (`config.simulator`, off by default) trades on its
 * own, so the chart can also move with nothing wired to it.
 *
 * Teaching pace (bookPace): below 1x the market clock only advances on a
 * share of the sim ticks, which slows the simulator, order expiry and the
 * candles; its Agents slow their automatic turns to match. Orders that
 * arrive are still matched at once.
 */

function number(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

export const shockUnits = (config: Record<string, unknown>): number => Math.max(0, Math.round(number(config.shockUnits, 200)));
export const itemShockUnits = (config: Record<string, unknown>): number => Math.max(0, Math.round(number(config.itemUnits, 50)));

/** The node's market, as a copy that may be changed. */
function market(node: NodeDef, state: RuntimeState): Market {
  const current = state.market as Market | undefined;
  return current ? cloneMarket(current) : createMarket(marketSettings(node.config), node.id);
}

const onItemArrival: OnItemArrival = (item, node, state) => {
  const m = market(node, state);
  if (item.order) {
    const { agentId, legs, ttl, liquidate } = item.order;
    m.received[agentId] = (m.received[agentId] ?? 0) + 1;
    if (liquidate) forceSell(m, agentId, legs.reduce((sum, l) => sum + (l.side === 'sell' ? l.qty : 0), 0));
    else for (const leg of legs) {
      if (leg.block) blockTrade(m, agentId, leg.side, leg.qty, leg.limit);
      else submitOrder(m, { owner: agentId, side: leg.side, qty: leg.qty, limit: leg.limit, post: leg.post, ttl: leg.post ? RESTING_TTL : ttl });
    }
  } else if (typeof item.value === 'number') {
    applyShock(m, 'buy', item.value > 0 ? Math.max(1, Math.floor(item.value / m.last)) : 0);
  } else {
    applyShock(m, 'sell', itemShockUnits(node.config));
  }
  return { newState: { ...state, market: m }, actions: [{ type: 'consume', item }] };
};

const onTick: PerTickHook = (node, state, _outputEdges, _dt, _makeItemId, ctx) => {
  const m = market(node, state);
  // A deleted Agent takes its resting orders with it.
  if (ctx) {
    for (const owner of new Set([...m.bids, ...m.asks].map((o) => o.owner))) {
      if (owner !== SIM_OWNER && owner !== SHOCK_OWNER && !ctx.getNode(owner)) cancelOrders(m, owner);
    }
  }
  const open = state.open === true;
  const pulses = number(state.pulseSeq, 0);
  let fired = Math.max(0, pulses - number(state.shockPulseSeq, 0));
  if (open && state.shockOpen !== true) fired += 1;
  const side = node.config.signalShock === 'supply' ? 'sell' : 'buy';
  for (let i = 0; i < fired; i++) applyShock(m, side, shockUnits(node.config));
  let clock = number(state.paceClock, 0) + bookPace(node.config, state);
  // A rounding hair short of a whole tick still counts.
  for (; clock >= 1 - 1e-9; clock -= 1) tickMarket(m, marketSettings(node.config));
  return {
    newState: {
      ...state,
      market: m,
      shockOpen: open,
      shockPulseSeq: pulses,
      paceClock: Math.max(0, clock),
      /** Sim ticks it has run, however slowly the market clock goes. */
      age: number(state.age, 0) + 1,
      /** Units traded since the last tick, for a Sensor to watch. */
      traded: m.volume - number(state.seenVolume, 0),
      seenVolume: m.volume,
    },
    actions: [],
  };
};

export const orderBookBehavior: NodeBehavior = { onItemArrival, onTick };
