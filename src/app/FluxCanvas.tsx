import { motionAt, type MotionOffset } from '../core/motion';
import { getBadgeCount } from '../skin/nodeSkin';
import { nowMs } from './timeSource';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { Camera, type Viewport } from '../floor/camera';
import { NODE_RADIUS, bodyGap, type AnchorHit, type FloorLayout } from '../floor/floorLayout';
import { InterpolatedSimDriver, MAX_FRAME_DELTA_MS } from '../floor/interpolatedSim';
import { captureLayout, captureSize, type VideoFormat } from './videoExport';
import { samplePoints } from '../floor/pathSamples';
import { ZoomEase } from '../floor/zoomEase';
import {
  DEFAULT_CAPTION_WIDTH,
  captionFontPx,
  clampCaptionWidth,
  exportFrame,
  frameFraction,
  layoutCaption,
  screenPoint,
  screenScale,
  type CaptionLayout,
} from './screenCaption';
import { GraphModel } from '../core/GraphModel';
import type { MarketVerb, PaceVerb } from '../core/market';
import { ANNOTATION_KEY, cueGesture, type ScheduledCue } from '../core/cues';
import type { CueOp } from './timelineCues';
import type { MoodSetting } from '../core/nodes/mood';
import { SimEngine, type SimSnapshot } from '../core/SimEngine';
import { SimTimeline, type SimSeek } from '../core/simTimeline';
import type { EdgeDef, EdgeId, ItemType, NodeDef, NodeId, NodeKind } from '../core/types';
import { curveBetween, BezierPath, shapeCenter, translatePoints, rotatePoints, type Point } from '../floor/bezier';
import type { SkinConfig } from '../skin/SkinConfig';
import type { ObjectRegistry } from '../skin/ObjectRegistry';
import { darkenHex } from '../skin/canvasUtil';
import { drawNode, drawNodeLockBadge, drawNodeSelectionRing, nodeSkinDefaults, readoutOf } from '../skin/nodeSkin';
import {
  ORDER_COLORS,
  cardHandlePoint,
  cardSizeFor,
  drawAgentReadout,
  drawCardHandle,
  drawMarketCard,
  drawOrderToken,
  isOrderType,
  marketCardRect,
} from '../skin/marketSkin';
import { CORNERS, backdropBox, backdropPicture, cornerAt, cornerPoint, inBox, pictureAspect, resizeFromCorner, type Box, type Corner } from '../skin/backdrop';
import { LadderAnimator } from '../skin/orderBlocks';
import { drawProgressCard, progressSeries, progressSymbol } from '../skin/progressSkin';
import { cardThemeOf, columnWidthOf, graphPortsOf, graphSectionsOf, portsModeOf, portsOpenOf, sectionsModeOf, withColumnWidth, withSectionHeight, type ProjectAxis } from '../core/nodes/progressSections';
import { sectionGripAt, type SectionGrip } from '../skin/sectionsLayout';
import { playheadOf, portDotsOf, sectionsCardConfig, sectionsCardData } from '../skin/sectionsCard';
import { syncPortDots, type PortDotSignatures } from './portDotsSync';
import { drawPortDots, drawSectionGrips, drawSectionsCard } from '../skin/sectionsSkin';
import { drawFxCard } from '../skin/fxSkin';
import { progressHistory } from '../core/nodes/progress';
import { collectorSettings } from '../core/nodes/collector';
import { COLLECTOR_LIGHT, TRUNK_COLOR, collectorDots, drawCollector, drawFibre, drawPulses, isPointInCollector } from '../skin/collectorDraw';
import { marginView, type Liquidation } from '../core/nodes/margin';
import { marketRoute } from '../core/nodes/desk';
import type { Market } from '../core/market';
import {
  drawPathUnder,
  drawPathOver,
  drawPathDirectionArrow,
  drawItemToken,
  getItemRotation,
  drawCurveSelectionHighlight,
  drawDockSeam,
  beltPhaseDistance,
  drawArrivalPulse,
  type EdgeStyle,
} from '../skin/pathSkin';
import { drawGlow } from '../skin/glowStream';
import { isMiniShape } from '../skin/miniItems';
import { SURFACES, along, lineLength, officeLayout, inside, walkwayPoints, type Office, type Surface, type Walkway } from '../skin/crowd';
import { drawCrowd } from '../skin/crowdDraw';
import { stationRect, STATION_H, STATION_W, commuteActors, commuteLines, peopleMap, piecesOf, wallsOf, type Board } from '../skin/commute';
import { drawShaft, drawStation } from '../skin/stationDraw';
import { drawIsland, drawPlot, islands } from '../skin/skyDraw';
import { building, shaftOf, snapPiece, type Piece } from '../skin/building';
import { DOOR_REACH, FLOOR_INSET, sharedDoors, track } from '../skin/track';
import { routeLook } from '../skin/routeLook';
import { drawTank, TANK_H, TANK_W } from '../skin/tankDraw';
import { DEFAULT_SEGMENT_COLORS, tankSettings } from '../core/nodes/tank';
import { sectorInfo, stationGoods, stationOutbox, stationSettings, storageSettings } from '../core/nodes/station';
import { STRIDE_PER_SIZE, isPersonShape, personInk } from '../skin/people';
import type { Gait } from '../skin/peopleRig';
import { octagonVertices, isPointInOctagon, octagonPortAnchor, octagonPortDirection } from '../skin/octagon';
import { isDockCompatible } from '../core/nodes/portCapacity';
import { scheduleMonthDays, scheduleAmounts, accountOverdraftLimit } from '../core/nodes/account';
import { normalizeMultiParts, collapseSelection, type Selection } from './selection';
import { SketchLayer, getSketchReshapePoints, applySketchReshapePoints, type SketchAttachment, type SketchSegment } from './sketchLayer';
import { AnnotationLayer, type Annotation, type AnnotationIconKind, type FrameSettings } from './annotationLayer';
import { drawProfile } from './offlineExport';
import { cameraLevel } from '../skin/sfx';
import { OverlayClock } from './overlayClock';
import { pictureImage, warmPictures } from './pictureCache';
import type { TimelineCue } from './timelineCues';
import { buildReveal, hiddenAtStart, previewState, routeKey, DEFAULT_REVEAL_MS, type RevealPlan, type RevealState } from '../core/reveal';
import type { EdgePath } from '../floor/bezier';
import { TrimmedPath } from '../floor/trimmedPath';
import { RevealLayer, drawGlowTip, type RevealLook } from '../skin/revealSkin';
import { SCALE_LIMITS, blendKeys, edgeBow, elementPose, layoutAt, settled, unpose, type ElementOverride, type ElementPose, type LayoutBlend } from '../core/sceneLayout';
import { layoutSpans } from './cameraScenes';
import { resolveAction, type ActionState } from '../core/actions';
import type { NodePose } from '../floor/floorLayout';
import { SceneDirector, easeInOutCubic, unionBox, type DirectorWorld, type Spotlight } from './sceneDirector';
import { drawSpotlight } from '../skin/spotlight';
import { TEXT_ANIM_VISIBLE, SLIDE_EM } from './textAnimation';
import { annotationDisplay, hiddenWhileEditing, type AnnotationDisplay } from './textTiming';
import { calloutFrame, calloutPath, inDrawOrder, mediaFrame, onCalloutRing } from './overlayEffects';
import { mediaStore } from './mediaStore';
import { FRAME_LIMITS, captionFont, captionRect, drawFrame, drawFrameCaption, frameHandles, pannedOffsets, toFrameLocal } from '../skin/mediaFrameSkin';
import type { SceneSpan } from './textTimeline';
import type { CustomIconLibrary } from '../skin/customIconLibrary';
import { annotationIcons, ANNOTATION_ICON_COLOR, ANNOTATION_DEFAULT_FONT_FAMILY } from '../skin/annotationIcons';
import { isAnimatedIcon, setIconAnimContext, resetIconAnimContext } from '../skin/animatedIcons';
import { NodeIconAnimator } from '../skin/iconAnimator';
import { NumberAnimator, numberStyleOf } from '../skin/numberAnimator';
import {
  CharacterDirector,
  MOOD_BADGE,
  boardTone,
  NODE_CHARACTER_DEFAULT_SIZE,
  drawCharacter,
  findPicture,
  isMultiState,
  type CharacterFrame,
  type CharacterSources, type ReactiveSettings } from '../skin/reactiveCharacter';
import { CANVAS_THEMES, type CanvasBackground } from './theme';
import { formatPeso, currencySymbol, pesoToCentavos } from '../core/money';
import { CAMERA_SCENE_TRANSITION_DURATIONS_MS, zoomForViewport, type CameraScene, type CameraSceneTransitionKind, type CameraSceneTransitionSpeed } from './cameraScenes';

/** A fixed 0..1 for an item, to keep people on a path out of step. */
function itemSeed(id: string): number {
  let h = 0;
  for (let k = 0; k < id.length; k++) h = (h * 31 + id.charCodeAt(k)) | 0;
  return (Math.abs(h) % 997) / 997;
}

/** Falcon, 2026-09-05 ("no way to end the continuous lines... so im
 * proposing a path style... 'single path','polypath'"): which gesture
 * an armed Sketch tool uses. 'single' is the original one-continuous-
 * drag-equals-one-segment behavior (auto-completes on release, no
 * explicit end gesture) -- the sensible default, since requiring a
 * double-click/Enter to finish even a simple one-segment sketch was
 * the regression Falcon hit. 'polypath' is the click-to-place chain
 * gesture built for genuinely multi-segment sketches (double-click/
 * Enter/Escape to finish -- see finalizeSketchChain/cancelSketchChain).
 * A third 'arc' mode (three clicks as an arc's tangent points) was
 * proposed alongside these but explicitly deferred by Falcon as the
 * challenging one -- not implemented here. */
export type SketchStyle = 'single' | 'polypath';

/** TOOLS tab's Measure tool (Falcon, 2026-09-14): which kind of
 * reference point one end of a measurement actually landed on --
 * purely descriptive, shown in the live readout so the user can tell
 * "port to grid" from "center to center" at a glance. 'free' means
 * nothing was close enough to snap to; the raw cursor point was used
 * as-is. */
type MeasureSnapKind = 'port' | 'center' | 'boundary' | 'grid' | 'free';
interface MeasureSnap {
  point: Point;
  kind: MeasureSnapKind;
}

interface FluxCanvasProps {
  graph: GraphModel;
  floorLayout: FloorLayout;
  skinConfig: SkinConfig;
  /** OBJECTS registry (FBP011, 2026-09-05) — resolves each in-
   * flight item's `type` tag to a shape/size/color for
   * drawItemToken. Mutated directly like graph/floorLayout/
   * skinConfig (design doc §4.6), so editing a type in the
   * Objects manager is picked up on the very next animation
   * frame with no extra plumbing. */
  objectRegistry: ObjectRegistry;
  /** Fixed logic-tick interval — decoupled from render frame rate
   * (design doc §5.1). */
  tickIntervalMs?: number;
  /** Calendar speed for Economics nodes (logic seconds per day). */
  secondsPerDay?: number;

  /** Milestone 5: click-to-select. null = nothing selected. */
  selection: Selection | null;
  onSelect: (selection: Selection | null) => void;
  /** When set, the NEXT click on empty canvas places a new node of
   * this kind there instead of doing anything else (armed by the
   * node palette). */
  placementKind: NodeKind | null;
  onPlaceNode: (kind: NodeKind, worldPoint: Point) => void;
  /** Shift+drag from one node's body to another's to connect them.
   * Falcon, 2026-09-05 ("snap on those dots"): if the drag started or
   * ended precisely on a specific port dot, the 3rd argument carries
   * that exact anchor for that end — App.tsx honors it instead of
   * auto-picking the nearest free one, and rejects the connection
   * outright if that specific dot turns out to be taken. A body drop
   * with no precise dot under the cursor omits the corresponding
   * field, falling back to today's auto-pick behavior. The optional
   * 4th argument (Falcon, 2026-09-05: "I want to draw the selected
   * path directly ... no need to draw or sketch first") is set only
   * by the new armed-style drag-to-create gesture below — App.tsx
   * applies it to the new edge's skin in the same call, and omitting
   * it (a plain Shift+drag with nothing armed) leaves the edge at its
   * default style, unchanged from before. */
  onCreateEdge: (
    sourceNodeId: NodeId,
    targetNodeId: NodeId,
    explicitAnchors?: { sourceAnchor?: number; targetAnchor?: number },
    style?: EdgeStyle,
  ) => void;
  /** Falcon, 2026-09-05 ("a rejected connection... fails
   * completely silently"): fires with a short human-readable
   * reason whenever a connection attempt is rejected WITHOUT ever
   * calling onCreateEdge — today, only the "released precisely on
   * an already-taken port dot" case (App.tsx's handleCreateEdge
   * covers every other rejection reason itself, since it owns the
   * anchor/capacity checks). */
  onConnectionRejected?: (message: string) => void;
  /** The scene whose layout is being edited: drags write to it, not to the board. */
  layoutEditSceneId?: string | null;
  /** The scene picked in the list; its layout is shown while nothing plays. */
  selectedSceneId?: string | null;
  /** A drag while editing a scene layout moved this element (node id or `a:<id>`). */
  onLayoutChange?: (key: string, patch: ElementOverride) => void;
  /** Docking (design doc §5.6, 2026-09-09 — "attaching the node
   * without needing to add a path in between"): fires when a plain
   * single-node drag is released within snapping distance of a
   * compatible node's free facing anchor pair (isDockCompatible,
   * checked here just to decide whether to search for a slot at all —
   * App.tsx's handleDockNodes re-derives and validates everything
   * before actually creating anything, same "FluxCanvas proposes,
   * App.tsx owns the real GraphModel mutation + rejection checks"
   * split every other gesture here already follows). `dir` is the
   * compass direction (skin/octagon.ts's convention) FROM
   * targetNodeId TOWARD movingNodeId, worked out from wherever the
   * node actually landed — App.tsx no longer moves the node to
   * dockedPosition's exact slot (2026-09-14, "normal positioning"),
   * `dir` now only decides which anchor the resulting edge/seam
   * attaches to on each side. */
  onDockNodes?: (movingNodeId: NodeId, targetNodeId: NodeId, dir: number) => void;
  /** Move/delete/snap feature set: when true, a dragged node's
   * position is rounded to the nearest grid line as it moves (App.tsx
   * owns the toggle — header button + F8 shortcut). */
  snapToGrid: boolean;
  /** World-space spacing between grid lines — also the quantum
   * snap-to-grid rounds to. App.tsx owns this as an editable canvas
   * setting (properties panel's Canvas & Simulation section). */
  gridSpacing: number;
  /** PATHS palette: when set, the next click on an EXISTING edge
   * applies this style to it instead of selecting it (armed by
   * PathPalette — mirrors placementKind's node-creation flow). */
  armedEdgeStyle: EdgeStyle | null;
  onApplyEdgeStyle: (edgeId: EdgeId, style: EdgeStyle) => void;
  /** Reports RUN/HOLD state changes so App.tsx's bottom-bar Play/Pause
   * button can mirror it — the actual toggle lives here via
   * FluxCanvasHandle (an imperative ref), since the driver instance is
   * only created inside this component's own effect. */
  onRunningChange?: (isRunning: boolean) => void;

  /** Planning sketches (Falcon, 2026-09-03: "draw paths without
   * really needing node... give freedom to users to plan the paths")
   * — visual scratch lines, not real GraphModel edges, UNLESS/UNTIL
   * converted into one. Mutated directly like graph/floorLayout/
   * skinConfig, so adding or updating one doesn't need to re-run this
   * component's setup effect. */
  sketchLayer: SketchLayer;
  /** When true, the next drag on the canvas draws a new sketch instead
   * of doing anything else (armed by PathPalette, mirrors
   * placementKind/armedEdgeStyle's arm-then-act flow). Falcon,
   * 2026-09-05: either end now snaps onto a real port when the drag
   * starts or ends near one — see onCreateSketch below. */
  sketchArmed: boolean;
  /** See SketchStyle above. Defaults to 'single' at the call site
   * (App.tsx) so a project that predates this toggle keeps the old
   * one-drag behavior with no code changes needed. */
  sketchStyle: SketchStyle;
  /** Falcon, 2026-09-05: a sketch can pin either end to a real node's
   * port (fromAttachment/toAttachment, null/omitted for a floating
   * point) — App.tsx books the anchor in FloorLayout's shared
   * reservation pool so the sketch genuinely holds that port. */
  onCreateSketch: (
    points: Point[],
    segments: SketchSegment[],
    fromAttachment?: SketchAttachment | null,
    toAttachment?: SketchAttachment | null,
  ) => void;

  /** INSERT tab (Falcon, 2026-09-09): free-floating icon+label
   * annotations, dragged from the ribbon and dropped on the canvas —
   * pure UI scratch, no simulation meaning. Mutated directly like
   * sketchLayer (design doc §4.6's "single source of truth"
   * convention), so App.tsx never needs a move callback -- only
   * creation (a native HTML5 drag-and-drop, which App.tsx alone can
   * generate an id for) round-trips through a prop. */
  annotationLayer: AnnotationLayer;
  /** A plain click landed on bare locked map, which lets it through. */
  onLockedBackdropClick: () => void;
  onDropAnnotation: (
    payload:
      | { kind: 'icon'; icon: AnnotationIconKind }
      | { kind: 'text' }
      | { kind: 'calendar' }
      | { kind: 'callout' }
      | { kind: 'walkway'; surface?: Surface }
      | { kind: 'office' }
      | { kind: 'custom'; customIconId: string },
    worldPoint: Point,
  ) => void;
  /** Falcon, 2026-09-09 ("import svgs or images for user custom"):
   * shared, app-wide library a 'custom'-kind annotation's
   * `customIconId` looks up into — mutated directly like every other
   * store here, read fresh every render loop. */
  customIconLibrary: CustomIconLibrary;
  /** The Timeline clock: decides which timelined annotations are on and
   * how far into their animation (textTiming.ts) -- read fresh every
   * render loop, same "stable service object" convention as
   * annotationLayer/sketchLayer above. */
  overlayClock: OverlayClock;
  /** Timeline cues, for what is revealed or hidden at the playhead. */
  cues?: readonly TimelineCue[];
  /** Read each frame while a smart scene holds the camera. */
  cameraScenes: CameraScene[];
  /** When each camera scene runs on that clock, for scene-following text. */
  sceneSpans: readonly SceneSpan[];

  /** FBP014 (2026-09-05): while armed, an empty-canvas drag draws a
   * marquee (rubber-band select) instead of panning, and clicking a
   * node toggles it into/out of the current multi selection instead
   * of replacing it -- mirrors sketchArmed's arm-then-act flow, but
   * the "act" is building up onSelect's Selection rather than a
   * single one-shot mutation. Mutually exclusive with every other
   * arm state (App.tsx). Once a multi selection exists, dragging any
   * of its members moves the whole group together -- that part
   * works whether or not this is still armed. */
  multiSelectArmed: boolean;
  /** Which kind the armed Multi-select tool's marquee (and, for
   * 'nodes'/'all', click-to-toggle) is scoped to (Falcon, 2026-09-05:
   * "the multiselect is the selection base on the highlighted area or
   * selected area" -- every ribbon quick-select pick, including
   * "Select all", arms this tool rather than grabbing everything of
   * that kind project-wide; 'all' just means no kind restriction on
   * the box). A box that also crosses a node while this is 'paths',
   * say, simply ignores that node -- only the active kind(s) join
   * the selection. */
  quickSelectFilter: 'all' | 'nodes' | 'paths' | 'sketches';
  /** FBP016 (2026-09-06): the ribbon MODIFY group's Move/Rotate
   * tools -- replaces the old Pan tool's slot (Falcon: "remove the
   * redundant pan/hand on modify section" -- an empty-canvas drag
   * already pans for free without arming anything). While either is
   * armed AND the current selection is a single path or sketch, ANY
   * drag reshapes that selection's interior curve points (its two
   * true endpoints never move) instead of doing anything else --
   * regardless of what's under the cursor, same "arm a mode"
   * convention Pan had. A no-op drag (nothing valid selected yet)
   * falls through to ordinary click-to-select/pan below. */
  moveArmed: boolean;
  rotateArmed: boolean;

  /** TOOLS tab's Measure tool (Falcon, 2026-09-14: "i want to develop
   * first in the tool tab to measure the distance between node ...
   * like a ruler to measure or make accurate references", confirmed
   * via AskUserQuestion): a transient tape-measure -- mirrors
   * sketchArmed's arm-then-drag flow exactly (ANY drag start is
   * accepted, snapping the touched end onto the nearest port/node-
   * center/node-body-edge/grid-point within a screen-pixel radius, or
   * the raw cursor point if nothing's close enough), except nothing
   * is ever created: the line and its live readout (distance, dx/dy,
   * angle, screen px) are drawn purely as an overlay and vanish on
   * release. Mutually exclusive with every other arm state
   * (App.tsx). */
  measureArmed: boolean;

  /** Falcon, 2026-09-04: "settings on VIEW for workspace theme or
   * background color" -- which preset paints the canvas background +
   * grid lines. App.tsx owns the state (persisted per-project via
   * CanvasSettings.canvasBackground); defaults to 'white' if unset. */
  canvasBackground?: CanvasBackground;
  /** Draw the background grid (View tab); default true. */
  showGrid?: boolean;
  skyCity?: boolean;
  /** Days per column for sections graphs that follow the project. */
  graphPeriod?: number;
  /** How graphs that follow the project label their columns. */
  graphAxis?: ProjectAxis;
  /** While paused, also draw timed items that are off their window, dimmed.
   * Off by default: they are hidden unless selected. */
  showGhosts?: boolean;
  /** Live world-space cursor position for StatusBar's coordinate
   * readout -- reported on every hover move, null when the pointer
   * leaves the canvas. Purely a display feed; doesn't affect any
   * interaction logic below. */
  onCursorWorldPositionChange?: (point: Point | null) => void;
  /** VIEW tab toggle (Falcon, 2026-09-10: "toggle off option for path
   * direction") -- when false, hides every path's direction arrowhead
   * (both real paths' drawPathDirectionArrow and in-progress sketch
   * legs' drawStraightDirectionArrow, the same visual language). Pure
   * display preference, same App.tsx-owned pattern as snapToGrid;
   * defaults to true so existing behavior is unchanged. */
  showPathDirection?: boolean;
  /** 2026-10-28: aspect ratio (w/h) of the export frame, or undefined for
   * "Match window". When the canvas changes size (e.g. the bottom
   * timeline opens), the camera zoom is rescaled so the same content stays
   * framed inside that frame instead of the view silently changing. */
  frameRatio?: number;
  /** Called at the start of every rendered frame, before drawing. */
  onFrame?: () => void;
  /** Playback has reached a node's sound: a source sending an item, any
   * other node taking one in. `cameraNearness` is how well the camera sees
   * it, 0..1. */
  onNodeSound?: (nodeId: string, cameraNearness: number) => void;
  /** The camera each frame, for the status bar. `zoom` is as in a 1080p
   * video; `nearness` is for a selected node that has a sound. */
  onViewChange?: (view: { x: number; y: number; zoom: number; nodeId?: string; nearness?: number }) => void;
  /** Presentation preview: editing aids hidden, dragging only pans. */
  preview?: boolean;
  /** 2026-10-28: global switch for the red stuck-token warning on nodes
   * (each node also has its own "Show warning" setting). Default on. */
  showNodeWarnings?: boolean;
}

/** Imperative handle (App.tsx's Play/Pause button lives in the bottom
 * bar, outside this component, but the sim driver it controls is only
 * ever created inside FluxCanvas's own effect).
 *
 * getCameraSnapshot/jumpToCamera (2026-09-15, Camera Scenes — Falcon:
 * "camera position and zoom only ... when i click multiple scenes i
 * will just get navigated to that exact view"): same shape as
 * toggleRunning above -- the live `Camera` instance is also only ever
 * created inside this component's own effect (never previously reached
 * by anything outside FluxCanvas, since nothing needed to before this),
 * so App.tsx's "save current view" / "jump to scene" actions need
 * their own pair of imperative methods to reach it. Returns null
 * before the effect has run (camera doesn't exist yet) -- App.tsx's
 * callers already no-op on that, same as every other ref call here.
 *
 * jumpToCamera's optional `transition` (second pass, same day —
 * Falcon: "each scene will have the animation kind of transition
 * cause by default its so snappy and quick but i want to have an
 * option like smooth transition with speed") -- omitted or
 * `{kind:'instant'}` is the original straight assignment (no per-frame
 * work at all, so every pre-existing caller is still exactly as cheap
 * as before); `{kind:'smooth', speed}` instead arms `cameraTweenRef`
 * below and lets the render loop's own `frame()` ease the camera there
 * over a few frames -- see the tween block right after `elapsedMs` is
 * computed. */
export interface FluxCanvasHandle {
  toggleRunning: () => void;
  /** Current simulation (day, tokens, counters) for saving. */
  getSimState: () => SimSnapshot | null;
  /** Restore a saved simulation; undefined = reset to day 1. */
  setSimState: (state: SimSnapshot | undefined) => void;
  /** Tells a Market Agent or Order Book to do something on the next tick. */
  commandNode: (nodeId: NodeId, verb: MarketVerb | PaceVerb) => void;
  /** A node's live runtime state, for panels that read it out. */
  getNodeState: (nodeId: NodeId) => Record<string, unknown> | undefined;
  getCameraSnapshot: () => { x: number; y: number; zoom: number; viewW: number; viewH: number } | null;
  /** Hands the camera to a smart scene until the user pans, zooms or clicks. */
  directScene: (sceneId: string, options: { blend: boolean; clock?: () => number }) => void;
  /** Restarts the simulation from day 1 and runs it forward this many ticks. */
  restartSim: (ticks: number, cues?: readonly ScheduledCue[]) => void;
  /** Timeline cues due now. */
  applyCueOps: (ops: readonly CueOp[]) => void;
  /** Cues for the sim to fire on its own ticks; [] clears them. */
  setCueSchedule: (cues: readonly ScheduledCue[]) => void;
  /** Restores the sim to a point on the Timeline, from kept snapshots. */
  seekSim: (plan: Pick<SimSeek, 'tick' | 'schedule' | 'marks'>) => void;
  /** Holds a running simulation; true if this call was what held it. */
  holdSim: () => boolean;
  /** The drawing canvas itself (for video export). */
  getCanvas: () => HTMLCanvasElement | null;
  /** Record mode: render at the export's own resolution with editing aids
   * hidden. null returns to the normal editing view. */
  setCapture: (format: VideoFormat | null) => void;
  /** Fast offline export: stops the live render loop so frames can be drawn by hand... */
  beginOffline: () => void;
  /** ...one at a time with a virtual timestamp (ms, the same clock as `timeSource`)... */
  renderFrameAt: (ms: number) => void;
  /** Plays one reveal on its own: a node id, `a:<annotation id>` or `e:<edge id>`. */
  previewReveal: (key: string) => void;
  /** ...and puts the live render loop back. */
  endOffline: () => void;
  jumpToCamera: (
    x: number,
    y: number,
    zoom: number,
    transition?: { kind: CameraSceneTransitionKind; speed?: CameraSceneTransitionSpeed },
    /** Canvas size the scene was saved at; its zoom is rescaled to the current size. */
    savedView?: { w: number; h: number },
  ) => void;
}

/** How long the spotlight takes to fade in or out. */
const SPOTLIGHT_FADE_MS = 220;
/** How faint something hidden stays on a paused board, so it can still be edited. */
const HIDDEN_GHOST_ALPHA = 0.25;
/** Ceiling on re-running the simulation for a single-scene recording. */
const MAX_FAST_FORWARD_TICKS = 100_000;
const CLICK_MOVE_THRESHOLD_PX = 5;
const EDGE_HIT_TOLERANCE_PX = 12;
/** Screen-space radius (px, before dividing by camera.zoom) within
 * which a drag "snaps" onto a specific port dot — precise targeting
 * for new paths/sketches (Falcon, 2026-09-05). Kept in screen space
 * so the snap feels the same size at any zoom level. */
const PORT_SNAP_RADIUS_PX = 14;
/** Falcon, 2026-09-05 ("there is no way i can snap a sketch to a
 * node's port"): sketches get a more generous snap radius than
 * wires/style-drawn paths -- there's no live GraphModel edge at
 * stake if a sketch misses (PropertiesPanel's per-end "Pin" button
 * covers a miss anyway), so it's worth trading a little precision
 * for it being noticeably easier to actually land a snap while
 * sketching. */
const SKETCH_PORT_SNAP_RADIUS_PX = 22;
/** Docking (design doc §5.6, 2026-09-09): screen-space radius within
 * which releasing a plain single-node drag near a compatible node's
 * dockedPosition counts as a dock, same "screen space so it feels the
 * same at any zoom" reasoning as the port-snap radii above. Bigger
 * than a port dot's own snap radius since the target here is a whole
 * node-sized slot, not a small dot.
 *
 * Revised 2026-09-14 ("normal positioning" docking change): this is
 * now purely a PROXIMITY test — is the drop close enough to
 * dockedPosition's slot to register as a dock at all — not a snap
 * distance the node actually gets moved by. The node stays wherever
 * it was dropped; see App.tsx's handleDockNodes. */
const DOCK_SNAP_RADIUS_PX = 30;
/** Falcon, 2026-09-14 ("still dock ... just enough to maintain the
 * positioning or normal positioning"): the real body-to-body gap
 * (bodyGap) beyond which a docked pair's connector seam stops being
 * drawn — one full NODE_RADIUS, chosen because it's an existing,
 * already-meaningful distance (not a fresh arbitrary number) and
 * comfortably smaller than DOCK_SNAP_RADIUS_PX's own world-space
 * catch radius at ordinary zoom levels, so a pair right at the edge
 * of counting as "docked" at all doesn't get a seam plate stretched
 * across visible dead space. Docking's other effects — group-move,
 * wiring — never depended on the seam and are unaffected either way. */
const DOCK_SEAM_MAX_GAP = NODE_RADIUS;
/** Falcon, 2026-09-14 (TOOLS tab's Measure tool): screen-space radius
 * within which each end of a measure drag snaps onto the nearest
 * candidate reference point — a port dot, a node's own center, its
 * real octagon body edge, or a grid intersection, whichever of those
 * four is actually closest, mirroring PORT_SNAP_RADIUS_PX's own
 * "screen space so it feels the same at any zoom" reasoning. Falls
 * back to the raw cursor point ("Free (no snap)", confirmed via
 * AskUserQuestion) once nothing qualifies. */
const MEASURE_SNAP_RADIUS_PX = 18;
/** Falcon, 2026-09-09 (INSERT tab): screen-space click/drag radius
 * around an annotation's icon -- kept in screen space, like
 * PORT_SNAP_RADIUS_PX, so it feels the same size at any zoom level. */
const ANNOTATION_HIT_RADIUS_PX = 16;
/** World-space size an annotation's icon glyph renders at, before
 * camera.zoom scaling -- roughly matches a node's own icon size. */
const ANNOTATION_ICON_SIZE = 18;

/** True when an icon at `at`, with its label, cannot reach into `bounds`. The
 * reach is generous: a label under the icon and any badge or selection ring. */
function offCamera(at: Point, iconSize: number, bounds: { minX: number; maxX: number; minY: number; maxY: number }): boolean {
  const reach = Math.max(iconSize * 4, 240);
  return at.x < bounds.minX - reach || at.x > bounds.maxX + reach || at.y < bounds.minY - reach || at.y > bounds.maxY + reach;
}
/** Generous half-extent of a text box: its longest line at a wide glyph width, or its stacked lines. */
function textReach(label: string, fontSize: number): number {
  const lines = label.split('\n');
  const longest = lines.reduce((m, l) => Math.max(m, l.length), 0);
  return (Math.max(longest * 0.75, lines.length * 1.5) * fontSize) / 4;
}
/** Node kinds drawn with a resizable chart card beside them. */
const hasChartCard = (kind: NodeKind): boolean => kind === 'orderbook' || kind === 'progress' || kind === 'fx';
/** Calendar asset (display-only month grid): default WORLD width, and
 * its height derived from the width (header + 5 rows of 7 columns). */
const CALENDAR_DEFAULT_WIDTH = 160;
function calendarSize(a: { iconSize?: number }): { w: number; h: number } {
  const w = a.iconSize ?? CALENDAR_DEFAULT_WIDTH;
  return { w, h: w * 0.9086 };
}
/** Falcon, 2026-09-09 ("adding font size (to lock the sizing)"):
 * default WORLD-space point size for an annotation's text (its own
 * label, or a text box's whole content) when it hasn't set its own
 * fontSize -- multiplied by camera.zoom at render time, exactly like
 * NODE_RADIUS/ANNOTATION_ICON_SIZE, so text zooms consistently with
 * every other on-canvas size instead of staying a fixed screen pixel
 * size while the rest of the graph scales around it. */
const ANNOTATION_DEFAULT_FONT_SIZE = 14;
const ANNOTATION_DEFAULT_COLOR = '#1f2430';
/** Falcon, 2026-09-16 ("the text like overlays with timeframe"): while
 * editing a paused board, an annotation outside its time window is drawn
 * at this opacity so it stays findable/editable while scrubbing to a different moment on the
 * overlay clock -- same "never render as nothing" spirit as a missing
 * custom-icon library entry elsewhere in this file. */
const ANNOTATION_OUTSIDE_TIMEFRAME_ALPHA = 0.28;

/** Handle centres of a selected screen caption. */
function captionHandles(box: { x: number; y: number; w: number; h: number }): { width: Point; size: Point } {
  return { width: { x: box.x + box.w + 7, y: box.y + box.h / 2 }, size: { x: box.x + box.w + 7, y: box.y + box.h } };
}
const CAPTION_HANDLE_HIT_PX = 9;

/** Draws centred lines; `reveal` < 1 types them out left to right while
 * each line keeps its final place. */
function drawTextLines(ctx: CanvasRenderingContext2D, lines: string[], centre: Point, lineHeight: number, reveal: number): void {
  const total = lines.reduce((n, l) => n + l.length, 0);
  let left = reveal < 1 ? Math.max(1, Math.floor(total * reveal + 1e-9)) : total;
  lines.forEach((line, i) => {
    const y = centre.y + (i - (lines.length - 1) / 2) * lineHeight;
    if (left >= line.length) {
      ctx.fillText(line, centre.x, y);
    } else if (left > 0) {
      ctx.save();
      ctx.textAlign = 'left';
      ctx.fillText(line.slice(0, left), centre.x - ctx.measureText(line).width / 2, y);
      ctx.restore();
    }
    left -= line.length;
  });
}

/** Builds a canvas `font` string from an annotation's own formatting
 * (Falcon, 2026-09-09: "adding font size... font style, type
 * (bold,itallic)") at the given world-to-screen zoom -- the ONE place
 * that turns those fields into something ctx.font understands, so the
 * text-kind and icon-label render paths (and hit-testing, for the
 * matching size) can never drift out of sync with each other. */
function annotationFont(annotation: Annotation, zoom: number): string {
  const px = Math.max(4, (annotation.fontSize ?? ANNOTATION_DEFAULT_FONT_SIZE) * zoom);
  const weight = annotation.bold ? '700' : '600';
  const style = annotation.italic ? 'italic ' : '';
  const family = annotation.fontFamily ?? ANNOTATION_DEFAULT_FONT_FAMILY;
  return `${style}${weight} ${px}px ${family}`;
}
/** Falcon, 2026-09-05 ("Click to place each point... double-click...
 * to finish the chain"): two clicks land inside this window (ms) AND
 * within CLICK_MOVE_THRESHOLD_PX*2 of each other to count as a
 * double-click that FINISHES a multi-segment sketch chain, instead of
 * committing a redundant extra waypoint on top of the last one.
 * Detected manually (not via the browser's native 'dblclick') so the
 * would-be-redundant second point never gets committed in the first
 * place. */
const SKETCH_DOUBLE_CLICK_MS = 400;
/** A backdrop's corner handles: size, and how near a press must land. */
const BACKDROP_HANDLE_SCALE = 1.35;
const BACKDROP_HANDLE_REACH_PX = 14;
/** Endpoint-dot colors for a live wire/sketch drag preview (Falcon,
 * 2026-09-05: red at the fixed origin/outgoing end, green at the
 * moving head/incoming end). Previously shared with a per-node port-
 * dot coloring scheme that was tried and then reverted the same day —
 * this is now the only place these colors are used. */
const ANCHOR_ROLE_COLOR = { out: '#ff5d5d', in: '#2ecc71' };

/**
 * Milestone 4 (skin layer) + Milestone 5 (selection, node placement,
 * body-to-body wiring, drag-to-move, lock, delete, snap-to-grid —
 * design doc §9 step 5, minimal-chrome scope per FBP008's resolution)
 * wired into the canvas.
 *
 * Floor-layer geometry/camera (Milestone 2), the full node registry
 * (Milestone 3) and the skin render stack (Milestone 4) are unchanged
 * by this — this file only adds pointer INTERACTION on top of what
 * was already being painted.
 *
 * FBP014 (2026-09-05): the ribbon's MODIFY group's remaining three
 * placeholders -- Multi-select (marquee drag + click-to-toggle,
 * building a Selection {type:'multi'}), Duplicate (App.tsx-only, no
 * canvas interaction of its own), and Pan (forces every drag to pan
 * regardless of what's under the cursor) -- are real now. Once a
 * multi selection exists, dragging any of its members moves the
 * whole group together as one hard-blocked unit, whether or not the
 * multi-select tool is still armed.
 */

export const FluxCanvas = forwardRef<FluxCanvasHandle, FluxCanvasProps>(function FluxCanvas(
  {
    graph,
    floorLayout,
    skinConfig,
    objectRegistry,
    tickIntervalMs = 400,
    secondsPerDay = 1,
    selection,
    onSelect,
    placementKind,
    onPlaceNode,
    onCreateEdge,
    onConnectionRejected,
    layoutEditSceneId,
    selectedSceneId,
    onLayoutChange,
    onDockNodes,
    snapToGrid,
    gridSpacing,
    armedEdgeStyle,
    onApplyEdgeStyle,
    onRunningChange,
    sketchLayer,
    sketchArmed,
    sketchStyle,
    onCreateSketch,
    annotationLayer,
    onDropAnnotation,
    onLockedBackdropClick,
    customIconLibrary,
    overlayClock,
    cues,
    cameraScenes,
    sceneSpans,
    multiSelectArmed,
    quickSelectFilter,
    moveArmed,
    rotateArmed,
    measureArmed,
    canvasBackground = 'white',
    showGrid = true,
    skyCity = false,
    graphPeriod = 1,
    graphAxis,
    showGhosts = false,
    onCursorWorldPositionChange,
    showPathDirection = true,
    frameRatio,
    showNodeWarnings = true,
    onFrame,
    onNodeSound,
    onViewChange,
    preview = false,
  },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cuesRef = useRef<readonly TimelineCue[]>([]);
  cuesRef.current = cues ?? [];
  /** Reveals being tried out, by key, with when each started. */
  const revealPreviewRef = useRef(new Map<string, number>());
  function previewReveal(key: string): void {
    const id = key.startsWith('e:') ? routeKey(graph, key.slice(2)) : key;
    revealPreviewRef.current.set(id, nowMs());
  }
  const driverRef = useRef<InterpolatedSimDriver | null>(null);
  // Camera Scenes (2026-09-15): same "created inside the effect, reached
  // from outside via a ref" bridge driverRef already uses for
  // toggleRunning below.
  const cameraRef = useRef<Camera | null>(null);
  // Smooth-transition tween state (2026-09-15, second pass) — set by
  // jumpToCamera when a scene's transition is 'smooth', consumed and
  // cleared by frame()'s own tween block once it reaches t>=1 (or
  // immediately replaced/cleared by the next jumpToCamera call, instant
  // or smooth). A plain ref, not React state — this is per-frame-read
  // camera-position bookkeeping, exactly like `camera` itself, so it
  // has no business triggering a re-render.
  const cameraTweenRef = useRef<{
    fromX: number;
    fromY: number;
    fromZoom: number;
    toX: number;
    toY: number;
    toZoom: number;
    startMs: number;
    durationMs: number;
  } | null>(null);

  // Interaction props change far more often than the sim/graph setup
  // (every click) — routing them through refs keeps them out of the
  // main effect's dependency array, so selecting something doesn't
  // tear down and recreate the SimEngine/driver.
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const placementKindRef = useRef(placementKind);
  placementKindRef.current = placementKind;
  const onPlaceNodeRef = useRef(onPlaceNode);
  onPlaceNodeRef.current = onPlaceNode;
  const onCreateEdgeRef = useRef(onCreateEdge);
  onCreateEdgeRef.current = onCreateEdge;
  const onConnectionRejectedRef = useRef(onConnectionRejected);
  onConnectionRejectedRef.current = onConnectionRejected;
  const onDockNodesRef = useRef(onDockNodes);
  onDockNodesRef.current = onDockNodes;
  const snapToGridRef = useRef(snapToGrid);
  snapToGridRef.current = snapToGrid;
  const gridSpacingRef = useRef(gridSpacing);
  gridSpacingRef.current = gridSpacing;
  const armedEdgeStyleRef = useRef(armedEdgeStyle);
  armedEdgeStyleRef.current = armedEdgeStyle;
  const onApplyEdgeStyleRef = useRef(onApplyEdgeStyle);
  onApplyEdgeStyleRef.current = onApplyEdgeStyle;
  const onRunningChangeRef = useRef(onRunningChange);
  onRunningChangeRef.current = onRunningChange;
  const sketchArmedRef = useRef(sketchArmed);
  sketchArmedRef.current = sketchArmed;
  const sketchStyleRef = useRef(sketchStyle);
  sketchStyleRef.current = sketchStyle;
  const onCreateSketchRef = useRef(onCreateSketch);
  onCreateSketchRef.current = onCreateSketch;
  const onDropAnnotationRef = useRef(onDropAnnotation);
  onDropAnnotationRef.current = onDropAnnotation;
  const onLockedBackdropClickRef = useRef(onLockedBackdropClick);
  onLockedBackdropClickRef.current = onLockedBackdropClick;
  const multiSelectArmedRef = useRef(multiSelectArmed);
  multiSelectArmedRef.current = multiSelectArmed;
  const quickSelectFilterRef = useRef(quickSelectFilter);
  quickSelectFilterRef.current = quickSelectFilter;
  const moveArmedRef = useRef(moveArmed);
  moveArmedRef.current = moveArmed;
  const rotateArmedRef = useRef(rotateArmed);
  rotateArmedRef.current = rotateArmed;
  const measureArmedRef = useRef(measureArmed);
  measureArmedRef.current = measureArmed;
  const secondsPerDayRef = useRef(secondsPerDay);
  secondsPerDayRef.current = secondsPerDay;
  const canvasBackgroundRef = useRef(canvasBackground);
  canvasBackgroundRef.current = canvasBackground;
  const showGridRef = useRef(showGrid);
  showGridRef.current = showGrid;
  const skyCityRef = useRef(skyCity);
  skyCityRef.current = skyCity;
  const graphPeriodRef = useRef(graphPeriod);
  graphPeriodRef.current = graphPeriod;
  const graphAxisRef = useRef(graphAxis);
  graphAxisRef.current = graphAxis;
  const showGhostsRef = useRef(showGhosts);
  showGhostsRef.current = showGhosts;
  const onCursorWorldPositionChangeRef = useRef(onCursorWorldPositionChange);
  onCursorWorldPositionChangeRef.current = onCursorWorldPositionChange;
  const showPathDirectionRef = useRef(showPathDirection);
  showPathDirectionRef.current = showPathDirection;
  const frameRatioRef = useRef(frameRatio);
  frameRatioRef.current = frameRatio;
  const directorRef = useRef(new SceneDirector());
  const cameraScenesPropRef = useRef(cameraScenes);
  cameraScenesPropRef.current = cameraScenes;
  const layoutEditRef = useRef(layoutEditSceneId);
  layoutEditRef.current = layoutEditSceneId;
  const selectedSceneRef = useRef(selectedSceneId);
  selectedSceneRef.current = selectedSceneId;
  const onLayoutChangeRef = useRef(onLayoutChange);
  onLayoutChangeRef.current = onLayoutChange;
  const onFrameRef = useRef(onFrame);
  onFrameRef.current = onFrame;
  const onNodeSoundRef = useRef(onNodeSound);
  onNodeSoundRef.current = onNodeSound;
  const onViewChangeRef = useRef(onViewChange);
  onViewChangeRef.current = onViewChange;
  const previewRef = useRef(preview);
  previewRef.current = preview;
  const sceneSpansRef = useRef(sceneSpans);
  sceneSpansRef.current = sceneSpans;
  const zoomEaseRef = useRef(new ZoomEase());
  const captureRef = useRef<VideoFormat | null>(null);
  /** True while a fast offline export steps the render loop itself. */
  const offlineRef = useRef(false);
  const offlineControlRef = useRef<{ pause: () => void; step: (ms: number) => void; resume: () => void } | null>(null);
  const resizeRef = useRef<() => void>(() => {});
  function setCapture(format: VideoFormat | null): void {
    captureRef.current = format;
    resizeRef.current();
  }
  const showNodeWarningsRef = useRef(showNodeWarnings);
  showNodeWarningsRef.current = showNodeWarnings;

  function toggleRunning(): void {
    const driver = driverRef.current;
    if (!driver) return;
    if (driver.isRunning()) {
      driver.pause();
    } else {
      driver.resume();
    }
    onRunningChangeRef.current?.(driver.isRunning());
  }

  // Camera Scenes (2026-09-15) — "save current view" reads the live
  // camera; "jump to scene" writes straight into it, the exact same
  // plain-mutation pattern pan()/zoomAt() already use elsewhere in this
  // file. Both are instant (no easing) per Falcon's own pick for this
  // first, smallest slice of the camera feature — see cameraScenes.ts.
  function getCameraSnapshot(): { x: number; y: number; zoom: number; viewW: number; viewH: number } | null {
    const camera = cameraRef.current;
    const canvas = canvasRef.current;
    if (!camera || !canvas) return null;
    return { x: camera.x, y: camera.y, zoom: camera.zoom, viewW: canvas.clientWidth, viewH: canvas.clientHeight };
  }
  function jumpToCamera(
    x: number,
    y: number,
    zoom: number,
    transition?: { kind: CameraSceneTransitionKind; speed?: CameraSceneTransitionSpeed },
    savedView?: { w: number; h: number },
  ): void {
    const camera = cameraRef.current;
    if (!camera) return;
    zoomEaseRef.current.cancel();
    directorRef.current.release();
    // A scene saved at a different canvas size (timeline open vs closed)
    // is rescaled so it frames the same content in the export frame.
    const canvasEl = canvasRef.current;
    if (savedView && canvasEl) {
      zoom = zoomForViewport(zoom, savedView, { w: canvasEl.clientWidth, h: canvasEl.clientHeight }, frameRatioRef.current);
    }
    if (!transition || transition.kind === 'instant') {
      // Cancels any tween still in flight from a previous smooth jump
      // -- an instant jump always means "there right now", never
      // "finish easing toward the old target first".
      cameraTweenRef.current = null;
      camera.x = x;
      camera.y = y;
      camera.zoom = zoom;
      return;
    }
    cameraTweenRef.current = {
      fromX: camera.x,
      fromY: camera.y,
      fromZoom: camera.zoom,
      toX: x,
      toY: y,
      toZoom: zoom,
      startMs: nowMs(),
      durationMs: CAMERA_SCENE_TRANSITION_DURATIONS_MS[transition.speed ?? 'normal'],
    };
  }

  // Exposes RUN/HOLD control (and now Camera Scenes) to App.tsx —
  // recreated every render (no deps array) rather than memoized, so it
  // always calls the current closures; this handle is called rarely (one
  // click at a time), so there's no cost to skipping memoization here.
  const engineRef = useRef<SimEngine | null>(null);
  // Survives engine re-creation (e.g. tick-interval change on load).
  const pendingSimRef = useRef<SimSnapshot | undefined>(undefined);
  function getSimState(): SimSnapshot | null {
    return engineRef.current ? engineRef.current.exportState() : (pendingSimRef.current ?? null);
  }
  function setSimState(state: SimSnapshot | undefined): void {
    pendingSimRef.current = state;
    const engine = engineRef.current;
    if (engine) {
      if (state) engine.importState(state);
      else engine.resetState();
      driverRef.current?.resync();
    }
  }
  function commandNode(nodeId: NodeId, verb: MarketVerb | PaceVerb): void {
    engineRef.current?.commandNode(nodeId, verb);
  }
  function getNodeState(nodeId: NodeId) {
    return engineRef.current?.getNodeState(nodeId);
  }

  function directScene(sceneId: string, options: { blend: boolean; clock?: () => number }): void {
    const camera = cameraRef.current;
    if (!camera) return;
    zoomEaseRef.current.cancel();
    cameraTweenRef.current = null;
    directorRef.current.start(sceneId, { ...options, from: { x: camera.x, y: camera.y, zoom: camera.zoom } });
  }
  function applyCueOps(ops: readonly CueOp[]): void {
    for (const op of ops) {
      if (op.type === 'apply') engineRef.current?.applyCue(op.key, op.action, op.value);
      else engineRef.current?.releaseCue(op.key, op.group);
    }
    driverRef.current?.dropRemoved();
  }
  const simTimelineRef = useRef(new SimTimeline());
  function seekSim(plan: Pick<SimSeek, 'tick' | 'schedule' | 'marks'>): void {
    const engine = engineRef.current;
    if (!engine) return;
    const key = JSON.stringify([graph.getAllNodes(), graph.getAllEdges(), plan.schedule, secondsPerDayRef.current, objectRegistry.list().map((t) => [t.id, t.size])]);
    simTimelineRef.current.seek(engine, { ...plan, tick: Math.min(plan.tick, MAX_FAST_FORWARD_TICKS), key, itemSizeOf: (type) => objectRegistry.resolve(type).size });
    driverRef.current?.resync();
  }
  function holdSim(): boolean {
    if (!driverRef.current?.isRunning()) return false;
    toggleRunning();
    return true;
  }
  function setCueSchedule(cues: readonly ScheduledCue[]): void {
    engineRef.current?.setCueSchedule(cues);
  }
  function restartSim(ticks: number, cues: readonly ScheduledCue[] = []): void {
    setCueSchedule(cues);
    setSimState(undefined);
    const engine = engineRef.current;
    if (!engine) return;
    // Cues at 0:00 are on the board before anything moves.
    engine.applyDueCues();
    if (!(ticks > 0)) return;
    for (let i = 0; i < Math.min(ticks, MAX_FAST_FORWARD_TICKS); i++) engine.tick(1, (type) => objectRegistry.resolve(type).size);
    engine.applyDueCues();
    driverRef.current?.resync();
  }

  useImperativeHandle(ref, () => ({ directScene, restartSim, applyCueOps, setCueSchedule, seekSim, holdSim, getNodeState, commandNode, getSimState, setSimState, toggleRunning, getCameraSnapshot, jumpToCamera, setCapture, getCanvas: () => canvasRef.current, beginOffline: () => offlineControlRef.current?.pause(), renderFrameAt: (ms: number) => offlineControlRef.current?.step(ms), previewReveal, endOffline: () => offlineControlRef.current?.resume() }));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let ctx = canvas.getContext('2d');
    if (!ctx) return;

    const engine = new SimEngine(graph);
    engine.secondsPerDayProvider = () => secondsPerDayRef.current;
    /** The paths and chamber nodes workers go between. */
    const commuteBoard = (): Board => ({
      walkways: annotationLayer.getAll().flatMap((a) => (a.walkway ? [{ ...a.walkway, id: a.id, position: a.position }] : [])),
      stations: graph.getAllNodes().flatMap((n) => {
        const position = n.kind === 'station' ? floorLayout.getNodePosition(n.id) : undefined;
        return position ? [{ id: n.id, position, config: n.config }] : [];
      }),
      sky: skyCityRef.current,
    });
    /** After a drag: snap the moved building against its neighbours, and bring
     * along the ends of paths that led into it. */
    const settleBuilding = (before: Map<NodeId, Piece>, grabbed: NodeId): void => {
      const others = piecesOf(commuteBoard().stations).filter((p) => !before.has(p.id));
      const moved = piecesOf(commuteBoard().stations).filter((p) => before.has(p.id));
      // The grabbed piece snaps first, else whichever of the others can.
      let shift: Point | undefined;
      for (const piece of [...moved].sort((x) => (x.id === grabbed ? -1 : 1))) {
        const at = snapPiece(piece, others);
        if (!at) continue;
        shift = { x: at.x - piece.position.x, y: at.y - piece.position.y };
        break;
      }
      if (shift) for (const p of moved) floorLayout.setNodePosition(p.id, { x: p.position.x + shift.x, y: p.position.y + shift.y });
      for (const p of moved) for (const edge of graph.getAllEdges()) if (edge.source === p.id || edge.target === p.id) floorLayout.recomputeEdgeCurve(edge.id, edge.source, edge.target);
      for (const a of annotationLayer.getAll()) {
        if (!a.walkway) continue;
        let changed = false;
        const points = a.walkway.points.map((point, i) => {
          if (i !== 0 && i !== a.walkway!.points.length - 1) return point;
          const world = { x: a.position.x + point.x, y: a.position.y + point.y };
          const old = [...before.values()].find((p) => !p.lift && inside(world, { ...stationRect(p.position) }, DOOR_REACH));
          const now = old && floorLayout.getNodePosition(old.id);
          if (!old || !now) return point;
          changed = true;
          return { x: point.x + now.x - old.position.x, y: point.y + now.y - old.position.y };
        });
        if (changed) annotationLayer.update(a.id, { walkway: { ...a.walkway, points } });
      }
    };
    /** A path as it is drawn: a track into the middle of each chamber wall. */
    const trackOf = (walkway: Walkway) => {
      const rooms = [
        ...wallsOf(commuteBoard().stations),
        ...annotationLayer.getAll().flatMap((a) => (a.office ? [officeLayout({ ...a.office, id: a.id, position: a.position })] : [])),
      ];
      const raw = walkwayPoints(walkway);
      const sky = skyCityRef.current;
      const { points, doors } = track(sky ? [raw[0]!, raw.at(-1)!] : raw, rooms);
      // SkyCity: a path between two levels cannot be walked, so it stays out of the video.
      const sloped = sky && Math.abs(points[0]!.y - points.at(-1)!.y) > 2;
      // A farm in the open has no doors.
      const plots = sky ? commuteBoard().stations.filter((n) => stationSettings(n.config).sector === 'agricultural').map((n) => stationRect(n.position)) : [];
      const walled = doors.filter((d) => !plots.some((r) => Math.abs(d.y - (r.y + r.h - FLOOR_INSET)) < 1 && (Math.abs(d.x - r.x) < 1 || Math.abs(d.x - r.x - r.w) < 1)));
      return { walkway: { ...walkway, position: { x: 0, y: 0 }, points, ...(sloped ? { showInVideo: false } : {}) }, doors: sloped ? [] : walled };
    };
    const tickSec = tickIntervalMs / 1000;
    engine.peopleMapProvider = () => {
      const board = commuteBoard();
      return board.stations.length > 0 ? peopleMap(board, tickSec) : undefined;
    };
    if (pendingSimRef.current) engine.importState(pendingSimRef.current);
    engineRef.current = engine;
    const driver = new InterpolatedSimDriver(engine, tickIntervalMs);
    driverRef.current = driver;
    /** How well the camera sees a node, for its sound. */
    const nearnessOf = (nodeId: string): number | undefined => {
      const position = floorLayout.getNodePosition(nodeId);
      if (!position) return undefined;
      const view = currentViewport();
      const screen = camera.worldToScreen(position, view);
      const frameRect = exportFrame(view.width, view.height, frameRatioRef.current);
      return cameraLevel(screen.x, screen.y, NODE_RADIUS * 2 * camera.zoom, frameRect);
    };
    const sound = (nodeId: string, sending: boolean): void => {
      if ((graph.getNode(nodeId)?.kind === 'source') !== sending) return;
      const nearness = nearnessOf(nodeId);
      if (nearness !== undefined && !isGone(nodeId)) onNodeSoundRef.current?.(nodeId, nearness);
    };
    driver.onReceive = (nodeId) => sound(nodeId, false);
    driver.onSend = (nodeId) => sound(nodeId, true);
    const reportView = (): void => {
      const view = currentViewport();
      const frameRect = exportFrame(view.width, view.height, frameRatioRef.current);
      const short = Math.min(frameRect.w, frameRect.h);
      if (short <= 0) return;
      const selected = selectionRef.current;
      const nodeId = selected?.type === 'node' ? selected.id : undefined;
      onViewChangeRef.current?.({ x: camera.x, y: camera.y, zoom: (camera.zoom * 1080) / short, nodeId, nearness: nodeId ? nearnessOf(nodeId) : undefined });
    };

    // No-overlap spacing (Falcon, 2026-09-09): the one place SimEngine's
    // per-tick `itemSizeOf` resolver gets wired to real data — a plain
    // closure over the Skin-layer ObjectRegistry this component already
    // holds (used a few lines down for drawing tokens), never imported
    // by SimEngine itself. Recreated only when the effect itself
    // reruns (objectRegistry is one of its deps below).
    const itemSizeOf = (type: ItemType): number => objectRegistry.resolve(type).size;
    onRunningChangeRef.current?.(driver.isRunning());

    const camera = new Camera();
    cameraRef.current = camera;
    const nodePositions = graph
      .getAllNodes()
      .map((n) => floorLayout.getNodePosition(n.id))
      .filter((p): p is { x: number; y: number } => p !== undefined);
    if (nodePositions.length > 0) {
      camera.x = nodePositions.reduce((sum, p) => sum + p.x, 0) / nodePositions.length;
      camera.y = nodePositions.reduce((sum, p) => sum + p.y, 0) / nodePositions.length;
    }

    let raf = 0;
    let lastFrameMs: number | null = null;
    // Pictures load ahead of time (pictureCache.ts): checked a few times a second, so
    // ones that arrive after this effect starts (library, project, new drop) are caught.
    let picturesWarmedAt = -Infinity;
    // Pictures are SVG, which the browser re-draws from its vector
    // description on every drawImage. While recording or exporting, each one
    // is drawn once into a bitmap at its on-screen size and reused, within
    // a memory budget (least recently used goes first).
    const RASTER_BUDGET_PX = 90_000_000;
    const rasters = new Map<string, HTMLCanvasElement>();
    let rasterPx = 0;
    function rasterOf(id: string, img: HTMLImageElement, w: number, h: number): CanvasImageSource {
      if (!img.src.startsWith('data:image/svg') || w < 1 || h < 1) return img;
      // Sizes round up to steps of about 9%, so a slow glide keeps hitting the same bitmap.
      const step = (n: number): number => Math.min(4096, Math.ceil(Math.pow(2, Math.ceil(Math.log2(n) * 8) / 8)));
      const pw = step(w);
      const ph = Math.max(1, Math.round((pw * h) / w));
      const key = `${id}:${pw}x${ph}`;
      const known = rasters.get(key);
      if (known) {
        rasters.delete(key);
        rasters.set(key, known);
        return known;
      }
      const bitmap = document.createElement('canvas');
      bitmap.width = pw;
      bitmap.height = ph;
      bitmap.getContext('2d')?.drawImage(img, 0, 0, pw, ph);
      rasters.set(key, bitmap);
      rasterPx += pw * ph;
      for (const [oldKey, old] of rasters) {
        if (rasterPx <= RASTER_BUDGET_PX || oldKey === key) break;
        rasters.delete(oldKey);
        rasterPx -= old.width * old.height;
      }
      return bitmap;
    }
    // Backdrops (maps, illustrations) behind the whole board. Keyed by
    // the picture's URL, which changes with theme, tint and opacity.
    const backdropImages = new Map<string, HTMLImageElement>();
    const shownBackdrops = new Map<string, HTMLImageElement>();

    /** The picture to draw now; the previous one covers a restyle while it loads. */
    function backdropArt(a: Annotation): { img: HTMLImageElement; alpha: number } | undefined {
      const entry = a.customIconId ? findPicture(customIconLibrary, a.customIconId) : undefined;
      if (!entry || !a.backdrop) return undefined;
      const picture = backdropPicture(entry.dataUrl, a.backdrop, boardTone(CANVAS_THEMES[canvasBackgroundRef.current].background));
      let img = backdropImages.get(picture.url);
      if (!img) {
        img = new Image();
        img.src = picture.url;
        if (backdropImages.size > 40) backdropImages.clear();
        backdropImages.set(picture.url, img);
      }
      if (img.complete && img.naturalWidth > 0) shownBackdrops.set(a.id, img);
      const shown = shownBackdrops.get(a.id);
      return shown ? { img: shown, alpha: picture.alpha } : undefined;
    }

    /** The whole picture's rectangle on the board, empty space included. */
    function backdropRect(a: Annotation) {
      const entry = a.customIconId ? findPicture(customIconLibrary, a.customIconId) : undefined;
      const declared = entry ? pictureAspect(entry.dataUrl) : undefined;
      const img = declared ? undefined : backdropArt(a)?.img;
      return backdropBox(a.position, a.backdrop!, declared ?? (img ? img.naturalWidth / img.naturalHeight : 1.6));
    }

    /** Topmost backdrop under the point. Locked ones only answer a double-click. */
    // --- Reveal / hide (reveal.ts): what is drawn at the playhead. ---
    const annotationHidden = (id: string): boolean => annotationLayer.get(id)?.initiallyHidden === true;
    const isHiddenAtStart = (key: string): boolean => hiddenAtStart(graph, annotationHidden, key);
    let revealPlan: RevealPlan = buildReveal(cuesRef.current, graph, isHiddenAtStart);
    const isLive = (): boolean => overlayClock.isPlaying() || previewRef.current || captureRef.current !== null;
    function refreshReveal(): void {
      revealPlan = buildReveal(cuesRef.current, graph, isHiddenAtStart);
      for (const [key, startMs] of revealPreviewRef.current) {
        if (nowMs() - startMs >= DEFAULT_REVEAL_MS) revealPreviewRef.current.delete(key);
      }
    }
    /** undefined = fully shown. `ghost` is how faintly the rest still shows. */
    function revealOf(key: string): (RevealState & { ghost: number }) | undefined {
      const tried = revealPreviewRef.current.get(key);
      if (tried !== undefined) {
        const s = previewState(nowMs() - tried);
        if (s) return { ...s, ghost: 0 };
      }
      const s = revealPlan.state(key, overlayClock.getElapsedMs());
      return s && { ...s, ghost: isLive() ? 0 : HIDDEN_GHOST_ALPHA };
    }
    const routeReveal = (edgeId: string) => revealOf(routeKey(graph, edgeId));
    const isGone = (key: string): boolean => {
      const s = revealOf(key);
      return !!s && s.amount <= 0 && s.ghost === 0;
    };
    /** How to put down a node or annotation; undefined = as usual, null = not at all. */
    function lookOf(key: string): RevealLook | null | undefined {
      const s = revealOf(key);
      if (!s) return undefined;
      const alpha = Math.max(s.ghost, Math.min(1, s.amount));
      if (alpha <= 0 || (s.scale <= 0 && s.ghost === 0)) return null;
      return { alpha, scale: s.ghost > 0 && s.amount <= 0 ? 1 : s.scale };
    }
    const revealLayer = new RevealLayer();

    // --- Scene layouts (core/sceneLayout.ts): what the scenes move and bend. ---
    const annotationPoses = new Map<string, ElementPose>();
    /** What a scene layout (not living motion) moves: that board is a view, so
     * it is not edited in place. */
    let scenePoses: ReadonlyMap<NodeId, NodePose> = new Map();
    let sceneAnnotations: ReadonlySet<string> = new Set();
    let sceneBends = false;
    const posable = (a: Annotation): boolean => !a.backdrop && !a.walkway && !a.office;

    /** The picked scene and where the playhead had last jumped to then: moving
     * the playhead afterwards shows that time instead. */
    let pickedAt: { id: string | null | undefined; seek: number } = { id: undefined, seek: 0 };
    function currentBlend(): LayoutBlend | undefined {
      const scenes = cameraScenesPropRef.current;
      const selected = selectedSceneRef.current;
      if (selected !== pickedAt.id) pickedAt = { id: selected, seek: overlayClock.getSeek().version };
      if (!isLive()) {
        const id = layoutEditRef.current ?? (overlayClock.getSeek().version === pickedAt.seek ? selected : undefined);
        const picked = id ? scenes.find((s) => s.id === id) : undefined;
        if (picked) return settled(picked.layout);
        // At 0:00 with nothing playing, the resting board is what is edited.
        if (overlayClock.getElapsedMs() <= 0) return undefined;
      }
      return layoutAt(layoutSpans(scenes), overlayClock.getElapsedSec());
    }

    function refreshPose(): void {
      const nodes = new Map<NodeId, NodePose>();
      const bows = new Map<EdgeId, number>();
      annotationPoses.clear();
      const blend = currentBlend();
      if (blend) {
        for (const key of blendKeys(blend, 'elements')) {
          if (key.startsWith(ANNOTATION_KEY)) {
            const a = annotationLayer.get(key.slice(ANNOTATION_KEY.length));
            const pose = a && posable(a) ? elementPose(blend, key, a.position) : undefined;
            if (a && pose) annotationPoses.set(a.id, pose);
            continue;
          }
          const node = graph.getNode(key);
          const rest = floorLayout.getNodePosition(key);
          // Buildings carry walkways and doors with them, so they stay put.
          const pose = node && node.kind !== 'station' && rest ? elementPose(blend, key, rest) : undefined;
          if (pose) nodes.set(key, pose);
        }
        for (const id of blendKeys(blend, 'edges')) {
          const bow = graph.getEdge(id) ? edgeBow(blend, id, floorLayout.getEffectiveBow(id)) : undefined;
          if (bow !== undefined) bows.set(id, bow);
        }
      }
      scenePoses = new Map(nodes);
      sceneAnnotations = new Set(annotationPoses.keys());
      sceneBends = bows.size > 0;
      addLivingMotion(nodes);
      floorLayout.setPose(nodes, bows);
    }

    /** Layers each node's and frame's motion on top of where it already is. */
    function addLivingMotion(nodes: Map<NodeId, NodePose>): void {
      const sec = overlayClock.getElapsedSec();
      // At 0:00 with nothing playing, and while arranging a scene, things hold still.
      if (isEditingLayout() || (!isLive() && sec <= 0)) return;
      const add = <T extends { x: number; y: number; scale: number; rotation: number }>(pose: T, m: MotionOffset, perUnit: { x: number; y: number }): T => ({
        ...pose,
        x: pose.x + m.dx * perUnit.x,
        y: pose.y + m.dy * perUnit.y,
        scale: pose.scale * m.scale,
        rotation: pose.rotation + m.rotation,
      });
      for (const node of graph.getAllNodes()) {
        // Buildings carry walkways and doors with them, so they stay put.
        const m = node.kind === 'station' ? undefined : motionAt(skinConfig.getNodeMotion(node.id), sec, node.id);
        const rest = m && floorLayout.getNodePosition(node.id);
        if (m && rest) nodes.set(node.id, add(nodes.get(node.id) ?? { x: rest.x, y: rest.y, scale: 1, rotation: 0, opacity: 1 }, m, { x: 1, y: 1 }));
      }
      for (const a of annotationLayer.getAll()) {
        // A frame keeps its motion with its picture; a character has its own.
        const settings = a.frame ? a.frame.motion : a.kind === 'custom' && !a.backdrop ? a.motion : undefined;
        const m = motionAt(settings, sec, a.id);
        if (!m) continue;
        // A frame on screen is placed in fractions of the video frame.
        const frame = a.anchorMode === 'screen' ? currentFrame() : undefined;
        const perUnit = frame ? { x: screenScale(frame) / frame.w, y: screenScale(frame) / frame.h } : { x: 1, y: 1 };
        annotationPoses.set(a.id, add(annotationPoses.get(a.id) ?? { x: a.position.x, y: a.position.y, scale: 1, rotation: 0, opacity: 1 }, m, perUnit));
      }
    }

    const isPosedView = (): boolean => scenePoses.size > 0 || sceneBends || sceneAnnotations.size > 0;
    const isEditingLayout = (): boolean => !!layoutEditRef.current && !isLive();
    const POSED_BOARD_MESSAGE = 'This view shows a scene layout. Rewind to 0:00 with no scene selected to edit the resting board.';

    const shownAnnotation = (a: Annotation): Annotation => {
      const pose = annotationPoses.get(a.id);
      return pose ? { ...a, position: { x: pose.x, y: pose.y } } : a;
    };
    /** Faded right out is left faintly visible while editing, so it can be picked. */
    const shownOpacity = (opacity: number): number => (isLive() ? opacity : Math.max(0.2, opacity));
    const nodeOpacity = (nodeId: string): number => {
      const pose = floorLayout.getNodePose(nodeId);
      return pose ? shownOpacity(pose.opacity) : 1;
    };
    const edgeOpacity = (edgeId: string): number => {
      const edge = graph.getEdge(edgeId);
      return edge ? Math.min(nodeOpacity(edge.source), nodeOpacity(edge.target)) : 1;
    };
    function fadeLook(look: RevealLook | null | undefined, opacity: number): RevealLook | null | undefined {
      if (look === null || opacity >= 1) return look;
      if (opacity <= 0) return null;
      return { alpha: (look?.alpha ?? 1) * opacity, scale: look?.scale ?? 1 };
    }
    /** Applies a pose's size and turn to what is drawn next, about `pivot`. */
    function turnAbout(pivot: Point, pose: ElementPose | NodePose): void {
      ctx!.translate(pivot.x, pivot.y);
      ctx!.rotate((pose.rotation * Math.PI) / 180);
      ctx!.scale(pose.scale, pose.scale);
      ctx!.translate(-pivot.x, -pivot.y);
    }
    const nodeLocal = (nodeId: string, point: Point): Point => {
      const pose = floorLayout.getNodePose(nodeId);
      return pose ? unpose(point, pose) : point;
    };
    function beginLayer(look: RevealLook, pivot: Point): void {
      ctx = revealLayer.begin(ctx!, look, pivot);
    }
    function endLayer(): void {
      ctx = revealLayer.end() ?? ctx;
    }
    /** Strokes a route as far as it has been drawn on. */
    function paintRoute(edgeId: string, curve: EdgePath, paint: (path: EdgePath) => void): void {
      const s = routeReveal(edgeId);
      if (!s) return paint(curve);
      const before = ctx!.globalAlpha;
      if (s.ghost > 0 && s.amount < 1) {
        ctx!.globalAlpha = before * s.ghost;
        paint(curve);
      }
      if (s.amount > 0) {
        ctx!.globalAlpha = before * (s.entering ? 1 : Math.min(1, s.amount * 2));
        paint(new TrimmedPath(curve, s.amount));
      }
      ctx!.globalAlpha = before;
    }

    function hitTestBackdrop(worldPoint: Point, includeLocked: boolean): string | undefined {
      const all = annotationLayer.getAll();
      for (let i = all.length - 1; i >= 0; i--) {
        const a = all[i]!;
        if (!a.backdrop || (a.backdrop.locked && !includeLocked) || !displayOf(a)) continue;
        if (inBox(backdropRect(a), worldPoint)) return a.id;
      }
      return undefined;
    }

    /** A resize corner of the selected, unlocked backdrop. */
    function hitTestBackdropHandle(worldPoint: Point): { id: string; corner: Corner; box: Box } | undefined {
      const sel = selectionRef.current;
      if (sel?.type !== 'annotation') return undefined;
      const a = annotationLayer.get(sel.id);
      if (!a?.backdrop || a.backdrop.locked || !displayOf(a)) return undefined;
      const box = backdropRect(a);
      const corner = cornerAt(box, worldPoint, BACKDROP_HANDLE_REACH_PX / camera.zoom);
      return corner ? { id: a.id, corner, box } : undefined;
    }

    // Animation-only clock (belt scroll phase, circling item spin) —
    // deliberately separate from the sim driver's own clock and from
    // raw wall time: it only advances while the driver is actually
    // running, so RUN/HOLD freezes every visual, not just item
    // progress along the path.
    let animElapsedMs = 0;
    let iconAnimator = new NodeIconAnimator();
    // Animated numbers (badges, cards, bound captions): per-key tracks, fed by elapsedMs.
    let numberAnimator = new NumberAnimator();
    const characters = new CharacterDirector(customIconLibrary);
    let ladders = new LadderAnimator();

    /** A node's reactive character, as drawNode's art. */
    function nodeCharacterArt(nodeId: string, frames: Map<string, CharacterFrame>, screen: Point): (() => void) | undefined {
      const c = skinConfig.getNodeCharacter(nodeId);
      const frame = frames.get(nodeId);
      if (!c || !frame) return undefined;
      const size = (c.size ?? NODE_CHARACTER_DEFAULT_SIZE) * camera.zoom;
      return () => drawCharacter(ctx!, frame, screen.x, screen.y, size, c.badge === false ? undefined : MOOD_BADGE[frame.mood]);
    }

    function currentViewport(): Viewport {
      return { width: canvas!.clientWidth, height: canvas!.clientHeight };
    }

    function toWorld(clientX: number, clientY: number): Point {
      const rect = canvas!.getBoundingClientRect();
      const screenPoint = { x: clientX - rect.left, y: clientY - rect.top };
      return camera.screenToWorld(screenPoint, currentViewport());
    }

    /** Falcon, 2026-09-16 ("the text like overlays with timeframe"):
     * canvas-LOCAL pixel point (origin at the canvas's own top-left),
     * no camera transform at all -- the screen-anchor equivalent of
     * toWorld() above, used only for screen-anchored annotations
     * (position stored as a 0..1 fraction of the viewport, immune to
     * pan/zoom by design). */
    function toCanvasLocal(clientX: number, clientY: number): Point {
      const rect = canvas!.getBoundingClientRect();
      return { x: clientX - rect.left, y: clientY - rect.top };
    }

    /** Rounds a world point to the nearest grid line when snap-to-grid
     * is on (App.tsx state, F8 shortcut); passes it through unchanged
     * otherwise. Shared by drag-to-move and node placement so both
     * respect the same toggle. */
    function snapToGridPoint(p: Point): Point {
      if (!snapToGridRef.current) return p;
      const spacing = gridSpacingRef.current;
      return {
        x: Math.round(p.x / spacing) * spacing,
        y: Math.round(p.y / spacing) * spacing,
      };
    }

    /** Every edge with `nodeId` as either endpoint — both directions,
     * since moving a node can bend an edge it's only the TARGET of
     * just as much as one it's the source of. GraphModel only indexes
     * outgoing edges (outputEdges), so this scans getAllEdges() —
     * fine at this graph size, and this is a per-drag-frame cost, not
     * a per-sim-tick one. */
    function edgesTouchingNode(nodeId: NodeId): EdgeDef[] {
      return graph.getAllEdges().filter((e) => e.source === nodeId || e.target === nodeId);
    }

    /** Docking (design doc §5.7, 2026-09-09 follow-up — "once attach
     * it will be auto group even dragging unless detached"): every
     * node transitively reachable from `startId` over `docked: true`
     * edges (either direction), startId included — a chain of 3+
     * docked nodes (e.g. Silo-Gate-Sensor all docked together) all
     * move as one unit, not just the immediate pair. Keys off `docked`
     * specifically, not `edgeKind === 'dock'`, since a Silo↔Sensor
     * dock is `edgeKind: 'signal'` (types.ts's `docked` doc comment
     * explains why the two are orthogonal). */
    function dockChainNodeIds(startId: NodeId): NodeId[] {
      const visited = new Set<NodeId>([startId]);
      const queue: NodeId[] = [startId];
      while (queue.length > 0) {
        const current = queue.shift()!;
        for (const edge of graph.getAllEdges()) {
          if (!edge.docked) continue;
          const other = edge.source === current ? edge.target : edge.target === current ? edge.source : undefined;
          if (other !== undefined && !visited.has(other)) {
            visited.add(other);
            queue.push(other);
          }
        }
      }
      return [...visited];
    }

    /** Topmost (highest z-order) node whose octagon body contains
     * `worldPoint`, or undefined. World-space hit-test — NODE_RADIUS
     * is the same un-scaled radius used to compute the screen radius
     * at render time (r = NODE_RADIUS * camera.zoom), so no
     * conversion is needed here. */
    function hitTestNode(point: Point): NodeId | undefined {
      const candidates = graph
        .getAllNodes()
        .map((n) => ({ n, pos: floorLayout.getShownPosition(n.id) }))
        .filter((e): e is { n: NodeDef; pos: Point } => e.pos !== undefined && !isGone(e.n.id))
        .sort((a, b) => skinConfig.getNodeZIndex(b.n.id) - skinConfig.getNodeZIndex(a.n.id));
      for (const { n, pos } of candidates) {
        const worldPoint = nodeLocal(n.id, point);
        if (n.kind === 'station') {
          const wall = wallsOf(commuteBoard().stations).find((w) => w.id === n.id)!;
          if (worldPoint.x >= wall.x && worldPoint.x <= wall.x + wall.w && worldPoint.y >= wall.y && worldPoint.y <= wall.y + wall.h) return n.id;
        } else if (n.kind === 'collector') {
          if (isPointInCollector(worldPoint, pos)) return n.id;
        } else if (n.kind === 'tank') {
          if (Math.abs(worldPoint.x - pos.x) <= TANK_W / 2 && Math.abs(worldPoint.y - pos.y) <= TANK_H / 2) return n.id;
        } else if (isPointInOctagon(worldPoint, octagonVertices(pos, NODE_RADIUS))) return n.id;
      }
      // A chart card is part of its node.
      for (const { n, pos } of candidates) {
        if (!hasChartCard(n.kind)) continue;
        const card = marketCardRect(pos, sectionsCardConfig(n, engine.getNodeState(n.id) ?? {}, graphPeriodRef.current));
        const worldPoint = nodeLocal(n.id, point);
        if (worldPoint.x >= card.x && worldPoint.x <= card.x + card.w && worldPoint.y >= card.y && worldPoint.y <= card.y + card.h) return n.id;
      }
      return undefined;
    }

    /** The grip of the selected graph's card under `worldPoint`: a section's lower edge, or the period-label row. */
    function hitTestSectionGrip(worldPoint: Point): { nodeId: NodeId; grip: SectionGrip; startValue: number } | undefined {
      const sel = selectionRef.current;
      if (sel?.type !== 'node') return undefined;
      const node = graph.getNode(sel.id);
      const pos = floorLayout.getShownPosition(sel.id);
      if (!node || !pos || !sectionsModeOf(node.config) || isGone(node.id)) return undefined;
      const card = marketCardRect(pos, sectionsCardConfig(node, engine.getNodeState(node.id) ?? {}, graphPeriodRef.current));
      const sections = graphSectionsOf(node.config);
      const local = nodeLocal(node.id, worldPoint);
      const grip = sectionGripAt({ x: local.x - card.x, y: local.y - card.y }, sections, card.w, card.h, columnWidthOf(node.config), 5 / camera.zoom);
      if (!grip) return undefined;
      const startValue = grip.kind === 'height' ? sections.find((s) => s.id === grip.sectionId)!.height : columnWidthOf(node.config);
      return { nodeId: node.id, grip, startValue };
    }

    /** The graph whose port + / − button `worldPoint` is on. */
    function hitTestPortToggle(worldPoint: Point): NodeId | undefined {
      for (const node of graph.getAllNodes()) {
        if (node.kind !== 'progress' || !portsModeOf(node.config) || isGone(node.id)) continue;
        const pos = floorLayout.getShownPosition(node.id);
        const dots = pos && portDotsOf(node, pos);
        const local = nodeLocal(node.id, worldPoint);
        if (dots && Math.hypot(local.x - dots.toggle.x, local.y - dots.toggle.y) <= 9 / camera.zoom) return node.id;
      }
      return undefined;
    }

    /** The selected chart node, if `worldPoint` is on its card's resize grip. */
    function hitTestCardHandle(worldPoint: Point): NodeId | undefined {
      const sel = selectionRef.current;
      if (sel?.type !== 'node') return undefined;
      const node = graph.getNode(sel.id);
      const pos = floorLayout.getShownPosition(sel.id);
      if (!node || !hasChartCard(node.kind) || !pos) return undefined;
      // A graph of sections sizes its own card; its drag handles come later.
      if (sectionsModeOf(node.config)) return undefined;
      const handle = cardHandlePoint(pos, node.config);
      const local = nodeLocal(node.id, worldPoint);
      return Math.hypot(local.x - handle.x, local.y - handle.y) <= 11 / camera.zoom ? node.id : undefined;
    }

    function hitTestEdge(worldPoint: Point): string | undefined {
      const toleranceWorld = EDGE_HIT_TOLERANCE_PX / camera.zoom;
      for (const edge of graph.getAllEdges()) {
        // Docking (design doc §5.6): a dock's tiny seam isn't a path
        // the user drew and has no EdgeProperties UI that would make
        // sense for it (flowRate/style/speed-lock are all meaningless
        // for a joint) — Detach lives on the node's own properties
        // panel instead (PropertiesPanel.tsx's DockSection).
        if (edge.edgeKind === 'dock' || isGone(routeKey(graph, edge.id))) continue;
        const curve = floorLayout.getShownCurve(edge.id);
        if (!curve || curve.totalLength === 0) continue;
        let minDist = Infinity;
        for (const p of samplePoints(curve)) {
          const d = Math.hypot(p.x - worldPoint.x, p.y - worldPoint.y);
          if (d < minDist) minDist = d;
        }
        if (minDist <= toleranceWorld) return edge.id;
      }
      return undefined;
    }

    /** Falcon, 2026-09-05 ("l3 connected non linear paths"): every
     * segment -- straight (bow 0) or bowed -- is sampled the same way
     * a real edge's own curve already is (BezierPath), rather than
     * needing two separate code paths for straight vs curved. Also
     * returns WHICH segment was hit -- clicking a specific leg of an
     * already-selected multi-segment sketch drills into just that one
     * (see onPointerUp / PropertiesPanel). */
    function hitTestSketch(worldPoint: Point): { id: string; segmentIndex: number } | undefined {
      const toleranceWorld = EDGE_HIT_TOLERANCE_PX / camera.zoom;
      const samples = 24;
      for (const sketch of sketchLayer.getAll()) {
        for (let s = 0; s < sketch.segments.length; s++) {
          const curve = new BezierPath(curveBetween(sketch.points[s]!, sketch.points[s + 1]!, sketch.segments[s]!.bow));
          for (let i = 0; i <= samples; i++) {
            const p = curve.getPointAtProgress(i / samples);
            const dist = Math.hypot(p.x - worldPoint.x, p.y - worldPoint.y);
            if (dist <= toleranceWorld) return { id: sketch.id, segmentIndex: s };
          }
        }
      }
      return undefined;
    }

    /** Falcon, 2026-09-09 (INSERT tab): topmost annotation whose icon
     * is within ANNOTATION_HIT_RADIUS_PX of worldPoint -- reverse
     * iteration order so a more-recently-dropped annotation (drawn
     * last, reads as "on top") wins a click over an older one sitting
     * at nearly the same spot, same tie-break spirit as node z-order. */
    function currentFrame() {
      const view = currentViewport();
      return exportFrame(view.width, view.height, frameRatioRef.current);
    }

    /** How the annotation shows right now; null = hidden, so it must not
     * take clicks either. */
    function displayOf(a: Annotation): AnnotationDisplay | null {
      const live = overlayClock.isPlaying() || previewRef.current || captureRef.current !== null;
      const sec = overlayClock.getElapsedSec();
      const picked = selectionRef.current?.type === 'annotation' && selectionRef.current.id === a.id;
      if (isGone(`${ANNOTATION_KEY}${a.id}`)) return null;
      if (!live && hiddenWhileEditing(a, sceneSpansRef.current, sec, picked, showGhostsRef.current)) return null;
      return annotationDisplay(a, sceneSpansRef.current, sec, live);
    }

    /** Turns catch on every 15° when close. */
    const snapTurn = (degrees: number): number => {
      const turn = ((((degrees + 180) % 360) + 360) % 360) - 180;
      const near = Math.round(turn / 15) * 15;
      return Math.abs(turn - near) <= 3 ? near : Math.round(turn);
    };

    const asWalkway = (a: Annotation): Walkway => ({ ...a.walkway!, id: a.id, position: a.position });
    const asOffice = (a: Annotation): Office => ({ ...a.office!, id: a.id, position: a.position });
    const WALKWAY_HANDLE_PX = 10;

    /** The selected walkway's handles on screen: its points, and the middle
     * of each leg, which drags out into a new bend. */
    function walkwayHandles(a: Annotation): { at: Point; index: number; insert: boolean }[] {
      const points = walkwayPoints(asWalkway(a)).map((p) => camera.worldToScreen(p, currentViewport()));
      return [
        ...points.map((at, index) => ({ at, index, insert: false })),
        ...points.slice(1).map((p, i) => ({ at: { x: (p.x + points[i]!.x) / 2, y: (p.y + points[i]!.y) / 2 }, index: i + 1, insert: true })),
      ];
    }

    /** A caption bound to a node shows that node's live number. */
    function boundReadout(a: Annotation): { text: string; value: number } | undefined {
      const node = a.bindNodeId ? graph.getNode(a.bindNodeId) : undefined;
      return node ? readoutOf(node, engine.getNodeState(node.id) ?? {}) : undefined;
    }

    /** What a text annotation says right now. */
    function captionText(a: Annotation): string {
      const bound = boundReadout(a);
      if (!bound) return a.label || 'Text';
      return a.label?.includes('{value}') ? a.label.replace('{value}', bound.text) : bound.text;
    }

    /** drawTextLines, with the bound number (if any) drawn by the animator. */
    function drawCaptionLines(lines: string[], centre: Point, lineHeight: number, reveal: number, a: Annotation, bound: { text: string; value: number } | undefined, elapsedMs: number): void {
      const at = bound && reveal >= 1 ? lines.findIndex((l) => l.includes(bound.text)) : -1;
      if (at < 0) {
        drawTextLines(ctx!, lines, centre, lineHeight, reveal);
        return;
      }
      const font = ctx!.font;
      const color = String(ctx!.fillStyle);
      lines.forEach((line, i) => {
        const y = centre.y + (i - (lines.length - 1) / 2) * lineHeight;
        if (i !== at) {
          ctx!.fillText(line, centre.x, y);
          return;
        }
        // The bound text sits somewhere inside the line: draw what is around
        // it as it is, and the number itself through the animator.
        const from = line.indexOf(bound!.text);
        const before = line.slice(0, from);
        const shownNumber = bound!.text;
        const after = line.slice(from + shownNumber.length);
        ctx!.save();
        ctx!.textAlign = 'left';
        const total = ctx!.measureText(line).width;
        const left = centre.x - total / 2;
        ctx!.fillText(before, left, y);
        const beforeW = ctx!.measureText(before).width;
        const numberW = ctx!.measureText(shownNumber).width;
        numberAnimator.drawAnimatedNumber(ctx!, `cap:${a.id}`, shownNumber, bound!.value, left + beforeW, y, {
          align: 'left',
          baseline: 'middle',
          font,
          color,
          elapsedMs,
          style: numberStyleOf(a.numberStyle),
          applyPop: false,
        });
        ctx!.fillText(after, left + beforeW + numberW, y);
        ctx!.restore();
      });
    }

    function captionLayout(a: Annotation): CaptionLayout {
      const frame = currentFrame();
      const fontPx = captionFontPx(a.fontSize ?? ANNOTATION_DEFAULT_FONT_SIZE, frame);
      ctx!.save();
      ctx!.font = annotationFont(a, fontPx / (a.fontSize ?? ANNOTATION_DEFAULT_FONT_SIZE));
      const layout = layoutCaption(a, captionText(a), fontPx, frame, (s) => ctx!.measureText(s).width);
      ctx!.restore();
      return layout;
    }

    /** Where a media frame sits on the canvas right now, scene layout included. */
    function frameView(a: Annotation): { centre: Point; angle: number; pxPerUnit: number } {
      const pose = annotationPoses.get(a.id);
      const shown = shownAnnotation(a).position;
      const onScreen = a.anchorMode === 'screen';
      const centre = onScreen ? screenPoint(currentFrame(), shown) : camera.worldToScreen(shown, currentViewport());
      return {
        centre,
        angle: ((a.frame!.rotation + (pose?.rotation ?? 0)) * Math.PI) / 180,
        pxPerUnit: (onScreen ? screenScale(currentFrame()) : camera.zoom) * (pose?.scale ?? 1),
      };
    }

    /** `point` in canvas pixels, on the picture or its caption. */
    function hitFrame(a: Annotation, point: Point): boolean {
      const f = a.frame!;
      const { centre, angle, pxPerUnit } = frameView(a);
      const local = toFrameLocal(point, centre, angle, pxPerUnit);
      if (Math.abs(local.x) <= f.width / 2 && Math.abs(local.y) <= f.height / 2) return true;
      if (f.captionStyle === 'off' || !a.label) return false;
      ctx!.save();
      ctx!.font = captionFont(f.captionSize);
      const box = captionRect(f, ctx!.measureText(a.label).width);
      ctx!.restore();
      return local.x >= box.x && local.x <= box.x + box.w && local.y >= box.y && local.y <= box.y + box.h;
    }

    function selectedFrame(): Annotation | undefined {
      const sel = selectionRef.current;
      const a = sel?.type === 'annotation' ? annotationLayer.get(sel.id) : undefined;
      return a?.kind === 'frame' && a.frame && displayOf(a) ? a : undefined;
    }

    /** The selected frame's corner or turn handle under `point`. */
    function hitFrameHandle(a: Annotation, point: Point): 'resize' | 'rotate' | undefined {
      const f = a.frame!;
      const { centre, angle, pxPerUnit } = frameView(a);
      const handles = frameHandles(centre, (f.width * pxPerUnit) / 2, (f.height * pxPerUnit) / 2, angle);
      const near = (p: Point): boolean => Math.hypot(p.x - point.x, p.y - point.y) <= CAPTION_HANDLE_HIT_PX + 2;
      if (near(handles.rotate)) return 'rotate';
      return handles.corners.some(near) ? 'resize' : undefined;
    }

    /** Resize handles of the selected screen caption: right edge changes
     * the wrap width, bottom-right corner the text size. */
    function hitTestCaptionHandle(local: Point): { id: string; handle: 'width' | 'size'; layout: CaptionLayout } | undefined {
      const sel = selectionRef.current;
      if (sel?.type !== 'annotation') return undefined;
      const a = annotationLayer.get(sel.id);
      if (!a || a.kind !== 'text' || a.anchorMode !== 'screen' || !displayOf(a)) return undefined;
      const layout = captionLayout(shownAnnotation(a));
      const { width, size } = captionHandles(layout.box);
      const near = (p: Point): boolean => Math.hypot(p.x - local.x, p.y - local.y) <= CAPTION_HANDLE_HIT_PX;
      if (near(size)) return { id: a.id, handle: 'size', layout };
      if (near(width)) return { id: a.id, handle: 'width', layout };
      return undefined;
    }

    /** Screen overlays are drawn over everything, so they are tested
     * before nodes and paths. */
    function hitTestScreenAnnotation(point: Point): string | undefined {
      const all = inDrawOrder(annotationLayer.getAll()).map(shownAnnotation);
      const frame = currentFrame();
      for (let i = all.length - 1; i >= 0; i--) {
        const a = all[i]!;
        if (a.anchorMode !== 'screen' || a.backdrop || !displayOf(a)) continue;
        if (a.frame) {
          if (hitFrame(annotationLayer.get(a.id)!, point)) return a.id;
          continue;
        }
        const at = screenPoint(frame, a.position);
        const scale = screenScale(frame);
        const pose = annotationPoses.get(a.id);
        const box = pose && a.kind === 'text' ? captionLayout(a).box : undefined;
        const local = pose ? unpose(point, pose, box ? { x: box.x + box.w / 2, y: box.y + box.h / 2 } : at) : point;
        if (a.kind === 'callout' && a.callout) {
          if (onCalloutRing({ x: (local.x - at.x) / scale, y: (local.y - at.y) / scale }, a.callout, ANNOTATION_HIT_RADIUS_PX / 2 / scale)) return a.id;
        } else if (a.kind === 'media' && a.media) {
          if (Math.abs(at.x - local.x) <= (a.media.width * scale) / 2 && Math.abs(at.y - local.y) <= ((a.media.width / a.media.aspect) * scale) / 2) return a.id;
        } else if (a.kind === 'text') {
          const { box } = captionLayout(a);
          if (local.x >= box.x - 6 && local.x <= box.x + box.w + 6 && local.y >= box.y - 4 && local.y <= box.y + box.h + 4) return a.id;
        } else if (a.kind === 'calendar') {
          const { w, h } = calendarSize(a);
          if (Math.abs(at.x - local.x) <= (w * scale) / 2 && Math.abs(at.y - local.y) <= (h * scale) / 2) return a.id;
        } else {
          const radius = Math.max(ANNOTATION_HIT_RADIUS_PX, ((a.iconSize ?? ANNOTATION_ICON_SIZE) * scale) / 2);
          if (Math.hypot(at.x - local.x, at.y - local.y) <= radius) return a.id;
        }
      }
      return undefined;
    }

    /** Board annotations only; screen ones: hitTestScreenAnnotation. */
    function hitTestAnnotation(point: Point): string | undefined {
      const all = inDrawOrder(annotationLayer.getAll()).map(shownAnnotation);
      for (let i = all.length - 1; i >= 0; i--) {
        const a = all[i]!;
        if (a.anchorMode === 'screen' || a.backdrop || !displayOf(a)) continue;
        if (a.frame) {
          if (hitFrame(annotationLayer.get(a.id)!, camera.worldToScreen(point, currentViewport()))) return a.id;
          continue;
        }
        const pose = annotationPoses.get(a.id);
        const worldPoint = pose ? unpose(point, pose, a.position) : point;
        // Falcon, 2026-09-09 ("insert textbox"): a text-kind
        // annotation has no fixed-size icon badge to click on -- a
        // rough width-from-character-count heuristic beats forcing
        // every click to land exactly on the icon-sized radius,
        // without needing a real text-measurement pass just to
        // hit-test (rendering below still measures for real, for the
        // selection outline).
        const fontScale = (a.fontSize ?? ANNOTATION_DEFAULT_FONT_SIZE) / ANNOTATION_DEFAULT_FONT_SIZE;
        // Falcon, 2026-09-09 ("resize icon feature"): an icon/custom
        // annotation's clickable radius now tracks its own iconSize
        // (not just the fixed default) so a resized-up icon is easier
        // to click and a resized-down one doesn't claim more canvas
        // than it visually occupies.
        const iconScale = (a.iconSize ?? ANNOTATION_ICON_SIZE) / ANNOTATION_ICON_SIZE;
        const radiusPx = ANNOTATION_HIT_RADIUS_PX * iconScale;
        // 2026-10-28 (Falcon: a text box "auto selects" and "moves on its
        // own" when the cursor is merely near it): a text box used to be
        // hit-tested as a CIRCLE whose radius grew with the label's length
        // and ignored zoom, so a long label claimed a huge disc of canvas
        // around it. It is now the same rectangle the selection outline
        // draws around the real, zoom-scaled text (measured), plus a few
        // pixels of slack, and nothing more.
        if (a.kind === 'text') {
          const text = a.label ? a.label : 'Text';
          ctx!.save();
          ctx!.font = annotationFont(a, camera.zoom);
          const halfW = ctx!.measureText(text).width / 2 + 7 + 3;
          ctx!.restore();
          const halfH = Math.max(11, ((a.fontSize ?? ANNOTATION_DEFAULT_FONT_SIZE) * camera.zoom) / 2) + 3;
          const dx = (a.position.x - worldPoint.x) * camera.zoom;
          const dy = (a.position.y - worldPoint.y) * camera.zoom;
          if (Math.abs(dx) <= halfW && Math.abs(dy) <= halfH) return a.id;
          continue;
        }
        if (a.walkway) {
          const points = trackOf(asWalkway(a)).walkway.points;
          const length = lineLength(points);
          const reach = WALKWAY_HANDLE_PX / camera.zoom;
          for (let d = 0; d <= length; d += reach / 2) {
            const p = along(points, d);
            if (Math.hypot(p.x - worldPoint.x, p.y - worldPoint.y) <= reach) return a.id;
          }
          continue;
        }
        if (a.office) {
          const room = officeLayout(asOffice(a));
          if (worldPoint.x >= room.x && worldPoint.x <= room.x + room.w && worldPoint.y >= room.y && worldPoint.y <= room.y + room.h) return a.id;
          continue;
        }
        if (a.kind === 'callout' && a.callout) {
          if (onCalloutRing({ x: worldPoint.x - a.position.x, y: worldPoint.y - a.position.y }, a.callout, ANNOTATION_HIT_RADIUS_PX / 2 / camera.zoom)) return a.id;
          continue;
        }
        if (a.kind === 'media' && a.media) {
          if (Math.abs(a.position.x - worldPoint.x) <= a.media.width / 2 && Math.abs(a.position.y - worldPoint.y) <= a.media.width / a.media.aspect / 2) return a.id;
          continue;
        }
        if (a.kind === 'calendar') {
          const { w, h } = calendarSize(a);
          if (Math.abs(a.position.x - worldPoint.x) <= w / 2 && Math.abs(a.position.y - worldPoint.y) <= h / 2) return a.id;
          continue;
        }
        const toleranceWorld = radiusPx / camera.zoom;
        if (Math.hypot(a.position.x - worldPoint.x, a.position.y - worldPoint.y) <= toleranceWorld) return a.id;
      }
      return undefined;
    }

    /** Closest point (within maxDistance) to `worldPoint` across
     * every existing real path AND every existing sketch's own line
     * -- visual-only alignment for a drawn sketch's loose end (Falcon,
     * 2026-09-05: "allow snapping paths ... to other paths"). Nothing
     * is attached or recorded here; it only ever changes where the
     * drag preview's head is DRAWN and what a committed sketch's
     * final coordinate is. Junctions/elevators (deferred) are what
     * would eventually make this a real structural connection. */
    function nearestPointOnAnyPath(worldPoint: Point, maxDistance: number): Point | undefined {
      let best: Point | undefined;
      let bestDist = maxDistance;

      for (const edge of graph.getAllEdges()) {
        const curve = floorLayout.getEdgeCurve(edge.id);
        if (!curve || curve.totalLength === 0) continue;
        for (const p of samplePoints(curve)) {
          const d = Math.hypot(p.x - worldPoint.x, p.y - worldPoint.y);
          if (d < bestDist) {
            bestDist = d;
            best = p;
          }
        }
      }

      for (const sketch of sketchLayer.getAll()) {
        for (let s = 0; s < sketch.segments.length; s++) {
          const curve = new BezierPath(curveBetween(sketch.points[s]!, sketch.points[s + 1]!, sketch.segments[s]!.bow));
          if (curve.totalLength === 0) continue;
          const samples = 24;
          for (let i = 0; i <= samples; i++) {
            const p = curve.getPointAtProgress(i / samples);
            const d = Math.hypot(p.x - worldPoint.x, p.y - worldPoint.y);
            if (d < bestDist) {
              bestDist = d;
              best = p;
            }
          }
        }
      }

      return best;
    }

    /** Falcon, 2026-09-14 ("a measure or distance tool ... snappable
     * to the nodes ports and even other ways for measuring"),
     * confirmed via AskUserQuestion which snap kinds to search: a port
     * dot, a node's own center, its real octagon body edge, or a grid
     * intersection. Every candidate across all four kinds is checked;
     * whichever is nearest the cursor wins, within
     * MEASURE_SNAP_RADIUS_PX -- there's no fixed priority between the
     * kinds themselves (a very close grid point beats a distant port,
     * same as a very close port beats a distant grid point), which
     * keeps this simple and keeps the tool always snapping to
     * whatever the user's eye would actually call "closest." Falls
     * back to the raw cursor point ("Free") once nothing qualifies. */
    function findMeasureSnap(worldPoint: Point): MeasureSnap {
      const maxDist = MEASURE_SNAP_RADIUS_PX / camera.zoom;
      let best: MeasureSnap | undefined;
      let bestDist = maxDist;

      const anchorHit = floorLayout.findNearestAnchor(worldPoint, bestDist);
      if (anchorHit) {
        const d = Math.hypot(anchorHit.point.x - worldPoint.x, anchorHit.point.y - worldPoint.y);
        if (d < bestDist) {
          bestDist = d;
          best = { point: anchorHit.point, kind: 'port' };
        }
      }

      for (const [nodeId, center] of floorLayout.getAllNodePositions()) {
        const dCenter = Math.hypot(center.x - worldPoint.x, center.y - worldPoint.y);
        if (dCenter < bestDist) {
          bestDist = dCenter;
          best = { point: center, kind: 'center' };
        }
        // Body-edge distance is only ever worth computing when the
        // cursor is already roughly near this particular node --
        // cheap early-out (using the node's own known max extent)
        // before the angle/boundary math runs for every node on the
        // floor every frame of the drag.
        if (dCenter <= maxDist + NODE_RADIUS) {
          const boundaryPoint = floorLayout.getBoundaryPointTowards(nodeId, worldPoint);
          if (boundaryPoint) {
            const dBoundary = Math.hypot(boundaryPoint.x - worldPoint.x, boundaryPoint.y - worldPoint.y);
            if (dBoundary < bestDist) {
              bestDist = dBoundary;
              best = { point: boundaryPoint, kind: 'boundary' };
            }
          }
        }
      }

      const spacing = gridSpacingRef.current;
      if (spacing > 0) {
        const gridPoint = {
          x: Math.round(worldPoint.x / spacing) * spacing,
          y: Math.round(worldPoint.y / spacing) * spacing,
        };
        const dGrid = Math.hypot(gridPoint.x - worldPoint.x, gridPoint.y - worldPoint.y);
        if (dGrid < bestDist) {
          bestDist = dGrid;
          best = { point: gridPoint, kind: 'grid' };
        }
      }

      return best ?? { point: worldPoint, kind: 'free' };
    }

    /** Falcon, 2026-09-05 ("Escape" or losing focus): discards an
     * in-progress multi-segment sketch chain outright -- nothing gets
     * created. Also the shared "end of gesture" step finalize calls
     * into once it's done using whatever was committed. */
    function cancelSketchChain(): void {
      sketchChainPoints = [];
      sketchChainAttachments = [];
      sketchLastCommitScreen = undefined;
      pointerMode = 'idle';
      sketchDrawCurrent = undefined;
      hoveredAnchor = undefined;
      hoveredPathSnapPoint = undefined;
    }

    /** Falcon, 2026-09-05 ("double-click ... to finish the chain"):
     * turns whatever's been committed so far into a real sketch --
     * needs at least 2 points (1 segment) to actually create anything
     * (a lone first click with nothing after it just cancels, same as
     * pressing Escape). Every new segment starts straight (bow 0) --
     * arcing one in is a separate, later step (PropertiesPanel's
     * per-segment "Convert to arc"). */
    function finalizeSketchChain(): void {
      if (sketchChainPoints.length >= 2) {
        const segments: SketchSegment[] = sketchChainPoints.slice(1).map(() => ({ bow: 0 }));
        const fromAttachment = sketchChainAttachments[0] ?? null;
        const toAttachment = sketchChainAttachments[sketchChainAttachments.length - 1] ?? null;
        onCreateSketchRef.current([...sketchChainPoints], segments, fromAttachment, toAttachment);
      }
      cancelSketchChain();
    }

    /** Falcon, 2026-09-05: keeps a sketch endpoint pinned to a moved
     * node's port glued to its new position -- same spirit as
     * recomputeEdgeCurve for a real edge. Only ever touches
     * points[0]/points[last] (the two true ends this sketch can be
     * pinned at), never an interior waypoint. */
    function syncSketchEndpointsToNode(nodeId: NodeId): void {
      for (const sketch of sketchLayer.getAll()) {
        const points = [...sketch.points];
        let changed = false;
        if (sketch.fromAttachment && sketch.fromAttachment.nodeId === nodeId) {
          const pt = floorLayout.getAnchorPoint(nodeId, sketch.fromAttachment.anchorIndex);
          if (pt) {
            points[0] = pt;
            changed = true;
          }
        }
        if (sketch.toAttachment && sketch.toAttachment.nodeId === nodeId) {
          const pt = floorLayout.getAnchorPoint(nodeId, sketch.toAttachment.anchorIndex);
          if (pt) {
            points[points.length - 1] = pt;
            changed = true;
          }
        }
        if (changed) sketchLayer.update(sketch.id, { points });
      }
    }

    let lastViewW = 0;
    let lastViewH = 0;
    function resize(): void {
      zoomEaseRef.current.cancel();
      const parent = canvas!.parentElement;
      const width = parent ? parent.clientWidth : window.innerWidth;
      const height = parent ? parent.clientHeight : window.innerHeight;
      // Falcon, 2026-10-28 ("pag nagclick ako ng edit timeline nawawala na
      // ang exact na view"): the canvas got shorter but the camera zoom
      // stayed put, so the export frame framed different content. Rescale
      // the zoom by the frame's size change (an in-flight scene tween too)
      // so the view looks the same, just smaller/larger.
      if (lastViewW > 0 && lastViewH > 0 && (lastViewW !== width || lastViewH !== height)) {
        const factor = zoomForViewport(1, { w: lastViewW, h: lastViewH }, { w: width, h: height }, frameRatioRef.current);
        if (Number.isFinite(factor) && factor > 0 && Math.abs(factor - 1) > 0.0001) {
          camera.zoom *= factor;
          const tween = cameraTweenRef.current;
          if (tween) {
            tween.fromZoom *= factor;
            tween.toZoom *= factor;
          }
        }
      }
      lastViewW = width;
      lastViewH = height;
      const dpr = window.devicePixelRatio || 1;
      canvas!.width = Math.max(1, Math.floor(width * dpr));
      canvas!.height = Math.max(1, Math.floor(height * dpr));
      canvas!.style.width = `${width}px`;
      canvas!.style.height = `${height}px`;
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      const format = captureRef.current;
      if (format) {
        // The view keeps its on-screen size and framing; only the pixel
        // buffer becomes the export frame. object-fit shows that buffer
        // exactly where the frame sits, so pointer positions still line up.
        const size = captureSize(format, width, height, dpr);
        const { scale, offsetX, offsetY } = captureLayout(width, height, size);
        canvas!.width = size.width;
        canvas!.height = size.height;
        ctx!.setTransform(scale, 0, 0, scale, offsetX, offsetY);
      }
      // Resizing a canvas resets its context, so set this every time. The
      // recording takes these pixels 1:1; CSS only scales what's on screen.
      ctx!.imageSmoothingEnabled = true;
      ctx!.imageSmoothingQuality = 'high';
      canvas!.style.objectFit = format ? 'contain' : 'fill';
    }
    resizeRef.current = resize;
    resize();
    window.addEventListener('resize', resize);
    // Falcon, 2026-09-09 ("compare the buttom part of the home tab vs
    // the inserts buttom tab ... truncated"): switching ribbon tabs
    // changes the ribbon's own height (a taller INSERT tab pushes this
    // canvas's flex container shorter) without ever firing a `window`
    // resize event, so the listener above alone never re-measures --
    // the canvas keeps its stale (taller) buffer size and the browser
    // just clips whatever no longer fits in the now-shorter container,
    // cutting off content at the bottom. A ResizeObserver on the
    // canvas's own parent catches every layout-driven size change,
    // tab switches included, not just actual OS window resizes.
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && canvas!.parentElement ? new ResizeObserver(() => resize()) : undefined;
    if (resizeObserver && canvas!.parentElement) resizeObserver.observe(canvas!.parentElement);

    const directorWorld: DirectorWorld = {
      nodeBox(id) {
        const node = graph.getNode(id);
        const pos = scenePoses.get(id) ?? floorLayout.getNodePosition(id);
        if (!node || !pos) return undefined;
        const reach = NODE_RADIUS * 1.8 * (scenePoses.get(id)?.scale ?? 1);
        const body = { x: pos.x - reach, y: pos.y - reach, w: reach * 2, h: reach * 2 };
        return unionBox(hasChartCard(node.kind) ? [body, marketCardRect(pos, sectionsCardConfig(node, engine.getNodeState(node.id) ?? {}, graphPeriodRef.current))] : [body]);
      },
      playhead(id) {
        const node = graph.getNode(id);
        const pos = scenePoses.get(id) ?? floorLayout.getNodePosition(id);
        if (!node || !pos) return undefined;
        const state = engine.getNodeState(id) ?? {};
        const now = playheadOf(node, state, graphPeriodRef.current);
        if (!now) return undefined;
        const card = marketCardRect(pos, sectionsCardConfig(node, state, graphPeriodRef.current));
        return { x: card.x + now.x, y: card.y + card.h / 2 };
      },
      outEdges: (id) => graph.outputEdges(id).filter((e) => e.edgeKind !== 'dock' && e.edgeKind !== 'signal').map((e) => e.id),
      edgeEnds: (id) => graph.getEdge(id),
      edgeStart: (id) => floorLayout.getShownCurve(id)?.getPointAtProgress(0),
      items: () =>
        driver.getRenderItems().flatMap((item) => {
          const curve = floorLayout.getShownCurve(item.edgeId);
          return curve && item.progress >= 0 ? [{ id: item.id, edgeId: item.edgeId, progress: item.progress, at: curve.getPointAtProgress(item.progress) }] : [];
        }),
      producedFrom: (id) => driver.getArrival(id)?.producedIds ?? [],
    };

    let spot: Spotlight | undefined;
    let spotLevel = 0;

    /** Moves the camera for the smart scene holding it, if any. */
    function stepDirector(nowMs: number): Spotlight | undefined {
      const id = directorRef.current.sceneId();
      if (id === null) return undefined;
      const scene = cameraScenesPropRef.current.find((s) => s.id === id);
      if (!scene) {
        directorRef.current.release();
        return undefined;
      }
      const view = { w: canvas!.clientWidth, h: canvas!.clientHeight, ratio: frameRatioRef.current };
      const directed = directorRef.current.step(scene, directorWorld, view, nowMs);
      if (!directed) return undefined;
      camera.x = directed.pose.x;
      camera.y = directed.pose.y;
      camera.zoom = directed.pose.zoom;
      return directed.spotlight;
    }

    function drawSceneSpotlight(): void {
      if (!spot) return;
      const viewport = currentViewport();
      const rects = spot.boxes.map((b) => {
        const at = camera.worldToScreen({ x: b.x, y: b.y }, viewport);
        return { x: at.x, y: at.y, w: b.w * camera.zoom, h: b.h * camera.zoom };
      });
      const chosen = new Set(spot.nodeIds);
      const paths = graph.getAllEdges().flatMap((e) => {
        const curve = chosen.has(e.source) && chosen.has(e.target) && e.edgeKind !== 'dock' && !routeReveal(e.id) ? floorLayout.getShownCurve(e.id) : undefined;
        return curve ? [Array.from({ length: 25 }, (_, i) => camera.worldToScreen(curve.getPointAtProgress(i / 24), viewport))] : [];
      });
      drawSpotlight(ctx!, spotLevel, rects, paths, camera.zoom);
    }

    let lastZoomFrameMs = nowMs();
    const portDotSignatures: PortDotSignatures = new Map();
    function frame(nowMs: number): void {
      if (nowMs - picturesWarmedAt > 500) {
        picturesWarmedAt = nowMs;
        warmPictures(annotationLayer.getAll(), (id) => findPicture(customIconLibrary, id));
      }
      const profileStart = performance.now();
      onFrameRef.current?.();
      refreshReveal();
      const profileAfterApp = performance.now();
      /** Recording or preview: the content only, no editing aids. */
      const clean = captureRef.current !== null || previewRef.current;
      const sinceLastMs = Math.min(100, Math.max(0, nowMs - lastZoomFrameMs));
      zoomEaseRef.current.step(camera, currentViewport(), sinceLastMs);
      lastZoomFrameMs = nowMs;
      driver.update(nowMs, itemSizeOf);
      reportView();

      if (lastFrameMs !== null) {
        const frameDeltaMs = Math.min(MAX_FRAME_DELTA_MS, Math.max(0, nowMs - lastFrameMs));
        if (driver.isRunning()) animElapsedMs += frameDeltaMs;
      }
      lastFrameMs = nowMs;
      const elapsedMs = animElapsedMs;

      // Camera Scenes smooth transition (2026-09-15, second pass) --
      // runs every frame regardless of driver.isRunning(), same as the
      // rest of this render loop, so a scene jump still eases smoothly
      // while the sim is paused. Reads real wall-clock time (`nowMs`,
      // the rAF timestamp — same clock `performance.now()` used to
      // stamp `startMs` in jumpToCamera) rather than `elapsedMs` above,
      // since `elapsedMs` freezes while paused and a paused transition
      // should still visibly finish.
      const tween = cameraTweenRef.current;
      if (tween) {
        // A tween started this frame is stamped slightly after `nowMs`.
        const t = Math.max(0, Math.min(1, (nowMs - tween.startMs) / tween.durationMs));
        const eased = easeInOutCubic(t);
        camera.x = tween.fromX + (tween.toX - tween.fromX) * eased;
        camera.y = tween.fromY + (tween.toY - tween.fromY) * eased;
        camera.zoom = tween.fromZoom + (tween.toZoom - tween.fromZoom) * eased;
        if (t >= 1) cameraTweenRef.current = null;
      }

      refreshPose();
      const lit = stepDirector(nowMs);
      const spotTarget = lit?.strength ?? 0;
      if (lit) spot = lit;
      spotLevel += (spotTarget - spotLevel) * Math.min(1, sinceLastMs / SPOTLIGHT_FADE_MS);
      if (spotLevel < 0.005 && spotTarget === 0) spot = undefined;

      const cornerCursor = backdropResize?.corner ?? hoveredCorner;
      const frameCursor = frameDrag && frameDrag.mode !== 'pan' ? frameDrag.mode : hoveredFrameHandle;
      canvas!.style.cursor =
        frameCursor ? (frameCursor === 'rotate' ? 'grab' : 'nwse-resize') :
        cornerCursor ? (cornerCursor === 'nw' || cornerCursor === 'se' ? 'nwse-resize' : 'nesw-resize') :
        placementKindRef.current ||
        armedEdgeStyleRef.current ||
        sketchArmedRef.current ||
        multiSelectArmedRef.current ||
        measureArmedRef.current
          ? 'crosshair'
          : pointerMode === 'move' || pointerMode === 'pan'
            ? 'grabbing'
            : wireFromNodeId
              ? 'crosshair'
              : 'grab';

      const viewport = currentViewport();
      ctx!.clearRect(0, 0, viewport.width, viewport.height);
      const canvasTheme = CANVAS_THEMES[canvasBackgroundRef.current];
      ctx!.fillStyle = canvasTheme.background;
      ctx!.fillRect(0, 0, viewport.width, viewport.height);

      if (showGridRef.current) drawGrid(ctx!, camera, viewport, gridSpacingRef.current, canvasTheme.grid);
      if (skyCityRef.current) {
        for (const island of islands(wallsOf(commuteBoard().stations.filter((s) => !isGone(s.id))))) drawIsland(ctx!, island, (p) => camera.worldToScreen(p, viewport), camera.zoom);
      }

      // Backdrops: over the grid, under every wire, node and annotation.
      for (const a of annotationLayer.getAll()) {
        if (!a.backdrop) continue;
        const display = displayOf(a);
        const art = display && backdropArt(a);
        if (!art) continue;
        const box = backdropRect(a);
        const at = camera.worldToScreen({ x: box.x, y: box.y }, viewport);
        ctx!.save();
        ctx!.globalAlpha = art.alpha * (display.dimmed ? ANNOTATION_OUTSIDE_TIMEFRAME_ALPHA : 1) * (lookOf(`${ANNOTATION_KEY}${a.id}`)?.alpha ?? 1);
        ctx!.drawImage(art.img, at.x, at.y, box.w * camera.zoom, box.h * camera.zoom);
        ctx!.restore();
      }

      // Wires of numbered-port graphs follow their port dots.
      syncPortDots(graph, floorLayout, portDotSignatures);

      // Culling: only draw entities whose position intersects the
      // visible world rect (design doc §3 — virtualization).
      const bounds = camera.getVisibleWorldBounds(viewport, NODE_RADIUS * 4);
      const sel = clean ? null : selectionRef.current;

      // Falcon, 2026-09-05: if the sketch tool got disarmed by some
      // other means (switching tools, F8, etc.) while a multi-segment
      // chain was mid-flight, abandon it here rather than leaving a
      // stale chain that would otherwise resume on the next armed
      // click as if nothing happened.
      if (!sketchArmedRef.current && sketchChainPoints.length > 0) {
        sketchChainPoints = [];
        sketchChainAttachments = [];
        sketchLastCommitScreen = undefined;
      }
      // Falcon, 2026-09-14: same safety net as the sketch-chain
      // abandon above -- disarming the Measure tool mid-drag (a tab
      // switch, some other tool getting armed) drops the in-progress
      // line rather than leaving a stale one drawn on top of whatever
      // comes next.
      if (!measureArmedRef.current && pointerMode === 'measure-draw') {
        pointerMode = 'idle';
        measureOrigin = undefined;
        measureCurrent = undefined;
      }
      if (pointerMode !== 'move') dockGapHud = undefined;
      if (sketchStyleRef.current !== lastSketchStyle) {
        lastSketchStyle = sketchStyleRef.current;
        if (sketchChainPoints.length > 0) {
          sketchChainPoints = [];
          sketchChainAttachments = [];
          sketchLastCommitScreen = undefined;
        }
      }

      // --- Planning sketches (Falcon, 2026-09-03) — drawn first, so
      // real nodes/paths always read on top of a draft guide. Purely
      // visual: dashed, muted, no simulation meaning at all. ---
      for (const sketch of clean ? [] : sketchLayer.getAll()) {
        const isSketchSelected =
          (sel?.type === 'sketch' && sel.id === sketch.id) ||
          (sel?.type === 'multi' && sel.sketchIds.includes(sketch.id));
        const selectedSegmentIndex = sel?.type === 'sketch' && sel.id === sketch.id ? sel.segmentIndex : undefined;

        // Falcon, 2026-09-05 ("l3 connected non linear paths ... then
        // the middle path was converted to arc/curve path"): every
        // segment draws through curveBetween/bezierCurveTo whether
        // it's straight or bowed -- a bow of 0 degenerates to a
        // visually straight line, so there's no need for two separate
        // draw paths.
        for (let s = 0; s < sketch.segments.length; s++) {
          const from = sketch.points[s]!;
          const to = sketch.points[s + 1]!;
          const bezier = curveBetween(from, to, sketch.segments[s]!.bow);
          const isSegmentSelected = selectedSegmentIndex === s;
          const a = camera.worldToScreen(bezier.p0, viewport);
          const p1 = camera.worldToScreen(bezier.p1, viewport);
          const p2 = camera.worldToScreen(bezier.p2, viewport);
          const b = camera.worldToScreen(bezier.p3, viewport);
          ctx!.save();
          ctx!.setLineDash([7, 5]);
          ctx!.strokeStyle = isSegmentSelected
            ? 'rgba(245, 158, 11, 0.95)'
            : isSketchSelected
              ? 'rgba(124, 58, 237, 0.9)'
              : 'rgba(124, 58, 237, 0.45)';
          ctx!.lineWidth = isSegmentSelected
            ? Math.max(2.5, 3.5 * camera.zoom)
            : isSketchSelected
              ? Math.max(2, 3 * camera.zoom)
              : Math.max(1.5, 2 * camera.zoom);
          ctx!.beginPath();
          ctx!.moveTo(a.x, a.y);
          ctx!.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, b.x, b.y);
          ctx!.stroke();
          ctx!.restore();
          // A direction arrow reads clearly on a straight leg; a
          // curved leg's own arrow is deferred (Falcon, 2026-09-05:
          // "just the curve alone for now", same scope boundary as
          // tangent continuity).
          if (showPathDirectionRef.current && sketch.segments[s]!.bow === 0) {
            drawStraightDirectionArrow(ctx!, from, to, camera, viewport);
          }
        }
        // Falcon, 2026-09-05 ("there is no way i can snap a sketch to
        // a node's port"): a pinned end used to draw NOTHING of its
        // own -- it just happened to sit on top of the node's own
        // (always-drawn, tiny) port dot, which reads identically to
        // "close but not actually attached". Loose ends still get the
        // same hollow ring as before; pinned ends now get an
        // unmistakably different solid green ring right on top of
        // that port, so the two states are never confused for one
        // another again. Only the TRUE first/last waypoint is a real
        // "end"; interior points are plain shape joints and never
        // attachable.
        if (sketch.fromAttachment) {
          drawPinnedEndpointMarker(ctx!, sketch.points[0]!, camera, viewport);
        } else {
          drawLooseEndpointMarker(ctx!, sketch.points[0]!, camera, viewport);
        }
        if (sketch.toAttachment) {
          drawPinnedEndpointMarker(ctx!, sketch.points[sketch.points.length - 1]!, camera, viewport);
        } else {
          drawLooseEndpointMarker(ctx!, sketch.points[sketch.points.length - 1]!, camera, viewport);
        }
      }
      if (!clean && pointerMode === 'sketch-draw' && sketchChainPoints.length > 0 && sketchDrawCurrent) {
        // Falcon, 2026-09-05 ("l3 connected non linear paths"): a
        // multi-segment chain is built one click at a time -- this
        // draws every already-committed waypoint as a solid run PLUS
        // one more live segment out to wherever the NEXT click would
        // land, so the whole in-progress shape (not just its last
        // leg) stays visible between clicks.
        const headWorld =
          hoveredAnchor && !hoveredAnchor.occupied
            ? hoveredAnchor.point
            : (hoveredPathSnapPoint ?? sketchDrawCurrent);
        const chainStart = sketchChainPoints[0]!;
        const a = camera.worldToScreen(chainStart, viewport);
        ctx!.save();
        ctx!.setLineDash([7, 5]);
        ctx!.strokeStyle = 'rgba(124, 58, 237, 0.7)';
        ctx!.lineWidth = Math.max(1.5, 2 * camera.zoom);
        ctx!.beginPath();
        ctx!.moveTo(a.x, a.y);
        for (let i = 1; i < sketchChainPoints.length; i++) {
          const p = camera.worldToScreen(sketchChainPoints[i]!, viewport);
          ctx!.lineTo(p.x, p.y);
        }
        const headScreen = camera.worldToScreen(headWorld, viewport);
        ctx!.lineTo(headScreen.x, headScreen.y);
        ctx!.stroke();
        ctx!.restore();
        const b = headScreen;
        if (sketchChainAttachments[0]) {
          drawAnchorRing(ctx!, a, camera.zoom, 'rgba(124, 58, 237, 0.9)');
        }
        // Falcon, 2026-09-05: "the path should also have green and
        // red at the end when drawing mode or sketch mode was
        // activated" -- the fixed origin (where the drag STARTED) is
        // always the outgoing end, red; the moving head (where it
        // would attach if released now) is always the incoming end,
        // green -- independent of whether anything is actually under
        // the cursor yet.
        drawEndpointDot(ctx!, a, camera.zoom, ANCHOR_ROLE_COLOR.out);
        drawEndpointDot(ctx!, b, camera.zoom, ANCHOR_ROLE_COLOR.in);
      }
      if (!clean && (pointerMode === 'wire' || pointerMode === 'style-wire' || pointerMode === 'sketch-draw') && hoveredAnchor) {
        const screenPt = camera.worldToScreen(hoveredAnchor.point, viewport);
        drawAnchorRing(
          ctx!,
          screenPt,
          camera.zoom,
          hoveredAnchor.occupied ? 'rgba(255, 93, 93, 0.9)' : 'rgba(46, 204, 113, 0.9)',
        );
      }
      // Falcon, 2026-09-05: "allow snapping paths ... to other paths"
      // -- visual alignment only for now (no junction exists yet to
      // actually attach to), shown only when no port dot is already
      // being targeted so the two hints never compete for the same
      // spot.
      if (!clean && pointerMode === 'sketch-draw' && !hoveredAnchor && hoveredPathSnapPoint) {
        drawPathSnapMarker(ctx!, camera.worldToScreen(hoveredPathSnapPoint, viewport), camera.zoom);
      }

      // --- Three-pass path render stack (design doc §5.2) ---
      const edges = graph.getAllEdges();
      const baseAlpha = ctx!.globalAlpha;
      for (const edge of edges) {
        const curve = floorLayout.getShownCurve(edge.id);
        if (!curve) continue;
        ctx!.globalAlpha = baseAlpha * edgeOpacity(edge.id);
        // Docking (design doc §5.6, 2026-09-09): a dock edge is a real
        // item-carrying edge to SimEngine, but it isn't a path the
        // user drew -- it renders as a small connector seam between
        // the two touching nodes instead of the normal conveyor/tube
        // stack (no belt phase, no copper check, none of that applies
        // to a joint that's meant to read as "one unit").
        if (edge.edgeKind === 'dock') {
          // Seam visibility (Falcon, 2026-09-14, follow-up to the
          // "normal positioning" docking change): now that a docked
          // node isn't force-relocated to a fixed gap, the real
          // body-to-body distance can vary drag to drag. Only draw
          // the seam plate when that real gap (bodyGap, the same
          // primitive the Measure tool's "Edge → Edge" snap uses) is
          // small enough to actually read as a connector bridging the
          // two bodies -- a docked pair sitting farther apart than
          // DOCK_SEAM_MAX_GAP still moves/wires together, it just
          // renders with no seam mark, rather than a stub plate
          // floating in visible dead space.
          const sourcePos = floorLayout.getShownPosition(edge.source);
          const targetPos = floorLayout.getShownPosition(edge.target);
          if (sourcePos && targetPos) {
            const gapWorld = bodyGap(sourcePos, targetPos);
            if (gapWorld <= DOCK_SEAM_MAX_GAP) {
              paintRoute(edge.id, curve, () => drawDockSeam(ctx!, curve, camera, viewport, gapWorld));
            }
          }
          continue;
        }
        // A wire at a collector is an optic fibre: a faint strand with pulses of
        // light running along it while the simulation runs (or always, if its
        // collector is set to). The pulses are drawn only; nothing moves.
        const fibreEnds = [graph.getNode(edge.source), graph.getNode(edge.target)];
        if (edge.edgeKind === 'signal' && fibreEnds.some((n) => n?.kind === 'collector')) {
          const [from, to] = fibreEnds;
          let color = TRUNK_COLOR;
          if (to?.kind === 'progress') color = progressSeries(to, graph, skinConfig, (id) => engine.getNodeState(id)).find((s) => s.edgeId === edge.id)?.color ?? COLLECTOR_LIGHT;
          else if (from?.kind !== 'collector' && from) color = nodeSkinDefaults[from.kind].fill;
          const running = driver.isRunning();
          const lit = running || fibreEnds.some((n) => n?.kind === 'collector' && collectorSettings(n.config).alwaysGlow);
          paintRoute(edge.id, curve, (path) => {
            drawFibre(ctx!, path, camera, viewport, color, lit);
            if (lit) drawPulses(ctx!, path, camera, viewport, edge.id, color, running ? elapsedMs : nowMs);
          });
          continue;
        }
        // A Progress Graph's observer link: dashes in its series' color.
        const graphNode = graph.getNode(edge.target);
        if (graphNode?.kind === 'progress') {
          const series = progressSeries(graphNode, graph, skinConfig, (id) => engine.getNodeState(id)).find((s) => (s.edgeId ? s.edgeId === edge.id : s.id === edge.source));
          if (series?.hideLink) continue;
          paintRoute(edge.id, curve, (path) => {
            const points = samplePoints(path).map((p) => camera.worldToScreen(p, viewport));
            ctx!.save();
            ctx!.beginPath();
            points.forEach((p, i) => (i === 0 ? ctx!.moveTo(p.x, p.y) : ctx!.lineTo(p.x, p.y)));
            ctx!.strokeStyle = series?.color ?? '#94a3b8';
            ctx!.lineWidth = Math.max(1.2, 2.2 * camera.zoom);
            ctx!.lineJoin = 'round';
            ctx!.setLineDash([7 * camera.zoom, 5 * camera.zoom]);
            ctx!.stroke();
            ctx!.restore();
          });
          continue;
        }
        const skin = skinConfig.getEdgeSkin(edge.id);
        const beltPhase = beltPhaseDistance(driver.getSimTicks(), edge.flowRate, floorLayout.getEdgeCurve(edge.id)?.totalLength ?? curve.totalLength);
        // Copper glow (design doc §5.5, 2026-09-09): reads whichever
        // end of THIS edge is a Sensor (direction-agnostic, per
        // Falcon) and uses that Sensor's own last-evaluated condition
        // — the same `lastConditionMet` sensor.ts's evaluateSignals
        // already tracks, no new runtime state of its own.
        let copperTriggered = false;
        if (skin.style === 'copper') {
          const sourceKind = graph.getNode(edge.source)?.kind;
          const sensorNodeId =
            sourceKind === 'sensor' ? edge.source : graph.getNode(edge.target)?.kind === 'sensor' ? edge.target : undefined;
          if (sensorNodeId) copperTriggered = engine.getNodeState(sensorNodeId)?.lastConditionMet === true;
        }
        paintRoute(edge.id, curve, (path) => drawPathUnder(ctx!, path, camera, viewport, skin, beltPhase, copperTriggered));
      }

      ctx!.globalAlpha = baseAlpha;

      // Chart cards: over the paths, under the nodes and tokens.
      const chartNodes = graph
        .getAllNodes()
        .filter((n) => hasChartCard(n.kind))
        .sort((a, b) => skinConfig.getNodeZIndex(a.id) - skinConfig.getNodeZIndex(b.id));
      for (const node of chartNodes) {
        const pos = floorLayout.getShownPosition(node.id);
        if (!pos) continue;
        const state = engine.getNodeState(node.id) ?? {};
        const card = marketCardRect(pos, sectionsCardConfig(node, state, graphPeriodRef.current));
        if (card.x > bounds.maxX || card.x + card.w < bounds.minX || card.y > bounds.maxY || card.y + card.h < bounds.minY) continue;
        const topLeft = camera.worldToScreen({ x: card.x, y: card.y }, viewport);
        const look = fadeLook(lookOf(node.id), nodeOpacity(node.id));
        if (look === null) continue;
        if (look) beginLayer(look, camera.worldToScreen(pos, viewport));
        const pose = floorLayout.getNodePose(node.id);
        ctx!.save();
        if (pose) turnAbout(camera.worldToScreen(pos, viewport), pose);
        if (node.kind === 'orderbook') {
          drawMarketCard(ctx!, node, state, topLeft, camera.zoom, card.w, card.h, { animator: ladders, nowMs: elapsedMs, running: driver.isRunning(), numbers: numberAnimator });
        } else if (node.kind === 'fx') {
          drawFxCard(ctx!, node, state, topLeft, camera.zoom, card.w, card.h, { animator: numberAnimator, elapsedMs });
        } else if (sectionsModeOf(node.config)) {
          const series = progressSeries(node, graph, skinConfig, (id) => engine.getNodeState(id));
          const tracked = series.map((s) => graph.getNode(s.nodeId ?? s.id)!);
          const symbol = series.some((s) => s.money) ? progressSymbol(node.config, tracked) : '';
          drawSectionsCard(ctx!, sectionsCardData(node, state, symbol, elapsedMs, graphPeriodRef.current, graphAxisRef.current), topLeft, camera.zoom, card.w, card.h, { minX: bounds.minX - card.x, maxX: bounds.maxX - card.x, freezeX: camera.screenToWorld({ x: exportFrame(viewport.width, viewport.height, frameRatioRef.current).x, y: 0 }, viewport).x - card.x });
        } else {
          const series = progressSeries(node, graph, skinConfig, (id) => engine.getNodeState(id));
          const tracked = series.map((s) => graph.getNode(s.nodeId ?? s.id)!);
          drawProgressCard(ctx!, node.config, series, progressSymbol(node.config, tracked), progressHistory(state), topLeft, camera.zoom, card.w, card.h, { draw: { animator: numberAnimator, elapsedMs }, nodeId: node.id, state });
        }
        const dots = clean ? undefined : portDotsOf(node, pos);
        if (dots) {
          const live = new Set(graph.inputEdges(node.id).map((e) => e.id));
          drawPortDots(ctx!, dots, graphPortsOf(node.config), live, (p) => camera.worldToScreen(p, viewport), camera.zoom);
        }
        if (sel?.type === 'node' && sel.id === node.id && sectionsModeOf(node.config)) {
          drawSectionGrips(ctx!, graphSectionsOf(node.config), topLeft, camera.zoom, cardThemeOf(node.config));
        }
        if (sel?.type === 'node' && sel.id === node.id && !sectionsModeOf(node.config)) {
          drawCardHandle(ctx!, camera.worldToScreen(cardHandlePoint(pos, node.config), viewport), camera.zoom);
        }
        ctx!.restore();
        endLayer();
      }

      const renderItems = driver.getRenderItems();
      // How many packets each path is carrying: a crowded glow path drops the
      // amount labels, which would only pile on top of each other.
      const load = new Map<string, number>();
      for (const r of renderItems) if (r.progress >= 0) load.set(r.edgeId, (load.get(r.edgeId) ?? 0) + 1);
      for (const renderItem of renderItems) {
        const curve = floorLayout.getShownCurve(renderItem.edgeId);
        if (!curve) continue;
        ctx!.globalAlpha = baseAlpha * edgeOpacity(renderItem.edgeId);
        // A dock edge's in-flight item (there for at most one tick,
        // given App.tsx's DOCK_FLOW_RATE) never gets its own token —
        // it would just flash as a stray dot in the tiny seam gap.
        if (graph.getEdge(renderItem.edgeId)?.edgeKind === 'dock') continue;
        // No-overlap spacing (Falcon, 2026-09-09): an item SimEngine
        // has held back into negative progress (see SimEngine.
        // advanceItems's own doc comment) hasn't actually entered this
        // path yet — it's waiting its turn in a virtual queue behind
        // the start. Nothing to draw for it until progress climbs back
        // past 0; getPointAtProgress isn't meant to extrapolate beyond
        // the curve's own start/end.
        if (renderItem.progress < 0) continue;
        // Nothing travels past the drawn end of a route.
        const drawn = routeReveal(renderItem.edgeId);
        if (drawn && (drawn.amount <= 0 || renderItem.progress > drawn.amount)) continue;
        const worldPoint = curve.getPointAtProgress(renderItem.progress);
        if (
          worldPoint.x < bounds.minX ||
          worldPoint.x > bounds.maxX ||
          worldPoint.y < bounds.minY ||
          worldPoint.y > bounds.maxY
        ) {
          continue;
        }
        const skin = skinConfig.getEdgeSkin(renderItem.edgeId);
        let rotation = getItemRotation(skin.itemOrientation, curve, renderItem.progress, elapsedMs, skin.spinSpeed);
        const screen = camera.worldToScreen(worldPoint, viewport);
        if (isOrderType(renderItem.type)) {
          drawOrderToken(ctx!, screen, camera.zoom, renderItem.type, elapsedMs);
          continue;
        }
        const route = graph.getEdge(renderItem.edgeId);
        const from = route && graph.getNode(route.source);
        const override = skin.itemIcon ?? (from?.kind === 'station' ? (from.config.itemIcon as string | undefined) : undefined);
        const look = routeLook(objectRegistry, renderItem, {
          override,
          chamber: from?.kind === 'station' || (!!route && graph.getNode(route.target)?.kind === 'station'),
        });
        const objectType = look ?? objectRegistry.resolve(renderItem.type);
        // Icons stay upright, and big enough to read when zoomed far out.
        const radius = look ? Math.max(5, objectType.size * camera.zoom) : objectType.size * camera.zoom;
        if (look && !isPersonShape(look.shape)) rotation = 0;
        const glows = skin.style === 'glow';
        const mini = isMiniShape(objectType.shape);
        const sign = renderItem.currency ? currencySymbol(renderItem.currency) : '';
        let color = objectType.color;
        const tank = route && [graph.getNode(route.target), from].find((n) => n?.kind === 'tank' && tankSettings(n.config).mode === 'stacked');
        if (tank && !look) {
          const palette = tankSettings(tank.config);
          color = palette.segmentColors[renderItem.type] ?? DEFAULT_SEGMENT_COLORS[renderItem.type] ?? color;
        }
        let gait: Gait | undefined;
        if (isPersonShape(objectType.shape)) {
          // Faces the way it travels, whatever the path's item orientation;
          // its stride follows the ground covered, so its feet keep pace.
          rotation = curve.getTangentAngleAtProgress(renderItem.progress) + (renderItem.returning ? Math.PI : 0);
          const own = itemSeed(renderItem.id);
          gait = {
            walk: driver.getWalk(renderItem.id),
            phase: (renderItem.progress * (floorLayout.getEdgeCurve(renderItem.edgeId)?.totalLength ?? curve.totalLength)) / (objectType.size * STRIDE_PER_SIZE) + own,
            ms: driver.getClockMs() + own * 7000,
          };
          color = personInk(objectType.shape, color, boardTone(canvasTheme.background));
        }
        if (glows) {
          const placed = drawGlow(ctx!, curve, camera, viewport, {
            bare: mini,
            light: boardTone(canvasTheme.background).ink !== '#ece7da',
            itemId: renderItem.id,
            progress: renderItem.progress,
            returning: renderItem.returning,
            split: !!graph.getEdge(renderItem.edgeId)?.exchange,
            color,
            size: objectType.size,
            spread: skin.strokeWidth,
            look: skin.glowLook,
            crowd: load.get(renderItem.edgeId),
          });
          // A mini item rides its own light, tilted a little by its lane.
          if ((mini || look) && placed) {
            drawItemToken(ctx!, placed.head, radius, rotation + placed.lane * 0.18, color, color, objectType.shape, objectType.icon, sign, gait, objectType.look, boardTone(canvasTheme.background).ink === '#ece7da');
          }
        } else {
          drawItemToken(
            ctx!,
            screen,
            radius,
            rotation,
            color,
            darkenHex(color, 0.32),
            objectType.shape,
            objectType.icon,
            sign,
            gait,
            objectType.look,
            boardTone(canvasTheme.background).ink === '#ece7da',
          );
        }
        // Valued items show their amount beside the token (Economics,
        // 2026-10-24); label per item.currency, none = numbers only.
        if (typeof renderItem.value === 'number' && !renderItem.hideValue && camera.zoom >= 0.4 && !(glows && (load.get(renderItem.edgeId) ?? 0) > 3)) {
          const text = formatPeso(renderItem.value, currencySymbol(renderItem.currency));
          const fontPx = Math.max(9, Math.min(16, 11 * camera.zoom));
          ctx!.save();
          ctx!.font = `600 ${fontPx}px system-ui, sans-serif`;
          ctx!.textAlign = 'center';
          ctx!.textBaseline = 'bottom';
          ctx!.lineJoin = 'round';
          ctx!.lineWidth = 3;
          ctx!.strokeStyle = 'rgba(255,255,255,0.9)';
          const labelY = screen.y - (look ? radius : radius / 2) - 2;
          ctx!.strokeText(text, screen.x, labelY);
          ctx!.fillStyle = '#0f172a';
          ctx!.fillText(text, screen.x, labelY);
          ctx!.restore();
        }
      }

      for (const edge of edges) {
        // A dock's seam was already drawn (and is all it ever draws)
        // in the under-pass above — no over-pass overlay, no
        // direction arrow (its two nodes' own positions already say
        // which is which), and it's never independently selectable
        // (hitTestEdge excludes it — see that function's own comment).
        if (edge.edgeKind === 'dock') continue;
        const curve = floorLayout.getShownCurve(edge.id);
        if (!curve) continue;
        ctx!.globalAlpha = baseAlpha * edgeOpacity(edge.id);
        const skin = skinConfig.getEdgeSkin(edge.id);
        if (graph.getNode(edge.target)?.kind !== 'progress') paintRoute(edge.id, curve, (path) => drawPathOver(ctx!, path, camera, viewport, skin));
        const drawn = routeReveal(edge.id);
        // Arrows wait for the whole route: part of one points nowhere yet.
        if (!drawn) {
          if (edge.twoWay || edge.exchange) drawPathDirectionArrow(ctx!, curve, camera, viewport, true);
          // Each lane of a two-lane route always shows which way it runs.
          else if (showPathDirectionRef.current || floorLayout.laneProvider(edge.id)) drawPathDirectionArrow(ctx!, curve, camera, viewport);
        } else if (drawn.entering && drawn.glowTip && drawn.amount > 0) {
          drawGlowTip(ctx!, camera.worldToScreen(curve.getPointAtProgress(drawn.amount), viewport), skin.color, camera.zoom);
        }
        if (
          (sel?.type === 'edge' && sel.id === edge.id) ||
          (sel?.type === 'multi' && sel.edgeIds.includes(edge.id))
        ) {
          drawCurveSelectionHighlight(ctx!, curve, camera, viewport);
        }
      }

      ctx!.globalAlpha = baseAlpha;

      // Style-wire drag line when the origin is FLOATING (Falcon,
      // 2026-09-05: permissive start, mirroring sketch-draw) -- the
      // pinned-origin case is handled by the wireFromNodeId block
      // right below via a node-position lookup, which a floating
      // origin has no node to look up.
      if (!clean && pointerMode === 'style-wire' && !wireFromNodeId && styleDrawOrigin && wireCurrentWorld) {
        const headWorld = hoveredAnchor && !hoveredAnchor.occupied ? hoveredAnchor.point : wireCurrentWorld;
        const a = camera.worldToScreen(styleDrawOrigin, viewport);
        const b = camera.worldToScreen(headWorld, viewport);
        ctx!.save();
        ctx!.setLineDash([6, 4]);
        ctx!.strokeStyle = 'rgba(37, 99, 235, 0.7)';
        ctx!.lineWidth = Math.max(1.5, 2 * camera.zoom);
        ctx!.beginPath();
        ctx!.moveTo(a.x, a.y);
        ctx!.lineTo(b.x, b.y);
        ctx!.stroke();
        ctx!.restore();
        drawEndpointDot(ctx!, a, camera.zoom, ANCHOR_ROLE_COLOR.out);
        drawEndpointDot(ctx!, b, camera.zoom, ANCHOR_ROLE_COLOR.in);
      }

      // Live wire-drag line, drawn under the nodes so the node bodies
      // still read clearly on top of it.
      if (!clean && wireFromNodeId && wireCurrentWorld) {
        const fromPos = floorLayout.getNodePosition(wireFromNodeId);
        if (fromPos) {
          const headWorld =
            hoveredAnchor && !hoveredAnchor.occupied && hoveredAnchor.nodeId !== wireFromNodeId
              ? hoveredAnchor.point
              : wireCurrentWorld;
          const a = camera.worldToScreen(fromPos, viewport);
          const b = camera.worldToScreen(headWorld, viewport);
          ctx!.save();
          ctx!.setLineDash([6, 4]);
          ctx!.strokeStyle = 'rgba(37, 99, 235, 0.7)';
          ctx!.lineWidth = Math.max(1.5, 2 * camera.zoom);
          ctx!.beginPath();
          ctx!.moveTo(a.x, a.y);
          ctx!.lineTo(b.x, b.y);
          ctx!.stroke();
          ctx!.restore();
          if (wireFromAnchorIndex !== undefined) {
            const sourceAnchorPoint = floorLayout.getAnchorPoint(wireFromNodeId, wireFromAnchorIndex);
            if (sourceAnchorPoint) {
              drawAnchorRing(ctx!, camera.worldToScreen(sourceAnchorPoint, viewport), camera.zoom, 'rgba(37, 99, 235, 0.9)');
            }
          }
          drawEndpointDot(ctx!, a, camera.zoom, ANCHOR_ROLE_COLOR.out);
          drawEndpointDot(ctx!, b, camera.zoom, ANCHOR_ROLE_COLOR.in);
        }
      }

      // --- Nodes: octagon body + icon + badge, sorted by skin-owned
      // z-order (design doc §4.1, §4.5) so higher zIndex paints last. ---
      const visibleNodes: { node: NodeDef; pos: Point }[] = [];
      for (const node of graph.getAllNodes()) {
        const pos = floorLayout.getShownPosition(node.id);
        if (!pos) continue;
        if (pos.x < bounds.minX || pos.x > bounds.maxX || pos.y < bounds.minY || pos.y > bounds.maxY) continue;
        visibleNodes.push({ node, pos });
      }
      visibleNodes.sort((a, b) => skinConfig.getNodeZIndex(a.node.id) - skinConfig.getNodeZIndex(b.node.id));

      // FBP014 (2026-09-05): marquee bounds computed once per frame
      // (world space) so every node's live-preview ring below is a
      // cheap containment check, not a re-derivation.
      const marqueeBounds =
        !clean && pointerMode === 'marquee' && marqueeOrigin && marqueeCurrent
          ? {
              minX: Math.min(marqueeOrigin.x, marqueeCurrent.x),
              maxX: Math.max(marqueeOrigin.x, marqueeCurrent.x),
              minY: Math.min(marqueeOrigin.y, marqueeCurrent.y),
              maxY: Math.max(marqueeOrigin.y, marqueeCurrent.y),
            }
          : null;

      // Reactive characters: every one is read every frame, drawn or not.
      const characterSources: CharacterSources = {
        getNode: (id) => graph.getNode(id),
        getState: (id) => engine.getNodeState(id),
        getInputEdges: (id) => graph.inputEdges(id),
        getOutputEdges: (id) => graph.outputEdges(id),
        getEdge: (id) => graph.getEdge(id),
      };
      // Characters cycle on Timeline time, so scrubbing and every export take
      // show the same pose; parked at 0:00, on the animation clock.
      const timelineMs = overlayClock.isPlaying() || overlayClock.getElapsedMs() > 0 ? overlayClock.getElapsedMs() : undefined;
      const moodClock = { tick: engine.getTick(), nowMs: elapsedMs, phaseMs: timelineMs ?? elapsedMs, running: driver.isRunning() };
      const actionScenes = cameraScenesPropRef.current;
      const actionSpans = layoutSpans(actionScenes);
      const posedScene = isLive() ? undefined : actionScenes.find((s) => s.id === (layoutEditRef.current ?? selectedSceneRef.current));
      const actionOf = (key: string, fallback: ReactiveSettings['action']): ActionState =>
        resolveAction({
          cues: cuesRef.current,
          spans: actionSpans,
          key,
          fallback,
          // A scene being edited shows its own action.
          picked: posedScene?.layout?.actions?.[key],
          timelineMs: posedScene ? undefined : timelineMs,
          ambientMs: elapsedMs,
        });
      const tone = boardTone(CANVAS_THEMES[canvasBackgroundRef.current].background);
      const nodeFrames = new Map<string, CharacterFrame>();
      for (const node of graph.getAllNodes()) {
        const c = skinConfig.getNodeCharacter(node.id);
        // On a badge the figure is always pencil on the badge's own colour.
        if (!c) continue;
        const onBadge = c.badge !== false;
        const cueState = engine.getNodeState(node.id);
        const cued = cueState?.cueMood as MoodSetting | undefined;
        const frame = characters.frame(`n:${node.id}`, c.character, cued ? { ...c, mood: cued } : c, node.id, characterSources, moodClock, onBadge ? undefined : tone, cueGesture(cueState), actionOf(node.id, c.action));
        nodeFrames.set(node.id, frame);
      }
      const annotationFrames = new Map<string, CharacterFrame>();
      for (const a of annotationLayer.getAll()) {
        if (a.kind !== 'custom' || a.backdrop || !a.customIconId || !(a.reactive || isMultiState(customIconLibrary, a.customIconId))) continue;
        const cueState = engine.getNodeState(`${ANNOTATION_KEY}${a.id}`);
        const cued = cueState?.cueMood as MoodSetting | undefined;
        annotationFrames.set(a.id, characters.frame(`a:${a.id}`, a.customIconId, cued ? { ...a.reactive, mood: cued } : (a.reactive ?? {}), undefined, characterSources, moodClock, a.badge ? undefined : tone, cueGesture(cueState), actionOf(`${ANNOTATION_KEY}${a.id}`, a.reactive?.action)));
      }

      for (const { node, pos } of visibleNodes) {
        const screen = camera.worldToScreen(pos, viewport);
        const r = NODE_RADIUS * camera.zoom;
        const look = fadeLook(lookOf(node.id), nodeOpacity(node.id));
        if (look === null) continue;
        if (look) beginLayer(look, screen);
        const pose = floorLayout.getNodePose(node.id);
        ctx!.save();
        if (pose) turnAbout(screen, pose);
        const state = engine.getNodeState(node.id) ?? {};
        // 2026-09-10 follow-up (Falcon: "i want the source node to
        // have a set or limited spawn feature like a switch"): once a
        // limited Source has actually hit its ceiling, dim it the same
        // way the manual `active` switch already does — same "dim
        // color, not fade out" treatment (drawNode's own doc comment),
        // just a second reason to apply it. SimEngine.
        // sourceCanSpawnThisTick reads the exact same two fields to
        // decide whether to actually spawn; this is purely the visual
        // side of that same gate.
        const spawnLimitReached =
          node.kind === 'source' &&
          node.config.spawnLimitEnabled === true &&
          (typeof state.spawnedCount === 'number' ? state.spawnedCount : 0) >=
            (typeof node.config.spawnLimit === 'number' ? node.config.spawnLimit : 0);
        const switchedOff = state.cueActive === false || (node.kind === 'source' && state.cueActive === undefined && node.config.active === false);
        const isDimmedSource = switchedOff || (node.kind === 'source' && spawnLimitReached);
        const nodeIconSkin = skinConfig.getNodeIcon(node.id);
        // Animated icons (animatedIcons.ts): pick the clip from the
        // node's own activity, or loop always in 'continuous' mode.
        // Driven by the sim clock so a paused sim freezes the motion.
        const iconAnim =
          nodeIconSkin && isAnimatedIcon(nodeIconSkin.icon)
            ? nodeIconSkin.animMode === 'continuous'
              ? iconAnimator.continuous(elapsedMs)
              : iconAnimator.triggered(node.id, state, elapsedMs)
            : undefined;
        if (node.kind === 'collector') {
          const dots = collectorDots(pos);
          const running = driver.isRunning();
          drawCollector(ctx!, screen, camera.zoom, {
            glow: running || collectorSettings(node.config).alwaysGlow,
            clockMs: running ? elapsedMs : nowMs,
            wired: dots.map((_, i) => floorLayout.isAnchorOccupied(node.id, 8 + i)),
            dots: dots.map((p) => camera.worldToScreen(p, viewport)),
          });
        } else if (node.kind === 'tank') {
          drawTank(ctx!, node, state, screen, camera.zoom, {
            light: boardTone(canvasTheme.background).ink !== '#ece7da',
            background: canvasTheme.background,
            selected: !clean && selectionRef.current?.type === 'node' && selectionRef.current.id === node.id,
            animator: numberAnimator,
            elapsedMs,
          });
        } else if (node.kind === 'station') {
          const { sector, takes } = stationSettings(node.config);
          const money = getBadgeCount(node, state);
          const picked = !clean && selectionRef.current?.type === 'node' && selectionRef.current.id === node.id;
          const tone = boardTone(CANVAS_THEMES[canvasBackgroundRef.current].background);
          if (sector === 'elevator') {
            const wall = wallsOf(commuteBoard().stations).find((w) => w.id === node.id)!;
            drawShaft(ctx!, camera.worldToScreen(wall, viewport), wall.w * camera.zoom, wall.h * camera.zoom, camera.zoom, tone, picked);
          } else if (sector === 'agricultural' && skyCityRef.current) {
            drawPlot(ctx!, screen, STATION_W, STATION_H, camera.zoom, tone, '', picked);
          } else if (sector === 'storage') {
            const stock = stationOutbox(state);
            const { capacity } = storageSettings(node.config);
            drawStation(ctx!, screen, camera.zoom, {
              title: 'STORAGE',
              held: `${stock.length} / ${capacity}`,
              sector,
              color: sectorInfo(sector).color,
              tone,
              selected: picked,
              fill: stock.length / capacity,
              money: !!stock[0]?.value,
            });
          } else drawStation(ctx!, screen, camera.zoom, {
            title: sectorInfo(sector).label.toUpperCase(),
            held: takes === 'money' ? String(money ?? '') : takes === 'goods' ? `${stationGoods(state)} in stock` : '',
            sector,
            color: sectorInfo(sector).color,
            tone: boardTone(CANVAS_THEMES[canvasBackgroundRef.current].background),
            selected: !clean && selectionRef.current?.type === 'node' && selectionRef.current.id === node.id,
          });
        } else {
          drawNode(
            ctx!,
            node,
            state,
            screen,
            r,
            camera.zoom,
            nodeIconSkin,
            isDimmedSource,
            !clean && showNodeWarningsRef.current && node.config.showWarning !== false,
            iconAnim,
            !clean,
            nodeCharacterArt(node.id, nodeFrames, screen),
            { animator: numberAnimator, elapsedMs },
          );
        }
        if (!clean && skinConfig.getNodeLocked(node.id)) {
          drawNodeLockBadge(ctx!, screen, r, camera.zoom);
        }
        if (node.kind === 'agent') {
          const book = marketRoute(graph.outputEdges(node.id), (id) => graph.getNode(id), (id) => graph.outputEdges(id))?.book;
          const bookState = book && (engine.getNodeState(book.id) ?? {});
          const view = marginView(node, state, bookState?.market as Market | undefined, (id) => graph.getNode(id), (id) => engine.getNodeState(id));
          const liquidation = state.liquidation as Liquidation | undefined;
          const margin = view.borrowed > 0 || liquidation ? { view, liquidation, elapsedMs } : undefined;
          drawAgentReadout(ctx!, node, state, book && { node: book, state: bookState! }, screen, r, camera.zoom, margin, { animator: numberAnimator, elapsedMs });
        }
        // Account (2026-10-24): "reveal obligations" -- a pill beside
        // each wired output port with what that port must pay, red
        // when the balance can't cover it right now, plus the
        // approximate monthly total below the node.
        if (node.kind === 'account' && node.config.showObligations === true && camera.zoom >= 0.4) {
          const schedules = (node.config.schedules ?? {}) as Record<
            string,
            { kind?: string; days?: number; day?: number; monthDays?: number[]; amount?: number; amounts?: number[] } | undefined
          >;
          const sym = currencySymbol(node.config.currencyLabel);
          const dueCounts = (state.dueCounts ?? {}) as Record<string, number>;
          const overdraftCent = accountOverdraftLimit(node.config);
          const balance = typeof state.balance === 'number' ? state.balance : 0;
          const seen = new Set<number>();
          let monthly = 0;
          ctx!.save();
          ctx!.font = `600 ${Math.max(9, 11 * camera.zoom)}px system-ui, sans-serif`;
          ctx!.textBaseline = 'middle';
          for (const e of graph.outputEdges(node.id)) {
            if (!e.active || e.edgeKind === 'signal' || seen.has(e.sourcePort)) continue;
            seen.add(e.sourcePort);
            const sch = schedules[String(e.sourcePort)];
            const amts = sch ? scheduleAmounts(sch).map(pesoToCentavos) : [];
            // The amount the NEXT payout on this port will use (rotating list).
            const cent = amts.length > 0 ? (amts[(dueCounts[String(e.sourcePort)] ?? 0) % amts.length] ?? 0) : 0;
            const avgCent = amts.length > 0 ? amts.reduce((a, b) => a + b, 0) / amts.length : 0;
            let text = 'no schedule';
            if (sch && avgCent > 0) {
              const money = amts.length > 1 ? amts.map((c) => formatPeso(c, sym)).join('\u2192') : formatPeso(cent, sym);
              if (sch.kind === 'monthday') {
                const days = scheduleMonthDays(sch);
                text = `${money} \u00b7 day${days.length === 1 ? '' : 's'} ${days.join(',')}`;
                monthly += avgCent * days.length;
              } else {
                const n = Math.max(1, Math.round(sch.days ?? 1));
                text = `${money} / ${n}d`;
                monthly += avgCent * Math.floor(30 / n);
              }
            }
            const dir = octagonPortDirection(e.sourcePort);
            const anchor = camera.worldToScreen(octagonPortAnchor(pos, NODE_RADIUS, e.sourcePort), viewport);
            const gap = 6 * camera.zoom;
            const w = ctx!.measureText(text).width + 10;
            const h = Math.max(14, 16 * camera.zoom);
            const cx = anchor.x + dir.x * (gap + w / 2);
            const cy = anchor.y + dir.y * (gap + h / 2);
            const short = cent > 0 && balance + overdraftCent < cent;
            ctx!.fillStyle = 'rgba(255, 255, 255, 0.95)';
            ctx!.strokeStyle = short ? '#dc2626' : '#047857';
            ctx!.lineWidth = 1.5;
            ctx!.beginPath();
            ctx!.roundRect(cx - w / 2, cy - h / 2, w, h, h / 2);
            ctx!.fill();
            ctx!.stroke();
            ctx!.fillStyle = short ? '#b91c1c' : '#064e3b';
            ctx!.textAlign = 'center';
            ctx!.fillText(text, cx, cy);
          }
          const pillH = Math.max(14, 16 * camera.zoom);
          let nextY = screen.y + r + 14 * camera.zoom;
          if (monthly > 0) {
            const text = `Needs ~${formatPeso(monthly, sym)} / month`;
            const w = ctx!.measureText(text).width + 12;
            const cy = nextY + pillH / 2;
            ctx!.fillStyle = '#047857';
            ctx!.beginPath();
            ctx!.roundRect(screen.x - w / 2, cy - pillH / 2, w, pillH, pillH / 2);
            ctx!.fill();
            ctx!.fillStyle = '#ffffff';
            ctx!.textAlign = 'center';
            ctx!.fillText(text, screen.x, cy);
            nextY += pillH + 3 * camera.zoom;
          }
          // The accumulated balance sits right below (moved here from
          // the node's corner badge while obligations are revealed).
          {
            const overdrawn = balance < 0;
            const text = overdrawn
              ? `Overdrawn ${formatPeso(balance, sym)} (limit ${formatPeso(overdraftCent, sym)})`
              : overdraftCent > 0
                ? `Balance ${formatPeso(balance, sym)} (overdraft ${formatPeso(overdraftCent, sym)})`
                : `Balance ${formatPeso(balance, sym)}`;
            const w = ctx!.measureText(text).width + 12;
            const cy = nextY + pillH / 2;
            ctx!.fillStyle = overdrawn ? '#fef2f2' : '#ffffff';
            ctx!.strokeStyle = overdrawn ? '#dc2626' : '#047857';
            ctx!.lineWidth = 1.5;
            ctx!.beginPath();
            ctx!.roundRect(screen.x - w / 2, cy - pillH / 2, w, pillH, pillH / 2);
            ctx!.fill();
            ctx!.stroke();
            ctx!.fillStyle = overdrawn ? '#b91c1c' : '#064e3b';
            ctx!.textAlign = 'center';
            ctx!.fillText(text, screen.x, cy);
          }
          ctx!.restore();
        }
        const inMarquee =
          !!marqueeBounds &&
          pos.x >= marqueeBounds.minX &&
          pos.x <= marqueeBounds.maxX &&
          pos.y >= marqueeBounds.minY &&
          pos.y <= marqueeBounds.maxY;
        const isMultiSelected = sel?.type === 'multi' && sel.nodeIds.includes(node.id);
        if ((sel?.type === 'node' && sel.id === node.id) || isMultiSelected || inMarquee) {
          drawNodeSelectionRing(ctx!, screen, r, camera.zoom);
        }
        ctx!.restore();
        endLayer();
      }

      // Arrival pulses, over the nodes that just took an item in.
      for (const pulse of driver.getArrivalPulses()) {
        const pos = floorLayout.getShownPosition(pulse.nodeId);
        if (!pos || revealOf(pulse.nodeId) || nodeOpacity(pulse.nodeId) <= 0) continue;
        drawArrivalPulse(ctx!, camera.worldToScreen(pos, viewport), NODE_RADIUS * camera.zoom * (floorLayout.getNodePose(pulse.nodeId)?.scale ?? 1), pulse.age, ORDER_COLORS[pulse.type] ?? objectRegistry.resolve(pulse.type).color);
      }

      // --- Annotations (INSERT tab, Falcon 2026-09-09): free-
      // floating icon+label markers, no simulation meaning -- drawn
      // on top of nodes/paths/sketches so they always read clearly. ---
      // Board annotations first, in world space; screen overlays on top,
      // laid out inside the export frame and untouched by the camera.
      const exportRect = exportFrame(viewport.width, viewport.height, frameRatioRef.current);
      const all = annotationLayer.getAll().map(shownAnnotation);
      // Scenery people go under the other annotations, as one layer.
      const scenery = all.filter((a) => a.walkway || a.office);
      const board = commuteBoard();
      if (scenery.length > 0 || board.stations.length > 0) {
        const shown = new Map(scenery.flatMap((a) => {
          const display = displayOf(a);
          return display ? [[a.id, (display.dimmed ? ANNOTATION_OUTSIDE_TIMEFRAME_ALPHA : 1) * (lookOf(`${ANNOTATION_KEY}${a.id}`)?.alpha ?? 1)] as const] : [];
        }));
        const visible = scenery.filter((a) => shown.has(a.id));
        const picked = sel?.type === 'annotation' ? sel.id : undefined;
        const lines = commuteLines(board);
        // People are drawn a tick behind, like the items on the routes.
        const actors = commuteActors(board, engine.getWorkers(), driver.getClockMs() / tickIntervalMs - 1, tickSec);
        const tracks = visible.filter((a) => a.walkway).map((a) => trackOf(asWalkway(a)));
        const commute = {
          actors,
          doors: [...sharedDoors(wallsOf(board.stations.filter((s) => !isGone(s.id)))), ...tracks.filter((t) => !clean || t.walkway.showInVideo).flatMap((t) => t.doors)],
          walls: wallsOf(board.stations.filter((s) => !isGone(s.id))),
          lifts: piecesOf(board.stations.filter((s) => !isGone(s.id))).flatMap((p) => {
            if (!p.lift) return [];
            const { rooms } = shaftOf(p, piecesOf(board.stations));
            return [{ id: p.id, x: p.position.x, ground: Math.max(p.position.y, ...rooms.map((r) => r.position.y)) + STATION_H / 2 - FLOOR_INSET }];
          }),
          walkwayIds: new Set(lines.map((l) => l.walkway.id)),
          officeIds: new Set<string>(),
        };
        drawCrowd(ctx!, tracks.map((t) => t.walkway), visible.filter((a) => a.office).map(asOffice), driver.getClockMs() / 1000, {
          toScreen: (p) => camera.worldToScreen(p, viewport),
          zoom: camera.zoom,
          tone: boardTone(CANVAS_THEMES[canvasBackgroundRef.current].background),
          clean,
          selectedId: clean ? undefined : picked,
          alphaOf: (id) => shown.get(id) ?? 1,
        }, commute);
        const line = visible.find((a) => a.id === picked && a.walkway);
        if (line && !clean) {
          ctx!.save();
          for (const handle of walkwayHandles(line)) {
            ctx!.beginPath();
            ctx!.arc(handle.at.x, handle.at.y, handle.insert ? 4 : 6.5, 0, Math.PI * 2);
            ctx!.fillStyle = handle.insert ? '#93c5fd' : '#ffffff';
            ctx!.strokeStyle = '#2563eb';
            ctx!.lineWidth = 2;
            ctx!.fill();
            ctx!.stroke();
          }
          ctx!.restore();
        }
      }
      const onBoard = inDrawOrder(all.filter((a) => !a.backdrop && !a.walkway && !a.office && a.anchorMode !== 'screen'));
      const ordered = [...onBoard, ...inDrawOrder(all.filter((a) => !a.backdrop && a.anchorMode === 'screen'))];
      // Pictures start loading as soon as they are on the board, not when
      // their moment arrives.
      for (const a of all) if (a.media) mediaStore.status(a.media);
      // The selected backdrop's outline sits above the board so it can be seen.
      const picked = sel?.type === 'annotation' ? annotationLayer.get(sel.id) : undefined;
      if (picked?.backdrop && displayOf(picked)) {
        const box = backdropRect(picked);
        const at = camera.worldToScreen({ x: box.x, y: box.y }, viewport);
        const w = box.w * camera.zoom;
        const h = box.h * camera.zoom;
        ctx!.save();
        // White under blue dashes, so the frame reads on light and dark boards.
        ctx!.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx!.lineWidth = 3.5;
        ctx!.strokeRect(at.x, at.y, w, h);
        ctx!.setLineDash([8, 5]);
        ctx!.strokeStyle = picked.backdrop.locked ? '#f59e0b' : '#2563eb';
        ctx!.lineWidth = 2;
        ctx!.strokeRect(at.x, at.y, w, h);
        ctx!.restore();
        if (!picked.backdrop.locked) {
          for (const corner of CORNERS) drawCardHandle(ctx!, camera.worldToScreen(cornerPoint(box, corner), viewport), BACKDROP_HANDLE_SCALE);
        }
      }
      // The spotlight dims the board but never the captions on screen, nor
      // the callout rings, which are there to draw the eye.
      const bright = (a: Annotation): boolean => a.kind === 'callout' || !!a.aboveSpotlight;
      const underSpotlight = onBoard.filter((a) => !bright(a));
      const profileAnnotations = performance.now();
      for (const annotation of [...underSpotlight, null, ...onBoard.filter(bright), ...ordered.slice(onBoard.length)]) {
        endLayer(); // the previous annotation's
        if (!annotation) {
          drawSceneSpotlight();
          continue;
        }
        const onScreen = annotation.anchorMode === 'screen';
        // A picture or icon well outside the camera costs nothing: it is not
        // even timed. (Text and media can be large, so they always go on.)
        if (!onScreen && annotation.kind === 'custom' && offCamera(annotation.position, (annotation.iconSize ?? ANNOTATION_ICON_SIZE) * (annotationPoses.get(annotation.id)?.scale ?? 1), bounds)) continue;
        // Plain text boxes too: sized generously from their longest line, so a box that could still reach the view is kept.
        if (!onScreen && annotation.kind === 'text' && !annotation.bindNodeId && annotation.label && offCamera(annotation.position, textReach(annotation.label, annotation.fontSize ?? ANNOTATION_DEFAULT_FONT_SIZE), bounds)) continue;
        const screen = onScreen ? screenPoint(exportRect, annotation.position) : camera.worldToScreen(annotation.position, viewport);
        /** Screen pixels per annotation size unit. */
        const zoom = onScreen ? screenScale(exportRect) : camera.zoom;
        const isSelected = sel?.type === 'annotation' && sel.id === annotation.id;
        // Off its time window: hidden during playback, Preview and export,
        // faint while editing a paused board.
        const display = displayOf(annotation);
        if (!display) continue;
        // Recordings also leave out what only exists to stay findable
        // while editing: empty text boxes, missing images.
        if (
          clean &&
          ((annotation.kind === 'text' && !annotation.label && !annotation.bindNodeId) ||
            (annotation.kind === 'custom' && !(annotation.customIconId && findPicture(customIconLibrary, annotation.customIconId))))
        ) {
          continue;
        }
        const pose = annotationPoses.get(annotation.id);
        const revealLook = fadeLook(lookOf(`${ANNOTATION_KEY}${annotation.id}`), pose ? shownOpacity(pose.opacity) : 1);
        if (revealLook === null) continue;
        // A caption on screen is laid out away from its anchor point.
        const captionBox = (revealLook || pose) && onScreen && annotation.kind === 'text' ? captionLayout(annotation)?.box : undefined;
        const pivot = captionBox ? { x: captionBox.x + captionBox.w / 2, y: captionBox.y + captionBox.h / 2 } : screen;
        // A media frame's entrance or exit goes through the same layer as a
        // reveal, so its picture, border and caption move as one.
        const entering = annotation.kind === 'frame' && display.anim !== TEXT_ANIM_VISIBLE ? display.anim : undefined;
        const look = entering ? { alpha: (revealLook?.alpha ?? 1) * entering.alpha, scale: (revealLook?.scale ?? 1) * entering.scale } : revealLook;
        if (look && entering && (look.alpha <= 0 || look.scale <= 0)) continue;
        if (look) beginLayer(look, pivot);
        ctx!.save();
        if (display.dimmed) ctx!.globalAlpha = ANNOTATION_OUTSIDE_TIMEFRAME_ALPHA;
        if (pose) turnAbout(pivot, pose);

        if (annotation.kind === 'callout' && annotation.callout) {
          const ring = annotation.callout;
          const live = overlayClock.isPlaying() || previewRef.current || captureRef.current !== null;
          const state = calloutFrame(annotation, ring, overlayClock.getElapsedSec(), live);
          const points = calloutPath(ring, annotation.id, state.progress);
          if (points.length > 1 && state.alpha > 0) {
            ctx!.save();
            ctx!.globalAlpha *= state.alpha;
            ctx!.strokeStyle = ring.strokeColor;
            ctx!.lineWidth = Math.max(1, ring.strokeWidth * zoom);
            ctx!.lineCap = 'round';
            ctx!.lineJoin = 'round';
            ctx!.shadowColor = ring.strokeColor;
            ctx!.shadowBlur = ring.strokeWidth * zoom * 1.5;
            ctx!.beginPath();
            points.forEach((p, i) => (i === 0 ? ctx!.moveTo(screen.x + p.x * zoom, screen.y + p.y * zoom) : ctx!.lineTo(screen.x + p.x * zoom, screen.y + p.y * zoom)));
            ctx!.stroke();
            ctx!.restore();
          }
          if (isSelected) {
            ctx!.setLineDash([4, 3]);
            ctx!.strokeStyle = 'rgba(37, 99, 235, 0.85)';
            ctx!.lineWidth = 1.5;
            ctx!.strokeRect(screen.x - ring.radiusX * zoom, screen.y - ring.radiusY * zoom, ring.radiusX * 2 * zoom, ring.radiusY * 2 * zoom);
          }
          ctx!.restore(); // outer per-annotation timeframe-alpha wrapper
          continue;
        }

        if (annotation.kind === 'frame' && annotation.frame) {
          const f = annotation.frame;
          const media = annotation.media;
          const picture = media ? mediaStore.picture(media, Math.max(0, overlayClock.getElapsedSec()), overlayClock.isRolling()) : null;
          const missing = media && !clean ? (mediaStore.status(media) === 'missing' ? `Not found: ${media.name}` : 'Loading…') : undefined;
          ctx!.save();
          // A slide starts half the frame's own size to one side.
          const slideX = entering ? (entering.dxEm / SLIDE_EM) * (f.width / 2) * zoom : 0;
          const slideY = entering ? (entering.dyEm / SLIDE_EM) * (f.height / 2) * zoom : 0;
          ctx!.translate(screen.x + slideX, screen.y + slideY);
          ctx!.rotate((f.rotation * Math.PI) / 180);
          ctx!.scale(zoom, zoom);
          drawFrame(ctx!, f, picture, clean ? undefined : media ? missing : 'No picture');
          drawFrameCaption(ctx!, f, annotation.label ?? '', boardTone(CANVAS_THEMES[canvasBackgroundRef.current].background).ink);
          ctx!.restore();
          ctx!.restore(); // outer per-annotation timeframe-alpha wrapper
          continue;
        }

        if (annotation.kind === 'media' && annotation.media) {
          const media = annotation.media;
          const live = overlayClock.isPlaying() || previewRef.current || captureRef.current !== null;
          const state = mediaFrame(annotation, media, overlayClock.getElapsedSec(), live);
          const picture = mediaStore.picture(media, state.localSec, overlayClock.isRolling());
          const w = media.width * zoom;
          const h = (media.width / media.aspect) * zoom;
          const x0 = screen.x - w / 2;
          const y0 = screen.y - h / 2;
          const corner = Math.min(w, h) * 0.04;
          ctx!.save();
          ctx!.globalAlpha *= state.alpha;
          if (picture && picture.width > 0) {
            ctx!.beginPath();
            ctx!.roundRect(x0, y0, w, h, corner);
            ctx!.clip();
            ctx!.drawImage(picture.source, x0, y0, w, h);
          } else if (!clean) {
            const missing = mediaStore.status(media) === 'missing';
            ctx!.fillStyle = 'rgba(31, 36, 48, 0.12)';
            ctx!.fillRect(x0, y0, w, h);
            ctx!.fillStyle = missing ? 'rgba(200, 60, 60, 0.95)' : 'rgba(31, 36, 48, 0.7)';
            ctx!.font = `600 ${Math.max(9, Math.min(w / 14, 16))}px system-ui, sans-serif`;
            ctx!.textAlign = 'center';
            ctx!.textBaseline = 'middle';
            ctx!.fillText(missing ? `Not found: ${media.name}` : 'Loading…', screen.x, screen.y, w - 8);
          }
          ctx!.restore();
          if (isSelected) {
            ctx!.setLineDash([4, 3]);
            ctx!.strokeStyle = 'rgba(37, 99, 235, 0.85)';
            ctx!.lineWidth = 2;
            ctx!.strokeRect(x0 - 3, y0 - 3, w + 6, h + 6);
          }
          ctx!.restore(); // outer per-annotation timeframe-alpha wrapper
          continue;
        }

        if (annotation.kind === 'calendar') {
          const { w: cw, h: ch } = calendarSize(annotation);
          const w = cw * zoom;
          const h = ch * zoom;
          const x0 = screen.x - w / 2;
          const y0 = screen.y - h / 2;
          const day = engine.getDay();
          const month = Math.floor((day - 1) / 30) + 1;
          const dom = ((day - 1) % 30) + 1;
          const pad = w * 0.06;
          const headerH = w * 0.16;
          const cell = (w - pad * 2) / 7;
          ctx!.save();
          ctx!.fillStyle = 'rgba(255, 255, 255, 0.96)';
          ctx!.strokeStyle = isSelected ? 'rgba(37, 99, 235, 0.85)' : 'rgba(31, 36, 48, 0.25)';
          ctx!.lineWidth = isSelected ? 2 : 1;
          ctx!.beginPath();
          ctx!.roundRect(x0, y0, w, h, w * 0.05);
          ctx!.fill();
          ctx!.stroke();
          ctx!.fillStyle = '#047857';
          ctx!.beginPath();
          ctx!.roundRect(x0, y0, w, pad + headerH, [w * 0.05, w * 0.05, 0, 0]);
          ctx!.fill();
          ctx!.fillStyle = '#ffffff';
          ctx!.font = `700 ${Math.max(6, w * 0.075)}px system-ui, sans-serif`;
          ctx!.textAlign = 'center';
          ctx!.textBaseline = 'middle';
          ctx!.fillText(`Month ${month} · Day ${dom}`, screen.x, y0 + (pad + headerH) / 2);
          ctx!.font = `${Math.max(5, cell * 0.42)}px system-ui, sans-serif`;
          for (let d = 1; d <= 30; d++) {
            const col = (d - 1) % 7;
            const row = Math.floor((d - 1) / 7);
            const cx = x0 + pad + col * cell + cell / 2;
            const cy = y0 + pad + headerH + pad * 0.5 + row * cell + cell / 2;
            if (d === dom) {
              ctx!.fillStyle = '#047857';
              ctx!.beginPath();
              ctx!.arc(cx, cy, cell * 0.42, 0, Math.PI * 2);
              ctx!.fill();
              ctx!.fillStyle = '#ffffff';
              ctx!.font = `700 ${Math.max(5, cell * 0.42)}px system-ui, sans-serif`;
            } else {
              ctx!.fillStyle = d < dom ? 'rgba(31, 36, 48, 0.3)' : 'rgba(31, 36, 48, 0.85)';
              ctx!.font = `${Math.max(5, cell * 0.42)}px system-ui, sans-serif`;
            }
            ctx!.fillText(String(d), cx, cy);
          }
          ctx!.restore();
          ctx!.restore(); // outer per-annotation timeframe-alpha wrapper
          continue;
        }

        if (annotation.kind === 'text') {
          // Falcon, 2026-09-09 ("insert textbox"): plain text, no
          // glyph/badge at all -- an empty one still renders a faint
          // "Text" placeholder so a freshly-dropped box is findable
          // and clickable before anything's been typed into it.
          const bound = boundReadout(annotation);
          const hasLabel = !!annotation.label || !!bound;
          const caption = onScreen ? captionLayout(annotation) : undefined;
          ctx!.save();
          const fontPx = caption ? caption.fontPx : Math.max(4, (annotation.fontSize ?? ANNOTATION_DEFAULT_FONT_SIZE) * camera.zoom);
          ctx!.font = annotationFont(annotation, fontPx / (annotation.fontSize ?? ANNOTATION_DEFAULT_FONT_SIZE));
          ctx!.textAlign = 'center';
          ctx!.textBaseline = 'middle';
          ctx!.fillStyle = hasLabel ? (annotation.color ?? ANNOTATION_DEFAULT_COLOR) : 'rgba(31, 36, 48, 0.4)';
          const lines = caption ? caption.lines : [hasLabel ? captionText(annotation) : 'Text'];
          const lineHeight = caption ? caption.lineHeight : fontPx;
          const centre = caption
            ? { x: caption.box.x + caption.box.w / 2, y: caption.box.y + caption.box.h / 2 }
            : screen;
          // Enter/exit animation: alpha / slide / pop / typewriter on top
          // of the normal draw.
          const anim = display.anim;
          // Number animation (numberAnimator.ts): a bound number counts, and a
          // Timeline cue pops the whole caption.
          const capKey = `cap:${annotation.id}`;
          const capStyle = numberStyleOf(annotation.numberStyle);
          numberAnimator.syncCue(capKey, engine.getNodeState(`${ANNOTATION_KEY}${annotation.id}`), elapsedMs, capStyle);
          if (bound) numberAnimator.syncValue(capKey, bound.value, elapsedMs, capStyle);
          const popScale = numberAnimator.popScale(capKey, elapsedMs);
          if (popScale !== 1) {
            ctx!.save();
            ctx!.translate(centre.x, centre.y);
            ctx!.scale(popScale, popScale);
            ctx!.translate(-centre.x, -centre.y);
          }
          if (anim === TEXT_ANIM_VISIBLE) {
            drawCaptionLines(lines, centre, lineHeight, 1, annotation, bound, elapsedMs);
          } else if (anim.alpha > 0 && anim.scale > 0 && anim.chars > 0) {
            ctx!.save();
            ctx!.globalAlpha *= anim.alpha;
            ctx!.translate(centre.x + anim.dxEm * fontPx, centre.y + anim.dyEm * fontPx);
            ctx!.scale(anim.scale, anim.scale);
            drawCaptionLines(lines, { x: 0, y: 0 }, lineHeight, anim.chars, annotation, bound, elapsedMs);
            ctx!.restore();
          }
          if (popScale !== 1) ctx!.restore();
          if (isSelected) {
            const box = caption
              ? caption.box
              : { x: screen.x - ctx!.measureText(lines[0]!).width / 2, y: screen.y - 11, w: ctx!.measureText(lines[0]!).width, h: 22 };
            ctx!.setLineDash([4, 3]);
            ctx!.strokeStyle = 'rgba(37, 99, 235, 0.85)';
            ctx!.lineWidth = 1.5;
            ctx!.strokeRect(box.x - 7, box.y, box.w + 14, box.h);
            if (caption) {
              ctx!.setLineDash([]);
              ctx!.fillStyle = '#2563eb';
              for (const p of Object.values(captionHandles(box))) ctx!.fillRect(p.x - 4, p.y - 4, 8, 8);
            }
          }
          ctx!.restore();
          ctx!.restore(); // outer per-annotation timeframe-alpha wrapper
          continue;
        }

        if (annotation.kind === 'custom') {
          const entry = annotation.customIconId ? findPicture(customIconLibrary, annotation.customIconId) : undefined;
          const character = annotationFrames.get(annotation.id);
          const r = (annotation.iconSize ?? ANNOTATION_ICON_SIZE) * zoom * 0.5;
          ctx!.save();
          // Falcon, 2026-09-09 ("toggle icon badge (off by default)"):
          // an opt-in filled circle behind the image, same idea as the
          // icon-kind badge below -- off unless the annotation says so.
          if (annotation.badge && !character) {
            const badgeColor = annotation.badgeColor ?? '#ffffff';
            ctx!.beginPath();
            ctx!.arc(screen.x, screen.y, r, 0, Math.PI * 2);
            ctx!.fillStyle = badgeColor;
            ctx!.fill();
            ctx!.strokeStyle = darkenHex(badgeColor, 0.25);
            ctx!.lineWidth = 1.5;
            ctx!.stroke();
          }
          if (character) {
            // The badge is tinted by mood unless a colour of its own was picked.
            const tint = annotation.badge ? (annotation.badgeColor && annotation.badgeColor !== '#ffffff' ? annotation.badgeColor : MOOD_BADGE[character.mood]) : undefined;
            drawCharacter(ctx!, character, screen.x, screen.y, r * 2, tint);
          } else if (entry) {
            const img = pictureImage(entry.id, entry.dataUrl);
            if (img.complete && img.naturalWidth > 0) {
              // Fit the image inside the same circular footprint an
              // icon annotation uses, preserving aspect ratio rather
              // than stretching a non-square import to a square.
              const aspect = img.naturalWidth / img.naturalHeight;
              const boxSize = r * 1.6;
              const w = aspect >= 1 ? boxSize : boxSize * aspect;
              const h = aspect >= 1 ? boxSize / aspect : boxSize;
              // The bitmap is made at the size it lands in real pixels: the canvas is
              // scaled (display scaling, export size), and sizing by w alone blurs text.
              const m = ctx!.getTransform();
              const px = Math.hypot(m.a, m.b) || 1;
              ctx!.drawImage(clean ? rasterOf(entry.id, img, w * px, h * px) : img, screen.x - w / 2, screen.y - h / 2, w, h);
            } else {
              // Still loading -- a faint placeholder ring so the drop
              // isn't invisible for the one/two frames before the
              // Image finishes decoding.
              ctx!.beginPath();
              ctx!.arc(screen.x, screen.y, r, 0, Math.PI * 2);
              ctx!.strokeStyle = 'rgba(31, 36, 48, 0.25)';
              ctx!.lineWidth = 1.5;
              ctx!.stroke();
            }
          } else {
            // Falcon, 2026-09-09: the referenced library entry is
            // gone (deleted from the shared library, possibly by a
            // different project) -- never silently vanish, same
            // spirit as ObjectRegistry.resolve()'s fallback.
            ctx!.beginPath();
            ctx!.arc(screen.x, screen.y, r, 0, Math.PI * 2);
            ctx!.setLineDash([3, 3]);
            ctx!.strokeStyle = 'rgba(200, 60, 60, 0.7)';
            ctx!.lineWidth = 1.5;
            ctx!.stroke();
            ctx!.setLineDash([]);
            ctx!.font = `700 ${Math.max(9, r)}px system-ui, sans-serif`;
            ctx!.textAlign = 'center';
            ctx!.textBaseline = 'middle';
            ctx!.fillStyle = 'rgba(200, 60, 60, 0.85)';
            ctx!.fillText('?', screen.x, screen.y);
          }
          if (isSelected) {
            ctx!.beginPath();
            ctx!.arc(screen.x, screen.y, r + 4, 0, Math.PI * 2);
            ctx!.strokeStyle = 'rgba(37, 99, 235, 0.85)';
            ctx!.lineWidth = 2;
            ctx!.stroke();
          }
          if (annotation.label) {
            ctx!.font = annotationFont(annotation, zoom);
            ctx!.textAlign = 'center';
            ctx!.textBaseline = 'top';
            const labelY = screen.y + r + 4;
            const metrics = ctx!.measureText(annotation.label);
            const padX = 4;
            const padY = 2;
            const lineH = (annotation.fontSize ?? ANNOTATION_DEFAULT_FONT_SIZE) * zoom + padY * 2;
            ctx!.fillStyle = 'rgba(255, 255, 255, 0.9)';
            ctx!.fillRect(screen.x - metrics.width / 2 - padX, labelY - 1, metrics.width + padX * 2, lineH);
            ctx!.fillStyle = annotation.color ?? ANNOTATION_DEFAULT_COLOR;
            ctx!.fillText(annotation.label, screen.x, labelY);
          }
          ctx!.restore();
          ctx!.restore(); // outer per-annotation timeframe-alpha wrapper
          continue;
        }

        const icon = annotation.icon ?? 'marker';
        const r = (annotation.iconSize ?? ANNOTATION_ICON_SIZE) * zoom * 0.5;
        ctx!.save();
        // Falcon, 2026-09-09: the white-fill + colored-ring "badge"
        // that used to sit behind every built-in glyph was dropped as
        // a fixed default (it read as a redundant extra circle around
        // self-contained pictograms like the baked-in money icon) --
        // it's back now as an explicit per-annotation opt-in
        // ("toggle icon badge (off by default)"), off unless the
        // annotation says otherwise.
        if (annotation.badge) {
          const badgeColor = annotation.badgeColor ?? '#ffffff';
          ctx!.beginPath();
          ctx!.arc(screen.x, screen.y, r, 0, Math.PI * 2);
          ctx!.fillStyle = badgeColor;
          ctx!.fill();
          ctx!.strokeStyle = ANNOTATION_ICON_COLOR[icon];
          ctx!.lineWidth = 1.5;
          ctx!.stroke();
        }
        ctx!.fillStyle = ANNOTATION_ICON_COLOR[icon];
        ctx!.strokeStyle = ANNOTATION_ICON_COLOR[icon];
        // Free-floating annotations have no node logic behind them, so
        // animated icons just loop (same sim-driven clock).
        if (isAnimatedIcon(icon)) setIconAnimContext({ timeMs: elapsedMs, phaseMs: elapsedMs, clip: 'working' });
        annotationIcons[icon](ctx!, screen.x, screen.y, r * 1.6);
        resetIconAnimContext();
        if (isSelected) {
          ctx!.beginPath();
          ctx!.arc(screen.x, screen.y, r + 4, 0, Math.PI * 2);
          ctx!.strokeStyle = 'rgba(37, 99, 235, 0.85)';
          ctx!.lineWidth = 2;
          ctx!.stroke();
        }
        if (annotation.label) {
          ctx!.font = annotationFont(annotation, zoom);
          ctx!.textAlign = 'center';
          ctx!.textBaseline = 'top';
          const labelY = screen.y + r + 4;
          const metrics = ctx!.measureText(annotation.label);
          const padX = 4;
          const padY = 2;
          const lineH = (annotation.fontSize ?? ANNOTATION_DEFAULT_FONT_SIZE) * zoom + padY * 2;
          ctx!.fillStyle = 'rgba(255, 255, 255, 0.9)';
          ctx!.fillRect(screen.x - metrics.width / 2 - padX, labelY - 1, metrics.width + padX * 2, lineH);
          ctx!.fillStyle = annotation.color ?? ANNOTATION_DEFAULT_COLOR;
          ctx!.fillText(annotation.label, screen.x, labelY);
        }
        ctx!.restore();
        ctx!.restore(); // outer per-annotation timeframe-alpha wrapper
      }

      endLayer();
      const profileAnnotationsEnd = performance.now();
      mediaStore.endFrame();

      // The selected media frame's outline and handles, over everything.
      const framed = clean || previewRef.current ? undefined : selectedFrame();
      if (framed) {
        const { centre, angle, pxPerUnit } = frameView(framed);
        const { corners, rotate, top } = frameHandles(centre, (framed.frame!.width * pxPerUnit) / 2, (framed.frame!.height * pxPerUnit) / 2, angle);
        ctx!.save();
        ctx!.strokeStyle = 'rgba(37, 99, 235, 0.9)';
        ctx!.lineWidth = 1.5;
        ctx!.setLineDash([4, 3]);
        ctx!.beginPath();
        corners.forEach((p, i) => (i === 0 ? ctx!.moveTo(p.x, p.y) : ctx!.lineTo(p.x, p.y)));
        ctx!.closePath();
        ctx!.stroke();
        ctx!.setLineDash([]);
        ctx!.beginPath();
        ctx!.moveTo(top.x, top.y);
        ctx!.lineTo(rotate.x, rotate.y);
        ctx!.stroke();
        ctx!.fillStyle = '#ffffff';
        for (const p of corners) {
          ctx!.fillRect(p.x - 4.5, p.y - 4.5, 9, 9);
          ctx!.strokeRect(p.x - 4.5, p.y - 4.5, 9, 9);
        }
        ctx!.beginPath();
        ctx!.arc(rotate.x, rotate.y, 5.5, 0, Math.PI * 2);
        ctx!.fill();
        ctx!.stroke();
        ctx!.restore();
      }

      // FBP014 (2026-09-05): the marquee rectangle itself, drawn last
      // so it reads on top of everything while the drag is live.
      if (!clean && marqueeOrigin && marqueeCurrent) {
        const a = camera.worldToScreen(marqueeOrigin, viewport);
        const b = camera.worldToScreen(marqueeCurrent, viewport);
        const x = Math.min(a.x, b.x);
        const y = Math.min(a.y, b.y);
        const w = Math.abs(b.x - a.x);
        const h = Math.abs(b.y - a.y);
        ctx!.save();
        ctx!.fillStyle = 'rgba(37, 99, 235, 0.12)';
        ctx!.strokeStyle = 'rgba(37, 99, 235, 0.85)';
        ctx!.lineWidth = 1.5;
        ctx!.setLineDash([5, 4]);
        ctx!.fillRect(x, y, w, h);
        ctx!.strokeRect(x, y, w, h);
        ctx!.restore();
      }

      // TOOLS tab's Measure tool (Falcon, 2026-09-14) -- drawn last,
      // same "reads on top of everything while live" reasoning as the
      // marquee above. The live drag (pointerMode === 'measure-draw')
      // draws the full line + readout; otherwise, while just armed and
      // idle, only a small hover marker shows where the next click
      // would land (mirrors sketch-draw's own hover preview).
      if (clean) {
        // no measuring or docking readouts in a recording
      } else if (pointerMode === 'measure-draw' && measureOrigin && measureCurrent) {
        drawMeasureLine(ctx!, camera, viewport, measureOrigin, measureCurrent);
      } else if (measureArmedRef.current && measureHoverSnap) {
        drawMeasureSnapMarker(ctx!, camera.worldToScreen(measureHoverSnap.point, viewport), camera.zoom, measureHoverSnap.kind);
      }

      // Live dock-gap readout (Falcon, 2026-09-14) -- a small floating
      // label near the dragged node, independent of whether the
      // measure tool is armed at all.
      if (!clean && dockGapHud) {
        drawDockGapHud(ctx!, dockGapHud.screenPoint, dockGapHud.gapWorld);
      }

      if (offlineRef.current) {
        drawProfile.frames += 1;
        drawProfile.totalMs += performance.now() - profileStart;
        drawProfile.appMs += profileAfterApp - profileStart;
        drawProfile.annotationsMs += profileAnnotationsEnd - profileAnnotations;
      }
      if (!offlineRef.current) raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
    // Fast offline export drives `frame` by hand with a virtual clock.
    offlineControlRef.current = {
      pause: () => {
        offlineRef.current = true;
        cancelAnimationFrame(raf);
        driver.restartClock();
        // A take starts every animation from the same place.
        animElapsedMs = 0;
        lastFrameMs = null;
        iconAnimator = new NodeIconAnimator();
        numberAnimator = new NumberAnimator();
        ladders = new LadderAnimator();
        characters.reset();
      },
      step: (ms) => frame(ms),
      resume: () => {
        offlineRef.current = false;
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(frame);
      },
    };

    // --- Pointer interaction state machine ---
    // A click (movement under the threshold) selects/deselects or
    // places a node. From a node's body: a plain drag MOVES the node
    // (a no-op if it's locked); Shift+drag instead drags out a new
    // edge, same as Milestone 5. From empty space, a drag pans the
    // camera.
    type PointerMode =
      | 'idle'
      | 'pan'
      | 'node-down'
      | 'edge-down'
      | 'sketch-down'
      | 'sketch-move'
      | 'caption-resize'
      | 'backdrop-resize'
      | 'frame-drag'
      | 'layout-move'
      | 'blocked'
      | 'annotation-down'
      | 'annotation-move'
      | 'wire'
      | 'style-wire'
      | 'move'
      | 'placement'
      | 'sketch-draw'
      | 'marquee'
      | 'reshape'
      | 'measure-draw'
      | 'card-resize'
      | 'port-toggle'
      | 'section-resize'
      | 'walkway-point';
    let pointerMode: PointerMode = 'idle';
    let layoutDrag: { grabbed: NodeId; origin: Point; items: Map<string, Point> } | undefined;
    let walkwayDrag: { id: string; index: number; insert: boolean } | undefined;
    let resizeCardId: NodeId | undefined;
    /** A section height or the column width being dragged on a graph's card. */
    let sectionDrag: { nodeId: NodeId; grip: SectionGrip; startWorld: Point; startValue: number } | undefined;
    let dragOriginScreen: { x: number; y: number } | null = null;
    let dragLastScreen: { x: number; y: number } | null = null;
    let pendingNodeHitId: NodeId | undefined;
    let pendingEdgeHitId: string | undefined;
    let pendingSketchHitId: string | undefined;
    // Falcon, 2026-09-09 (INSERT tab): the annotation under an
    // 'annotation-down'/'annotation-move' drag, and the point it
    // started at -- same single-delta-from-original convention as
    // sketchMoveOriginalPoints/-OriginWorld just below, so a whole
    // drag never compounds tiny per-frame rounding.
    let pendingAnnotationHitId: string | undefined;
    let annotationMoveOriginalPosition: Point | undefined;
    let annotationMoveOriginWorld: Point | undefined;
    let annotationMoveOriginScreenLocal: Point | undefined;
    // Falcon, 2026-09-05 ("click directly on that segment"): which
    // leg of pendingSketchHitId the press actually landed on, if it
    // turns into a drill-down click (see onPointerUp).
    let pendingSketchSegmentIndex: number | undefined;
    // Falcon, 2026-09-05 ("the sketch cannot be moved like its locked
    // on a position" -> chose "pinned" for the follow-up: a pinned
    // end is locked in by design, move the node instead): whole-
    // sketch drag-to-move, but only ever offered when NEITHER end is
    // attached -- computed once at grab time (pendingSketchCanMove),
    // then acted on in onPointerMove once the drag clears the click
    // threshold. sketchMoveOriginalPoints/-OriginWorld snapshot the
    // shape and the press position the instant that transition
    // happens, so the whole drag is a single delta applied to the
    // ORIGINAL points every frame (not compounding tiny per-frame
    // deltas, which would drift under rounding).
    let pendingSketchCanMove = false;
    let sketchMoveOriginalPoints: Point[] | undefined;
    let sketchMoveOriginWorld: Point | undefined;
    let wireFromNodeId: NodeId | undefined;
    let wireCurrentWorld: Point | undefined;
    // Precise port targeting (Falcon, 2026-09-05): the exact dot a
    // wire/sketch drag started or is currently hovering, if any.
    let wireFromAnchorIndex: number | undefined;
    let hoveredAnchor: AnchorHit | undefined;
    // Falcon, 2026-09-05 ("why i still cant draw other paths like how
    // the sketch get drawn?"): the style-wire drag's fixed start
    // point, set on every armed-style pointerdown regardless of
    // whether it landed on a real port -- a style-drawn path can
    // start floating too and fall back to becoming a sketch (see
    // onPointerUp).
    let styleDrawOrigin: Point | undefined;
    let sketchDrawCurrent: Point | undefined;
    // Falcon, 2026-09-05 ("l3 connected non linear paths (sketched)"):
    // a multi-segment sketch chain's committed waypoints so far, plus
    // which (if any) real port each is pinned to -- only ever
    // meaningful at index 0 and the LAST index, since every interior
    // point is a plain shape waypoint. Persists ACROSS pointerdown/up
    // cycles while a chain is being built (see onPointerUp's
    // stayingInChain check) -- unlike every other pointer mode's
    // state, this one isn't reset at the end of a single down/up.
    let sketchChainPoints: Point[] = [];
    let sketchChainAttachments: (SketchAttachment | null)[] = [];
    let sketchLastCommitScreen: { x: number; y: number } | undefined;
    let sketchLastCommitTime = 0;
    // Falcon, 2026-09-05: if the Sketch-style dropdown gets
    // switched away from 'polypath' mid-chain (armed the whole
    // time, so the disarm-abandon check below doesn't fire),
    // abandon the stale chain too rather than leaving orphaned
    // points a later 'single' drag would silently inherit.
    let lastSketchStyle: SketchStyle = sketchStyleRef.current;
    // Path-to-path visual snap (Falcon, 2026-09-05: "allow snapping
    // paths ... to other paths") -- alignment only, no attachment
    // recorded; only ever set when no port dot is already hovered.
    let hoveredPathSnapPoint: Point | undefined;
    // Latched at pointerdown (not re-read live) so a gesture commits
    // to one interpretation for its whole drag, rather than switching
    // mid-drag if a modifier key state changes.
    let wireGesture = false;
    let moveLocked = false;
    // Offset from the node's own position to the point the user
    // actually grabbed it at, so the node doesn't jump to re-center
    // under the cursor the instant a drag starts.
    let moveGrabOffset: Point | null = null;
    // Multi-select tool (FBP014, 2026-09-05): a rubber-band drag on
    // empty canvas while armed -- world-space origin/current corner,
    // both undefined outside a marquee drag.
    let marqueeOrigin: Point | undefined;
    let marqueeCurrent: Point | undefined;
    // Set at the 'node-down' -> 'move' transition when the grabbed
    // node belongs to an active multi selection with 2+ members --
    // every member then translates by the same delta the grabbed one
    // does, hard-blocked as a whole (never partially applied) exactly
    // like a single node hitting wouldOverlap.
    let groupMoveActive = false;
    /** The homes and elevators being dragged, as they were. */
    let buildingDrag: Map<NodeId, Piece> | undefined;
    let groupOriginalPositions: Map<NodeId, Point> | null = null;
    // FBP016 (2026-09-06): Move/Rotate's own drag state -- which
    // selection is being reshaped, its ORIGINAL interior points and
    // fixed center (both captured once at pointerdown so every frame
    // recomputes from the same starting shape rather than compounding
    // per-frame deltas, same anti-drift convention group-move/sketch-
    // move already use), and (rotate only) the pointer's starting
    // angle around that center.
    let reshapeKind: 'edge' | 'sketch' | undefined;
    let reshapeId: string | undefined;
    let reshapeTool: 'move' | 'rotate' | undefined;
    let reshapeOriginalPoints: Point[] | undefined;
    let reshapeCenter: Point | undefined;
    let reshapeOriginWorld: Point | undefined;
    let reshapeStartAngle = 0;
    // TOOLS tab's Measure tool (Falcon, 2026-09-14): the drag's two
    // snapped ends -- origin captured on pointerdown, current updated
    // every pointermove (and on plain hover before a drag even
    // starts, mirroring sketchArmed's own hover preview), both cleared
    // back to undefined on release since nothing here is ever
    // persisted (a transient tape-measure, confirmed via
    // AskUserQuestion, not a graph object).
    let measureOrigin: MeasureSnap | undefined;
    let measureCurrent: MeasureSnap | undefined;
    let measureHoverSnap: MeasureSnap | undefined;
    // Live dock-gap readout (Falcon, 2026-09-14, alongside the measure
    // tool: "show it automatically during a drag near a dock
    // candidate"): set every frame a solo node drag's CURRENT position
    // is within DOCK_SNAP_RADIUS_PX of a compatible node's free dock
    // slot -- the real body-to-body gap (floorLayout.ts's bodyGap) at
    // that live position, before any of dockedPosition's forced
    // repositioning would apply on release. Purely a display overlay,
    // same "propose, never mutate" split as everything else here.
    let dockGapHud: { screenPoint: Point; gapWorld: number } | undefined;

    let backdropResize: { id: string; corner: Corner; box: Box } | undefined;
    /** The resize corner under a resting pointer, for the cursor. */
    let hoveredCorner: Corner | undefined;
    /** The media frame handle under a resting pointer, or being dragged. */
    let hoveredFrameHandle: 'resize' | 'rotate' | undefined;
    let frameDrag:
      | { id: string; mode: 'resize' | 'rotate' | 'pan'; centre: Point; startDistance: number; startAngle: number; start: FrameSettings; startScale: number; startTurn: number; last: Point }
      | undefined;

    let captionResize:
      | { id: string; handle: 'width' | 'size'; centre: Point; startDistance: number; startFontSize: number }
      | undefined;

    /** The other nodes a drag of this one takes along. */
    function movingWith(nodeId: NodeId): NodeId[] {
      const sel = selectionRef.current;
      if (sel?.type === 'multi' && sel.nodeIds.includes(nodeId)) return sel.nodeIds;
      return dockChainNodeIds(nodeId);
    }

    /** Starts moving nodes within the scene layout being edited. */
    function beginLayoutMove(nodeId: NodeId): void {
      const items = new Map<string, Point>();
      for (const id of [nodeId, ...movingWith(nodeId)]) {
        const at = floorLayout.getShownPosition(id);
        if (at && graph.getNode(id)?.kind !== 'station') items.set(id, { ...at });
      }
      if (!items.has(nodeId)) {
        onConnectionRejectedRef.current?.('Chambers cannot be moved by a scene layout.');
        pointerMode = 'blocked';
        return;
      }
      const origin = toWorld(dragOriginScreen!.x, dragOriginScreen!.y);
      layoutDrag = { grabbed: nodeId, origin, items };
      pointerMode = 'layout-move';
    }

    function beginAnnotationPress(id: string, e: PointerEvent): void {
      const a = annotationLayer.get(id);
      if (!a) return;
      pointerMode = 'annotation-down';
      pendingAnnotationHitId = id;
      annotationMoveOriginWorld = toWorld(e.clientX, e.clientY);
      annotationMoveOriginScreenLocal = toCanvasLocal(e.clientX, e.clientY);
        // Living motion is not part of where it is.
        annotationMoveOriginalPosition = isEditingLayout() || sceneAnnotations.has(a.id) ? shownAnnotation(a).position : a.position;
      // A caption is dragged from where it is actually drawn, which differs
      // from its stored anchor under a preset or the safe margins.
      if (a.anchorMode === 'screen' && a.kind === 'text') {
        const { box } = captionLayout(shownAnnotation(a));
        annotationMoveOriginalPosition = frameFraction(currentFrame(), { x: box.x + box.w / 2, y: box.y + box.h / 2 });
      }
    }

    function onPointerDown(e: PointerEvent): void {
      dragOriginScreen = { x: e.clientX, y: e.clientY };
      dragLastScreen = { x: e.clientX, y: e.clientY };
      canvas!.setPointerCapture(e.pointerId);
      // A gesture works against a camera that holds still.
      zoomEaseRef.current.cancel();
      directorRef.current.release();

      if (previewRef.current) {
        pointerMode = 'pan';
        return;
      }

      const worldPoint = toWorld(e.clientX, e.clientY);
      layoutDrag = undefined;

      // So do the selected media frame's, and Alt-drag moves its picture.
      frameDrag = undefined;
      const framed = e.button === 0 ? selectedFrame() : undefined;
      if (framed) {
        const local = toCanvasLocal(e.clientX, e.clientY);
        const mode = hitFrameHandle(framed, local) ?? (e.altKey && hitFrame(framed, local) ? ('pan' as const) : undefined);
        if (mode) {
          // A turn or size set by a scene layout is changed in layout editing.
          if (mode !== 'pan' && !isEditingLayout() && sceneAnnotations.has(framed.id)) {
            onConnectionRejectedRef.current?.(POSED_BOARD_MESSAGE);
            pointerMode = 'blocked';
            return;
          }
          const { centre } = frameView(framed);
          const pose = annotationPoses.get(framed.id);
          frameDrag = {
            id: framed.id,
            mode,
            centre,
            startDistance: Math.max(1, Math.hypot(local.x - centre.x, local.y - centre.y)),
            startAngle: Math.atan2(local.y - centre.y, local.x - centre.x),
            start: framed.frame!,
            startScale: pose?.scale ?? 1,
            startTurn: pose?.rotation ?? 0,
            last: local,
          };
          pointerMode = 'frame-drag';
          return;
        }
      }

      // The selected walkway's handles sit on top of whatever is there.
      const chosen = selectionRef.current?.type === 'annotation' ? annotationLayer.get(selectionRef.current.id) : undefined;
      if (chosen?.walkway && displayOf(chosen)) {
        const local = toCanvasLocal(e.clientX, e.clientY);
        const handle = walkwayHandles(chosen).find((h) => Math.hypot(h.at.x - local.x, h.at.y - local.y) <= WALKWAY_HANDLE_PX);
        if (handle) {
          pointerMode = 'walkway-point';
          walkwayDrag = { id: chosen.id, index: handle.index, insert: handle.insert };
          return;
        }
      }

      // FBP016 (2026-09-06): Move/Rotate override every hit test --
      // a drag starting anywhere reshapes the CURRENT SELECTION (if
      // it's a single path or sketch) instead of grabbing whatever's
      // under the cursor, same "arm a mode" convention Pan used to
      // have this slot for. Falls through to ordinary hit-testing
      // below when nothing valid is selected yet, so the user can
      // still click a path/sketch to select it first.
      if ((moveArmedRef.current || rotateArmedRef.current) && !isPosedView()) {
        const sel = selectionRef.current;
        let originalPoints: Point[] | undefined;
        let allPointsForCenter: Point[] | undefined;
        let kind: 'edge' | 'sketch' | undefined;
        let id: string | undefined;
        if (sel?.type === 'edge') {
          const ends = floorLayout.getEdgeEndpoints(sel.id);
          if (ends) {
            originalPoints = floorLayout.getEdgeReshapePoints(sel.id);
            allPointsForCenter = [ends.from, ends.to, ...originalPoints];
            kind = 'edge';
            id = sel.id;
          }
        } else if (sel?.type === 'sketch') {
          const sketch = sketchLayer.get(sel.id);
          if (sketch) {
            originalPoints = getSketchReshapePoints(sketch);
            allPointsForCenter = sketch.points;
            kind = 'sketch';
            id = sel.id;
          }
        }
        if (originalPoints && allPointsForCenter && kind && id) {
          pointerMode = 'reshape';
          reshapeKind = kind;
          reshapeId = id;
          reshapeTool = moveArmedRef.current ? 'move' : 'rotate';
          reshapeOriginalPoints = originalPoints;
          reshapeCenter = shapeCenter(allPointsForCenter);
          reshapeOriginWorld = worldPoint;
          reshapeStartAngle = Math.atan2(worldPoint.y - reshapeCenter.y, worldPoint.x - reshapeCenter.x);
          return;
        }
      }

      if (placementKindRef.current) {
        pointerMode = 'placement';
        return;
      }

      if (armedEdgeStyleRef.current && isPosedView()) {
        onConnectionRejectedRef.current?.(POSED_BOARD_MESSAGE);
        pointerMode = 'blocked';
        return;
      }

      if (armedEdgeStyleRef.current) {
        // Falcon, 2026-09-05: "I want to draw the selected path
        // directly ... no need to draw or sketch first in order to
        // convert it later", then "why i still cant draw other paths
        // like how the sketch get drawn?" -- this now mirrors sketch-
        // draw's own permissiveness exactly: ANY drag start is
        // accepted, snapping onto a free port if it begins right on
        // one, else starting from a plain floating point. A
        // stationary click still restyles whatever existing edge is
        // under the cursor at release, same as before -- see
        // onPointerUp, which now decides between restyle / new edge /
        // sketch-fallback all under this one 'style-wire' mode.
        pointerMode = 'style-wire';
        const anchorHit = floorLayout.findNearestAnchor(worldPoint, PORT_SNAP_RADIUS_PX / camera.zoom);
        if (anchorHit && !anchorHit.occupied) {
          wireFromNodeId = anchorHit.nodeId;
          wireFromAnchorIndex = anchorHit.anchorIndex;
          styleDrawOrigin = anchorHit.point;
        } else {
          // Anywhere on a chamber will do: its ceiling port is picked for you.
          const body = hitTestNode(worldPoint);
          wireFromNodeId = body && graph.getNode(body)?.kind === 'station' ? body : undefined;
          wireFromAnchorIndex = undefined;
          styleDrawOrigin = worldPoint;
        }
        return;
      }

      if (sketchArmedRef.current) {
        pointerMode = 'sketch-draw';
        if (sketchStyleRef.current === 'single') {
          // Falcon, 2026-09-05 ("no way to end the continuous lines"
          // -> "single path" style): the original one-drag-one-segment
          // gesture -- the origin is captured right here on press
          // (snapping onto a free port if the drag starts right on
          // one), and release commits the far end and finalizes
          // immediately (see onPointerUp) instead of waiting for a
          // second click.
          const anchorHit = floorLayout.findNearestAnchor(worldPoint, SKETCH_PORT_SNAP_RADIUS_PX / camera.zoom);
          const originAttachment: SketchAttachment | null =
            anchorHit && !anchorHit.occupied
              ? { nodeId: anchorHit.nodeId, anchorIndex: anchorHit.anchorIndex }
              : null;
          sketchChainPoints = [anchorHit && !anchorHit.occupied ? anchorHit.point : worldPoint];
          sketchChainAttachments = [originAttachment];
        }
        // 'polypath' ("l3 connected non linear paths (sketched) ...
        // Click to place each point"): a chain is built entirely from
        // clicks (see onPointerUp), not one continuous drag, so
        // pointerdown itself doesn't need to compute or commit
        // anything here -- it just keeps this gesture alive long
        // enough for onPointerUp to tell a click from a drag and
        // commit wherever the release lands.
        return;
      }

      if (measureArmedRef.current) {
        // TOOLS tab's Measure tool (Falcon, 2026-09-14): mirrors
        // sketch-draw's permissiveness -- ANY drag start is accepted,
        // snapping onto the nearest candidate reference point if one's
        // close enough. Nothing is created; onPointerUp just resets
        // this back to idle.
        pointerMode = 'measure-draw';
        measureOrigin = findMeasureSnap(worldPoint);
        measureCurrent = measureOrigin;
        return;
      }

      const local = toCanvasLocal(e.clientX, e.clientY);
      const handleHit = hitTestCaptionHandle(local);
      if (handleHit) {
        const a = annotationLayer.get(handleHit.id)!;
        const { box } = handleHit.layout;
        const centre = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
        captionResize = {
          id: handleHit.id,
          handle: handleHit.handle,
          centre,
          startDistance: Math.max(1, Math.hypot(local.x - centre.x, local.y - centre.y)),
          startFontSize: a.fontSize ?? ANNOTATION_DEFAULT_FONT_SIZE,
        };
        pointerMode = 'caption-resize';
        return;
      }
      const screenHit = hitTestScreenAnnotation(local);
      if (screenHit) {
        beginAnnotationPress(screenHit, e);
        return;
      }

      const backdropHandle = hitTestBackdropHandle(worldPoint);
      if (backdropHandle) {
        pointerMode = 'backdrop-resize';
        backdropResize = backdropHandle;
        return;
      }

      // The + / − button on a graph's port dots folds them away or brings them back.
      const toggleId = multiSelectArmedRef.current ? undefined : hitTestPortToggle(worldPoint);
      if (toggleId) {
        pointerMode = 'port-toggle';
        graph.updateNodeConfig(toggleId, { portsOpen: !portsOpenOf(graph.getNode(toggleId)!.config) });
        return;
      }

      const gripHit = multiSelectArmedRef.current ? undefined : hitTestSectionGrip(worldPoint);
      if (gripHit) {
        pointerMode = 'section-resize';
        sectionDrag = { nodeId: gripHit.nodeId, grip: gripHit.grip, startWorld: worldPoint, startValue: gripHit.startValue };
        return;
      }

      const resizeId = multiSelectArmedRef.current ? undefined : hitTestCardHandle(worldPoint);
      if (resizeId) {
        pointerMode = 'card-resize';
        resizeCardId = resizeId;
        return;
      }

      const nodeId = hitTestNode(worldPoint);
      if (nodeId) {
        pointerMode = 'node-down';
        pendingNodeHitId = nodeId;
        // FBP014 (2026-09-05): while the multi-select tool is armed,
        // a plain click/drag on a node is a selection action (toggle
        // membership, or drag the group it already belongs to), never
        // a wire drag -- Shift has no meaning in this mode.
        wireGesture = !multiSelectArmedRef.current && e.shiftKey;
        moveLocked = skinConfig.getNodeLocked(nodeId);
        const nodePos = floorLayout.getShownPosition(nodeId);
        moveGrabOffset = nodePos ? { x: worldPoint.x - nodePos.x, y: worldPoint.y - nodePos.y } : { x: 0, y: 0 };
        // Precise port targeting (Falcon, 2026-09-05): remember which
        // exact dot the press landed on, if any — only matters if
        // this turns into a wire drag (checked below on release).
        const anchorHit = floorLayout.nearestAnchorOnNode(nodeId, worldPoint, PORT_SNAP_RADIUS_PX / camera.zoom);
        wireFromAnchorIndex = anchorHit?.anchorIndex;
        return;
      }

      const edgeId = hitTestEdge(worldPoint);
      if (edgeId) {
        pointerMode = 'edge-down';
        pendingEdgeHitId = edgeId;
        return;
      }

      const sketchHit = hitTestSketch(worldPoint);
      if (sketchHit) {
        pointerMode = 'sketch-down';
        pendingSketchHitId = sketchHit.id;
        pendingSketchSegmentIndex = sketchHit.segmentIndex;
        // Falcon, 2026-09-05 ("pinned" -- a pinned end is locked in by
        // design, move the node instead): a sketch with EITHER end
        // attached never becomes draggable here, no matter how far
        // the pointer travels -- see onPointerMove's sketch-down ->
        // sketch-move transition, which checks this same flag.
        const hitSketch = sketchLayer.get(sketchHit.id);
        pendingSketchCanMove = !!hitSketch && !hitSketch.fromAttachment && !hitSketch.toAttachment;
        return;
      }

      const annotationHit = hitTestAnnotation(worldPoint) ?? (multiSelectArmedRef.current ? undefined : hitTestBackdrop(worldPoint, false));
      if (annotationHit) {
        beginAnnotationPress(annotationHit, e);
        return;
      }

      // FBP014 (2026-09-05): empty canvas while the multi-select tool
      // is armed draws a marquee instead of panning -- panning from
      // empty space stays free the rest of the time, same as always.
      if (multiSelectArmedRef.current) {
        pointerMode = 'marquee';
        marqueeOrigin = worldPoint;
        marqueeCurrent = worldPoint;
        return;
      }

      pointerMode = 'pan';
    }

    function onPointerMove(e: PointerEvent): void {
      if (!dragOriginScreen || !dragLastScreen) return;
      const totalMove = Math.hypot(e.clientX - dragOriginScreen.x, e.clientY - dragOriginScreen.y);

      if (pointerMode === 'pan') {
        const dx = e.clientX - dragLastScreen.x;
        const dy = e.clientY - dragLastScreen.y;
        dragLastScreen = { x: e.clientX, y: e.clientY };
        camera.pan(dx, dy);
        return;
      }

      if (pointerMode === 'section-resize' && sectionDrag) {
        const node = graph.getNode(sectionDrag.nodeId);
        if (node) {
          const here = toWorld(e.clientX, e.clientY);
          const g = sectionDrag.grip;
          // A section follows the pointer down; the column edge nearest the grab follows it sideways.
          graph.updateNodeConfig(
            node.id,
            g.kind === 'height'
              ? withSectionHeight(node.config, g.sectionId, sectionDrag.startValue + (here.y - sectionDrag.startWorld.y))
              : withColumnWidth(sectionDrag.startValue + (here.x - sectionDrag.startWorld.x) / g.column),
          );
        }
        return;
      }

      if (pointerMode === 'card-resize' && resizeCardId) {
        const node = graph.getNode(resizeCardId);
        const pos = floorLayout.getNodePosition(resizeCardId);
        if (node && pos) graph.updateNodeConfig(resizeCardId, cardSizeFor(pos, node.config, toWorld(e.clientX, e.clientY)));
        return;
      }

      if (pointerMode === 'reshape' && reshapeKind && reshapeId && reshapeOriginalPoints && reshapeCenter) {
        // FBP016 (2026-09-06): both tools recompute from the ORIGINAL
        // captured points every frame (never the previous frame's
        // result), same anti-drift convention as group-move/sketch-
        // move -- Move translates by the raw world delta since
        // pointerdown, Rotate spins by the change in angle around the
        // shape's own fixed center (bezier.ts's rotatePoints applies
        // the 15°-ish magnetic snap).
        const current = toWorld(e.clientX, e.clientY);
        const newPoints =
          reshapeTool === 'move'
            ? translatePoints(reshapeOriginalPoints, current.x - reshapeOriginWorld!.x, current.y - reshapeOriginWorld!.y)
            : rotatePoints(
                reshapeOriginalPoints,
                reshapeCenter,
                Math.atan2(current.y - reshapeCenter.y, current.x - reshapeCenter.x) - reshapeStartAngle,
              );
        if (reshapeKind === 'edge') {
          floorLayout.setEdgeReshapePoints(reshapeId, newPoints);
        } else {
          const sketch = sketchLayer.get(reshapeId);
          if (sketch) sketchLayer.update(reshapeId, applySketchReshapePoints(sketch, newPoints));
        }
        return;
      }

      if (pointerMode === 'node-down' && totalMove > CLICK_MOVE_THRESHOLD_PX) {
        if (wireGesture && isPosedView()) {
          onConnectionRejectedRef.current?.(POSED_BOARD_MESSAGE);
          pointerMode = 'blocked';
        } else if (wireGesture) {
          pointerMode = 'wire';
          wireFromNodeId = pendingNodeHitId;
        } else if (!moveLocked && pendingNodeHitId && isEditingLayout()) {
          beginLayoutMove(pendingNodeHitId);
        } else if (!moveLocked && pendingNodeHitId && [pendingNodeHitId, ...movingWith(pendingNodeHitId)].some((id) => scenePoses.has(id))) {
          onConnectionRejectedRef.current?.(POSED_BOARD_MESSAGE);
          pointerMode = 'blocked';
        } else if (!moveLocked) {
          pointerMode = 'move';
          // FBP014 (2026-09-05): dragging a node that's part of an
          // active 2+-member multi selection moves the WHOLE group,
          // regardless of whether the multi-select tool is still
          // armed -- building the selection is what arming is for,
          // moving it works like any other node drag from then on.
          // Snapshot every member's pre-drag position now so the
          // group's relative layout never drifts as deltas accumulate
          // frame to frame.
          const sel = selectionRef.current;
          const dockChain = pendingNodeHitId ? dockChainNodeIds(pendingNodeHitId) : [];
          // A home or elevator takes its whole building; Alt takes it alone.
          const pieces = piecesOf(commuteBoard().stations);
          const block = pendingNodeHitId && !e.altKey ? building(pendingNodeHitId, pieces) : [];
          buildingDrag = new Map();
          for (const piece of block.length > 0 ? block : pieces.filter((p) => p.id === pendingNodeHitId)) buildingDrag.set(piece.id, { ...piece, position: { ...piece.position } });
          if (sel?.type === 'multi' && pendingNodeHitId && sel.nodeIds.includes(pendingNodeHitId)) {
            groupMoveActive = true;
            groupOriginalPositions = new Map();
            for (const id of sel.nodeIds) {
              const p = floorLayout.getNodePosition(id);
              if (p) groupOriginalPositions.set(id, p);
            }
          } else if (block.length > 1) {
            groupMoveActive = true;
            groupOriginalPositions = new Map(block.map((p) => [p.id, { ...p.position }]));
          } else if (pendingNodeHitId && dockChain.length > 1) {
            // Docking (design doc §5.7): dragging any one member of a
            // docked chain moves the whole chain -- same group-move
            // machinery as multi-select above, just seeded from the
            // dock chain instead of a selection.
            groupMoveActive = true;
            groupOriginalPositions = new Map();
            for (const id of dockChain) {
              const p = floorLayout.getNodePosition(id);
              if (p) groupOriginalPositions.set(id, p);
            }
          } else {
            groupMoveActive = false;
            groupOriginalPositions = null;
          }
        }
        // else: dragging a locked node with no Shift — stays
        // 'node-down' with no visible effect; releasing past the
        // click threshold then selects nothing new (see onPointerUp).
      }

      if (pointerMode === 'sketch-down' && pendingSketchCanMove && totalMove > CLICK_MOVE_THRESHOLD_PX) {
        // Falcon, 2026-09-05 ("pinned"): only ever reached when
        // NEITHER end is attached (pendingSketchCanMove, set at
        // grab-time in onPointerDown) -- a sketch with a pinned end
        // stays 'sketch-down' with no visible effect here, exactly
        // like dragging a locked node above, and a release past the
        // click threshold does nothing (see onPointerUp).
        const hitSketch = pendingSketchHitId ? sketchLayer.get(pendingSketchHitId) : undefined;
        if (hitSketch) {
          pointerMode = 'sketch-move';
          sketchMoveOriginalPoints = hitSketch.points.map((p) => ({ x: p.x, y: p.y }));
          sketchMoveOriginWorld = toWorld(dragOriginScreen.x, dragOriginScreen.y);
        }
      }

      if (pointerMode === 'sketch-move' && pendingSketchHitId && sketchMoveOriginalPoints && sketchMoveOriginWorld) {
        // Falcon, 2026-09-05 ("the sketch cannot be moved"): the whole
        // shape translates as one rigid body -- every point shifts by
        // the SAME delta, computed from the drag's ORIGIN each frame
        // (not the previous frame's point) so tiny per-frame errors
        // never accumulate into drift. Applying an equal delta to
        // every point also can't distort any segment's curve: bow is
        // a fraction of the (to - from) vector, and that vector is
        // unchanged when both its ends move together.
        const current = toWorld(e.clientX, e.clientY);
        const dx = current.x - sketchMoveOriginWorld.x;
        const dy = current.y - sketchMoveOriginWorld.y;
        const points = sketchMoveOriginalPoints.map((p) => ({ x: p.x + dx, y: p.y + dy }));
        sketchLayer.update(pendingSketchHitId, { points });
      }

      if (pointerMode === 'backdrop-resize' && backdropResize) {
        const a = annotationLayer.get(backdropResize.id);
        // A mere click on a handle leaves the size alone.
        if (a?.backdrop && totalMove > CLICK_MOVE_THRESHOLD_PX) {
          const { width, position } = resizeFromCorner(backdropResize.box, backdropResize.corner, toWorld(e.clientX, e.clientY));
          annotationLayer.update(a.id, { position, backdrop: { ...a.backdrop, width } });
        }
        return;
      }

      if (pointerMode === 'frame-drag' && frameDrag && totalMove > CLICK_MOVE_THRESHOLD_PX) {
        const a = annotationLayer.get(frameDrag.id);
        if (!a?.frame) return;
        const local = toCanvasLocal(e.clientX, e.clientY);
        const { centre, start, mode } = frameDrag;
        const toScene = posable(a) && isEditingLayout() ? `${ANNOTATION_KEY}${a.id}` : undefined;
        if (mode === 'pan') {
          const { angle, pxPerUnit } = frameView(a);
          const dx = local.x - frameDrag.last.x;
          const dy = local.y - frameDrag.last.y;
          frameDrag.last = local;
          const move = toFrameLocal({ x: dx, y: dy }, { x: 0, y: 0 }, angle, pxPerUnit);
          const picture = a.media ? mediaStore.picture(a.media, 0, false) : null;
          if (picture) annotationLayer.update(a.id, { frame: { ...a.frame, ...pannedOffsets(a.frame, picture.width, picture.height, move.x, move.y) } });
        } else if (mode === 'rotate') {
          const turned = ((Math.atan2(local.y - centre.y, local.x - centre.x) - frameDrag.startAngle) * 180) / Math.PI;
          const total = snapTurn(start.rotation + frameDrag.startTurn + turned);
          if (toScene) onLayoutChangeRef.current?.(toScene, { rotation: total - start.rotation });
          else annotationLayer.update(a.id, { frame: { ...a.frame, rotation: total } });
        } else {
          const factor = Math.hypot(local.x - centre.x, local.y - centre.y) / frameDrag.startDistance;
          const size = (n: number): number => Math.round(Math.max(FRAME_LIMITS.minSize, Math.min(FRAME_LIMITS.maxSize, n)));
          if (toScene) {
            const scale = Math.max(SCALE_LIMITS.min, Math.min(SCALE_LIMITS.max, frameDrag.startScale * factor));
            onLayoutChangeRef.current?.(toScene, { scale });
          } else if (e.shiftKey && (start.shape === 'oval' || start.shape === 'pill')) {
            // Shift stretches width and height on their own.
            const view = frameView(a);
            const at = toFrameLocal(local, centre, view.angle, view.pxPerUnit);
            annotationLayer.update(a.id, { frame: { ...a.frame, width: size(Math.abs(at.x) * 2), height: size(Math.abs(at.y) * 2) } });
          } else {
            annotationLayer.update(a.id, {
              frame: { ...a.frame, width: size(start.width * factor), height: size(start.height * factor), captionSize: Math.max(6, Math.round(start.captionSize * factor)) },
            });
          }
        }
        return;
      }

      if (pointerMode === 'caption-resize' && captionResize) {
        const local = toCanvasLocal(e.clientX, e.clientY);
        const { id, handle, centre, startDistance, startFontSize } = captionResize;
        if (handle === 'width') {
          annotationLayer.update(id, { maxWidthPct: clampCaptionWidth((2 * Math.abs(local.x - centre.x)) / currentFrame().w) });
        } else {
          const factor = Math.hypot(local.x - centre.x, local.y - centre.y) / startDistance;
          annotationLayer.update(id, { fontSize: Math.max(6, Math.min(200, Math.round(startFontSize * factor))) });
        }
        return;
      }

      if (pointerMode === 'annotation-down' && totalMove > CLICK_MOVE_THRESHOLD_PX) {
        const a = pendingAnnotationHitId ? annotationLayer.get(pendingAnnotationHitId) : undefined;
        if (a && posable(a) && isEditingLayout()) pointerMode = 'annotation-move';
        else if (a && sceneAnnotations.has(a.id)) {
          onConnectionRejectedRef.current?.(POSED_BOARD_MESSAGE);
          pointerMode = 'blocked';
        } else pointerMode = 'annotation-move';
      }

      if (pointerMode === 'layout-move' && layoutDrag) {
        const current = toWorld(e.clientX, e.clientY);
        const grabbed = layoutDrag.items.get(layoutDrag.grabbed)!;
        const to = snapToGridPoint({ x: grabbed.x + current.x - layoutDrag.origin.x, y: grabbed.y + current.y - layoutDrag.origin.y });
        for (const [key, from] of layoutDrag.items) onLayoutChangeRef.current?.(key, { x: from.x + to.x - grabbed.x, y: from.y + to.y - grabbed.y });
      }

      if (pointerMode === 'walkway-point' && walkwayDrag) {
        const a = annotationLayer.get(walkwayDrag.id);
        // A click that never moves leaves the line as it was.
        if (a?.walkway && totalMove > 3) {
          const to = toWorld(e.clientX, e.clientY);
          const point = { x: to.x - a.position.x, y: to.y - a.position.y };
          const points = [...a.walkway.points];
          points.splice(walkwayDrag.index, walkwayDrag.insert ? 0 : 1, point);
          walkwayDrag.insert = false;
          annotationLayer.update(a.id, { walkway: { ...a.walkway, points } });
        }
      }

      if (
        pointerMode === 'annotation-move' &&
        pendingAnnotationHitId &&
        annotationMoveOriginalPosition &&
        annotationMoveOriginWorld
      ) {
        // Falcon, 2026-09-09 (INSERT tab): same single-delta-from-
        // origin convention as sketch-move just above, so the drag
        // never drifts under rounding.
        // Falcon, 2026-09-16: a screen-anchored annotation's position
        // is a 0..1 viewport fraction -- the drag delta is computed in
        // canvas-LOCAL PIXELS (toCanvasLocal, immune to pan/zoom) and
        // converted back to a fraction, instead of world units.
        const movedAnnotation = annotationLayer.get(pendingAnnotationHitId);
        const toScene = movedAnnotation && posable(movedAnnotation) && isEditingLayout() ? `${ANNOTATION_KEY}${movedAnnotation.id}` : undefined;
        const place = (position: Point, patch: Partial<Annotation> = {}): void => {
          if (toScene) onLayoutChangeRef.current?.(toScene, position);
          else annotationLayer.update(pendingAnnotationHitId!, { position, ...patch });
        };
        if (movedAnnotation?.anchorMode === 'screen' && annotationMoveOriginScreenLocal) {
          const frame = currentFrame();
          const currentLocal = toCanvasLocal(e.clientX, e.clientY);
          const from = screenPoint(frame, annotationMoveOriginalPosition);
          place(
            frameFraction(frame, {
              x: from.x + currentLocal.x - annotationMoveOriginScreenLocal.x,
              y: from.y + currentLocal.y - annotationMoveOriginScreenLocal.y,
            }),
            { screenPreset: undefined },
          );
        } else {
          const current = toWorld(e.clientX, e.clientY);
          const dx = current.x - annotationMoveOriginWorld.x;
          const dy = current.y - annotationMoveOriginWorld.y;
          place({ x: annotationMoveOriginalPosition.x + dx, y: annotationMoveOriginalPosition.y + dy });
        }
      }

      if (pointerMode === 'marquee') {
        marqueeCurrent = toWorld(e.clientX, e.clientY);
      }

      if (pointerMode === 'wire' || pointerMode === 'style-wire') {
        wireCurrentWorld = toWorld(e.clientX, e.clientY);
        const hit = floorLayout.findNearestAnchor(wireCurrentWorld, PORT_SNAP_RADIUS_PX / camera.zoom);
        hoveredAnchor = hit && hit.nodeId !== wireFromNodeId ? hit : undefined;
      }

      if (pointerMode === 'sketch-draw') {
        sketchDrawCurrent = toWorld(e.clientX, e.clientY);
        hoveredAnchor = floorLayout.findNearestAnchor(sketchDrawCurrent, SKETCH_PORT_SNAP_RADIUS_PX / camera.zoom);
        // Path-to-path visual snap only matters when no port dot is
        // already close enough to take priority (Falcon, 2026-09-05:
        // ports are the "real" targets; other paths are alignment
        // only).
        hoveredPathSnapPoint = hoveredAnchor
          ? undefined
          : nearestPointOnAnyPath(sketchDrawCurrent, SKETCH_PORT_SNAP_RADIUS_PX / camera.zoom);
      }

      if (pointerMode === 'measure-draw') {
        measureCurrent = findMeasureSnap(toWorld(e.clientX, e.clientY));
      }

      if (pointerMode === 'move' && groupMoveActive && groupOriginalPositions && pendingNodeHitId && moveGrabOffset) {
        // FBP014 (2026-09-05): group move -- every member translates
        // by the SAME delta the grabbed node does (computed from its
        // own snapped candidate position), so relative spacing within
        // the group never drifts. Hard-blocked as a whole, exactly
        // like a single node hitting a wall: if ANY member's candidate
        // would overlap a node outside the group, nothing moves this
        // frame rather than some members moving and others not.
        const currentWorld = toWorld(e.clientX, e.clientY);
        const grabbedOriginal = groupOriginalPositions.get(pendingNodeHitId);
        if (grabbedOriginal) {
          const rawGrabbedPos = { x: currentWorld.x - moveGrabOffset.x, y: currentWorld.y - moveGrabOffset.y };
          const snappedGrabbedPos = snapToGridPoint(rawGrabbedPos);
          const delta = { x: snappedGrabbedPos.x - grabbedOriginal.x, y: snappedGrabbedPos.y - grabbedOriginal.y };
          const groupIds = [...groupOriginalPositions.keys()];
          const candidates = new Map<NodeId, Point>();
          for (const [id, origPos] of groupOriginalPositions) {
            candidates.set(id, { x: origPos.x + delta.x, y: origPos.y + delta.y });
          }
          let blocked = false;
          for (const cand of candidates.values()) {
            if (floorLayout.wouldOverlap(cand, groupIds)) {
              blocked = true;
              break;
            }
          }
          if (!blocked) {
            for (const [id, cand] of candidates) {
              floorLayout.setNodePosition(id, cand);
              for (const edge of edgesTouchingNode(id)) {
                floorLayout.recomputeEdgeCurve(edge.id, edge.source, edge.target);
              }
              syncSketchEndpointsToNode(id);
            }
          }
        }
      } else if (pointerMode === 'move' && pendingNodeHitId && moveGrabOffset) {
        const currentWorld = toWorld(e.clientX, e.clientY);
        const rawPos = { x: currentWorld.x - moveGrabOffset.x, y: currentWorld.y - moveGrabOffset.y };
        const snappedPos = snapToGridPoint(rawPos);
        // Falcon, 2026-09-05: "dont allow overlapping of nodes ...
        // even creating new node it will hardblock if attempted or
        // cause overlapping" -- a drag that WOULD land the node on
        // top of another one simply doesn't move it any further this
        // frame (the node behaves like it hit a wall), rather than
        // being allowed through and corrected after the fact.
        if (floorLayout.wouldOverlap(snappedPos, pendingNodeHitId)) return;
        floorLayout.setNodePosition(pendingNodeHitId, snappedPos);
        for (const edge of edgesTouchingNode(pendingNodeHitId)) {
          floorLayout.recomputeEdgeCurve(edge.id, edge.source, edge.target);
        }
        // Keep any sketch endpoint pinned to this node glued to its
        // (moved) port, same spirit as recomputeEdgeCurve above —
        // Falcon, 2026-09-05: a "planned connection" should track the
        // node it's pinned to.
        syncSketchEndpointsToNode(pendingNodeHitId);

        // Live dock-gap readout (Falcon, 2026-09-14, alongside the
        // measure tool: "show it automatically during a drag near a
        // dock candidate"): the exact same nearest-slot search
        // onPointerUp's dock check runs, just every frame instead of
        // only on release, and reporting rather than acting -- the
        // real body-to-body gap (bodyGap) at the node's CURRENT
        // position, which is what the docking-seam-threshold decision
        // actually needs to see live. Scoped to a solo drag only, same
        // as the real dock check below (a group move has no single
        // "the dragged node" to dock).
        dockGapHud = undefined;
        if (!groupMoveActive) {
          const movingNode = graph.getNode(pendingNodeHitId);
          if (movingNode) {
            let nearestGap: { targetPos: Point; dist: number } | undefined;
            for (const other of graph.getAllNodes()) {
              if (other.id === pendingNodeHitId) continue;
              if (!isDockCompatible(movingNode.kind, other.kind)) continue;
              const slot = floorLayout.nearestDockSlot(
                other.id,
                pendingNodeHitId,
                snappedPos,
                DOCK_SNAP_RADIUS_PX / camera.zoom,
              );
              if (!slot) continue;
              const otherPos = floorLayout.getNodePosition(other.id);
              if (!otherPos) continue;
              const dist = Math.hypot(slot.position.x - snappedPos.x, slot.position.y - snappedPos.y);
              if (!nearestGap || dist < nearestGap.dist) nearestGap = { targetPos: otherPos, dist };
            }
            if (nearestGap) {
              const gapWorld = bodyGap(nearestGap.targetPos, snappedPos);
              const screenPoint = camera.worldToScreen(snappedPos, currentViewport());
              dockGapHud = { screenPoint, gapWorld };
            }
          }
        }
      }
    }

    function onPointerUp(e: PointerEvent): void {
      const worldPoint = toWorld(e.clientX, e.clientY);
      const totalMove = dragOriginScreen
        ? Math.hypot(e.clientX - dragOriginScreen.x, e.clientY - dragOriginScreen.y)
        : 0;
      const isClick = totalMove <= CLICK_MOVE_THRESHOLD_PX;

      if (pointerMode === 'placement') {
        if (isClick && placementKindRef.current) {
          onPlaceNodeRef.current(placementKindRef.current, snapToGridPoint(worldPoint));
        }
      } else if (pointerMode === 'wire' && wireFromNodeId) {
        // Precise port targeting (Falcon, 2026-09-05): a release right
        // on a free dot locks onto that exact port; right on a TAKEN
        // dot rejects the connection outright (the user asked for
        // that specific port, so there's no "close enough" fallback);
        // otherwise fall back to today's body-drop auto-pick, still
        // honoring an explicitly-grabbed source dot if there was one.
        if (hoveredAnchor && hoveredAnchor.nodeId !== wireFromNodeId) {
          if (!hoveredAnchor.occupied) {
            onCreateEdgeRef.current(wireFromNodeId, hoveredAnchor.nodeId, {
              sourceAnchor: wireFromAnchorIndex,
              targetAnchor: hoveredAnchor.anchorIndex,
            });
          } else {
            // Falcon, 2026-09-05: released precisely on a dot that's
            // already taken — the user asked for that specific port,
            // so there's no "close enough" fallback (see the comment
            // above onCreateEdgeRef.current). Never reaches App.tsx's
            // handleCreateEdge at all, so this is the one rejection
            // reason FluxCanvas has to report itself.
            onConnectionRejectedRef.current?.('That port is already connected.');
          }
        } else {
          const targetNodeId = hitTestNode(worldPoint);
          if (targetNodeId && targetNodeId !== wireFromNodeId) {
            onCreateEdgeRef.current(
              wireFromNodeId,
              targetNodeId,
              wireFromAnchorIndex !== undefined ? { sourceAnchor: wireFromAnchorIndex } : undefined,
            );
          }
        }
      } else if (pointerMode === 'style-wire' && armedEdgeStyleRef.current) {
        const style = armedEdgeStyleRef.current;
        if (isClick) {
          // A stationary click still restyles whatever existing edge
          // is under the cursor -- no longer depends on where the
          // click started (Falcon, 2026-09-05: "why i still cant draw
          // other paths like how the sketch get drawn?").
          const edgeId = hitTestEdge(worldPoint);
          if (edgeId) onApplyEdgeStyleRef.current(edgeId, style);
        } else {
          // A real drag: try a genuine node-to-node edge first,
          // mirroring the 'wire' branch above exactly -- but the
          // origin may itself be floating (wireFromNodeId undefined),
          // which can never form a real edge no matter where it
          // lands.
          const bodyHit = !hoveredAnchor ? hitTestNode(worldPoint) : undefined;
          if (hoveredAnchor && wireFromNodeId && hoveredAnchor.nodeId !== wireFromNodeId) {
            if (!hoveredAnchor.occupied) {
              onCreateEdgeRef.current(
                wireFromNodeId,
                hoveredAnchor.nodeId,
                { sourceAnchor: wireFromAnchorIndex, targetAnchor: hoveredAnchor.anchorIndex },
                style,
              );
            } else {
              onConnectionRejectedRef.current?.('That port is already connected.');
            }
          } else if (wireFromNodeId && bodyHit === wireFromNodeId) {
            // Released back on the very node the drag started from --
            // a no-op, same as a plain 'wire' drag snapping onto
            // itself.
          } else if (wireFromNodeId && bodyHit) {
            onCreateEdgeRef.current(
              wireFromNodeId,
              bodyHit,
              wireFromAnchorIndex !== undefined ? { sourceAnchor: wireFromAnchorIndex } : undefined,
              style,
            );
          } else if (styleDrawOrigin) {
            // Falcon, 2026-09-05: "falls back to a sketch" -- either
            // the origin was floating, or the release didn't land on
            // a real node/port either, so this becomes a plain
            // planning sketch instead, exactly like sketch-draw's own
            // fallback. Sketches don't carry a style of their own
            // (picked later at convert time), so the armed style is
            // simply spent, not carried over.
            const toAnchorHit = hoveredAnchor && !hoveredAnchor.occupied ? hoveredAnchor : undefined;
            const fromAttachment: SketchAttachment | null =
              wireFromNodeId !== undefined && wireFromAnchorIndex !== undefined
                ? { nodeId: wireFromNodeId, anchorIndex: wireFromAnchorIndex }
                : null;
            const toAttachment: SketchAttachment | null = toAnchorHit
              ? { nodeId: toAnchorHit.nodeId, anchorIndex: toAnchorHit.anchorIndex }
              : null;
            const finalTo = toAnchorHit ? toAnchorHit.point : worldPoint;
            onCreateSketchRef.current([styleDrawOrigin, finalTo], [{ bow: 0 }], fromAttachment, toAttachment);
          }
        }
      } else if (pointerMode === 'sketch-draw') {
        const toAnchorHit = hoveredAnchor && !hoveredAnchor.occupied ? hoveredAnchor : undefined;
        const committedPoint = toAnchorHit ? toAnchorHit.point : (hoveredPathSnapPoint ?? worldPoint);
        const committedAttachment: SketchAttachment | null = toAnchorHit
          ? { nodeId: toAnchorHit.nodeId, anchorIndex: toAnchorHit.anchorIndex }
          : null;
        if (sketchStyleRef.current === 'single') {
          // One drag, one segment -- the origin was already captured
          // on press, so this release is always the second (and
          // last) point; finalize right away instead of waiting for
          // a double-click.
          sketchChainPoints.push(committedPoint);
          sketchChainAttachments.push(committedAttachment);
          finalizeSketchChain();
        } else {
          // Falcon, 2026-09-05 ("Click to place each point ... double-
          // click ... to finish"): every release commits a waypoint at
          // wherever it landed (snapping onto a free port if close
          // enough), UNLESS it lands close enough in time and space to
          // the previous commit to count as a double-click -- that
          // finishes the chain instead (see SKETCH_DOUBLE_CLICK_MS).
          const screenPoint = { x: e.clientX, y: e.clientY };
          const isDoubleClick =
            sketchLastCommitScreen !== undefined &&
            Date.now() - sketchLastCommitTime < SKETCH_DOUBLE_CLICK_MS &&
            Math.hypot(screenPoint.x - sketchLastCommitScreen.x, screenPoint.y - sketchLastCommitScreen.y) <=
              CLICK_MOVE_THRESHOLD_PX * 2;
          if (isDoubleClick) {
            finalizeSketchChain();
          } else {
            sketchChainPoints.push(committedPoint);
            sketchChainAttachments.push(committedAttachment);
            sketchLastCommitScreen = screenPoint;
            sketchLastCommitTime = Date.now();
          }
        }
      } else if (pointerMode === 'sketch-down' && isClick && pendingSketchHitId) {
        // Falcon, 2026-09-05 ("click directly on that segment"):
        // clicking a specific leg of an ALREADY-selected multi-
        // segment sketch drills into just that segment; any other
        // click (a fresh sketch, or a 1-segment sketch with nothing
        // to drill into) selects the whole thing, same as before.
        const alreadySelected =
          selectionRef.current?.type === 'sketch' && selectionRef.current.id === pendingSketchHitId;
        const clickedSketch = sketchLayer.get(pendingSketchHitId);
        const canDrillDown = alreadySelected && !!clickedSketch && clickedSketch.segments.length > 1;
        onSelectRef.current(
          canDrillDown
            ? { type: 'sketch', id: pendingSketchHitId, segmentIndex: pendingSketchSegmentIndex }
            : { type: 'sketch', id: pendingSketchHitId },
        );
      } else if (pointerMode === 'sketch-move' && pendingSketchHitId) {
        // Falcon, 2026-09-05 ("the sketch cannot be moved"): every
        // pointermove during the drag already applied the sketch's
        // new position -- select the whole sketch on release, same
        // as a plain click would, rather than leaving the prior
        // selection (or none) in place.
        onSelectRef.current({ type: 'sketch', id: pendingSketchHitId });
      } else if (pointerMode === 'annotation-down' && isClick && pendingAnnotationHitId) {
        onSelectRef.current({ type: 'annotation', id: pendingAnnotationHitId });
      } else if (pointerMode === 'backdrop-resize' && backdropResize) {
        onSelectRef.current({ type: 'annotation', id: backdropResize.id });
        backdropResize = undefined;
      } else if (pointerMode === 'frame-drag' && frameDrag) {
        // A fresh selection object, so the panel re-reads size, turn and pan.
        onSelectRef.current({ type: 'annotation', id: frameDrag.id });
        frameDrag = undefined;
      } else if (pointerMode === 'caption-resize' && captionResize) {
        // A fresh selection object, so the panel re-reads size and width.
        onSelectRef.current({ type: 'annotation', id: captionResize.id });
        captionResize = undefined;
      } else if (pointerMode === 'walkway-point' && walkwayDrag) {
        // A fresh selection object, so the panel re-reads where it leads.
        onSelectRef.current({ type: 'annotation', id: walkwayDrag.id });
        walkwayDrag = undefined;
      } else if (pointerMode === 'layout-move' && layoutDrag) {
        onSelectRef.current({ type: 'node', id: layoutDrag.grabbed });
        layoutDrag = undefined;
      } else if (pointerMode === 'annotation-move' && pendingAnnotationHitId) {
        // Every pointermove during the drag already applied the
        // annotation's new position -- select it on release, same as
        // sketch-move above.
        onSelectRef.current({ type: 'annotation', id: pendingAnnotationHitId });
      } else if (pointerMode === 'move' && pendingNodeHitId) {
        if (buildingDrag?.size) settleBuilding(buildingDrag, pendingNodeHitId);
        buildingDrag = undefined;
        // 2026-09-19 (routing/layers/elevator build prompt, mutual
        // route-separation follow-up): a node-drag release is one of
        // Falcon's approved "settle" points -- every pcb-routed edge
        // gets its mutual-avoidance pass here, once, after the node's
        // final (snapped/blocked) position is already committed above
        // and before the dock check, which can itself move a node
        // again and trigger its own recompute path. Cheap even to
        // call on every release (settlePcbRoutes no-ops under 2 pcb
        // edges on record).
        floorLayout.settlePcbRoutes();

        // FBP014 (2026-09-05): a group move already applied every
        // member's new position on each pointermove above -- leave
        // the multi selection exactly as it was rather than
        // collapsing it down to just the node that happened to be
        // grabbed. A single-node move still selects that node, same
        // as always.
        //
        // Docking (design doc §5.6, 2026-09-09): checked here, on
        // release, only for a plain solo drag -- a group move has no
        // single well-defined "the dragged node" to dock, so that
        // case is left for later. The node's raw dropped position is
        // already valid (wouldOverlap already passed for it during
        // the drag above); this only asks "is it ALSO close enough to
        // a compatible node's free slot to snap into a dock?" across
        // every one of that node's 8 compass directions and every
        // other placed node, picking the single nearest match.
        // App.tsx's handleDockNodes re-derives and validates
        // everything (port capacity, an overlap guard) before
        // actually moving/wiring anything, and owns selecting the
        // node afterward — this never calls onSelectRef itself when a
        // dock is proposed, successful or not.
        let dockProposed = false;
        if (!groupMoveActive && onDockNodesRef.current) {
          const movingNode = graph.getNode(pendingNodeHitId);
          const currentPos = floorLayout.getNodePosition(pendingNodeHitId);
          if (movingNode && currentPos) {
            let best: { targetNodeId: NodeId; dir: number; dist: number } | undefined;
            for (const other of graph.getAllNodes()) {
              if (other.id === pendingNodeHitId) continue;
              if (!isDockCompatible(movingNode.kind, other.kind)) continue;
              const slot = floorLayout.nearestDockSlot(
                other.id,
                pendingNodeHitId,
                currentPos,
                DOCK_SNAP_RADIUS_PX / camera.zoom,
              );
              if (!slot) continue;
              const dist = Math.hypot(slot.position.x - currentPos.x, slot.position.y - currentPos.y);
              if (!best || dist < best.dist) best = { targetNodeId: other.id, dir: slot.dir, dist };
            }
            if (best) {
              onDockNodesRef.current(pendingNodeHitId, best.targetNodeId, best.dir);
              dockProposed = true;
            }
          }
        }
        if (!dockProposed && !groupMoveActive) onSelectRef.current({ type: 'node', id: pendingNodeHitId });
      } else if (pointerMode === 'node-down' && isClick && pendingNodeHitId) {
        // FBP014 (2026-09-05): with the multi-select tool armed, a
        // plain click toggles that node into/out of the current
        // selection instead of replacing it -- a stationary click
        // outside armed mode still just selects the one node, same
        // as always.
        if (
          multiSelectArmedRef.current &&
          (quickSelectFilterRef.current === 'nodes' || quickSelectFilterRef.current === 'all')
        ) {
          const parts = normalizeMultiParts(selectionRef.current);
          const already = parts.nodeIds.includes(pendingNodeHitId);
          const nodeIds = already
            ? parts.nodeIds.filter((id) => id !== pendingNodeHitId)
            : [...parts.nodeIds, pendingNodeHitId];
          onSelectRef.current(collapseSelection({ ...parts, nodeIds }));
        } else if (!multiSelectArmedRef.current) {
          onSelectRef.current({ type: 'node', id: pendingNodeHitId });
        }
        // else: multi-select is armed but scoped to paths/sketches --
        // a plain click on a node does nothing, keeping the box-drag
        // the only way to add to a filtered selection.

      } else if (pointerMode === 'edge-down' && isClick && pendingEdgeHitId) {
        onSelectRef.current({ type: 'edge', id: pendingEdgeHitId });
      } else if (pointerMode === 'pan' && isClick) {
        onSelectRef.current(null);
        // Say why a click on a locked map did nothing.
        if (e.button === 0 && hitTestBackdrop(worldPoint, true)) onLockedBackdropClickRef.current();
      } else if (pointerMode === 'marquee' && marqueeOrigin && marqueeCurrent) {
        // FBP014 (2026-09-05), scoped by Falcon's quick-select filter
        // (2026-09-05): which kind of item counts as "inside" the
        // dragged rectangle depends on quickSelectFilterRef -- a
        // "Paths only"/"Sketches only" pick arms this same marquee
        // tool narrowed to just that kind, so a box that also happens
        // to cross a node or sketch ignores it entirely; the default
        // (plain-armed) filter is 'nodes', matching the original
        // node-center-in-rectangle behavior exactly. Merged with
        // whatever was already selected (so successive drags/toggles
        // build up a group) rather than replacing it. A marquee that
        // encloses nothing of the active kind clears the selection,
        // same spirit as an empty-space click in the default
        // (un-armed) pan mode.
        const minX = Math.min(marqueeOrigin.x, marqueeCurrent.x);
        const maxX = Math.max(marqueeOrigin.x, marqueeCurrent.x);
        const minY = Math.min(marqueeOrigin.y, marqueeCurrent.y);
        const maxY = Math.max(marqueeOrigin.y, marqueeCurrent.y);
        const inRect = (p: Point): boolean => p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY;
        const filter = quickSelectFilterRef.current;

        const enclosedNodeIds: NodeId[] = [];
        const enclosedEdgeIds: EdgeId[] = [];
        const enclosedSketchIds: string[] = [];

        // 'all' runs every check below (no kind restriction); a
        // specific kind only runs its own -- independent ifs, not a
        // chain, since 'all' needs more than one to fire.
        if (filter === 'all' || filter === 'nodes') {
          for (const node of graph.getAllNodes()) {
            const pos = floorLayout.getShownPosition(node.id);
            if (pos && inRect(pos)) enclosedNodeIds.push(node.id);
          }
        }
        if (filter === 'all' || filter === 'paths') {
          for (const edge of graph.getAllEdges()) {
            const curve = floorLayout.getShownCurve(edge.id);
            if (curve && samplePoints(curve).some(inRect)) enclosedEdgeIds.push(edge.id);
          }
        }
        if (filter === 'all' || filter === 'sketches') {
          const samples = 20;
          for (const sketch of sketchLayer.getAll()) {
            let enclosed = false;
            for (let s = 0; s < sketch.segments.length && !enclosed; s++) {
              const curve = new BezierPath(
                curveBetween(sketch.points[s]!, sketch.points[s + 1]!, sketch.segments[s]!.bow),
              );
              for (let i = 0; i <= samples; i++) {
                if (inRect(curve.getPointAtProgress(i / samples))) {
                  enclosed = true;
                  break;
                }
              }
            }
            if (enclosed) enclosedSketchIds.push(sketch.id);
          }
        }

        const totalEnclosed = enclosedNodeIds.length + enclosedEdgeIds.length + enclosedSketchIds.length;
        if (totalEnclosed > 0) {
          const parts = normalizeMultiParts(selectionRef.current);
          const nodeIds = [...new Set([...parts.nodeIds, ...enclosedNodeIds])];
          const edgeIds = [...new Set([...parts.edgeIds, ...enclosedEdgeIds])];
          const sketchIds = [...new Set([...parts.sketchIds, ...enclosedSketchIds])];
          onSelectRef.current(collapseSelection({ nodeIds, edgeIds, sketchIds }));
        } else {
          onSelectRef.current(null);
        }
      }

      // Falcon, 2026-09-05 ("l3 connected non linear paths"): a
      // multi-segment chain spans many pointerdown/up cycles -- unlike
      // every other gesture here, it must NOT reset back to 'idle'
      // (or clear the live preview state) between individual clicks,
      // since the chain-preview render block and the anchor-ring/
      // path-snap-marker blocks all still gate on pointerMode ===
      // 'sketch-draw'. finalizeSketchChain/cancelSketchChain already
      // reset pointerMode themselves once the chain is actually done,
      // so by the time this runs after either of those, chain.length
      // is back to 0 and this correctly falls through to the normal
      // reset below.
      const stayingInChain = pointerMode === 'sketch-draw' && sketchChainPoints.length > 0;
      if (!stayingInChain) {
        pointerMode = 'idle';
        hoveredAnchor = undefined;
        sketchDrawCurrent = undefined;
        hoveredPathSnapPoint = undefined;
      }
      dragOriginScreen = null;
      dragLastScreen = null;
      pendingNodeHitId = undefined;
      pendingEdgeHitId = undefined;
      pendingSketchHitId = undefined;
      pendingSketchSegmentIndex = undefined;
      pendingSketchCanMove = false;
      sketchMoveOriginalPoints = undefined;
      sketchMoveOriginWorld = undefined;
      wireFromNodeId = undefined;
      wireCurrentWorld = undefined;
      wireFromAnchorIndex = undefined;
      styleDrawOrigin = undefined;
      wireGesture = false;
      moveLocked = false;
      moveGrabOffset = null;
      marqueeOrigin = undefined;
      marqueeCurrent = undefined;
      groupMoveActive = false;
      groupOriginalPositions = null;
      reshapeKind = undefined;
      reshapeId = undefined;
      reshapeTool = undefined;
      reshapeOriginalPoints = undefined;
      reshapeCenter = undefined;
      reshapeOriginWorld = undefined;
      reshapeStartAngle = 0;
      measureOrigin = undefined;
      measureCurrent = undefined;
      dockGapHud = undefined;

      try {
        canvas!.releasePointerCapture(e.pointerId);
      } catch {
        // capture may already be released — harmless
      }
    }

    function onWheel(e: WheelEvent): void {
      e.preventDefault();
      const rect = canvas!.getBoundingClientRect();
      const screenPoint = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      const viewport = currentViewport();
      const factor = Math.exp(-e.deltaY * 0.001);
      cameraTweenRef.current = null; // the wheel takes over from a scene move
      directorRef.current.release();
      zoomEaseRef.current.wheel(camera, screenPoint, factor);
    }

    /** StatusBar's coordinate readout -- independent of the drag-
     * gesture pointermove above (which only tracks once a gesture is
     * already in progress, via dragOriginScreen): this reports on
     * every hover, dragging or not, and clears to null on pointer
     * leave. */
    function onHoverMove(e: PointerEvent): void {
      hoveredCorner = pointerMode === 'idle' && !previewRef.current ? hitTestBackdropHandle(toWorld(e.clientX, e.clientY))?.corner : undefined;
      const framed = pointerMode === 'idle' && !previewRef.current ? selectedFrame() : undefined;
      hoveredFrameHandle = framed ? hitFrameHandle(framed, toCanvasLocal(e.clientX, e.clientY)) : undefined;
      onCursorWorldPositionChangeRef.current?.(toWorld(e.clientX, e.clientY));
      // Falcon, 2026-09-05 ("l3 connected non linear paths"): a multi-
      // segment chain is built from individual clicks, not one
      // continuous drag -- the rubber-band preview (and even the very
      // first click's own port-snap detection) need to track the
      // cursor on plain hover, not only during an actively-held
      // pointer (onPointerMove above only runs during a captured
      // drag, which a between-clicks hover isn't).
      if (sketchArmedRef.current) {
        sketchDrawCurrent = toWorld(e.clientX, e.clientY);
        hoveredAnchor = floorLayout.findNearestAnchor(sketchDrawCurrent, SKETCH_PORT_SNAP_RADIUS_PX / camera.zoom);
        hoveredPathSnapPoint = hoveredAnchor
          ? undefined
          : nearestPointOnAnyPath(sketchDrawCurrent, SKETCH_PORT_SNAP_RADIUS_PX / camera.zoom);
      }
      // TOOLS tab's Measure tool (Falcon, 2026-09-14): shows where the
      // FIRST click would land before it's even made, same "track on
      // plain hover" reasoning as sketch-draw above -- only while
      // idle, so it doesn't fight with the live drag's own
      // measureCurrent once one is actually in progress.
      if (measureArmedRef.current && pointerMode === 'idle') {
        measureHoverSnap = findMeasureSnap(toWorld(e.clientX, e.clientY));
      } else if (!measureArmedRef.current) {
        measureHoverSnap = undefined;
      }
    }
    function onHoverLeave(): void {
      hoveredCorner = undefined;
      hoveredFrameHandle = undefined;
      onCursorWorldPositionChangeRef.current?.(null);
    }

    /** Falcon, 2026-09-05 ("double-click (or press Enter/Escape) to
     * finish the chain"): Enter finishes the chain with whatever's
     * already committed (without adding a point at the live cursor);
     * Escape discards it outright. Scoped to only fire while a chain
     * actually has at least one committed point, so it never steals
     * Enter/Escape from anything else on the page. */
    function onSketchChainKeyDown(e: KeyboardEvent): void {
      if (sketchChainPoints.length === 0) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        finalizeSketchChain();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancelSketchChain();
      }
    }

    // A locked backdrop ignores clicks and drags; double-clicking bare
    // map unlocks and selects it.
    function onDoubleClick(e: MouseEvent): void {
      if (previewRef.current || sketchArmedRef.current || measureArmedRef.current || multiSelectArmedRef.current) return;
      const worldPoint = toWorld(e.clientX, e.clientY);
      if (hitTestNode(worldPoint) || hitTestEdge(worldPoint) || hitTestSketch(worldPoint) || hitTestAnnotation(worldPoint)) return;
      const id = hitTestBackdrop(worldPoint, true);
      if (!id) return;
      const backdrop = annotationLayer.get(id)!.backdrop!;
      if (backdrop.locked) annotationLayer.update(id, { backdrop: { ...backdrop, locked: false } });
      onSelectRef.current({ type: 'annotation', id });
    }
    canvas.addEventListener('dblclick', onDoubleClick);
    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointermove', onHoverMove);
    canvas.addEventListener('pointerleave', onHoverLeave);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onSketchChainKeyDown);

    // INSERT tab (Falcon, 2026-09-09): a native HTML5 drag-and-drop
    // from the ribbon's icon swatches -- dragover must call
    // preventDefault or the browser refuses the drop entirely.
    // dataTransfer carries the icon kind as plain text.
    function onDragOver(e: DragEvent): void {
      e.preventDefault();
    }
    function onDrop(e: DragEvent): void {
      e.preventDefault();
      if (previewRef.current) return;
      const worldPoint = toWorld(e.clientX, e.clientY);
      if (e.dataTransfer?.getData('application/x-fluxboard-annotation-calendar')) {
        onDropAnnotationRef.current({ kind: 'calendar' }, worldPoint);
        return;
      }
      const surface = e.dataTransfer?.getData('application/x-fluxboard-annotation-walkway');
      if (surface) {
        onDropAnnotationRef.current({ kind: 'walkway', surface: SURFACES.find((s) => s.value === surface)?.value }, worldPoint);
        return;
      }
      if (e.dataTransfer?.getData('application/x-fluxboard-annotation-office')) {
        onDropAnnotationRef.current({ kind: 'office' }, worldPoint);
        return;
      }
      if (e.dataTransfer?.getData('application/x-fluxboard-annotation-callout')) {
        onDropAnnotationRef.current({ kind: 'callout' }, worldPoint);
        return;
      }
      const isText = e.dataTransfer?.getData('application/x-fluxboard-annotation-text');
      if (isText) {
        onDropAnnotationRef.current({ kind: 'text' }, worldPoint);
        return;
      }
      const customIconId = e.dataTransfer?.getData('application/x-fluxboard-annotation-custom');
      if (customIconId) {
        onDropAnnotationRef.current({ kind: 'custom', customIconId }, worldPoint);
        return;
      }
      const icon = e.dataTransfer?.getData('application/x-fluxboard-annotation-icon');
      if (!icon) return;
      onDropAnnotationRef.current({ kind: 'icon', icon: icon as AnnotationIconKind }, worldPoint);
    }
    canvas.addEventListener('dragover', onDragOver);
    canvas.addEventListener('drop', onDrop);

    return () => {
      cancelAnimationFrame(raf);
      pendingSimRef.current = engine.exportState();
      engineRef.current = null;
      driverRef.current = null;
      cameraRef.current = null;
      window.removeEventListener('resize', resize);
      resizeObserver?.disconnect();
      canvas.removeEventListener('dblclick', onDoubleClick);
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointermove', onHoverMove);
      canvas.removeEventListener('pointerleave', onHoverLeave);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onSketchChainKeyDown);
      floorLayout.setPose(new Map(), new Map());
      canvas.removeEventListener('dragover', onDragOver);
      canvas.removeEventListener('drop', onDrop);
    };
    // Interaction props (selection, onSelect, placementKind,
    // onPlaceNode, onCreateEdge, snapToGrid, gridSpacing,
    // armedEdgeStyle, onApplyEdgeStyle, multiSelectArmed,
    // quickSelectFilter, moveArmed, rotateArmed)
    // are intentionally excluded — they're read through refs above so
    // a click doesn't tear down and recreate the SimEngine/driver.
    // onRunningChange is invoked through a ref too, for the same
    // reason.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, floorLayout, skinConfig, objectRegistry, tickIntervalMs]);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <canvas
        ref={canvasRef}
        style={{ width: '100%', height: '100%', display: 'block', touchAction: 'none', cursor: 'grab' }}
      />
    </div>
  );
});

FluxCanvas.displayName = 'FluxCanvas';

function drawGrid(ctx: CanvasRenderingContext2D, camera: Camera, viewport: Viewport, spacing: number, color: string): void {
  const bounds = camera.getVisibleWorldBounds(viewport);
  const startX = Math.floor(bounds.minX / spacing) * spacing;
  const startY = Math.floor(bounds.minY / spacing) * spacing;

  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = startX; x <= bounds.maxX; x += spacing) {
    const screen = camera.worldToScreen({ x, y: 0 }, viewport);
    ctx.moveTo(screen.x, 0);
    ctx.lineTo(screen.x, viewport.height);
  }
  for (let y = startY; y <= bounds.maxY; y += spacing) {
    const screen = camera.worldToScreen({ x: 0, y }, viewport);
    ctx.moveTo(0, screen.y);
    ctx.lineTo(viewport.width, screen.y);
  }
  ctx.stroke();
}

/** A small directional arrowhead at a sketch's midpoint, pointing
 * from->to — the same visual language as a real path's own direction
 * arrow (skin/pathSkin.ts's drawPathDirectionArrow), but computed
 * directly from two points since a sketch is a plain line, not a
 * BezierPath (Falcon, 2026-09-05: a sketch should have a legible
 * sense of direction even though nothing simulates along it). */
function drawStraightDirectionArrow(
  ctx: CanvasRenderingContext2D,
  from: Point,
  to: Point,
  camera: Camera,
  viewport: Viewport,
): void {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) return;
  const angle = Math.atan2(dy, dx);
  const midWorld = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const screen = camera.worldToScreen(midWorld, viewport);
  const size = Math.max(5, 7 * camera.zoom);

  ctx.save();
  ctx.translate(screen.x, screen.y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(size, 0);
  ctx.lineTo(-size * 0.6, size * 0.62);
  ctx.lineTo(-size * 0.6, -size * 0.62);
  ctx.closePath();
  ctx.fillStyle = 'rgba(124, 58, 237, 0.85)';
  ctx.fill();
  ctx.restore();
}

/** A small hollow ring at a sketch endpoint that ISN'T pinned to a
 * real port — visually distinct from a real node's filled anchor dot,
 * so a half-connected sketch (Falcon, 2026-09-05) reads at a glance:
 * one end is a genuine port, the other is still just a placeholder. */
function drawLooseEndpointMarker(ctx: CanvasRenderingContext2D, worldPoint: Point, camera: Camera, viewport: Viewport): void {
  const screen = camera.worldToScreen(worldPoint, viewport);
  const r = Math.max(3, 4 * camera.zoom);
  ctx.save();
  ctx.beginPath();
  ctx.arc(screen.x, screen.y, r, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(124, 58, 237, 0.75)';
  ctx.lineWidth = Math.max(1, 1.5 * camera.zoom);
  ctx.stroke();
  ctx.restore();
}

/** Falcon, 2026-09-05 ("there is no way i can snap a sketch to a
 * node's port"): the affirmative counterpart to
 * drawLooseEndpointMarker -- a small SOLID green ring right on the
 * port a sketch end is actually pinned to, so "pinned" reads as
 * clearly different from "loose" as the colors/fill make it, instead
 * of the pinned case drawing nothing at all and just hoping the
 * coincidence with the node's own port dot reads as confirmation. */
function drawPinnedEndpointMarker(ctx: CanvasRenderingContext2D, worldPoint: Point, camera: Camera, viewport: Viewport): void {
  const screen = camera.worldToScreen(worldPoint, viewport);
  const r = Math.max(3, 4 * camera.zoom);
  ctx.save();
  ctx.beginPath();
  ctx.arc(screen.x, screen.y, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(46, 204, 113, 0.95)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(20, 90, 50, 0.9)';
  ctx.lineWidth = Math.max(1, 1 * camera.zoom);
  ctx.stroke();
  ctx.restore();
}

/** A highlight ring drawn over a port dot the cursor is currently
 * near while dragging out a new path or sketch (Falcon, 2026-09-05:
 * "snap on those dots") — color communicates whether that dot can
 * actually be attached to (free) or not (already taken). */
function drawAnchorRing(ctx: CanvasRenderingContext2D, screenPoint: Point, zoom: number, color: string): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(screenPoint.x, screenPoint.y, Math.max(6, 8 * zoom), 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, 2.5 * zoom);
  ctx.stroke();
  ctx.restore();
}

/** A small filled dot at a wire/sketch drag's own endpoint -- always
 * shown while drawing, independent of whether anything is under the
 * cursor (Falcon, 2026-09-05: "the path should also have green and
 * red at the end when drawing mode or sketch mode was activated").
 * Red at the fixed origin (outgoing), green at the moving head
 * (incoming) -- the same two colors a real port dot uses once wired,
 * so the preview already reads the way the finished connection will. */
function drawEndpointDot(ctx: CanvasRenderingContext2D, screenPoint: Point, zoom: number, color: string): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(screenPoint.x, screenPoint.y, Math.max(3, 4 * zoom), 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = Math.max(1, 1.2 * zoom);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.4)';
  ctx.stroke();
  ctx.restore();
}

/** A small diamond marking where a drawn sketch's loose end has
 * visually snapped onto an EXISTING path/sketch (Falcon, 2026-09-05:
 * "allow snapping paths ... to other paths") -- deliberately a
 * different shape from drawAnchorRing's circle, so "aligned to a
 * path" never reads as "attached to a port," since it isn't one. */
function drawPathSnapMarker(ctx: CanvasRenderingContext2D, screenPoint: Point, zoom: number): void {
  const size = Math.max(5, 6 * zoom);
  ctx.save();
  ctx.translate(screenPoint.x, screenPoint.y);
  ctx.rotate(Math.PI / 4);
  ctx.strokeStyle = 'rgba(58, 58, 66, 0.75)';
  ctx.lineWidth = Math.max(1.5, 2 * zoom);
  ctx.strokeRect(-size / 2, -size / 2, size, size);
  ctx.restore();
}

/** Falcon, 2026-09-14 (TOOLS tab's Measure tool): which color each
 * snap kind draws in, shared between the end markers and the
 * readout's border accent so the two visually agree. */
const MEASURE_SNAP_COLOR: Record<MeasureSnapKind, string> = {
  port: 'rgba(37, 99, 235, 0.95)',
  center: 'rgba(124, 58, 237, 0.95)',
  boundary: 'rgba(245, 158, 11, 0.95)',
  grid: 'rgba(107, 114, 128, 0.95)',
  free: 'rgba(58, 58, 66, 0.8)',
};

function measureSnapLabel(kind: MeasureSnapKind): string {
  switch (kind) {
    case 'port':
      return 'Port';
    case 'center':
      return 'Center';
    case 'boundary':
      return 'Edge';
    case 'grid':
      return 'Grid';
    default:
      return 'Free';
  }
}

/** A small marker at one end of a measurement, shaped AND colored by
 * which kind of reference point it actually snapped to — legible at a
 * glance without reading the readout text: a ring for a port dot
 * (matches drawAnchorRing's own shape language), a filled dot for a
 * node's true center, a rotated square for the real octagon body edge
 * (matches drawPathSnapMarker's diamond for "aligned but not
 * attached" — same shape family, different meaning here), a small
 * cross for a grid intersection, and a plain hollow ring for a free
 * (unsnapped) point. */
function drawMeasureSnapMarker(ctx: CanvasRenderingContext2D, screenPoint: Point, zoom: number, kind: MeasureSnapKind): void {
  const color = MEASURE_SNAP_COLOR[kind];
  const r = Math.max(4, 5 * zoom);
  ctx.save();
  ctx.translate(screenPoint.x, screenPoint.y);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.5, 2 * zoom);
  if (kind === 'port') {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  } else if (kind === 'center') {
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.55, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'boundary') {
    ctx.rotate(Math.PI / 4);
    ctx.strokeRect(-r * 0.7, -r * 0.7, r * 1.4, r * 1.4);
  } else if (kind === 'grid') {
    ctx.beginPath();
    ctx.moveTo(-r, 0);
    ctx.lineTo(r, 0);
    ctx.moveTo(0, -r);
    ctx.lineTo(0, r);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.55, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/** Small floating multi-line label with a translucent rounded
 * background — shared by the measure tool's readout and the live
 * dock-gap HUD (both Falcon, 2026-09-14), a generalization of the
 * single-line style annotation labels already use elsewhere in this
 * file. Anchored by its bottom-center point so callers can place it
 * just above whatever it's annotating. */
function drawFloatingLabel(
  ctx: CanvasRenderingContext2D,
  screenX: number,
  screenY: number,
  lines: string[],
  accentColor: string,
): void {
  ctx.save();
  ctx.font = '11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const lineHeight = 14;
  const padX = 8;
  const padY = 6;
  const width = Math.max(...lines.map((l) => ctx.measureText(l).width)) + padX * 2;
  const height = lines.length * lineHeight + padY * 2 - 2;
  const boxX = screenX - width / 2;
  const boxY = screenY - height;
  const radius = 5;
  ctx.fillStyle = 'rgba(20, 22, 28, 0.85)';
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(boxX + radius, boxY);
  ctx.arcTo(boxX + width, boxY, boxX + width, boxY + height, radius);
  ctx.arcTo(boxX + width, boxY + height, boxX, boxY + height, radius);
  ctx.arcTo(boxX, boxY + height, boxX, boxY, radius);
  ctx.arcTo(boxX, boxY, boxX + width, boxY, radius);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#f4f4f5';
  lines.forEach((line, i) => {
    ctx.fillText(line, screenX, boxY + padY + (i + 1) * lineHeight - 3);
  });
  ctx.restore();
}

/** The full live measure-drag overlay: dashed line between the two
 * snapped ends, a shape/color-coded marker at each (drawMeasureSnapMarker),
 * and a small floating readout — world-unit distance, screen px,
 * dx/dy, angle, and which two snap kinds the ends landed on, exactly
 * the content confirmed via AskUserQuestion. Nothing here touches the
 * graph; this is pure display, called only while pointerMode ===
 * 'measure-draw'. */
function drawMeasureLine(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  viewport: Viewport,
  origin: MeasureSnap,
  current: MeasureSnap,
): void {
  const a = camera.worldToScreen(origin.point, viewport);
  const b = camera.worldToScreen(current.point, viewport);

  ctx.save();
  ctx.setLineDash([6, 4]);
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.9)';
  ctx.lineWidth = Math.max(1.5, 2 * camera.zoom);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.restore();

  drawMeasureSnapMarker(ctx, a, camera.zoom, origin.kind);
  drawMeasureSnapMarker(ctx, b, camera.zoom, current.kind);

  const dxWorld = current.point.x - origin.point.x;
  const dyWorld = current.point.y - origin.point.y;
  const distWorld = Math.hypot(dxWorld, dyWorld);
  const distPx = Math.hypot(b.x - a.x, b.y - a.y);
  const angleDeg = (Math.atan2(dyWorld, dxWorld) * 180) / Math.PI;

  const lines = [
    `${distWorld.toFixed(1)} units · ${Math.round(distPx)} px`,
    `dx ${dxWorld.toFixed(1)}  dy ${dyWorld.toFixed(1)}  ∠ ${angleDeg.toFixed(1)}°`,
    `${measureSnapLabel(origin.kind)} → ${measureSnapLabel(current.kind)}`,
  ];
  drawFloatingLabel(ctx, (a.x + b.x) / 2, Math.min(a.y, b.y) - 12, lines, 'rgba(245, 158, 11, 0.95)');
}

/** Live dock-gap readout (Falcon, 2026-09-14, alongside the measure
 * tool: "show it automatically during a drag near a dock candidate")
 * — a one-line floating label above the dragged node showing the real
 * body-to-body gap (floorLayout.ts's bodyGap) at its CURRENT
 * position, shown whenever that position is within dock-trigger range
 * of a compatible neighbor — the exact tool the docking-seam-
 * threshold decision needs to finalize the number by eye. */
function drawDockGapHud(ctx: CanvasRenderingContext2D, screenPoint: Point, gapWorld: number): void {
  drawFloatingLabel(ctx, screenPoint.x, screenPoint.y - 30, [`Dock gap: ${gapWorld.toFixed(1)} units`], 'rgba(46, 204, 113, 0.95)');
}
