/**
 * The clock the timeline, camera tweens and render loop read. It is the
 * browser's `performance.now()` -- except during a fast offline video export,
 * when the exporter sets a virtual time and steps it a fixed 1/fps per frame,
 * so a ten-minute video renders as fast as the machine can draw it and every
 * take comes out identical.
 */
let virtualMs: number | null = null;

export function nowMs(): number {
  return virtualMs ?? performance.now();
}

/** Pass a number to freeze time at it; null returns to the real clock. */
export function setVirtualNow(ms: number | null): void {
  virtualMs = ms;
}

export function isVirtualTime(): boolean {
  return virtualMs !== null;
}

/** The frame times of one export take that starts at `startedAtMs`. The sim,
 * the animations and the timeline all work on differences between them, so
 * they sit on a 1/1024 ms grid from a whole millisecond: every difference is
 * then exact, and the same whenever the take started. Plain `start + seconds *
 * 1000` rounds differently from take to take, which moves anything that lands
 * exactly on a frame (a packet reaching its node) by one frame. */
export function takeClock(startedAtMs: number): (timeSec: number) => number {
  const base = Math.floor(startedAtMs);
  return (timeSec) => base + Math.round(timeSec * 1000 * 1024) / 1024;
}
