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
