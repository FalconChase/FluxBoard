import type { Item } from '../types';
import type { NodeBehavior, OnItemArrival, PerTickHook } from './contract';
import { targetCannotAcceptForward } from './backpressure';

/**
 * Buffer/overflow (design doc §4.2) — a capacity-limited queue with
 * continuous opportunistic drain, and an overflow policy for once
 * it's full:
 *  - 'auto' (2026-09-18, new default — Falcon: "i have to manually
 *    switch to overflow or block options... i want [it] to overflow
 *    if there is an overflow and block if both the overflow and the
 *    output port were blocked or full"): try the overflow output edge
 *    if one is wired AND can actually accept the item right now (the
 *    same `targetCannotAcceptForward` check every other forwarding
 *    node kind uses); fall back to `accepted: false` (natural
 *    backpressure) if there's no overflow edge, or the one that's
 *    wired can't currently take it either. This is the default for
 *    any buffer with no explicit `overflowPolicy` set — no more
 *    manually flipping a switch before overflow does anything useful.
 *  - 'divert' (explicit, same underlying logic as 'auto' — kept as
 *    its own selectable value for existing saves and for anyone who
 *    wants to pin it rather than rely on the default): before this
 *    fix, 'divert' blindly forwarded onto the overflow edge with NO
 *    check on whether its target had room — the exact same "eagerly
 *    hands off with no idea if the target can accept" shape as the
 *    docked-Silo-chain/Gate/Counter bugs fixed earlier this session,
 *    just never applied to the overflow path. Now checked exactly
 *    like 'auto'.
 *  - 'block': never attempts the overflow edge even if one is wired —
 *    accepted: false unconditionally once full. The one explicit
 *    opt-OUT, for a Silo where diverting would be wrong even though
 *    an overflow wire happens to exist.
 *
 * Both output lookups below explicitly exclude `edgeKind === 'signal'`
 * (design doc §5.7, 2026-09-09 follow-up, fixed alongside the copper-
 * path wiring rule extending to Buffer/Silo): before that, a Buffer's
 * output edges were ALWAYS real item edges by construction, since
 * nothing could put a signal edge on a Buffer's ports at all — the
 * `sourcePort` match alone was a safe way to pick "the" real output.
 * Now that a Silo can also carry a copper watch-out edge to a Sensor
 * (isCopperCompatible in App.tsx), a real item could otherwise land on
 * that copper edge purely by sourcePort coincidence and get stuck
 * forever (Sensor has no onItemArrival — see portCapacity's sensor
 * cap comment) — the exact same class of routing ambiguity gate.ts's
 * onItemArrival already guards against for its own physical output
 * lookup, applied here for the same reason.
 */
const onItemArrival: OnItemArrival = (item, node, state, outputEdges, _arrivalEdge, _makeItemId, ctx) => {
  const capacity = typeof node.config.capacity === 'number' ? node.config.capacity : Infinity;
  const queue: Item[] = [...((state.queue as Item[] | undefined) ?? [])];

  if (queue.length < capacity) {
    queue.push(item);
    return { newState: { ...state, queue }, actions: [] };
  }

  // 'auto' (undefined/unset — the new default) and 'divert' (explicit)
  // both try the overflow edge, checked; only literal 'block' skips
  // this entirely. See this file's own top doc comment for the full
  // 2026-09-18 history of why the check was added.
  if (node.config.overflowPolicy !== 'block') {
    const overflowPort = typeof node.config.overflowPort === 'number' ? node.config.overflowPort : 1;
    const overflowEdge = outputEdges.find((e) => e.sourcePort === overflowPort && e.active && e.edgeKind !== 'signal');
    if (overflowEdge && !targetCannotAcceptForward(overflowEdge, item, ctx)) {
      return { newState: state, actions: [{ type: 'forward', edgeId: overflowEdge.id, item }] };
    }
  }

  return { newState: state, actions: [], accepted: false };
};

const tryDrain: PerTickHook = (node, state, outputEdges, _dt, _makeItemId, ctx) => {
  const queue: Item[] = [...((state.queue as Item[] | undefined) ?? [])];
  if (queue.length === 0) {
    return { newState: state, actions: [] };
  }

  const outputPort = typeof node.config.outputPort === 'number' ? node.config.outputPort : 0;
  const outEdge = outputEdges.find((e) => e.sourcePort === outputPort && e.active && e.edgeKind !== 'signal');
  if (!outEdge) {
    return { newState: state, actions: [] };
  }

  const head = queue[0]!;
  if (targetCannotAcceptForward(outEdge, head, ctx)) {
    // Hold — same "nowhere to send it, wait" outcome as no active edge
    // at all, just discovered a tick earlier than it otherwise would
    // be (at delivery time). For a dock target this is still the
    // hard "target already at capacity/closed" check (backpressure
    // cascading backward through a docked chain one Silo at a time,
    // visibly, same as a real chain of gravity-fed tanks); for an
    // ordinary edge it's now the softer "is there room on the path
    // itself" question instead (2026-09-18), so a long stretched-out
    // conveyor can hold several drained items in transit even while
    // the eventual target is still full.
    return { newState: state, actions: [] };
  }

  const rest = queue.slice(1);
  return { newState: { ...state, queue: rest }, actions: [{ type: 'forward', edgeId: outEdge.id, item: head }] };
};

export const bufferBehavior: NodeBehavior = { onItemArrival, tryDrain };
