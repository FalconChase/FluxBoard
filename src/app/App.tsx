import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { FloorLayout, NODE_RADIUS } from '../floor/floorLayout';
import { ConfirmDialog } from './ConfirmDialog';
import { FluxCanvas, type FluxCanvasHandle, type SketchStyle } from './FluxCanvas';
import { advancePlayback, sceneIndexAt } from './scenePlayback';
import { glideTowards } from './sceneDirector';
import { createAutosave } from './autosave';
import { createCommitScheduler } from './commitScheduler';
import { ProjectsHub, type HubTab } from './ProjectsHub';
import { findMap } from '../skin/maps';
import { nodeKindLabel } from '../skin/nodeSkin';
import { MAX_ORDER_BOOKS, nextCompany, MARKET_VERBS, PACE_VERBS, isPaceVerb, type MarketVerb, type PaceVerb } from '../core/market';
import { NameProjectDialog, SaveTemplateDialog } from './TemplateDialogs';
import { aspectLabel, cloneFromTemplate, detectStyle, saveTemplate, templateData, type Template, type TemplateCamera, type TemplateStyle } from './templates';
import { CursorStore, ViewStore } from './cursorStore';
import { createExportAudio, recordingEnd, type ExportAudio, type RecordingEnd } from './exportAudio';
import { SCENE_SOUND_VOLUME, SFX_SILENT, SfxLimiter, SfxTrack, isSceneSound, nodeSfx, sfxDurationSec, sfxSamples, transitionDurationSec, transitionSamples, type SceneSound } from '../skin/sfx';
import { newOffice, newWalkway, type Surface } from '../skin/crowd';
import type { Sector } from '../core/nodes/station';
import { piecesOf } from '../skin/commute';
import { snapPiece } from '../skin/building';
import { NODE_SOUND_UNDER_VOICE, VoiceActivity } from './voiceDuck';
import { playSfxAloud, playTransitionAloud } from './sfxPlayer';
import {
  DEFAULT_EXPORT_SETTINGS,
  startCanvasRecording,
  warmUpEncoder,
  videoFormatRatio,
  DEFAULT_VIDEO_FORMAT,
  type CanvasRecording,
  type ExportSettings,
  type VideoFormat,
} from './videoExport';
import { RecordingGuide } from './RecordingGuide';
import { GraphModel } from '../core/GraphModel';
import type { EdgeId, NodeId, NodeKind } from '../core/types';
import { shapeCenter, flipPoints, type Point } from '../floor/bezier';
import { SkinConfig } from '../skin/SkinConfig';
import { getPortCapacity, isDockCompatible, applicableOutputCap, relevantOutputEdges } from '../core/nodes/portCapacity';
import { isTrackableKind, progressWiringError } from '../core/nodes/progress';
import { collectorWiringError } from '../core/nodes/collector';
import { collectorDots } from '../skin/collectorDraw';
import { bindEdgeToPort, graphPortsOf, portsModeOf, type ProjectAxis } from '../core/nodes/progressSections';
import { FIRST_PORT_DOT } from './portDotsSync';
import { portDotsOf } from '../skin/sectionsCard';
import { isSideEdge, isSideLink } from '../core/nodes/margin';
import { isMoodOnlyTarget } from '../core/nodes/command';
import { freeCharacterSize, isMultiState } from '../skin/reactiveCharacter';
import type { EdgeStyle } from '../skin/pathSkin';
import { LeftPanel } from './LeftPanel';
import { Ribbon, type RibbonTab } from './Ribbon';
import { StatusBar } from './StatusBar';
import { PropertiesPanel } from './PropertiesPanel';
import { ObjectRegistryManager } from './ObjectRegistryManager';
import { collapseSelection, type Selection } from './selection';
import {
  normalizeCameraScenes,
  sceneMode,
  cameraSceneTimings,
  DEFAULT_CAMERA_SCENE_TRANSITION_KIND,
  DEFAULT_CAMERA_SCENE_TRANSITION_SPEED,
  DEFAULT_CAMERA_SCENE_DELAY_MS,
  CAMERA_SCENE_TRANSITION_DURATIONS_MS,
  type CameraScene, transitionTimes } from './cameraScenes';
import { SketchLayer, getSketchReshapePoints, applySketchReshapePoints, type Sketch, type SketchAttachment, type SketchSegment } from './sketchLayer';
import { AnnotationLayer, type AnnotationIconKind } from './annotationLayer';
import { OverlayClock } from './overlayClock';
import { setVirtualNow, takeClock } from './timeSource';
import { chooseSaveTarget, describeDrawProfile, formatDuration, describeTimings, frameCount, runOfflineExport } from './offlineExport';
import { CueFields } from './CueFields';
import { ANNOTATION_KEY, actionsFor, cueGroup, isOneShot } from '../core/cues';
import { characterShape } from '../skin/people';
import { pruneLayout, withAction, withEdge, withElement, withoutEdge, withoutElement, type ElementOverride, type SceneLayout } from '../core/sceneLayout';
import { SceneElementFields, SceneLayoutSection } from './SceneLayoutFields';
import { defaultFrame } from '../skin/mediaFrameSkin';
import { buildReveal, hiddenAtStart } from '../core/reveal';
import { RevealPreviewContext } from './RevealFields';
import { CUE_HOLD_SEC, CueRunner, cueSeekPlan, cueTargets, cueTickAt, cuesEndSec, normalizeCues, roundCueSec, scheduleCues, sortCues, type TimelineCue } from './timelineCues';
import { newTextTiming } from './textTiming';
import { DEFAULT_CALLOUT, DEFAULT_CALLOUT_SEC, DEFAULT_MEDIA_FADE_SEC, loadMediaDefaults, mediaDurationFor, newOverlayTiming, saveMediaDefaults, type MediaDefaults } from './overlayEffects';
import { importFramePicture, mediaStore, pickMediaFile } from './mediaStore';
import { timelineContentEndSec } from './textTimeline';
import { GuideAudio, pickAudioFiles } from './guideAudio';
import { TimelinePanel, DEFAULT_TIMELINE_PANEL_HEIGHT } from './TimelinePanel';
import { CustomIconLibrary, type CustomIconDef } from '../skin/customIconLibrary';
import { ObjectRegistry } from '../skin/ObjectRegistry';
import { GroupRegistry } from '../skin/GroupRegistry';
import { theme, type CanvasBackground } from './theme';
import {
  clearAllStores,
  deleteProjectFile,
  loadCustomIconLibraryFile,
  loadLegacySave,
  loadManifest,
  loadProjectFile,
  exportProjectToFile,
  importProjectFromFile,
  parseFbdText,
  makeBlankProjectData,
  migrateSensorGateToCommand,
  newProjectId,
  populateState,
  saveCustomIconLibraryFile,
  saveManifest,
  saveProjectFile,
  serializeState,
  syncEdgePortsToAnchors,
  type CanvasSettings,
  type SavedFile,
  type ProjectMeta,
  type ProjectsManifest,
} from './persistence';

/**
 * Milestone 4 demo graph (design doc §9 step 4): source -> distributor
 * -> {buffer -> sink, sink} — small enough to read at a glance, but
 * enough kinds and edges to show every skin-layer piece at once:
 *
 *  - all 6 octagon node kinds except sorter/mixer (source, sink x2,
 *    distributor, buffer) with their icons and live counter badges
 *  - all 3 edge styles (conveyor, glassTube, transparent)
 *  - all 3 item orientation modes (parallel, circling, static)
 */
function buildDemoGraph(): GraphModel {
  const graph = new GraphModel();
  graph.addNode({ id: 'src', kind: 'source', config: { cooldown: 1.1, itemType: 'widget' } });
  graph.addNode({ id: 'dist', kind: 'distributor', config: { mode: 'roundRobin' } });
  graph.addNode({ id: 'buf', kind: 'buffer', config: { capacity: 4 } });
  graph.addNode({ id: 'snk1', kind: 'sink', config: {} });
  graph.addNode({ id: 'snk2', kind: 'sink', config: {} });

  graph.addEdge({
    id: 'e-src-dist',
    source: 'src',
    target: 'dist',
    sourcePort: 0,
    targetPort: 0,
    flowRate: 0.22,
    active: true,
  });
  graph.addEdge({
    id: 'e-dist-buf',
    source: 'dist',
    target: 'buf',
    sourcePort: 0,
    targetPort: 0,
    flowRate: 0.16,
    active: true,
  });
  graph.addEdge({
    id: 'e-dist-snk2',
    source: 'dist',
    target: 'snk2',
    sourcePort: 1,
    targetPort: 0,
    flowRate: 0.16,
    active: true,
  });
  graph.addEdge({
    id: 'e-buf-snk1',
    source: 'buf',
    target: 'snk1',
    sourcePort: 0,
    targetPort: 0,
    flowRate: 0.24,
    active: true,
  });
  return graph;
}

function buildDemoFloorLayout(): FloorLayout {
  const layout = new FloorLayout();
  layout.setNodePosition('src', { x: -420, y: -60 });
  layout.setNodePosition('dist', { x: -160, y: -60 });
  layout.setNodePosition('buf', { x: 100, y: -180 });
  layout.setNodePosition('snk1', { x: 380, y: -180 });
  layout.setNodePosition('snk2', { x: 60, y: 100 });

  layout.setEdgeCurve('e-src-dist', 'src', 'dist', 0.2);
  layout.setEdgeCurve('e-dist-buf', 'dist', 'buf', 0.2);
  layout.setEdgeCurve('e-dist-snk2', 'dist', 'snk2', 0.25);
  layout.setEdgeCurve('e-buf-snk1', 'buf', 'snk1', 0.2);
  for (const id of ['e-src-dist', 'e-dist-buf', 'e-dist-snk2', 'e-buf-snk1']) layout.setEdgeRouteKind(id, 'pcb');
  return layout;
}

function buildDemoSkinConfig(): SkinConfig {
  const skin = new SkinConfig();
  // Conveyor, riding the belt facing the direction of travel.
  skin.setEdgeSkin('e-src-dist', {
    style: 'conveyor',
    color: '#3d7fff',
    strokeWidth: 12,
    itemOrientation: 'parallel',
  });
  // Glass tube, items spinning freely inside it.
  skin.setEdgeSkin('e-dist-buf', {
    style: 'glassTube',
    color: '#17b3a3',
    strokeWidth: 16,
    itemOrientation: 'circling',
    spinSpeed: 3.2,
  });
  // Transparent (the base state — no skin), items held at a fixed
  // facing so the bare movement layer is easy to see on its own.
  skin.setEdgeSkin('e-dist-snk2', {
    style: 'transparent',
    itemOrientation: 'static',
  });
  // A second conveyor in a different color, to show the style isn't
  // one-size-fits-all.
  skin.setEdgeSkin('e-buf-snk1', {
    style: 'conveyor',
    color: '#f2a93c',
    strokeWidth: 12,
    itemOrientation: 'parallel',
  });
  return skin;
}

/** Sensible starting config per kind when a new node is placed from
 * the palette — the same defaults each node handler itself falls back
 * to when a field is missing (design doc §4.2), so a freshly-placed
 * node behaves identically to one whose config the panel hasn't been
 * touched for yet. */
function defaultConfigFor(kind: NodeKind): Record<string, unknown> {
  switch (kind) {
    case 'source':
      // Falcon, 2026-09-09 ("on source node's properties i want it off
      // by default meaning its not spawning any item unless toggled on
      // ... only new source nodes going forward"): only a FRESHLY
      // placed source gets `active: false` written explicitly here —
      // an old source already sitting in a saved project has no
      // `active` field at all, and SimEngine treats that as "active"
      // (see sourceActivationGate's own doc comment), so nothing about
      // an existing project changes from this.
      return { cooldown: 2, itemType: 'widget', active: false };
    case 'distributor':
      return { mode: 'roundRobin' };
    case 'merger':
      return {};
    case 'sorter':
      return { rules: [], defaultPort: 0, unmatchedPolicy: 'hold' };
    case 'mixer':
      // 2026-09-10 ("the ports are named according to compass"): no
      // more outputPort default — mixer.ts takes its one real output
      // edge directly now (see its own doc comment), never a config
      // number that could drift from wherever the edge's anchor
      // actually is.
      return { recipe: {}, outputType: 'item' };
    case 'buffer':
      return { capacity: 3, overflowPolicy: 'block' };
    case 'sink':
      return {};
    // Trigger system (design doc §4.8, 2026-09-09): Gate has nothing
    // to pre-fill -- it opens purely from a connected Sensor's signal,
    // never its own config. Sensor's defaults intentionally evaluate
    // to an always-true condition (0 >= 0) so a freshly-placed Sensor
    // immediately drives whatever it's wired to, rather than silently
    // doing nothing until someone finds the right fields to fill in.
    case 'gate':
      return {};
    case 'sensor':
      return { comparator: 'gte', threshold: 0 };
    // Counter (2026-09-10): nothing to pre-fill either -- it always
    // counts every arrival, no config decides that; `resetSeq` starts
    // implicitly at 0 the same way it's read everywhere else (counter.ts).
    case 'counter':
      return {};
    // Command (2026-09-10 follow-up; upgraded 2026-09-11 with real
    // verb/duration config): nothing pre-filled here either -- verb
    // defaults per-target-kind (defaultVerbForTargetKind) and duration
    // defaults to 'latch', both computed on read in command.ts itself,
    // the same "handler already falls back, nothing to pre-fill"
    // convention every other kind on this list already follows.
    case 'command':
      return {};
    // Time (2026-09-11, Command/Counter/Time extension): a 10-second
    // countdown by default -- long enough to actually watch tick down
    // before immediately hitting 0, short enough not to need a long
    // wait to see it work.
    case 'time':
      return { mode: 'countdown', duration: 10 };
    // Transform (2026-09-10 follow-up, "now i want to introduce the
    // transform node"): identity conversion by default (in === out,
    // both 'widget' -- same default item type Source itself starts
    // with) so a freshly placed Transform does nothing surprising
    // until its Properties panel is actually edited.
    case 'transform':
      return { inputType: 'widget', outputType: 'widget' };
    // Operation (build prompt "Operation Node," 2026-09-17):
    // subtract is the default per the build prompt's own worked
    // example (inflow - outflow = net); General Number display until
    // explicitly switched to Currency, and a US-dollar symbol
    // pre-filled as the project-wide default currency (build
    // prompt: "project's default currency symbol/locale" -- there's
    // no project-wide currency setting yet, so this is the per-node
    // starting point, editable in the panel).
    case 'operation':
      return { operation: 'subtract', format: 'number', currencySymbol: '$' };
    // Salary (Economics, 2026-10-24): monthly, P1,000 per payday,
    // first payday right away; 1 in-app day = 1 tick (30 ticks/month).
    case 'salary':
      return { periodPreset: 'monthly', amount: 1000, itemType: 'money', firstPaydayNow: true, currencyLabel: 'dollar' };
    // Allocator (Economics, 2026-10-24): every output weighs 1 until set.
    case 'allocator':
      return { weights: {} };
    // Account (Economics, 2026-10-24): no starting balance, no
    // schedules until set per output port.
    case 'account':
      return { schedules: {}, itemType: 'money', payoutOrder: 'inOrder', currencyLabel: 'dollar' };
    // Deductive (Economics, 2026-10-24): no amounts yet -- every
    // output is overflow until amounts are set.
    case 'deductive':
      return { amounts: {} };
    // Price (Economics, 2026-10-24): no prices until set per item type.
    case 'price':
      return { inputType: 'goods', price: 0, currencyLabel: 'dollar' };
    // Yield (Economics, 2026-10-24): 6% per annum effective, interest
    // compounds unless an output wire takes it.
    case 'yield':
      return { rateInput: 'annual', rate: 6, itemType: 'money', withdrawMode: 'amount', withdrawAmount: 1000, withdrawPercent: 50, currencyLabel: 'dollar' };
    // Debt (Economics, 2026-10-28): P10,000 at 12% per annum over 12
    // months until set; nothing is lent until Send loan is pressed.
    case 'debt':
      return { rateInput: 'annual', rate: 12, termMonths: 12, loanAmount: 10000, itemType: 'money', currencyLabel: 'dollar' };
    // Amounts and trade style come from the role until edited.
    case 'agent':
      return { role: 'retail', mode: 'manual' };
    // The simulator starts off: the chart only moves with real orders.
    case 'orderbook':
      return { symbol: 'ACME', startPrice: 100, candleTicks: 4, simulator: false, chartStyle: 'candles', showDepth: true, cardView: 'both', ladderStyle: 'blocks', ladderLayout: 'vertical', cardSide: 'above', currencyLabel: 'dollar' };
    case 'station':
      return { sector: 'commercial' };
    case 'collector':
      return { alwaysGlow: false };
    case 'tank':
      return { tankMode: 'liquid', capacity: 100, initialLevel: 0, fillColor: '#10b981', showRuler: true, unitLabel: 'mL' };
    case 'fx':
      return { mode: 'set', base: 'dollar', quote: 'yen', rate: 150, stepPct: 1, reserves: 1000, breakJumpPct: 20, cardSide: 'above', cardWidth: 380, cardHeight: 260 };
    // 'auto' takes the symbol from whatever is tracked.
    case 'progress':
      return { title: 'Account Record', chartStyle: 'passbook', windowDays: 60, currencyLabel: 'dollar', goalEnabled: false, goalAmount: 50000, cardSide: 'above', cardWidth: 400, cardHeight: 320 };
    default:
      return {};
  }
}

/** A Command wired in only to set a character's mood takes no input slot. */
const isMoodWire = (source: NodeKind, target: NodeKind): boolean => source === 'command' && isMoodOnlyTarget(target);

const inputSlotsTaken = (graph: GraphModel, id: NodeId): number =>
  // A Progress Graph with numbered ports is limited by its port count
  // (progressWiringError), not by the three slots of the original graph.
  portsModeOf(graph.getNode(id)?.config ?? {}) && graph.getNode(id)?.kind === 'progress'
    ? 0
    : graph.inputEdges(id).filter((e) => !isMoodWire(graph.getNode(e.source)?.kind ?? 'sink', graph.getNode(id)!.kind)).length;

/** Market wiring: Agents only talk to an Order Book, which only listens. A
 * message when the pair can't be connected. */
function marketWiringError(source: NodeKind, target: NodeKind): string | undefined {
  if (source === 'orderbook') return 'An Order Book has no outputs — wire Agents, a Trading Desk or a Command into it.';
  if (source === 'desk' && target !== 'orderbook') return 'A Trading Desk passes orders on to an Order Book only.';
  if (source === 'agent' && target !== 'orderbook' && target !== 'desk' && target !== 'debt') return 'A Market Agent sends orders to an Order Book or Trading Desk, or repayments to a Debt.';
  if (target === 'desk' && source !== 'agent') return 'Only Market Agents plug into a Trading Desk.';
  if (target === 'orderbook' && source !== 'agent' && source !== 'desk' && source !== 'command') return 'An Order Book only takes Market Agents or a Trading Desk. For a sudden shock, add an Agent with a Shock role.';
  if (isMoodOnlyTarget(source) && target === 'command') return 'Draw this wire from the Command to the node: there it sets the mood of its character.';
  if (source === 'sensor' && (target === 'orderbook' || target === 'agent')) return "A Sensor can't drive the market directly — wire it through a Command node.";
  return undefined;
}

/** Copper-path wiring rule (design doc §5.5, 2026-09-09 follow-up):
 * "the ports of sensor node only [are] compatible with copper wire
 * path ... the gate node is [also] compatible [to] receive or connect
 * copper path to its node." Direction never mattered originally
 * (Falcon: "it wont matter if it out ward or in ward") for the plain
 * compatibility check below -- both endpoints just need to be one of
 * these kinds. Extended §5.7 (2026-09-09 follow-up, "copper wire
 * SHOULD now [be] compatible with silo node") to include buffer/Silo,
 * so a Sensor can watch a Silo's queue length over a real copper wire,
 * not just the "Watch node" dropdown -- see sensor.ts's
 * watchedNodeIds/evaluateSignals for what that connection now DOES.
 * Direction now carries meaning for a Sensor edge specifically (design
 * doc §5.7: "ingoing means the node source to watch ... outgoing ...
 * will be for command") but that's read from the edge's source/target
 * at eval time, not enforced as a wiring restriction here -- this
 * function only ever answers "are these two kinds allowed to touch at
 * all." Every other kind is explicitly left for a later discussion, so
 * this stays a closed, easy-to-extend list rather than an inferred
 * rule.
 *
 * Extended 2026-09-10 (Counter node, same session): 'counter' -- a
 * Sensor can watch a Counter's `count` exactly the way it already
 * watches a Buffer's `queue.length` (sensor.ts's readMetric).
 *
 * Revised again the same session for the Command node (Falcon: "sensor
 * node only senses and triggers signal[,] the command node is the one
 * has command on it ... it is compatible only with wire and dockable
 * to source node and sensor node"): 'source' DROPPED back out of this
 * list -- a Sensor briefly commanded a Source directly earlier in this
 * same session, but Falcon's correction was that a Sensor should never
 * touch a Source at all, only ever a Command (below); a Sensor<->Source
 * wire attempt now correctly falls through to the generic "not copper
 * compatible" rejection below rather than needing its own carve-out.
 * 'command' ADDED -- a Command's ports are copper-path-only exactly
 * like Sensor's own (command.ts has no onItemArrival either), and it's
 * the only kind now allowed to actually target a Source -- see
 * isCommandOnlyTarget below.
 *
 * Extended 2026-09-11 (Command/Counter/Time extension): 'time' ADDED —
 * a Sensor can watch a Time node's live clock reading (`state.value`,
 * sensor.ts's new 'timeValue' metric) the same way it already watches
 * a Buffer's queue or a Counter's count. 'gate' STAYS in this list
 * even though a Sensor may no longer target a Gate directly any more
 * (see isCommandOnlyTarget below, and gate.ts's own breaking-change
 * doc comment) — Gate<->Command wiring still needs to pass this check
 * too (Command's own ports are copper-path-only, same as Sensor's), so
 * narrowing this list would incorrectly block that legitimate pairing.
 *
 * Extended again 2026-09-11, same-session follow-up: 'source' ADDED
 * BACK — but this is NOT a reversal of the "Sensor should never
 * command a Source" correction two paragraphs up. That correction was
 * about ACTUATION (a Sensor driving Source's activate/deactivate the
 * way it once drove a Gate directly) — Command is still, and only
 * ever, the one thing that can actually change what a Source does
 * (isCommandOnlyTarget below). This re-addition is about WATCHING
 * instead: a Sensor may now read a Source's own live `spawnedCount`
 * (sensor.ts's new 'spawnedCount' metric) purely to react elsewhere,
 * the same passive "watched" relationship it already has with Buffer/
 * Counter/Time — see portCapacity.ts's `maxWireOutputs` doc comment
 * and isDockCompatible's source<->sensor pair for the fuller story
 * (Falcon: "2 wire port and 1 output port for the source... command
 * and sensor is a wire compatible nodes", confirmed via
 * AskUserQuestion). isCommandOnlyTarget's direction check (below)
 * still makes sure only Source→Sensor (Source watched, never
 * commanded by the Sensor) actually succeeds. */
function isCopperCompatible(kind: NodeKind): boolean {
  return (
    kind === 'sensor' ||
    kind === 'gate' ||
    kind === 'buffer' ||
    kind === 'counter' ||
    kind === 'command' ||
    kind === 'time' ||
    kind === 'source' ||
    // Operation (build prompt "Operation Node," 2026-09-17) -- so a
    // Sensor may watch an Operation node's live result the same
    // passive way it already watches a Buffer/Counter/Time/Source.
    kind === 'operation'
  );
}

/** Operation's own connectivity rule (build prompt "Operation Node,"
 * 2026-09-17), the same "protects THIS kind's own ports from the
 * other direction" shape as isCommandCompatible above: whichever
 * endpoint is an Operation node, the OTHER endpoint must be one of
 * these kinds -- a Counter, a Buffer/Silo, a Source, a Time node, or
 * another Operation node (chaining, build prompt Acceptance Criteria
 * 6: "Operation Node output can be wired as an input into a second
 * Operation Node"), or a Sensor watching this Operation's own result
 * (already covered by isCopperCompatible above, listed again here so
 * a Sensor<->Operation pair reads the same clear rejection message
 * from whichever check happens to run first). Every Operation<->kind
 * edge is a copper/signal wire, never a real item edge -- Operation
 * has no onItemArrival at all (operation.ts), same conservation
 * rationale as Sensor/Command/Time's own fully-copper ports. */
function isOperationCompatible(kind: NodeKind): boolean {
  return (
    kind === 'counter' ||
    kind === 'buffer' ||
    kind === 'source' ||
    kind === 'time' ||
    kind === 'operation' ||
    kind === 'sensor'
  );
}

/** Command-only actuation targets (2026-09-10 — Falcon: "i want to add
 * additional feature to source node like it will deactivate by using
 * sensor nodes condition", revised same session: "sensor node only
 * senses and triggers signal[,] the command node is the one has
 * command on it"; generalized 2026-09-11 for the Command/Counter/Time
 * extension's role split — "Command is the ONLY actuator... nothing
 * else applies an effect to another node").
 *
 * NARROWED 2026-09-14 (bug fix — Falcon, docking a Source to both a
 * Command and a Sensor, then finding he could no longer wire an
 * ordinary real product path from Source to a Counter: "a counter only
 * accepts an incoming connection from a Command node"): this used to
 * include 'gate' and 'counter' too, on the theory that it protects
 * "each of these kinds' ONE signal-only input slot" — but the check
 * itself never actually distinguished WHICH of a Gate/Counter's two
 * input slots a new edge was headed for, so it blocked BOTH — including
 * their genuine real-item physical input (a Gate forwards a real
 * arrival, gate.ts; a Counter tallies one, counter.ts — neither is a
 * signal-only kind the way Source/Time are). Narrowed to just 'source'
 * and 'time', the two kinds whose onItemArrival truly doesn't exist at
 * all (portCapacity.ts) — every incoming edge on THOSE can only ever be
 * a signal, so blocking every non-Command sender is still correct
 * there, unchanged. Gate/Counter's own "a Sensor may never drive it
 * directly, only through a Command" rule (the actual breaking change
 * from 2026-09-09/11 this function was protecting) now lives in
 * `sensorMustRouteThroughCommand` below instead — a real item edge
 * from any ordinary upstream node is exactly the case this narrowing
 * re-opens, and it's the case Falcon actually needed.
 *
 * One-directional on purpose: every one of these kinds may still freely
 * SOURCE an edge to anything its normal output cap already allows --
 * this only restricts what may TARGET it. Checked as its own rule at
 * every edge/sketch-convert call site rather than folded into that
 * site's `touchesSensor` check, since this one is asymmetric where that
 * one is symmetric (and doesn't require a Sensor be involved at all --
 * Command -> Source/Time never touches a Sensor directly). */
function isCommandOnlyTarget(targetKind: NodeKind): boolean {
  return targetKind === 'source' || targetKind === 'time';
}

/** Gate/Counter's narrower sibling rule to `isCommandOnlyTarget` above
 * (split out 2026-09-14 in the same bug fix): unlike Source/Time, a
 * Gate or Counter DOES have a real physical input meant for an ordinary
 * upstream node (gate.ts forwards a real arrival while open; counter.ts
 * tallies one) — so it can't be Command-only across the board. What
 * must still hold, though, is the actual 2026-09-09/11 breaking change
 * this was guarding: a Sensor may never drive a Gate or Counter
 * directly any more, only through a Command (gate.ts's own
 * breaking-change doc comment; persistence.ts's
 * migrateSensorGateToCommand splices any old live Sensor->Gate wire at
 * load time for exactly this reason). So this only blocks a SENSOR
 * specifically -- every other kind (Source, Buffer, Distributor,
 * Command, ...) may still wire a real item straight into a Gate/
 * Counter's physical input, same as any other ordinary node pair,
 * subject only to the usual maxInputs cap further down. */
function sensorMustRouteThroughCommand(targetKind: NodeKind): boolean {
  return targetKind === 'gate' || targetKind === 'counter';
}

/** Command's own connectivity rule (2026-09-10, same-day follow-up —
 * generalizing the original "wire/dockable only to Source and Sensor"
 * restriction to also cover the new Command<->Counter reset pairing,
 * Falcon: "i want it to count only role and can manually be resetable
 * or by a command when docked with command"; extended 2026-09-11 for
 * Gate and Time — "full dock support" confirmed via AskUserQuestion,
 * mirroring Buffer's existing dock precedent): whichever of the two
 * endpoints is a Command node, the OTHER endpoint must be one of
 * exactly these 5 kinds. This is a separate, source-agnostic
 * complement to `isCommandOnlyTarget` above (which protects each
 * target's own single signal-only input port from any non-Command
 * sender) -- this one protects COMMAND's own two ports instead, from
 * the other direction, and closes a gap the original Command build
 * actually left open: before this, a Command -> Sink (or ->
 * Distributor, anything not one of these 5) edge was never actually
 * rejected -- `touchesSensor` only fires for a literal Sensor endpoint,
 * and `isCommandOnlyTarget` only fires for a literal target kind match,
 * so neither check ever looked at Command's OWN allowed-partner list.
 * Not folded into `isCopperCompatible` because that list is Sensor's
 * own (and deliberately excludes 'source' -- see that function's own
 * doc comment), so it can't answer "is this a valid Command partner"
 * on its own either. */
function isCommandCompatible(kind: NodeKind): boolean {
  return isMoodOnlyTarget(kind) || kind === 'sensor' || kind === 'source' || kind === 'counter' || kind === 'gate' || kind === 'time' || kind === 'orderbook' || kind === 'agent';
}

/** Docking (design doc §5.6, 2026-09-09 — "attaching the node without
 * needing to add a path in between ... it will act and behave like a
 * single unit"): the flowRate a dock edge is created with. Falcon's
 * chosen mechanism (over a deeper "merged single node" alternative)
 * was "auto hidden instant edge ... reuses all existing machinery" —
 * SimEngine's `advanceItems` advances `progress` by `flowRate * dt`
 * with NO dependence on the edge's actual curve length, so an
 * intentionally huge flowRate is the entire implementation: an item
 * crosses the remaining 0→1 progress in a single advancement step no
 * matter how short `dt` gets. SimEngine's own tick ordering
 * (advanceItems runs BEFORE deliverArrivals) means "instant" concretely
 * means "delivered on the very next tick," not the same tick it was
 * forwarded on — an unavoidable one-tick floor shared by every edge,
 * dock or not — but a huge flowRate guarantees it never needs a
 * SECOND tick beyond that one to actually finish crossing, unlike an
 * ordinary low-flowRate edge. Zero changes to SimEngine itself. */
const DOCK_FLOW_RATE = 1000;

/** After a load, later placements must not collide with an id
 * already used in the save file — nextIdRef is one shared counter
 * for nodes/edges/sketches (`user-node-N` / `user-edge-N` /
 * `sketch-N`), so this scans every loaded id and fast-forwards the
 * counter past whatever's highest already in use. */
function advanceNextIdPast(ref: { current: number }, ids: string[]): void {
  const pattern = /-(\d+)$/;
  for (const id of ids) {
    const match = pattern.exec(id);
    if (!match) continue;
    const n = Number(match[1]);
    if (n >= ref.current) ref.current = n + 1;
  }
}

const UNDO_HISTORY_LIMIT = 100;
/** Quiet time after an edit-ending input before the undo check runs. */
const UNDO_QUIET_MS = 400;
const AUTOSAVE_POLL_MS = 1000;
/** Gap between the recorder starting and t = 0 of picture and sound. */
const RECORD_LEAD_MS = 200;
const EXPORT_INFO_POLL_MS = 500;

/** One undo step: the saved content, plus the scenes' layouts. */
type UndoSnapshot = SavedFile & { sceneLayouts?: Record<string, SceneLayout> };

export function App() {
  const graph = useMemo(() => buildDemoGraph(), []);
  const floorLayout = useMemo(() => buildDemoFloorLayout(), []);
  floorLayout.isChamber = (id) => graph.getNode(id)?.kind === 'station';
  // A graph with numbered ports has a wiring dot per port, past the eight.
  floorLayout.extraAnchors = (id, center) => {
    const node = graph.getNode(id);
    if (node?.kind === 'collector') return { points: collectorDots(center), open: true, only: true, nearest: true };
    const dots = node && portDotsOf(node, center);
    return dots && { points: dots.points, open: dots.open };
  };
  // 2026-09-10 ("the ports are named according to compass"): the demo
  // graph's edges above are hand-authored with the same pre-migration
  // sourcePort/targetPort (0/1 picked by hand, not by anchor) every
  // OTHER stale edge needed this same reconciliation for — see
  // syncEdgePortsToAnchors's own doc comment. Runs once, same "stable
  // singleton, mutated directly" convention as every store here.
  useMemo(() => syncEdgePortsToAnchors(graph, floorLayout), [graph, floorLayout]);
  const skinConfig = useMemo(() => buildDemoSkinConfig(), []);
  // 2026-09-11 (Command role-split finalization): same one-time
  // reconciliation as syncEdgePortsToAnchors above, for the demo
  // graph's own edges — a no-op today (the demo graph has no Sensor/
  // Gate nodes at all), kept for safety/consistency with populateState
  // so the demo graph is never a special case that skips this pass.
  useMemo(() => migrateSensorGateToCommand(graph, floorLayout, skinConfig), [graph, floorLayout, skinConfig]);
  const sketchLayer = useMemo(() => new SketchLayer(), []);
  // Canvas annotations (INSERT tab, 2026-09-09) — same "stable
  // singleton, mutated directly, single source of truth" convention
  // as every other store here.
  const annotationLayer = useMemo(() => new AnnotationLayer(), []);
  // Falcon, 2026-09-16 ("the text like overlays with timeframe"): the
  // independent clock gating annotation Start/End timeframes -- same
  // "stable singleton, mutated directly" convention as the store
  // above, deliberately separate from Camera Scenes/RUN/HOLD.
  const overlayClock = useMemo(() => new OverlayClock(), []);
  const guideAudio = useMemo(() => new GuideAudio(), []);
  // Falcon, 2026-09-09 ("can i make my own custom icon library...
  // became preloded on the app?"): a SHARED, app-wide store -- unlike
  // every other store here, deliberately not threaded through
  // serializeState/clearAllStores/populateState (see
  // customIconLibrary.ts), loaded once below regardless of which
  // project is active.
  const customIconLibrary = useMemo(() => new CustomIconLibrary(), []);
  // OBJECTS registry (FBP011, 2026-09-05) — same "stable singleton,
  // mutated directly, single source of truth" convention as the four
  // stores above (design doc §4.6).
  const objectRegistry = useMemo(() => new ObjectRegistry(), []);
  // FBP016 (2026-09-06): local groups -- same "mutated directly,
  // single source of truth" instance pattern as every other store here.
  const groupRegistry = useMemo(() => new GroupRegistry(), []);

  // Milestone 5 (minimal-chrome scope, FBP008 resolved): selection +
  // node placement + body-to-body wiring. graph/floorLayout/skinConfig
  // are mutated directly (they're the single source of truth, design
  // doc §4.6) — the canvas picks up any change on its next animation
  // frame with no extra plumbing; only selection/placement state needs
  // to be real React state, since the ribbon/properties panel need to
  // re-render on those.
  const [selection, setSelection] = useState<Selection | null>(null);
  // Camera Scenes (2026-09-15, second pass): which scene is selected
  // for editing in PropertiesPanel -- a separate piece of state from
  // `selection` above rather than a new `Selection` variant, since
  // that union is specifically "what's selected ON THE CANVAS"
  // (selection.ts's own doc comment) and a scene never arises from a
  // canvas click/marquee. `updateSelection` below is the ONE place
  // `selection` should be set from here on (every pre-existing
  // setSelection call site in this file was renamed to it) so that
  // selecting anything on the canvas always clears a lingering scene
  // selection -- the two are mutually exclusive, and PropertiesPanel
  // trusts that instead of re-checking both on every branch.
  const [selectedCameraSceneId, setSelectedCameraSceneId] = useState<string | null>(null);
  /** Timeline cues: setting changes at points in time (timelineCues.ts). */
  const [cues, setCues] = useState<TimelineCue[]>([]);
  const cuesRef = useRef(cues);
  cuesRef.current = cues;
  const [selectedCueId, setSelectedCueId] = useState<string | null>(null);
  const cueRunner = useMemo(() => new CueRunner(), []);
  /** True during a take, when the sim fires the cues on its own ticks. */
  const simFiresCuesRef = useRef(false);
  /** Applies whatever cues the timeline clock has reached. */
  function runCues(sec = overlayClock.getElapsedSec()): void {
    if (simFiresCuesRef.current) return;
    const ops = cueRunner.advance(cuesRef.current, sec, overlayClock.getSeek());
    if (ops.length > 0) fluxCanvasRef.current?.applyCueOps(ops);
  }
  const runCuesRef = useRef(runCues);
  runCuesRef.current = runCues;

  /** Set when going to a point on the Timeline held a running simulation. */
  const heldBySeekRef = useRef(false);
  /** A board with cues follows the playhead: its sim is put where a take
   * would have it at that time, and held there while the Timeline is paused. */
  function restoreSimAt(sec = overlayClock.getElapsedSec()): void {
    if (cuesRef.current.length === 0 || simFiresCuesRef.current || recordingBusyRef.current) return;
    fluxCanvasRef.current?.seekSim(cueSeekPlan(cuesRef.current, sec, tickIntervalMsRef.current));
    cueRunner.caughtUp(sec, overlayClock.getSeek().version);
    if (!overlayClock.isPlaying() && fluxCanvasRef.current?.holdSim()) heldBySeekRef.current = true;
  }

  /** Hands the cues back to the Timeline once a take is over. */
  function endCueTake(): void {
    if (!simFiresCuesRef.current) return;
    simFiresCuesRef.current = false;
    fluxCanvasRef.current?.setCueSchedule([]);
    cueRunner.caughtUp(overlayClock.getElapsedSec(), overlayClock.getSeek().version);
  }

  /** Another project: its cues, and nothing remembered of the last one's. */
  function loadCues(saved: unknown): void {
    setCues(normalizeCues(saved));
    setSelectedCueId(null);
    cueRunner.forget(overlayClock.getSeek().version);
  }

  const listCueTargets = () => cueTargets({ graph, skinConfig, annotationLayer, customIconLibrary });

  function selectCue(id: string): void {
    updateSelection(null);
    setSelectedCueId(id);
  }

  function addCueAtPlayhead(): void {
    const targets = listCueTargets();
    const picked = selection?.type === 'node' ? selection.id : selection?.type === 'annotation' ? `a:${selection.id}` : selection?.type === 'edge' ? `e:${selection.id}` : undefined;
    const target = targets.find((t) => t.key === picked) ?? targets.find((t) => t.kinds.includes('orderbook')) ?? targets[0];
    if (!target) {
      flashMessage('Nothing for a cue to act on yet — add an Order Book, Agent, Account or character');
      return;
    }
    const id = `cue-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4).toString(36)}`;
    const cue: TimelineCue = { id, atSec: roundCueSec(overlayClock.getElapsedSec()), target: target.key, action: target.hidden ? 'do:reveal' : actionsFor(target.kinds)[0]!.id, ...(target.rate === undefined ? {} : { value: target.rate }) };
    setCues((prev) => sortCues([...prev, cue]));
    cueRunner.forget(overlayClock.getSeek().version);
    selectCue(id);
  }

  /** Changes a cue, or removes it (`patch` null). What it had overridden is
   * let go; the cues are worked out again from the playhead. */
  function changeCue(id: string, patch: Partial<TimelineCue> | null): void {
    const old = cuesRef.current.find((c) => c.id === id);
    if (!old) return;
    const moves = patch === null || (patch.target ?? old.target) !== old.target || (patch.action ?? old.action) !== old.action;
    const group = cueGroup(old.action);
    if (moves && !isOneShot(group)) fluxCanvasRef.current?.applyCueOps([{ type: 'release', key: old.target, group }]);
    setCues((prev) => sortCues(patch === null ? prev.filter((c) => c.id !== id) : prev.map((c) => (c.id === id ? { ...c, ...patch, atSec: roundCueSec(patch.atSec ?? c.atSec) } : c))));
    cueRunner.forget(overlayClock.getSeek().version);
    if (patch === null) setSelectedCueId(null);
  }

  /** The audio clip picked on the Timeline, if any. */
  const [selectedAudioClipId, setSelectedAudioClipId] = useState<string | null>(null);

  function selectAudioClip(id: string): void {
    updateSelection(null);
    setSelectedAudioClipId(id);
  }

  /** A one-press audio edit is its own Undo step. */
  function editAudio(change: () => void): void {
    undoScheduler.flush();
    change();
    commitUndoRef.current();
  }

  function splitAudioClip(id: string): void {
    if (!guideAudio.getClip(id)) return;
    editAudio(() => {
      if (guideAudio.splitClip(id, overlayClock.getElapsedSec()) === null) flashMessage('Put the playhead inside the selected audio clip to split it');
    });
  }

  function deleteAudioClip(id: string): void {
    editAudio(() => guideAudio.removeClip(id));
    setSelectedAudioClipId((current) => (current === id ? null : current));
  }

  /** S splits and Delete / Backspace removes the selected audio clip. Kept in
   * a ref so the window listener always sees today's selection. */
  const audioKeyRef = useRef<(e: KeyboardEvent) => boolean>(() => false);
  audioKeyRef.current = (e) => {
    const id = selectedAudioClipId;
    if (!id || !timelinePanelOpen || !guideAudio.getClip(id) || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (e.key === 'Delete' || e.key === 'Backspace') deleteAudioClip(id);
    else if (e.key === 's' || e.key === 'S') {
      if (!e.repeat) splitAudioClip(id);
    } else return false;
    return true;
  };

  function updateSelection(next: Selection | null): void {
    setSelectedAudioClipId(null);
    setSelectedCueId(null);
    setSelectedCameraSceneId(null);
    setSelection(next);
  }

  /** Animate Scenes (Falcon, third pass: "this ANIMATE SCENES button
   * will allow to continuously play or auto play according with
   * respect to the arrangement of the scene lists"). `animatingSceneId`
   * non-null both drives the Ribbon button's ON/OFF look and marks
   * playback as active -- there's deliberately no separate boolean, so
   * the two can't drift out of sync. The timeout chain itself lives in
   * a ref (not state) since it's a plain scheduling handle, not
   * something any render needs to read. */
  const [animatingSceneId, setAnimatingSceneId] = useState<string | null>(null);
  /** The scene playback is on; null when not playing. Advanced by the
   * canvas's render loop (stepScenePlayback), never by timers. */
  const playbackRef = useRef<{ index: number; only?: boolean } | null>(null);

  /** The scene whose layout is being edited on the canvas. */
  const [layoutEditSceneId, setLayoutEditSceneId] = useState<string | null>(null);
  const layoutEditRef = useRef(layoutEditSceneId);
  layoutEditRef.current = layoutEditSceneId;

  // Anything that takes over the scenes also ends layout editing.
  function stopSceneAnimation(): void {
    playbackRef.current = null;
    setAnimatingSceneId(null);
    setLayoutEditSceneId(null);
  }

  function updateSceneLayout(sceneId: string | null, change: (layout: SceneLayout | undefined) => SceneLayout | undefined): void {
    if (!sceneId) return;
    setCameraScenes((prev) =>
      prev.map((s) => {
        if (s.id !== sceneId) return s;
        const { layout, ...rest } = s;
        const next = change(layout);
        return next ? { ...rest, layout: next } : rest;
      }),
    );
  }

  function handleLayoutElement(key: string, patch: ElementOverride): void {
    updateSceneLayout(layoutEditRef.current, (layout) => withElement(layout, key, patch));
  }

  function handleStartLayoutEdit(id: string): void {
    handleSelectCameraScene(id);
    overlayClock.pause();
    setLayoutEditSceneId(id);
  }

  function handleEndLayoutEdit(): void {
    const id = layoutEditRef.current;
    setLayoutEditSceneId(null);
    if (id) handleSelectCameraScene(id);
  }

  function handleCopyPreviousLayout(id: string): void {
    const previous = cameraScenes[cameraScenes.findIndex((s) => s.id === id) - 1];
    updateSceneLayout(id, () => (previous?.layout ? (JSON.parse(JSON.stringify(previous.layout)) as SceneLayout) : undefined));
  }

  /** Makes a scene's positions and bends the resting board's. Size, turn and
   * opacity have no resting value, so they stay with the scene. */
  function handleApplyLayoutToBoard(id: string): void {
    const layout = cameraScenes.find((s) => s.id === id)?.layout;
    if (!layout) return;
    const moves = Object.entries(layout.elements ?? {}).filter(([, o]) => o.x !== undefined || o.y !== undefined);
    const target = new Map<NodeId, Point>();
    for (const [key, o] of moves) {
      const at = floorLayout.getNodePosition(key);
      if (at) target.set(key, { x: o.x ?? at.x, y: o.y ?? at.y });
    }
    const placed = graph.getAllNodes().map((n) => ({ id: n.id, at: target.get(n.id) ?? floorLayout.getNodePosition(n.id) }));
    const clash = placed.some((a) => target.has(a.id) && placed.some((b) => a.id !== b.id && a.at && b.at && Math.hypot(a.at.x - b.at.x, a.at.y - b.at.y) < NODE_RADIUS * 2));
    if (clash) {
      flashMessage("Can't apply — some nodes would overlap on the resting board.");
      return;
    }
    for (const [nodeId, at] of target) floorLayout.setNodePosition(nodeId, at);
    for (const edge of graph.getAllEdges()) {
      if (target.has(edge.source) || target.has(edge.target)) floorLayout.recomputeEdgeCurve(edge.id, edge.source, edge.target);
    }
    for (const sketch of sketchLayer.getAll()) {
      const points = [...sketch.points];
      const ends = [
        [sketch.fromAttachment, 0],
        [sketch.toAttachment, points.length - 1],
      ] as const;
      for (const [attached, index] of ends) {
        const at = attached && target.has(attached.nodeId) ? floorLayout.getAnchorPoint(attached.nodeId, attached.anchorIndex) : undefined;
        if (at) points[index] = at;
      }
      sketchLayer.update(sketch.id, { points });
    }
    for (const [key, o] of moves) {
      if (!key.startsWith(ANNOTATION_KEY)) continue;
      const a = annotationLayer.get(key.slice(ANNOTATION_KEY.length));
      if (a) annotationLayer.update(a.id, { position: { x: o.x ?? a.position.x, y: o.y ?? a.position.y }, screenPreset: undefined });
    }
    for (const [edgeId, o] of Object.entries(layout.edges ?? {})) if (o.bow !== undefined) floorLayout.setEdgeBow(edgeId, o.bow);
    updateSceneLayout(id, (current) => {
      const elements = Object.fromEntries(
        Object.entries(current?.elements ?? {}).flatMap(([key, { x: _x, y: _y, ...kept }]) => (Object.keys(kept).length > 0 ? [[key, kept]] : [])),
      );
      return Object.keys(elements).length > 0 ? { elements } : undefined;
    });
  }

  /** Forgets scene overrides for things just deleted. */
  function pruneSceneLayouts(): void {
    const hasElement = (key: string): boolean => (key.startsWith(ANNOTATION_KEY) ? !!annotationLayer.get(key.slice(ANNOTATION_KEY.length)) : !!graph.getNode(key));
    const hasEdge = (id: string): boolean => !!graph.getEdge(id);
    for (const scene of cameraScenesRef.current) {
      if (pruneLayout(scene.layout, hasElement, hasEdge) !== scene.layout) updateSceneLayout(scene.id, (layout) => pruneLayout(layout, hasElement, hasEdge));
    }
  }

  function enterScene(index: number, moveCamera: boolean): void {
    const scene = cameraScenes[index];
    if (!scene) return;
    setAnimatingSceneId(scene.id);
    const startSec = cameraSceneTimings(cameraScenes)[index]!.startSec;
    // A single-scene take opens on its shot rather than flying to it.
    if (moveCamera) jumpToSceneView(scene, { blend: !playbackRef.current?.only, clock: () => overlayClock.getElapsedSec() - startSec });
  }

  /** The sound of the scene change into `index`. The fast export mixes its
   * own at exact times, so nothing plays here while one runs. */
  function playSceneSound(index: number): void {
    const id = sceneSoundRef.current;
    const scene = cameraScenes[index];
    if (id === 'off' || index < 1 || !scene || scene.muteTransition || fastExportingRef.current) return;
    const level = sceneSoundVolumeRef.current * underVoiceLevel(transitionDurationSec(id));
    if (level < SFX_SILENT) return;
    playTransitionAloud(id, level);
    exportAudioRef.current?.playSamples(transitionSamples(id), level);
  }

  /** Once per rendered frame: moves on to whichever scene the timeline
   * clock is now inside, and stops after the last one. */
  function stepScenePlayback(): void {
    const playback = playbackRef.current;
    if (!playback || playback.only) return;
    // A recording also waits for captions or voiceover after the last scene.
    const holdUntilSec = recordEndRef.current ?? 0;
    const step = advancePlayback(cameraSceneTimings(cameraScenes), playback.index, overlayClock.getElapsedSec(), holdUntilSec);
    step.entered.forEach((i, n) => enterScene(i, n === step.entered.length - 1));
    // After a stall only the scene now on screen is heard.
    const reached = step.entered[step.entered.length - 1];
    if (reached !== undefined) playSceneSound(reached);
    if (step.index === null) {
      stopSceneAnimation();
      return;
    }
    playback.index = step.index;
  }

  /** Starts the scenes at the scene (and the point inside it) that the
   * overlay clock's `sec` falls in, so the running scenes, the playhead and
   * the Timeline's scene blocks all share one position. Returns false when
   * there is nothing left to play at/after `sec`. */
  function startScenePlaybackAt(sec: number, only = false): boolean {
    const hit = sceneIndexAt(cameraSceneTimings(cameraScenes), sec);
    if (hit < 0) return false;
    // A canvas/scene selection sitting open while the camera auto-jumps
    // around would leave PropertiesPanel showing stale properties.
    setSelection(null);
    setSelectedCameraSceneId(null);
    stopSceneAnimation();
    playbackRef.current = { index: hit, only };
    enterScene(hit, true);
    return true;
  }

  /** Ribbon's Animate Scenes button: plays the whole sequence from the top
   * and drives the Timeline playhead with it (stop pauses both). */
  function handleToggleSceneAnimation(): void {
    if (animatingSceneId !== null) {
      stopSceneAnimation();
      overlayClock.pause();
      return;
    }
    if (cameraScenes.length === 0) return;
    overlayClock.seekSec(0);
    if (startScenePlaybackAt(0)) overlayClock.play();
  }

  /** Falcon, 2026-09-16 ("should Play also kick off Animate Scenes" --
   * yes): the Timeline panel's own Play/Pause button calls this
   * instead of touching overlayClock/Animate Scenes separately --
   * starts (or stops) BOTH together. Deliberately NOT real
   * synchronization (their durations aren't reconciled, so a longer
   * timeline can see them drift apart) -- just "press play, see both
   * tracks do something," per the explicit scope call. Each only
   * starts/stops if it isn't already in that state, so this stays a
   * no-op on whichever one the Ribbon's own Animate Scenes button (or
   * a previous call to this same handler) already started/stopped. */
  /** Guide audio (2026-10-28): pick one or more audio files and add each as
   * a block on the Timeline's audio line (placed one after another, in
   * file-name order). Export can mix them into the video. */
  async function handleImportGuideAudio(): Promise<void> {
    let failed = 0;
    try {
      const picked = await pickAudioFiles(true);
      for (const p of picked) {
        try {
          await guideAudio.addClip(p.name, p.bytes, p.path);
          commitUndoRef.current();
        } catch {
          failed++;
        }
      }
    } catch {
      failed++;
    }
    if (failed > 0) flashMessage(failed === 1 ? 'Could not read that audio file' : `Could not read ${failed} audio files`);
  }

  /** Points a "not found" audio block at a file the user picks. */
  async function handleRelinkGuideClip(id: string): Promise<void> {
    try {
      const [p] = await pickAudioFiles(false);
      if (p) {
        await guideAudio.relinkClip(id, p.name, p.bytes, p.path);
        commitUndoRef.current();
      }
    } catch {
      flashMessage('Could not read that audio file');
    }
  }

  function handleToggleTimelinePlayback(): void {
    const willPlay = !overlayClock.isPlaying();
    overlayClock.toggle();
    if (willPlay) {
      if (heldBySeekRef.current && !isRunning) fluxCanvasRef.current?.toggleRunning();
      heldBySeekRef.current = false;
      // Scenes join at the playhead's position (not always scene 1).
      if (cameraScenes.length > 0) startScenePlaybackAt(overlayClock.getElapsedSec());
    } else if (animatingSceneId !== null) {
      stopSceneAnimation();
    }
  }

  /** After the user scrubs/types a time: if it's playing, re-align the
   * running scenes to the new playhead position. */
  function handleTimelineSeekEnd(): void {
    restoreSimAt();
    if (overlayClock.isPlaying() && cameraScenes.length > 0) startScenePlaybackAt(overlayClock.getElapsedSec());
  }
  const [placementKind, setPlacementKind] = useState<NodeKind | null>(null);
  // Falcon, 2026-09-03: wants an 8-unit grid, on by default (was
  // 64/off) — snap-to-grid is still an F8/ribbon toggle, just starts
  // enabled instead of needing a manual first press.
  const [snapToGrid, setSnapToGrid] = useState(true);
  // Falcon, 2026-09-10 ("toggle off option for path direction"): VIEW
  // tab display preference, same on/off shape as snapToGrid above.
  // Defaults to true so existing behavior (arrows shown) is unchanged.
  const [showPathDirection, setShowPathDirection] = useState(false);
  const [showNodeWarnings, setShowNodeWarnings] = useState(true);
  const nextIdRef = useRef(1);

  // UI chrome: which ribbon tab is showing, the PATHS group's armed
  // style, and the canvas/simulation settings the ribbon's VIEW tab
  // edits. isRunning mirrors FluxCanvas's own RUN/HOLD state so the
  // status bar's Play/Pause button can show the right label — the
  // actual toggle is called through fluxCanvasRef since the sim
  // driver only exists inside FluxCanvas's own effect.
  const [activeRibbonTab, setActiveRibbonTab] = useState<RibbonTab>('home');
  // Falcon, 2026-09-16, phase 1 of the bottom Timeline panel proposal:
  // panel visibility is the ONLY new state this phase needs -- the
  // panel itself reads overlayClock/cameraScenes/annotationLayer
  // directly (same "stable service object" convention as everywhere
  // else), no new project-level data.
  const [timelinePanelOpen, setTimelinePanelOpen] = useState(false);
  const [timelinePanelHeight, setTimelinePanelHeight] = useState(DEFAULT_TIMELINE_PANEL_HEIGHT);
  // Falcon, 2026-09-09 ("i want the icons to be in the left side
  // pannel never to collapse the ribbon in order to not scroll
  // sideward"): LeftPanel shows a full tool list when a "More" (or
  // "Scenes") tile asks for it. 'none' = no rail, the canvas gets the
  // width. Changing ribbon tab closes it, except onto INSERT.
  const [leftPanelView, setLeftPanelView] = useState<'icons' | 'nodes' | 'paths' | 'modify' | 'chambers' | 'walks' | 'cameraScenes' | 'objects' | 'none'>('none');
  /** Which window the next chamber node placed will be. */
  const [sector, setSector] = useState<Sector>('residential');
  const [armedEdgeStyle, setArmedEdgeStyle] = useState<EdgeStyle | null>(null);
  /** The next route drawn gets a lane back the other way. */
  const [twoLaneArmed, setTwoLaneArmed] = useState(false);
  // Planning sketches (Falcon, 2026-09-03): pure visual scratch lines,
  // no simulation meaning, not tied to any node — sketchArmed mirrors
  // placementKind/armedEdgeStyle's arm-then-act flow but the "act" is
  // just a drag anywhere on the canvas (see FluxCanvas's onCreateSketch).
  const [sketchArmed, setSketchArmed] = useState(false);
  // Falcon, 2026-09-05 ("no way to end the continuous lines" ->
  // proposed a 'path style' dropdown, mirroring Multi-select's
  // quick-select flyout): which gesture the armed Sketch tool uses.
  // Defaults to 'single' -- the original one-drag-one-segment
  // behavior -- since that's what broke when 'polypath' became the
  // only gesture; 'polypath' is opted into per the Ribbon dropdown.
  const [sketchStyle, setSketchStyle] = useState<SketchStyle>('single');
  // FBP014 (2026-09-05): the ribbon MODIFY group's remaining two
  // tools -- Multi-select (marquee + click-to-toggle, building a
  // Selection {type:'multi'} in FluxCanvas) and Pan (forces every
  // drag to pan, mirrors the same arm-then-act flow as everything
  // above). Mutually exclusive with placementKind/armedEdgeStyle/
  // sketchArmed and with each other -- see the handleArm* functions.
  const [multiSelectArmed, setMultiSelectArmed] = useState(false);
  /** Which kind the armed Multi-select tool's next marquee drag (or
   * click-to-toggle, nodes only) is scoped to (Falcon, 2026-09-05,
   * after seeing "Paths only" grab every path project-wide: "the
   * multiselect is the selection base on the highlighted area or
   * selected area" -- i.e. drag a box yourself, only items of the
   * picked kind inside it join the selection). Reset to 'nodes' -- the
   * original default behavior -- whenever the tool is (re)armed via
   * the plain ribbon button; a quick-select pick narrows it right
   * after (handleQuickSelect). */
  const [quickSelectFilter, setQuickSelectFilter] = useState<'all' | 'nodes' | 'paths' | 'sketches'>('nodes');
  // FBP016 (2026-09-06): Move/Rotate -- replaces panArmed's old slot
  // (Falcon: "remove the redundant pan/hand on modify section").
  const [moveArmed, setMoveArmed] = useState(false);
  const [rotateArmed, setRotateArmed] = useState(false);
  // TOOLS tab's Measure/ruler tool (Falcon, 2026-09-14: "i want to
  // develop first in the tool tab to measure the distance between
  // node ... like a ruler"), confirmed via AskUserQuestion: a
  // transient tape-measure -- mirrors sketchArmed's arm-then-drag
  // flow, mutually exclusive with every other arm state (see the
  // handleArm* functions below). FluxCanvas owns the actual drag/
  // snap/readout logic; nothing here is ever written back to the
  // graph.
  const [measureArmed, setMeasureArmed] = useState(false);
  const [gridSpacing, setGridSpacing] = useState(8);
  const [tickIntervalMs, setTickIntervalMs] = useState(400);
  const [secondsPerDay, setSecondsPerDay] = useState(1);
  const [showGrid, setShowGrid] = useState(false);
  const [skyCity, setSkyCity] = useState(false);
  const skyCityRef = useRef(skyCity);
  skyCityRef.current = skyCity;
  // Days per column for sections graphs that follow the project.
  const [graphPeriod, setGraphPeriod] = useState(1);
  const graphPeriodRef = useRef(graphPeriod);
  graphPeriodRef.current = graphPeriod;
  const [graphAxis, setGraphAxis] = useState<ProjectAxis>({});
  const graphAxisRef = useRef(graphAxis);
  graphAxisRef.current = graphAxis;
  floorLayout.isSky = () => skyCityRef.current;
  floorLayout.laneProvider = (id) => {
    const primary = graph.getEdge(id)?.laneOf;
    if (primary && graph.getEdge(primary)) return { primary, returning: true };
    return graph.getAllEdges().some((e) => e.laneOf === id) ? { primary: id, returning: false } : undefined;
  };
  // Routes take their shape from the mode, so redraw them when it changes.
  useEffect(() => {
    for (const e of graph.getAllEdges()) floorLayout.recomputeEdgeCurve(e.id, e.source, e.target);
  }, [skyCity, graph, floorLayout]);
  const [nodeSounds, setNodeSounds] = useState(true);
  const [nodeSoundVolume, setNodeSoundVolume] = useState(1);
  const [nodeSoundFollowCamera, setNodeSoundFollowCamera] = useState(true);
  const [nodeSoundUnderVoice, setNodeSoundUnderVoice] = useState(NODE_SOUND_UNDER_VOICE);
  const [sceneSound, setSceneSound] = useState<SceneSound>('off');
  const [sceneSoundVolume, setSceneSoundVolume] = useState(SCENE_SOUND_VOLUME);
  // Falcon, 2026-09-04: "I WANT THE BOARD OR THE WORKSPACE BE SET TO
  // WHITE ALSO MAYBE WE NEED SETTINGS ON VIEW FOR WORKSPACE THEME OR
  // BACKGROUND COLOR" — per-project, persisted alongside gridSpacing/
  // tickIntervalMs in CanvasSettings.
  const [canvasBackground, setCanvasBackground] = useState<CanvasBackground>('white');
  // Camera Scenes (2026-09-15, cameraScenes.ts) — named camera x/y/zoom
  // snapshots, listed/managed from the Ribbon's Manage tab. Plain React
  // state (not a class store) since nothing here is ever read from the
  // hot per-frame canvas loop — see cameraScenes.ts's own doc comment.
  const [cameraScenes, setCameraScenes] = useState<CameraScene[]>([]);

  // End-of-timeline stop that doesn't depend on the Timeline panel being
  // open/mounted: whenever the clock plays past the end marker, park it
  // exactly there and pause.
  const cameraScenesLatestRef = useRef(cameraScenes);
  cameraScenesLatestRef.current = cameraScenes;
  /** Where the running "Record from Start" ends; null at all other times. */
  const recordEndRef = useRef<number | null>(null);
  /** plannedRecordingEnd of the latest render, for the interval below. */
  const plannedEndRef = useRef<() => number>(() => 0);
  useEffect(() => {
    const id = window.setInterval(() => {
      if (!overlayClock.isPlaying()) return;
      // With nothing to record, guide audio alone can still be listened to.
      const end =
        recordEndRef.current ??
        (plannedEndRef.current() || Math.max(timelineContentEndSec(cameraScenesLatestRef.current, annotationLayer.getAll(), guideAudio.getEndSec()), cuesEndSec(cuesRef.current)));
      if (end > 0 && overlayClock.getElapsedSec() >= end) {
        // A cue sitting right on the end still fires.
        runCuesRef.current(end);
        // Pause first, so the playhead rests exactly on the end and a clip
        // ending there still counts as on.
        overlayClock.pause();
        overlayClock.seekSec(end);
        // An end set before the last scene stops the scenes too. (A recording
        // is wound up by handleCanvasFrame.)
        if (recordEndRef.current === null) stopSceneAnimation();
      }
    }, 100);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlayClock]);
  const sceneSpans = useMemo(
    () => cameraSceneTimings(cameraScenes).map((t) => ({ id: t.scene.id, startSec: t.startSec, endSec: t.endSec })),
    [cameraScenes],
  );
  const cursorStore = useMemo(() => new CursorStore(), []);
  const viewStore = useMemo(() => new ViewStore(), []);
  const [isRunning, setIsRunning] = useState(true);
  const fluxCanvasRef = useRef<FluxCanvasHandle | null>(null);
  // FBP011 (2026-09-05): the ribbon's Objects button opens this modal
  // rather than arming a placement mode, since a type is a referenced
  // library entry, not something dropped on the canvas.
  const [objectsManagerOpen, setObjectsManagerOpen] = useState(false);
  // Falcon, 2026-09-05: "a rejected connection attempt... fails
  // completely silently, no message explaining why" — a short-lived
  // reason shown in the status bar's instruction strip in place of
  // the normal contextual hint, auto-clearing so it never lingers
  // past its own relevance.
  const [transientMessage, setTransientMessage] = useState<string | null>(null);
  const transientMessageTimeoutRef = useRef<number | null>(null);
  // Read inside the autosave effect below without needing gridSpacing/
  // tickIntervalMs/canvasBackground in its deps (same "ref mirrors
  // current state" convention FluxCanvas already uses for its
  // interaction props).
  const gridSpacingRef = useRef(gridSpacing);
  gridSpacingRef.current = gridSpacing;
  const tickIntervalMsRef = useRef(tickIntervalMs);
  tickIntervalMsRef.current = tickIntervalMs;
  const secondsPerDayRef = useRef(secondsPerDay);
  secondsPerDayRef.current = secondsPerDay;
  const showGridRef = useRef(showGrid);
  showGridRef.current = showGrid;
  const nodeSoundsRef = useRef(nodeSounds);
  nodeSoundsRef.current = nodeSounds;
  const nodeSoundVolumeRef = useRef(nodeSoundVolume);
  nodeSoundVolumeRef.current = nodeSoundVolume;
  const nodeSoundFollowCameraRef = useRef(nodeSoundFollowCamera);
  nodeSoundFollowCameraRef.current = nodeSoundFollowCamera;
  const nodeSoundUnderVoiceRef = useRef(nodeSoundUnderVoice);
  nodeSoundUnderVoiceRef.current = nodeSoundUnderVoice;
  const sceneSoundRef = useRef(sceneSound);
  sceneSoundRef.current = sceneSound;
  const sceneSoundVolumeRef = useRef(sceneSoundVolume);
  sceneSoundVolumeRef.current = sceneSoundVolume;
  const canvasBackgroundRef = useRef(canvasBackground);
  canvasBackgroundRef.current = canvasBackground;
  const cameraScenesRef = useRef(cameraScenes);
  cameraScenesRef.current = cameraScenes;

  /** Undo/redo (Falcon, 2026-09-05: "i want to activate the undo and
   * redo features also"). Implemented as full-project snapshots using
   * persistence.ts's serializeState/clearAllStores/populateState, because
   * the stores are mutated from many places with no single choke point.
   *
   * Scope: content only (nodes, paths, sketches, annotations, object types
   * and their positions/skins). Camera, grid, tick rate and background are
   * never captured, so comparisons strip `settings` and restores ignore it.
   *
   * Granularity: "a whole drag is one step". A snapshot is only taken once
   * an edit-ending input has happened (see commitScheduler.ts) -- never on
   * a timer, so an idle or merely hovered board is not serialized at all.
   * The running simulation is not part of serializeState. */
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const undoHistoryRef = useRef<SavedFile[]>([]);
  const undoIndexRef = useRef(0);
  const undoLastSeenRef = useRef<string | null>(null);
  const undoRestoringRef = useRef(false);
  const commitUndoRef = useRef<() => void>(() => {});
  const undoScheduler = useMemo(() => createCommitScheduler(() => commitUndoRef.current(), UNDO_QUIET_MS), []);
  const writeProjectRef = useRef<() => Promise<boolean>>(async () => false);
  const autosaveBusyRef = useRef<() => boolean>(() => false);
  const isRunningRef = useRef(isRunning);
  isRunningRef.current = isRunning;
  const autosave = useMemo(
    () =>
      createAutosave({
        save: () => writeProjectRef.current(),
        isBusy: () => autosaveBusyRef.current(),
        isSimRunning: () => isRunningRef.current,
      }),
    [],
  );

  // Multiple named projects (Falcon, 2026-09-03: "the file tab...
  // create new projects, manages, and contains the existing/saved
  // projects"). `projects`/`activeProjectId` are React state so the
  // left rail re-renders; `activeProjectIdRef` mirrors activeProjectId
  // for the autosave effect below (same ref convention as gridSpacing/
  // tickIntervalMs) so autosave always targets whichever project is
  // CURRENTLY open without needing to restart its interval.
  const [projects, setProjects] = useState<ProjectMeta[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const activeProjectIdRef = useRef<string | null>(null);

  /** Presentation preview: the board alone, as a recording would draw it. */
  const [presenting, setPresenting] = useState(false);
  const presentingRef = useRef(presenting);
  presentingRef.current = presenting;
  const modalOpenRef = useRef(false);
  const templateDialogOpenRef = useRef(false);
  const openHubRef = useRef<() => void>(() => {});

  // Move/delete/snap feature set: Delete/Backspace removes whatever is
  // selected, F8 toggles snap-to-grid. Both are window-level so they
  // work with focus anywhere on the canvas (which isn't a focusable
  // element itself) — guarded so typing in a properties-panel text
  // field (e.g. Backspace while editing an item type) never deletes
  // the selected node/edge instead of a character.
  useEffect(() => {
    function isEditableTarget(target: EventTarget | null): boolean {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    }

    function onKeyDown(e: KeyboardEvent): void {
      // Ctrl/Cmd+O: the projects hub. Always swallowed, so the webview's
      // own "open file" never appears.
      const openKey = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'o' || e.key === 'O');
      if (openKey) e.preventDefault();
      // The hub or a project dialog owns the keyboard: nothing behind it
      // is edited.
      if (templateDialogOpenRef.current) return;
      if (openKey) {
        if (!e.repeat && !modalOpenRef.current && !presentingRef.current && !isEditableTarget(e.target)) openHubRef.current();
        return;
      }
      // Presentation preview: Tab or H toggles it, Esc leaves. While it
      // is on, nothing else edits the board.
      const toggle = (e.key === 'Tab' || e.key === 'h' || e.key === 'H') && !e.ctrlKey && !e.metaKey && !e.altKey;
      if (!modalOpenRef.current && !isEditableTarget(e.target) && (toggle || (e.key === 'Escape' && presentingRef.current))) {
        e.preventDefault();
        if (!e.repeat) setPresenting(toggle ? !presentingRef.current : false);
        return;
      }
      if (presentingRef.current) return;
      if (e.key === 'F8') {
        e.preventDefault();
        setSnapToGrid((v) => !v);
        return;
      }
      // Ctrl+Z / Ctrl+Y (or Ctrl+Shift+Z) — guarded the same way as
      // Delete/Backspace/F8 above, so Ctrl+Z while actually typing in
      // a text field does the browser's own native text-undo instead
      // of stepping the app's history.
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === 'z' || e.key === 'Z') && !isEditableTarget(e.target)) {
        e.preventDefault();
        handleUndo();
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        (e.key === 'y' || e.key === 'Y' || (e.shiftKey && (e.key === 'z' || e.key === 'Z'))) &&
        !isEditableTarget(e.target)
      ) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (!isEditableTarget(e.target) && audioKeyRef.current(e)) {
        e.preventDefault();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && !modalOpenRef.current && !isEditableTarget(e.target)) {
        e.preventDefault();
        deleteSelectionRef.current();
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // Registered once, so this listener only ever sees the first render.
    // Anything that reads render state goes through a ref (audioKeyRef,
    // deleteSelectionRef); handleUndo/handleRedo read only refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persistence (Falcon, 2026-09-03: "my progress lost or gets
  // unsaved... why is this?", then later the same day: "the file
  // tab... create new projects, manages, and contains the existing/
  // saved projects"). On mount: read the project manifest; if there
  // isn't one yet, either migrate the ORIGINAL pre-multi-project
  // fixed save file (an install that already had autosave running
  // before this shipped) or bootstrap a fresh project from whatever's
  // currently showing (the demo graph, or a blank canvas outside
  // Tauri) — either way, exactly one project now exists and is
  // active. Then load that active project's data and replace the
  // demo graph with it IN PLACE — clearAllStores empties, then
  // populateState refills, the SAME graph/floorLayout/skinConfig/
  // sketchLayer instances every other component already holds a
  // reference to, rather than swapping in new ones (deliberate:
  // avoids a null/loading React-state window and any risk to the
  // keydown effect just above, which closes over these instances once
  // at mount). Outside Tauri, every read/write below silently no-ops
  // (persistence.ts's isTauri guard) — projects/activeProjectId still
  // get set from an in-memory-only manifest, so the left rail still
  // works for organizing within the session, it just doesn't survive
  // a reload there.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let manifest = await loadManifest();

      if (!manifest) {
        const legacy = await loadLegacySave();
        const id = newProjectId();
        const settings: CanvasSettings = {
          gridSpacing: gridSpacingRef.current,
          tickIntervalMs: tickIntervalMsRef.current,
          canvasBackground: canvasBackgroundRef.current,
          secondsPerDay: secondsPerDayRef.current,
          showGrid: showGridRef.current,
          skyCity: skyCityRef.current,
          graphPeriod: graphPeriodRef.current,
          graphAxis: graphAxisRef.current,
          nodeSounds: nodeSoundsRef.current,
          nodeSoundVolume: nodeSoundVolumeRef.current,
          nodeSoundFollowCamera: nodeSoundFollowCameraRef.current,
          nodeSoundUnderVoice: nodeSoundUnderVoiceRef.current,
          sceneSound: sceneSoundRef.current,
          sceneSoundVolume: sceneSoundVolumeRef.current,
        };
        const data =
          legacy ?? { ...serializeState(graph, floorLayout, skinConfig, sketchLayer, annotationLayer, objectRegistry, groupRegistry, settings), cameraScenes: [], cues: [] };
        await saveProjectFile(id, data);
        manifest = {
          activeProjectId: id,
          projects: [{ id, name: legacy ? 'My Project' : 'My First Project', lastOpenedAt: Date.now() }],
        };
        await saveManifest(manifest);
      }

      if (cancelled) return;

      const activeData = await loadProjectFile(manifest.activeProjectId);
      if (activeData) {
        clearAllStores(graph, floorLayout, skinConfig, sketchLayer, annotationLayer, objectRegistry, groupRegistry);
        const settings = populateState(activeData, graph, floorLayout, skinConfig, sketchLayer, annotationLayer, objectRegistry, groupRegistry);
        setGridSpacing(settings.gridSpacing);
        setTickIntervalMs(settings.tickIntervalMs);
        setCanvasBackground(settings.canvasBackground ?? 'white');
      setSecondsPerDay(settings.secondsPerDay ?? 1);
      setShowGrid(settings.showGrid ?? true);
      setSkyCity(settings.skyCity ?? false);
      setGraphPeriod(settings.graphPeriod ?? 1);
      setGraphAxis(settings.graphAxis ?? {});
      setNodeSounds(settings.nodeSounds ?? true);
      setNodeSoundVolume(settings.nodeSoundVolume ?? 1);
      setNodeSoundFollowCamera(settings.nodeSoundFollowCamera ?? true);
      setNodeSoundUnderVoice(settings.nodeSoundUnderVoice ?? NODE_SOUND_UNDER_VOICE);
      setSceneSound(isSceneSound(settings.sceneSound) ? settings.sceneSound : 'off');
      setSceneSoundVolume(settings.sceneSoundVolume ?? SCENE_SOUND_VOLUME);
        fluxCanvasRef.current?.setSimState(activeData.simState);
        cameraScenesRef.current = normalizeCameraScenes(activeData.cameraScenes);
        setCameraScenes(cameraScenesRef.current);
        setLayoutEditSceneId(null);
        loadCues(activeData.cues);
        loadGuideAudio(activeData);
        setSelectedCameraSceneId(null);
        stopSceneAnimation();
        overlayClock.reset();
        advanceNextIdPast(nextIdRef, [
          ...activeData.nodes.map((n) => n.id),
          ...activeData.edges.map((e) => e.id),
          ...activeData.sketches.map((s) => s.id),
          ...(activeData.annotations ?? []).map((a) => a.id),
        ]);
      }
      // else: the active project's file is missing (outside Tauri, or
      // deleted out from under us) — leave whatever's currently live
      // (the demo graph) untouched, same as before this feature.

      if (cancelled) return;
      resetUndoHistory();
      activeProjectIdRef.current = manifest.activeProjectId;
      setActiveProjectId(manifest.activeProjectId);
      setProjects(manifest.projects);
    })();
    return () => {
      cancelled = true;
    };
    // graph/floorLayout/skinConfig/sketchLayer are stable useMemo
    // singletons (never reassigned) and nextIdRef/activeProjectIdRef
    // are refs — safe to omit, same reasoning the keydown effect
    // above documents.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Falcon, 2026-09-09: the custom icon library loads independently of
  // the project-load effect above -- it's shared across every project,
  // not part of any one project's own file, so it only ever needs
  // loading once, regardless of which project ends up active.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const icons = await loadCustomIconLibraryFile();
      if (cancelled) return;
      customIconLibrary.replaceAll(icons);
    })();
    return () => {
      cancelled = true;
    };
    // customIconLibrary is a stable useMemo singleton — safe to omit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Autosave: only when something is unsaved, shortly after the change, in
  // idle time, and never during recording, playback or a drag (autosave.ts
  // decides when). Hiding or closing the window still saves right away.
  // Board edits are reported by the undo check above; everything else that
  // goes into the project file is watched here.
  useEffect(() => {
    if (activeProjectIdRef.current) autosave.markDirty();
  }, [autosave, cameraScenes, cues, gridSpacing, tickIntervalMs, canvasBackground, secondsPerDay, showGrid, skyCity, graphPeriod, graphAxis, nodeSounds, nodeSoundVolume, nodeSoundFollowCamera, nodeSoundUnderVoice, sceneSound, sceneSoundVolume, isRunning]);

  useEffect(() => {
    let guideVersion = guideAudio.getVersion();
    const intervalId = window.setInterval(() => {
      if (!activeProjectIdRef.current) return;
      if (guideAudio.getVersion() !== guideVersion) {
        guideVersion = guideAudio.getVersion();
        autosave.markDirty();
      }
      autosave.poll();
    }, AUTOSAVE_POLL_MS);

    function saveBeforeLeaving(): void {
      if (activeProjectIdRef.current) void autosave.saveNow();
    }
    function onVisibilityChange(): void {
      if (document.visibilityState === 'hidden') saveBeforeLeaving();
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', saveBeforeLeaving);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', saveBeforeLeaving);
      autosave.dispose();
    };
    // guideAudio is a stable singleton — safe to omit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autosave]);


  /** Same shape writeActiveProject builds — one
   * full snapshot of the 5 live stores plus today's settings. */
  function captureContentSnapshot(): SavedFile {
    // So a snapshot never differs from the next one only because the
    // path-length poll had not caught up with a moved node yet.
    syncPathMetrics();
    const settings: CanvasSettings = {
      gridSpacing: gridSpacingRef.current,
      tickIntervalMs: tickIntervalMsRef.current,
      canvasBackground: canvasBackgroundRef.current,
          secondsPerDay: secondsPerDayRef.current,
          showGrid: showGridRef.current,
          skyCity: skyCityRef.current,
          graphPeriod: graphPeriodRef.current,
          graphAxis: graphAxisRef.current,
          nodeSounds: nodeSoundsRef.current,
          nodeSoundVolume: nodeSoundVolumeRef.current,
          nodeSoundFollowCamera: nodeSoundFollowCameraRef.current,
          nodeSoundUnderVoice: nodeSoundUnderVoiceRef.current,
          sceneSound: sceneSoundRef.current,
          sceneSoundVolume: sceneSoundVolumeRef.current,
    };
    const sceneLayouts = Object.fromEntries(cameraScenesRef.current.flatMap((s) => (s.layout ? [[s.id, s.layout]] : [])));
    return {
      ...serializeState(graph, floorLayout, skinConfig, sketchLayer, annotationLayer, objectRegistry, groupRegistry, settings),
      audioClips: guideAudio.getEdit(),
      ...(Object.keys(sceneLayouts).length > 0 ? { sceneLayouts } : {}),
    };
  }

  /** Opens a project's audio. Its clips are there at once, so the first Undo
   * step has them; files of older saves may only then reveal their length. */
  function loadGuideAudio(data: SavedFile): void {
    void guideAudio.restore(data).then(() => {
      undoHistoryRef.current = undoHistoryRef.current.map((s) => ({ ...s, audioClips: guideAudio.resolveEdit(s.audioClips) }));
      const current = undoHistoryRef.current[undoIndexRef.current];
      if (current) undoLastSeenRef.current = contentFingerprint(current);
    });
  }

  /** `settings` deliberately excluded (undo/redo scope note above) —
   * two snapshots taken back to back with no CONTENT change produce
   * an identical string here even if `settings` itself differs. */
  function contentFingerprint(saved: SavedFile): string {
    return JSON.stringify({ ...saved, settings: undefined });
  }

  /** Called whenever the live content is replaced wholesale from
   * outside the undo system itself — initial project load, switching
   * projects, creating a new one. Starts a fresh history with
   * whatever's on screen right now as the only (and current) entry,
   * so a project switch can never be "undone" back into whatever
   * project was open before it. */
  function resetUndoHistory(): void {
    const snap = captureContentSnapshot();
    undoHistoryRef.current = [snap];
    undoIndexRef.current = 0;
    undoLastSeenRef.current = contentFingerprint(snap);
    undoScheduler.cancel();
    setCanUndo(false);
    setCanRedo(false);
  }

  /** Shared by handleUndo/handleRedo — jumps to an exact index in the
   * history and records it as already seen, so the check that follows
   * the triggering click doesn't mistake the restore for a new edit. */
  function restoreUndoSnapshot(index: number): void {
    const snap = undoHistoryRef.current[index];
    if (!snap) return;
    undoRestoringRef.current = true;
    clearAllStores(graph, floorLayout, skinConfig, sketchLayer, annotationLayer, objectRegistry, groupRegistry);
    populateState(snap, graph, floorLayout, skinConfig, sketchLayer, annotationLayer, objectRegistry, groupRegistry);
    guideAudio.applyEdit(snap.audioClips);
    // Only the layouts: undo leaves the scenes' own settings alone.
    cameraScenesRef.current = cameraScenesRef.current.map((s) => {
      const { layout: _layout, ...scene } = s;
      const layout = (snap as UndoSnapshot).sceneLayouts?.[s.id];
      return layout ? { ...scene, layout } : scene;
    });
    setCameraScenes(cameraScenesRef.current);
    // The returned settings are deliberately NOT applied here — see
    // the undo/redo scope note above; today's live grid/tick/theme
    // values are left exactly as they were.
    undoIndexRef.current = index;
    undoLastSeenRef.current = contentFingerprint(snap);
    updateSelection(null);
    setCanUndo(undoIndexRef.current > 0);
    setCanRedo(undoIndexRef.current < undoHistoryRef.current.length - 1);
    undoRestoringRef.current = false;
    autosave.markDirty();
  }

  function handleUndo(): void {
    undoScheduler.flush(); // an edit made a moment ago is its own step
    if (undoIndexRef.current <= 0) return;
    restoreUndoSnapshot(undoIndexRef.current - 1);
  }

  function handleRedo(): void {
    undoScheduler.flush();
    if (undoIndexRef.current >= undoHistoryRef.current.length - 1) return;
    restoreUndoSnapshot(undoIndexRef.current + 1);
  }

  /** Adds one undo step if the content differs from the last one. */
  function commitUndoIfChanged(): void {
    if (undoRestoringRef.current || !activeProjectIdRef.current) return;
    const current = captureContentSnapshot();
    const fingerprint = contentFingerprint(current);
    if (fingerprint === undoLastSeenRef.current) return;
    undoLastSeenRef.current = fingerprint;
    undoHistoryRef.current = undoHistoryRef.current.slice(0, undoIndexRef.current + 1);
    undoHistoryRef.current.push(current);
    if (undoHistoryRef.current.length > UNDO_HISTORY_LIMIT) undoHistoryRef.current.shift();
    undoIndexRef.current = undoHistoryRef.current.length - 1;
    setCanUndo(undoIndexRef.current > 0);
    setCanRedo(false);
    autosave.markDirty();
  }
  commitUndoRef.current = commitUndoIfChanged;

  // Every edit starts as one of these inputs, wherever the store is
  // mutated from (canvas, panels, timeline, dialogs). Capture phase, so a
  // handler that stops propagation can't hide its edit.
  useEffect(() => {
    const listeners: [string, () => void][] = [
      ['pointerdown', undoScheduler.hold],
      ['pointerup', undoScheduler.release],
      ['pointercancel', undoScheduler.release],
      ['keyup', undoScheduler.touch],
      ['input', undoScheduler.touch],
      ['change', undoScheduler.touch],
      ['click', undoScheduler.touch],
      ['drop', undoScheduler.touch],
    ];
    for (const [type, fn] of listeners) window.addEventListener(type, fn, true);
    // A release outside the window may never arrive.
    window.addEventListener('blur', undoScheduler.release);
    return () => {
      for (const [type, fn] of listeners) window.removeEventListener(type, fn, true);
      window.removeEventListener('blur', undoScheduler.release);
      undoScheduler.cancel();
    };
  }, [undoScheduler]);

  const SPEED_LOCK_POLL_MS = 250;

  /** Falcon, 2026-09-05 ("the longer the path the faster it is, the
   * shorter the path the slower is it ... Option D"): keeps every
   * speed-locked edge's flowRate solved for its OWN pinned real-world
   * speed against the path's CURRENT length, so dragging a node (or
   * editing curvature, or reassigning an anchor) never lets the
   * apparent speed drift the way it does for an unlocked edge. Poll-
   * based for the same reason undo/redo is (design doc §4.6 — Floor-
   * layer length changes happen through several different mutation
   * sites: node moves, curvature edits, anchor reassignment — no
   * single handler to instrument instead). Edges with no lock are
   * untouched, so this changes nothing for the common case.
   *
   * Falcon, 2026-09-09 ("respects the size of the object along a
   * path"): the same poll also keeps `pathLength` in sync for every
   * edge with the no-overlap toggle on — the identical bridged-
   * geometry problem speed-lock already solves (SimEngine needs a
   * real-world length to turn item sizes into a progress gap, but
   * must never read floorLayout itself), so it reuses this loop and
   * cadence rather than standing up a second interval that would just
   * duplicate the same reasoning. */
  function syncPathMetrics(): void {
    for (const edge of graph.getAllEdges()) {
      const freeFlow = skinConfig.getEdgeSkin(edge.id).style === 'glow';
      if (freeFlow !== (edge.freeFlow === true)) graph.setEdgeFreeFlow(edge.id, freeFlow);
      if (edge.speedLocked && edge.lockedSpeed !== undefined) {
        const length = floorLayout.getEdgeCurve(edge.id)?.totalLength ?? 0;
        if (length > 0) {
          const targetFlowRate = edge.lockedSpeed / length;
          if (Math.abs(edge.flowRate - targetFlowRate) > 1e-9) {
            graph.setEdgeFlowRate(edge.id, targetFlowRate);
          }
        }
      }
      // Falcon, 2026-09-09 ("by default to respect item sizes"):
      // respectItemSize is now on unless a path explicitly opts out
      // (edge.respectItemSize === false) — see EdgeDef's own doc
      // comment — so this keeps pathLength synced for virtually
      // every ordinary path, not just ones someone happened to
      // check a box on. Dock edges are excluded on purpose (see
      // SimEngine.spacingEnabled's reasoning) even though their
      // respectItemSize is never explicitly false.
      if (edge.edgeKind !== 'dock' && edge.respectItemSize !== false) {
        const length = floorLayout.getEdgeCurve(edge.id)?.totalLength ?? 0;
        if (length > 0 && edge.pathLength !== length) {
          graph.setEdgePathLength(edge.id, length);
        }
      }
    }
  }

  useEffect(() => {
    const intervalId = window.setInterval(syncPathMetrics, SPEED_LOCK_POLL_MS);
    return () => window.clearInterval(intervalId);
    // graph/floorLayout are stable singletons — safe to omit, same
    // reasoning as the undo-poll effect just above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Everything a project file holds, as the board is right now. */
  function projectSnapshot(): SavedFile {
    const settings: CanvasSettings = {
      gridSpacing: gridSpacingRef.current,
      tickIntervalMs: tickIntervalMsRef.current,
      canvasBackground: canvasBackgroundRef.current,
          secondsPerDay: secondsPerDayRef.current,
          showGrid: showGridRef.current,
          skyCity: skyCityRef.current,
          graphPeriod: graphPeriodRef.current,
          graphAxis: graphAxisRef.current,
          nodeSounds: nodeSoundsRef.current,
          nodeSoundVolume: nodeSoundVolumeRef.current,
          nodeSoundFollowCamera: nodeSoundFollowCameraRef.current,
          nodeSoundUnderVoice: nodeSoundUnderVoiceRef.current,
          sceneSound: sceneSoundRef.current,
          sceneSoundVolume: sceneSoundVolumeRef.current,
    };
    const saved = serializeState(graph, floorLayout, skinConfig, sketchLayer, annotationLayer, objectRegistry, groupRegistry, settings);
    return { ...saved, cameraScenes: cameraScenesRef.current, cues: cuesRef.current, ...guideAudio.getSaveInfo(), simState: fluxCanvasRef.current?.getSimState() ?? undefined };
  }

  /** One full write of the active project; autosave.ts decides when. */
  async function writeActiveProject(): Promise<boolean> {
    if (!activeProjectIdRef.current) return false;
    return saveProjectFile(activeProjectIdRef.current, projectSnapshot());
  }
  writeProjectRef.current = writeActiveProject;

  /** Writes the CURRENTLY active project's data immediately — called by
   * the Save button and right before switching/creating a project. No-op
   * if no project is active yet (mount effect above hasn't resolved). */
  function flushActiveProjectSave(): Promise<boolean> {
    return activeProjectIdRef.current ? autosave.saveNow() : Promise.resolve(false);
  }

  /** Save icon: writes now and tells the user whether it really worked. A
   * project fresh from a template is named first. */
  async function handleSaveNow(): Promise<void> {
    const meta = projects.find((p) => p.id === activeProjectIdRef.current);
    if (meta?.needsName) {
      updateSelection(null);
      setTemplateDialog({ kind: 'name', projectId: meta.id, defaultName: meta.name });
      return;
    }
    await saveAndReport(meta?.name ?? 'project');
  }

  async function saveAndReport(name: string): Promise<void> {
    const ok = await flushActiveProjectSave();
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    showSaveToast(ok ? { ok: true, text: `Saved "${name}" at ${time}` } : { ok: false, text: 'Save failed — your changes were NOT saved (works only in the desktop app)' });
  }

  const [saveToast, setSaveToast] = useState<{ ok: boolean; text: string } | null>(null);
  const saveToastTimerRef = useRef<number | null>(null);
  function showSaveToast(t: { ok: boolean; text: string }): void {
    setSaveToast(t);
    if (saveToastTimerRef.current !== null) window.clearTimeout(saveToastTimerRef.current);
    saveToastTimerRef.current = window.setTimeout(() => setSaveToast(null), t.ok ? 2500 : 6000);
  }

  /** Writes the manifest with a given active id + project list, and
   * mirrors the list into React state in the same call — every left-
   * rail action below goes through this so the on-disk manifest and
   * the on-screen list never drift apart. */
  function persistManifest(activeId: string, nextProjects: ProjectMeta[]): void {
    setProjects(nextProjects);
    const manifest: ProjectsManifest = { activeProjectId: activeId, projects: nextProjects };
    void saveManifest(manifest);
  }

  // Export video (Falcon, 2026-10-24): records the canvas to MP4 (WebM
  // if the webview can't); click Export once to start, again to stop.
  const recordingRef = useRef<CanvasRecording | null>(null);
  const [videoFormat, setVideoFormat] = useState<VideoFormat>(DEFAULT_VIDEO_FORMAT);
  const [exportSettings, setExportSettings] = useState<ExportSettings>(DEFAULT_EXPORT_SETTINGS);
  const [showVideoGuide, setShowVideoGuide] = useState(true);
  const [showGhosts, setShowGhosts] = useState(false);
  const [isRecordingVideo, setIsRecordingVideo] = useState(false);
  const frameHandlerRef = useRef<() => void>(() => {});
  frameHandlerRef.current = () => handleCanvasFrame();
  /** True from "Record from Start" until its recording is handed off. */
  const autoRecordRef = useRef(false);
  /** File name, fixed when recording starts so switching projects mid-way
   * cannot rename the video. */
  const recordingNameRef = useRef('fluxboard');
  const recordingBusyRef = useRef(false);
  /** Set when Record from Start had to release a held simulation. */
  const holdAfterRecordingRef = useRef(false);
  /** True while "Play from Start" runs: a take that records nothing. */
  const previewTakeRef = useRef(false);
  /** Sound for the recording in progress; undefined = silent export. */
  const exportAudioRef = useRef<ExportAudio | undefined>(undefined);
  const [includeAudio, setIncludeAudio] = useState(true);
  /** Typed end for Record from Start, in seconds; '' = automatic. */
  const [recordEndText, setRecordEndText] = useState('');

  function plannedRecordingEnd(): RecordingEnd {
    const audioEnd = includeAudio ? guideAudio.getExportSources().endSec : 0;
    // A long cascade can still be drawing after the last cue's own hold.
    const revealEndMs = buildReveal(cuesRef.current, graph, (key) => hiddenAtStart(graph, (id) => annotationLayer.get(id)?.initiallyHidden === true, key)).endMs;
    const content = Math.max(timelineContentEndSec(cameraScenesRef.current, annotationLayer.getAll(), 0), cuesEndSec(cuesRef.current), revealEndMs > 0 ? revealEndMs / 1000 + CUE_HOLD_SEC : 0);
    const typed = recordEndText.trim() === '' ? undefined : Number(recordEndText);
    return recordingEnd(content, audioEnd, Number.isFinite(typed) ? typed : undefined);
  }

  plannedEndRef.current = () => plannedRecordingEnd().endSec;

  // What the ribbon shows about the next export. Captions and audio change
  // without re-rendering App, so it is polled.
  const [exportInfo, setExportInfo] = useState<RecordingEnd & { hasAudio: boolean }>({ endSec: 0, reason: 'content', hasAudio: false });
  const exportInfoRef = useRef<() => void>(() => {});
  exportInfoRef.current = () => {
    const next = { ...plannedRecordingEnd(), hasAudio: guideAudio.getClips().length > 0 };
    setExportInfo((prev) => (prev.endSec === next.endSec && prev.reason === next.reason && prev.hasAudio === next.hasAudio ? prev : next));
  };
  useEffect(() => {
    exportInfoRef.current();
    const id = window.setInterval(() => exportInfoRef.current(), EXPORT_INFO_POLL_MS);
    return () => window.clearInterval(id);
  }, [includeAudio, recordEndText, cameraScenes, cues]);
  // Saving can drop a frame, so autosave waits for all of these to pass.
  autosaveBusyRef.current = () =>
    recordingRef.current !== null ||
    recordingBusyRef.current ||
    previewTakeRef.current ||
    playbackRef.current !== null ||
    undoScheduler.isHeld() ||
    (overlayClock.isPlaying() && (timelineContentEndSec(cameraScenesRef.current, annotationLayer.getAll(), guideAudio.getEndSec()) > 0 || cuesRef.current.length > 0));
  const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

  /** Switches the canvas to record mode and waits for it to draw a frame,
   * so the recorder never opens on a blank or editing-view image. */
  async function prepareCapture(): Promise<void> {
    fluxCanvasRef.current?.setCapture(videoFormat);
    await nextFrame();
    await nextFrame();
  }

  /** Node sounds are on and at least one node is turned up. */
  const hasNodeSounds = (): boolean => nodeSoundsRef.current && graph.getAllNodes().some((n) => nodeSfx(skinConfig, n).volume > 0);

  /** Some scene change in this take will make a sound. */
  const hasSceneSounds = (): boolean => sceneSoundRef.current !== 'off' && sceneSoundVolumeRef.current >= SFX_SILENT && transitionTimes(cameraScenesRef.current).length > 0;
  const fastExportingRef = useRef(false);

  /** Set while a fast export runs: effects go into its mix, not the speakers. */
  const sfxTrackRef = useRef<SfxTrack | undefined>(undefined);
  const sfxLimiterRef = useRef(new SfxLimiter());

  const voiceRef = useRef(new VoiceActivity());

  /** What node sounds are turned down to right now because of the voiceover. */
  function underVoiceLevel(soundSec: number): number {
    const exporting = sfxTrackRef.current !== undefined || exportAudioRef.current !== undefined;
    // A video made without the voiceover has nothing to make way for.
    if (exporting && !includeAudio) return 1;
    const atSec = sfxTrackRef.current ? sfxTrackRef.current.getTime() : overlayClock.isPlaying() ? overlayClock.getElapsedSec() : undefined;
    if (atSec === undefined) return 1;
    return voiceRef.current.speakingAt(guideAudio.getExportSources().sources, atSec, soundSec) ? nodeSoundUnderVoiceRef.current : 1;
  }

  /** Status bar: the camera, and how loud the selected node is from here. */
  function handleViewChange({ nodeId, nearness, ...view }: { x: number; y: number; zoom: number; nodeId?: string; nearness?: number }): void {
    const node = nodeId ? graph.getNode(nodeId) : undefined;
    const own = node && nodeSoundsRef.current ? nodeSfx(skinConfig, node).volume : 0;
    viewStore.set({ ...view, soundLevel: own > 0 ? nodeSoundVolumeRef.current * own * (nodeSoundFollowCameraRef.current ? (nearness ?? 0) : 1) : undefined });
  }

  function handleNodeSound(nodeId: string, cameraNearness: number): void {
    const node = graph.getNode(nodeId);
    if (!node || !nodeSoundsRef.current) return;
    const { sound, volume } = nodeSfx(skinConfig, node);
    const set = nodeSoundVolumeRef.current * volume * (nodeSoundFollowCameraRef.current ? cameraNearness : 1);
    const level = set * underVoiceLevel(sfxDurationSec(sound));
    // Checked before the limiter, so a node nobody can hear takes no voice.
    if (level < SFX_SILENT) return;
    if (sfxTrackRef.current) {
      sfxTrackRef.current.play(nodeId, sound, level);
      return;
    }
    if (!sfxLimiterRef.current.allow(nodeId, sound, performance.now() / 1000)) return;
    playSfxAloud(sound, level);
    exportAudioRef.current?.playSamples(sfxSamples(sound), level);
  }

  /** The sound for a new recording: undefined for a silent one (no guide audio
   * wanted and no node sounds), null if it was wanted but can't be prepared. */
  async function prepareExportAudio(): Promise<ExportAudio | undefined | null> {
    const { sources } = guideAudio.getExportSources();
    const guide = includeAudio ? sources : [];
    if (guide.length === 0 && !hasNodeSounds() && !hasSceneSounds()) return undefined;
    if (hasNodeSounds() || hasSceneSounds()) await voiceRef.current.prepare(guide);
    try {
      return await createExportAudio(guide);
    } catch (err) {
      console.error('FluxBoard: preparing the export audio failed', err);
      flashMessage('Could not prepare the audio — turn "Include audio" off to record without it');
      return null;
    }
  }

  /** Leaves record mode without a recording. */
  function abandonCapture(): void {
    endCueTake();
    exportAudioRef.current?.dispose();
    exportAudioRef.current = undefined;
    fluxCanvasRef.current?.setCapture(null);
  }

  function beginRecorder(): CanvasRecording | undefined {
    const canvas = fluxCanvasRef.current?.getCanvas();
    const name = projects.find((p) => p.id === activeProjectIdRef.current)?.name ?? 'fluxboard';
    const rec = canvas ? startCanvasRecording(canvas, videoFormat, exportSettings, exportAudioRef.current?.track, name) : undefined;
    if (!rec) {
      abandonCapture();
      flashMessage('Video recording is not supported in this window');
      return undefined;
    }
    recordingRef.current = rec;
    recordingNameRef.current = name;
    setIsRecordingVideo(true);
    return rec;
  }

  async function finishRecording(): Promise<void> {
    const active = recordingRef.current;
    if (!active) return;
    recordingRef.current = null;
    autoRecordRef.current = false;
    recordEndRef.current = null;
    endCueTake();
    setIsRecordingVideo(false);
    const audio = exportAudioRef.current;
    exportAudioRef.current = undefined;
    const take = await active.stop();
    audio?.dispose();
    fluxCanvasRef.current?.setCapture(null);
    if (holdAfterRecordingRef.current) {
      holdAfterRecordingRef.current = false;
      fluxCanvasRef.current?.toggleRunning();
    }
    if (take.size === 0) {
      flashMessage('The recording came out empty — please record again');
      return;
    }
    const missing = audio && includeAudio ? guideAudio.getExportSources().missing : 0;
    const note = missing > 0 ? ` — ${missing} audio block${missing === 1 ? '' : 's'} not found, left silent` : '';
    const { saved, kept, cutShort } = await take.save(recordingNameRef.current);
    const short = cutShort ? ' — the disk stopped accepting data, so the video ends early' : '';
    // A toast is gone in under three seconds; where a rescued file is must not be.
    if (kept) window.alert(`Could not save there. The video is still in %APPDATA%\\com.corelogix.fluxboard\\${kept.replace('/', '\\')}${short}`);
    else if (saved && cutShort) window.alert(`Saved ${saved}${note}${short}`);
    else flashMessage(saved ? `Saved ${saved}${note}` : 'Recording discarded');
  }

  async function handleToggleRecording(): Promise<void> {
    if (recordingRef.current) {
      if (autoRecordRef.current) {
        stopSceneAnimation();
        overlayClock.pause();
      }
      await finishRecording();
      return;
    }
    if (recordingBusyRef.current) return;
    recordingBusyRef.current = true;
    try {
      const audio = await prepareExportAudio();
      if (audio === null) return;
      exportAudioRef.current = audio;
      await prepareCapture();
      if (beginRecorder()) {
        flashMessage(
          audio ? 'Recording — audio follows the Timeline: press Play there. Click Export again to stop' : 'Recording — click Export again to stop and save',
        );
      }
    } finally {
      recordingBusyRef.current = false;
    }
  }

  /** One click: rewind to scene 1 and the start of the timeline, record,
   * play every scene, caption and the voiceover, and stop by itself. */
  async function handleRecordFromStart(): Promise<void> {
    await runTake();
  }

  /** Progress of a fast offline export; null when none is running. */
  const [fastExport, setFastExport] = useState<{ frame: number; total: number; phase: string; stats?: string; etaSec?: number } | null>(null);
  const fastCancelRef = useRef(false);

  /** Manage -> Export Video (Fast Offline Render). The same take as Record
   * from Start (scenes, cues, captions, sim from Day 1) but stepped on a
   * virtual clock of exactly 1/fps per frame, so it renders as fast as the
   * machine can draw and encode instead of in real time. The sound is mixed
   * offline at its exact timeline positions. */
  async function handleExportVideoFast(): Promise<void> {
    if (recordingRef.current || recordingBusyRef.current || previewTakeRef.current) return;
    const end = plannedRecordingEnd().endSec;
    if (end <= 0) return;
    recordingBusyRef.current = true;
    const canvasApi = fluxCanvasRef.current;
    let offline = false;
    let toggledRun = false;
    const wasRunning = isRunning;
    try {
      const name = projects.find((p) => p.id === activeProjectIdRef.current)?.name ?? 'fluxboard';
      const save = await chooseSaveTarget(name);
      if (!save) return;
      const { sources, missing } = guideAudio.getExportSources();
      const audio = includeAudio ? sources : [];
      const sfx = hasNodeSounds() ? new SfxTrack() : undefined;
      sfxTrackRef.current = sfx;
      fastExportingRef.current = true;
      if (sfx || hasSceneSounds()) await voiceRef.current.prepare(audio);
      const sound = sceneSoundRef.current;
      const oneShots =
        sound !== 'off' && hasSceneSounds()
          ? transitionTimes(cameraScenesRef.current).map((atSec) => {
              const speaking = includeAudio && voiceRef.current.speakingAt(audio, atSec, transitionDurationSec(sound));
              const level = sceneSoundVolumeRef.current * (speaking ? nodeSoundUnderVoiceRef.current : 1);
              return { atSec, samples: transitionSamples(sound), level };
            })
          : [];
      fastCancelRef.current = false;
      guideAudio.setMonitorOff(true);
      setFastExport({ frame: 0, total: frameCount(end, exportSettings.fps), phase: 'Preparing' });
      stopSceneAnimation();
      overlayClock.pause();
      overlayClock.seekSec(0);
      const first = cameraScenes[0];
      if (first) jumpToSceneView(first, { blend: false, clock: () => 0 });
      await prepareCapture();
      const canvas = canvasApi?.getCanvas();
      if (!canvas) throw new Error('The canvas is not ready');
      await Promise.all(annotationLayer.getAll().flatMap((a) => (a.media ? [mediaStore.load(a.media)] : [])));
      simFiresCuesRef.current = true;
      canvasApi?.restartSim(cueTickAt(cuesRef.current, 0, tickIntervalMs), scheduleCues(cuesRef.current, tickIntervalMs));
      autosave.markDirty();
      await nextFrame();
      if (first) startScenePlaybackAt(0);
      recordEndRef.current = end;
      if (!wasRunning) {
        canvasApi?.toggleRunning();
        toggledRun = true;
      }
      // From here the render loop is ours: a virtual clock, one fixed step per frame.
      canvasApi?.beginOffline();
      offline = true;
      const frameAt = takeClock(performance.now());
      setVirtualNow(frameAt(0));
      canvasApi?.renderFrameAt(frameAt(0));
      overlayClock.play();
      setFastExport((p) => (p ? { ...p, phase: 'Rendering' } : p));
      const result = await runOfflineExport({
        canvas,
        format: videoFormat,
        settings: exportSettings,
        durationSec: end,
        audio,
        sfx,
        oneShots,
        save,
        isCancelled: () => fastCancelRef.current,
        onProgress: (frame, total, stats, etaSec) => setFastExport({ frame, total, phase: 'Rendering', stats, etaSec }),
        renderFrame: (_index, timeSec) => {
          const ms = frameAt(timeSec);
          setVirtualNow(ms);
          canvasApi?.renderFrameAt(ms);
        },
      });
      if (result.cancelled) flashMessage('Export cancelled');
      else {
        const note = [
          audio.length > 0 && missing > 0 ? `${missing} audio block${missing === 1 ? '' : 's'} not found, left silent` : '',
          result.audio === 'unavailable' ? 'this window cannot encode audio — saved without sound' : '',
          result.audio === 'opus' ? 'sound is Opus (AAC unavailable)' : '',
          result.videoCodec !== 'avc' ? `video is ${result.videoCodec.toUpperCase()}, not H.264` : '',
        ].filter(Boolean);
        console.info(`FluxBoard export finished: ${describeTimings(result.timings)}`);
        flashMessage(`${result.path ? `Saved ${result.path}` : 'Saved'} — ${result.frames} frames in ${Math.round(result.seconds)} s (${describeTimings(result.timings)}; ${describeDrawProfile()})${note.length ? ` (${note.join('; ')})` : ''}`);
      }
    } catch (err) {
      console.error('FluxBoard: fast export failed', err);
      flashMessage(`Fast export failed — ${err instanceof Error ? err.message : String(err)}. Record from Start still works`);
    } finally {
      // Pause on the virtual clock first so the banked position is exact.
      stopSceneAnimation();
      overlayClock.pause();
      setVirtualNow(null);
      guideAudio.setMonitorOff(false);
      sfxTrackRef.current = undefined;
      fastExportingRef.current = false;
      if (offline) canvasApi?.endOffline();
      overlayClock.seekSec(0);
      recordEndRef.current = null;
      endCueTake();
      canvasApi?.setCapture(null);
      if (toggledRun) canvasApi?.toggleRunning();
      setFastExport(null);
      recordingBusyRef.current = false;
    }
  }

  /** The same take as Record from Start, watched in the presentation
   * preview with the guide audio, and nothing recorded. */
  async function handlePlayFromStart(): Promise<void> {
    await runTake(undefined, true);
  }

  /** Winds up "Play from Start": at its end point, or when the user leaves. */
  function endPreviewTake(reached: boolean): void {
    if (!previewTakeRef.current) return;
    previewTakeRef.current = false;
    const end = recordEndRef.current;
    recordEndRef.current = null;
    stopSceneAnimation();
    overlayClock.pause();
    if (reached && end !== null) overlayClock.seekSec(end);
    guideAudio.pausePlayback();
    endCueTake();
    if (holdAfterRecordingRef.current) {
      holdAfterRecordingRef.current = false;
      fluxCanvasRef.current?.toggleRunning();
    }
    setPresenting(false);
  }

  // Leaving the presentation preview (Esc, Tab, H) stops the playback.
  useEffect(() => {
    if (!presenting) endPreviewTake(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presenting]);

  /** Records one scene on its own: its camera, captions and slice of the
   * voiceover, with the simulation where a full take would have it. */
  async function handleRecordScene(id: string): Promise<void> {
    const shot = cameraSceneTimings(cameraScenes).find((t) => t.scene.id === id);
    if (!shot) return;
    if (shot.endSec <= shot.startSec) {
      flashMessage('This scene has no length yet — give it a delay above 0 seconds first');
      return;
    }
    await runTake(shot);
  }

  /** One deterministic run from the top (or of one scene): recorded, or
   * with `preview` only shown. */
  async function runTake(shot?: { scene: CameraScene; startSec: number; endSec: number }, preview = false): Promise<void> {
    if (recordingRef.current || recordingBusyRef.current || previewTakeRef.current) return;
    const first = shot?.scene ?? cameraScenes[0];
    const startSec = shot?.startSec ?? 0;
    const end = shot?.endSec ?? plannedRecordingEnd().endSec;
    if (end <= startSec) return;
    recordingBusyRef.current = true;
    try {
      stopSceneAnimation();
      overlayClock.pause();
      overlayClock.seekSec(startSec);
      const project = activeProjectIdRef.current;
      if (preview) {
        if (hasNodeSounds() || hasSceneSounds()) await voiceRef.current.prepare(guideAudio.getExportSources().sources);
        guideAudio.pausePlayback();
        setPresenting(true);
        // The board is resized before the first shot is framed.
        await nextFrame();
        await nextFrame();
        if (first) jumpToSceneView(first, { blend: false, clock: () => 0 });
      } else {
        const audio = await prepareExportAudio();
        if (audio === null) return;
        exportAudioRef.current = audio;
        // Open on the first shot rather than flying there from the editing view.
        if (first) jumpToSceneView(first, { blend: false, clock: () => 0 });
        await prepareCapture();
        const canvas = fluxCanvasRef.current?.getCanvas();
        if (canvas) {
          flashMessage('Preparing the video encoder…');
          await warmUpEncoder(canvas, videoFormat, exportSettings);
        }
      }
      if (activeProjectIdRef.current !== project || (preview && !presentingRef.current)) {
        abandonCapture();
        return;
      }
      // Overlays are decoded before the clock starts, so none pops in late.
      await Promise.all(annotationLayer.getAll().flatMap((a) => (a.media ? [mediaStore.load(a.media)] : [])));
      // Every take starts from Day 1, so retakes match each other.
      // The sim fires the cues itself, on the same tick in every take.
      simFiresCuesRef.current = true;
      fluxCanvasRef.current?.restartSim(cueTickAt(cuesRef.current, startSec, tickIntervalMs), scheduleCues(cuesRef.current, tickIntervalMs));
      autosave.markDirty();
      await nextFrame();
      if (first && !startScenePlaybackAt(startSec, shot !== undefined)) {
        abandonCapture();
        if (preview) setPresenting(false);
        return;
      }
      if (!preview && !beginRecorder()) {
        stopSceneAnimation();
        return;
      }
      if (shot) recordingNameRef.current = `${recordingNameRef.current} - ${shot.scene.name}`;
      // Picture and sound share one t = 0, a moment into the recording, so
      // the first syllable can't be clipped. (The recorder keeps everything
      // from start(), even while its encoder is still spinning up.)
      overlayClock.seekSec(startSec);
      // A silent export has no syllable to protect and starts at once.
      const leadMs = exportAudioRef.current ? RECORD_LEAD_MS : 0;
      overlayClock.play(leadMs);
      exportAudioRef.current?.startAt(startSec, leadMs / 1000);
      recordEndRef.current = end;
      if (preview) previewTakeRef.current = true;
      else autoRecordRef.current = true;
      if (!isRunning) {
        holdAfterRecordingRef.current = true;
        fluxCanvasRef.current?.toggleRunning();
      }
    } finally {
      recordingBusyRef.current = false;
    }
  }

  /** Render-loop hook: advance scenes, keep the export audio with the
   * timeline, and end an automatic recording at its end point (or as soon
   * as playback is stopped by hand). */
  function handleCanvasFrame(): void {
    if (overlayClock.isRolling()) runCues();
    stepScenePlayback();
    exportAudioRef.current?.follow(overlayClock.isPlaying(), overlayClock.getElapsedSec());
    if (previewTakeRef.current) guideAudio.sync(overlayClock.isRolling(), overlayClock.getElapsedSec());
    const end = recordEndRef.current;
    if ((!autoRecordRef.current && !previewTakeRef.current) || end === null) return;
    const reached = overlayClock.getElapsedSec() >= end - 1e-6;
    const stopped = !overlayClock.isPlaying() || (cameraScenes.length > 0 && !playbackRef.current);
    if (!reached && !stopped) return;
    if (previewTakeRef.current) {
      endPreviewTake(reached);
      return;
    }
    autoRecordRef.current = false;
    stopSceneAnimation();
    overlayClock.pause();
    if (reached) overlayClock.seekSec(end);
    void finishRecording();
  }

  // Double-clicking a `.fbd` in Windows: the app is launched with the
  // file (take_launch_fbd) or, if already running, the second launch
  // forwards it ('open-fbd'). Both open it as a new project.
  const openFbdTextRef = useRef<(text: string) => void>(() => {});
  openFbdTextRef.current = (text) => void handleOpenFbdText(text);
  const launchFbdCheckedRef = useRef(false);
  useEffect(() => {
    if (!('__TAURI_INTERNALS__' in window)) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    (async () => {
      const { listen } = await import('@tauri-apps/api/event');
      const off = await listen<string>('open-fbd', (e) => openFbdTextRef.current(e.payload));
      if (cancelled) off();
      else unlisten = off;
    })();
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);
  useEffect(() => {
    if (!activeProjectId || launchFbdCheckedRef.current || !('__TAURI_INTERNALS__' in window)) return;
    launchFbdCheckedRef.current = true;
    void (async () => {
      const { invoke } = await import('@tauri-apps/api/core');
      const text = await invoke<string | null>('take_launch_fbd');
      if (text) openFbdTextRef.current(text);
    })();
  }, [activeProjectId]);

  /** Hub: switch to a different existing project. Flushes the
   * outgoing project's save first (so a switch never loses recent
   * work), then clears/repopulates the SAME live store instances from
   * the target project's data — identical in spirit to the mount
   * effect's initial load, just triggered by a click instead of
   * startup. */
  async function handleSwitchProject(id: string): Promise<void> {
    if (id === activeProjectIdRef.current) return;
    await flushActiveProjectSave();
    const data = await loadProjectFile(id);
    applyLoadedProject(
      id,
      data,
      projects.map((p) => (p.id === id ? { ...p, lastOpenedAt: Date.now() } : p)),
    );
  }

  /** Clears the live stores and fills them from `data` (or leaves them
   * blank when undefined), then makes `id` the active project and
   * writes the manifest. Shared by switching and opening a `.fbd`. */
  function applyLoadedProject(id: string, data: SavedFile | undefined, nextProjects: ProjectMeta[]): void {
    clearAllStores(graph, floorLayout, skinConfig, sketchLayer, annotationLayer, objectRegistry, groupRegistry);
    if (data) {
      const settings = populateState(data, graph, floorLayout, skinConfig, sketchLayer, annotationLayer, objectRegistry, groupRegistry);
      setGridSpacing(settings.gridSpacing);
      setTickIntervalMs(settings.tickIntervalMs);
      setCanvasBackground(settings.canvasBackground ?? 'white');
      setSecondsPerDay(settings.secondsPerDay ?? 1);
      setShowGrid(settings.showGrid ?? true);
      setSkyCity(settings.skyCity ?? false);
      setGraphPeriod(settings.graphPeriod ?? 1);
      setGraphAxis(settings.graphAxis ?? {});
      setNodeSounds(settings.nodeSounds ?? true);
      setNodeSoundVolume(settings.nodeSoundVolume ?? 1);
      setNodeSoundFollowCamera(settings.nodeSoundFollowCamera ?? true);
      setNodeSoundUnderVoice(settings.nodeSoundUnderVoice ?? NODE_SOUND_UNDER_VOICE);
      setSceneSound(isSceneSound(settings.sceneSound) ? settings.sceneSound : 'off');
      setSceneSoundVolume(settings.sceneSoundVolume ?? SCENE_SOUND_VOLUME);
      fluxCanvasRef.current?.setSimState(data.simState);
      cameraScenesRef.current = normalizeCameraScenes(data.cameraScenes);
      setCameraScenes(cameraScenesRef.current);
      setLayoutEditSceneId(null);
      loadCues(data.cues);
      loadGuideAudio(data);
      setSelectedCameraSceneId(null);
      stopSceneAnimation();
      overlayClock.reset();
      advanceNextIdPast(nextIdRef, [
        ...data.nodes.map((n) => n.id),
        ...data.edges.map((e) => e.id),
        ...data.sketches.map((s) => s.id),
        ...(data.annotations ?? []).map((a) => a.id),
      ]);
    } else {
      fluxCanvasRef.current?.setSimState(undefined);
      guideAudio.clear();
      nextIdRef.current = 1;
    }
    resetUndoHistory();
    autosave.reset();
    setRecordEndText('');
    setVideoFormat(DEFAULT_VIDEO_FORMAT);
    updateSelection(null);
    activeProjectIdRef.current = id;
    setActiveProjectId(id);
    persistManifest(id, nextProjects);
  }

  /** Hub: "Save Current as .fbd" -- writes the CURRENT project to a
   * standalone `<project name>.fbd` the user picks a place for. */
  async function handleExportProject(): Promise<void> {
    const id = activeProjectIdRef.current;
    const meta = projects.find((p) => p.id === id);
    if (!id || !meta) return;
    const path = await exportProjectToFile(meta.name, projectSnapshot());
    flashMessage(path ? `Saved ${path}` : 'Save as .fbd cancelled');
  }

  /** Hub: "Open .fbd" -- the chosen file becomes a NEW project in
   * the list (a copy; the file itself is never touched afterward) and
   * is opened right away. */
  async function handleOpenProjectFile(): Promise<void> {
    await openParsedProject(await importProjectFromFile());
  }

  /** Text of a `.fbd` handed over by Windows (double-click). */
  async function handleOpenFbdText(text: string): Promise<void> {
    await openParsedProject(parseFbdText(text, 'Imported project'));
  }

  async function openParsedProject(picked: { name: string; saved: SavedFile } | undefined): Promise<void> {
    if (!picked) {
      flashMessage('No project opened');
      return;
    }
    await flushActiveProjectSave();
    const id = newProjectId();
    await saveProjectFile(id, picked.saved);
    applyLoadedProject(id, picked.saved, [...projects, { id, name: picked.name, lastOpenedAt: Date.now() }]);
    flashMessage(`Opened "${picked.name}"`);
  }

  /** Hub: "+ Blank Project" — flushes the outgoing project, then
   * clears the canvas down to a genuinely blank one (no demo content)
   * for the new project, using today's grid-spacing/snap/background
   * defaults (SES025, then the ribbon port) rather than whatever the
   * previous project happened to have set. */
  async function handleCreateProject(name: string): Promise<void> {
    await flushActiveProjectSave();
    const id = newProjectId();
    const settings: CanvasSettings = { gridSpacing: 8, tickIntervalMs: 400, canvasBackground: 'white', secondsPerDay: 1, showGrid: false };
    const data = makeBlankProjectData(settings);
    await saveProjectFile(id, data);
    clearAllStores(graph, floorLayout, skinConfig, sketchLayer, annotationLayer, objectRegistry, groupRegistry);
    setGridSpacing(settings.gridSpacing);
    setTickIntervalMs(settings.tickIntervalMs);
    setCanvasBackground(settings.canvasBackground ?? 'white');
      setSecondsPerDay(settings.secondsPerDay ?? 1);
      setShowGrid(settings.showGrid ?? false);
      setSkyCity(settings.skyCity ?? false);
      setGraphPeriod(settings.graphPeriod ?? 1);
      setGraphAxis(settings.graphAxis ?? {});
      setNodeSounds(settings.nodeSounds ?? true);
      setNodeSoundVolume(settings.nodeSoundVolume ?? 1);
      setNodeSoundFollowCamera(settings.nodeSoundFollowCamera ?? true);
      setNodeSoundUnderVoice(settings.nodeSoundUnderVoice ?? NODE_SOUND_UNDER_VOICE);
      setSceneSound(isSceneSound(settings.sceneSound) ? settings.sceneSound : 'off');
      setSceneSoundVolume(settings.sceneSoundVolume ?? SCENE_SOUND_VOLUME);
    fluxCanvasRef.current?.setSimState(undefined);
    cameraScenesRef.current = [];
    setCameraScenes([]);
    setLayoutEditSceneId(null);
    loadCues([]);
    guideAudio.clear();
    setSelectedCameraSceneId(null);
    overlayClock.reset();
    nextIdRef.current = 1;
    resetUndoHistory();
    autosave.reset();
    setRecordEndText('');
    setVideoFormat(DEFAULT_VIDEO_FORMAT);
    updateSelection(null);
    activeProjectIdRef.current = id;
    setActiveProjectId(id);
    persistManifest(id, [...projects, { id, name, lastOpenedAt: Date.now() }]);
  }

  type TemplateDialog =
    | { kind: 'hub'; tab: HubTab }
    | { kind: 'save'; defaultName: string; style: TemplateStyle; thumbnail: string; format: VideoFormat; camera: TemplateCamera | undefined }
    | { kind: 'name'; projectId: string; defaultName: string };
  const [templateDialog, setTemplateDialog] = useState<TemplateDialog | null>(null);

  function recordingBlocks(what: string): boolean {
    if (!recordingRef.current && !recordingBusyRef.current) return false;
    flashMessage(`Finish the recording before ${what}`);
    return true;
  }

  /** A small picture of the export frame, drawn without editing aids. */
  async function captureThumbnail(): Promise<string> {
    try {
      await prepareCapture();
      const canvas = fluxCanvasRef.current?.getCanvas();
      if (!canvas) return '';
      const scale = 320 / Math.max(canvas.width, canvas.height);
      const small = document.createElement('canvas');
      small.width = Math.max(1, Math.round(canvas.width * scale));
      small.height = Math.max(1, Math.round(canvas.height * scale));
      const ctx = small.getContext('2d');
      if (!ctx) return '';
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(canvas, 0, 0, small.width, small.height);
      return small.toDataURL('image/jpeg', 0.82);
    } catch (err) {
      console.error('FluxBoard: taking the template thumbnail failed', err);
      return '';
    } finally {
      fluxCanvasRef.current?.setCapture(null);
    }
  }

  async function handleSaveAsTemplate(): Promise<void> {
    if (recordingBlocks('saving a template')) return;
    const defaultName = projects.find((p) => p.id === activeProjectIdRef.current)?.name ?? 'My template';
    const camera = fluxCanvasRef.current?.getCameraSnapshot() ?? undefined;
    updateSelection(null);
    const thumbnail = await captureThumbnail();
    setTemplateDialog({ kind: 'save', defaultName, style: detectStyle(projectSnapshot()), thumbnail, format: videoFormat, camera });
  }

  async function confirmSaveTemplate(from: Extract<TemplateDialog, { kind: 'save' }>, name: string, description: string, style: TemplateStyle): Promise<void> {
    setTemplateDialog(null);
    const ready = new Set(guideAudio.getClips().flatMap((c) => (c.status === 'ready' && c.path !== undefined ? [c.path] : [])));
    const info = { description, style, format: from.format, thumbnail: from.thumbnail, createdAt: Date.now(), ...(from.camera ? { camera: from.camera } : {}) };
    const ok = await saveTemplate(name, info, templateData(projectSnapshot(), ready));
    showSaveToast(ok ? { ok: true, text: `Saved template "${name}"` } : { ok: false, text: 'The template could not be saved' });
  }

  function openHub(tab: HubTab = 'projects'): void {
    if (recordingBlocks('opening projects')) return;
    setTemplateDialog({ kind: 'hub', tab });
  }
  openHubRef.current = () => openHub();

  /** Hub: copies a project into the list without leaving the open one.
   * Resolves with a message if it could not. */
  async function handleDuplicateProject(id: string): Promise<string | undefined> {
    const activeId = activeProjectIdRef.current;
    const meta = projects.find((p) => p.id === id);
    if (!activeId || !meta) return 'That project is no longer there';
    await flushActiveProjectSave();
    const data = id === activeId ? projectSnapshot() : await loadProjectFile(id);
    if (!data) return `Could not read "${meta.name}", so it was not duplicated`;
    const copyId = newProjectId();
    const written = await saveProjectFile(copyId, data);
    if (!written && '__TAURI_INTERNALS__' in window) return `Could not write the copy of "${meta.name}"`;
    persistManifest(activeId, [...projects, { id: copyId, name: `${meta.name} copy`, lastOpenedAt: Date.now() }]);
    return undefined;
  }

  /** Hub actions that leave it: close first, then do the work. */
  function leaveHub(then: () => void): void {
    setTemplateDialog(null);
    then();
  }

  /** Opens a copy of the template as a new project at Day 1. It autosaves
   * like any project; the template file is never written to. */
  async function handleUseTemplate(template: Template): Promise<void> {
    setTemplateDialog(null);
    if (recordingBlocks('opening a template')) return;
    await flushActiveProjectSave();
    const id = newProjectId();
    const data = cloneFromTemplate(template.saved);
    await saveProjectFile(id, data);
    applyLoadedProject(id, data, [...projects, { id, name: template.name, lastOpenedAt: Date.now(), needsName: true }]);
    setVideoFormat(template.info.format);
    flashMessage(`New project from "${template.name}" — press Save to name it`);
    // The camera is framed against the new format and canvas, so wait for them.
    await nextFrame();
    await nextFrame();
    const camera = template.info.camera;
    if (camera && activeProjectIdRef.current === id) {
      fluxCanvasRef.current?.jumpToCamera(camera.x, camera.y, camera.zoom, undefined, { w: camera.viewW, h: camera.viewH });
    }
  }

  function confirmProjectName(projectId: string, name: string): void {
    setTemplateDialog(null);
    if (activeProjectIdRef.current !== projectId) return;
    persistManifest(
      projectId,
      projects.map((p) => (p.id === projectId ? { id: p.id, name, lastOpenedAt: p.lastOpenedAt } : p)),
    );
    void saveAndReport(name);
  }

  /** Hub: rename — manifest-only, doesn't touch the project's
   * own saved graph data at all. */
  function handleRenameProject(id: string, name: string): void {
    if (!activeProjectIdRef.current) return;
    persistManifest(
      activeProjectIdRef.current,
      projects.map((p) => (p.id === id ? { id: p.id, name, lastOpenedAt: p.lastOpenedAt } : p)),
    );
  }

  /** Hub: delete — the hub itself disables this for whichever
   * project is currently active, so there's never a question of what
   * replaces the open canvas as a result of this call. */
  async function handleDeleteProject(id: string): Promise<void> {
    if (!activeProjectIdRef.current || id === activeProjectIdRef.current) return;
    await deleteProjectFile(id);
    persistManifest(
      activeProjectIdRef.current,
      projects.filter((p) => p.id !== id),
    );
  }

  /** Shows a short reason in the status bar's instruction strip for
   * ~2.6s, then reverts to whatever contextual hint would normally be
   * there — used at every silent-rejection point below (Falcon,
   * 2026-09-05). */
  function toggleObjectsPanel(): void {
    setLeftPanelView((view) => (view === 'objects' ? 'none' : 'objects'));
  }

  function flashMessage(message: string): void {
    setTransientMessage(message);
    if (transientMessageTimeoutRef.current !== null) window.clearTimeout(transientMessageTimeoutRef.current);
    transientMessageTimeoutRef.current = window.setTimeout(() => setTransientMessage(null), 2600);
  }

  /** Whether an object type is still referenced by anything in the
   * graph — a source's spawned itemType, a sorter rule's match type,
   * or a mixer recipe/output type. Lives here (not on ObjectRegistry
   * itself) because it needs GraphModel, and the skin layer
   * deliberately never depends on the logic layer (design doc §2).
   * ObjectRegistryManager's delete button uses this to refuse
   * orphaning a type something still points at. */
  function isObjectTypeInUse(typeId: string): boolean {
    for (const node of graph.getAllNodes()) {
      if (node.kind === 'source' && node.config.itemType === typeId) return true;
      if (node.kind === 'sorter') {
        const rules = Array.isArray(node.config.rules) ? (node.config.rules as { itemType?: string }[]) : [];
        if (rules.some((r) => r.itemType === typeId)) return true;
      }
      if (node.kind === 'mixer') {
        const recipe = (node.config.recipe ?? {}) as Record<string, unknown>;
        if (Object.values(recipe).some((v) => v === typeId)) return true;
        if (node.config.outputType === typeId) return true;
      }
    }
    return false;
  }

  /** The single-node deletion cascade — extracted (FBP014,
   * 2026-09-05) so a multi-select delete can reuse it per member
   * rather than duplicating it. Removes the node, every edge that
   * touched it, and detaches (never deletes) any sketch end that was
   * pinned to it, same "planning survives" spirit as everything else
   * here. Does NOT touch `selection` — the caller decides what's
   * selected once the whole batch is done. */
  function deleteNodeCascade(nodeId: NodeId): void {
    const removedEdgeIds = graph.removeNode(nodeId);
    floorLayout.removeNodePosition(nodeId);
    skinConfig.removeNode(nodeId);
    groupRegistry.removeNodeMember(nodeId);
    for (const edgeId of removedEdgeIds) {
      floorLayout.removeEdgeCurve(edgeId);
      skinConfig.removeEdge(edgeId);
      groupRegistry.removeEdgeMember(edgeId);
    }
    for (const sketch of sketchLayer.getAll()) {
      let patch: Partial<Sketch> | null = null;
      if (sketch.fromAttachment && sketch.fromAttachment.nodeId === nodeId) {
        floorLayout.releaseReservation(`${sketch.id}:from`);
        patch = { ...(patch ?? {}), fromAttachment: null };
      }
      if (sketch.toAttachment && sketch.toAttachment.nodeId === nodeId) {
        floorLayout.releaseReservation(`${sketch.id}:to`);
        patch = { ...(patch ?? {}), toAttachment: null };
      }
      if (patch) sketchLayer.update(sketch.id, patch);
    }
  }

  /** Plain edge removal — extracted (quick-select, 2026-09-05)
   * alongside `deleteNodeCascade` so a multi-select delete's
   * `edgeIds` loop reuses it instead of duplicating it. */
  function deleteEdgeOnly(edgeId: EdgeId): void {
    const edge = graph.getEdge(edgeId);
    if (!edge) return;
    // Both lanes of a two-lane route go together.
    const partner = edge.laneOf ?? graph.getAllEdges().find((e) => e.laneOf === edgeId)?.id;
    graph.removeEdge(edgeId);
    if (partner) deleteEdgeOnly(partner);
    floorLayout.removeEdgeCurve(edgeId);
    skinConfig.removeEdge(edgeId);
    groupRegistry.removeEdgeMember(edgeId);
  }

  /** Plain sketch removal — same extraction as `deleteEdgeOnly`, for
   * a multi-select delete's `sketchIds` loop. */
  function deleteSketchOnly(sketchId: string): void {
    const sketch = sketchLayer.get(sketchId);
    if (sketch?.fromAttachment) floorLayout.releaseReservation(`${sketchId}:from`);
    if (sketch?.toAttachment) floorLayout.releaseReservation(`${sketchId}:to`);
    sketchLayer.remove(sketchId);
    groupRegistry.removeSketchMember(sketchId);
  }

  /** FBP016 (2026-09-06, "use multiselect then those will get group
   * into one group ... clicking [a member] the selection base"):
   * every click-driven selection from FluxCanvas (a node/edge/sketch
   * click, or a segment drill-in) routes through here instead of raw
   * setSelection, so a member that belongs to a persisted group gets
   * expanded to the whole group's multi-selection -- UNLESS that
   * exact group is already the current selection, in which case this
   * click drills into the one member clicked (mirrors the existing
   * sketch-segment drill-in convention exactly: click selects the
   * whole thing, click again drills into the specific part). Marquee/
   * quick-select-built multi selections never pass through here (they
   * already arrive as {type:'multi'} with no groupId), so they're
   * untouched by this. */
  function handleSelect(next: Selection | null): void {
    if (next && (next.type === 'node' || next.type === 'edge' || next.type === 'sketch')) {
      const groupId =
        next.type === 'node'
          ? groupRegistry.groupOfNode(next.id)
          : next.type === 'edge'
            ? groupRegistry.groupOfEdge(next.id)
            : groupRegistry.groupOfSketch(next.id);
      if (groupId) {
        const alreadyThisGroup = selection?.type === 'multi' && selection.groupId === groupId;
        if (!alreadyThisGroup) {
          const def = groupRegistry.get(groupId);
          if (def) {
            updateSelection({ type: 'multi', nodeIds: def.nodeIds, edgeIds: def.edgeIds, sketchIds: def.sketchIds, groupId });
            return;
          }
        }
        // Already the selected group (or its def somehow vanished) --
        // fall through to select the specific member clicked.
      }
    }
    updateSelection(next);
  }

  const deleteSelectionRef = useRef<() => void>(() => {});
  deleteSelectionRef.current = handleDeleteSelection;

  function handleDeleteSelection(): void {
    if (!selection) return;
    if (selection.type === 'node') {
      deleteNodeCascade(selection.id);
    } else if (selection.type === 'multi') {
      for (const nodeId of selection.nodeIds) deleteNodeCascade(nodeId);
      for (const edgeId of selection.edgeIds) deleteEdgeOnly(edgeId);
      for (const sketchId of selection.sketchIds) deleteSketchOnly(sketchId);
    } else if (selection.type === 'sketch') {
      deleteSketchOnly(selection.id);
    } else if (selection.type === 'annotation') {
      annotationLayer.remove(selection.id);
    } else {
      deleteEdgeOnly(selection.id);
    }
    pruneSceneLayouts();
    updateSelection(null);
  }

  /** Duplicate tool (FBP014, 2026-09-05) — clones every node in the
   * current selection (a single 'node', or every member of a
   * 'multi'), offset by a few grid cells so the copies never land
   * exactly on top of their originals. Edges/sketches aren't
   * duplicable in this first pass. Preserves any edge whose BOTH
   * endpoints are inside the duplicated set (a duplicated sub-graph
   * keeps its own internal wiring); an edge crossing OUT of the set
   * is simply not copied, same "external connections don't carry
   * over" spirit as everything else that clones rather than moves.
   * Hard-blocks the whole duplicate (nothing created) if any copy
   * would land on an existing node — same convention as placement/
   * move everywhere else, rather than dropping some copies and not
   * others. */
  function handleDuplicateSelection(): void {
    if (!selection) return;
    const sourceIds = selection.type === 'multi' ? selection.nodeIds : selection.type === 'node' ? [selection.id] : [];
    if (sourceIds.length === 0) return;

    const offset = gridSpacing * 3;
    const candidates = new Map<NodeId, Point>();
    for (const nodeId of sourceIds) {
      const pos = floorLayout.getNodePosition(nodeId);
      if (pos) candidates.set(nodeId, { x: pos.x + offset, y: pos.y + offset });
    }
    for (const candidate of candidates.values()) {
      if (floorLayout.wouldOverlap(candidate, sourceIds)) {
        flashMessage("Can't duplicate — there's no room next to the selection.");
        return;
      }
    }

    const copiedBooks = sourceIds.filter((id) => graph.getNode(id)?.kind === 'orderbook').length;
    if (copiedBooks > 0 && orderBooks().length + copiedBooks > MAX_ORDER_BOOKS) {
      flashMessage(`Can't duplicate — a board holds up to ${MAX_ORDER_BOOKS} Order Books, one per company.`);
      return;
    }

    const idMap = new Map<NodeId, NodeId>();
    const newIds: NodeId[] = [];
    for (const oldId of sourceIds) {
      const node = graph.getNode(oldId);
      const pos = candidates.get(oldId);
      if (!node || !pos) continue;
      const newId = `user-node-${nextIdRef.current++}`;
      // Deep-copy config defensively — every config field is JSON-
      // safe (design doc §4.4), and this guarantees editing the copy
      // (e.g. a sorter's rules array) never mutates the original's
      // config through a shared reference.
      graph.addNode({ id: newId, kind: node.kind, config: { ...JSON.parse(JSON.stringify(node.config)), ...(node.kind === 'orderbook' ? newListing() : {}) }, ...(node.initiallyHidden ? { initiallyHidden: true } : {}) });
      floorLayout.setNodePosition(newId, pos);
      skinConfig.setNodeSound(newId, skinConfig.getNodeSound(oldId));
      skinConfig.setNodeSoundVolume(newId, skinConfig.getNodeSoundVolume(oldId));
      skinConfig.setNodeMotion(newId, skinConfig.getNodeMotion(oldId));
      idMap.set(oldId, newId);
      newIds.push(newId);
    }

    for (const edge of graph.getAllEdges()) {
      const newSource = idMap.get(edge.source);
      const newTarget = idMap.get(edge.target);
      // Only an edge that was already in the graph BEFORE this loop
      // added any new nodes/edges can match here — idMap only maps
      // original ids, so a freshly-created duplicate edge (whose
      // source/target are new ids, absent from idMap) is never
      // mistaken for one to duplicate again.
      if (!newSource || !newTarget) continue;
      const newEdgeId = `user-edge-${nextIdRef.current++}`;
      // 2026-09-10 ("the ports are named according to compass"): the
      // duplicated nodes sit at new positions, so this auto-picks
      // fresh anchors rather than reusing the original edge's —
      // copying the OLD edge.sourcePort/targetPort here (pre-existing
      // behavior) would silently mismatch whatever side actually got
      // picked. Same "curve first, then read back the real anchor"
      // order as handleCreateEdge above.
      floorLayout.setEdgeCurve(newEdgeId, newSource, newTarget, floorLayout.getEdgeBow(edge.id));
      floorLayout.setEdgeRouteKind(newEdgeId, floorLayout.getEdgeRouteKind(edge.id));
      const newAnchors = floorLayout.getEdgeAnchors(newEdgeId);
      graph.addEdge({
        id: newEdgeId,
        source: newSource,
        target: newTarget,
        sourcePort: newAnchors?.sourceAnchor ?? edge.sourcePort,
        targetPort: newAnchors?.targetAnchor ?? edge.targetPort,
        flowRate: edge.flowRate,
        active: edge.active,
        ...(edge.initiallyHidden ? { initiallyHidden: true } : {}),
        ...(edge.exchange ? { exchange: { ...edge.exchange } } : {}),
        // Bug fix (2026-09-18 — Falcon, after duplicating a docked
        // pair: "the wire path from counter node seems flowing item
        // ... the docking thing ... shape between docked nodes was
        // now gone"): edgeKind/docked (and the other per-edge
        // cosmetic/physics flags below) were never copied here, only
        // flowRate/active — so a duplicated `dock` edge silently
        // became a plain 'item' edge. Every dock-specific behavior
        // (FluxCanvas's seam render instead of a conveyor, skipping
        // it in the item-token render pass, spacingEnabled's
        // exclusion) keys off `edgeKind === 'dock'` alone, so losing
        // that one field on the copy was enough to make it render
        // like an ordinary path — items visibly animating across it —
        // instead of the seam it was duplicated FROM. The duplicated
        // nodes are a uniform translation of the originals (same
        // relative offset), so a docked pair stays exactly as flush
        // in the copy as it was in the original; it was only ever the
        // EDGE's own flags that got dropped, not the geometry.
        edgeKind: edge.edgeKind,
        docked: edge.docked,
        respectItemSize: edge.respectItemSize,
        speedLocked: edge.speedLocked,
        lockedSpeed: edge.lockedSpeed,
      });
      skinConfig.setEdgeSkin(newEdgeId, skinConfig.getEdgeSkin(edge.id));
    }

    updateSelection(newIds.length === 1 ? { type: 'node', id: newIds[0]! } : { type: 'multi', nodeIds: newIds, edgeIds: [], sketchIds: [] });
  }

  /** FBP016 (2026-09-06, "flip(horisontally,vertically) ...
   * (path and sketches only)"): mirrors the selected path/sketch's
   * INTERIOR curve points across its own bounding-box center axis --
   * its two true endpoints (a path's node-anchored ends, a sketch's
   * pinned/floating ends) never move. A dead-straight (no bend at
   * all) path/sketch has nothing to mirror, so this is a harmless
   * no-op for one. Click-to-apply, same convention as Duplicate --
   * no drag gesture needed since the transform is fully determined
   * by the shape's own current geometry. */
  function handleFlipSelection(axis: 'horizontal' | 'vertical'): void {
    if (!selection) return;
    if (selection.type === 'edge') {
      const ends = floorLayout.getEdgeEndpoints(selection.id);
      if (!ends) return;
      const interior = floorLayout.getEdgeReshapePoints(selection.id);
      if (interior.length === 0) return;
      const center = shapeCenter([ends.from, ends.to, ...interior]);
      floorLayout.setEdgeReshapePoints(selection.id, flipPoints(interior, center, axis));
    } else if (selection.type === 'sketch') {
      const sketch = sketchLayer.get(selection.id);
      if (!sketch) return;
      const interior = getSketchReshapePoints(sketch);
      if (interior.length === 0) return;
      const center = shapeCenter(sketch.points);
      sketchLayer.update(selection.id, applySketchReshapePoints(sketch, flipPoints(interior, center, axis)));
    }
  }

  /** FBP016 (2026-09-06, "use multiselect then those will get group
   * into one group as a local group"): folds the current multi
   * selection into a new persisted GroupRegistry entry. Refuses (with
   * a flashed reason, same silent-rejection convention as everything
   * else) if any member already belongs to a DIFFERENT group rather
   * than silently stealing it away -- a marquee/quick-select drag can
   * scoop up members of an existing group without ever going through
   * handleSelect's single-click interception, so this has to check
   * for itself. */
  function handleGroupSelection(): void {
    if (!selection || selection.type !== 'multi' || selection.groupId) return;
    const { nodeIds, edgeIds, sketchIds } = selection;
    const total = nodeIds.length + edgeIds.length + sketchIds.length;
    if (total < 2) return;
    const conflicting = new Set<string>();
    for (const id of nodeIds) {
      const g = groupRegistry.groupOfNode(id);
      if (g) conflicting.add(g);
    }
    for (const id of edgeIds) {
      const g = groupRegistry.groupOfEdge(id);
      if (g) conflicting.add(g);
    }
    for (const id of sketchIds) {
      const g = groupRegistry.groupOfSketch(id);
      if (g) conflicting.add(g);
    }
    if (conflicting.size > 0) {
      flashMessage('Some of these already belong to another group — ungroup them first.');
      return;
    }
    const id = `group-${nextIdRef.current++}`;
    groupRegistry.create(id, nodeIds, edgeIds, sketchIds);
    updateSelection({ type: 'multi', nodeIds, edgeIds, sketchIds, groupId: id });
  }

  /** FBP016 (2026-09-06, "ungroup/explode reverting the group into as
   * before regardless of other modifications"): dissolves the
   * selected group's STRUCTURE only -- every member keeps whatever
   * position/edits it picked up while grouped, and stays selected
   * afterward as a plain (no longer persisted) multi selection. */
  function handleUngroupSelection(): void {
    if (!selection || selection.type !== 'multi' || !selection.groupId) return;
    groupRegistry.dissolve(selection.groupId);
    updateSelection({ type: 'multi', nodeIds: selection.nodeIds, edgeIds: selection.edgeIds, sketchIds: selection.sketchIds });
  }

  const orderBooks = () => graph.getAllNodes().filter((n) => n.kind === 'orderbook');
  /** The company a new Order Book lists: one no other book has. */
  const newListing = () => nextCompany(orderBooks().map((n) => n.config.symbol));

  function handlePlaceNode(kind: NodeKind, worldPoint: Point): void {
    // Falcon, 2026-09-05: "dont allow overlapping of nodes and paths
    // ... even creating new node it will hardblock if attempted or
    // cause overlapping" -- same silent-rejection convention as the
    // port-capacity checks below (handleCreateEdge): a placement that
    // would land on top of an existing node simply doesn't happen,
    // rather than landing there and needing a correction afterward.
    if (floorLayout.wouldOverlap(worldPoint)) {
      flashMessage("Can't place there \u2014 it would overlap another node.");
      return;
    }
    if (kind === 'orderbook' && orderBooks().length >= MAX_ORDER_BOOKS) {
      flashMessage(`A board holds up to ${MAX_ORDER_BOOKS} Order Books, one per company.`);
      return;
    }
    const id = `user-node-${nextIdRef.current++}`;
    graph.addNode({ id, kind, config: { ...defaultConfigFor(kind), ...(kind === 'orderbook' ? newListing() : {}), ...(kind === 'station' ? { sector } : {}) } });
    // A home or elevator placed against a building joins it.
    const others = piecesOf(
      graph.getAllNodes().flatMap((n) => (n.id !== id && n.kind === 'station' ? [{ id: n.id, position: floorLayout.getNodePosition(n.id)!, config: n.config }] : [])),
    );
    const piece = kind === 'station' && sector !== 'agricultural';
    const snapped = piece ? snapPiece({ id, position: worldPoint, lift: sector === 'elevator' }, others) : undefined;
    floorLayout.setNodePosition(id, snapped ?? worldPoint);
    updateSelection({ type: 'node', id });
    setPlacementKind(null);
  }

  function handleCreateEdge(
    sourceNodeId: NodeId,
    targetNodeId: NodeId,
    explicitAnchors?: { sourceAnchor?: number; targetAnchor?: number },
    style?: EdgeStyle,
    returning = false,
  ): EdgeId | undefined {
    // Per-socket wiring (Falcon, 2026-09-03): max 8 paths per node,
    // one per octagon side. Falcon, 2026-09-05 ("snap on those
    // dots"): when the drag targeted one SPECIFIC dot, check that
    // exact dot instead of "does this node have ANY free slot" — a
    // deliberately-targeted taken dot rejects the whole connection
    // rather than falling back to a different one. Checked BEFORE
    // creating anything so a rejection never leaves a logic-layer
    // edge with no floor-layer curve to render.
    const sourceBlocked =
      explicitAnchors?.sourceAnchor !== undefined
        ? floorLayout.isAnchorOccupied(sourceNodeId, explicitAnchors.sourceAnchor)
        : !floorLayout.hasFreeAnchorSlot(sourceNodeId);
    const targetBlocked =
      explicitAnchors?.targetAnchor !== undefined
        ? floorLayout.isAnchorOccupied(targetNodeId, explicitAnchors.targetAnchor)
        : !floorLayout.hasFreeAnchorSlot(targetNodeId);
    if (sourceBlocked || targetBlocked) {
      flashMessage(
        explicitAnchors?.sourceAnchor !== undefined || explicitAnchors?.targetAnchor !== undefined
          ? 'That connection point is already taken.'
          : 'That node already has all 8 connection points in use.',
      );
      return undefined;
    }

    // Per-kind "nature" caps (Falcon, 2026-09-03: a source only ever
    // has one output) — also checked before creating anything, same
    // silent-rejection style as the anchor cap above.
    const sourceNode = graph.getNode(sourceNodeId);
    const targetNode = graph.getNode(targetNodeId);
    if (!sourceNode || !targetNode) return undefined;
    const marketError =
      marketWiringError(sourceNode.kind, targetNode.kind) ??
      progressWiringError(sourceNode, targetNode, graph.inputEdges(targetNodeId)) ??
      collectorWiringError(sourceNode, targetNode, { node: (id) => graph.getNode(id), inputs: (id) => graph.inputEdges(id) }, isTrackableKind);
    if (marketError) {
      flashMessage(marketError);
      return undefined;
    }

    // Copper-path wiring rule (design doc §5.5, 2026-09-09 follow-up):
    // checked BEFORE the generic port-capacity caps below, since it's
    // a more fundamental "these two kinds can't connect at all" rule,
    // not a counting one. Symmetric — direction never matters.
    const touchesSensor = sourceNode.kind === 'sensor' || targetNode.kind === 'sensor';
    if (touchesSensor && (!isCopperCompatible(sourceNode.kind) || !isCopperCompatible(targetNode.kind))) {
      flashMessage('A Sensor only connects via a copper path, to another Sensor or a Gate.');
      return undefined;
    }
    if (isCommandOnlyTarget(targetNode.kind) && sourceNode.kind !== 'command') {
      flashMessage(`A ${targetNode.kind} only accepts an incoming connection from a Command node.`);
      return undefined;
    }
    // 2026-09-14 bug fix (see sensorMustRouteThroughCommand's own doc
    // comment): a Gate/Counter's real physical input is fair game for
    // any ordinary node — only a Sensor is barred from driving one
    // directly, the actual rule isCommandOnlyTarget used to (over-)
    // enforce for these two kinds.
    if (sensorMustRouteThroughCommand(targetNode.kind) && sourceNode.kind === 'sensor') {
      flashMessage(`A Sensor can't drive a ${targetNode.kind} directly — wire it through a Command node instead.`);
      return undefined;
    }
    const touchesCommand = sourceNode.kind === 'command' || targetNode.kind === 'command';
    if (touchesCommand) {
      const other = sourceNode.kind === 'command' ? targetNode : sourceNode;
      if (!isCommandCompatible(other.kind)) {
        flashMessage('A Command node connects to a Sensor, and to a Source, Gate, Counter, Time, Order Book, Market Agent, Account, Yield, Debt or Sink.');
        return undefined;
      }
    }

    // Wire-vs-path output capacity (2026-09-11, Source's split slot —
    // see portCapacity.ts's `maxWireOutputs` doc comment): the same
    // touchesSensor/isCommandOnlyTarget/touchesCommand booleans that
    // decide edgeKind further down also decide which output bucket
    // this NEW edge would actually count against.
    // Operation's own connectivity rule (build prompt "Operation
    // Node," 2026-09-17) — checked alongside the Sensor/Command
    // copper rules above, same "closed, easy-to-extend list" shape.
    // A graph, or a collector gathering readings for one: both only listen.
    const isObserver = targetNode.kind === 'progress' || targetNode.kind === 'collector';
    const touchesOperation = !isObserver && (sourceNode.kind === 'operation' || targetNode.kind === 'operation');
    if (touchesOperation && (!isOperationCompatible(sourceNode.kind) || !isOperationCompatible(targetNode.kind))) {
      flashMessage('An Operation node only connects via a copper wire, to a Counter, a Buffer, a Source, a Time node, another Operation node, or a Sensor.');
      return undefined;
    }

    const willBeWireEdge = touchesSensor || isCommandOnlyTarget(targetNode.kind) || touchesCommand || touchesOperation || isObserver;

    // Manual "Wire" arm (2026-09-11 follow-up — Falcon: "why i still
    // cant see a wire option in paths", confirmed via AskUserQuestion:
    // "Add a manual Wire tool"): armedEdgeStyle can now be 'copper'
    // itself, drawn straight from the Ribbon's Paths group just like
    // Trace/Conveyor/etc. — but copper is still only ever a REAL
    // signal edge, never a cosmetic paint job (see EdgeSkinFields'
    // own "Copper isn't offered as a free pick" comment). If the pair
    // being dragged isn't actually wire-eligible, reject here instead
    // of falling through to the generic `style` branch below, which
    // would otherwise silently create a plain item edge wearing the
    // copper skin.
    if (style === 'copper' && !willBeWireEdge) {
      flashMessage('A wire can only connect a Sensor, Gate, Command, Counter, Time, or Source to a compatible node.');
      return undefined;
    }

    const targetCap = getPortCapacity(targetNode.kind);
    const outCap = applicableOutputCap(sourceNode.kind, willBeWireEdge);
    if (!isSideLink(sourceNode.kind, targetNode.kind) && outCap !== undefined && relevantOutputEdges(sourceNode.kind, ownOutputs(sourceNodeId), willBeWireEdge).length >= outCap) {
      flashMessage(
        `A ${sourceNode.kind} can only have ${outCap}${willBeWireEdge ? ' wire' : ''} output${outCap === 1 ? '' : 's'}.`,
      );
      return undefined;
    }
    if (targetCap.maxInputs !== undefined && !isMoodWire(sourceNode.kind, targetNode.kind) && inputSlotsTaken(graph, targetNodeId) >= targetCap.maxInputs) {
      flashMessage(`A ${targetNode.kind} can only accept ${targetCap.maxInputs} input${targetCap.maxInputs === 1 ? '' : 's'}.`);
      return undefined;
    }

    const id = `user-edge-${nextIdRef.current++}`;
    // Falcon, 2026-09-05: every new path now starts linear (bow=0),
    // not the old gentle-curve default. Floor-layer only — safe to
    // call before the GraphModel edge exists (2026-09-10, "the ports
    // are named according to compass"): picking the curve FIRST is
    // what lets sourcePort/targetPort below be set to whichever
    // anchor actually got picked (auto, or `explicitAnchors` when the
    // drag targeted one specific dot) instead of a hardcoded 0 that
    // ignored which physical side the wire was drawn from. The anchor
    // checks above already guarantee this succeeds.
    floorLayout.setEdgeCurve(id, sourceNodeId, targetNodeId, 0, explicitAnchors);
    // New wiring is circuit-board (PCB) routed by default; the properties
    // panel's Route style switches a path back to a Bezier curve.
    floorLayout.setEdgeRouteKind(id, 'pcb');
    const pickedAnchors = floorLayout.getEdgeAnchors(id);
    graph.addEdge({
      id,
      source: sourceNodeId,
      target: targetNodeId,
      sourcePort: pickedAnchors?.sourceAnchor ?? 0,
      targetPort: pickedAnchors?.targetAnchor ?? 0,
      flowRate: 0.15,
      active: true,
    });
    if (willBeWireEdge) {
      // Copper-path wiring rule (design doc §5.5), extended 2026-09-10
      // to a Sensor->Source/Gate/Counter/Time edge too (isCommandOnlyTarget), and again
      // the same day to any edge touching a Command node (Command's
      // own ports are copper-path-only, same as Sensor's): not a
      // style choice — every Sensor connection IS a signal edge,
      // styled copper, overriding whatever style tool happened to be
      // armed.
      graph.setEdgeKind(id, 'signal');
      // A wire into a graph with numbered ports plugs into its first free port.
      if (isObserver && portsModeOf(targetNode.config)) {
        const live = new Set(graph.inputEdges(targetNodeId).map((e) => e.id));
        const aimed = pickedAnchors && pickedAnchors.targetAnchor >= FIRST_PORT_DOT ? pickedAnchors.targetAnchor - FIRST_PORT_DOT : undefined;
        graph.updateNodeConfig(targetNodeId, { ports: bindEdgeToPort(graphPortsOf(targetNode.config), id, live, aimed) });
      }
      skinConfig.setEdgeSkin(id, { style: 'copper' });
      if (style) setArmedEdgeStyle(null);
    } else if (style) {
      // Falcon, 2026-09-05: "I want to draw the selected path directly
      // ... no need to draw or sketch first" -- FluxCanvas's armed-style
      // drag-to-create gesture passes the armed style straight through
      // here, tagged onto the same new edge in one call, then disarms
      // -- the same one-shot arm-then-act convention placement/sketch/
      // apply-style-to-an-existing-edge all already follow.
      skinConfig.setEdgeSkin(id, { style });
      setArmedEdgeStyle(null);
    } else {
      // A plain Shift+drag draws a visible circuit-board trace.
      skinConfig.setEdgeSkin(id, { style: 'trace' });
    }
    // A two-lane route is a pair: this edge, and one back drawn beside it.
    if (twoLaneArmed && !returning && !willBeWireEdge) {
      const back = handleCreateEdge(targetNodeId, sourceNodeId, undefined, style, true);
      if (back) graph.getEdge(back)!.laneOf = id;
      setTwoLaneArmed(false);
    }
    updateSelection({ type: 'edge', id });
    return id;
  }

  /** A node's outputs, leaving out the links that take none of its output
   * slots (Progress Graph links, margin repayment paths). */
  function ownOutputs(nodeId: NodeId) {
    return graph.outputEdges(nodeId).filter((e) => !isSideEdge(e, (id) => graph.getNode(id)));
  }

  /** Docking (design doc §5.6, 2026-09-09 — "attaching the node
   * without needing to add a path in between ... it will act and
   * behave like a single unit"): finalizes the drag-to-snap dock
   * FluxCanvas proposed on release (it already found the nearest
   * compatible free slot; this re-validates before touching anything,
   * same "FluxCanvas proposes, App.tsx owns the real mutation +
   * rejection checks" split every other gesture here follows).
   *
   * Direction (fixed 2026-09-09 after Falcon hit this live — see the
   * commit note): a "stationary = source" default was tried first and
   * turned out actively wrong the very first time it mattered. A Gate
   * ALREADY wired to a Sink (its one real physical output) got docked
   * to a Buffer with the dock ALSO landing as one of the Gate's
   * outputs — gate.ts's onItemArrival has no per-port routing at all
   * (`outputEdges.find(e => e.active && e.edgeKind !== 'signal')`, no
   * sourcePort check, unlike buffer/mixer/merger), so a Gate with TWO
   * real outputs is genuinely ambiguous, not just untidy: whichever
   * edge the array happens to return first is where every item goes,
   * and the Gate's physical INPUT side was left with nothing feeding
   * it at all — "nothing goes through," exactly as reported, not a
   * cosmetic glitch.
   *
   * So when one side is a Gate, direction is now derived from
   * whichever of the Gate's two physical sides is still actually
   * open, not from which node happened to be dragged:
   *  - Gate already has a real (non-signal) OUTPUT elsewhere → it's
   *    clearly acting as an out-gate already; the dock must feed
   *    INTO it (Buffer becomes source).
   *  - Gate already has a real INPUT elsewhere → it's an in-gate
   *    already; the dock must be its output (Gate becomes source).
   *  - Neither yet (a freshly placed Gate) → falls back to the
   *    original "stationary = source" guess, since there's genuinely
   *    no signal to read yet — still correctable via DockSection's
   *    "Flip direction" if it guesses wrong.
   *
   * Extended §5.7 (2026-09-09 follow-up) for the two new dockable
   * pairs: a Silo↔Silo dock has no equivalent physical-side ambiguity
   * to read (a Buffer can legitimately have several real outputs at
   * once, disambiguated by sourcePort — see buffer.ts's tryDrain — so
   * it never hits the single-real-output problem Gate has), so it
   * just keeps the plain stationary/dragged default. A Silo↔Sensor
   * dock is NOT an item edge at all and has its own fixed rule instead
   * of a heuristic: the Silo is ALWAYS the edge's source and the
   * Sensor ALWAYS its target, regardless of which node was physically
   * dragged, because "ingoing to the Sensor names the watched node"
   * (sensor.ts's watchedNodeIds) — docking a Sensor onto a Silo should
   * always mean "watch this Silo," never "command this Silo" (a
   * Buffer has no `open` state for a signal to drive anyway).
   *
   * Extended 2026-09-10 for Counter's three new dock pairs (Falcon,
   * via AskUserQuestion: "Source, Sensor, and Buffer/Silo too"):
   * Counter<->Sensor generalizes the Silo<->Sensor rule above for
   * free (nothing there actually checked "buffer" specifically).
   * Counter<->Source has its own fixed rule, even simpler than Gate's
   * heuristic: Source structurally can NEVER be a dock's target (it
   * has no real physical input at all), so it's always the source
   * side. Counter<->Buffer reuses Gate<->Buffer's own already-wired-
   * side heuristic, since Counter shares Gate's "exactly one real in,
   * one real out, no per-port routing" shape.
   *
   * Extended again 2026-09-10, same session, for Command<->Counter
   * (Falcon, after asking why a Sensor+Command pair stopped a Source:
   * "i want it to count only role and can manually be resetable or by
   * a command when docked with command"): same fixed direction as
   * Command<->Source — Command is always the edge source, Counter
   * always the target, no ambiguity to read. */
  function handleDockNodes(movingNodeId: NodeId, targetNodeId: NodeId, dir: number): void {
    const movingNode = graph.getNode(movingNodeId);
    const targetNode = graph.getNode(targetNodeId);
    if (!movingNode || !targetNode) return;
    if (!isDockCompatible(movingNode.kind, targetNode.kind)) return; // defensive -- FluxCanvas already filtered this

    const gateId = movingNode.kind === 'gate' ? movingNodeId : targetNode.kind === 'gate' ? targetNodeId : undefined;
    // Kind-checked (2026-09-11 fix, found while adding Command<->Gate
    // docking): this used to be purely positional — "whichever side
    // ISN'T the gate" — which was harmless back when Gate could only
    // ever dock with a Buffer, but would have mis-classified a
    // Command<->Gate dock as a Gate<->Buffer one (running the physical
    // in/out heuristic below against a Command, which has no physical
    // ports at all) now that Command is also a valid Gate dock partner.
    // Same "compute the other side, then check its ACTUAL kind" pattern
    // counterOtherKind/commandOtherKind below already use.
    const gateOtherId = gateId === movingNodeId ? targetNodeId : gateId === targetNodeId ? movingNodeId : undefined;
    const gateOtherKind = gateOtherId !== undefined ? graph.getNode(gateOtherId)?.kind : undefined;
    const bufferId = gateId !== undefined && gateOtherKind === 'buffer' ? gateOtherId : undefined;
    const sensorId = movingNode.kind === 'sensor' ? movingNodeId : targetNode.kind === 'sensor' ? targetNodeId : undefined;
    // Named `siloId` from the original Silo<->Sensor-only pair, kept
    // as-is (2026-09-10 follow-up: Counter<->Sensor is now ALSO a
    // signal dock, and generalizes here for free — this was already
    // just "whichever node is docking to the Sensor," buffer or
    // counter; sensor.ts's watchedNodeIds doesn't care whether it's
    // reading `queueLength` or `count` off the far end, only that the
    // edge points the right direction).
    const siloId = sensorId === movingNodeId ? targetNodeId : sensorId === targetNodeId ? movingNodeId : undefined;
    const isSiloSensorDock = sensorId !== undefined && siloId !== undefined;

    // Counter<->Source / Counter<->Buffer (2026-09-10 follow-up): both
    // are real ITEM docks, never signal — a Counter<->Sensor dock is
    // signal, but that's isSiloSensorDock above already, generically.
    const counterId = movingNode.kind === 'counter' ? movingNodeId : targetNode.kind === 'counter' ? targetNodeId : undefined;
    const counterOtherId = counterId === movingNodeId ? targetNodeId : counterId === targetNodeId ? movingNodeId : undefined;
    const counterOtherKind = counterOtherId !== undefined ? graph.getNode(counterOtherId)?.kind : undefined;
    const isCounterSourceDock = counterId !== undefined && counterOtherKind === 'source';
    const isCounterBufferDock = counterId !== undefined && counterOtherKind === 'buffer';

    // Command<->Sensor / Command<->Source (2026-09-10 follow-up, the
    // Command node — Falcon: "it is compatible only with wire and
    // dockable to source node and sensor node"): both are signal docks,
    // never item edges — command.ts has no onItemArrival, same
    // conservation rationale as Sensor's own fully-copper ports.
    const commandId = movingNode.kind === 'command' ? movingNodeId : targetNode.kind === 'command' ? targetNodeId : undefined;
    const commandOtherId = commandId === movingNodeId ? targetNodeId : commandId === targetNodeId ? movingNodeId : undefined;
    const commandOtherKind = commandOtherId !== undefined ? graph.getNode(commandOtherId)?.kind : undefined;
    // "Commanded" direction — the OPPOSITE of the "watched" convention
    // isSiloSensorDock/counter<->sensor use above: the Sensor is
    // always the edge SOURCE and Command always the TARGET, the same
    // direction Sensor already has wiring to Gate. Docking Command to
    // a Sensor does nothing TO the Sensor — this is purely Command's
    // input side (Falcon: "although command can be docked to a sensor
    // node but it wont do anything to sensor node unlike other node it
    // attach to").
    const isCommandSensorDock = commandId !== undefined && commandOtherKind === 'sensor';
    // Command is always the edge source, Source always the target — no
    // ambiguity to read either way, same as Counter<->Source above
    // (Source can never be an edge TARGET for a real item; one of its
    // two signal-input slots — portCapacity.ts's maxInputs bumped
    // again 1 -> 2, 2026-09-11 follow-up, for a second, independently
    // wireable reset-purposed Command — is what this dock fills; which
    // of the two slots doesn't matter structurally, since it's the
    // docked Command's own `verb` that decides what it does, not
    // which physical anchor it lands on).
    const isCommandSourceDock = commandId !== undefined && commandOtherKind === 'source';
    // Command<->Counter (2026-09-10, same-day follow-up — Falcon,
    // after asking why a Sensor+Command pair stopped a Source: "i want
    // it to count only role and can manually be resetable or by a
    // command when docked with command"): same direction as
    // Command<->Source above — Command is always the edge source,
    // Counter always the target. This fills Counter's NEW signal-only
    // input slot (portCapacity.ts, maxInputs bumped 1 -> 2), never its
    // real item one, so there's nothing to disambiguate the way
    // Counter<->Buffer's already-wired-side heuristic needs.
    const isCommandCounterDock = commandId !== undefined && commandOtherKind === 'counter';
    // Command<->Gate / Command<->Time (2026-09-11, Command role-split
    // finalization — "full dock support" so Command mirrors Buffer's
    // existing dock precedent for every target kind it can actuate).
    // Same direction as Command<->Source/Counter above: Command is
    // always the edge source, the target kind always the edge target
    // (Gate/Time can never legitimately be an edge SOURCE for a signal
    // — their whole role is receiving Command's verb/duration).
    const isCommandGateDock = commandId !== undefined && commandOtherKind === 'gate';
    const isCommandTimeDock = commandId !== undefined && commandOtherKind === 'time';
    const isCommandDock =
      isCommandSensorDock || isCommandSourceDock || isCommandCounterDock || isCommandGateDock || isCommandTimeDock;

    let edgeSourceId = targetNodeId;
    let edgeTargetId = movingNodeId;
    if (gateId !== undefined && bufferId !== undefined) {
      const gateHasRealOutput = graph.outputEdges(gateId).some((e) => e.edgeKind !== 'signal');
      const gateHasRealInput = graph.inputEdges(gateId).some((e) => e.edgeKind !== 'signal');
      if (gateHasRealOutput && !gateHasRealInput) {
        edgeSourceId = bufferId;
        edgeTargetId = gateId;
      } else if (gateHasRealInput && !gateHasRealOutput) {
        edgeSourceId = gateId;
        edgeTargetId = bufferId;
      }
      // else: both sides already wired, or neither is — fall back to
      // the stationary/dragged default set above.
    } else if (isSiloSensorDock) {
      edgeSourceId = siloId!;
      edgeTargetId = sensorId!;
    } else if (isCounterSourceDock) {
      // Source can never be an edge TARGET (0 real physical inputs by
      // construction — its one input slot is signal-only, see
      // isCommandOnlyTarget) so there's no ambiguity to read at all,
      // unlike Gate<->Buffer above: it's always the dock's source
      // side, Counter always its target, regardless of which node was
      // physically dragged.
      edgeSourceId = counterOtherId!;
      edgeTargetId = counterId!;
    } else if (isCounterBufferDock) {
      // Same "exactly one real in + one real out, no per-port routing"
      // ambiguity Gate<->Buffer already solves for Gate above —
      // counter.ts's onItemArrival has the identical "first active
      // non-signal edge" shape, so this reuses the same already-wired-
      // side heuristic instead of the plain stationary/dragged default
      // a Buffer<->Buffer dock uses (a Buffer, unlike Counter/Gate, CAN
      // legitimately have several real outputs at once, disambiguated
      // by sourcePort — see buffer.ts's tryDrain — so it never hits
      // this problem itself).
      const counterHasRealOutput = graph.outputEdges(counterId!).some((e) => e.edgeKind !== 'signal');
      const counterHasRealInput = graph.inputEdges(counterId!).some((e) => e.edgeKind !== 'signal');
      if (counterHasRealOutput && !counterHasRealInput) {
        edgeSourceId = counterOtherId!;
        edgeTargetId = counterId!;
      } else if (counterHasRealInput && !counterHasRealOutput) {
        edgeSourceId = counterId!;
        edgeTargetId = counterOtherId!;
      }
      // else: both sides already wired, or neither is — fall back to
      // the stationary/dragged default set above.
    } else if (isCommandSensorDock) {
      edgeSourceId = commandOtherId!;
      edgeTargetId = commandId!;
    } else if (isCommandSourceDock || isCommandCounterDock || isCommandGateDock || isCommandTimeDock) {
      edgeSourceId = commandId!;
      edgeTargetId = commandOtherId!;
    }
    // else (Silo↔Silo, or any future pair with nothing more specific
    // to say): the plain stationary/dragged default above stands.
    const edgeSourceNode = graph.getNode(edgeSourceId)!;
    const edgeTargetNode = graph.getNode(edgeTargetId)!;

    // Same wire-vs-path split as handleCreateEdge above — a dock
    // resolves to edgeKind 'signal' exactly when isSiloSensorDock or
    // isCommandDock fired (see this function's own edgeKind line
    // further down), so that's the wire-ness to check capacity with.
    const dockWillBeWireEdge = isSiloSensorDock || isCommandDock;
    const targetCap = getPortCapacity(edgeTargetNode.kind);
    const dockOutCap = applicableOutputCap(edgeSourceNode.kind, dockWillBeWireEdge);
    if (
      dockOutCap !== undefined &&
      relevantOutputEdges(edgeSourceNode.kind, ownOutputs(edgeSourceId), dockWillBeWireEdge).length >= dockOutCap
    ) {
      flashMessage(
        `Can't dock — a ${edgeSourceNode.kind} can only have ${dockOutCap}${dockWillBeWireEdge ? ' wire' : ''} output${dockOutCap === 1 ? '' : 's'}.`,
      );
      return;
    }
    if (targetCap.maxInputs !== undefined && graph.inputEdges(edgeTargetId).length >= targetCap.maxInputs) {
      flashMessage(
        `Can't dock — a ${edgeTargetNode.kind} can only accept ${targetCap.maxInputs} input${targetCap.maxInputs === 1 ? '' : 's'}.`,
      );
      return;
    }

    // Position (design doc §5.6, revised 2026-09-14 — Falcon: "i want
    // it to get or removed but still dock without having to snap to
    // its edge that close just enough to maintain the positioning or
    // normal positioning"): docking no longer force-relocates the
    // node onto dockedPosition's exact 2×NODE_RADIUS slot. The node
    // stays exactly where the drag released it — FluxCanvas's
    // onPointerUp already validated that spot against wouldOverlap
    // before ever proposing a dock (see its own comment there), so
    // there's nothing left to re-check or move here. `dockedPosition`
    // is still used by FloorLayout.nearestDockSlot purely to MEASURE
    // proximity (is the drop close enough to count as a dock at all),
    // never to relocate anything — that's the "normal positioning"
    // Falcon asked for: the anti-overlap floor is the only thing that
    // still constrains where a docked node can sit, same as any two
    // manually-placed nodes.
    const oppositeDir = (dir + 4) % 8; // octagon's 8 compass anchors, the far side facing back
    // `dir` is always the compass direction ON targetNodeId (the
    // stationary node FluxCanvas measured the slot from), regardless
    // of which of the two ends the gate-aware logic above chose as
    // the EDGE's source — so the anchor assigned to each node must be
    // looked up by which physical node it is, never assumed to line
    // up with source/target.
    const targetNodeAnchor = dir;
    const movingNodeAnchor = oppositeDir;
    const edgeSourceAnchor = edgeSourceId === targetNodeId ? targetNodeAnchor : movingNodeAnchor;
    const edgeTargetAnchor = edgeTargetId === targetNodeId ? targetNodeAnchor : movingNodeAnchor;

    const id = `user-edge-${nextIdRef.current++}`;
    // 2026-09-10 ("the ports are named according to compass"):
    // sourcePort/targetPort are now just the physical anchor each end
    // is docked at (edgeSourceAnchor/edgeTargetAnchor, already worked
    // out above) — this alone is what used to need the old
    // "sourceHasRealOutputAtPort0 -> dockSourcePort 0-or-1" dodge:
    // since every anchor on a node is unique by construction (8-socket
    // cap, checked earlier in this function), a docked edge can never
    // collide with another real output's port again, whatever number
    // it happens to be.
    graph.addEdge({
      id,
      source: edgeSourceId,
      target: edgeTargetId,
      sourcePort: edgeSourceAnchor,
      targetPort: edgeTargetAnchor,
      flowRate: DOCK_FLOW_RATE,
      active: true,
      // Silo↔Sensor (or, as of 2026-09-10, Counter↔Sensor and, same
      // day's Command follow-up, Command↔Sensor/Command↔Source) is a
      // copper/signal connection, never a real item edge (neither a
      // Sensor nor a Command has an onItemArrival — see
      // portCapacity.ts) — every other dockable pair, Counter↔Source
      // and Counter↔Buffer included, keeps the original huge-flowRate
      // item-edge treatment. `docked: true` marks BOTH as a rigid
      // attachment for FluxCanvas's group-move and PropertiesPanel's
      // DockSection regardless of which edgeKind it ends up with (see
      // that field's own doc comment in types.ts).
      edgeKind: isSiloSensorDock || isCommandDock ? 'signal' : 'dock',
      docked: true,
    });
    floorLayout.setEdgeCurve(id, edgeSourceId, edgeTargetId, 0, {
      sourceAnchor: edgeSourceAnchor,
      targetAnchor: edgeTargetAnchor,
    });
    if (isSiloSensorDock || isCommandDock) {
      // Same copper-path skin every hand-drawn Sensor connection gets
      // (handleCreateEdge) — a docked Silo↔Sensor or Command↔Sensor/
      // Command↔Source pair should look exactly like a short copper
      // wire, not a physical conveyor.
      skinConfig.setEdgeSkin(id, { style: 'copper' });
    }
    updateSelection({ type: 'node', id: movingNodeId });
    flashMessage(`Docked ${edgeTargetNode.kind} to ${edgeSourceNode.kind}.`);
  }

  // NODES, PATHS, Sketch, Multi-select and Pan arming are all
  // mutually exclusive — arming one clears every other, so the
  // canvas's pointer state machine never has to decide which one
  // wins (FBP014, 2026-09-05: folded Multi-select/Pan into the same
  // pattern already established for the first three).
  function handleArmStation(next: Sector): void {
    const same = placementKind === 'station' && sector === next;
    setSector(next);
    handleArmNodeKind(same ? null : 'station');
  }

  function handleArmNodeKind(kind: NodeKind | null): void {
    setArmedEdgeStyle(null);
    setSketchArmed(false);
    setMultiSelectArmed(false);
    setMoveArmed(false);
    setRotateArmed(false);
    setMeasureArmed(false);
    setPlacementKind(kind);
  }

  function handleArmEdgeStyle(style: EdgeStyle | null): void {
    setPlacementKind(null);
    setSketchArmed(false);
    setMultiSelectArmed(false);
    setMoveArmed(false);
    setRotateArmed(false);
    setMeasureArmed(false);
    setTwoLaneArmed(false);
    setArmedEdgeStyle(style);
  }

  function handleArmTwoLane(): void {
    handleArmEdgeStyle(twoLaneArmed ? null : 'conveyor');
    setTwoLaneArmed(!twoLaneArmed);
  }

  function handleArmSketch(armed: boolean): void {
    setPlacementKind(null);
    setArmedEdgeStyle(null);
    setMultiSelectArmed(false);
    setMoveArmed(false);
    setRotateArmed(false);
    setMeasureArmed(false);
    setSketchArmed(armed);
  }

  function handleArmMultiSelect(armed: boolean): void {
    setPlacementKind(null);
    setArmedEdgeStyle(null);
    setSketchArmed(false);
    setMoveArmed(false);
    setRotateArmed(false);
    setMeasureArmed(false);
    setMultiSelectArmed(armed);
    setQuickSelectFilter('nodes');
  }

  /** FBP016 (2026-09-06): Move/Rotate -- replaces handleArmPan's old
   * slot in the same mutual-exclusion pattern (arming one clears
   * every other tool, including each other). */
  function handleArmMove(armed: boolean): void {
    setPlacementKind(null);
    setArmedEdgeStyle(null);
    setSketchArmed(false);
    setMultiSelectArmed(false);
    setRotateArmed(false);
    setMeasureArmed(false);
    setMoveArmed(armed);
  }

  function handleArmRotate(armed: boolean): void {
    setPlacementKind(null);
    setArmedEdgeStyle(null);
    setSketchArmed(false);
    setMultiSelectArmed(false);
    setMoveArmed(false);
    setMeasureArmed(false);
    setRotateArmed(armed);
  }

  /** TOOLS tab's Measure tool (Falcon, 2026-09-14) -- same mutual-
   * exclusion pattern as every arm-then-act tool above. */
  function handleArmMeasure(armed: boolean): void {
    setPlacementKind(null);
    setArmedEdgeStyle(null);
    setSketchArmed(false);
    setMultiSelectArmed(false);
    setMoveArmed(false);
    setRotateArmed(false);
    setMeasureArmed(armed);
  }

  /** Multi-select's hover flyout (2026-09-05, Falcon: "when i hover
   * over to multiselect i want it to have a secondary popup
   * selection such as all (select all), paths only, nodes only,
   * sketches only, (soon possible others)"). First built as an
   * immediate global select of every item of that kind project-wide;
   * Falcon corrected that same day after trying it: "the multiselect
   * is the selection base on the highlighted area or selected area"
   * -- none of the four options reach out and grab everything
   * project-wide. Each just arms Multi-select scoped to a kind (or,
   * for "Select all", no kind restriction at all) -- the user's own
   * next marquee drag decides the area, and only what actually falls
   * inside that box, of the armed kind(s), joins the selection. */
  function handleQuickSelect(kind: 'all' | 'nodes' | 'paths' | 'sketches'): void {
    updateSelection(null);
    handleArmMultiSelect(true);
    setQuickSelectFilter(kind);
  }

  function handleApplyEdgeStyle(edgeId: EdgeId, style: EdgeStyle): void {
    // Manual-"Wire"-arm guard (2026-09-11 follow-up), restyle side:
    // clicking an EXISTING path while 'copper' is armed must not
    // repaint a plain item edge to look like a signal edge — only an
    // edge that's actually `edgeKind: 'signal'` may wear copper. Every
    // other style stays freely applicable to any edge, same as ever.
    if (style === 'copper' && graph.getEdge(edgeId)?.edgeKind !== 'signal') {
      flashMessage("Can't restyle — Wire only applies to an actual signal connection, not a real item path.");
      setArmedEdgeStyle(null);
      return;
    }
    skinConfig.setEdgeSkin(edgeId, { style });
    setArmedEdgeStyle(null);
  }

  /** INSERT tab (Falcon, 2026-09-09): drag an icon OR the plain
   * "Text" tool from the ribbon and drop it on the canvas to place a
   * free-floating annotation there — no simulation meaning, purely
   * explanatory. Selects the new annotation so its label can be typed
   * right away. */
  function handleDropAnnotation(
    payload:
      | { kind: 'icon'; icon: AnnotationIconKind }
      | { kind: 'text' }
      | { kind: 'calendar' }
      | { kind: 'callout' }
      | { kind: 'walkway'; surface?: Surface }
      | { kind: 'office' }
      | { kind: 'custom'; customIconId: string },
    position: Point,
  ): void {
    // A reactive character dropped on a node attaches to it.
    const character = payload.kind === 'custom' && isMultiState(customIconLibrary, payload.customIconId) ? payload.customIconId : undefined;
    if (character) {
      const host = graph.getAllNodes().find((n) => {
        const p = floorLayout.getNodePosition(n.id);
        return p && Math.hypot(p.x - position.x, p.y - position.y) <= NODE_RADIUS * 1.4;
      });
      if (host) {
        skinConfig.setNodeCharacter(host.id, { character });
        updateSelection({ type: 'node', id: host.id });
        return;
      }
    }
    const id = `annotation-${nextIdRef.current++}`;
    if (payload.kind === 'callout') {
      // Dropped on a node, the ring is centred on it and sized to go round.
      const host = graph.getAllNodes().find((n) => {
        const p = floorLayout.getNodePosition(n.id);
        return p && Math.hypot(p.x - position.x, p.y - position.y) <= NODE_RADIUS * 1.4;
      });
      annotationLayer.add({
        id,
        position: host ? { ...floorLayout.getNodePosition(host.id)! } : position,
        kind: 'callout',
        callout: { ...DEFAULT_CALLOUT, ...(host ? { radiusX: NODE_RADIUS * 2, radiusY: NODE_RADIUS * 1.8 } : {}) },
        ...newOverlayTiming(overlayClock.getElapsedSec(), DEFAULT_CALLOUT_SEC),
      });
    } else if (payload.kind === 'calendar') {
      annotationLayer.add({ id, position, kind: 'calendar' });
    } else if (payload.kind === 'walkway') {
      annotationLayer.add({ id, position, kind: 'walkway', walkway: newWalkway(payload.surface) });
    } else if (payload.kind === 'office') {
      annotationLayer.add({ id, position, kind: 'office', office: newOffice() });
    } else if (payload.kind === 'text') {
      // New text is a caption on the Timeline, starting at the playhead.
      annotationLayer.add({ id, position, kind: 'text', ...newTextTiming(overlayClock.getElapsedSec()) });
    } else if (payload.kind === 'custom' && findMap(payload.customIconId)) {
      // Maps arrive as backdrops, unlocked so they can be placed first.
      annotationLayer.add({ id, position, kind: 'custom', customIconId: payload.customIconId, backdrop: { width: findMap(payload.customIconId)!.boardWidth } });
    } else if (payload.kind === 'custom') {
      annotationLayer.add({ id, position, kind: 'custom', customIconId: payload.customIconId, ...(character ? { iconSize: freeCharacterSize(character) } : {}) });
    } else {
      annotationLayer.add({ id, position, kind: 'icon', icon: payload.icon });
    }
    updateSelection({ type: 'annotation', id });
  }

  /** How long new image / GIF / video overlays stay up. */
  const [mediaDefaults, setMediaDefaults] = useState<MediaDefaults>(loadMediaDefaults);

  function handleChangeMediaDefaults(next: MediaDefaults): void {
    setMediaDefaults(next);
    saveMediaDefaults(next);
  }

  /** Picks a file and shows it in the middle of the video frame from the
   * playhead, for the default length. */
  async function handleInsertMedia(): Promise<void> {
    try {
      const picked = await pickMediaFile();
      if (!picked) return;
      const { durationSec: _length, ...loaded } = await mediaStore.import(picked);
      const view = fluxCanvasRef.current?.getCameraSnapshot();
      const id = `annotation-${nextIdRef.current++}`;
      annotationLayer.add({
        id,
        kind: 'media',
        anchorMode: 'screen',
        screenPreset: 'center',
        position: { x: 0.5, y: 0.5 },
        boardPosition: { x: view?.x ?? 0, y: view?.y ?? 0 },
        media: { ...loaded, width: Math.min(260, 220 * loaded.aspect), fadeSec: DEFAULT_MEDIA_FADE_SEC, loop: true },
        ...newOverlayTiming(overlayClock.getElapsedSec(), mediaDurationFor(loaded.type, mediaDefaults)),
      });
      updateSelection({ type: 'annotation', id });
      setTimelinePanelOpen(true);
    } catch (err) {
      console.error('FluxBoard: adding media failed', err);
      flashMessage('Could not open that file — use PNG, JPG, WebP, GIF, MP4 or WebM');
    }
  }

  /** Picks a picture and puts it on the board, in a frame, in the middle of
   * the view. A see-through PNG starts as a cutout, anything else as a rounded
   * frame. */
  async function handleInsertFrame(): Promise<void> {
    try {
      const media = await importFramePicture();
      if (!media) return;
      const view = fluxCanvasRef.current?.getCameraSnapshot();
      const shape = /\.(png|webp|gif)$/i.test(media.name) ? 'cutout' : media.aspect < 0.85 ? 'book' : 'oval';
      // About the same size on screen whatever the zoom.
      const width = Math.round((media.aspect < 0.85 ? 170 : 230) / (view?.zoom || 1));
      const id = `annotation-${nextIdRef.current++}`;
      annotationLayer.add({ id, kind: 'frame', position: { x: view?.x ?? 0, y: view?.y ?? 0 }, media, frame: defaultFrame(shape, width, media.aspect), label: '' });
      updateSelection({ type: 'annotation', id });
    } catch (err) {
      console.error('FluxBoard: adding a media frame failed', err);
      flashMessage('Could not open that file — use PNG, JPG, WebP or GIF');
    }
  }

  function handleUnlockBackdrops(): void {
    const locked = annotationLayer.getAll().filter((a) => a.backdrop?.locked);
    for (const a of locked) annotationLayer.update(a.id, { backdrop: { ...a.backdrop!, locked: false } });
    const top = locked[locked.length - 1];
    if (top) updateSelection({ type: 'annotation', id: top.id });
  }

  /** Falcon, 2026-09-09 ("import svgs or images for user custom" —
   * resolved as a shared, app-wide library): Ribbon.tsx reads the
   * dropped/picked file itself (FileReader.readAsDataURL handles an
   * .svg the same way it handles a .png/.jpg — the browser infers the
   * right data: MIME type from the file either way, so nothing here
   * needs to branch on file type) and hands back just the name +
   * finished data URL. Saves the WHOLE library file immediately —
   * it's small and only changes on an explicit user action, not a
   * per-tick autosave. */
  function handleImportCustomIcon(name: string, dataUrl: string): string {
    // The library outlives any one project, so a per-project counter alone
    // could hand out an id another project already used.
    const id = `custom-icon-${Date.now().toString(36)}-${nextIdRef.current++}`;
    customIconLibrary.add({ id, name, dataUrl });
    void saveCustomIconLibraryFile(customIconLibrary.getAll());
    return id;
  }

  /** Deletion is NOT blocked by "is this still referenced" here —
   * unlike ObjectRegistry's delete guard, this library is shared
   * across every project, and only the CURRENTLY OPEN project's
   * annotations are ever loaded at once, so there is no reliable way
   * to check every project at once. An annotation left pointing at a
   * since-deleted id just renders a neutral placeholder instead
   * (FluxCanvas.tsx) — the same "never silently vanish, never crash"
   * spirit as ObjectRegistry.resolve()'s fallback, just without the
   * up-front guard that isn't possible here. */
  function handleDeleteCustomIcon(id: string): void {
    customIconLibrary.remove(id);
    void saveCustomIconLibraryFile(customIconLibrary.getAll());
  }

  /** Camera Scenes (2026-09-15, cameraScenes.ts). "Save current view"
   * (LeftPanel's CameraScenesPanel) reads the live camera through
   * FluxCanvas's imperative handle (nothing about the camera's
   * position is ever mirrored into React state day to day — this is
   * the one place it gets read out). No-ops silently if the handle
   * isn't ready yet (mirrors every other fluxCanvasRef call in this
   * file) — there's nothing sensible to save without a live camera to
   * read. New scenes default to an instant transition — the smooth
   * option (second pass, below) is opt-in per scene. */
  /** Jumps the camera to a scene. If the scene remembers the canvas size it
   * was saved at (viewW/viewH), FluxCanvas rescales its zoom to the current
   * canvas size so the timeline being open or closed doesn't change what the
   * export frame shows. */
  function jumpToSceneView(scene: CameraScene, play: { blend?: boolean; clock?: () => number } = {}): void {
    const blend = play.blend ?? true;
    if (sceneMode(scene) !== 'static') {
      fluxCanvasRef.current?.directScene(scene.id, { blend, ...(play.clock ? { clock: play.clock } : {}) });
      return;
    }
    fluxCanvasRef.current?.jumpToCamera(
      scene.x,
      scene.y,
      scene.zoom,
      blend ? { kind: scene.transitionKind, speed: scene.transitionSpeed } : undefined,
      scene.viewW !== undefined && scene.viewH !== undefined ? { w: scene.viewW, h: scene.viewH } : undefined,
    );
  }

  function handleSaveCameraScene(name: string): void {
    const snapshot = fluxCanvasRef.current?.getCameraSnapshot();
    if (!snapshot) return;
    const id = `camera-scene-${nextIdRef.current++}`;
    setCameraScenes((prev) => [
      ...prev,
      {
        id,
        name,
        ...snapshot,
        transitionKind: DEFAULT_CAMERA_SCENE_TRANSITION_KIND,
        transitionSpeed: DEFAULT_CAMERA_SCENE_TRANSITION_SPEED,
        delayMs: DEFAULT_CAMERA_SCENE_DELAY_MS,
      },
    ]);
  }

  /** Clicking a scene in LeftPanel's list (Falcon, second pass: "when
   * i click the scenes tab it will ... the scenes list appear on the
   * options panel and the properties panel will show a scene's
   * respective properties"): does both jobs in one click -- selects
   * the scene (clearing any canvas selection, so PropertiesPanel shows
   * ITS view) and jumps the camera there, using that scene's own
   * transition setting. */
  function handleSelectCameraScene(id: string): void {
    const scene = cameraScenes.find((s) => s.id === id);
    if (!scene) return;
    // Manually picking a scene while Animate Scenes is mid-playback
    // would otherwise fight the running timeout for the camera.
    stopSceneAnimation();
    setSelection(null);
    setSelectedCueId(null);
    setSelectedAudioClipId(null);
    setSelectedCameraSceneId(id);
    jumpToSceneView(scene);
  }

  /** Re-jumps to an already-selected scene without touching selection
   * -- PropertiesPanel's "Jump here" button, mainly for previewing a
   * transition-speed change without leaving that view. */
  function handleJumpToCameraScene(id: string): void {
    const scene = cameraScenes.find((s) => s.id === id);
    if (!scene) return;
    jumpToSceneView(scene);
  }

  function handleRenameCameraScene(id: string, name: string): void {
    setCameraScenes((prev) => prev.map((s) => (s.id === id ? { ...s, name } : s)));
  }

  /** PropertiesPanel's "Update position" (Falcon, second pass: "can be
   * changed the position like 'update position' and overrides the
   * current position") -- overwrites the scene's stored x/y/zoom with
   * whatever the LIVE camera is doing right now, not free-typed
   * coordinates (which would be meaningless without visual context). */
  function handleUpdateCameraScenePosition(id: string): void {
    const snapshot = fluxCanvasRef.current?.getCameraSnapshot();
    if (!snapshot) return;
    setCameraScenes((prev) => prev.map((s) => (s.id === id ? { ...s, ...snapshot } : s)));
  }

  function handleUpdateCameraSceneTransition(
    id: string,
    transitionKind: CameraScene['transitionKind'],
    transitionSpeed: CameraScene['transitionSpeed'],
  ): void {
    setCameraScenes((prev) => prev.map((s) => (s.id === id ? { ...s, transitionKind, transitionSpeed } : s)));
  }

  function handleUpdateCameraSceneDelay(id: string, delayMs: number): void {
    setCameraScenes((prev) => prev.map((s) => (s.id === id ? { ...s, delayMs } : s)));
  }

  /** Changes a scene's smart-camera settings and previews the result. */
  function handleUpdateCameraScene(id: string, patch: Partial<CameraScene>): void {
    const scene = cameraScenes.find((s) => s.id === id);
    if (!scene) return;
    setCameraScenes((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    stopSceneAnimation();
    jumpToSceneView({ ...scene, ...patch });
  }

  /** Ends a glide wherever the camera is now. */
  function handleSetGlideEnd(id: string): void {
    const scene = cameraScenes.find((s) => s.id === id);
    const now = fluxCanvasRef.current?.getCameraSnapshot();
    if (!scene || !now) return;
    handleUpdateCameraScene(id, { glide: glideTowards(scene, { w: now.viewW, h: now.viewH, ratio: videoFormatRatio(videoFormat) }, now) });
  }

  function handleDeleteCameraScene(id: string): void {
    setCameraScenes((prev) => prev.filter((s) => s.id !== id));
    setLayoutEditSceneId((prev) => (prev === id ? null : prev));
    // A deleted scene can't stay "selected" -- PropertiesPanel would
    // otherwise keep showing a Delete/Update UI for a scene that no
    // longer exists in `cameraScenes`.
    setSelectedCameraSceneId((prev) => (prev === id ? null : prev));
  }

  /** LeftPanel's up/down arrows (Falcon, third pass: "add rearranging
   * features for scenes like reordering... i only want up and down
   * since the properties panel is where the editing and deleting
   * happens"). Order is just array order -- swapping the scene with
   * its neighbor is the whole operation, no separate "position" field
   * to keep in sync. A no-op past either end (index out of range)
   * rather than wrapping around. */
  function handleMoveCameraScene(id: string, direction: 'up' | 'down'): void {
    setCameraScenes((prev) => {
      const index = prev.findIndex((s) => s.id === id);
      if (index === -1) return prev;
      const targetIndex = direction === 'up' ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= prev.length) return prev;
      const current = prev[index];
      const target = prev[targetIndex];
      if (!current || !target) return prev;
      const next = [...prev];
      next[index] = target;
      next[targetIndex] = current;
      return next;
    });
  }

  function handleUpdateAnnotationLabel(id: string, label: string): void {
    annotationLayer.update(id, { label });
  }

  function handleCreateSketch(
    points: Point[],
    segments: SketchSegment[],
    fromAttachment?: SketchAttachment | null,
    toAttachment?: SketchAttachment | null,
  ): void {
    const id = `sketch-${nextIdRef.current++}`;
    // Falcon, 2026-09-05: book each attached end in FloorLayout's
    // shared anchor pool so the sketch genuinely holds that port —
    // re-validated here (not just trusted from FluxCanvas's own
    // pre-filtering) so a stale/occupied target degrades to a plain
    // floating end instead of silently double-booking a dot.
    const fromOk = fromAttachment
      ? floorLayout.reserveAnchor(`${id}:from`, fromAttachment.nodeId, fromAttachment.anchorIndex)
      : false;
    const toOk = toAttachment
      ? floorLayout.reserveAnchor(`${id}:to`, toAttachment.nodeId, toAttachment.anchorIndex)
      : false;
    sketchLayer.add({
      id,
      points,
      segments,
      fromAttachment: fromOk ? fromAttachment! : null,
      toAttachment: toOk ? toAttachment! : null,
    });
    updateSelection({ type: 'sketch', id });
    setSketchArmed(false);
  }

  /** Properties panel's "Convert to path" action (Falcon, 2026-09-05:
   * "sketches or drawn paths can be convertible to a real path") —
   * only reachable once both ends are pinned to a real port (enforced
   * by the panel itself not rendering the control otherwise, checked
   * again here since this is the actual mutation). Re-checks per-kind
   * port capacity exactly like handleCreateEdge, since a sketch's
   * anchor reservation only proves the physical DOT is free, not that
   * the node's kind still has room under maxOutputs/maxInputs. Only
   * releases the sketch's anchor reservations — and removes the
   * sketch — after every check passes, so a rejected conversion
   * leaves the sketch fully intact. */
  /** Falcon, 2026-09-05 ("there is no way i can snap a sketch to a
   * node's port" / "[convert] is useless if it cannot be used"): a
   * post-hoc fix for an end that missed the snap while drawing --
   * rather than forcing a redraw, this hunts for the nearest free
   * port from wherever that end currently sits and pins it there,
   * same reservation path handleCreateSketch already uses. The
   * search radius is deliberately generous (a few node-radii) since,
   * unlike the live drag gesture, there's no cursor position driving
   * this -- it's a one-shot "find whatever's nearby" action the user
   * only reaches for when a end is already close but didn't quite
   * catch. */
  function handlePinSketchEnd(sketchId: string, end: 'from' | 'to'): void {
    const sketch = sketchLayer.get(sketchId);
    if (!sketch) return;
    const pointIndex = end === 'from' ? 0 : sketch.points.length - 1;
    if (end === 'from' ? sketch.fromAttachment : sketch.toAttachment) return; // already pinned
    const point = sketch.points[pointIndex]!;
    const anchorHit = floorLayout.findNearestAnchor(point, NODE_RADIUS * 3);
    if (!anchorHit || anchorHit.occupied) {
      flashMessage(`No free port near the sketch's ${end === 'from' ? 'start' : 'end'}`);
      return;
    }
    const reserved = floorLayout.reserveAnchor(`${sketchId}:${end}`, anchorHit.nodeId, anchorHit.anchorIndex);
    if (!reserved) {
      flashMessage("That port just got taken \u2014 try again");
      return;
    }
    const points = [...sketch.points];
    points[pointIndex] = anchorHit.point;
    const attachment: SketchAttachment = { nodeId: anchorHit.nodeId, anchorIndex: anchorHit.anchorIndex };
    sketchLayer.update(sketchId, {
      points,
      ...(end === 'from' ? { fromAttachment: attachment } : { toAttachment: attachment }),
    });
  }

  function handleConvertSketchToPath(sketchId: string, style: EdgeStyle): void {
    const sketch = sketchLayer.get(sketchId);
    // Falcon, 2026-09-05 ("one continuous path... treating it as
    // simple paths connected as one"): a real GraphModel edge still
    // only ever connects exactly two NODES -- but it can now carry a
    // multi-segment shape between them (FloorLayout.setEdgeSegments,
    // below), so a sketch with any number of segments converts as
    // long as both its true ends are pinned.
    if (!sketch || !sketch.fromAttachment || !sketch.toAttachment) return;
    const { nodeId: sourceNodeId, anchorIndex: sourceAnchor } = sketch.fromAttachment;
    const { nodeId: targetNodeId, anchorIndex: targetAnchor } = sketch.toAttachment;

    const sourceNode = graph.getNode(sourceNodeId);
    const targetNode = graph.getNode(targetNodeId);
    if (!sourceNode || !targetNode) return;
    const marketError =
      marketWiringError(sourceNode.kind, targetNode.kind) ??
      progressWiringError(sourceNode, targetNode, graph.inputEdges(targetNodeId)) ??
      collectorWiringError(sourceNode, targetNode, { node: (id) => graph.getNode(id), inputs: (id) => graph.inputEdges(id) }, isTrackableKind);
    if (marketError) {
      flashMessage(`Can't convert — ${marketError}`);
      return;
    }

    // Copper-path wiring rule (design doc \u00a75.5) \u2014 same check as
    // handleCreateEdge, applied here too so a sketch can't route
    // around it.
    const touchesSensor = sourceNode.kind === 'sensor' || targetNode.kind === 'sensor';
    if (touchesSensor && (!isCopperCompatible(sourceNode.kind) || !isCopperCompatible(targetNode.kind))) {
      flashMessage("Can't convert \u2014 a Sensor only connects via a copper path, to another Sensor or a Gate.");
      return;
    }
    if (isCommandOnlyTarget(targetNode.kind) && sourceNode.kind !== 'command') {
      flashMessage(`Can't convert \u2014 a ${targetNode.kind} only accepts an incoming connection from a Command node.`);
      return;
    }
    // 2026-09-14 bug fix \u2014 same narrowing as handleCreateEdge above.
    if (sensorMustRouteThroughCommand(targetNode.kind) && sourceNode.kind === 'sensor') {
      flashMessage(`Can't convert \u2014 a Sensor can't drive a ${targetNode.kind} directly, only through a Command node.`);
      return;
    }
    const touchesCommand = sourceNode.kind === 'command' || targetNode.kind === 'command';
    if (touchesCommand) {
      const other = sourceNode.kind === 'command' ? targetNode : sourceNode;
      if (!isCommandCompatible(other.kind)) {
        flashMessage("Can't convert \u2014 a Command node only connects to a Sensor, a Source, a Gate, a Counter, or a Time node.");
        return;
      }
    }

    // Same wire-vs-path split as handleCreateEdge above.
    // Operation's own connectivity rule (build prompt "Operation
    // Node," 2026-09-17) — same check as handleCreateEdge above, so a
    // sketch can't route around it.
    // A graph, or a collector gathering readings for one: both only listen.
    const isObserver = targetNode.kind === 'progress' || targetNode.kind === 'collector';
    const touchesOperation = !isObserver && (sourceNode.kind === 'operation' || targetNode.kind === 'operation');
    if (touchesOperation && (!isOperationCompatible(sourceNode.kind) || !isOperationCompatible(targetNode.kind))) {
      flashMessage("Can't convert — an Operation node only connects via a copper wire, to a Counter, a Buffer, a Source, a Time node, another Operation node, or a Sensor.");
      return;
    }

    const willBeWireEdge = touchesSensor || isCommandOnlyTarget(targetNode.kind) || touchesCommand || touchesOperation || isObserver;

    // Same manual-"Wire"-arm guard as handleCreateEdge above (2026-09-11
    // follow-up) \u2014 a sketch converted while 'copper' is armed still
    // needs an actually wire-eligible pair, or it's rejected here
    // rather than converting into a plain item edge wearing copper.
    if (style === 'copper' && !willBeWireEdge) {
      flashMessage("Can't convert \u2014 a wire can only connect a Sensor, Gate, Command, Counter, Time, or Source to a compatible node.");
      return;
    }

    const targetCap = getPortCapacity(targetNode.kind);
    const outCap = applicableOutputCap(sourceNode.kind, willBeWireEdge);
    if (!isSideLink(sourceNode.kind, targetNode.kind) && outCap !== undefined && relevantOutputEdges(sourceNode.kind, ownOutputs(sourceNodeId), willBeWireEdge).length >= outCap) {
      flashMessage(`Can't convert \u2014 a ${sourceNode.kind} can only have ${outCap}${willBeWireEdge ? ' wire' : ''} output${outCap === 1 ? '' : 's'}.`);
      return;
    }
    if (targetCap.maxInputs !== undefined && !isMoodWire(sourceNode.kind, targetNode.kind) && inputSlotsTaken(graph, targetNodeId) >= targetCap.maxInputs) {
      flashMessage(`Can't convert \u2014 a ${targetNode.kind} can only accept ${targetCap.maxInputs} input${targetCap.maxInputs === 1 ? '' : 's'}.`);
      return;
    }

    // The sketch already holds both anchor slots in FloorLayout's
    // shared reservation pool — release them right before creating
    // the real edge at the SAME anchors (single-threaded UI, nothing
    // else can grab them in between).
    floorLayout.releaseReservation(`${sketchId}:from`);
    floorLayout.releaseReservation(`${sketchId}:to`);

    const id = `user-edge-${nextIdRef.current++}`;
    // 2026-09-10 ("the ports are named according to compass"):
    // sourcePort/targetPort are the anchor indices this exact sketch
    // was already attached at, not a hardcoded 0 — same anchor
    // `setEdgeCurve` below re-attaches the real edge to.
    graph.addEdge({
      id,
      source: sourceNodeId,
      target: targetNodeId,
      sourcePort: sourceAnchor,
      targetPort: targetAnchor,
      flowRate: 0.15,
      active: true,
    });
    // Falcon, 2026-09-05: "the default when converting from sketch to
    // a path should be linear not curved" -- still exactly true for
    // the two true ENDS of the connection (always created straight
    // here, same as ever). A multi-segment sketch's actual drawn
    // shape -- interior points and whatever bow each of its legs had
    // -- is layered on top right after, since THAT shape is the
    // entire reason to convert one of these rather than a plain
    // single-segment sketch.
    floorLayout.setEdgeCurve(id, sourceNodeId, targetNodeId, 0, { sourceAnchor, targetAnchor });
    if (sketch.segments.length > 1) {
      floorLayout.setEdgeSegments(
        id,
        sketch.points.slice(1, -1),
        sketch.segments.map((seg) => seg.bow),
      );
    } else floorLayout.setEdgeRouteKind(id, 'pcb');
    if (willBeWireEdge) {
      // Copper-path wiring rule (design doc §5.5), extended 2026-09-10
      // to Sensor->Source too, and to any Command-touching edge —
      // overrides whatever style the sketch was converting with, same
      // as handleCreateEdge.
      graph.setEdgeKind(id, 'signal');
      skinConfig.setEdgeSkin(id, { style: 'copper' });
    } else {
      skinConfig.setEdgeSkin(id, { style });
    }
    sketchLayer.remove(sketchId);
    updateSelection({ type: 'edge', id });
  }

  /** Multi-select's batch "Convert to path" (Falcon, 2026-09-05: "the
   * purpose of the options like say 'sketches only' is that i want to
   * convert as many in one go not every single one") — same per-
   * sketch checks as handleConvertSketchToPath above (both ends
   * pinned, port capacity), but applied across a whole quick-select
   * batch instead of one sketch. Falcon confirmed: whichever sketches
   * qualify get converted, the rest are just skipped and reported —
   * the batch action never refuses outright over one bad member. */
  function handleBatchConvertSketches(sketchIds: string[], style: EdgeStyle): void {
    let converted = 0;
    let skippedNotPinned = 0;
    let skippedPortFull = 0;
    let skippedIncompatible = 0;

    for (const sketchId of sketchIds) {
      const sketch = sketchLayer.get(sketchId);
      if (!sketch) {
        skippedNotPinned++;
        continue;
      }
      if (!sketch.fromAttachment || !sketch.toAttachment) {
        skippedNotPinned++;
        continue;
      }
      const { nodeId: sourceNodeId, anchorIndex: sourceAnchor } = sketch.fromAttachment;
      const { nodeId: targetNodeId, anchorIndex: targetAnchor } = sketch.toAttachment;
      const sourceNode = graph.getNode(sourceNodeId);
      const targetNode = graph.getNode(targetNodeId);
      if (!sourceNode || !targetNode) {
        skippedNotPinned++;
        continue;
      }
      if (marketWiringError(sourceNode.kind, targetNode.kind) || progressWiringError(sourceNode, targetNode, graph.inputEdges(targetNodeId))) {
        skippedIncompatible++;
        continue;
      }
      // Copper-path wiring rule (design doc §5.5) — same check as the
      // single-sketch conversion above.
      const touchesSensor = sourceNode.kind === 'sensor' || targetNode.kind === 'sensor';
      if (touchesSensor && (!isCopperCompatible(sourceNode.kind) || !isCopperCompatible(targetNode.kind))) {
        skippedIncompatible++;
        continue;
      }
      if (isCommandOnlyTarget(targetNode.kind) && sourceNode.kind !== 'command') {
        skippedIncompatible++;
        continue;
      }
      // 2026-09-14 bug fix — same narrowing as handleCreateEdge above.
      if (sensorMustRouteThroughCommand(targetNode.kind) && sourceNode.kind === 'sensor') {
        skippedIncompatible++;
        continue;
      }
      const touchesCommand = sourceNode.kind === 'command' || targetNode.kind === 'command';
      if (touchesCommand) {
        const other = sourceNode.kind === 'command' ? targetNode : sourceNode;
        if (!isCommandCompatible(other.kind)) {
          skippedIncompatible++;
          continue;
        }
      }
      // Same wire-vs-path split as handleCreateEdge above.
      // Operation's own connectivity rule (build prompt "Operation
      // Node," 2026-09-17) — same check as the single-sketch
      // conversion above.
      // A graph, or a collector gathering readings for one: both only listen.
      const isObserver = targetNode.kind === 'progress' || targetNode.kind === 'collector';
      if (collectorWiringError(sourceNode, targetNode, { node: (id) => graph.getNode(id), inputs: (id) => graph.inputEdges(id) }, isTrackableKind)) {
        skippedIncompatible++;
        continue;
      }
      const touchesOperation = !isObserver && (sourceNode.kind === 'operation' || targetNode.kind === 'operation');
      if (touchesOperation && (!isOperationCompatible(sourceNode.kind) || !isOperationCompatible(targetNode.kind))) {
        skippedIncompatible++;
        continue;
      }
      const willBeWireEdge = touchesSensor || isCommandOnlyTarget(targetNode.kind) || touchesCommand || touchesOperation || isObserver;
      // Same manual-"Wire"-arm guard as handleCreateEdge/
      // handleConvertSketchToPath above (2026-09-11 follow-up) — a
      // batch-converted sketch armed with 'copper' still needs an
      // actually wire-eligible pair.
      if (style === 'copper' && !willBeWireEdge) {
        skippedIncompatible++;
        continue;
      }
      const targetCap = getPortCapacity(targetNode.kind);
      const outCap = applicableOutputCap(sourceNode.kind, willBeWireEdge);
      if (!isSideLink(sourceNode.kind, targetNode.kind) && outCap !== undefined && relevantOutputEdges(sourceNode.kind, ownOutputs(sourceNodeId), willBeWireEdge).length >= outCap) {
        skippedPortFull++;
        continue;
      }
      if (targetCap.maxInputs !== undefined && !isMoodWire(sourceNode.kind, targetNode.kind) && inputSlotsTaken(graph, targetNodeId) >= targetCap.maxInputs) {
        skippedPortFull++;
        continue;
      }

      floorLayout.releaseReservation(`${sketchId}:from`);
      floorLayout.releaseReservation(`${sketchId}:to`);

      const id = `user-edge-${nextIdRef.current++}`;
      // 2026-09-10 ("the ports are named according to compass"): same
      // fix as the single-sketch conversion above — sourcePort/
      // targetPort are this sketch's own attached anchors, not 0.
      graph.addEdge({
        id,
        source: sourceNodeId,
        target: targetNodeId,
        sourcePort: sourceAnchor,
        targetPort: targetAnchor,
        flowRate: 0.15,
        active: true,
      });
      floorLayout.setEdgeCurve(id, sourceNodeId, targetNodeId, 0, { sourceAnchor, targetAnchor });
      if (sketch.segments.length > 1) {
        floorLayout.setEdgeSegments(
          id,
          sketch.points.slice(1, -1),
          sketch.segments.map((seg) => seg.bow),
        );
      } else floorLayout.setEdgeRouteKind(id, 'pcb');
      if (willBeWireEdge) {
        graph.setEdgeKind(id, 'signal');
        skinConfig.setEdgeSkin(id, { style: 'copper' });
      } else {
        skinConfig.setEdgeSkin(id, { style });
      }
      sketchLayer.remove(sketchId);
      converted++;
    }

    const skipped = skippedNotPinned + skippedPortFull + skippedIncompatible;
    if (skipped === 0) {
      flashMessage(`Converted ${converted} sketch${converted === 1 ? '' : 'es'} to path${converted === 1 ? '' : 's'}.`);
    } else {
      const reasons: string[] = [];
      if (skippedNotPinned > 0) reasons.push(`${skippedNotPinned} not fully pinned`);
      if (skippedPortFull > 0) reasons.push(`${skippedPortFull} port full`);
      if (skippedIncompatible > 0) reasons.push(`${skippedIncompatible} incompatible wiring`);
      flashMessage(`${converted} converted, ${skipped} skipped \u2014 ${reasons.join(', ')}.`);
    }
    updateSelection(null);
  }

  /** Multi-select's batch "Convert all" for a paths-only selection —
   * restyles every selected path to one chosen style in one go,
   * mirroring the single-edge style picker in EdgeSkinFields. */
  function handleBatchRestyleEdges(edgeIds: string[], style: EdgeStyle): void {
    // Same manual-"Wire"-arm guard as handleApplyEdgeStyle above
    // (2026-09-11 follow-up) — a batch restyle to 'copper' only
    // touches edges that are actually `edgeKind: 'signal'`; any real
    // item path in the selection is silently skipped rather than
    // repainted, same "skip and report" convention batch conversion
    // already uses for an incompatible sketch.
    let restyled = 0;
    let skippedNotWire = 0;
    for (const edgeId of edgeIds) {
      if (style === 'copper' && graph.getEdge(edgeId)?.edgeKind !== 'signal') {
        skippedNotWire++;
        continue;
      }
      skinConfig.setEdgeSkin(edgeId, { style });
      restyled++;
    }
    if (skippedNotWire === 0) {
      flashMessage(`Restyled ${restyled} path${restyled === 1 ? '' : 's'}.`);
    } else {
      flashMessage(`Restyled ${restyled}, skipped ${skippedNotWire} — Wire only applies to a real signal connection.`);
    }
  }

  const [confirmRequest, setConfirmRequest] = useState<{ title: string; message: string; confirmLabel: string; action: () => void } | null>(null);

  function requestDeleteProject(id: string): void {
    const name = projects.find((p) => p.id === id)?.name ?? 'this project';
    setConfirmRequest({
      title: 'Delete project?',
      message: `"${name}" will be permanently deleted. This can't be undone.`,
      confirmLabel: 'Delete',
      action: () => void handleDeleteProject(id),
    });
  }

  /** A trigger or Auto switch pressed in Properties. Runtime only, so Reset
   * and Record From Start don't replay it (a Command wire does). */
  function handleMarketCommand(nodeId: NodeId, verb: MarketVerb | PaceVerb): void {
    fluxCanvasRef.current?.commandNode(nodeId, verb);
    // A speed switch takes hold at once, running or not.
    if (isPaceVerb(verb)) {
      flashMessage(PACE_VERBS.find((v) => v.value === verb)?.label ?? "Back to the book's own speed");
      return;
    }
    const label = MARKET_VERBS.find((v) => v.value === verb)!.label;
    flashMessage(isRunningRef.current ? `${label} sent` : `${label} queued — it fires when you press Play`);
  }

  function requestResetSimulation(): void {
    setConfirmRequest({
      title: 'Reset to Day 1?',
      message: 'This clears every token on the paths and sets all counters, balances and the calendar back to zero. Your nodes, paths and layout are kept.',
      confirmLabel: 'Reset to Day 1',
      action: () => {
        fluxCanvasRef.current?.setSimState(undefined);
        // With cues, the Timeline goes back too, so nothing is left switched.
        cueRunner.forget(overlayClock.getSeek().version);
        if (cuesRef.current.length > 0 && !recordingRef.current) {
          stopSceneAnimation();
          overlayClock.pause();
          overlayClock.seekSec(0);
        }
        void flushActiveProjectSave();
        flashMessage('Simulation reset to Day 1');
      },
    });
  }

  function handlePlayPauseClick(): void {
    fluxCanvasRef.current?.toggleRunning();
  }

  modalOpenRef.current = objectsManagerOpen || confirmRequest !== null || templateDialog !== null;
  templateDialogOpenRef.current = templateDialog !== null;
  /** Hidden rather than unmounted, so panels keep their state (and guide
   * audio keeps playing) across a preview. */
  const editorChrome: CSSProperties = { display: presenting ? 'none' : 'contents' };

  const instructionText = transientMessage
    ? transientMessage
    : placementKind
    ? `Click the canvas to place: ${nodeKindLabel(placementKind)}.`
    : armedEdgeStyle
      ? `Click a path to restyle it, or drag to draw a new ${armedEdgeStyle} path — falls back to a sketch if it doesn't land on a port.`
      : sketchArmed
        ? 'Drag to sketch a planning path — starting or ending near a port dot pins that end to it.'
        : measureArmed
          ? 'Drag between two points to measure — snaps to ports, node centers, node body edges, or the grid.'
          : multiSelectArmed
          ? quickSelectFilter === 'paths'
            ? 'Drag over the canvas — only the paths inside the box will be selected.'
            : quickSelectFilter === 'sketches'
              ? 'Drag over the canvas — only the sketches inside the box will be selected.'
              : quickSelectFilter === 'all'
                ? 'Drag over the canvas — every node, path, and sketch inside the box will be selected.'
                : 'Click nodes to toggle them into the selection, or drag over empty canvas to select the nodes inside the box.'
          : moveArmed
            ? selection?.type === 'edge' || selection?.type === 'sketch'
              ? 'Drag anywhere to reshape the selected path/sketch — its two ends stay pinned.'
              : 'Select a path or sketch, then drag to move its shape.'
            : rotateArmed
              ? selection?.type === 'edge' || selection?.type === 'sketch'
                ? 'Drag anywhere to rotate the selected path/sketch around its own center — snaps near 15° steps.'
                : 'Select a path or sketch, then drag to rotate its shape.'
              : selection?.type === 'node'
                ? 'Node selected — drag to move it (if unlocked), Shift+drag to wire, Delete to remove.'
                : selection?.type === 'multi'
                  ? `${selection.nodeIds.length + selection.edgeIds.length + selection.sketchIds.length} items selected${selection.groupId ? ' (grouped)' : ''} — drag a node to move the group, Delete to remove, Duplicate to clone the nodes.`
                  : selection?.type === 'edge'
                    ? 'Path selected — edit it in the properties panel, Delete to remove.'
                    : selection?.type === 'sketch'
                      ? 'Sketch selected — Delete to remove, or Convert to path in the properties panel once both ends are pinned.'
                      : 'Click a node or path to select it, choose something from the ribbon to add, or Shift+drag from one node to another to connect them.';

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        display: 'flex',
        flexDirection: 'column',
        fontFamily: 'system-ui, sans-serif',
        background: theme.bgApp,
      }}
    >
      <div style={editorChrome}>
      <Ribbon
        projectName={projects.find((p) => p.id === activeProjectId)?.name ?? null}
        onSaveNow={() => void handleSaveNow()}
        videoFormat={videoFormat}
        onOpenHub={() => openHub()}
        onNewFromTemplate={() => openHub('templates')}
        onSaveAsTemplate={() => void handleSaveAsTemplate()}
        exportSettings={exportSettings}
        onExportSettingsChange={setExportSettings}
        onVideoFormatChange={setVideoFormat}
        showVideoGuide={showVideoGuide}
        onShowVideoGuideChange={setShowVideoGuide}
        showGhosts={showGhosts}
        onShowGhostsChange={setShowGhosts}
        isRecordingVideo={isRecordingVideo}
        onToggleRecording={() => void handleToggleRecording()}
        includeAudio={includeAudio}
        nodeSounds={nodeSounds}
        onNodeSoundsChange={setNodeSounds}
        nodeSoundVolume={nodeSoundVolume}
        onNodeSoundVolumeChange={setNodeSoundVolume}
        nodeSoundFollowCamera={nodeSoundFollowCamera}
        onNodeSoundFollowCameraChange={setNodeSoundFollowCamera}
        nodeSoundUnderVoice={nodeSoundUnderVoice}
        onNodeSoundUnderVoiceChange={setNodeSoundUnderVoice}
        sceneSound={sceneSound}
        onSceneSoundChange={setSceneSound}
        sceneSoundVolume={sceneSoundVolume}
        onSceneSoundVolumeChange={setSceneSoundVolume}
        onIncludeAudioChange={setIncludeAudio}
        hasGuideAudio={exportInfo.hasAudio}
        recordEnd={exportInfo}
        recordEndText={recordEndText}
        onRecordEndTextChange={setRecordEndText}
        canUndo={canUndo}
        onUndo={handleUndo}
        canRedo={canRedo}
        onRedo={handleRedo}
        activeTab={activeRibbonTab}
        onTabChange={(tab) => {
          setActiveRibbonTab(tab);
          // The objects list stays up whichever tab is showing.
          if (tab !== 'insert') setLeftPanelView((view) => (view === 'objects' ? view : 'none'));
        }}
        armedKind={placementKind}
        onArmKind={handleArmNodeKind}
        armedEdgeStyle={armedEdgeStyle}
        onArmEdgeStyle={handleArmEdgeStyle}
        sketchArmed={sketchArmed}
        onArmSketch={handleArmSketch}
        sketchStyle={sketchStyle}
        onSketchStyleChange={setSketchStyle}
        multiSelectArmed={multiSelectArmed}
        onArmMultiSelect={handleArmMultiSelect}
        moveArmed={moveArmed}
        onArmMove={handleArmMove}
        rotateArmed={rotateArmed}
        onArmRotate={handleArmRotate}
        measureArmed={measureArmed}
        onArmMeasure={handleArmMeasure}
        canDelete={selection !== null}
        onDeleteSelection={handleDeleteSelection}
        canDuplicate={selection?.type === 'node' || (selection?.type === 'multi' && selection.nodeIds.length > 0)}
        onDuplicateSelection={handleDuplicateSelection}
        onQuickSelect={handleQuickSelect}
        canFlip={selection?.type === 'edge' || selection?.type === 'sketch'}
        onFlipSelection={handleFlipSelection}
        canGroup={
          selection?.type === 'multi' &&
          !selection.groupId &&
          selection.nodeIds.length + selection.edgeIds.length + selection.sketchIds.length >= 2
        }
        onGroupSelection={handleGroupSelection}
        canUngroup={selection?.type === 'multi' && !!selection.groupId}
        onUngroupSelection={handleUngroupSelection}
        onOpenObjectsManager={() => setObjectsManagerOpen(true)}
        snapToGrid={snapToGrid}
        onToggleSnapToGrid={() => setSnapToGrid((v) => !v)}
        gridSpacing={gridSpacing}
        onGridSpacingChange={setGridSpacing}
        tickIntervalMs={tickIntervalMs}
        secondsPerDay={secondsPerDay}
        showGrid={showGrid}
        skyCity={skyCity}
        graphPeriod={graphPeriod}
        onGraphPeriodChange={setGraphPeriod}
        graphAxis={graphAxis}
        onGraphAxisChange={setGraphAxis}
        onShowGridChange={setShowGrid}
        onSkyCityChange={setSkyCity}
        onSecondsPerDayChange={setSecondsPerDay}
        showPathDirection={showPathDirection}
        onToggleShowPathDirection={() => setShowPathDirection((v) => !v)}
        showNodeWarnings={showNodeWarnings}
        onToggleShowNodeWarnings={() => setShowNodeWarnings((v) => !v)}
        onTickIntervalMsChange={setTickIntervalMs}
        canvasBackground={canvasBackground}
        onCanvasBackgroundChange={setCanvasBackground}
        customIconLibrary={customIconLibrary}
        onImportCustomIcon={handleImportCustomIcon}
        onDeleteCustomIcon={handleDeleteCustomIcon}
        onShowMoreIcons={() => setLeftPanelView('icons')}
        onUnlockBackdrops={handleUnlockBackdrops}
        onShowMoreNodes={() => setLeftPanelView('nodes')}
        onShowMorePaths={() => setLeftPanelView('paths')}
        onShowMoreModify={() => setLeftPanelView('modify')}
        onShowMoreChambers={() => setLeftPanelView('chambers')}
        onShowMorePeoplePaths={() => setLeftPanelView('walks')}
        armedStation={placementKind === 'station' ? sector : null}
        onArmStation={handleArmStation}
        onShowCameraScenes={() => setLeftPanelView('cameraScenes')}
        onShowObjects={toggleObjectsPanel}
        objectsShown={leftPanelView === 'objects'}
        isAnimatingScenes={animatingSceneId !== null}
        canAnimateScenes={cameraScenes.length > 0}
        onToggleSceneAnimation={handleToggleSceneAnimation}
        onRecordFromStart={() => void handleRecordFromStart()}
        onExportVideoFast={() => void handleExportVideoFast()}
        onPlayFromStart={() => void handlePlayFromStart()}
        onInsertMedia={() => void handleInsertMedia()}
        onInsertFrame={() => void handleInsertFrame()}
        mediaDefaults={mediaDefaults}
        onMediaDefaultsChange={handleChangeMediaDefaults}
        timelinePanelOpen={timelinePanelOpen}
        onToggleTimelinePanel={() => setTimelinePanelOpen((v) => !v)}
        onPreview={() => setPresenting(true)}
      />
      </div>
      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        {leftPanelView !== 'none' && (
        <div style={editorChrome}>
        <LeftPanel
          view={leftPanelView}
          objects={{
            sources: { graph, floorLayout, skinConfig, annotationLayer, sketchLayer, customIconLibrary },
            selection,
            onSelect: updateSelection,
            onLocate: (at) => {
              const view = fluxCanvasRef.current?.getCameraSnapshot();
              if (view) fluxCanvasRef.current?.jumpToCamera(at.x, at.y, view.zoom, { kind: 'smooth', speed: 'fast' });
            },
          }}
          onClose={() => setLeftPanelView('none')}
          armedStation={placementKind === 'station' ? sector : null}
          onArmStation={handleArmStation}
          cameraScenes={cameraScenes}
          activeCameraSceneId={selectedCameraSceneId}
          onSaveCameraScene={handleSaveCameraScene}
          onSelectCameraScene={handleSelectCameraScene}
          onMoveCameraScene={handleMoveCameraScene}
          onRecordCameraScene={(id) => void handleRecordScene(id)}
          recordingBusy={isRecordingVideo}
          armedKind={placementKind}
          onArmKind={handleArmNodeKind}
          armedEdgeStyle={armedEdgeStyle}
          onArmEdgeStyle={handleArmEdgeStyle}
          twoLaneArmed={twoLaneArmed}
          onArmTwoLane={handleArmTwoLane}
          sketchArmed={sketchArmed}
          onArmSketch={handleArmSketch}
          sketchStyle={sketchStyle}
          onSketchStyleChange={setSketchStyle}
          canDelete={selection !== null}
          onDeleteSelection={handleDeleteSelection}
          multiSelectArmed={multiSelectArmed}
          onArmMultiSelect={handleArmMultiSelect}
          onQuickSelect={handleQuickSelect}
          canDuplicate={selection?.type === 'node' || (selection?.type === 'multi' && selection.nodeIds.length > 0)}
          onDuplicateSelection={handleDuplicateSelection}
          moveArmed={moveArmed}
          onArmMove={handleArmMove}
          rotateArmed={rotateArmed}
          onArmRotate={handleArmRotate}
          canFlip={selection?.type === 'edge' || selection?.type === 'sketch'}
          onFlipSelection={handleFlipSelection}
          canGroup={
            selection?.type === 'multi' &&
            !selection.groupId &&
            selection.nodeIds.length + selection.edgeIds.length + selection.sketchIds.length >= 2
          }
          onGroupSelection={handleGroupSelection}
          canUngroup={selection?.type === 'multi' && !!selection.groupId}
          onUngroupSelection={handleUngroupSelection}
        />
        </div>
        )}
        {/* minWidth 0: the canvas carries an explicit pixel width, which
            would otherwise stop this column shrinking when panels return. */}
        <div style={{ flex: 1, position: 'relative', minHeight: 0, minWidth: 0, overflow: 'hidden' }}>
          {(showVideoGuide || presenting) && videoFormatRatio(videoFormat) !== undefined && (
            <div style={{ position: 'absolute', inset: 0, zIndex: 5, pointerEvents: 'none' }}>
              <RecordingGuide format={videoFormat} preview={presenting} />
            </div>
          )}
          {layoutEditSceneId && (
            <div style={{ position: 'absolute', top: 8, left: 8, zIndex: 6, display: 'flex', gap: 8, alignItems: 'center', padding: '5px 10px', borderRadius: 8, background: theme.bgPanel, border: `1px solid ${theme.accentStrong}`, color: theme.text1, fontSize: 12, fontFamily: 'system-ui, sans-serif' }}>
              <span>Editing layout: {cameraScenes.find((s) => s.id === layoutEditSceneId)?.name}</span>
              <button type="button" onClick={handleEndLayoutEdit} style={{ fontSize: 12, cursor: 'pointer' }}>Done</button>
            </div>
          )}
          <FluxCanvas
            ref={fluxCanvasRef}
            showGhosts={showGhosts}
            graph={graph}
            floorLayout={floorLayout}
            skinConfig={skinConfig}
            objectRegistry={objectRegistry}
            cameraScenes={cameraScenes}
            layoutEditSceneId={layoutEditSceneId}
            selectedSceneId={selectedCameraSceneId}
            onLayoutChange={handleLayoutElement}
            tickIntervalMs={tickIntervalMs}
            secondsPerDay={secondsPerDay}
            showGrid={showGrid}
            skyCity={skyCity}
            graphPeriod={graphPeriod}
            graphAxis={graphAxis}
            selection={selection}
            onSelect={handleSelect}
            placementKind={placementKind}
            onPlaceNode={handlePlaceNode}
            onCreateEdge={handleCreateEdge}
            onConnectionRejected={flashMessage}
            onDockNodes={handleDockNodes}
            snapToGrid={snapToGrid}
            gridSpacing={gridSpacing}
            armedEdgeStyle={armedEdgeStyle}
            onApplyEdgeStyle={handleApplyEdgeStyle}
            onRunningChange={(running) => {
              setIsRunning(running);
              if (running) heldBySeekRef.current = false;
            }}
            sketchLayer={sketchLayer}
            sketchArmed={sketchArmed}
            sketchStyle={sketchStyle}
            onCreateSketch={handleCreateSketch}
            annotationLayer={annotationLayer}
            onDropAnnotation={handleDropAnnotation}
            onLockedBackdropClick={() => flashMessage('That map is locked. Double-click it, or open Objects (bottom left), to unlock it.')}
            customIconLibrary={customIconLibrary}
            overlayClock={overlayClock}
            cues={cues}
            sceneSpans={sceneSpans}
            multiSelectArmed={multiSelectArmed}
            quickSelectFilter={quickSelectFilter}
            moveArmed={moveArmed}
            rotateArmed={rotateArmed}
            measureArmed={measureArmed}
            canvasBackground={canvasBackground}
            onCursorWorldPositionChange={cursorStore.set}
            onViewChange={handleViewChange}
            preview={presenting}
            showPathDirection={showPathDirection}
            frameRatio={videoFormatRatio(videoFormat)}
            onFrame={() => frameHandlerRef.current()}
            onNodeSound={handleNodeSound}
            showNodeWarnings={showNodeWarnings}
          />
        </div>
        <div style={editorChrome}>
        <RevealPreviewContext.Provider value={(key) => fluxCanvasRef.current?.previewReveal(key)}>
        <PropertiesPanel
          onImportCustomIcon={handleImportCustomIcon}
          selection={selection}
          graph={graph}
          skinConfig={skinConfig}
          floorLayout={floorLayout}
          sketchLayer={sketchLayer}
          annotationLayer={annotationLayer}
          cameraScenes={cameraScenes}
          customIconLibrary={customIconLibrary}
          overlayClock={overlayClock}
          objectRegistry={objectRegistry}
          onDelete={handleDeleteSelection}
          onUpdateAnnotationLabel={handleUpdateAnnotationLabel}
          onDuplicate={handleDuplicateSelection}
          onConvertSketch={handleConvertSketchToPath}
          onPinSketchEnd={handlePinSketchEnd}
          onBatchConvertSketches={handleBatchConvertSketches}
          onBatchRestyleEdges={handleBatchRestyleEdges}
          selectedCameraScene={cameraScenes.find((s) => s.id === selectedCameraSceneId) ?? null}
          sceneLayoutSection={(() => {
            const scene = cameraScenes.find((s) => s.id === selectedCameraSceneId);
            return scene ? (
              <SceneLayoutSection
                key={scene.id}
                scene={scene}
                editing={layoutEditSceneId === scene.id}
                hasPrevious={cameraScenes.indexOf(scene) > 0}
                onEdit={() => handleStartLayoutEdit(scene.id)}
                onDone={handleEndLayoutEdit}
                onCopyPrevious={() => handleCopyPreviousLayout(scene.id)}
                onApplyToBoard={() => handleApplyLayoutToBoard(scene.id)}
                onClear={() => updateSceneLayout(scene.id, () => undefined)}
              />
            ) : null;
          })()}
          sceneElementFields={(() => {
            const scene = cameraScenes.find((s) => s.id === layoutEditSceneId);
            return scene && selection ? (
              <SceneElementFields
                key={`${scene.id}:${selection.type}:${'id' in selection ? selection.id : ''}`}
                selection={selection}
                layout={scene.layout}
                graph={graph}
                floorLayout={floorLayout}
                annotationLayer={annotationLayer}
                onElement={handleLayoutElement}
                onEdgeBow={(edgeId, bow) => updateSceneLayout(scene.id, (layout) => withEdge(layout, edgeId, { bow }))}
                onResetElement={(elementKey) => updateSceneLayout(scene.id, (layout) => withoutElement(layout, elementKey))}
                onResetEdge={(edgeId) => updateSceneLayout(scene.id, (layout) => withoutEdge(layout, edgeId))}
                canAct={(elementKey) => {
                  const worn = elementKey.startsWith(ANNOTATION_KEY) ? annotationLayer.get(elementKey.slice(ANNOTATION_KEY.length))?.customIconId : skinConfig.getNodeCharacter(elementKey)?.character;
                  return !!worn && !!characterShape(worn);
                }}
                onAction={(elementKey, action) => updateSceneLayout(scene.id, (layout) => withAction(layout, elementKey, action))}
              />
            ) : null;
          })()}
          onCloseCameraScene={() => setSelectedCameraSceneId(null)}
          onRenameCameraScene={handleRenameCameraScene}
          onJumpToCameraScene={handleJumpToCameraScene}
          onUpdateCameraScenePosition={handleUpdateCameraScenePosition}
          onUpdateCameraSceneTransition={handleUpdateCameraSceneTransition}
          onUpdateCameraSceneDelay={handleUpdateCameraSceneDelay}
          onDeleteCameraScene={handleDeleteCameraScene}
          onUpdateCameraScene={handleUpdateCameraScene}
          onSetGlideEnd={handleSetGlideEnd}
          onRecordCameraScene={(id) => void handleRecordScene(id)}
          recordingBusy={isRecordingVideo}
          onMarketCommand={handleMarketCommand}
          getNodeState={(nodeId) => fluxCanvasRef.current?.getNodeState(nodeId)}
          graphPeriod={graphPeriod}
          graphAxis={graphAxis}
          cueEditor={(() => {
            const cue = cues.find((c) => c.id === selectedCueId);
            if (!cue) return undefined;
            return {
              id: cue.id,
              content: (
                <CueFields
                  cue={cue}
                  targets={listCueTargets()}
                  onChange={(patch) => changeCue(cue.id, patch)}
                  onDelete={() => changeCue(cue.id, null)}
                  onJump={() => {
                    overlayClock.seekSec(cue.atSec);
                    handleTimelineSeekEnd();
                  }}
                  onClose={() => setSelectedCueId(null)}
                />
              ),
            };
          })()}
        />
        </RevealPreviewContext.Provider>
        </div>
      </div>
      <div style={editorChrome}>
      {timelinePanelOpen && (
        <TimelinePanel
          overlayClock={overlayClock}
          cameraScenes={cameraScenes}
          onUpdateCameraSceneDelay={handleUpdateCameraSceneDelay}
          onSelectCameraScene={handleSelectCameraScene}
          annotationLayer={annotationLayer}
          onSelectAnnotation={(id) => updateSelection({ type: 'annotation', id })}
          selectedAnnotationId={selection?.type === 'annotation' ? selection.id : null}
          onClose={() => {
            setSelectedAudioClipId(null);
            setTimelinePanelOpen(false);
          }}
          height={timelinePanelHeight}
          onResizeHeight={setTimelinePanelHeight}
          onTogglePlay={handleToggleTimelinePlayback}
          onSeek={() => {
            setLayoutEditSceneId(null);
            restoreSimAt();
          }}
          onSeekEnd={handleTimelineSeekEnd}
          guideAudio={guideAudio}
          getPlannedEnd={plannedRecordingEnd}
          onSetEnd={(sec) => setRecordEndText(sec === null ? '' : String(sec))}
          endLocked={isRecordingVideo}
          onImportGuideAudio={handleImportGuideAudio}
          onRelinkGuideClip={handleRelinkGuideClip}
          selectedAudioClipId={selectedAudioClipId}
          onSelectAudioClip={selectAudioClip}
          onSplitAudioClip={splitAudioClip}
          onDeleteAudioClip={deleteAudioClip}
          onSetAudioFades={(id, fades) => editAudio(() => guideAudio.setFades(id, fades))}
          cues={cues}
          cueTargets={listCueTargets}
          selectedCueId={selectedCueId}
          onSelectCue={selectCue}
          onMoveCue={(id, atSec) => changeCue(id, { atSec })}
          onAddCue={addCueAtPlayhead}
        />
      )}
      </div>
      {fastExport && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 10002, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', paddingBottom: 28, pointerEvents: 'auto', background: 'rgba(0,0,0,0.25)' }}>
          <div
            role="status"
            aria-live="polite"
            style={{ width: 460, padding: '14px 18px', borderRadius: 10, background: '#1f2328', color: '#fff', fontFamily: 'system-ui, sans-serif', boxShadow: '0 8px 32px rgba(0,0,0,0.5)' }}
          >
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
              {fastExport.phase === 'Rendering'
                ? `Rendering frame ${fastExport.frame.toLocaleString()} / ${fastExport.total.toLocaleString()} — ${Math.floor((fastExport.frame / Math.max(1, fastExport.total)) * 100)}% complete`
                : 'Preparing the export…'}
            </div>
            <div style={{ height: 8, borderRadius: 4, background: '#3a4048', overflow: 'hidden' }}>
              <div style={{ width: `${(fastExport.frame / Math.max(1, fastExport.total)) * 100}%`, height: '100%', background: '#3b82f6' }} />
            </div>
            {fastExport.etaSec !== undefined && <div style={{ fontSize: 13, color: '#e5e7eb', marginTop: 8 }}>About {formatDuration(fastExport.etaSec)} left</div>}
            {fastExport.stats && <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 8, lineHeight: 1.4 }}>{fastExport.stats}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
              <button
                type="button"
                onClick={() => {
                  fastCancelRef.current = true;
                }}
                style={{ padding: '5px 14px', borderRadius: 6, border: '1px solid #6b7280', background: 'transparent', color: '#fff', cursor: 'pointer', fontSize: 12 }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
      {saveToast && (
        <div
          role="status"
          style={{
            position: 'fixed',
            top: 56,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 10001,
            padding: '9px 16px',
            borderRadius: 8,
            fontSize: 13,
            fontWeight: 600,
            fontFamily: 'system-ui, sans-serif',
            color: '#fff',
            background: saveToast.ok ? '#2f8f57' : '#c0392b',
            boxShadow: '0 6px 24px rgba(0,0,0,0.35)',
          }}
        >
          {saveToast.ok ? '✓ ' : '⚠ '}
          {saveToast.text}
        </div>
      )}
      {confirmRequest && (
        <ConfirmDialog
          title={confirmRequest.title}
          message={confirmRequest.message}
          confirmLabel={confirmRequest.confirmLabel}
          onCancel={() => setConfirmRequest(null)}
          onConfirm={() => {
            const act = confirmRequest.action;
            setConfirmRequest(null);
            act();
          }}
        />
      )}
      {templateDialog?.kind === 'hub' && (
        <ProjectsHub
          initialTab={templateDialog.tab}
          projects={projects}
          activeProjectId={activeProjectId}
          blocked={confirmRequest !== null}
          onClose={() => setTemplateDialog(null)}
          onOpenProject={(id) => leaveHub(() => void handleSwitchProject(id))}
          onCreateProject={(name) => leaveHub(() => void handleCreateProject(name))}
          onRenameProject={handleRenameProject}
          onDuplicateProject={handleDuplicateProject}
          onDeleteProject={requestDeleteProject}
          onOpenFile={() => leaveHub(() => void handleOpenProjectFile())}
          onSaveAsFile={() => leaveHub(() => void handleExportProject())}
          onSaveAsTemplate={() => leaveHub(() => void handleSaveAsTemplate())}
          onUseTemplate={(t) => void handleUseTemplate(t)}
        />
      )}
      {templateDialog?.kind === 'save' && (
        <SaveTemplateDialog
          defaultName={templateDialog.defaultName}
          defaultStyle={templateDialog.style}
          thumbnail={templateDialog.thumbnail}
          aspect={aspectLabel(templateDialog.format)}
          onSave={(name, description, style) => void confirmSaveTemplate(templateDialog, name, description, style)}
          onCancel={() => setTemplateDialog(null)}
        />
      )}
      {templateDialog?.kind === 'name' && (
        <NameProjectDialog
          defaultName={templateDialog.defaultName}
          onSave={(name) => confirmProjectName(templateDialog.projectId, name)}
          onCancel={() => setTemplateDialog(null)}
        />
      )}
      <div style={editorChrome}>
      <StatusBar
        isRunning={isRunning}
        onToggleObjects={toggleObjectsPanel}
        objectsShown={leftPanelView === 'objects'}
        onPlayPauseClick={handlePlayPauseClick}
        onResetClick={requestResetSimulation}
        instructionText={instructionText}
        isWarning={transientMessage !== null}
        cursorStore={cursorStore}
        viewStore={viewStore}
        snapToGrid={snapToGrid}
        gridSpacing={gridSpacing}
      />
      </div>
      {presenting && <PreviewHint />}
      {objectsManagerOpen && (
        <ObjectRegistryManager
          objectRegistry={objectRegistry}
          isTypeInUse={isObjectTypeInUse}
          onClose={() => setObjectsManagerOpen(false)}
        />
      )}
    </div>
  );
}

/** Brief reminder of the way out; it fades so the preview stays clean. */
function PreviewHint() {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const t = window.setTimeout(() => setVisible(false), 2200);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <div
      style={{
        position: 'fixed',
        bottom: 16,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 20,
        padding: '6px 12px',
        borderRadius: 6,
        fontSize: 12,
        fontFamily: 'system-ui, sans-serif',
        color: '#fff',
        background: 'rgba(20, 22, 28, 0.8)',
        pointerEvents: 'none',
        opacity: visible ? 1 : 0,
        transition: 'opacity 400ms',
      }}
    >
      Preview: press Tab, H or Esc to return
    </div>
  );
}
