/**
 * Decides which clip an animated node icon plays (Falcon, 2026-11-15:
 * "trigger only logic and continuous animation logic"). Purely a skin-
 * side observer: it WATCHES a node's runtime state each frame and never
 * writes to it. No per-node-kind code -- "working" means the node's own
 * counters/queues changed recently, "blocked" means it is holding items
 * it could not hand on.
 */

import type { IconAnimContext, IconClip } from './animatedIcons';

/** How long after the last visible change a node still counts as busy. */
export const WORKING_WINDOW_MS = 900;

/** State keys that tick continuously and would make every node look
 * permanently busy (cooldown timers, clock readings). */
const IGNORED_KEY = /cooldown|remaining|elapsed|time|^value$|^t$/i;

/** Cheap fingerprint of the parts of a node's state that mean "something
 * happened": scalar counters and the length of any queue/array. */
export function activitySignature(state: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const key of Object.keys(state).sort()) {
    if (IGNORED_KEY.test(key)) continue;
    const v = state[key];
    if (typeof v === 'number' || typeof v === 'boolean') parts.push(`${key}:${v}`);
    else if (Array.isArray(v)) parts.push(`${key}#${v.length}`);
  }
  return parts.join('|');
}

export function isBlocked(state: Record<string, unknown>): boolean {
  const stuck = state.stuckReturned;
  const returned = state.returned;
  return (Array.isArray(stuck) && stuck.length > 0) || (Array.isArray(returned) && returned.length > 0);
}

interface Track {
  signature: string;
  lastChangeMs: number;
  lastSeenMs: number;
  phaseMs: number;
}

export class NodeIconAnimator {
  private tracks = new Map<string, Track>();

  /** Call once per node per frame with the sim-driven clock
   * (`elapsedMs`, which freezes while the sim is paused). */
  triggered(nodeId: string, state: Record<string, unknown>, nowMs: number): IconAnimContext {
    const signature = activitySignature(state);
    let t = this.tracks.get(nodeId);
    if (!t) {
      // First sight: treat as idle, not as a burst of activity.
      t = { signature, lastChangeMs: -Infinity, lastSeenMs: nowMs, phaseMs: 0 };
      this.tracks.set(nodeId, t);
    }
    // Clock went backwards (sim reset): start over.
    if (nowMs < t.lastSeenMs) {
      t.lastChangeMs = -Infinity;
      t.phaseMs = 0;
      t.signature = signature;
    }
    const dt = Math.max(0, nowMs - t.lastSeenMs);
    t.lastSeenMs = nowMs;
    if (signature !== t.signature) {
      t.signature = signature;
      t.lastChangeMs = nowMs;
    }
    let clip: IconClip = 'idle';
    if (isBlocked(state)) clip = 'blocked';
    else if (nowMs - t.lastChangeMs <= WORKING_WINDOW_MS) clip = 'working';
    // The machine only advances while it is actually running; blocked
    // and idle hold the current pose.
    if (clip === 'working') t.phaseMs += dt;
    return { timeMs: nowMs, phaseMs: t.phaseMs, clip };
  }

  /** Continuous mode: always playing, regardless of any logic. */
  continuous(nowMs: number): IconAnimContext {
    return { timeMs: nowMs, phaseMs: nowMs, clip: 'working' };
  }

  forget(nodeId: string): void {
    this.tracks.delete(nodeId);
  }

  clear(): void {
    this.tracks.clear();
  }
}
