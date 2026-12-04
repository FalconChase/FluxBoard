import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { OverlayClock } from './overlayClock';
import { draggedEndSec, type RecordingEnd } from './exportAudio';
import { GUIDE_PEAKS_PER_SEC, type GuideAudio, type GuideClip } from './guideAudio';
import { timingMode, type AnnotationLayer } from './annotationLayer';
import { CameraScene, cameraSceneTimings } from './cameraScenes';
import { theme } from './theme';
import { PlayIcon, PauseIcon } from './Ribbon';
import { hexWithAlpha } from '../skin/canvasUtil';
import { timelineContentEndSec, MIN_BLOCK_SEC } from './textTimeline';
import { clipLabel, computeClips, dragClip, type ClipDrag, type TextClip } from './textTiming';
import { CueTrack, layoutCues } from './CueTrack';
import { cuesEndSec, type CueTarget, type TimelineCue } from './timelineCues';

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
 * The Text / Captions track shows every timelined annotation as a clip:
 * drag it to move it in time, drag an edge to change Start or End, click it
 * to select it on the canvas. Items that are always on the board stay off
 * the track unless asked for.
 *
 * The end marker shows where playback and Record from Start stop; the tracks
 * past it are shaded. Drag its flag to set an End, double-click for auto.
 */

const PIXELS_PER_SECOND = 40;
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
export const DEFAULT_TIMELINE_PANEL_HEIGHT = RULER_HEIGHT + TRACK_HEIGHT * 4 + 28 + 16 + 34;
const MIN_TIMELINE_PANEL_HEIGHT = DEFAULT_TIMELINE_PANEL_HEIGHT;
const MAX_TIMELINE_PANEL_HEIGHT = 480;
const RESIZE_HANDLE_HEIGHT = 6;
const TRACK_LABEL_WIDTH = 84;
const END_COLOR = '#f59e0b';
/** Text / Captions track rows (one row per overlapping clip). */
const TEXT_LANE_HEIGHT = 20;
const TEXT_LANE_GAP = 2;
/** A dragged clip edge snaps to the playhead or a scene boundary this close. */
const CLIP_SNAP_SEC = 7 / PIXELS_PER_SECOND;
/** Pointer travel before a press on a clip counts as a drag. */
const CLIP_DRAG_PX = 3;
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
  selectedAnnotationId,
  onClose,
  height,
  onResizeHeight,
  onTogglePlay,
  onSeekEnd,
  guideAudio,
  getPlannedEnd,
  onSetEnd,
  endLocked,
  onImportGuideAudio,
  onRelinkGuideClip,
  cues,
  cueTargets,
  selectedCueId,
  onSelectCue,
  onMoveCue,
  onAddCue,
}: {
  overlayClock: OverlayClock;
  cameraScenes: CameraScene[];
  onUpdateCameraSceneDelay: (id: string, delayMs: number) => void;
  onSelectCameraScene: (id: string) => void;
  annotationLayer: AnnotationLayer;
  onSelectAnnotation: (id: string) => void;
  /** The annotation selected on the canvas, highlighted here. */
  selectedAnnotationId: string | null;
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
  /** Guide audio (2026-10-28): one audio line holding any number of
   * non-overlapping blocks; export can mix it into the video. */
  guideAudio: GuideAudio;
  /** Where playback and Record from Start stop. Asked on every render, so
   * the marker follows clips as they are dragged. */
  getPlannedEnd: () => RecordingEnd;
  /** Sets the End by hand; null goes back to automatic. */
  onSetEnd: (sec: number | null) => void;
  /** True while recording: the end can't be moved. */
  endLocked: boolean;
  onImportGuideAudio: () => void;
  onRelinkGuideClip: (id: string) => void;
  /** Setting changes scheduled on the timeline, in time order. */
  cues: TimelineCue[];
  /** What cues can act on, asked on every render like the planned end. */
  cueTargets: () => CueTarget[];
  selectedCueId: string | null;
  onSelectCue: (id: string) => void;
  onMoveCue: (id: string, sec: number) => void;
  onAddCue: () => void;
}) {
  // Re-renders the panel only when something it lists has changed: play
  // state, annotations or guide audio. The moving playhead and time field
  // follow the clock on their own (useClockSec), so playback and idle
  // frames don't rebuild every track.
  const [, setSignature] = useState('');
  // App.tsx stops the clock at the end of the content (or of a recording);
  // this loop keeps the guide audio you hear in step with it.
  useEffect(() => {
    let raf = 0;
    function loop() {
      guideAudio.sync(overlayClock.isRolling(), overlayClock.getElapsedSec());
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
  const spans = timings.map(({ scene, startSec, endSec }) => ({ id: scene.id, startSec, endSec }));
  const annotations = annotationLayer.getAll();
  const textClips = computeClips(annotations, spans);
  const alwaysOn = annotations.filter((a) => timingMode(a) === 'always');
  const [showAlwaysOn, setShowAlwaysOn] = useState(false);
  const timedLaneCount = textClips.reduce((m, c) => Math.max(m, c.lane + 1), 0);
  const laneCount = timedLaneCount + (showAlwaysOn ? alwaysOn.length : 0);
  const textTrackHeight = Math.max(TRACK_HEIGHT * 2, 6 + laneCount * (TEXT_LANE_HEIGHT + TEXT_LANE_GAP));
  const lastClipSec = textClips.reduce((m, c) => Math.max(m, c.endSec === Infinity ? c.startSec : c.endSec), 0);
  // Brings the clip of whatever was picked on the canvas into view.
  useEffect(() => {
    if (!selectedAnnotationId) return;
    const clip = Array.from(bodyRef.current?.querySelectorAll<HTMLElement>('[data-clip]') ?? []).find(
      (el) => el.dataset.clip === selectedAnnotationId,
    );
    clip?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selectedAnnotationId]);

  const guideClips = guideAudio.getClips();
  const guideDurationSec = guideAudio.getEndSec();
  const end = getPlannedEnd();
  const cueLayout = layoutCues(cues, cueTargets(), PIXELS_PER_SECOND);
  const viewDurationSec = Math.max(MIN_VIEW_DURATION_SEC, cuesEndSec(cues) + 2, lastSceneEndSec + 5, lastClipSec + 5, guideDurationSec + 2, end.endSec + 5);
  const contentWidth = viewDurationSec * PIXELS_PER_SECOND;

  // Where App's end-of-timeline stop pauses playback.
  const stopSec = end.endSec || Math.max(timelineContentEndSec(cameraScenes, annotationLayer.getAll(), guideDurationSec), cuesEndSec(cues));

  const playing = overlayClock.isPlaying();

  /** Falcon, 2026-09-16: pressing Play again once already sitting at
   * (or past) the end replays from the top instead of doing nothing --
   * otherwise the auto-pause above would just be re-triggered on the
   * very next frame, making Play look broken right after a full
   * playthrough. Mirrors ordinary media-player "replay" behavior. */
  function handlePlayPauseClick(): void {
    if (!playing && stopSec > 0 && overlayClock.getElapsedSec() >= stopSec) {
      overlayClock.seekSec(0);
    }
    onTogglePlay();
  }

  /** Dragging the end flag sets an End, from where it was grabbed. A press
   * that doesn't travel sets nothing, so a double-click can reset. */
  function handleEndPointerDown(e: ReactPointerEvent<HTMLDivElement>): void {
    e.stopPropagation();
    e.preventDefault();
    if (endLocked) return;
    const originClientX = e.clientX;
    const originSec = end.endSec;
    let dragging = false;
    function onMove(ev: PointerEvent) {
      const deltaPx = ev.clientX - originClientX;
      if (!dragging && Math.abs(deltaPx) < CLIP_DRAG_PX) return;
      dragging = true;
      onSetEnd(draggedEndSec(originSec, deltaPx / PIXELS_PER_SECOND));
    }
    function onUp() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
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
          title="Add audio file(s) as blocks on the guide audio line (one after another, never overlapping). They play with the timeline and, with Include audio on, are part of the exported video."
          style={guideButtonStyle}
        >
          ♪ Add audio
        </button>
        <button
          type="button"
          onClick={onAddCue}
          title="Schedule a setting change at the playhead: the selected object, if cues can act on it"
          style={guideButtonStyle}
        >
          ◆ + Add Cue at Playhead
        </button>
        <div style={{ flex: 1 }} />
        {alwaysOn.length > 0 && (
          <button
            type="button"
            aria-pressed={showAlwaysOn}
            onClick={() => setShowAlwaysOn((v) => !v)}
            title={`${showAlwaysOn ? 'Hide' : 'Show'} the items that are always on the board`}
            style={{ ...guideButtonStyle, height: 20, fontSize: 10, color: showAlwaysOn ? theme.accentStrong : theme.text3 }}
          >
            Always on: {alwaysOn.length}
          </button>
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

            {/* Guide audio line: blocks never overlap */}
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

            {/* Cues / Actions track */}
            <CueTrack
              layout={cueLayout}
              overlayClock={overlayClock}
              pxPerSec={PIXELS_PER_SECOND}
              selectedId={selectedCueId}
              snapPoints={() => [0, overlayClock.getElapsedSec(), ...spans.flatMap((s) => [s.startSec, s.endSec])]}
              onSelect={onSelectCue}
              onMove={onMoveCue}
            />

            {/* Text / Captions track: one clip per timelined item */}
            <div style={{ position: 'relative', height: textTrackHeight }}>
              {laneCount === 0 && (
                <div style={{ position: 'absolute', left: 8, top: 0, bottom: 0, display: 'flex', alignItems: 'center', fontSize: 10, color: theme.text3 }}>
                  No timed text. Drop a Text box on the canvas, or set an item's Timing to “Timelined”.
                </div>
              )}
              {textClips.map((clip) => (
                <ClipBar
                  key={clip.key}
                  clip={clip}
                  selected={clip.annotationId === selectedAnnotationId}
                  viewDurationSec={viewDurationSec}
                  snapPoints={() => [0, overlayClock.getElapsedSec(), ...spans.flatMap((s) => [s.startSec, s.endSec])]}
                  annotationLayer={annotationLayer}
                  onSelectAnnotation={onSelectAnnotation}
                />
              ))}
              {showAlwaysOn &&
                alwaysOn.map((a, i) => (
                  <div
                    key={a.id}
                    data-clip={a.id}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onSelectAnnotation(a.id);
                    }}
                    title={`${clipLabel(a)} — always on the board`}
                    style={{
                      ...clipStyle,
                      left: 0,
                      width: contentWidth,
                      top: 3 + (timedLaneCount + i) * (TEXT_LANE_HEIGHT + TEXT_LANE_GAP),
                      border: `1px dashed ${a.id === selectedAnnotationId ? theme.accentStrong : theme.borderStrong}`,
                      color: theme.text3,
                      cursor: 'pointer',
                    }}
                  >
                    <AnchorBadge onScreen={a.anchorMode === 'screen'} />
                    {clipLabel(a)}
                  </div>
                ))}
            </div>

            {end.endSec > 0 && <EndMarker end={end} locked={endLocked} onPointerDown={handleEndPointerDown} onReset={() => onSetEnd(null)} />}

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
          <div style={{ ...trackLabelStyle, height: cueLayout.height }}>Cues / Actions</div>
          <div style={{ ...trackLabelStyle, height: textTrackHeight }}>Text / Captions</div>
        </div>
      </div>
    </div>
  );
}

/** The dashed line and "END" flag where playback and Record from Start
 * stop, with everything after it shaded. Only the flag takes the pointer,
 * so clips under the line and the shading stay usable. */
function EndMarker({
  end,
  locked,
  onPointerDown,
  onReset,
}: {
  end: RecordingEnd;
  locked: boolean;
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onReset: () => void;
}) {
  const left = end.endSec * PIXELS_PER_SECOND;
  const set = end.reason === 'set';
  const why = set ? 'set by you' : end.reason === 'audio' ? 'just after the audio' : 'after the last scene or caption';
  return (
    <>
      <div style={{ position: 'absolute', left, right: 0, top: RULER_HEIGHT, bottom: 0, background: 'rgba(0, 0, 0, 0.38)', pointerEvents: 'none' }} />
      <div style={{ position: 'absolute', left, top: 0, bottom: 0, borderLeft: `1px dashed ${END_COLOR}`, pointerEvents: 'none' }} />
      <div
        data-end-marker={end.reason}
        onPointerDown={onPointerDown}
        onDoubleClick={onReset}
        title={
          locked
            ? `Playback and the recording stop here (${why})`
            : `Playback and Record from Start stop here (${why}). Drag to set the End; double-click for auto.`
        }
        style={{
          position: 'absolute',
          left,
          top: 3,
          height: RULER_HEIGHT - 6,
          padding: '0 5px',
          borderRadius: '0 8px 8px 0',
          border: `1px solid ${END_COLOR}`,
          // A solid flag is an End set by hand; an outlined one is automatic.
          background: set ? END_COLOR : theme.bgPanel,
          color: set ? '#1f1300' : END_COLOR,
          fontSize: 9,
          fontWeight: 700,
          lineHeight: `${RULER_HEIGHT - 8}px`,
          whiteSpace: 'nowrap',
          cursor: locked ? 'default' : 'ew-resize',
          userSelect: 'none',
          touchAction: 'none',
          zIndex: 1,
        }}
      >
        END {end.endSec.toFixed(1)}s
      </div>
    </>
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

/** One timelined item on the Text / Captions track. With its own timing,
 * drag the body to move it and either edge to change Start or End. A clip
 * that follows scenes takes its edges from them; dragging it changes only
 * the delay. Recomputed from the ORIGINAL values + total drag distance
 * every frame (anti-drift, like every other drag here). */
function ClipBar({
  clip,
  selected,
  viewDurationSec,
  snapPoints,
  annotationLayer,
  onSelectAnnotation,
}: {
  clip: TextClip;
  selected: boolean;
  viewDurationSec: number;
  snapPoints: () => number[];
  annotationLayer: AnnotationLayer;
  onSelectAnnotation: (id: string) => void;
}) {
  const followsScene = clip.sceneId !== undefined;
  const openEnded = clip.endSec === Infinity;
  const shownEndSec = openEnded ? viewDurationSec : clip.endSec;
  const widthPx = Math.max(MIN_BLOCK_SEC * PIXELS_PER_SECOND, (shownEndSec - clip.startSec) * PIXELS_PER_SECOND);

  function startDrag(e: ReactPointerEvent<HTMLDivElement>, mode: ClipDrag): void {
    e.stopPropagation();
    e.preventDefault();
    const annotation = annotationLayer.get(clip.annotationId);
    if (!annotation) return;
    onSelectAnnotation(clip.annotationId);
    const originClientX = e.clientX;
    const original = {
      start: annotation.startTimeSec ?? 0,
      // Dragging the end of a clip with no end starts from where it is drawn.
      end: annotation.endTimeSec ?? (mode === 'end' ? viewDurationSec : undefined),
    };
    const originalDelayMs = annotation.animDelayMs ?? 0;
    const points = snapPoints();
    let dragging = false;
    function onMove(ev: PointerEvent) {
      const deltaPx = ev.clientX - originClientX;
      if (!dragging && Math.abs(deltaPx) < CLIP_DRAG_PX) return;
      dragging = true;
      const deltaSec = deltaPx / PIXELS_PER_SECOND;
      if (followsScene) {
        annotationLayer.update(clip.annotationId, { animDelayMs: Math.max(0, Math.round((originalDelayMs + deltaSec * 1000) / 50) * 50) });
      } else {
        annotationLayer.update(clip.annotationId, { timing: 'timeline', ...dragClip(original, mode, deltaSec, points, CLIP_SNAP_SEC) });
      }
    }
    function onUp() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      // Select again so the Properties panel re-reads the new values.
      if (dragging) onSelectAnnotation(clip.annotationId);
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  const seconds = (s: number): number => Math.round(s * 100) / 100;
  const range = `${seconds(clip.startSec)}s to ${openEnded ? 'the end' : `${seconds(clip.endSec)}s`}`;

  return (
    <div
      data-clip={clip.annotationId}
      onPointerDown={(e) => startDrag(e, 'move')}
      title={
        followsScene
          ? `${clip.label} — ${range}, follows camera scenes. Drag to change the delay.`
          : `${clip.label} — ${range}. Drag to move; drag an edge to change Start or End.`
      }
      style={{
        ...clipStyle,
        left: clip.startSec * PIXELS_PER_SECOND,
        width: widthPx,
        top: 3 + clip.lane * (TEXT_LANE_HEIGHT + TEXT_LANE_GAP),
        background: openEnded
          ? `linear-gradient(to right, ${hexWithAlpha(theme.accent, selected ? 0.55 : 0.28)} 80%, transparent)`
          : hexWithAlpha(theme.accent, selected ? 0.55 : 0.28),
        border: `${selected ? 2 : 1}px ${followsScene ? 'dashed' : 'solid'} ${selected ? theme.accentStrong : theme.accent}`,
        color: theme.text1,
        cursor: 'grab',
      }}
    >
      <AnchorBadge onScreen={clip.onScreen} />
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{clip.label}</span>
      {!followsScene && (
        <>
          <div onPointerDown={(e) => startDrag(e, 'start')} title="Drag to change Start" style={{ ...clipHandleStyle, left: 0 }} />
          <div onPointerDown={(e) => startDrag(e, 'end')} title="Drag to change End" style={{ ...clipHandleStyle, right: 0 }} />
        </>
      )}
    </div>
  );
}

const clipStyle: CSSProperties = {
  position: 'absolute',
  height: TEXT_LANE_HEIGHT,
  borderRadius: 4,
  boxSizing: 'border-box',
  display: 'flex',
  alignItems: 'center',
  padding: '0 8px',
  fontSize: 10,
  fontWeight: 600,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  userSelect: 'none',
  touchAction: 'none',
};

const clipHandleStyle: CSSProperties = {
  position: 'absolute',
  top: 0,
  bottom: 0,
  width: 5,
  cursor: 'ew-resize',
  background: hexWithAlpha(theme.accent, 0.6),
};

/** Says what a clip's item is attached to. */
function AnchorBadge({ onScreen }: { onScreen: boolean }) {
  return (
    <span
      title={onScreen ? 'Attached to the screen' : 'Attached to the board'}
      style={{
        flex: '0 0 auto',
        marginRight: 4,
        padding: '0 3px',
        borderRadius: 3,
        border: `1px solid ${theme.borderStrong}`,
        background: theme.bgPanel,
        color: theme.text2,
        fontSize: 8,
        lineHeight: '11px',
        textTransform: 'uppercase',
      }}
    >
      {onScreen ? 'Screen' : 'Board'}
    </span>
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
