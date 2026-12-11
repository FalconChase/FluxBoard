import type { SimEngine, TickArrival } from '../core/SimEngine';
import type { EdgeId, ItemType, Item } from '../core/types';

export interface RenderItem {
  returning?: boolean;
  id: string;
  type: ItemType;
  edgeId: EdgeId;
  /** Interpolated for smooth rendering — not a logic-layer value. */
  progress: number;
  /** Valued-item display data (Economics, 2026-10-24) — passed through
   * unchanged from the item, never interpolated. */
  value?: number;
  currency?: Item['currency'];
  hideValue?: boolean;
}

/** Longest stretch of time a single frame may advance the animation. A
 * stall (hidden window, long save) resumes from where it was instead of
 * leaping forward. */
export const MAX_FRAME_DELTA_MS = 250;

export const ARRIVAL_PULSE_MS = 350;
/** Ticks an item takes to settle when it stops, or to get going again. */
const SETTLE_TICKS = 0.8;

export interface ArrivalPulse {
  nodeId: string;
  type: ItemType;
  /** 0 just arrived .. 1 finished. */
  age: number;
}

interface PendingPulse {
  nodeId: string;
  type: ItemType;
  /** Fraction of the current tick window at which the item lands. */
  at: number;
}

interface ItemSnapshot {
  returning?: boolean;
  edgeId: EdgeId;
  type: ItemType;
  progress: number;
  value?: number;
  currency?: Item['currency'];
  hideValue?: boolean;
}

/**
 * Drives a SimEngine at a fixed logic tick rate, independent of the
 * render frame rate, and interpolates item progress between ticks so
 * motion reads as smooth even though the sim itself only updates a few
 * times a second — the same technique Factorio/Satisfactory use to
 * decouple sim tick rate from 60fps rendering (design doc §5.1).
 *
 * Classic fixed-timestep interpolation: blends between the last two
 * already-simulated states, so render trails real time by up to one
 * tick interval. A freshly-spawned item therefore holds at its spawn
 * position for the rest of the tick it was born in, and interpolates
 * smoothly starting the tick after that.
 */
export class InterpolatedSimDriver {
  private engine: SimEngine;
  private tickIntervalMs: number;
  private accumulatorMs = 0;
  private lastNow: number | null = null;
  private running = true;
  private ticksRun = 0;

  /** Arrivals inside the window now being drawn, by the arriving item and
   * by each new item the arrival produced. */
  private arrivals = new Map<string, TickArrival>();
  private producedBy = new Map<string, TickArrival>();
  private pendingPulses: PendingPulse[] = [];
  private pulses: { nodeId: string; type: ItemType; startTicks: number }[] = [];
  private pendingReceipts: { nodeId: string; at: number }[] = [];

  /** Told each time a node puts a new item onto a path, as it appears. */
  onSend: ((nodeId: string) => void) | null = null;

  /** Told each time a node takes an item in, at the moment the item is drawn
   * landing. Only playing forward reports: a seek or reset stays quiet. */
  onReceive: ((nodeId: string) => void) | null = null;

  /** Whether each item is moving, and since which tick. */
  private motion = new Map<string, { moving: boolean; since: number }>();

  private prevSnapshot = new Map<string, ItemSnapshot>();
  private currSnapshot = new Map<string, ItemSnapshot>();

  constructor(engine: SimEngine, tickIntervalMs: number) {
    this.engine = engine;
    this.tickIntervalMs = tickIntervalMs;
    this.captureInto(this.currSnapshot);
    this.captureInto(this.prevSnapshot);
  }

  /** Stops drawing items a cue has just cleared, between two ticks. */
  dropRemoved(): void {
    const live = new Set(this.engine.getItemsInFlight().map((i) => i.item.id));
    for (const snapshot of [this.prevSnapshot, this.currSnapshot]) {
      for (const id of [...snapshot.keys()]) if (!live.has(id)) snapshot.delete(id);
    }
  }

  /** Forgets the part of a tick already counted, so a take stepped on its
   * own clock starts at the same instant every time. */
  restartClock(): void {
    this.accumulatorMs = 0;
    this.lastNow = null;
  }

  /** Re-reads the engine after its state was replaced (load/reset). */
  resync(): void {
    // What was run to get here is not to be heard now.
    this.engine.drainEvents();
    this.accumulatorMs = 0;
    // Belts and pulses are timed from here, so they match the restarted sim.
    this.ticksRun = this.engine.getTick();
    this.arrivals.clear();
    this.producedBy.clear();
    this.pendingPulses = [];
    this.pendingReceipts = [];
    this.pulses = [];
    this.motion.clear();
    this.captureInto(this.currSnapshot);
    this.captureInto(this.prevSnapshot);
  }

  private captureInto(target: Map<string, ItemSnapshot>): void {
    target.clear();
    for (const inFlight of this.engine.getItemsInFlight()) {
      target.set(inFlight.item.id, {
        edgeId: inFlight.edgeId,
        type: inFlight.item.type,
        progress: inFlight.progress,
        returning: inFlight.returning,
        value: inFlight.item.value,
        currency: inFlight.item.currency,
        hideValue: inFlight.item.hideValue,
      });
    }
  }

  /** Call once per render frame with a monotonically increasing
   * timestamp (e.g. from requestAnimationFrame). Advances the sim by
   * zero or more fixed ticks (dt = 1 "logic second" per tick), each
   * tick's dt scaled so `flowRate` reads as "progress per logic
   * second" regardless of tickIntervalMs.
   *
   * `itemSizeOf` (Falcon, 2026-09-09 — no-overlap spacing): passed
   * straight through to the engine's own tick, unchanged, every fixed
   * tick this call advances. See SimEngine.tick's doc comment. */
  update(nowMs: number, itemSizeOf?: (itemType: string) => number): void {
    if (this.lastNow === null) {
      this.lastNow = nowMs;
      return;
    }
    const deltaMs = Math.min(MAX_FRAME_DELTA_MS, Math.max(0, nowMs - this.lastNow));
    this.lastNow = nowMs;

    // Held (paused): keep the clock moving so a later resume doesn't see
    // one giant deltaMs and burn through a pile of ticks at once, but
    // don't accumulate time or advance the sim — items stay exactly
    // where they are.
    if (!this.running) return;

    // The accumulator holds sim time, which a speed cue runs faster than real.
    let speed = this.engine.getSpeed();
    this.accumulatorMs += deltaMs * speed;

    while (this.accumulatorMs >= this.tickIntervalMs) {
      this.firePulses(1);
      this.captureInto(this.prevSnapshot);
      this.engine.tick(1, itemSizeOf);
      // Read every tick, so the event log never piles up.
      const sent = this.engine.drainEvents().filter((e) => e.kind === 'spawned');
      this.captureInto(this.currSnapshot);
      this.accumulatorMs -= this.tickIntervalMs;
      this.ticksRun += 1;
      this.recordMotion();
      this.recordArrivals();
      for (const id of new Set(sent.map((e) => e.nodeId))) if (id) this.onSend?.(id);
      // What is left of this frame runs at the new speed.
      const next = this.engine.getSpeed();
      this.accumulatorMs *= next / speed;
      speed = next;
    }

    this.firePulses(this.alpha());
    const now = this.getSimTicks();
    this.pulses = this.pulses.filter((p) => (now - p.startTicks) * this.tickIntervalMs < ARRIVAL_PULSE_MS);
  }

  private alpha(): number {
    return Math.max(0, Math.min(1, this.accumulatorMs / this.tickIntervalMs));
  }

  /** Animation time in ticks: the one clock items, belts and pulses share. */
  getSimTicks(): number {
    return this.ticksRun + this.alpha();
  }

  private recordMotion(): void {
    for (const [id, curr] of this.currSnapshot) {
      const prev = this.prevSnapshot.get(id);
      const moving = !prev || prev.edgeId !== curr.edgeId || Math.abs(curr.progress - prev.progress) > 1e-6;
      const was = this.motion.get(id);
      if (was?.moving === moving) continue;
      // First sight of an item is not a change of pace.
      this.motion.set(id, { moving, since: was ? this.ticksRun : -Infinity });
    }
    for (const id of this.motion.keys()) if (!this.currSnapshot.has(id) && !this.prevSnapshot.has(id)) this.motion.delete(id);
  }

  /** 1 while an item travels, 0 while it waits, easing between the two. */
  getWalk(itemId: string): number {
    const state = this.motion.get(itemId);
    if (!state) return 1;
    const t = Math.max(0, Math.min(1, (this.getSimTicks() - state.since) / SETTLE_TICKS));
    return state.moving ? t : 1 - t;
  }

  /** Time as the simulation counts it. Unlike the frame clock it is the same
   * on every run of the same board, and goes back with a reset or seek. */
  getClockMs(): number {
    return (this.engine.getTick() + this.alpha()) * this.tickIntervalMs;
  }

  private recordArrivals(): void {
    this.arrivals.clear();
    this.producedBy.clear();
    for (const arrival of this.engine.getTickArrivals()) {
      this.arrivals.set(arrival.itemId, arrival);
      for (const id of arrival.producedIds) this.producedBy.set(id, arrival);
      const prev = this.prevSnapshot.get(arrival.itemId);
      if (arrival.delivered) this.pendingReceipts.push({ nodeId: arrival.nodeId, at: arrival.at });
      // Pulse only where an item actually leaves the paths.
      if (prev && arrival.delivered && arrival.producedIds.length === 0 && !this.currSnapshot.has(arrival.itemId)) {
        this.pendingPulses.push({ nodeId: arrival.nodeId, type: prev.type, at: arrival.at });
      }
    }
  }

  private firePulses(upTo: number): void {
    this.pendingReceipts = this.pendingReceipts.filter((r) => {
      if (r.at > upTo) return true;
      this.onReceive?.(r.nodeId);
      return false;
    });
    this.pendingPulses = this.pendingPulses.filter((p) => {
      if (p.at > upTo) return true;
      // The window being drawn starts at the last completed tick.
      this.pulses.push({ nodeId: p.nodeId, type: p.type, startTicks: this.ticksRun + p.at });
      return false;
    });
  }

  /** The arrival an item is making in the window now being drawn. */
  getArrival(itemId: string): TickArrival | undefined {
    return this.arrivals.get(itemId);
  }

  getArrivalPulses(): ArrivalPulse[] {
    const now = this.getSimTicks();
    return this.pulses.map((p) => ({
      nodeId: p.nodeId,
      type: p.type,
      age: Math.max(0, Math.min(1, ((now - p.startTicks) * this.tickIntervalMs) / ARRIVAL_PULSE_MS)),
    }));
  }

  /** RUN/HOLD control. Held items stay frozen in place — no lost
   * progress, no jump on resume. */
  pause(): void {
    this.running = false;
  }

  resume(): void {
    this.running = true;
  }

  isRunning(): boolean {
    return this.running;
  }

  /** Items with progress blended between the last two ticks, ready for
   * the floor layer to map onto curve geometry. */
  getRenderItems(): RenderItem[] {
    const alpha = this.alpha();
    const result: RenderItem[] = [];
    const push = (id: string, snap: ItemSnapshot, progress: number): void => {
      result.push({
        id,
        type: snap.type,
        edgeId: snap.edgeId,
        progress,
        value: snap.value,
        currency: snap.currency,
        hideValue: snap.hideValue,
        returning: snap.returning,
      });
    };
    const lerp = (from: number, to: number, t: number): number => from + (to - from) * t;
    /** Motion along a path an item entered partway through the window. */
    const entering = (id: string, curr: ItemSnapshot, enteredAt: number): void => {
      const start = curr.returning ? 1 : 0;
      const t = enteredAt >= 1 ? 1 : (alpha - enteredAt) / (1 - enteredAt);
      push(id, curr, lerp(start, curr.progress, t));
    };

    for (const [id, curr] of this.currSnapshot) {
      const prev = this.prevSnapshot.get(id);
      const arrival = this.arrivals.get(id);
      const parent = this.producedBy.get(id);

      if (prev && arrival && prev.edgeId === arrival.edgeId) {
        if (alpha < arrival.at) {
          // Still covering the rest of the old path.
          push(id, prev, lerp(prev.progress, arrival.end, alpha / arrival.at));
        } else if (arrival.delivered) {
          entering(id, curr, arrival.at);
        } else {
          push(id, curr, curr.progress); // refused: waiting at the end
        }
        continue;
      }
      if (!prev && parent) {
        // A new item made by a node appears only once its cause lands.
        if (alpha >= parent.at) entering(id, curr, parent.at);
        continue;
      }
      // Blend only while the item stays on the SAME path; blending two
      // different paths' progress values draws it sliding backward.
      push(id, curr, prev && prev.edgeId === curr.edgeId ? lerp(prev.progress, curr.progress, alpha) : curr.progress);
    }

    // Items that left the paths this tick still finish their approach.
    for (const [id, prev] of this.prevSnapshot) {
      if (this.currSnapshot.has(id)) continue;
      const arrival = this.arrivals.get(id);
      if (!arrival || prev.edgeId !== arrival.edgeId || alpha >= arrival.at) continue;
      push(id, prev, lerp(prev.progress, arrival.end, alpha / arrival.at));
    }

    return result;
  }

  getEngine(): SimEngine {
    return this.engine;
  }
}
