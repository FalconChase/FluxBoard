import type { Item } from '../types';
import type { NodeBehavior, OnItemArrival } from './contract';
import { targetCannotAcceptForward } from './backpressure';
import { pesoToCentavos } from '../money';

/**
 * Price (Economics, Falcon 2026-10-24: "only the price node converts
 * goods and services to money") — the ONE node that turns an object
 * (Goods, Services or any other item type) into Money.
 *
 *  - An arriving object leaves as a `money` item whose `value`
 *    (integer centavos) is its price. The object itself is consumed
 *    by the conversion; nothing else in the app turns goods into
 *    money, and Account/Yield refuse items that carry no value.
 *  - Transform-style, one rule per node: `config.inputType` (label of
 *    what it expects, never a filter -- like Transform) and
 *    `config.price` in pesos (rounded to 2 decimals). Several
 *    conversions on one graph means several Price nodes. An optional
 *    legacy `config.prices` {type -> pesos} still overrides per type.
 *  - Everything that passes is converted, no exceptions: an unset or
 *    0 price just makes a money item worth 0.
 *  - Money label / "show amount" work like Salary's (token text).
 */
export const MONEY_ITEM_TYPE = 'money';

const onItemArrival: OnItemArrival = (item, node, state, outputEdges, _arrivalEdge, _makeItemId, ctx) => {
  const target = outputEdges.find((e) => e.active && e.edgeKind !== 'signal');
  if (!target) return { newState: state, actions: [], accepted: false };

  const prices = (node.config.prices ?? {}) as Record<string, unknown>;
  const raw =
    typeof prices[item.type] === 'number'
      ? (prices[item.type] as number)
      : typeof node.config.price === 'number'
        ? node.config.price
        : node.config.defaultPrice;
  const cents = pesoToCentavos(typeof raw === 'number' ? raw : 0);
  // EVERYTHING passing through becomes money (a 0 price makes P0).
  const outgoing: Item = { id: item.id, type: MONEY_ITEM_TYPE, value: cents };
  const label = node.config.currencyLabel;
  if (label === 'peso' || label === 'dollar') outgoing.currency = label;
  if (node.config.showTokenValue === false) outgoing.hideValue = true;
  if (targetCannotAcceptForward(target, outgoing, ctx)) return { newState: state, actions: [], accepted: false };

  const pricedCount = typeof state.pricedCount === 'number' ? state.pricedCount : 0;
  return {
    newState: { ...state, pricedCount: pricedCount + 1 },
    actions: [{ type: 'forward', edgeId: target.id, item: outgoing }],
  };
};

export const priceBehavior: NodeBehavior = { onItemArrival };
