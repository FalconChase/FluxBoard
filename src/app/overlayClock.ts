/**
 * Overlay Clock (Falcon, 2026-09-16: "the text like overlays with
 * timeframe"). A small, dedicated timeline used ONLY to gate text/
 * icon annotation visibility by an independent start/end time window
 * -- explicitly NOT Camera Scenes' own playback chain (scene index +
 * per-scene delay, cameraScenes.ts/App.tsx's playSceneAtIndex) and NOT
 * the sim's own tick/InterpolatedSim clock (Falcon: "lets try
 * independent start/end time" -- asked for and confirmed separate
 * from both). Lives in app/ alongside cameraScenes.ts/sketchLayer.ts
 * -- pure UI/view-timeline state, no simulation meaning, same
 * reasoning those give for sitting outside the Logic/Floor/Skin
 * three-layer model (design doc §2).
 *
 * Wall-clock-driven with no internal rAF/interval loop of its own --
 * same convention as FluxCanvas's own `animElapsedMs` (the belt-
 * scroll/circling clock): elapsed time is just `accumulatedMs` plus
 * how long the current play session has been running, computed on
 * demand whenever something asks. FluxCanvas's render loop reads it
 * every frame it already draws (same as it reads annotationLayer/
 * sketchLayer directly, with no dependency-array plumbing needed --
 * see FluxCanvas.tsx's own "stable service object" convention), and
 * the MANAGE tab's scrubber control (Ribbon.tsx's
 * OverlayClockControl) drives its own small rAF loop to keep its
 * readout live while playing -- this class itself never schedules
 * anything.
 */
export class OverlayClock {
  private accumulatedMs = 0;
  private playing = false;
  private playStartWallMs = 0;
  private seek = { version: 0, sec: 0 };

  isPlaying(): boolean {
    return this.playing;
  }

  /** Current position on the timeline, in milliseconds -- keeps
   * advancing by real wall-clock time while playing, frozen at
   * whatever it was the moment `pause()` was called otherwise. */
  getElapsedMs(): number {
    if (!this.playing) return this.accumulatedMs;
    return this.accumulatedMs + Math.max(0, performance.now() - this.playStartWallMs);
  }

  /** False while paused, and during a delayed start's lead-in. */
  isRolling(): boolean {
    return this.playing && performance.now() >= this.playStartWallMs;
  }

  getElapsedSec(): number {
    return this.getElapsedMs() / 1000;
  }

  /** `delayMs` holds the position for that long first, so a recording can
   * line the picture up with audio scheduled the same time ahead. */
  play(delayMs = 0): void {
    if (this.playing) return;
    this.playStartWallMs = performance.now() + delayMs;
    this.playing = true;
    // Starting off counts too: the Timeline may have moved while paused.
    this.seek = { version: this.seek.version + 1, sec: this.accumulatedMs / 1000 };
  }

  /** Banks the current position into `accumulatedMs` so a later
   * `play()` resumes from exactly here instead of jumping back to 0. */
  pause(): void {
    if (!this.playing) return;
    this.accumulatedMs = this.getElapsedMs();
    this.playing = false;
  }

  toggle(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  /** Scrubber support -- jumps straight to an absolute position.
   * Never negative (a scrubber dragged past the left edge just clamps
   * to the start, same spirit as Camera Scenes' reorder never
   * wrapping past either end). Continues playing from the new spot
   * if it was already playing, otherwise stays paused there. */
  seekMs(ms: number): void {
    const clamped = Math.max(0, ms);
    this.accumulatedMs = clamped;
    if (this.playing) this.playStartWallMs = performance.now();
    this.seek = { version: this.seek.version + 1, sec: clamped / 1000 };
  }

  /** The latest jump or start of play, so that playback can tell one from time passing. */
  getSeek(): { version: number; sec: number } {
    return this.seek;
  }

  seekSec(sec: number): void {
    this.seekMs(sec * 1000);
  }

  /** Back to 0:00, paused -- used on project load/switch so a fresh
   * project never opens mid-scrub through the previous project's
   * timeline (same spot App.tsx already calls stopSceneAnimation()). */
  reset(): void {
    this.accumulatedMs = 0;
    this.playing = false;
    this.seek = { version: this.seek.version + 1, sec: 0 };
  }
}
