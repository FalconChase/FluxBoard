import type { NodeDef, NodeKind } from '../core/types';
import { isAnimatedIcon, setIconAnimContext, resetIconAnimContext, type IconAnimContext } from './animatedIcons';
import type { RuntimeState } from '../core/NodeRuntimeState';
import type { Point } from '../floor/bezier';
import { octagonVertices, traceClosedPath, octagonPortAnchor, OCTAGON_PORT_COUNT } from './octagon';
import { nodeIcons } from './nodeIcons';
import { roundRectPath, darkenHex } from './canvasUtil';
import { annotationIcons, ANNOTATION_ICON_COLOR, ANNOTATION_DEFAULT_FONT_FAMILY } from './annotationIcons';
import { NODE_ICON_DEFAULT_SIZE, type NodeIconSkin } from './SkinConfig';
import { defaultNodeGlyph } from './nodeGlyphs';
import { formatPeso, currencySymbol } from '../core/money';
import { numberInText, numberStyleOf, type NumberDrawContext } from './numberAnimator';

/**
 * Per-node-kind visual defaults (design doc §4.5, §2 property table:
 * node icon/badge/z-order are Skin-owned — a cosmetic view of Logic
 * state, never a second source of truth for it).
 */
interface NodeSkinDefaults {
  fill: string;
  stroke: string;
  icon: (ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) => void;
}

export const nodeSkinDefaults: Record<NodeKind, NodeSkinDefaults> = {
  source: { fill: '#3d7fff', stroke: '#2a5fd0', icon: nodeIcons.source },
  sink: { fill: '#ff5d5d', stroke: '#d8393f', icon: nodeIcons.sink },
  distributor: { fill: '#f2a93c', stroke: '#c9821e', icon: nodeIcons.distributor },
  merger: { fill: '#c026d3', stroke: '#9d1ba9', icon: nodeIcons.merger },
  sorter: { fill: '#8a5cf6', stroke: '#6a3fd1', icon: nodeIcons.sorter },
  mixer: { fill: '#17b3a3', stroke: '#128f83', icon: nodeIcons.mixer },
  buffer: { fill: '#6b7280', stroke: '#4b5158', icon: nodeIcons.buffer },
  // Trigger system (design doc §4.8, 2026-09-09): a valve-amber Gate
  // and a signal-blue Sensor, both distinct from every color above.
  gate: { fill: '#eab308', stroke: '#a16207', icon: nodeIcons.gate },
  sensor: { fill: '#0ea5e9', stroke: '#0369a1', icon: nodeIcons.sensor },
  // Counter (2026-09-10) — tally green, distinct from every kind above
  // (and readable next to sensor-blue/gate-amber on a graph that wires
  // all three together).
  counter: { fill: '#22c55e', stroke: '#15803d', icon: nodeIcons.counter },
  // Command (2026-09-10 follow-up) — indigo/violet, distinct from
  // every kind above including sensor-blue/gate-amber/counter-green,
  // the three kinds it most often sits between on a graph.
  command: { fill: '#6366f1', stroke: '#4338ca', icon: nodeIcons.command },
  // Transform (2026-09-10, "now i want to introduce the transform
  // node") — rose pink, distinct from every kind above.
  transform: { fill: '#ec4899', stroke: '#be185d', icon: nodeIcons.transform },
  // Time (design doc trigger-system finalization, 2026-09-11) — lime
  // green, the one genuinely free gap on the hue wheel between gate's
  // amber and counter's green, so it never gets mistaken for either
  // of the two kinds it most often sits near (Command mediates both
  // Gate and Time, and a Sensor can watch either).
  time: { fill: '#84cc16', stroke: '#4d7c0f', icon: nodeIcons.time },
  // Operation (build prompt "Operation Node," 2026-09-17) — a
  // copper/ledger brown, thematically fitting the net-cash worked
  // example (build prompt's own "Suggested First Use Case") without
  // colliding with gate's amber, distributor's orange, or any other
  // hue already on the wheel.
  operation: { fill: '#b45309', stroke: '#7c2d12', icon: nodeIcons.operation },
  // Salary (Economics, 2026-10-24) — money green-teal, distinct from
  // counter's green and time's lime.
  salary: { fill: '#0d9488', stroke: '#0f766e', icon: nodeIcons.salary },
  // Allocator (Economics, 2026-10-24) — deeper teal sibling of Salary.
  allocator: { fill: '#0891b2', stroke: '#0e7490', icon: nodeIcons.allocator },
  // Account (Economics, 2026-10-24) — deep emerald vault.
  account: { fill: '#047857', stroke: '#064e3b', icon: nodeIcons.account },
  yield: { fill: '#b45309', stroke: '#78350f', icon: nodeIcons.yield },
  price: { fill: '#7c3aed', stroke: '#4c1d95', icon: nodeIcons.price },
  deductive: { fill: '#0369a1', stroke: '#0c4a6e', icon: nodeIcons.deductive },
  // Debt (Economics, 2026-10-28) -- red: money owed.
  debt: { fill: '#b91c1c', stroke: '#7f1d1d', icon: nodeIcons.debt },
  // Market: a trader navy and the exchange's near-black.
  agent: { fill: '#1d4ed8', stroke: '#172554', icon: nodeIcons.agent },
  desk: { fill: '#334155', stroke: '#94a3b8', icon: nodeIcons.desk },
  orderbook: { fill: '#0f172a', stroke: '#64748b', icon: nodeIcons.orderbook },
  progress: { fill: '#115e59', stroke: '#5eead4', icon: nodeIcons.progress },
  fx: { fill: '#9d174d', stroke: '#500724', icon: nodeIcons.fx },
  station: { fill: '#a21caf', stroke: '#701a75', icon: nodeIcons.station },
  tank: { fill: '#0f766e', stroke: '#115e59', icon: nodeIcons.buffer },
  collector: { fill: '#134e4a', stroke: '#5eead4', icon: nodeIcons.progress },
};

const KIND_LABELS: Partial<Record<NodeKind, string>> = { orderbook: 'order book', progress: 'progress graph', desk: 'trading desk', fx: 'currency exchange', station: 'chamber node', collector: 'collector' };

/** A kind's name as the editor shows it. */
export const nodeKindLabel = (kind: NodeKind): string => KIND_LABELS[kind] ?? kind;

/**
 * A badge only makes sense on a node that actually HOLDS something —
 * a running lifetime tally on a pure pass-through node just grows
 * forever and doesn't describe its current state (Falcon, 2026-09-03:
 * source is unbounded by default so there's nothing worth counting
 * unless a future spawn limit is configured; sinks purely absorb/
 * destroy items, nothing to show; distributor/sorter/mixer route
 * items through in the same tick, they don't store anything either).
 * Buffer is the one kind that's genuinely a "silo" — it queues items
 * — so it shows its LIVE queue length (current holdings), not a
 * lifetime counter.
 *
 * Counter (2026-09-10) is the one deliberate exception to "no lifetime
 * tally" above: for THIS kind a running lifetime count is the entire
 * point (Falcon: "it only counts what pass to it"), not a side effect
 * to hide — so its badge shows `state.count` directly, same live-
 * runtime-state mechanism as Buffer's, just a growing tally instead of
 * a current-holdings snapshot. It's also the only UI surface this
 * count gets — see counter.ts's own doc comment — reset via
 * PropertiesPanel's "Reset count" button (counter.ts's onTick).
 *
 * source.spawnedCount/sink.consumedCount/distributor+sorter.
 * routedCount/mixer.producedCount still exist in RuntimeState (tests
 * rely on them, and they're cheap to keep tracking for later use) —
 * this function just doesn't surface most of them as a badge.
 *
 * source (2026-09-10 follow-up — Falcon: "i want the source node to
 * have a set or limited spawn feature like a switch"): the one other
 * deliberate exception, alongside Counter, and only once that switch
 * (config.spawnLimitEnabled) is actually on — an unlimited Source (the
 * default, and every graph saved before this feature existed) shows no
 * badge at all, same as before. Once limited, this is a countdown of
 * spawns REMAINING (`config.spawnLimit` minus `state.spawnedCount`,
 * floored at 0), not a growing tally — Falcon, same session: "i want it
 * to show like countdown of or diminishing" (an earlier "count/limit"
 * string form, e.g. "5/10", read as ascending and didn't land). Reaches
 * 0 exactly when SimEngine.sourceCanSpawnThisTick stops it for good.
 *
 * Returns undefined when the kind (or an unlimited Source) has nothing
 * to show, so the caller skips drawing a badge entirely. Takes the
 * full NodeDef, not just its kind, because the Source case needs to
 * read `node.config` — Buffer/Counter still only ever look at `state`. */
export function getBadgeCount(node: NodeDef, state: RuntimeState): number | string | undefined {
  // hideBadge (Falcon, 2026-09-18: "an option to hide the digit
  // display to be hidden but unhidden by default") — an explicit,
  // per-node opt-in only offered on the panel for the kinds that
  // actually show one of these live-state badges (Buffer/Silo,
  // Counter, Operation; see BufferFields/CounterFields/
  // OperationFields in PropertiesPanel.tsx). Unset/false is the
  // pre-existing default behavior (badge shown) — same "undefined
  // means old behavior" convention every other config flag in this
  // file already follows — so every graph saved before this feature
  // existed keeps showing its badge exactly as before.
  if (node.config.hideBadge === true) {
    return undefined;
  }
  if (node.kind === 'buffer') {
    const queue = state.queue;
    if (!Array.isArray(queue)) return undefined;
    // Valued items (Economics, 2026-10-24): when anything held carries
    // a value, show the TOTAL held, labeled per this node's own
    // currencyLabel (none = numbers only); otherwise the item count.
    if (queue.some((q) => typeof (q as { value?: unknown })?.value === 'number')) {
      const total = queue.reduce((sum: number, q) => sum + (typeof (q as { value?: unknown })?.value === 'number' ? ((q as { value: number }).value) : 0), 0);
      return formatPeso(total, currencySymbol(node.config.currencyLabel));
    }
    return queue.length;
  }
  if (node.kind === 'counter') {
    const count = state.count;
    return typeof count === 'number' ? count : 0;
  }
  if (node.kind === 'source' && node.config.spawnLimitEnabled === true) {
    const spawnedCount = typeof state.spawnedCount === 'number' ? state.spawnedCount : 0;
    const limit = typeof node.config.spawnLimit === 'number' ? node.config.spawnLimit : 0;
    return Math.max(0, limit - spawnedCount);
  }
  // Time (design doc trigger-system finalization, 2026-09-11) — a 3rd
  // deliberate exception alongside Counter/limited-Source: its live
  // clock reading (`state.value`, time.ts's onTick) IS the point of
  // watching this node at all, same "this badge is its only UI
  // surface" reasoning Counter's tally already has. One decimal place
  // (unlike Counter's bare integer tally) since this is a continuous
  // real-world-seconds read, not a discrete arrival count.
  if (node.kind === 'time') {
    const value = typeof state.value === 'number' ? state.value : 0;
    return value.toFixed(1);
  }
  // Operation (build prompt "Operation Node," 2026-09-17) — the live
  // computed result IS the point of the node (build prompt's own
  // Acceptance Criteria 1/3: "a live output value ... Output updates
  // in real time"), same "this badge is its only UI surface"
  // reasoning Counter/Time already have. Format is purely cosmetic
  // (build prompt Acceptance Criteria 4: "changes only the rendered
  // format, not the underlying value") — see formatOperationValue.
  // Salary (2026-10-24): countdown to the next payday, in in-app days
  // ("0d" while a payday is waiting to be released).
  if (node.kind === 'salary') {
    if (node.config.showCountdown === false) return undefined;
    const pending = typeof state.pending === 'number' ? state.pending : 0;
    const day = typeof state.day === 'number' ? state.day : 0;
    const nextDay = typeof state.nextDay === 'number' ? state.nextDay : 0;
    return pending > 0 || nextDay <= 0 ? '0d' : `${Math.max(0, nextDay - day)}d`;
  }
  // Account (2026-10-24): current balance, labeled per this node's
  // own currencyLabel (none = numbers only).
  if (node.kind === 'account' || node.kind === 'yield') {
    // Obligations revealed: the balance is drawn under the node instead
    // (FluxCanvas), so the corner badge steps aside.
    if (node.kind === 'account' && node.config.showObligations === true) return undefined;
    const balance = typeof state.balance === 'number' ? state.balance : 0;
    return formatPeso(balance, currencySymbol(node.config.currencyLabel));
  }
  // Chamber node: the money it holds.
  if (node.kind === 'station') {
    const held = state.balance;
    const money = state.money as { currency?: unknown } | undefined;
    return formatPeso(typeof held === 'number' ? held : 0, currencySymbol(money?.currency));
  }
  // Debt (2026-10-28): what is still owed (principal + unpaid interest),
  // with a warning mark while behind on the schedule.
  if (node.kind === 'debt') {
    const owed = (typeof state.principal === 'number' ? state.principal : 0) + (typeof state.interest === 'number' ? state.interest : 0);
    const overdue = (typeof state.dueTotal === 'number' ? state.dueTotal : 0) - (typeof state.paidTotal === 'number' ? state.paidTotal : 0) > 0;
    return `${overdue ? '\u26A0 ' : ''}${formatPeso(owed, currencySymbol(node.config.currencyLabel))}`;
  }
  if (node.kind === 'operation') {
    const result = typeof state.result === 'number' ? state.result : 0;
    return formatOperationValue(result, node.config);
  }
  return undefined;
}

/** What a node's badge says, as text plus the number inside it, ignoring
 * "hide the digit display" -- for a caption bound to a node (annotation
 * `bindNodeId`). Undefined when the node has no live number. */
export function readoutOf(node: NodeDef, state: RuntimeState): { text: string; value: number } | undefined {
  const shown = getBadgeCount({ ...node, config: { ...node.config, hideBadge: false } }, state);
  if (shown === undefined) return undefined;
  const text = String(shown);
  const value = typeof shown === 'number' ? shown : numberInText(text)?.value;
  return value === undefined ? undefined : { text, value };
}

/** Operation node display formatting (build prompt "Display
 * Properties" — "Format: General Number | Currency ... a property on
 * the node, not a separate node type"). General Number rounds to 2
 * decimal places and drops a trailing ".00" so an ordinary integer
 * Counter-derived net (the common case) reads as a plain integer, not
 * "12.00". Currency (build prompt: "2 decimal places, project's
 * default currency symbol/locale — extend later with abbreviated
 * formatting ... not required for v1") always keeps both decimals and
 * prefixes `config.currencySymbol` (defaults to $, matching this
 * project's own locale) with the minus sign placed before the symbol
 * for a negative value (build prompt's own overdraft/debt case,
 * Acceptance Criteria 5 — "displays a negative value correctly, no
 * floor at zero"). No thousands-grouping or abbreviated notation yet
 * — explicitly deferred by the build prompt itself. */
export function formatOperationValue(value: number, config: Record<string, unknown>): string {
  const format = config.format === 'currency' ? 'currency' : 'number';
  const symbol = typeof config.currencySymbol === 'string' && config.currencySymbol.length > 0 ? config.currencySymbol : '$';
  const negative = value < 0;
  const magnitude = Math.abs(value);
  if (format === 'currency') {
    return `${negative ? '-' : ''}${symbol}${magnitude.toFixed(2)}`;
  }
  const rounded = Math.round(magnitude * 100) / 100;
  return `${negative ? '-' : ''}${rounded}`;
}

/** Badge is a pill overlaid ON TOP of the icon — not exclusive with it
 * (design doc §4.5: "under/over layering pattern the path skin stack
 * already uses"). Genuinely unbounded: sized by measured text width,
 * no digit cap, no "999+" truncation. `count` also accepts a pre-
 * formatted string (2026-09-10 follow-up, for Source's "spawned/limit"
 * badge above) — a bare number is still just stringified same as ever. */
function drawBadge(
  ctx: CanvasRenderingContext2D,
  center: Point,
  radius: number,
  count: number | string,
  zoom: number,
  accentColor: string,
  /** Animated numbers (numberAnimator.ts): used when the node has a
   * `numberStyle` or a Timeline cue has popped it; otherwise the badge
   * draws exactly as it always has. */
  numbers?: NumberDrawContext,
  node?: NodeDef,
  state?: RuntimeState,
): void {
  const text = String(count);
  const fontSize = Math.max(8, 10 * zoom);
  const font = `700 ${fontSize}px system-ui, sans-serif`;
  ctx.font = font;
  const textWidth = ctx.measureText(text).width;
  const paddingX = 5 * zoom;
  const height = fontSize + 5 * zoom;
  const width = Math.max(height, textWidth + paddingX * 2);
  const bx = center.x + radius * 0.68;
  const by = center.y - radius * 0.68;

  const style = numberStyleOf(node?.config.numberStyle);
  const cued = typeof state?.cuePopSeq === 'number' && state.cuePopSeq > 0;
  const animated = !!(numbers && node && (style || cued));
  const key = `badge:${node?.id}`;
  let popped = false;
  if (animated) {
    // Sync first so a change this frame starts its pop before it is drawn.
    const value = typeof count === 'number' ? count : (numberInText(text)?.value ?? NaN);
    numbers.animator.syncValue(key, value, numbers.elapsedMs, style);
    numbers.animator.syncCue(key, state, numbers.elapsedMs, style);
    const scale = numbers.animator.popScale(key, numbers.elapsedMs);
    if (scale !== 1) {
      popped = true;
      ctx.save();
      ctx.translate(bx, by);
      ctx.scale(scale, scale);
      ctx.translate(-bx, -by);
    }
  }

  roundRectPath(ctx, bx - width / 2, by - height / 2, width, height, height / 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = Math.max(1, 1.3 * zoom);
  ctx.strokeStyle = accentColor;
  ctx.stroke();

  if (animated) {
    const value = typeof count === 'number' ? count : (numberInText(text)?.value ?? NaN);
    numbers.animator.drawAnimatedNumber(ctx, key, text, value, bx, by + 0.5 * zoom, {
      align: 'center',
      baseline: 'middle',
      font,
      color: '#1c1c1e',
      elapsedMs: numbers.elapsedMs,
      style,
      state,
      applyPop: false,
    });
  } else {
    ctx.fillStyle = '#1c1c1e';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx, by + 0.5 * zoom);
  }
  if (popped) ctx.restore();
}

/**
 * Draws one node: octagon body (design doc §4.1) + faint port-socket
 * hints at the 8 edge midpoints (not interactive until Milestone 5) +
 * icon (skin-under) + counter badge (skin-over) — the same
 * under/over layering the path skin stack uses (§5.2).
 *
 * `center`/`radius` are already in screen space (camera-projected) —
 * this function has no floor-layer knowledge of its own.
 */
/** Selection ring (Milestone 5) — drawn as an extra pass OUTSIDE the
 * node body, purely a UI affordance with no logic/floor meaning of
 * its own. Kept separate from drawNode so the canvas decides whether
 * to call it, rather than baking "am I selected" into the node's own
 * draw call. */
export function drawNodeSelectionRing(
  ctx: CanvasRenderingContext2D,
  center: Point,
  radius: number,
  zoom: number,
): void {
  const verts = octagonVertices(center, radius + 5 * zoom);
  traceClosedPath(ctx, verts);
  ctx.strokeStyle = '#2563eb';
  ctx.lineWidth = Math.max(1.5, 2.5 * zoom);
  ctx.setLineDash([Math.max(3, 4 * zoom), Math.max(2, 3 * zoom)]);
  ctx.stroke();
  ctx.setLineDash([]);
}

/** Lock badge (Milestone 5) — a small padlock glyph on the opposite
 * corner from the counter badge, drawn only when the node is locked.
 * Pure UI affordance, no logic/floor/skin meaning of its own. */
export function drawNodeLockBadge(
  ctx: CanvasRenderingContext2D,
  center: Point,
  radius: number,
  zoom: number,
): void {
  const fontSize = Math.max(9, 11 * zoom);
  const bx = center.x - radius * 0.68;
  const by = center.y + radius * 0.68;

  ctx.beginPath();
  ctx.arc(bx, by, fontSize * 0.62, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#6b6b73';
  ctx.lineWidth = Math.max(1, 1.2 * zoom);
  ctx.stroke();

  ctx.font = `${fontSize}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#3c3c43';
  ctx.fillText('\u{1F512}', bx, by + 0.5 * zoom);
}

/** Falcon, 2026-09-05, reverted the same day: tried per-anchor
 * green/red/grey role coloring on the node's own port dots (out/in/
 * free), then asked to put it back to the plain uniform dot. The
 * live red/green endpoint dots shown WHILE dragging a wire/sketch
 * (FluxCanvas's own ANCHOR_ROLE_COLOR) and the path-to-path visual
 * snap stayed — only this static per-node dot coloring was reverted. */
export function drawNode(
  ctx: CanvasRenderingContext2D,
  node: NodeDef,
  state: RuntimeState,
  center: Point,
  radius: number,
  zoom: number,
  iconOverride?: NodeIconSkin,
  /** Falcon, 2026-09-09 ("to easily identify a deactivated node it
   * will have a dim color"; 2026-09-10, correcting the first attempt —
   * "it seems that the deactivated node was kind of transparent
   * instead of darken only"): a Source sitting at `active === false`
   * (manually off, or auto-paused because its path filled up) draws
   * DARKER, not see-through. The first version used `globalAlpha`,
   * which fades toward whatever's BEHIND the node (the grid showed
   * through) — wrong effect for "dim color". `ctx.filter =
   * 'brightness(...)'` scales each drawn pixel's own RGB down while
   * leaving its alpha alone, so a fully-opaque fill stays fully
   * opaque, just darker — exactly "dim color", not "fade out". Same
   * one-line-wrap shape as before: every per-kind skin (fill/stroke/
   * icon) still renders exactly as-is underneath, just darkened, no
   * second color table to keep in sync with nodeSkinDefaults.
   * FluxCanvas decides WHEN this is true; drawNode only knows how to
   * render it. */
  dimmed?: boolean,
  /** 2026-10-28: stuck-token warning. True when warnings are on (global
   * switch AND this node's own "Show warning"); drawNode then outlines a
   * node holding tokens it could not take in (`state.stuckReturned`)
   * in red, with a count badge. Tokens are held either way. */
  warn?: boolean,
  /** 2026-11-15: animation clock + clip for an animated icon override
   * (animatedIcons.ts). Ignored for ordinary static icons. */
  anim?: IconAnimContext,
  /** Wiring dots are an editing aid; recordings turn them off. */
  showPorts = true,
  /** A reactive character, drawn in place of the glyph or icon. */
  art?: () => void,
  /** Animated badge numbers (numberAnimator.ts). */
  numbers?: NumberDrawContext,
): void {
  const skin = nodeSkinDefaults[node.kind];

  ctx.save();
  if (dimmed) ctx.filter = 'brightness(0.55)';

  const verts = octagonVertices(center, radius);
  traceClosedPath(ctx, verts);
  ctx.fillStyle = skin.fill;
  ctx.fill();
  ctx.strokeStyle = skin.stroke;
  ctx.lineWidth = Math.max(1, 1.5 * zoom);
  ctx.stroke();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
  for (let p = 0; showPorts && p < OCTAGON_PORT_COUNT; p++) {
    const anchor = octagonPortAnchor(center, radius, p);
    ctx.beginPath();
    ctx.arc(anchor.x, anchor.y, Math.max(1, 1.4 * zoom), 0, Math.PI * 2);
    ctx.fill();
  }

  // Falcon, 2026-09-09 ("add icon on the node properties with the
  // same configuration ... attach together the node and the icon"):
  // an opt-in built-in-icon override, drawn ON TOP of the node's own
  // octagon body in place of the kind's plain default glyph -- same
  // Size/Badge/Badge-color shape the annotation Icon panel uses, so
  // there's nothing new to learn. Falls through to the kind default
  // whenever no override is set.
  // How far out the node reaches, for the counts that sit on its rim.
  let outer = radius;
  const auto = defaultNodeGlyph(node);
  if (art) {
    art();
  } else if (!iconOverride) {
    // No glyph chosen: a covering badge in the kind's color rim.
    outer = Math.max(radius, auto.size * zoom * 0.5);
    ctx.beginPath();
    ctx.arc(center.x, center.y, outer, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = skin.fill;
    ctx.lineWidth = Math.max(2, 3.5 * zoom);
    ctx.stroke();
    if (auto.icon) {
      ctx.fillStyle = ANNOTATION_ICON_COLOR[auto.icon];
      ctx.strokeStyle = ANNOTATION_ICON_COLOR[auto.icon];
      annotationIcons[auto.icon](ctx, center.x, center.y, outer * 1.4);
    } else {
      ctx.fillStyle = skin.stroke;
      ctx.strokeStyle = skin.stroke;
      skin.icon(ctx, center.x, center.y, outer * 0.95);
    }
  } else {
    const iconSize = iconOverride.iconSize ?? NODE_ICON_DEFAULT_SIZE;
    const r = iconSize * zoom * 0.5;
    outer = Math.max(radius, r);
    if (iconOverride.badge) {
      const badgeColor = iconOverride.badgeColor ?? '#ffffff';
      ctx.beginPath();
      ctx.arc(center.x, center.y, r, 0, Math.PI * 2);
      ctx.fillStyle = badgeColor;
      ctx.fill();
      ctx.strokeStyle = darkenHex(badgeColor, 0.25);
      ctx.lineWidth = Math.max(1, 1.5 * zoom);
      ctx.stroke();
    }
    ctx.fillStyle = ANNOTATION_ICON_COLOR[iconOverride.icon];
    ctx.strokeStyle = ANNOTATION_ICON_COLOR[iconOverride.icon];
    if (anim && isAnimatedIcon(iconOverride.icon)) setIconAnimContext(anim);
    annotationIcons[iconOverride.icon](ctx, center.x, center.y, r * 1.6);
    resetIconAnimContext();
    if (iconOverride.label) {
      const fontSize = Math.max(4, (iconOverride.fontSize ?? 14) * zoom);
      const weight = iconOverride.bold ? '700' : '600';
      const style = iconOverride.italic ? 'italic ' : '';
      const family = iconOverride.fontFamily ?? ANNOTATION_DEFAULT_FONT_FAMILY;
      ctx.font = `${style}${weight} ${fontSize}px ${family}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const labelY = center.y + Math.max(r, radius) + 4;
      const metrics = ctx.measureText(iconOverride.label);
      const padX = 4;
      const padY = 2;
      const lineH = fontSize + padY * 2;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.fillRect(center.x - metrics.width / 2 - padX, labelY - 1, metrics.width + padX * 2, lineH);
      ctx.fillStyle = iconOverride.color ?? '#1f2430';
      ctx.fillText(iconOverride.label, center.x, labelY);
    }
  }

  const count = getBadgeCount(node, state);
  if (count !== undefined) {
    drawBadge(ctx, center, outer, count, zoom, skin.stroke, numbers, node, state);
  }
  // Two-way paths: items sent back by a refusing node and held here.
  const heldReturned = Array.isArray(state.returned) ? state.returned.length : 0;
  if (heldReturned > 0) {
    const text = `\u21A9${heldReturned}`;
    const fontSize = Math.max(8, 10 * zoom);
    ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
    const w = Math.max(fontSize + 4 * zoom, ctx.measureText(text).width + 10 * zoom);
    const h = fontSize + 5 * zoom;
    const bx = center.x - outer * 0.68;
    const by = center.y + outer * 0.68;
    roundRectPath(ctx, bx - w / 2, by - h / 2, w, h, h / 2);
    ctx.fillStyle = '#dc2626';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx, by + 0.5 * zoom);
  }

  // Safety net: tokens this node refused to take in are parked, never lost.
  const stuck = Array.isArray(state.stuckReturned) ? state.stuckReturned.length : 0;
  if (warn && stuck > 0) {
    traceClosedPath(ctx, octagonVertices(center, outer + 3 * zoom));
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = Math.max(2, 3 * zoom);
    ctx.stroke();
    const text = `\u26A0${stuck}`;
    const fontSize = Math.max(8, 10 * zoom);
    ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
    const w = Math.max(fontSize + 4 * zoom, ctx.measureText(text).width + 10 * zoom);
    const h = fontSize + 5 * zoom;
    const bx = center.x + outer * 0.68;
    const by = center.y + outer * 0.68;
    roundRectPath(ctx, bx - w / 2, by - h / 2, w, h, h / 2);
    ctx.fillStyle = '#dc2626';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx, by + 0.5 * zoom);
  }

  ctx.restore();
}
