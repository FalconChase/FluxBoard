import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { OverlayClock } from './overlayClock';
import { GUIDE_PEAKS_PER_SEC, type GuideAudio, type GuideClip } from './guideAudio';
import type { AnnotationLayer } from './annotationLayer';
import { hasAnnotationTimeframe } from './annotationLayer';
import { CameraScene, cameraSceneTimings } from './cameraScenes';
import { theme } from './theme';
import { PlayIcon, PauseIcon } from './Ribbon';
import { hexWithAlpha } from '../skin/canvasUtil';
import { computeTextBlocks, textBlocksEndSec, timelineContentEndSec, MIN_BLOCK_SEC, type TextBlock } from './textTimeline';
import { TEXT_ANIM_KINDS, TEXT_ANIM_DEFAULT_DURATION_MS } from './textAnimation';

/**
 * Bottom-docked Timeline panel (Falcon, 2026-09-16, phase 1 of the
 * "timeframe panel on the bottom" proposal -- explicitly scoped down
 * from the full Scenes+Audio+Captions multi-track editor first
 * discussed: no audio track yet (doesn't exist anywhere in the app),
 * and the two tracks below don't share a runtime clock -- Camera
 * Scenes still plays via its own sequential timeout chain
 * (App.tsx's playSceneAtIndex), Annotations via overlayClock. This
 * panel's own playhead/scrubber drives ONLY overlayClock (replacing
 * the compact control that used to live in the Ribbon's MANAGE tab);
 * the Scenes track is laid out on the SAME pixel ruler purely for
 * side-by-side visual comparison, not because the two are unified.
 * That unification is explicitly the next, bigger decision -- not
 * made here.
 *
 * Falcon, on scoping this phase: "the scene will now become like
 * time blocks and stretching it means extending the time it stays."
 * A scene's block width is its own transition duration (fixed, from
 * transitionKind/transitionSpeed) plus its `delayMs` hold time --
 * dragging the block's right edge adjusts ONLY delayMs (a field that
 * already existed, see cameraScenes.ts), reusing App.tsx's existing
 * onUpdateCameraSceneDelay handler. This is why it's low-risk despite
 * looking like new editing surface: no new data field, no change to
 * the sequential playback model -- just a second, visual way to set
 * a value the Properties panel could already edit as a number.
 *
 * The Annotations track is READ-ONLY this phase (no drag) -- values
 * still come from/are edited via PropertiesPanel's Timeframe section
 * built last session. Clicking a block selects that annotation there,
 * same convenience the Scenes track gets for jumping the camera.
 */

const PIXELS_PER_SECOND = 26;
const RULER_HEIGHT = 22;
const TRACK_HEIGHT = 40;
/** Falcon, 2026-09-16 ("resizable height, drag its top edge"): the
 * panel's own header+ruler+two-tracks chrome needs at least this much
 * to render without its own internal clipping -- the original fixed
 * height this phase shipped with, now just the floor of a range
 * instead of the only option. Height itself now lives in App.tsx
 * (same "state lives in the parent, panel is a view over it"
 * convention as timelinePanelOpen) so it survives independent of this
 * component remounting. */
export const DEFAULT_TIMELINE_PANEL_HEIGHT = RULER_HEIGHT + TRACK_HEIGHT * 4 + 16 + 34;
const MIN_TIMELINE_PANEL_HEIGHT = DEFAULT_TIMELINE_PANEL_HEIGHT;
const MAX_TIMELINE_PANEL_HEIGHT = 480;
const RESIZE_HANDLE_HEIGHT = 6;
const TRACK_LABEL_WIDTH = 84;
/** Text-animation track rows (one row per overlapping block). */
const TEXT_LANE_HEIGHT = 18;
const TEXT_LANE_GAP = 2;
const MIN_VIEW_DURATION_SEC = 30;
const TICK_INTERVAL_SEC = 5;

const sceneTimings = cameraSceneTimings;

export function TimelinePanel({
  overlayClock,
  cameraScenes,
  onUpdateCameraSceneDelay,
  onSelectCameraScene,
  annotationLayer,
  onSelectAnnotation,
  onClose,
  height,
  onResizeHeight,
  onTogglePlay,
  onSeekEnd,
  guideAudio,
  onImportGuideAudio,
  onRelinkGuideClip,
}: {
  overlayClock: OverlayClock;
  cameraScenes: CameraScene[];
  onUpdateCameraSceneDelay: (id: string, delayMs: number) => void;
  onSelectCameraScene: (id: string) => void;
  annotationLayer: AnnotationLayer;
  onSelectAnnotation: (id: string) => void;
  onClose: () => void;
  /** Falcon, 2026-09-16: lives in App.tsx, not local state -- same
   * reasoning as timelinePanelOpen (LAYOUT decision, not this
   * component's own business). */
  height: number;
  onResizeHeight: (height: number) => void;
  /** Falcon, 2026-09-16 ("should Play also kick off Animate Scenes" --
   * yes): App.tsx's handleToggleTimelinePlayback, which starts/stops
   * BOTH overlayClock and the Animate Scenes chain together -- this
   * component no longer calls overlayClock.toggle() directly. */
  onTogglePlay: () => void;
  /** Called once a seek (ruler click/drag release, or typing a time) is done, so playback in App can re-align the running scenes to the playhead. */
  onSeekEnd: () => void;
  /** Guide audio (2026-10-28): one reference audio line holding any number
   * of non-overlapping blocks; never exported. */
  guideAudio: GuideAudio;
  onImportGuideAudio: () => void;
  onRelinkGuideClip: (id: string) => void;
}) {
  // Re-renders the panel only when something it lists has changed: play
  // state, annotations or guide audio. The moving playhead and time field
  // follow the clock on their own (useClockSec), so playback and idle
  // frames don't rebuild every track.
  const [, setSignature] = useState('');
  /** Falcon, 2026-09-16 ("the time keeps continue on playing... it
   * wont auto pause to the last time block"): the furthest right edge
   * across BOTH tracks (Scenes/Captions), kept fresh via its own
   * effect below and read from inside this mount-once rAF loop --
   * same ref-mirrors-latest-value convention App.tsx's autosave/
   * speed-lock polls use, since this loop's own closure is only ever
   * created once and can't see later renders' cameraScenes/
   * annotationLayer directly. 0 means "no timed content at all",
   * which deliberately never auto-pauses (nothing to reach the end
   * of). */
  const contentEndSecRef = useRef(0);
  useEffect(() => {
    let raf = 0;
    function loop() {
      const end = contentEndSecRef.current;
      if (overlayClock.isPlaying() && end > 0 && overlayClock.getElapsedSec() >= end) {
        // Clamp exactly to the end rather than wherever this frame
        // landed -- a slow frame could otherwise leave the playhead
        // visibly past the last block when it stops.
        overlayClock.seekSec(end);
        overlayClock.pause();
      }
      guideAudio.sync(overlayClock.isPlaying(), overlayClock.getElapsedSec());
      setSignature(`${overlayClock.isPlaying()}|${annotationLayer.getVersion()}|${guideAudio.getVersion()}`);
      raf = requestAnimationFrame(loop);
    }
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      guideAudio.pausePlayback();
    };
    // overlayClock is a stable singleton prop (same instance for the
    // component's whole life) -- safe to omit, same reasoning as
    // App.tsx's own singleton-omission effects.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlayClock]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  /** Drag-to-resize (Falcon, 2026-09-16): dragging UP (negative
   * clientY delta) grows the panel, matching how a bottom-docked
   * panel's top edge naturally reads. Recomputes from the ORIGINAL
   * height + total delta every frame, same anti-drift convention as
   * every other drag in this app (never the previous frame's result). */
  function handleResizePointerDown(e: ReactPointerEvent<HTMLDivElement>): void {
    e.preventDefault();
    const originClientY = e.clientY;
    const originalHeight = height;
    function onMove(ev: PointerEvent) {
      const deltaY = ev.clientY - originClientY;
      const next = Math.min(MAX_TIMELINE_PANEL_HEIGHT, Math.max(MIN_TIMELINE_PANEL_HEIGHT, originalHeight - deltaY));
      onResizeHeight(next);
    }
    function onUp() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  const timings = sceneTimings(cameraScenes);
  const lastSceneEndSec = timings.length > 0 ? timings[timings.length - 1]!.endSec : 0;
  const annotationsWithTimeframe = annotationLayer.getAll().filter(hasAnnotationTimeframe);
  const lastAnnotationBoundSec = annotationsWithTimeframe.reduce((max, a) => {
    const bound = a.endTimeSec ?? a.startTimeSec ?? 0;
    return Math.max(max, bound);
  }, 0);
  const alwaysVisibleCount = annotationLayer.getAll().length - annotationsWithTimeframe.length;
  // Scene-triggered text animations (textTimeline.ts): one block per text
  // box per streak of its scenes, hung off that scene's start.
  const textBlocks = computeTextBlocks(
    annotationLayer.getAll(),
    timings.map(({ scene, startSec, endSec }) => ({ id: scene.id, startSec, endSec })),
  );
  const textLaneCount = textBlocks.reduce((m, b) => Math.max(m, b.lane + 1), 1);
  const textTrackHeight = Math.max(TRACK_HEIGHT, 6 + textLaneCount * (TEXT_LANE_HEIGHT + TEXT_LANE_GAP));
  const textEndSec = textBlocksEndSec(textBlocks);

  const guideClips = guideAudio.getClips();
  const guideDurationSec = guideAudio.getEndSec();
  const viewDurationSec = Math.max(MIN_VIEW_DURATION_SEC, lastSceneEndSec + 5, lastAnnotationBoundSec + 5, guideDurationSec + 2, textEndSec + 5);
  const contentWidth = viewDurationSec * PIXELS_PER_SECOND;

  // The actual "end of content" (unlike viewDurationSec, no padding/
  // 30s floor) -- what "reaching the last time block" means for the
  // auto-pause above.
  const contentEndSec = timelineContentEndSec(cameraScenes, annotationLayer.getAll(), guideDurationSec);
  useEffect(() => {
    contentEndSecRef.current = contentEndSec;
  }, [contentEndSec]);

  const playing = overlayClock.isPlaying();

  /** Falcon, 2026-09-16: pressing Play again once already sitting at
   * (or past) the end replays from the top instead of doing nothing --
   * otherwise the auto-pause above would just be re-triggered on the
   * very next frame, making Play look broken right after a full
   * playthrough. Mirrors ordinary media-player "replay" behavior. */
  function handlePlayPauseClick(): void {
    if (!playing && contentEndSec > 0 && overlayClock.getElapsedSec() >= contentEndSec) {
      overlayClock.seekSec(0);
    }
    onTogglePlay();
  }

  /** Shared by clicking the ruler/track background (jump-to-click) and
   * dragging the playhead handle -- both just need "pixel offset
   * within the scrollable content" converted to seconds. */
  function seekFromClientX(clientX: number): void {
    const body = bodyRef.current;
    if (!body) return;
    const rect = body.getBoundingClientRect();
    const px = clientX - rect.left + body.scrollLeft;
    overlayClock.seekSec(Math.max(0, px / PIXELS_PER_SECOND));
  }

  function handleRulerPointerDown(e: ReactPointerEvent<HTMLDivElement>): void {
    seekFromClientX(e.clientX);
    const onMove = (ev: PointerEvent) => seekFromClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      onSeekEnd();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  const tickCount = Math.ceil(viewDurationSec / TICK_INTERVAL_SEC);

  return (
    <div
      style={{
        flex: '0 0 auto',
        height,
        display: 'flex',
        flexDirection: 'column',
        background: theme.bgPanel2,
        borderTop: `1px solid ${theme.borderStrong}`,
        position: 'relative',
      }}
    >
      <div
        onPointerDown={handleResizePointerDown}
        title="Drag to resize the timeline panel"
        style={{
          position: 'absolute',
          top: -RESIZE_HANDLE_HEIGHT / 2,
          left: 0,
          right: 0,
          height: RESIZE_HANDLE_HEIGHT,
          cursor: 'ns-resize',
          zIndex: 1,
        }}
      >
        <div
          style={{
            width: 40,
            height: 3,
            borderRadius: 2,
            background: theme.borderStrong,
            margin: '1.5px auto',
          }}
        />
      </div>
      <div
        style={{
          flex: '0 0 auto',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '6px 10px',
          borderBottom: `1px solid ${theme.borderSoft}`,
        }}
      >
        <button
          type="button"
          onClick={handlePlayPauseClick}
          title={playing ? 'Pause the overlay timeline (and Animate Scenes, if running)' : 'Play the overlay timeline (and Animate Scenes together)'}
          style={playPauseButtonStyle}
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        <TimeField overlayClock={overlayClock} onSeekEnd={onSeekEnd} />
        <span style={{ fontSize: 11, color: theme.text3 }}>s</span>
        <div style={{ fontSize: 11, fontWeight: 700, color: theme.text2, marginLeft: 4 }}>Timeline</div>
        <button
          type="button"
          onClick={onImportGuideAudio}
          title="Add audio file(s) as blocks on the guide audio line (one after another, never overlapping). They play with the timeline but are never part of the exported video."
          style={guideButtonStyle}
        >
          ♪ Add audio
        </button>
        <div style={{ flex: 1 }} />
        {alwaysVisibleCount > 0 && (
          <span style={{ fontSize: 10, color: theme.text3 }}>
            +{alwaysVisibleCount} always-visible annotation{alwaysVisibleCount === 1 ? '' : 's'} not shown
          </span>
        )}
        <button type="button" onClick={onClose} title="Close the timeline panel" style={closeButtonStyle}>
          ✕
        </button>
      </div>

      <div ref={scrollRef} style={{ flex: 1, overflowX: 'auto', overflowY: 'auto', position: 'relative' }}>
        <div style={{ display: 'flex', minWidth: TRACK_LABEL_WIDTH + contentWidth }}>
          <div style={{ flex: '0 0 auto', width: TRACK_LABEL_WIDTH }} />
          <div
            ref={bodyRef}
            onPointerDown={handleRulerPointerDown}
            style={{ position: 'relative', width: contentWidth, cursor: 'text' }}
          >
            {/* Ruler */}
            <div style={{ height: RULER_HEIGHT, position: 'relative', borderBottom: `1px solid ${theme.borderSoft}` }}>
              {Array.from({ length: tickCount + 1 }).map((_, i) => {
                const t = i * TICK_INTERVAL_SEC;
                return (
                  <div
                    key={t}
                    style={{
                      position: 'absolute',
                      left: t * PIXELS_PER_SECOND,
                      top: 0,
                      bottom: 0,
                      borderLeft: `1px solid ${theme.borderSoft}`,
                      fontSize: 9,
                      color: theme.text3,
                      paddingLeft: 3,
                    }}
                  >
                    {t}s
                  </div>
                );
              })}
            </div>

            {/* Guide audio line: blocks never overlap; reference only, never exported */}
            <div style={{ position: 'relative', height: TRACK_HEIGHT, borderBottom: `1px solid ${theme.borderSoft}` }}>
              {guideClips.map((clip) => (
                <GuideBlock key={clip.id} clip={clip} guideAudio={guideAudio} onRelink={onRelinkGuideClip} />
              ))}
              {guideClips.length === 0 && (
                <div style={{ position: 'absolute', left: 8, top: 0, bottom: 0, display: 'flex', alignItems: 'center', fontSize: 10, color: theme.text3 }}>
                  No guide audio. Use “Add audio” above.
                </div>
              )}
            </div>

            {/* Scenes track */}
            <div style={{ position: 'relative', height: TRACK_HEIGHT, borderBottom: `1px solid ${theme.borderSoft}` }}>
              {timings.map(({ scene, startSec, endSec }) => (
                <SceneBlock
                  key={scene.id}
                  scene={scene}
                  startSec={startSec}
                  endSec={endSec}
                  onUpdateCameraSceneDelay={onUpdateCameraSceneDelay}
                  onSelectCameraScene={onSelectCameraScene}
                />
              ))}
            </div>

            {/* Annotations track */}
            <div style={{ position: 'relative', height: TRACK_HEIGHT, borderBottom: `1px solid ${theme.borderSoft}` }}>
              {annotationsWithTimeframe.map((a) => {
                const startSec = a.startTimeSec ?? 0;
                const openEnded = a.endTimeSec === undefined;
                const endSec = a.endTimeSec ?? viewDurationSec;
                const label = a.label || (a.kind === 'custom' ? 'Custom icon' : a.kind === 'icon' ? (a.icon ?? 'Icon') : 'Text');
                return (
                  <div
                    key={a.id}
                    onClick={() => onSelectAnnotation(a.id)}
                    title={`${label} — ${startSec}s to ${openEnded ? 'no end' : `${endSec}s`}`}
                    style={{
                      position: 'absolute',
                      left: startSec * PIXELS_PER_SECOND,
                      width: Math.max(6, (endSec - startSec) * PIXELS_PER_SECOND),
                      top: 6,
                      bottom: 6,
                      borderRadius: 5,
                      background: hexWithAlpha(theme.accent, 0.22),
                      border: `1px solid ${theme.accent}`,
                      borderRight: openEnded ? 'none' : `1px solid ${theme.accent}`,
                      backgroundImage: openEnded
                        ? `linear-gradient(to right, ${hexWithAlpha(theme.accent, 0.22)}, ${hexWithAlpha(theme.accent, 0.22)} 85%, transparent)`
                        : undefined,
                      display: 'flex',
                      alignItems: 'center',
                      padding: '0 6px',
                      fontSize: 10,
                      fontWeight: 600,
                      color: theme.text1,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      cursor: 'pointer',
                    }}
                  >
                    {a.anchorMode === 'screen' && <ScreenAnchorIcon />}
                    {label}
                  </div>
                );
              })}
            </div>

            {/* Text animation track: one block per scene-triggered text box */}
            <div style={{ position: 'relative', height: textTrackHeight }}>
              {textBlocks.length === 0 && (
                <div style={{ position: 'absolute', left: 8, top: 0, bottom: 0, display: 'flex', alignItems: 'center', fontSize: 10, color: theme.text3 }}>
                  No scene text. Tick scenes in a text box's “Scene animation” properties.
                </div>
              )}
              {textBlocks.map((b) => (
                <TextAnimBlock
                  key={`${b.annotationId}:${b.sceneId}`}
                  block={b}
                  annotationLayer={annotationLayer}
                  onSelectAnnotation={onSelectAnnotation}
                />
              ))}
            </div>

            <Playhead overlayClock={overlayClock} maxSec={viewDurationSec} />
          </div>
        </div>

        {/* Track labels, pinned over the scroll via a sticky left column */}
        <div
          style={{
            position: 'absolute',
            top: RULER_HEIGHT,
            left: 0,
            width: TRACK_LABEL_WIDTH,
            display: 'flex',
            flexDirection: 'column',
            pointerEvents: 'none',
            background: theme.bgPanel2,
          }}
        >
          <div style={trackLabelStyle}>Guide audio</div>
          <div style={trackLabelStyle}>Scenes</div>
          <div style={trackLabelStyle}>Captions</div>
          <div style={{ ...trackLabelStyle, height: textTrackHeight }}>Text anim</div>
        </div>
      </div>
    </div>
  );
}

/** One audio block on the guide audio line. Drag it sideways to move it
 * (it stays between its neighbours, so blocks never overlap); ✕ removes
 * it. A block whose file can't be found shows "not found" with Relink.
 * Position is recomputed from the ORIGINAL start + total drag distance
 * every frame, same anti-drift convention as every other drag here. */
function GuideBlock({ clip, guideAudio, onRelink }: { clip: GuideClip; guideAudio: GuideAudio; onRelink: (id: string) => void }) {
  const missing = clip.status === 'missing';
  const widthPx = Math.max(24, clip.durationSec * PIXELS_PER_SECOND);

  function handlePointerDown(e: ReactPointerEvent<HTMLDivElement>): void {
    e.stopPropagation();
    const originClientX = e.clientX;
    const originalStart = clip.startSec;
    function onMove(ev: PointerEvent) {
      guideAudio.moveClip(clip.id, originalStart + (ev.clientX - originClientX) / PIXELS_PER_SECOND);
    }
    function onUp() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  return (
    <div
      onPointerDown={handlePointerDown}
      title={`${clip.name} — starts at ${Math.round(clip.startSec * 10) / 10}s, ${Math.round(clip.durationSec * 10) / 10}s long. Drag to move.`}
      style={{
        position: 'absolute',
        left: clip.startSec * PIXELS_PER_SECOND,
        width: widthPx,
        top: 3,
        bottom: 3,
        borderRadius: 5,
        overflow: 'hidden',
        background: hexWithAlpha(missing ? theme.danger : theme.accent, 0.12),
        border: `1px ${missing ? 'dashed' : 'solid'} ${missing ? theme.danger : theme.accent}`,
        cursor: 'grab',
        boxSizing: 'border-box',
      }}
    >
      {!missing && <GuideWaveform clip={clip} widthPx={widthPx} />}
      <div
        style={{
          position: 'absolute',
          left: 4,
          top: 1,
          right: 22,
          fontSize: 9,
          fontWeight: 600,
          color: missing ? theme.danger : theme.text1,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          pointerEvents: 'none',
        }}
      >
        {missing ? `⚠ ${clip.name} (not found)` : clip.name}
      </div>
      {missing && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => onRelink(clip.id)}
          style={{ ...guideButtonStyle, position: 'absolute', left: 4, bottom: 2, height: 16, fontSize: 9, padding: '0 6px' }}
        >
          Relink
        </button>
      )}
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => guideAudio.removeClip(clip.id)}
        title="Remove this audio block"
        style={{
          position: 'absolute',
          right: 2,
          top: 2,
          width: 16,
          height: 16,
          padding: 0,
          borderRadius: 4,
          border: `1px solid ${theme.borderSoft}`,
          background: theme.bgPanel,
          color: theme.text2,
          fontSize: 9,
          cursor: 'pointer',
          lineHeight: '14px',
        }}
      >
        ✕
      </button>
    </div>
  );
}

/** Draws one block's waveform (one bucket = 1/GUIDE_PEAKS_PER_SEC seconds).
 * Redraws only when that block's audio or width changes, not on every
 * playback frame or when the block merely moves. */
function GuideWaveform({ clip, widthPx }: { clip: GuideClip; widthPx: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const peaks = clip.peaks;
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const height = canvas.height;
    ctx.fillStyle = theme.accent;
    for (let x = 0; x < canvas.width; x++) {
      const peak = peaks[Math.floor((x / PIXELS_PER_SECOND) * GUIDE_PEAKS_PER_SEC)];
      if (peak === undefined) continue;
      const h = Math.max(1, peak * (height - 12));
      ctx.fillRect(x, (height - h) / 2 + 3, 1, h);
    }
  }, [peaks, widthPx]);
  return (
    <canvas
      ref={canvasRef}
      width={Math.max(1, Math.floor(widthPx))}
      height={TRACK_HEIGHT - 6}
      style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}
    />
  );
}

/** One scene-triggered text animation on the Text track. Drag the body to
 * change the box's delay (it can't start before its scene), drag the right
 * edge to change its duration. Both edit the same animDelayMs/animDurationMs
 * the Properties panel edits. Recomputed from the ORIGINAL value + total
 * drag distance every frame (anti-drift, like every other drag here). */
function TextAnimBlock({
  block,
  annotationLayer,
  onSelectAnnotation,
}: {
  block: TextBlock;
  annotationLayer: AnnotationLayer;
  onSelectAnnotation: (id: string) => void;
}) {
  const kindLabel = TEXT_ANIM_KINDS.find((k) => k.id === block.kind)?.label ?? block.kind;
  const widthPx = Math.max(MIN_BLOCK_SEC * PIXELS_PER_SECOND, block.durationSec * PIXELS_PER_SECOND);

  function startDrag(e: ReactPointerEvent<HTMLDivElement>, mode: 'move' | 'resize'): void {
    e.stopPropagation();
    e.preventDefault();
    const annotation = annotationLayer.get(block.annotationId);
    if (!annotation) return;
    const originClientX = e.clientX;
    const originalDelayMs = annotation.animDelayMs ?? 0;
    const originalDurationMs = annotation.animDurationMs ?? TEXT_ANIM_DEFAULT_DURATION_MS;
    const snap = (ms: number): number => Math.round(ms / 50) * 50;
    function onMove(ev: PointerEvent) {
      const deltaPx = ev.clientX - originClientX;
      const deltaMs = (deltaPx / PIXELS_PER_SECOND) * 1000;
      if (mode === 'move') annotationLayer.update(block.annotationId, { animDelayMs: Math.max(0, snap(originalDelayMs + deltaMs)) });
      else annotationLayer.update(block.annotationId, { animDurationMs: Math.max(100, snap(originalDurationMs + deltaMs)) });
    }
    function onUp() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      // Select it so the Properties panel re-reads the new values.
      onSelectAnnotation(block.annotationId);
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  return (
    <div
      onPointerDown={(e) => startDrag(e, 'move')}
      title={`${block.label} — ${kindLabel}, starts ${Math.round(block.startSec * 10) / 10}s, lasts ${Math.round(block.durationSec * 100) / 100}s. Drag to change the delay; drag the right edge to change the duration.`}
      style={{
        position: 'absolute',
        left: block.startSec * PIXELS_PER_SECOND,
        width: widthPx,
        top: 3 + block.lane * (TEXT_LANE_HEIGHT + TEXT_LANE_GAP),
        height: TEXT_LANE_HEIGHT,
        borderRadius: 4,
        background: hexWithAlpha(theme.accent, 0.3),
        border: `1px solid ${theme.accent}`,
        boxSizing: 'border-box',
        display: 'flex',
        alignItems: 'center',
        padding: '0 8px 0 5px',
        fontSize: 9,
        fontWeight: 600,
        color: theme.text1,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        cursor: 'grab',
      }}
    >
      {annotationLayer.get(block.annotationId)?.anchorMode === 'screen' && <ScreenAnchorIcon />}
      {block.label}
      <div
        onPointerDown={(e) => startDrag(e, 'resize')}
        title="Drag to change how long this animation takes"
        style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 6, cursor: 'ew-resize', background: hexWithAlpha(theme.accent, 0.6) }}
      />
    </div>
  );
}

/** One scene's block on the Scenes track -- click the body to jump the
 * camera there (same as the existing Scenes list); drag the right
 * edge to change ONLY delayMs (the hold time), computed live from
 * pixel delta the same anti-drift way every other drag in this app
 * works (recomputed from the ORIGINAL value + total delta each frame,
 * never the previous frame's result). */
function SceneBlock({
  scene,
  startSec,
  endSec,
  onUpdateCameraSceneDelay,
  onSelectCameraScene,
}: {
  scene: CameraScene;
  startSec: number;
  endSec: number;
  onUpdateCameraSceneDelay: (id: string, delayMs: number) => void;
  onSelectCameraScene: (id: string) => void;
}) {
  const draggingRef = useRef(false);

  function handleResizePointerDown(e: ReactPointerEvent<HTMLDivElement>): void {
    e.stopPropagation();
    const originClientX = e.clientX;
    const originalDelayMs = scene.delayMs;
    draggingRef.current = false;
    function onMove(ev: PointerEvent) {
      const deltaPx = ev.clientX - originClientX;
      if (Math.abs(deltaPx) > 2) draggingRef.current = true;
      const deltaMs = (deltaPx / PIXELS_PER_SECOND) * 1000;
      onUpdateCameraSceneDelay(scene.id, Math.max(0, Math.round(originalDelayMs + deltaMs)));
    }
    function onUp() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  return (
    <div
      onClick={(e) => {
        e.stopPropagation();
        onSelectCameraScene(scene.id);
      }}
      title={`${scene.name} — hold ${(scene.delayMs / 1000).toFixed(1)}s (drag right edge to change)`}
      style={{
        position: 'absolute',
        left: startSec * PIXELS_PER_SECOND,
        width: Math.max(10, (endSec - startSec) * PIXELS_PER_SECOND),
        top: 6,
        bottom: 6,
        borderRadius: 5,
        background: hexWithAlpha(theme.accentStrong, 0.22),
        border: `1px solid ${theme.accentStrong}`,
        display: 'flex',
        alignItems: 'center',
        padding: '0 6px',
        fontSize: 10,
        fontWeight: 600,
        color: theme.text1,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        cursor: 'pointer',
      }}
    >
      {scene.name}
      <div
        onPointerDown={handleResizePointerDown}
        title="Drag to extend/shrink how long this scene holds"
        style={{
          position: 'absolute',
          right: 0,
          top: 0,
          bottom: 0,
          width: 6,
          cursor: 'ew-resize',
          background: hexWithAlpha(theme.accentStrong, 0.5),
        }}
      />
    </div>
  );
}

const trackLabelStyle: CSSProperties = {
  height: TRACK_HEIGHT,
  display: 'flex',
  alignItems: 'center',
  paddingLeft: 8,
  fontSize: 10,
  fontWeight: 700,
  color: theme.text3,
  textTransform: 'uppercase',
  letterSpacing: 0.4,
  borderBottom: `1px solid ${theme.borderSoft}`,
  boxSizing: 'border-box',
};

const playPauseButtonStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 26,
  height: 26,
  borderRadius: 6,
  border: `1px solid ${theme.borderStrong}`,
  background: theme.bgPanel,
  color: theme.text1,
  cursor: 'pointer',
};

const secondsInputStyle: CSSProperties = {
  width: 52,
  fontSize: 11,
  padding: '3px 4px',
  borderRadius: 4,
  border: `1px solid ${theme.borderSoft}`,
  background: theme.bgPanel,
  color: theme.text1,
};

const guideButtonStyle: CSSProperties = {
  height: 22,
  padding: '0 8px',
  borderRadius: 5,
  border: `1px solid ${theme.borderSoft}`,
  background: theme.bgPanel,
  color: theme.text1,
  fontSize: 11,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

const closeButtonStyle: CSSProperties = {
  width: 22,
  height: 22,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: 5,
  border: `1px solid ${theme.borderSoft}`,
  background: 'transparent',
  color: theme.text2,
  fontSize: 11,
  cursor: 'pointer',
};

/** Marks a block whose text is attached to the screen rather than the board. */
function ScreenAnchorIcon() {
  return (
    <svg width="11" height="9" viewBox="0 0 11 9" fill="none" stroke="currentColor" style={{ flex: '0 0 auto', marginRight: 4 }}>
      <title>Attached to the screen</title>
      <rect x="0.5" y="0.5" width="10" height="8" rx="1.5" />
      <path d="M3 6.5h5" />
    </svg>
  );
}

/** The clock's position, re-rendering the caller only when it moves. */
function useClockSec(overlayClock: OverlayClock): number {
  const [sec, setSec] = useState(() => overlayClock.getElapsedSec());
  useEffect(() => {
    let raf = requestAnimationFrame(function loop() {
      setSec(overlayClock.getElapsedSec());
      raf = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(raf);
  }, [overlayClock]);
  return sec;
}

function TimeField({ overlayClock, onSeekEnd }: { overlayClock: OverlayClock; onSeekEnd: () => void }) {
  const sec = useClockSec(overlayClock);
  return (
    <input
      type="number"
      min={0}
      step={0.1}
      value={Math.round(sec * 10) / 10}
      onChange={(e) => {
        const n = Number(e.target.value);
        if (Number.isFinite(n)) {
          overlayClock.seekSec(n);
          onSeekEnd();
        }
      }}
      style={secondsInputStyle}
      title="Exact overlay-clock time, in seconds"
    />
  );
}

function Playhead({ overlayClock, maxSec }: { overlayClock: OverlayClock; maxSec: number }) {
  const sec = useClockSec(overlayClock);
  return (
    <div
      style={{
        position: 'absolute',
        left: Math.min(sec, maxSec) * PIXELS_PER_SECOND,
        top: 0,
        bottom: 0,
        width: 2,
        background: theme.danger,
        pointerEvents: 'none',
      }}
    />
  );
}
