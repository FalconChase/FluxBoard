import type { MotionSettings } from '../core/motion';
import { GraphModel } from '../core/GraphModel';
import type { ProjectAxis } from '../core/nodes/progressSections';
import { FloorLayout } from '../floor/floorLayout';
import type { SimSnapshot } from '../core/SimEngine';
import { SkinConfig, type NodeIconSkin } from '../skin/SkinConfig';
import type { NodeCharacter } from '../skin/reactiveCharacter';
import { isSfxId, nodeSfx, type SceneSound, type SfxId } from '../skin/sfx';
import type { EdgeSkin } from '../skin/pathSkin';
import { ObjectRegistry, type ObjectTypeDef } from '../skin/ObjectRegistry';
import { GroupRegistry, type GroupDef } from '../skin/GroupRegistry';
import { SketchLayer, type Sketch } from './sketchLayer';
import { AnnotationLayer, type Annotation } from './annotationLayer';
import type { CameraScene } from './cameraScenes';
import type { TimelineCue } from './timelineCues';
import type { AudioAssetSaved, AudioClip, GuideAudioSaved, GuideClipSaved } from './audioClips';
import type { CustomIconDef } from '../skin/customIconLibrary';
import type { CanvasBackground } from './theme';
import type { EdgeId, NodeDef, EdgeDef, NodeId } from '../core/types';
import type { Point } from '../floor/bezier';

/**
 * Save/load (Falcon, 2026-09-03: "my progress lost or gets unsaved
 * like when i minimised the app or some other actions my set up gets
 * lost. why is this?"). Root cause: FluxBoard never had a
 * persistence layer — App.tsx built a fresh in-memory graph every
 * mount. This module is the fix: serialize the four mutable stores
 * (GraphModel/FloorLayout/SkinConfig/SketchLayer) plus the small bit
 * of App-level canvas/sim state, to and from plain-JSON files on disk
 * via Tauri's fs plugin (FBD010 rev.3 — Falcon confirmed autosave +
 * plain JSON over SQLite, 2026-09-03).
 *
 * Multiple named projects (Falcon, same day: "the file tab... create
 * new projects, manages, and contains the existing/saved projects").
 * Each project is its own file at `projects/<id>.json`; a small
 * manifest file (`fluxbord-projects.json` — MANIFEST_FILE_NAME) lists
 * every known project (id, display name, last-opened time) and which
 * one is currently active, so reopening the app returns to the same
 * project rather than always some fixed one. `loadLegacySave` reads
 * the ORIGINAL single fixed-filename save (pre-multi-project) purely
 * for one-time migration — App.tsx wraps it as a new project the
 * first time this ships to an install that already had one, so
 * nobody's existing autosaved work goes missing.
 *
 * Deliberately does NOT touch NodeRuntimeState (spawn timers, queues,
 * counters) — that's live simulation state, not saved design, the
 * same reasoning design doc §4.4 already gives for keeping it out of
 * GraphModel. A reload resumes the SAVED GRAPH, not a frozen replay
 * of the simulation moment it was saved at.
 */

const LEGACY_SAVE_FILE_NAME = 'fluxboard-save.json';
const CUSTOM_ICONS_FILE_NAME = 'fluxboard-custom-icons.json';
const PROJECTS_DIR_NAME = 'projects';
const MANIFEST_FILE_NAME = 'fluxboard-projects.json';
const SAVE_VERSION = 1;

export interface ProjectMeta {
  id: string;
  name: string;
  lastOpenedAt: number;
  /** Made from a template and not named yet: the next Save asks for a name. */
  needsName?: boolean;
}

export interface ProjectsManifest {
  activeProjectId: string;
  projects: ProjectMeta[];
}

export interface CanvasSettings {
  gridSpacing: number;
  tickIntervalMs: number;
  /** Falcon, 2026-09-04: "settings on VIEW for workspace theme or
   * background color" -- optional so old saves (pre-this-field) still
   * parse; App.tsx defaults a missing value to 'white' when loading. */
  canvasBackground?: CanvasBackground;
  /** Economics, 2026-10-24: logic seconds per calendar day, shared by
   * every Salary/Account. Optional so old saves load (default 1). */
  secondsPerDay?: number;
  /** Show the background grid (View tab); undefined = shown. */
  showGrid?: boolean;
  /** SkyCity look and rules (View tab); undefined = off. */
  skyCity?: boolean;
  /** Days per column on every sections graph that follows the project; undefined = 1. */
  graphPeriod?: number;
  /** How graphs that follow the project label their columns (days, weeks, dates…); undefined = days. */
  graphAxis?: ProjectAxis;
  /** Node sound effects (Manage/View tab); undefined = on. */
  nodeSounds?: boolean;
  /** Loudness of all node sounds, 0..1; undefined = 1. */
  nodeSoundVolume?: number;
  /** Louder the closer the camera is to the node; undefined = on. */
  nodeSoundFollowCamera?: boolean;
  /** Share of their volume node sounds keep while the voiceover speaks,
   * 0..1; undefined = NODE_SOUND_UNDER_VOICE. */
  nodeSoundUnderVoice?: number;
  /** Sound on a camera scene change; undefined = off. */
  sceneSound?: SceneSound;
  /** Its loudness, 0..1; undefined = SCENE_SOUND_VOLUME. */
  sceneSoundVolume?: number;
}

interface EdgeGeometry {
  sourceAnchor: number;
  targetAnchor: number;
  bow: number;
  /** Falcon, 2026-09-05 ("one continuous path... treating it as
   * simple paths connected as one"): present only for an edge
   * converted from a multi-segment sketch -- optional so every
   * pre-existing save (and every ordinary single-segment edge in a
   * NEW save) parses exactly as before, same convention as
   * CanvasSettings.canvasBackground/ObjectRegistry.objectTypes. */
  interiorPoints?: Point[];
  segmentBows?: number[];
  /** 2026-09-18 (routing/layers/elevator build prompt, Phase 4):
   * present only when this edge is routed 'pcb' -- absent (the
   * ordinary case, and every pre-existing save) means bezier, same
   * "store only the non-default case" convention interiorPoints/
   * segmentBows above already use. Floor-layer state (FloorLayout's
   * own edgeRouteKind map), not an EdgeDef field -- same footing as
   * `bow` on this exact record, not GraphModel's edges array. */
  routeKind?: 'pcb' | 'arc';
}

interface NodeSkinEntry {
  zIndex: number;
  locked: boolean;
  /** Node icon + badge (Properties panel); optional so old saves load. */
  icon?: NodeIconSkin;
  /** Reactive character (Properties panel); optional likewise. */
  character?: NodeCharacter;
  /** Living motion; absent = holds still. */
  motion?: MotionSettings;
  /** The node's sound and volume, when set by hand; optional likewise. */
  sound?: SfxId;
  soundVolume?: number;
}

export interface SavedFile {
  version: number;
  /** Where the simulation was (day, tokens, counters); optional. */
  simState?: SimSnapshot;
  nodes: NodeDef[];
  edges: EdgeDef[];
  nodePositions: Record<NodeId, Point>;
  edgeGeometry: Record<EdgeId, EdgeGeometry>;
  nodeSkin: Record<NodeId, NodeSkinEntry>;
  edgeSkin: Record<EdgeId, EdgeSkin>;
  sketches: Sketch[];
  /** Canvas annotations (INSERT tab, 2026-09-09) — optional so
   * pre-existing saves (no version bump, same convention as
   * canvasBackground/objectTypes/groups) parse unchanged;
   * populateState falls back to no annotations at all when
   * absent. */
  annotations?: Annotation[];
  settings: CanvasSettings;
  /** OBJECTS registry (FBP011, 2026-09-05) — optional so pre-existing
   * saves (no version bump needed, same convention as
   * CanvasSettings.canvasBackground) parse unchanged; App.tsx/
   * populateState falls back to just the built-in default type when
   * absent. */
  objectTypes?: ObjectTypeDef[];
  /** Local groups (Falcon, 2026-09-06: "group into one group as a
   * local group") — optional so pre-existing saves (no version bump,
   * same convention as canvasBackground/objectTypes) parse unchanged;
   * populateState falls back to no groups at all when absent. */
  groups?: GroupDef[];
  /** Camera Scenes (2026-09-15, cameraScenes.ts) — named camera x/y/
   * zoom snapshots. Optional, no version bump — same convention as
   * every other field added here since objectTypes. Deliberately NOT
   * routed through serializeState/populateState/clearAllStores'
   * store-mutation parameters the way objectTypes/groups/annotations
   * are: there's no class/store instance backing this (see
   * cameraScenes.ts's own doc comment on why it's plain React state
   * in App.tsx instead), so App.tsx reads/writes this field directly
   * off the same raw SavedFile object it already has in hand at every
   * save/load call site — exactly the pattern `settings` itself
   * (gridSpacing/tickIntervalMs/canvasBackground) already uses,
   * except `settings` gets a return value from populateState and this
   * doesn't even need that, since it's read straight off `saved`. */
  cameraScenes?: CameraScene[];
  /** Timeline cues (timelineCues.ts), kept like cameraScenes. */
  cues?: TimelineCue[];
  /** The Timeline's audio line (audioClips.ts): the imported files, by name
   * and path, and the clips cut from them. Never the audio itself. Optional,
   * no version bump, like the fields above. */
  audioAssets?: AudioAssetSaved[];
  audioClips?: AudioClip[];
  /** Earlier versions' whole-file blocks; read and converted on load. */
  guideClips?: GuideClipSaved[];
  /** The first version stored one file here; also converted on load. */
  guideAudio?: GuideAudioSaved;
}

/** Sound and volume are written together, so loading needs no guessing. */
function nodeSfxEntry(skinConfig: SkinConfig, node: NodeDef): { sound: SfxId; soundVolume: number } {
  const { sound, volume } = nodeSfx(skinConfig, node);
  return { sound, soundVolume: volume };
}

/** Reads everything out of the four live stores (they're the single
 * source of truth, design doc §4.6 — this never keeps its own copy)
 * into one plain-JSON-serializable snapshot. */
export function serializeState(
  graph: GraphModel,
  floorLayout: FloorLayout,
  skinConfig: SkinConfig,
  sketchLayer: SketchLayer,
  annotationLayer: AnnotationLayer,
  objectRegistry: ObjectRegistry,
  groupRegistry: GroupRegistry,
  settings: CanvasSettings,
): SavedFile {
  const nodes = graph.getAllNodes();
  const edges = graph.getAllEdges();

  const nodePositions: Record<NodeId, Point> = {};
  const nodeSkin: Record<NodeId, NodeSkinEntry> = {};
  for (const node of nodes) {
    const pos = floorLayout.getNodePosition(node.id);
    if (pos) nodePositions[node.id] = pos;
    const nodeIcon = skinConfig.getNodeIcon(node.id);
    const character = skinConfig.getNodeCharacter(node.id);
    const sound = skinConfig.getNodeSound(node.id);
    nodeSkin[node.id] = {
      zIndex: skinConfig.getNodeZIndex(node.id),
      locked: skinConfig.getNodeLocked(node.id),
      ...(nodeIcon ? { icon: { ...nodeIcon } } : {}),
      ...(character ? { character: { ...character } } : {}),
      ...(skinConfig.getNodeMotion(node.id) ? { motion: { ...skinConfig.getNodeMotion(node.id)! } } : {}),
      ...(sound || skinConfig.getNodeSoundVolume(node.id) !== undefined ? nodeSfxEntry(skinConfig, node) : {}),
    };
  }

  const edgeGeometry: Record<EdgeId, EdgeGeometry> = {};
  const edgeSkin: Record<EdgeId, EdgeSkin> = {};
  for (const edge of edges) {
    const anchors = floorLayout.getEdgeAnchors(edge.id);
    if (anchors) {
      const interiorPoints = floorLayout.getEdgeInteriorPoints(edge.id);
      const segmentBows = floorLayout.getEdgeSegmentBows(edge.id);
      edgeGeometry[edge.id] = {
        sourceAnchor: anchors.sourceAnchor,
        targetAnchor: anchors.targetAnchor,
        bow: floorLayout.getEdgeBow(edge.id),
        ...(interiorPoints && interiorPoints.length > 0 ? { interiorPoints, segmentBows } : {}),
        ...(floorLayout.getEdgeRouteKind(edge.id) !== 'bezier' ? { routeKind: floorLayout.getEdgeRouteKind(edge.id) as 'pcb' | 'arc' } : {}),
      };
    }
    edgeSkin[edge.id] = skinConfig.getEdgeSkin(edge.id);
  }

  return {
    version: SAVE_VERSION,
    nodes,
    edges,
    nodePositions,
    edgeGeometry,
    nodeSkin,
    edgeSkin,
    sketches: sketchLayer.getAll(),
    annotations: annotationLayer.getAll(),
    settings,
    objectTypes: objectRegistry.list(),
    groups: groupRegistry.getAll(),
  };
}

/** Empties all four live stores in place — same cascade App.tsx's
 * handleDeleteSelection already uses for a single node (removeNode
 * returns the edge ids it cascaded away, so Floor/Skin can drop them
 * too), just run over every node. Existing store INSTANCES are kept
 * (never replaced) so App.tsx's stable useMemo singletons, and every
 * child component holding a reference to them, stay valid across a
 * load — only their contents change. Called right before
 * populateState so a load fully replaces whatever demo/previous graph
 * was showing, rather than merging into it. */
export function clearAllStores(
  graph: GraphModel,
  floorLayout: FloorLayout,
  skinConfig: SkinConfig,
  sketchLayer: SketchLayer,
  annotationLayer: AnnotationLayer,
  objectRegistry: ObjectRegistry,
  groupRegistry: GroupRegistry,
): void {
  for (const node of graph.getAllNodes()) {
    const cascadedEdgeIds = graph.removeNode(node.id);
    floorLayout.removeNodePosition(node.id);
    skinConfig.removeNode(node.id);
    for (const edgeId of cascadedEdgeIds) {
      floorLayout.removeEdgeCurve(edgeId);
      skinConfig.removeEdge(edgeId);
    }
  }

  for (const sketch of sketchLayer.getAll()) {
    sketchLayer.remove(sketch.id);
  }

  for (const annotation of annotationLayer.getAll()) {
    annotationLayer.remove(annotation.id);
  }

  // Every node above is already gone, so no sketch reservation could
  // still be meaningful — drops the records outright (Falcon,
  // 2026-09-05's port-snapping feature) rather than leaving stale
  // entries keyed by ids the project being loaded might reuse.
  floorLayout.clearReservations();

  // Falcon, 2026-09-05 (FBP011): resets back to just the built-in
  // default type — populateState (below) re-seeds from the incoming
  // project's own saved list right after this runs, same "clear then
  // repopulate the SAME instance" pattern as every other store here.
  objectRegistry.replaceAll([]);

  // Falcon, 2026-09-06: every node/edge/sketch above is already gone,
  // so no group membership could still be meaningful — same "drop
  // stale records outright" convention floorLayout.clearReservations
  // already uses just above.
  groupRegistry.clear();
}

/** Reconciles every edge's sourcePort/targetPort to match its actual
 * floor-layer anchor (2026-09-10, Falcon: "the ports are named
 * according to compass like the N,NE,SE,S,SW,W,NW" — confirmed via
 * AskUserQuestion: ports auto-derived from the physical anchor). An
 * edge's logical port now just IS the octagon anchor it's plugged
 * into (GraphModel.updateEdgePorts's own doc comment), which every
 * App.tsx edge-creation call site sets correctly at creation time —
 * this is only for edges that reached their current sourcePort/
 * targetPort some OTHER way: a save file written before this change
 * (every wire's port stuck at whatever it was pre-migration, usually
 * 0 even where its real anchors differ — exactly the "3 wires, 1
 * weight field" bug report that prompted this), or the built-in demo
 * graph, whose edges are hand-authored the same pre-migration way. A
 * no-op for any edge with no recorded anchor at all (nothing to
 * reconcile against) or already in sync. */
export function syncEdgePortsToAnchors(graph: GraphModel, floorLayout: FloorLayout): void {
  for (const edge of graph.getAllEdges()) {
    const anchors = floorLayout.getEdgeAnchors(edge.id);
    if (!anchors) continue;
    if (edge.sourcePort !== anchors.sourceAnchor || edge.targetPort !== anchors.targetAnchor) {
      graph.updateEdgePorts(edge.id, { sourcePort: anchors.sourceAnchor, targetPort: anchors.targetAnchor });
    }
  }
}

/** Migrates every live Sensor→Gate `edgeKind: 'signal'` wire to the
 * new Command-mediated shape (design doc trigger-system finalization,
 * 2026-09-11 — Falcon: "surface this to me before assuming how to
 * migrate it", confirmed via AskUserQuestion: "Auto-insert a Command
 * node (Recommended)"). Before this, a Sensor wired straight into a
 * Gate drove that Gate's `open` state directly (sensor.ts's
 * evaluateSignals → gate.ts's hasSignalInput default of 'sensor');
 * Gate now only ever listens to a Command (hasSignalInput's default
 * flipped to 'command' — see gate.ts), so an un-migrated old wire
 * would silently stop doing anything the moment this ships.
 *
 * For every such wire this splices in a brand-new Command node
 * (`config: { verb: 'open', duration: 'latch' }` — Latch mode with
 * the 'open' verb is the exact behavioral equivalent of the old
 * direct level-mirror: the Gate opens whenever, and for exactly as
 * long as, the Sensor's condition holds true) at the wire's old
 * midpoint, replacing the single old edge with two new ones —
 * Sensor→Command and Command→Gate, both `edgeKind: 'signal'` and
 * styled copper, same as any other hand-drawn Sensor/Command wire
 * (App.tsx's handleCreateEdge). Deterministic child ids
 * (`${edge.id}__command` etc.) rather than coordinating with
 * App.tsx's nextIdRef, which this module has no access to — fine
 * since GraphModel.addNode/addEdge only need uniqueness, not any
 * particular id shape.
 *
 * Idempotent by construction: once run, no Sensor→Gate signal edge
 * exists any more for a second pass to find, same as
 * syncEdgePortsToAnchors above. A no-op on any project with no such
 * wire (the overwhelming majority, and every project saved after
 * this ships in the first place). */
export function migrateSensorGateToCommand(graph: GraphModel, floorLayout: FloorLayout, skinConfig: SkinConfig): void {
  const toMigrate = graph.getAllEdges().filter((edge) => {
    if (!edge.active || edge.edgeKind !== 'signal') return false;
    const source = graph.getNode(edge.source);
    const target = graph.getNode(edge.target);
    return source?.kind === 'sensor' && target?.kind === 'gate';
  });

  for (const edge of toMigrate) {
    const sensorId = edge.source;
    const gateId = edge.target;
    const commandId = `${edge.id}__command`;

    const sensorPos = floorLayout.getNodePosition(sensorId);
    const gatePos = floorLayout.getNodePosition(gateId);
    const midpoint: Point =
      sensorPos && gatePos
        ? { x: (sensorPos.x + gatePos.x) / 2, y: (sensorPos.y + gatePos.y) / 2 }
        : (sensorPos ?? gatePos ?? { x: 0, y: 0 });

    graph.addNode({ id: commandId, kind: 'command', config: { verb: 'open', duration: 'latch' } });
    floorLayout.setNodePosition(commandId, midpoint);

    // Drop the old direct wire first so its anchor bookings free up
    // before the two replacement wires claim their own (setEdgeCurve
    // auto-picks nearest-free, so an anchor the old edge was still
    // holding could otherwise get skipped over unnecessarily).
    graph.removeEdge(edge.id);
    floorLayout.removeEdgeCurve(edge.id);
    skinConfig.removeEdge(edge.id);

    const sensorCommandEdgeId = `${edge.id}__sensor-command`;
    const commandGateEdgeId = `${edge.id}__command-gate`;

    floorLayout.setEdgeCurve(sensorCommandEdgeId, sensorId, commandId);
    const sensorCommandAnchors = floorLayout.getEdgeAnchors(sensorCommandEdgeId);
    graph.addEdge({
      id: sensorCommandEdgeId,
      source: sensorId,
      target: commandId,
      sourcePort: sensorCommandAnchors?.sourceAnchor ?? 0,
      targetPort: sensorCommandAnchors?.targetAnchor ?? 0,
      flowRate: 0.15,
      active: true,
      edgeKind: 'signal',
    });
    skinConfig.setEdgeSkin(sensorCommandEdgeId, { style: 'copper' });

    floorLayout.setEdgeCurve(commandGateEdgeId, commandId, gateId);
    const commandGateAnchors = floorLayout.getEdgeAnchors(commandGateEdgeId);
    graph.addEdge({
      id: commandGateEdgeId,
      source: commandId,
      target: gateId,
      sourcePort: commandGateAnchors?.sourceAnchor ?? 0,
      targetPort: commandGateAnchors?.targetAnchor ?? 0,
      flowRate: 0.15,
      active: true,
      edgeKind: 'signal',
    });
    skinConfig.setEdgeSkin(commandGateEdgeId, { style: 'copper' });
  }
}

/** Populates the given (already-constructed, already-empty) stores
 * from a saved snapshot — mutates them in place rather than building
 * fresh instances, so callers can pass the SAME singleton instances
 * App.tsx has been using all along (see clearAllStores above for why
 * that matters). Nodes are added before their positions (FloorLayout
 * doesn't require it, but reads more naturally that way), and edges
 * are added — and their curves restored at the EXACT saved anchors
 * via FloorLayout.restoreEdgeCurve, not the nearest-free-anchor
 * auto-pick — only after every node exists (GraphModel.addEdge
 * validates both endpoints up front). Returns the saved canvas
 * settings for the caller to apply (grid spacing, tick interval)
 * since those live in App.tsx's own useState, not a store. */
export function populateState(
  saved: SavedFile,
  graph: GraphModel,
  floorLayout: FloorLayout,
  skinConfig: SkinConfig,
  sketchLayer: SketchLayer,
  annotationLayer: AnnotationLayer,
  objectRegistry: ObjectRegistry,
  groupRegistry: GroupRegistry,
): CanvasSettings {
  // Falcon, 2026-09-05 (FBP011): pre-existing saves have no
  // objectTypes field at all (optional, no version bump — same
  // convention as CanvasSettings.canvasBackground) — replaceAll([])
  // still guarantees the built-in default type exists, matching
  // exactly what every item rendered as before this registry existed.
  objectRegistry.replaceAll(saved.objectTypes ?? []);

  for (const node of saved.nodes) {
    graph.addNode(node);
    const pos = saved.nodePositions[node.id];
    if (pos) floorLayout.setNodePosition(node.id, pos);
    const skin = saved.nodeSkin[node.id];
    if (skin) {
      skinConfig.setNodeZIndex(node.id, skin.zIndex);
      skinConfig.setNodeLocked(node.id, skin.locked);
      if (skin.icon) skinConfig.setNodeIcon(node.id, skin.icon);
      if (skin.character) skinConfig.setNodeCharacter(node.id, skin.character);
      if (skin.motion) skinConfig.setNodeMotion(node.id, skin.motion);
      if (isSfxId(skin.sound)) skinConfig.setNodeSound(node.id, skin.sound);
      if (typeof skin.soundVolume === 'number') skinConfig.setNodeSoundVolume(node.id, skin.soundVolume);
      // Saved by the first version, where picking a sound meant full volume.
      else if (isSfxId(skin.sound) && skin.soundVolume === undefined) skinConfig.setNodeSoundVolume(node.id, 1);
    }
  }

  for (const edge of saved.edges) {
    graph.addEdge(edge);
    const geometry = saved.edgeGeometry[edge.id];
    if (geometry) {
      floorLayout.restoreEdgeCurve(
        edge.id,
        edge.source,
        geometry.sourceAnchor,
        edge.target,
        geometry.targetAnchor,
        geometry.bow,
      );
      // Falcon, 2026-09-05: layer a saved multi-segment shape back
      // on top of the plain single-bow curve restoreEdgeCurve just
      // built -- a no-op for every ordinary edge, which never has
      // these two fields at all.
      if (geometry.interiorPoints && geometry.segmentBows) {
        floorLayout.setEdgeSegments(edge.id, geometry.interiorPoints, geometry.segmentBows);
      }
      // 2026-09-18 (routing/layers/elevator build prompt, Phase 4):
      // same layer-on-top pattern as interiorPoints/segmentBows above
      // -- restoreEdgeCurve already built a bezier curve; this swaps
      // it for the chamfered one when the save says to, a no-op for
      // every edge (and every pre-existing save) that never set it.
      if (geometry.routeKind) {
        floorLayout.setEdgeRouteKind(edge.id, geometry.routeKind);
      }
    }
    const skin = saved.edgeSkin[edge.id];
    if (skin) skinConfig.setEdgeSkin(edge.id, skin);
  }

  // 2026-09-10 ("the ports are named according to compass"): a save
  // from before this change has every edge's sourcePort/targetPort
  // stuck at whatever they were pre-migration (usually 0, even when
  // the edge's real anchors — just restored above — differ) — this
  // reconciles them, one time, on load. See syncEdgePortsToAnchors's
  // own doc comment below for why this exists at all.
  syncEdgePortsToAnchors(graph, floorLayout);

  // 2026-09-11 (Command role-split finalization): a save from before
  // Gate stopped listening to Sensor directly still has the old wire
  // — splice in a Command node so it keeps behaving exactly as it
  // did. See migrateSensorGateToCommand's own doc comment above for
  // why this exists at all; idempotent, so this is safe to run on
  // every load regardless of whether the save actually needs it.
  migrateSensorGateToCommand(graph, floorLayout, skinConfig);

  // 2026-09-19 (routing/layers/elevator build prompt, mutual
  // route-separation follow-up): a file load is the other "settle"
  // point Falcon approved (alongside a node-drag release in
  // FluxCanvas.tsx) -- every pcb-routed edge just got its curve built
  // from restoreEdgeCurve/setEdgeRouteKind above, unaware of any
  // other edge, so this runs the same one-shot mutual-avoidance pass
  // once, after every edge (and the two migrations above, which can
  // themselves add/rewire edges) is in its final restored shape.
  floorLayout.settlePcbRoutes();

  for (const sketch of saved.sketches) {
    sketchLayer.add(sketch);
    // Re-book each attached end in FloorLayout's shared anchor pool
    // (Falcon, 2026-09-05) — edges were already restored above, so
    // any anchor they hold is correctly occupied by the time this
    // runs. Degrades gracefully to a floating end (rather than
    // throwing) if a saved reservation somehow conflicts.
    if (sketch.fromAttachment) {
      const ok = floorLayout.reserveAnchor(`${sketch.id}:from`, sketch.fromAttachment.nodeId, sketch.fromAttachment.anchorIndex);
      if (!ok) sketchLayer.update(sketch.id, { fromAttachment: null });
    }
    if (sketch.toAttachment) {
      const ok = floorLayout.reserveAnchor(`${sketch.id}:to`, sketch.toAttachment.nodeId, sketch.toAttachment.anchorIndex);
      if (!ok) sketchLayer.update(sketch.id, { toAttachment: null });
    }
  }

  // Falcon, 2026-09-09: annotations are pure UI scratch with no
  // reservation/anchor bookkeeping at all (unlike sketches) -- just
  // re-add every saved one directly.
  for (const annotation of saved.annotations ?? []) {
    annotationLayer.add(annotation);
  }

  // Falcon, 2026-09-06: re-seed groups last, once every node/edge/
  // sketch id they might reference already exists — absent on a
  // pre-existing save (optional field, no version bump), which is
  // exactly equivalent to no groups at all.
  groupRegistry.replaceAll(saved.groups ?? []);

  return saved.settings;
}

/** True while running inside the actual Tauri desktop shell — the fs
 * plugin's bridge only exists there, never in a plain `npm run dev`
 * browser tab (Milestone 2's original dev workflow). Save/load is a
 * silent no-op outside Tauri rather than an error, so `npm run dev`
 * keeps working exactly as it always has for quick iteration. */
function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/** Loads Tauri's fs plugin and makes sure the app's own AppData
 * directory exists (not guaranteed on a brand-new install — Tauri
 * doesn't pre-create it just because tauri.conf.json declares an
 * identifier) before any write happens. Shared by every write path
 * below so that check only lives in one place. '' addresses the base
 * directory itself, not a subfolder of it. */
async function readyFs() {
  const fs = await import('@tauri-apps/plugin-fs');
  const dirExists = await fs.exists('', { baseDir: fs.BaseDirectory.AppData });
  if (!dirExists) {
    await fs.mkdir('', { baseDir: fs.BaseDirectory.AppData, recursive: true });
  }
  return fs;
}

function projectFilePath(id: string): string {
  return `${PROJECTS_DIR_NAME}/${id}.json`;
}

/** A fresh, empty project's starting content — no nodes/edges/
 * sketches, just the given canvas settings. What "+ New project"
 * (the File tab) creates. */
export function makeBlankProjectData(settings: CanvasSettings): SavedFile {
  return {
    version: SAVE_VERSION,
    nodes: [],
    edges: [],
    nodePositions: {},
    edgeGeometry: {},
    nodeSkin: {},
    edgeSkin: {},
    sketches: [],
    annotations: [],
    settings,
    objectTypes: [],
    groups: [],
    cameraScenes: [],
    cues: [],
  };
}

/** Short, unique-enough id for a new project's filename — not a
 * user-facing name (that's ProjectMeta.name, freely editable). */
export function newProjectId(): string {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** Reads the project manifest (which projects exist, which is
 * active), or undefined if there isn't one yet (first run ever, a
 * pre-multi-project install that hasn't migrated yet, or running
 * outside Tauri). Corrupt/unreadable is treated the same as "none". */
export async function loadManifest(): Promise<ProjectsManifest | undefined> {
  if (!isTauri()) return undefined;
  try {
    const fs = await import('@tauri-apps/plugin-fs');
    const exists = await fs.exists(MANIFEST_FILE_NAME, { baseDir: fs.BaseDirectory.AppData });
    if (!exists) return undefined;
    const text = await fs.readTextFile(MANIFEST_FILE_NAME, { baseDir: fs.BaseDirectory.AppData });
    return JSON.parse(text) as ProjectsManifest;
  } catch (err) {
    console.error('FluxBoard: reading the project list failed', err);
    return undefined;
  }
}

/** Writes the project manifest. Failures are logged, not thrown —
 * same "never crash the app over a save" convention as every other
 * write here. */
export async function saveManifest(manifest: ProjectsManifest): Promise<void> {
  if (!isTauri()) return;
  try {
    const fs = await readyFs();
    await fs.writeTextFile(MANIFEST_FILE_NAME, JSON.stringify(manifest), { baseDir: fs.BaseDirectory.AppData });
  } catch (err) {
    console.error('FluxBoard: saving the project list failed', err);
  }
}

/** Falcon, 2026-09-09 ("can i make my own custom icon library...
 * became preloded on the app?"): a single shared file, NOT one of
 * the per-project ones below — every project reads/writes the SAME
 * list, so importing an icon in one project makes it available in
 * every other one immediately (App.tsx loads this once at app
 * startup, independent of which project is active). Same "treat any
 * failure as none, never crash the app over it" convention as every
 * other read here. */
export async function loadCustomIconLibraryFile(): Promise<CustomIconDef[]> {
  if (!isTauri()) return [];
  try {
    const fs = await readyFs();
    const exists = await fs.exists(CUSTOM_ICONS_FILE_NAME, { baseDir: fs.BaseDirectory.AppData });
    if (!exists) return [];
    const text = await fs.readTextFile(CUSTOM_ICONS_FILE_NAME, { baseDir: fs.BaseDirectory.AppData });
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? (parsed as CustomIconDef[]) : [];
  } catch (err) {
    console.error('FluxBoard: loading the custom icon library failed', err);
    return [];
  }
}

/** Called by App.tsx right after every import/delete — the library is
 * small and mutated rarely (a user action, not a per-tick autosave),
 * so there's no need for the debounced-tick convention the per-
 * project autosave uses. */
export async function saveCustomIconLibraryFile(icons: CustomIconDef[]): Promise<void> {
  if (!isTauri()) return;
  try {
    const fs = await readyFs();
    await fs.writeTextFile(CUSTOM_ICONS_FILE_NAME, JSON.stringify(icons), { baseDir: fs.BaseDirectory.AppData });
  } catch (err) {
    console.error('FluxBoard: saving the custom icon library failed', err);
  }
}

/** Reads one project's saved graph, or undefined if it's missing/
 * unreadable/running outside Tauri — same "treat as none" convention
 * as every other read here. */
export async function loadProjectFile(id: string): Promise<SavedFile | undefined> {
  if (!isTauri()) return undefined;
  try {
    const fs = await import('@tauri-apps/plugin-fs');
    const path = projectFilePath(id);
    const exists = await fs.exists(path, { baseDir: fs.BaseDirectory.AppData });
    if (!exists) return undefined;
    const text = await fs.readTextFile(path, { baseDir: fs.BaseDirectory.AppData });
    const parsed = JSON.parse(text) as SavedFile;
    if (parsed.version !== SAVE_VERSION) {
      console.warn(`FluxBoard: project "${id}" is save version ${parsed.version}, expected ${SAVE_VERSION} — ignoring it`);
      return undefined;
    }
    return parsed;
  } catch (err) {
    console.error(`FluxBoard: loading project "${id}" failed`, err);
    return undefined;
  }
}

/** Writes one project's graph — this is what autosave calls every
 * tick, targeting whichever project is currently active. */
/** Resolves true only when the file was really written. */
export async function saveProjectFile(id: string, saved: SavedFile): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    const fs = await readyFs();
    await fs.mkdir(PROJECTS_DIR_NAME, { baseDir: fs.BaseDirectory.AppData, recursive: true });
    await fs.writeTextFile(projectFilePath(id), JSON.stringify(saved), { baseDir: fs.BaseDirectory.AppData });
    return true;
  } catch (err) {
    console.error(`FluxBoard: saving project "${id}" failed`, err);
    return false;
  }
}

/** `.fbd` project file (Falcon, 2026-10-24: "projectname.fbd") — one
 * project as a standalone, shareable file: a small JSON wrapper around
 * the same SavedFile autosave writes. */
const FBD_FORMAT = 'fluxboard-project';

/** The text of a `.fbd` file; `extra` adds fields other readers ignore. */
export function fbdText(name: string, saved: SavedFile, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ format: FBD_FORMAT, name, saved, ...extra });
}

/** "Save as…": asks where to put `<name>.fbd` and writes it there.
 * Returns the chosen path, or undefined if cancelled/unavailable. */
export async function exportProjectToFile(name: string, saved: SavedFile): Promise<string | undefined> {
  if (!isTauri()) return undefined;
  try {
    const dialog = await import('@tauri-apps/plugin-dialog');
    const fs = await import('@tauri-apps/plugin-fs');
    const safe = name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'project';
    const path = await dialog.save({
      defaultPath: `${safe}.fbd`,
      filters: [{ name: 'FluxBoard project', extensions: ['fbd'] }],
    });
    if (!path) return undefined;
    await fs.writeTextFile(path, fbdText(name, saved));
    return path;
  } catch (err) {
    console.error('FluxBoard: exporting .fbd failed', err);
    return undefined;
  }
}

/** Parses the text of a `.fbd` file (also used when Windows launches the
 * app with a double-clicked file). Undefined if it isn't a compatible one. */
export function parseFbdText(text: string, fallbackName: string): { name: string; saved: SavedFile } | undefined {
  try {
    const parsed = JSON.parse(text) as { format?: string; name?: string; saved?: SavedFile };
    if (parsed.format !== FBD_FORMAT || !parsed.saved || parsed.saved.version !== SAVE_VERSION) {
      console.warn('FluxBoard: not a compatible .fbd file');
      return undefined;
    }
    return { name: (parsed.name && parsed.name.trim()) || fallbackName || 'Imported project', saved: parsed.saved };
  } catch (err) {
    console.error('FluxBoard: reading .fbd text failed', err);
    return undefined;
  }
}

/** "Open…": asks for a `.fbd` file and returns its project name + data,
 * or undefined if cancelled/unreadable/the wrong format/version. */
export async function importProjectFromFile(): Promise<{ name: string; saved: SavedFile } | undefined> {
  if (!isTauri()) return undefined;
  try {
    const dialog = await import('@tauri-apps/plugin-dialog');
    const fs = await import('@tauri-apps/plugin-fs');
    const picked = await dialog.open({
      multiple: false,
      directory: false,
      filters: [{ name: 'FluxBoard project', extensions: ['fbd'] }],
    });
    if (!picked || typeof picked !== 'string') return undefined;
    const stem = picked.split(/[\\/]/).pop()?.replace(/\.fbd$/i, '') ?? '';
    return parseFbdText(await fs.readTextFile(picked), stem);
  } catch (err) {
    console.error('FluxBoard: opening .fbd failed', err);
    return undefined;
  }
}

/* Custom templates (templates.ts): one `.fbd` each in AppData/templates.
 * A plain browser tab (`npm run dev`) has no files, so they are kept in
 * localStorage there. */
const TEMPLATES_DIR_NAME = 'templates';
const TEMPLATE_KEY_PREFIX = 'fluxboard-template:';
const templateFilePath = (id: string): string => `${TEMPLATES_DIR_NAME}/${id}.fbd`;

export async function listTemplateFiles(): Promise<{ id: string; text: string }[]> {
  try {
    if (!isTauri()) {
      return Object.keys(localStorage)
        .filter((k) => k.startsWith(TEMPLATE_KEY_PREFIX))
        .map((k) => ({ id: k.slice(TEMPLATE_KEY_PREFIX.length), text: localStorage.getItem(k) ?? '' }));
    }
    const fs = await import('@tauri-apps/plugin-fs');
    const baseDir = fs.BaseDirectory.AppData;
    if (!(await fs.exists(TEMPLATES_DIR_NAME, { baseDir }))) return [];
    const found: { id: string; text: string }[] = [];
    for (const entry of await fs.readDir(TEMPLATES_DIR_NAME, { baseDir })) {
      if (!entry.isFile || !entry.name.endsWith('.fbd')) continue;
      const id = entry.name.slice(0, -'.fbd'.length);
      try {
        found.push({ id, text: await fs.readTextFile(templateFilePath(id), { baseDir }) });
      } catch (err) {
        console.error(`FluxBoard: reading template "${id}" failed`, err);
      }
    }
    return found;
  } catch (err) {
    console.error('FluxBoard: listing templates failed', err);
    return [];
  }
}

/** Resolves true only when the template was really written. */
export async function writeTemplateFile(id: string, text: string): Promise<boolean> {
  try {
    if (!isTauri()) {
      localStorage.setItem(TEMPLATE_KEY_PREFIX + id, text);
      return true;
    }
    const fs = await readyFs();
    await fs.mkdir(TEMPLATES_DIR_NAME, { baseDir: fs.BaseDirectory.AppData, recursive: true });
    await fs.writeTextFile(templateFilePath(id), text, { baseDir: fs.BaseDirectory.AppData });
    return true;
  } catch (err) {
    console.error(`FluxBoard: saving template "${id}" failed`, err);
    return false;
  }
}

export async function deleteTemplateFile(id: string): Promise<boolean> {
  try {
    if (!isTauri()) {
      localStorage.removeItem(TEMPLATE_KEY_PREFIX + id);
      return true;
    }
    const fs = await import('@tauri-apps/plugin-fs');
    await fs.remove(templateFilePath(id), { baseDir: fs.BaseDirectory.AppData });
    return true;
  } catch (err) {
    console.error(`FluxBoard: deleting template "${id}" failed`, err);
    return false;
  }
}

/** Deletes one project's file from disk (the manifest entry is the
 * caller's own responsibility — App.tsx removes it and rewrites the
 * manifest right after this succeeds). Never called on the currently
 * ACTIVE project — the File tab disables that button — so there's
 * always something left open in the UI regardless of outcome here. */
export async function deleteProjectFile(id: string): Promise<void> {
  if (!isTauri()) return;
  try {
    const fs = await import('@tauri-apps/plugin-fs');
    await fs.remove(projectFilePath(id), { baseDir: fs.BaseDirectory.AppData });
  } catch (err) {
    console.error(`FluxBoard: deleting project "${id}" failed`, err);
  }
}

/** Reads the ORIGINAL pre-multi-project fixed save file
 * (`fluxboard-save.json`, SES024) — migration-only. App.tsx calls
 * this exactly once, the first time loadManifest() comes back empty,
 * so an install that already had SES024's single autosaved file gets
 * it wrapped into a new project instead of silently losing it. Once
 * the manifest exists this is never read again; the file itself is
 * left on disk untouched (harmless orphan) rather than deleted. */
export async function loadLegacySave(): Promise<SavedFile | undefined> {
  if (!isTauri()) return undefined;
  try {
    const fs = await import('@tauri-apps/plugin-fs');
    const exists = await fs.exists(LEGACY_SAVE_FILE_NAME, { baseDir: fs.BaseDirectory.AppData });
    if (!exists) return undefined;
    const text = await fs.readTextFile(LEGACY_SAVE_FILE_NAME, { baseDir: fs.BaseDirectory.AppData });
    const parsed = JSON.parse(text) as SavedFile;
    if (parsed.version !== SAVE_VERSION) return undefined;
    return parsed;
  } catch (err) {
    console.error('FluxBoard: reading the legacy save file failed', err);
    return undefined;
  }
}
