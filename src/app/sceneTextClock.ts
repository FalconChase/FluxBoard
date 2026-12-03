/**
 * Scene Text Clock (Falcon, 2026-11: "scene based triggered text
 * animations"). Records WHICH camera scene is playing and WHEN each one
 * started, on the same wall-clock (performance.now) base FluxCanvas
 * already uses for its own animation clock. A text box assigned to one or
 * more scenes asks `getRun(sceneIds)` where it stands -- not yet entered,
 * entered at T, or entered at T and since exited at T2 -- and
 * textAnimation.ts turns that into alpha/offset/scale/typewriter state.
 *
 * Because FluxCanvas draws it all on the live canvas, both the Animate
 * Scenes preview and the video export (which records that canvas) see
 * exactly the same animation with no extra plumbing.
 *
 * Idle (no playback) => getRun() returns null and text is drawn normally,
 * so boxes stay visible/editable while authoring.
 */
export interface SceneTextRun {
  /** Wall-clock ms the current streak of assigned scenes began; absent = not entered yet. */
  enterMs?: number;
  /** Wall-clock ms the streak ended (a non-assigned scene took over); absent = still active. */
  exitMs?: number;
}

/** After playback ends naturally the last state is held this long, then
 * everything returns to the normal authoring view. */
export const SCENE_TEXT_LINGER_MS = 3000;

export class SceneTextClock {
  /** startMs null = scene started but no frame has drawn yet (latched by beginFrame). */
  private history: { sceneId: string; startMs: number | null }[] = [];
  private running = false;
  private finishedAtMs: number | null = null;

  constructor(private readonly nowFn: () => number = () => performance.now()) {}

  /** Current time on this clock; frozen at the moment playback finished. */
  now(): number {
    this.expireLinger();
    return this.finishedAtMs !== null ? this.finishedAtMs : this.nowFn();
  }

  private expireLinger(): void {
    if (this.finishedAtMs !== null && this.nowFn() - this.finishedAtMs > SCENE_TEXT_LINGER_MS) this.reset();
  }

  /** A camera scene just started playing. */
  startScene(sceneId: string): void {
    if (!this.running) {
      this.history = [];
      this.finishedAtMs = null;
      this.running = true;
    }
    // Latched at the first drawn frame, not here: starting a scene
    // triggers a heavy React re-render, and counting that stall as
    // animation time made text appear to skip its first moments.
    this.history.push({ sceneId, startMs: null });
  }

  /** Call once per drawn frame, before getRun(): pins any just-started
   * scene to this frame's time so every animation begins from its own
   * first visible frame. */
  beginFrame(): void {
    if (!this.running) return;
    let now: number | null = null;
    for (const e of this.history) {
      if (e.startMs === null) {
        now ??= this.nowFn();
        e.startMs = now;
      }
    }
  }

  /** Playback ran out of scenes: hold the final state briefly. */
  finish(): void {
    if (!this.running) return;
    this.beginFrame();
    this.running = false;
    this.finishedAtMs = this.nowFn();
  }

  /** Playback was stopped/reset: back to the plain authoring view. */
  reset(): void {
    this.history = [];
    this.running = false;
    this.finishedAtMs = null;
  }

  isActive(): boolean {
    this.expireLinger();
    return this.running || this.finishedAtMs !== null;
  }

  getRun(sceneIds: readonly string[]): SceneTextRun | null {
    if (!this.isActive()) return null;
    const h = this.history;
    const inSet = (k: number): boolean => {
      const e = h[k];
      return e !== undefined && sceneIds.includes(e.sceneId);
    };
    let i = h.length - 1;
    while (i >= 0 && !inSet(i)) i--;
    if (i < 0) return {};
    let j = i;
    while (j > 0 && inSet(j - 1)) j--;
    const at = (k: number): number => h[k]!.startMs ?? this.nowFn();
    const run: SceneTextRun = { enterMs: at(j) };
    if (i < h.length - 1) run.exitMs = at(i + 1);
    return run;
  }
}
