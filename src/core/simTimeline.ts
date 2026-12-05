import type { ScheduledCue } from './cues';
import type { SimEngine, SimSnapshot } from './SimEngine';

/**
 * Puts the sim where it stands a given number of ticks into a take from
 * Day 1, with the cues fired on their own ticks. Snapshots are kept along
 * the way (at the ticks asked for, and wherever it is sent), so going back
 * restores the nearest one and runs only the ticks after it.
 */
export interface SimSeek {
  tick: number;
  schedule: readonly ScheduledCue[];
  /** Ticks worth keeping a snapshot of: regular intervals and cue times. */
  marks: ReadonlySet<number>;
  /** Anything that changes what a run produces; a new key drops the cache. */
  key: string;
  itemSizeOf?: (itemType: string) => number;
}

export class SimTimeline {
  private key: string | null = null;
  private snapshots = new Map<number, SimSnapshot>();
  /** Ticks the latest seek had to run. */
  lastRunTicks = 0;

  /** Leaves the engine with no cue schedule: whoever plays on sets cues. */
  seek(engine: SimEngine, { tick, schedule, marks, key, itemSizeOf }: SimSeek): void {
    if (key !== this.key) this.clear();
    this.key = key;
    let from: SimSnapshot | undefined;
    for (const [at, snapshot] of this.snapshots) if (at <= tick && (!from || at > from.tick)) from = snapshot;
    engine.setCueSchedule(schedule);
    if (from) {
      engine.importState(from);
      engine.skipDueCues();
    } else {
      engine.resetState();
      engine.applyDueCues();
    }
    this.lastRunTicks = tick - engine.getTick();
    while (engine.getTick() < tick) {
      engine.tick(1, itemSizeOf);
      // Cues due now are on the board before the snapshot is taken.
      engine.applyDueCues();
      if (marks.has(engine.getTick()) || engine.getTick() === tick) this.snapshots.set(engine.getTick(), engine.exportState());
    }
    engine.drainEvents();
    engine.setCueSchedule([]);
  }

  clear(): void {
    this.snapshots.clear();
    this.key = null;
  }
}
