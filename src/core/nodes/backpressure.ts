import type { Item, NodeDef, EdgeDef, NodeId } from '../types';
import type { RuntimeState } from '../NodeRuntimeState';
import type { NodeTickContext } from './contract';

/**
 * Shared downstream-capacity check (design doc §5.8, originally
 * 2026-09-09 — Falcon, testing a docked Silo chain: "only the last
 * silo gets filled then the rest never get filled no matter how many
 * items already passed through"; extended 2026-09-10 — Falcon: "the
 * distributor node keeps accepting items even nowhere to be distribute
 * direction for like it simply accepts endlessly").
 *
 * Originally lived only inside buffer.ts's own `tryDrain`, since that
 * was the first place the gap showed up. The SAME gap turned out to
 * exist in every OTHER node kind that forwards an item onto a chosen
 * output edge without first checking whether the edge's TARGET can
 * actually take it — distributor being the next one Falcon actually
 * hit (see distributor.ts), sorter has the identical shape (flagged,
 * not yet fixed — see sorter.ts's own comment). Pulled out to one
 * shared place so every caller agrees on exactly what "the target has
 * no room" means, rather than each node kind re-deriving its own
 * slightly-different definition.
 *
 * Only buffer targets are checked — a buffer/Silo is the one node
 * kind with a checkable "capacity" concept today; every other target
 * kind (sink, mixer, sorter, ...) keeps its original eager behavior
 * unchanged, same as before this was pulled out. Uncapped (`capacity`
 * left as Infinity) never blocks.
 *
 * Gate ALSO calls this now (2026-09-17 bug fix — Falcon: "some sort
 * of bug on the gate node like it acts like a silo that stores item
 * instead of just a gate only"): it used to be listed among the
 * exempt kinds above, but that eager forwarding was exactly what let
 * items silently pile up refused right past a Gate docked onto a full
 * Silo — see gate.ts's own doc comment on the fix.
 */
/**
 * Whether a Gate would accept an arrival right this instant — true
 * when its Command latch is open, its manual toggle is on, or an
 * unconsumed pulse is armed (gate.ts's own doc comment has the full
 * history of each of the three ways in). Pulled out here rather than
 * left inlined only in gate.ts's onItemArrival (2026-09-18 — Falcon,
 * after the 09-17 fix below still didn't clear it up: "seeing the
 * zeroing of the silo means it goes straight inside the gate
 * indefinitely storing the items instead of not storing anything at
 * all") — a Buffer/Silo's own tryDrain needs to ask this exact same
 * question from the OTHER side (see targetBufferIsFull's new 'gate'
 * branch below), so both call sites agree on precisely what "this
 * Gate would refuse right now" means instead of risking two
 * definitions drifting apart.
 */
export function isGateOpenToArrival(node: NodeDef, state: RuntimeState): boolean {
  const latchOpen = state.open === true || node.config.manualOpen === true;
  const pulseSeq = typeof state.pulseSeq === 'number' ? state.pulseSeq : 0;
  const lastConsumedPulseSeq = typeof state.lastConsumedPulseSeq === 'number' ? state.lastConsumedPulseSeq : 0;
  return latchOpen || pulseSeq > lastConsumedPulseSeq;
}

export function targetBufferIsFull(
  edge: { target: string },
  ctx: NodeTickContext | undefined,
  item?: Item,
  visited?: Set<NodeId>,
): boolean {
  const targetNode = ctx?.getNode(edge.target);
  if (!targetNode) return false;
  const targetState = ctx?.getNodeState(edge.target);
  if (targetNode.kind === 'buffer') {
    const targetQueue = (targetState?.queue as Item[] | undefined) ?? [];
    const targetCapacity = typeof targetNode.config.capacity === 'number' ? targetNode.config.capacity : Infinity;
    return targetQueue.length >= targetCapacity;
  }
  // Gate as a target (2026-09-18 bug fix — see isGateOpenToArrival's
  // own doc comment above): the 09-17 fix only ever taught GATE's own
  // forwarding logic to check whether ITS chosen output was a full
  // Buffer. It never taught the REVERSE direction — a Buffer/Silo
  // (buffer.ts's tryDrain) draining INTO a Gate — that the Gate might
  // itself refuse. Gate has no queue at all, so `targetNode.kind !==
  // 'buffer'` used to fall straight through to `return false` (never
  // blocks) for a Gate target, same as it correctly still does for
  // sink/mixer/sorter. That's exactly backwards for a Gate: eager
  // draining into a CLOSED Gate on a dock edge reproduces the
  // identical invisible-loss shape as the original docked-Silo bug —
  // Buffer17's tryDrain would dequeue its head item and fire a
  // 'forward' action trusting the Gate to take it, the closed Gate's
  // own onItemArrival would immediately return `accepted: false`, and
  // that returned refusal has nowhere to go back to: the Buffer
  // already committed the dequeue as part of its own `newState` a
  // step earlier. The item is gone — not stored anywhere, not even
  // inside the Gate (it has no queue to hold it in) — which is why
  // every Silo upstream of a permanently-closed Gate reads a
  // deceptively idle "0" forever instead of visibly backing up.
  //
  // Extended again (2026-09-18, same session — Falcon: "the counter
  // node has the same issue like the gate... I suspect it stores
  // items indefinitely almost the same thing"): being OPEN was never
  // the whole story for a zero-storage node either — a Gate that's
  // open but whose OWN chosen output can't currently accept would
  // still take the item off a dock edge and then immediately refuse
  // it one level down, reproducing the exact same invisible loss one
  // hop later. And Counter has the identical shape as Gate for this
  // purpose — no queue, no open/closed concept, just "forward now or
  // refuse" — so it was falling through to the same wrong `return
  // false` sink/mixer/sorter correctly use, except Counter (unlike
  // those) CAN refuse, via its own targetCannotAcceptForward check.
  // Both cases now recurse one hop via nodeWouldRefuseForward: "is
  // THIS node's own single real output edge currently forwardable,"
  // walking forward through however many docked zero-storage nodes
  // are chained together until it hits a real Buffer (a fact it can
  // check directly) or a real, open-length path (which absorbs the
  // item itself rather than needing a downstream fact at all).
  if (targetNode.kind === 'gate') {
    if (!isGateOpenToArrival(targetNode, targetState ?? {})) return true;
    if (!item) return false;
    return nodeWouldRefuseForward(targetNode, item, ctx, visited ?? new Set());
  }
  if (targetNode.kind === 'counter') {
    if (!item) return false;
    return nodeWouldRefuseForward(targetNode, item, ctx, visited ?? new Set());
  }
  return false;
}

/** Whether `node` (a zero-storage forwarding kind — today Gate or
 * Counter, see targetBufferIsFull above) would currently refuse an
 * item handed to it, by walking forward to its own single real output
 * edge and asking the exact same targetCannotAcceptForward question
 * about THAT edge. `visited` guards against a degenerate all-dock
 * cycle of zero-storage nodes (Gate docked to Counter docked back to
 * the same Gate, say) — a node revisited mid-walk has nowhere real to
 * go, so it's treated as refusing rather than recursing forever. */
function nodeWouldRefuseForward(node: NodeDef, item: Item, ctx: NodeTickContext | undefined, visited: Set<NodeId>): boolean {
  if (visited.has(node.id)) return true;
  visited.add(node.id);
  const outputEdges = ctx?.getOutputEdges?.(node.id) ?? [];
  const target = outputEdges.find((e) => e.active && e.edgeKind !== 'signal');
  if (!target) return true;
  return targetCannotAcceptForward(target, item, ctx, visited);
}

/**
 * The single "should this item be allowed onto `edge` right now"
 * question every forwarding node kind asks (Buffer's own tryDrain,
 * Counter, Distributor, Gate, Transform) — 2026-09-18 generalization,
 * splitting on the edge's OWN kind rather than always querying the
 * ultimate target's stated capacity from all the way back at the
 * forwarding node. Falcon: "it only ever refuses because the
 * downstream target (if docked) has no room and should still
 * continue if the path still has room for item."
 *
 * A `dock` edge has no length of its own to hold anything in transit
 * (§4.9 — an auto-hidden instant edge, item progress crosses 0→1 in a
 * single tick) — no path, no slack, so the only way to know whether
 * forwarding onto it is safe is to ask the actual target directly,
 * right now, before committing: targetBufferIsFull (buffer capacity /
 * Gate open-state), unchanged from before this fix.
 *
 * An ordinary edge has real length, and `enforceItemSpacing` already
 * tracks exactly how many items of what size currently fit on it —
 * the same room-on-the-path question `sourceHasRoomToSpawn` already
 * asks for a Source about to spawn (see SimEngine's
 * `edgeHasRoomForItem`, generalized off that same method). A forwarded
 * item shouldn't be held back any harder than a freshly spawned one:
 * if the path has room, let it on, and let the item's own eventual
 * arrival at the real target (deliverArrivals) do the actual accept/
 * refuse check when it actually gets there — the same "refused item
 * parks visibly at progress 1" mechanic that already correctly
 * describes an ordinary edge (dock edges were always the exception
 * needing special handling, never the rule).
 *
 * `ctx.edgeHasRoom` defaults to "yes" when absent (no `itemSizeOf`
 * wired into SimEngine at all — spacing disabled entirely, every
 * pre-existing test and caller) so this never blocks anything that
 * couldn't already have blocked before spacing existed.
 */
export function targetCannotAcceptForward(
  edge: EdgeDef,
  item: Item,
  ctx: NodeTickContext | undefined,
  visited: Set<NodeId> = new Set(),
): boolean {
  if (edge.edgeKind === 'dock') {
    return targetBufferIsFull(edge, ctx, item, visited);
  }
  return ctx?.edgeHasRoom ? !ctx.edgeHasRoom(edge.id, item.type) : false;
}

