import { SCENE_SOUND_OPTIONS, type SceneSound } from '../skin/sfx';
import { playTransitionAloud } from './sfxPlayer';
import { SECTORS, sectorInfo, type Sector } from '../core/nodes/station';
import { SURFACES, type Surface } from '../skin/crowd';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { NodeKind } from '../core/types';
import { nodeKindLabel, nodeSkinDefaults } from '../skin/nodeSkin';
import { octagonVertices, traceClosedPath } from '../skin/octagon';
import { COPPER_IDLE_COLOR, type EdgeStyle } from '../skin/pathSkin';
import type { SketchStyle } from './FluxCanvas';
import type { RecordingEnd } from './exportAudio';
import {
  AUDIO_BITS_PER_SECOND,
  EXPORT_FPS,
  EXPORT_QUALITIES,
  VIDEO_FORMATS,
  estimateSizeMb,
  type ExportFps,
  type ExportQuality,
  type ExportSettings,
  type VideoFormat,
} from './videoExport';
import { hexWithAlpha } from '../skin/canvasUtil';
import { annotationIcons, ANNOTATION_ICON_COLOR, ANNOTATION_ICON_LABEL, ANNOTATION_ICON_ORDER } from '../skin/annotationIcons';
import type { AnnotationIconKind } from './annotationLayer';
import { FEATURED_CHARACTERS } from '../skin/characters';
import { ARCHITECTURAL_CHARACTERS, EDITORIAL_CHARACTERS, STUDIO_CHARACTERS, LINE_CHARACTERS, PICTOGRAM_CHARACTERS } from '../skin/people';
import { MAPS, findMap } from '../skin/maps';
import { backdropPicture } from '../skin/backdrop';
import { INK_ON_PAPER, imageStates, moodImageUrl } from '../skin/reactiveSvg';
import type { CustomIconDef, CustomIconLibrary } from '../skin/customIconLibrary';
import { InfoTooltip } from './InfoTooltip';
import { overflowRowStyle, overflowRowLabelStyle, overflowPanelListStyle, overflowBackButtonStyle, overflowSectionLabelStyle } from './overflowRowStyle';
import type { MediaDefaults } from './overlayEffects';
import { AXIS_UNITS, PERIOD_CHOICES, startDateOf, type ProjectAxis } from '../core/nodes/progressSections';
import {
  theme,
  CANVAS_BACKGROUND_LABELS,
  CANVAS_BACKGROUND_ORDER,
  CANVAS_THEMES,
  type CanvasBackground,
} from './theme';

export type RibbonTab = 'home' | 'insert' | 'view' | 'manage' | 'layers' | 'tools';

/** Multi-select's hover flyout (2026-09-05, Falcon: "when i hover
 * over to multiselect i want it to have a secondary popup selection
 * such as all (select all), paths only, nodes only, sketches only,
 * (soon possible others)"). A plain array so a future addition is one
 * more row, not new branching logic. */
export type QuickSelectKind = 'all' | 'nodes' | 'paths' | 'sketches';
const QUICK_SELECT_OPTIONS: { kind: QuickSelectKind; label: string }[] = [
  { kind: 'all', label: 'Select all' },
  { kind: 'nodes', label: 'Nodes only' },
  { kind: 'paths', label: 'Paths only' },
  { kind: 'sketches', label: 'Sketches only' },
];

/** Sketch's own hover flyout (2026-09-05, Falcon: "there is no way to
 * end the continious lines... proposing a path style... 'single
 * path','polypath','3-point-arc path'"). Mirrors Multi-select's
 * QUICK_SELECT_OPTIONS above -- same flyout pattern, different menu.
 * 3-point-arc path was proposed alongside these but explicitly
 * deferred by Falcon as the challenging one; not listed here yet. */
const SKETCH_STYLE_OPTIONS: { style: SketchStyle; label: string; hint: string }[] = [
  { style: 'single', label: 'Single path', hint: 'One drag = one segment, finishes on release' },
  { style: 'polypath', label: 'Polypath', hint: 'Click to place each point, double-click/Enter to finish' },
];

/** Falcon, 2026-09-10 ("i just want to categorize the nodes on the
 * options panel to be basic nodes and compound nodes"), confirmed
 * split: every kind that just moves/routes/gates an item without ever
 * changing WHAT it is stays "Basic"; the two kinds whose whole job is
 * producing a different item than what arrived (Mixer's recipe
 * output, Transform's type relabel) are "Compound". See
 * NodesOverflowPanel below for where the two section headers actually
 * render; KEPT_NODE_KINDS (the ribbon row's 4-icon subset) is a
 * separate, independently-picked list, unaffected by this grouping. */
export const BASIC_NODE_KINDS: NodeKind[] = [
  'source',
  'sink',
  'buffer',
  'distributor',
  'merger',
  'sorter',
  'gate',
  'sensor',
  'counter',
  'command',
  'time',
  'operation',
];
export const COMPOUND_NODE_KINDS: NodeKind[] = ['transform', 'mixer'];
/** Economics category (Falcon, 2026-10-24): nodes that model money.
 * Salary first; Allocator/Expense/Savings are planned. */
export const ECONOMICS_NODE_KINDS: NodeKind[] = ['salary', 'allocator', 'deductive', 'account', 'yield', 'price', 'debt'];
/** Charts / Market: the Order Book and Progress charts, the traders and their desk. */
export const MARKET_NODE_KINDS: NodeKind[] = ['orderbook', 'progress', 'collector', 'agent', 'desk', 'fx', 'tank'];
/** Full flat list, both categories concatenated -- kept for any future
 * caller that just needs "every node kind" without caring which
 * category it's in (nothing in this file needs that today; the two
 * lists above are what NodesOverflowPanel actually renders). */
/** Nodes that belong to the people side of the board. */
export const PEOPLE_NODE_KINDS: NodeKind[] = ['station'];
export const NODE_KINDS: NodeKind[] = [...BASIC_NODE_KINDS, ...COMPOUND_NODE_KINDS, ...ECONOMICS_NODE_KINDS, ...MARKET_NODE_KINDS, ...PEOPLE_NODE_KINDS];
/** Falcon, 2026-09-09 ("only show 4 icons... more or all will be
 * shown on the side panel", extended to Nodes/Paths/Modify "for
 * uniformity"): the 4 most-used node kinds shown in the ribbon row
 * itself -- NodesOverflowPanel below still lists all of NODE_KINDS
 * (7, then gate/sensor added the same day -- 9, then counter -- 10). */
const KEPT_NODE_KINDS: NodeKind[] = ['source', 'distributor', 'buffer', 'sink'];
/** 'copper'/"Wire" (2026-09-11 follow-up — Falcon: "why i still cant
 * see a wire option in paths", confirmed via AskUserQuestion: "Add a
 * manual Wire tool"): unlike the 4 plain styles above, arming this
 * one doesn't just paint whatever you draw — App.tsx's handleCreateEdge
 * (and its sketch-conversion/restyle siblings) still requires the two
 * ends to actually be a wire-compatible pair (Sensor/Gate/Command/
 * Counter/Time/Source) before it'll create or restyle anything as
 * copper; an incompatible pair is rejected with a flash message, same
 * as every other port-capacity/compatibility rule. This swatch exists
 * so drawing a wire is a deliberate, discoverable choice from the
 * Paths group instead of something that only ever happened as a side
 * effect of which two nodes you happened to drag between — the
 * automatic copper-on-compatible-pairs behavior itself is unchanged
 * (arming Trace/Conveyor/etc. and dragging between a Sensor and a
 * Gate still comes out copper too, exactly as before this existed). */
export const EDGE_STYLES: { style: EdgeStyle; label: string; color: string }[] = [
  { style: 'transparent', label: 'Transparent', color: theme.text3 },
  { style: 'trace', label: 'Trace', color: '#9aa1ad' },
  { style: 'conveyor', label: 'Conveyor', color: '#3d7fff' },
  { style: 'glassTube', label: 'Glass tube', color: '#17b3a3' },
  { style: 'copper', label: 'Wire', color: COPPER_IDLE_COLOR },
  { style: 'glow', label: 'Glow stream', color: '#ff7056' },
];

const KEPT_EDGE_STYLES: EdgeStyle[] = ['transparent', 'copper', 'glow', 'trace'];

/** On the ribbon itself; the rest of the sectors are under More. */
const RIBBON_SECTORS: Sector[] = ['residential', 'commercial', 'industrial', 'office'];

function SectorIcon({ sector, size }: { sector: Sector; size: number }) {
  const { color, label } = sectorInfo(sector);
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x={2} y={4} width={20} height={16} rx={2} fill={color} />
      <text x={12} y={16.5} textAnchor="middle" fontSize={12} fontWeight={800} fill="#fff" fontFamily="system-ui, sans-serif">
        {label[0]}
      </text>
    </svg>
  );
}

/** "More" for the Chambers and Paths groups. */
export function PeopleOverflowPanel({
  show,
  armedStation,
  onArmStation,
  onBack,
}: {
  show: 'chambers' | 'walks';
  armedStation: Sector | null;
  onArmStation: (mode: Sector) => void;
  onBack: () => void;
}) {
  return (
    <div style={overflowPanelListStyle}>
      <button type="button" onClick={onBack} style={overflowBackButtonStyle}>
        ✕ Close panel
      </button>
      <div style={overflowSectionLabelStyle}>{show === 'chambers' ? 'All chambers' : 'All people paths'}</div>
      {show === 'chambers' ? (
        <>
          {SECTORS.map(({ value, label, title }) => (
            <OverflowRowButton key={value} preview={<SectorIcon sector={value} size={24} />} label={label} title={title} active={armedStation === value} onClick={() => onArmStation(value)} />
          ))}
          <SceneryButton kind="office" label="Desk scene" title="Drag onto the board: a decorative room of desks, with no routes" />
        </>
      ) : (
        SURFACES.map(({ value, label }) => <SceneryButton key={value} kind="walkway" surface={value} label={label} title={`Drag onto the board: a ${label.toLowerCase()} path for people`} />)
      )}
    </div>
  );
}

const TABS: { tab: RibbonTab; label: string }[] = [
  { tab: 'home', label: 'Home' },
  { tab: 'insert', label: 'Insert' },
  { tab: 'view', label: 'View' },
  { tab: 'manage', label: 'Manage' },
  { tab: 'layers', label: 'Design' },
  { tab: 'tools', label: 'Tools' },
];

interface RibbonProps {
  onShowMoreChambers: () => void;
  onShowMorePeoplePaths: () => void;
  armedStation: Sector | null;
  onArmStation: (mode: Sector) => void;
  /** Title-strip project name (Falcon, 2026-09-04, comparing the port
   * against the mockup: "the rest are kind of missing" — the mockup's
   * title strip reads "FluxBoard — <project name>", centered). Null
   * while the manifest hasn't resolved yet (same brief window every
   * other project-aware UI already tolerates). */
  projectName: string | null;
  /** Quick-access Save (title strip). The real save is autosave every
   * 3s (App.tsx) — this just flushes it immediately on demand, same
   * function the project-switch/create flow already calls before
   * swapping projects. */
  onSaveNow: () => void;
  /** Opens the Projects & Templates hub. */
  onOpenHub: () => void;
  /** Export video (2026-10-24): click to start recording the canvas,
   * click again to stop and save (MP4, WebM fallback). */
  videoFormat: VideoFormat;
  exportSettings: ExportSettings;
  onExportSettingsChange: (settings: ExportSettings) => void;
  onVideoFormatChange: (f: VideoFormat) => void;
  showVideoGuide: boolean;
  showGhosts: boolean;
  onShowGhostsChange: (v: boolean) => void;
  onShowVideoGuideChange: (v: boolean) => void;
  isRecordingVideo: boolean;
  /** Mix the Timeline's guide audio into exported video. */
  includeAudio: boolean;
  onIncludeAudioChange: (v: boolean) => void;
  hasGuideAudio: boolean;
  /** Node sound effects, in playback and in exported video. */
  nodeSounds: boolean;
  onNodeSoundsChange: (v: boolean) => void;
  nodeSoundVolume: number;
  onNodeSoundVolumeChange: (v: number) => void;
  nodeSoundFollowCamera: boolean;
  onNodeSoundFollowCameraChange: (v: boolean) => void;
  nodeSoundUnderVoice: number;
  onNodeSoundUnderVoiceChange: (v: number) => void;
  /** Sound on each camera scene change. */
  sceneSound: SceneSound;
  onSceneSoundChange: (v: SceneSound) => void;
  sceneSoundVolume: number;
  onSceneSoundVolumeChange: (v: number) => void;
  /** Where Record from Start will stop, and why. */
  recordEnd: RecordingEnd;
  recordEndText: string;
  onRecordEndTextChange: (text: string) => void;
  /** Hides the editor for a clean full-screen look at the board. */
  onPreview: () => void;
  onToggleRecording: () => void;
  /** Undo/redo (Falcon, 2026-09-05: "i want to activate the undo and
   * redo features also") — full-project-snapshot history, App.tsx
   * owns the stack; these QAT icons are its only UI (Ctrl+Z/Ctrl+Y
   * also work, wired at the window level in App.tsx). Disabled
   * exactly when there's nothing to undo/redo. */
  canUndo: boolean;
  onUndo: () => void;
  canRedo: boolean;
  onRedo: () => void;

  activeTab: RibbonTab;
  onTabChange: (tab: RibbonTab) => void;

  armedKind: NodeKind | null;
  onArmKind: (kind: NodeKind | null) => void;
  armedEdgeStyle: EdgeStyle | null;
  onArmEdgeStyle: (style: EdgeStyle | null) => void;
  sketchArmed: boolean;
  onArmSketch: (armed: boolean) => void;
  sketchStyle: SketchStyle;
  onSketchStyleChange: (style: SketchStyle) => void;
  /** FBP014 (2026-09-05): marquee-drag + click-to-toggle multi
   * selection — mirrors sketchArmed's arm-then-act flow. */
  multiSelectArmed: boolean;
  onArmMultiSelect: (armed: boolean) => void;
  /** FBP016 (2026-09-06): the ribbon MODIFY group's Move/Rotate tools
   * -- arm-then-drag "modes", same convention Pan/Multi-select already
   * use, replacing the now-redundant Pan/hand tool (empty-canvas drag
   * already pans for free without arming anything). Both apply only
   * to the current selection when it's a single path or sketch --
   * Falcon, 2026-09-06: "move,flip(horisontally,vertically),
   * rotate(path and sketches only)". */
  moveArmed: boolean;
  onArmMove: (armed: boolean) => void;
  rotateArmed: boolean;
  onArmRotate: (armed: boolean) => void;
  /** TOOLS tab (Falcon, 2026-09-14: "i want to develop first in the
   * tool tab to measure the distance between node ... like a ruler",
   * confirmed via AskUserQuestion: a transient tape-measure, snapping
   * to ports/centers/the octagon body edge/grid, free otherwise) --
   * mirrors sketchArmed's arm-then-drag flow: while armed, any drag
   * on the canvas measures between its snapped start/end instead of
   * doing anything else, and nothing is added to the graph on
   * release. Mutually exclusive with every other arm state, same as
   * the rest of this list. */
  measureArmed: boolean;
  onArmMeasure: (armed: boolean) => void;

  canDelete: boolean;
  onDeleteSelection: () => void;
  /** FBP014 (2026-09-05): clones the current selection (a node, or a
   * multi-select group) offset a few grid cells over. */
  canDuplicate: boolean;
  onDuplicateSelection: () => void;
  /** Multi-select's hover flyout (2026-09-05) — replaces the
   * selection with every item of the given kind(s) and arms the tool. */
  onQuickSelect: (kind: QuickSelectKind) => void;
  /** FBP016 (2026-09-06): direct-apply Modify actions -- Flip mirrors
   * the selected path/sketch's interior shape across its own
   * horizontal/vertical center axis (its two true endpoints never
   * move); Group/Ungroup fold the current multi-selection into a
   * persisted GroupRegistry entry (or dissolve one back apart). */
  canFlip: boolean;
  onFlipSelection: (axis: 'horizontal' | 'vertical') => void;
  canGroup: boolean;
  onGroupSelection: () => void;
  canUngroup: boolean;
  onUngroupSelection: () => void;

  /** FBP011 (2026-09-05): opens the OBJECTS registry manager — a
   * modal overlay (ObjectRegistryManager.tsx) rather than a ribbon-
   * strip group, since a type isn't "armed then placed" like a node/
   * path kind, it's a library entry referenced from elsewhere. */
  onOpenObjectsManager: () => void;

  snapToGrid: boolean;
  onToggleSnapToGrid: () => void;
  gridSpacing: number;
  onGridSpacingChange: (spacing: number) => void;
  tickIntervalMs: number;
  onTickIntervalMsChange: (ms: number) => void;
  secondsPerDay: number;
  showGrid: boolean;
  skyCity: boolean;
  onSkyCityChange: (on: boolean) => void;
  /** Days per column for sections graphs that follow the project. */
  graphPeriod: number;
  onGraphPeriodChange: (days: number) => void;
  /** How graphs that follow the project label their columns. */
  graphAxis: ProjectAxis;
  onGraphAxisChange: (axis: ProjectAxis) => void;
  onShowGridChange: (v: boolean) => void;
  onSecondsPerDayChange: (s: number) => void;

  /** Falcon, 2026-09-10 ("toggle off option for path direction"): shows
   * or hides every path's direction arrowhead across the whole canvas.
   * Pure display preference, same App.tsx-owned on/off pattern as
   * snapToGrid; defaults to true (arrows shown, today's behavior). */
  showPathDirection: boolean;
  onToggleShowPathDirection: () => void;
  /** 2026-10-28: global switch for the red stuck-token node warning. */
  showNodeWarnings: boolean;
  onToggleShowNodeWarnings: () => void;
  canvasBackground: CanvasBackground;
  onCanvasBackgroundChange: (bg: CanvasBackground) => void;
  /** Falcon, 2026-09-09 ("import svgs or images for user custom"):
   * the shared, app-wide custom icon library — listed as draggable
   * swatches alongside the built-in icons on the INSERT tab. */
  customIconLibrary: CustomIconLibrary;
  onImportCustomIcon: (name: string, dataUrl: string) => unknown;
  onDeleteCustomIcon: (id: string) => void;
  /** Falcon, 2026-09-09 ("i want the icons to be in the left side
   * pannel never to collapse the ribbon in order to not scroll
   * sideward"): only a handful of built-in icons show here now (see
   * the Icons group below) -- this opens LeftPanel's full icon
   * library view (App.tsx owns that state) for the rest. */
  onShowMoreIcons: () => void;
  onUnlockBackdrops: () => void;
  /** Falcon, 2026-09-09 ("the same from nodes sections, paths and
   * modify... for uniformity"): same idea, one overflow view per
   * group -- each opens LeftPanel's full list for that group. */
  onShowMoreNodes: () => void;
  onShowMorePaths: () => void;
  onShowMoreModify: () => void;
  /** Camera Scenes (2026-09-15, second pass, MANAGE tab): mirrors the
   * "More" tiles above -- swaps LeftPanel (Falcon's "options panel")
   * into its CameraScenesPanel list. Ribbon itself carries no scene
   * data anymore (that all lives in LeftPanel/PropertiesPanel now, per
   * "i want the scenes reside at the options panel") -- this is just
   * the one entry point into it, same role onShowMoreNodes etc. play
   * for their own overflow views. */
  onShowCameraScenes: () => void;
  onShowObjects: () => void;
  objectsShown: boolean;
  onNewFromTemplate: () => void;
  onSaveAsTemplate: () => void;
  /** Animate Scenes (Falcon, third pass: "Animations section on the
   * MANAGE tab with the Animate tab on it beside the scenes section
   * ... this ANIMATE SCENES button will allow to continuously play or
   * auto play according with respect to the arrangement of the scene
   * lists"). Ribbon carries no playback state of its own -- just this
   * one toggle plus enough to know what to show. */
  isAnimatingScenes: boolean;
  canAnimateScenes: boolean;
  onToggleSceneAnimation: () => void;
  /** Records every scene from the start and stops by itself. */
  onRecordFromStart: () => void;
  /** Fast offline render of the whole video, not in real time. */
  onExportVideoFast: () => void;
  onPlayFromStart: () => void;
  onInsertMedia: () => void;
  onInsertFrame: () => void;
  mediaDefaults: MediaDefaults;
  onMediaDefaultsChange: (next: MediaDefaults) => void;
  /** Falcon, 2026-09-16, phase 1 of the bottom Timeline panel
   * proposal: Ribbon carries no timeline data of its own -- just this
   * toggle, same "one entry point, state lives elsewhere" role
   * onShowCameraScenes plays for the Scenes list. Replaces the
   * compact overlay-clock Play/Pause+scrubber this same MANAGE-tab
   * slot used to hold (Falcon: "replace it") -- the panel has its own,
   * better version of that control now. */
  timelinePanelOpen: boolean;
  onToggleTimelinePanel: () => void;
}

/**
 * Top ribbon chrome (Falcon's "TABS UI FRAMEWORKS" wireframe sheet,
 * approved as the "FluxBoard Ribbon UI" design mockup, then "Full
 * port now", 2026-09-04). HOME absorbs what used to be the left
 * panel's NODES/PATHS/OBJECTS tabs plus a MODIFY group — Delete,
 * Multi-select, Duplicate, Move, Rotate, Flip, Group and Ungroup are
 * all real now (FBP014, 2026-09-05: the deferred Tools-tab concept,
 * folded in here instead of a separate tab; FBP016, 2026-09-06:
 * Move/Flip/Rotate/Group/Ungroup, replacing the old Pan/hand tool). Objects opens ObjectRegistryManager.tsx (FBP011,
 * 2026-09-05 — first-pass registry: shape/size/color per item type,
 * a modal rather than a ribbon group since a type is a referenced
 * library entry, not an arm-then-place kind). VIEW absorbs the
 * properties panel's old "Canvas & simulation" section (grid
 * spacing, sim tick interval, snap-to-grid) plus the new workspace-
 * background setting Falcon asked for. TOOLS got its first real group
 * 2026-09-14 (the Measure/ruler tool). MANAGE got its first real group
 * 2026-09-15 (Camera Scenes' "Scenes" tile — see cameraScenes.ts).
 * LAYERS is still an inert placeholder — real content needs more spec
 * first (z-axis floor stacking — see claude/build-log.md).
 */
/** Counts up while mounted. Kept here so the once-a-second update does not
 * re-render the whole app during a recording. */
function RecordingTimer() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <span style={{ fontSize: 11, fontWeight: 700, color: '#dc2626', marginLeft: 2 }}>
      ● REC {String(Math.floor(seconds / 60)).padStart(2, '0')}:{String(seconds % 60).padStart(2, '0')}
    </span>
  );
}

export function Ribbon({
  projectName,
  onSaveNow,
  onOpenHub,
  videoFormat,
  exportSettings,
  onExportSettingsChange,
  onVideoFormatChange,
  showVideoGuide,
  showGhosts,
  onShowGhostsChange,
  onShowVideoGuideChange,
  isRecordingVideo,
  includeAudio,
  onIncludeAudioChange,
  hasGuideAudio,
  nodeSounds,
  onNodeSoundsChange,
  nodeSoundVolume,
  onNodeSoundVolumeChange,
  nodeSoundFollowCamera,
  onNodeSoundFollowCameraChange,
  nodeSoundUnderVoice,
  onNodeSoundUnderVoiceChange,
  sceneSound,
  onSceneSoundChange,
  sceneSoundVolume,
  onSceneSoundVolumeChange,
  recordEnd,
  recordEndText,
  onRecordEndTextChange,
  onPreview,
  onToggleRecording,
  canUndo,
  onUndo,
  canRedo,
  onRedo,
  activeTab,
  onTabChange,
  armedKind,
  onArmKind,
  armedEdgeStyle,
  onArmEdgeStyle,
  sketchArmed,
  onArmSketch,
  sketchStyle,
  onSketchStyleChange,
  multiSelectArmed,
  onArmMultiSelect,
  moveArmed,
  onArmMove,
  rotateArmed,
  onArmRotate,
  measureArmed,
  onArmMeasure,
  canDelete,
  onDeleteSelection,
  canDuplicate,
  onDuplicateSelection,
  onQuickSelect,
  canFlip,
  onFlipSelection,
  canGroup,
  onGroupSelection,
  canUngroup,
  onUngroupSelection,
  onOpenObjectsManager,
  snapToGrid,
  onToggleSnapToGrid,
  gridSpacing,
  onGridSpacingChange,
  tickIntervalMs,
  onTickIntervalMsChange,
  secondsPerDay,
  showGrid,
  skyCity,
  onSkyCityChange,
  graphPeriod,
  onGraphPeriodChange,
  graphAxis,
  onGraphAxisChange,
  onShowGridChange,
  onSecondsPerDayChange,
  showPathDirection,
  onToggleShowPathDirection,
  showNodeWarnings,
  onToggleShowNodeWarnings,
  canvasBackground,
  onCanvasBackgroundChange,
  customIconLibrary,
  onImportCustomIcon,
  onDeleteCustomIcon,
  onShowMoreIcons,
  onUnlockBackdrops,
  onShowMoreNodes,
  onShowMorePaths,
  onShowMoreModify,
  onShowMoreChambers,
  onShowMorePeoplePaths,
  armedStation,
  onArmStation,
  onShowCameraScenes,
  onShowObjects,
  objectsShown,
  onNewFromTemplate,
  onSaveAsTemplate,
  isAnimatingScenes,
  canAnimateScenes,
  onToggleSceneAnimation,
  onRecordFromStart,
  onExportVideoFast,
  onPlayFromStart,
  onInsertMedia,
  onInsertFrame,
  mediaDefaults,
  onMediaDefaultsChange,
  timelinePanelOpen,
  onToggleTimelinePanel,
}: RibbonProps) {
  // Multi-select's hover flyout (2026-09-05) — open while the mouse is
  // over the button OR the flyout itself. Rendered via a portal into
  // document.body (below) so it floats free of the ribbon row's
  // overflow-x scroll container — setting overflow-x to anything but
  // `visible` silently makes overflow-y `auto` too (one axis can't stay
  // `visible` while the other doesn't), which was clipping this flyout
  // and forcing a scroll of the whole row to see it in full. Any future
  // ribbon dropdown should follow the same anchor-ref + portal pattern.
  return (
    <div style={{ flexShrink: 0, background: theme.bgPanel, borderBottom: `1px solid ${theme.border}` }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          padding: '5px 10px',
          borderBottom: `1px solid ${theme.borderSoft}`,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flex: 1 }}>
          <QatIconButton title="Projects & Templates (Ctrl+O)" onClick={onOpenHub} icon={<FolderIcon />} />
          <QatIconButton title="Save now" onClick={onSaveNow} icon={<SaveIcon />} />
          <QatIconButton
            title={isRecordingVideo ? 'Stop recording and save the video' : 'Export video — records the canvas (MP4)'}
            onClick={onToggleRecording}
            icon={
              isRecordingVideo ? (
                <span style={{ width: 10, height: 10, borderRadius: 2, background: '#dc2626', display: 'block' }} />
              ) : (
                <ExportIcon />
              )
            }
          />
          {isRecordingVideo && <RecordingTimer />}
          <QatIconButton title="Preview without the editor (Tab or H)" onClick={onPreview} icon={<PlayIcon />} />
          <span style={{ width: 1, height: 16, background: theme.borderSoft, margin: '0 4px' }} />
          <QatIconButton
            title={canUndo ? 'Undo (Ctrl+Z)' : 'Nothing to undo'}
            disabled={!canUndo}
            onClick={onUndo}
            icon={<UndoIcon />}
          />
          <QatIconButton
            title={canRedo ? 'Redo (Ctrl+Y)' : 'Nothing to redo'}
            disabled={!canRedo}
            onClick={onRedo}
            icon={<RedoIcon />}
          />
        </div>
        <div style={{ fontSize: 13, fontWeight: 700, color: theme.text1, letterSpacing: 0.2, textAlign: 'center' }}>
          FluxBoard{projectName ? ` — ${projectName}` : ''}
        </div>
        <div style={{ flex: 1 }} />
      </div>
      <div style={{ display: 'flex', borderBottom: `1px solid ${theme.borderSoft}` }}>
        {TABS.map(({ tab, label }) => (
          <button key={tab} type="button" onClick={() => onTabChange(tab)} style={tabButtonStyle(activeTab === tab)}>
            {label}
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', alignItems: 'stretch', minHeight: 84, padding: '6px 10px', overflowX: 'auto', overflowY: 'visible' }}>
        {activeTab === 'home' && (
          <>
            <RibbonGroup
              title="Nodes"
              info='Only the 4 most-used node kinds show here — click "More" for all 7.'
            >
              <div style={{ display: 'flex', gap: 4 }}>
                {KEPT_NODE_KINDS.map((kind) => (
                  <NodeSwatchButton
                    key={kind}
                    kind={kind}
                    armed={armedKind === kind}
                    onClick={() => onArmKind(armedKind === kind ? null : kind)}
                  />
                ))}
                <MoreTileButton label="More" title="Show every node kind in the left panel" onClick={onShowMoreNodes} />
              </div>
            </RibbonGroup>
            <RibbonGroup
              title="Routes"
              info='Routes carry money and items between nodes. Click "More" for Sketch and the full set.'
            >
              <div style={{ display: 'flex', gap: 4 }}>
                {KEPT_EDGE_STYLES.map((kept) => EDGE_STYLES.find((e) => e.style === kept)!).map(({ style, label, color }) => (
                  <PathSwatchButton
                    key={style}
                    edgeStyle={style}
                    label={label}
                    color={color}
                    armed={armedEdgeStyle === style}
                    onClick={() => onArmEdgeStyle(armedEdgeStyle === style ? null : style)}
                  />
                ))}
                <MoreTileButton label="More" title="Show every route style (including Sketch) in the left panel" onClick={onShowMorePaths} />
              </div>
            </RibbonGroup>
            <RibbonGroup title="Chambers" info="The five sectors. Click one, then click the board. Draw routes to move money and goods, and paths for workers. Agricultural, Payroll, Storage and Elevator are under More.">
              <div style={{ display: 'flex', gap: 4, alignItems: 'flex-start' }}>
                {RIBBON_SECTORS.map((value) => (
                  <RibbonIconButton key={value} label={sectorInfo(value).label} title={`${sectorInfo(value).title}. Click, then click the board.`} active={armedStation === value} onClick={() => onArmStation(value)} icon={<SectorIcon sector={value} size={22} />} />
                ))}
                <MoreTileButton label="More" title="Show every chamber in the left panel" onClick={onShowMoreChambers} />
              </div>
            </RibbonGroup>
            <RibbonGroup title="Paths" info="Where people walk. Drag a path onto the board, then drag each end into a chamber.">
              <div style={{ display: 'flex', gap: 4, alignItems: 'flex-start' }}>
                {SURFACES.map(({ value, label }) => (
                  <SceneryButton key={value} kind="walkway" surface={value} label={label} title={`Drag onto the board: a ${label.toLowerCase()} path for people`} />
                ))}
                <MoreTileButton label="More" title="Show every people path in the left panel" onClick={onShowMorePeoplePaths} />
              </div>
            </RibbonGroup>
            <RibbonGroup
              title="Modify"
              info='Only 4 actions show here — click "More" for Rotate, Flip H/V, Group and Ungroup.'
            >
              <div style={{ display: 'flex', gap: 4 }}>
                <RibbonIconButton
                  label="Delete"
                  title={canDelete ? 'Delete the selected node or path (Delete/Backspace)' : 'Select something first'}
                  disabled={!canDelete}
                  onClick={onDeleteSelection}
                  icon={<DeleteIcon />}
                  dangerous
                />
                <MultiSelectToolButton
                  multiSelectArmed={multiSelectArmed}
                  onArmMultiSelect={onArmMultiSelect}
                  onQuickSelect={onQuickSelect}
                />
                <RibbonIconButton
                  label="Duplicate"
                  title={canDuplicate ? 'Clone the selected node(s), offset a few grid cells over' : 'Select a node first'}
                  disabled={!canDuplicate}
                  onClick={onDuplicateSelection}
                  icon={<DuplicateIcon />}
                />
                <RibbonIconButton
                  label="Move"
                  title="Drag to reshape the selected path/sketch's curve — its two ends stay pinned"
                  active={moveArmed}
                  onClick={() => onArmMove(!moveArmed)}
                  icon={<MoveIcon />}
                />
                <MoreTileButton label="More" title="Show every Modify action in the left panel" onClick={onShowMoreModify} />
              </div>
            </RibbonGroup>
          </>
        )}

        {activeTab === 'view' && (
          <>
            <RibbonGroup title="Workspace background">
              <div style={{ display: 'flex', gap: 6 }}>
                {CANVAS_BACKGROUND_ORDER.map((bg) => (
                  <BackgroundSwatchButton
                    key={bg}
                    bg={bg}
                    active={canvasBackground === bg}
                    onClick={() => onCanvasBackgroundChange(bg)}
                  />
                ))}
              </div>
            </RibbonGroup>
            <RibbonGroup title="Export video">
              <div style={{ display: 'flex', gap: 12 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <span style={{ fontSize: 10, fontWeight: 600, color: theme.text2 }}>Format</span>
                  <select
                    value={videoFormat}
                    disabled={isRecordingVideo}
                    onChange={(e) => onVideoFormatChange(e.target.value as VideoFormat)}
                    style={{
                      fontSize: 12,
                      padding: '5px 7px',
                      borderRadius: 5,
                      border: `1px solid ${theme.borderStrong}`,
                      color: theme.text1,
                      background: theme.bgPanel,
                    }}
                  >
                    {(Object.keys(VIDEO_FORMATS) as VideoFormat[]).map((f) => (
                      <option key={f} value={f}>
                        {VIDEO_FORMATS[f].label}
                      </option>
                    ))}
                  </select>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: theme.text2, cursor: 'pointer' }}>
                  <input type="checkbox" checked={showVideoGuide} onChange={(e) => onShowVideoGuideChange(e.target.checked)} />
                  Show frame guide
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: theme.text2, cursor: 'pointer' }} title="While paused, also show timed items that are off their time window, dimmed">
                  <input type="checkbox" checked={showGhosts} onChange={(e) => onShowGhostsChange(e.target.checked)} />
                  Show Ghosts
                </label>
                <IncludeAudioToggle checked={includeAudio} hasAudio={hasGuideAudio} disabled={isRecordingVideo} onChange={onIncludeAudioChange} />
                <NodeSoundsToggle checked={nodeSounds} disabled={isRecordingVideo} onChange={onNodeSoundsChange} />
              </div>
                <ExportQualityControls
                  settings={exportSettings}
                  disabled={isRecordingVideo}
                  onChange={onExportSettingsChange}
                  durationSec={recordEnd.endSec}
                  withAudio={includeAudio && hasGuideAudio}
                />
              </div>
            </RibbonGroup>
            <RibbonGroup title="Grid & snap">
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                <RibbonNumberField
                  label="Grid spacing"
                  value={gridSpacing}
                  min={4}
                  step={4}
                  onChange={onGridSpacingChange}
                />
                <RibbonToggleButton label="Show grid" active={showGrid} onClick={() => onShowGridChange(!showGrid)} />
                <RibbonToggleButton label="SkyCity Mode" active={skyCity} onClick={() => onSkyCityChange(!skyCity)} />
                <RibbonToggleButton label="Snap to grid" hint="F8" active={snapToGrid} onClick={onToggleSnapToGrid} />
              </div>
            </RibbonGroup>
            <RibbonGroup title="Routes">
              <RibbonToggleButton
                label="Show direction"
                active={showPathDirection}
                onClick={onToggleShowPathDirection}
              />
            </RibbonGroup>
            <RibbonGroup title="Graphs">
              <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }} title="One column of every sections graph that follows the project, counted from Day 1">
                <span style={{ fontSize: 10, fontWeight: 600, color: theme.text2 }}>Period (days per column)</span>
                <select
                  aria-label="Graph period"
                  value={graphPeriod}
                  onChange={(e) => onGraphPeriodChange(Number(e.target.value))}
                  style={{ fontSize: 12, padding: '5px 7px', borderRadius: 5, border: `1px solid ${theme.borderStrong}`, color: theme.text1, background: theme.bgPanel }}
                >
                  {[...new Set([...PERIOD_CHOICES, graphPeriod])].map((d) => (
                    <option key={d} value={d}>
                      {d === 1 ? 'Daily' : d === 7 ? 'Weekly (7 days)' : d === 30 ? 'Monthly (30 days)' : d === 90 ? 'Quarterly (90 days)' : d === 365 ? 'Yearly (365 days)' : `${d} days`}
                    </option>
                  ))}
                </select>
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }} title="What the columns of every sections graph that follows the project are labelled with">
                <span style={{ fontSize: 10, fontWeight: 600, color: theme.text2 }}>Axis labels</span>
                <select
                  aria-label="Graph axis labels"
                  value={graphAxis.unit ?? 'day'}
                  onChange={(e) => onGraphAxisChange({ ...graphAxis, unit: AXIS_UNITS.find((u) => u === e.target.value) ?? 'day' })}
                  style={{ fontSize: 12, padding: '5px 7px', borderRadius: 5, border: `1px solid ${theme.borderStrong}`, color: theme.text1, background: theme.bgPanel }}
                >
                  {AXIS_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {{ day: 'Days', week: 'Weeks', month: 'Months', year: 'Years', date: 'Dates' }[u]}
                    </option>
                  ))}
                </select>
              </label>
              {graphAxis.unit === 'date' && (
                <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }} title="The calendar day Day 1 falls on">
                  <span style={{ fontSize: 10, fontWeight: 600, color: theme.text2 }}>Day 1 is on</span>
                  <input
                    aria-label="Graph start date"
                    type="date"
                    value={startDateOf({}, graphAxis).toISOString().slice(0, 10)}
                    onChange={(e) => e.target.value && onGraphAxisChange({ ...graphAxis, startDate: e.target.value })}
                    style={{ fontSize: 12, padding: '4px 7px', borderRadius: 5, border: `1px solid ${theme.borderStrong}`, color: theme.text1, background: theme.bgPanel }}
                  />
                </label>
              )}
            </RibbonGroup>
            <RibbonGroup title="Warnings">
              <RibbonToggleButton
                label="Node warnings"
                active={showNodeWarnings}
                onClick={onToggleShowNodeWarnings}
              />
            </RibbonGroup>
            <RibbonGroup title="Simulation">
              <RibbonNumberField
                label="Tick interval (ms)"
                value={tickIntervalMs}
                min={10}
                step={10}
                onChange={(newTickMs) => {
                  // Bidirectional with "Real seconds per day": hold the
                  // real-time day length steady by re-deriving the stored
                  // logic seconds per day for the new tick interval.
                  const realSecondsPerDay = (secondsPerDay * tickIntervalMs) / 1000;
                  onTickIntervalMsChange(newTickMs);
                  onSecondsPerDayChange((realSecondsPerDay * 1000) / newTickMs);
                }}
              />
              {/* Real-time view of the same project setting: the stored
                * value stays logic seconds per day (saves unchanged);
                * this field shows/edits it as real seconds per day =
                * secondsPerDay x tickIntervalMs / 1000, so "1" here means
                * one calendar day passes every real second. */}
              <RibbonNumberField
                label="Real seconds per day"
                value={Math.round(((secondsPerDay * tickIntervalMs) / 1000) * 1000) / 1000}
                min={0.05}
                step={0.1}
                onChange={(realSeconds) => onSecondsPerDayChange((realSeconds * 1000) / tickIntervalMs)}
              />
            </RibbonGroup>
          </>
        )}

        {activeTab === 'insert' && (
          <>
            <RibbonGroup
              title="Charts / Market"
              info="Draw a path from Market Agents to an Order Book: they post resting orders, and trade when you trigger them or switch them to Automated. Draw paths from Accounts or Debts into a Progress Graph to chart them over time."
            >
              <div style={{ display: 'flex', gap: 4 }}>
                {MARKET_NODE_KINDS.map((kind) => (
                  <NodeSwatchButton key={kind} kind={kind} armed={armedKind === kind} onClick={() => onArmKind(armedKind === kind ? null : kind)} />
                ))}
              </div>
            </RibbonGroup>
            <RibbonGroup
              title="Icons"
              info='Drag an icon onto the canvas to drop a free-floating annotation there (no simulation meaning) — select it afterward to type a label or move it. Click "More" for the full set.'
            >
              <div style={{ display: 'flex', gap: 4 }}>
                <MoreTileButton label="More" title="Show every built-in icon in the left panel" onClick={onShowMoreIcons} />
              </div>
            </RibbonGroup>
            <RibbonGroup title="Text" info="Drag onto the canvas to drop a plain text box — no icon, no simulation meaning.">
              <TextBoxSwatchButton />
            </RibbonGroup>
            <RibbonGroup
              title="Callout / Media"
              info="Circle: drag onto the board or a node; it draws itself at its Start time and fades out at its End. Frame: a PNG, JPG, WebP or GIF in a cutout, oval, book or rounded frame with a caption; it stays on the board. Media: adds a PNG, JPG, WebP, GIF, MP4 or WebM in the middle of the video frame from the playhead. The seconds set how long new overlays stay up; change any one afterwards in Properties or on the Timeline. Video clips play without their own sound."
            >
              <div style={{ display: 'flex', gap: 4, alignItems: 'flex-start' }}>
                <CalloutSwatchButton />
                <RibbonIconButton label="Media" title="Add a temporary image, GIF or video clip" onClick={onInsertMedia} icon={<MediaIcon />} />
                <RibbonIconButton label="Frame" title="Add a framed picture of an author, a book or a company logo" onClick={onInsertFrame} icon={<FrameIcon />} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginRight: 18 }}>
                  <DefaultSecondsInput label="Image (s)" value={mediaDefaults.imageSec} onCommit={(imageSec) => onMediaDefaultsChange({ ...mediaDefaults, imageSec })} />
                  <DefaultSecondsInput label="GIF/clip (s)" value={mediaDefaults.clipSec} onCommit={(clipSec) => onMediaDefaultsChange({ ...mediaDefaults, clipSec })} />
                </div>
              </div>
            </RibbonGroup>
            <RibbonGroup title="Landmarks" info="Buildings and the sentiment gauge. Drag onto a node to attach one, or onto empty canvas to place it. Its mood follows the money it watches; set it by hand in Properties or with a Sensor → Command wire.">
              <div style={{ display: 'flex', gap: 4, alignItems: 'flex-start' }}>
                {FEATURED_CHARACTERS.map((icon) => (
                  <CustomIconSwatchButton key={icon.id} icon={icon} />
                ))}
              </div>
            </RibbonGroup>
            {([['Pictograms', PICTOGRAM_CHARACTERS], ['Line figures', LINE_CHARACTERS], ['Architectural', ARCHITECTURAL_CHARACTERS], ['Editorial Ink', EDITORIAL_CHARACTERS], ['Graphic Studio', STUDIO_CHARACTERS]] as const).map(([title, pack]) => (
              <RibbonGroup key={title} title={title} info="Standing, walking, sitting and thinking. Drag onto a node or empty canvas. To move people along a path, pick them as a source's item type.">
                <div style={{ display: 'flex', gap: 4, alignItems: 'flex-start' }}>
                  {/* The group names the style, so a tile only names the pose. */}
                  {pack.map((icon) => (
                    <CustomIconSwatchButton key={icon.id} icon={icon} label={icon.name.split(' ').pop()} />
                  ))}
                </div>
              </RibbonGroup>
            ))}
            <RibbonGroup
              title="Maps / Backdrops"
              info="Drag a map onto the canvas. Place and size it, then Lock as Background in Properties and build on top of it. Double-click a locked map, or press Unlock, to unlock it again. For another country, import its .svg under Custom, drag it on, and choose Lock as Background."
            >
              <div style={{ display: 'flex', gap: 4, alignItems: 'flex-start' }}>
                {MAPS.map((map) => (
                  <CustomIconSwatchButton key={map.id} icon={map} />
                ))}
                <MoreTileButton label="Unlock" title="Unlock every locked background" onClick={onUnlockBackdrops} />
              </div>
            </RibbonGroup>
            <RibbonGroup
              title="Custom (shared)"
              info="Import your own SVG or image (e.g. from Iconbuddy) — available in every project from then on, not just this one. Drag onto the canvas the same way as a built-in icon."
            >
              <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                <div style={customIconListStyle}>
                  {customIconLibrary.getAll().map((icon) => (
                    <CustomIconSwatchButton key={icon.id} icon={icon} onDelete={() => onDeleteCustomIcon(icon.id)} />
                  ))}
                </div>
                <ImportCustomIconButton onImport={onImportCustomIcon} />
              </div>
            </RibbonGroup>
          </>
        )}

        {activeTab === 'tools' && (
          <RibbonGroup
            title="Measure"
            info="Drag between any two points to measure the distance — snaps to a port dot, a node's center, its real octagon body edge, or a grid intersection, whichever is nearest, or falls back to the exact cursor point if nothing's close enough. Nothing is added to the graph; the line disappears on release."
          >
            <RibbonIconButton
              label="Measure"
              title="Drag to measure a distance — snaps to ports, node centers, node body edges, or the grid"
              active={measureArmed}
              onClick={() => onArmMeasure(!measureArmed)}
              icon={<MeasureIcon />}
            />
          </RibbonGroup>
        )}

        {activeTab === 'manage' && (
          <RibbonGroup
            title="Scenes"
            info='Named camera position + zoom snapshots. Click "Scenes" to see the saved list in the left panel — pick one there to jump to it and edit its position/transition in the Properties panel.'
          >
            <div style={{ display: 'flex', gap: 4 }}>
              <MoreTileButton label="Scenes" title="Show saved camera scenes in the left panel" onClick={onShowCameraScenes} />
            </div>
          </RibbonGroup>
        )}

        {activeTab === 'manage' && (
          <RibbonGroup
            title="Animation"
            info="Plays every saved scene in the order shown in the left panel's list, using each scene's own transition and delay, then stops automatically after the last one."
          >
            <div style={{ display: 'flex', gap: 4 }}>
              <RibbonIconButton
                label={isAnimatingScenes ? 'Stop' : 'Animate Scenes'}
                title={
                  isAnimatingScenes
                    ? 'Stop playing scenes'
                    : canAnimateScenes
                      ? 'Play through every saved scene in order'
                      : 'Save at least one scene first'
                }
                active={isAnimatingScenes}
                activeColor={theme.danger}
                disabled={!isAnimatingScenes && !canAnimateScenes}
                onClick={onToggleSceneAnimation}
                icon={isAnimatingScenes ? <StopIcon /> : <PlayIcon />}
                dangerous={isAnimatingScenes}
              />
              <RibbonIconButton
                label="Play From Start"
                title={
                  recordEnd.endSec > 0
                    ? 'Preview the whole video: reset the simulation to Day 1 and play scenes, cues, captions and audio from the start, without recording. Esc stops'
                    : 'Add a scene, a timed caption or guide audio first'
                }
                disabled={recordEnd.endSec <= 0 || isRecordingVideo}
                onClick={onPlayFromStart}
                icon={<PlayIcon />}
              />
              <RibbonIconButton
                label="Record from Start"
                title={
                  recordEnd.endSec > 0
                    ? 'Reset the simulation to Day 1, record scenes, captions and audio from the start, then stop automatically'
                    : 'Add a scene, a timed caption or guide audio first'
                }
                disabled={recordEnd.endSec <= 0 || isRecordingVideo}
                onClick={onRecordFromStart}
                icon={<ExportIcon />}
              />
              <RibbonIconButton
                label="Export Video"
                title={
                  recordEnd.endSec > 0
                    ? 'Fast Offline Render: renders every frame as fast as this computer can (no real-time wait) and saves an MP4 with the guide audio mixed in. Uses the format, quality and FPS shown here'
                    : 'Add a scene, a timed caption or guide audio first'
                }
                disabled={recordEnd.endSec <= 0 || isRecordingVideo}
                onClick={onExportVideoFast}
                icon={<ExportIcon />}
              />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, justifyContent: 'center', marginLeft: 4 }}>
                <IncludeAudioToggle checked={includeAudio} hasAudio={hasGuideAudio} disabled={isRecordingVideo} onChange={onIncludeAudioChange} />
                <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: theme.text2 }}>
                  End (s)
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label="Recording end in seconds"
                    value={recordEndText}
                    disabled={isRecordingVideo}
                    placeholder="auto"
                    onChange={(e) => onRecordEndTextChange(e.target.value)}
                    title="Where playback and Record from Start stop. Leave empty to stop after the last scene, caption or audio. You can also drag the END flag on the Timeline."
                    style={{ width: 46, fontSize: 11, padding: '2px 4px', borderRadius: 4, border: `1px solid ${theme.borderStrong}`, background: theme.bgPanel, color: theme.text1 }}
                  />
                </label>
                <span style={{ fontSize: 10, color: theme.text3, whiteSpace: 'nowrap' }}>{describeRecordEnd(recordEnd)}</span>
              </div>
              {/* The right margin keeps clear of the group's "i" badge. */}
              <div style={{ display: 'flex', marginLeft: 6, marginRight: 18 }}>
                <ExportQualityControls
                  settings={exportSettings}
                  disabled={isRecordingVideo}
                  onChange={onExportSettingsChange}
                  durationSec={recordEnd.endSec}
                  withAudio={includeAudio && hasGuideAudio}
                />
              </div>
            </div>
          </RibbonGroup>
        )}

        {activeTab === 'manage' && (
          <RibbonGroup title="Node sounds" info="Sources sound as they send an item, other nodes as they receive one. Sinks start at full volume and the rest off; set each node's sound and volume in its properties. Follow camera makes the nodes you are zoomed in on the loud ones, and silences those out of the picture or in a view of the whole board.">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, justifyContent: 'center', marginRight: 18 }}>
              <NodeSoundsToggle checked={nodeSounds} disabled={isRecordingVideo} onChange={onNodeSoundsChange} />
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: theme.text2, whiteSpace: 'nowrap' }}>
                Volume
                <input
                  type="range"
                  aria-label="Node sound volume"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(nodeSoundVolume * 100)}
                  disabled={!nodeSounds || isRecordingVideo}
                  onChange={(e) => onNodeSoundVolumeChange(Number(e.target.value) / 100)}
                  style={{ width: 80 }}
                />
                {Math.round(nodeSoundVolume * 100)}%
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: theme.text2, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                <input type="checkbox" checked={nodeSoundFollowCamera} disabled={!nodeSounds || isRecordingVideo} onChange={(e) => onNodeSoundFollowCameraChange(e.target.checked)} />
                Follow camera
              </label>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, justifyContent: 'center', marginRight: 18, fontSize: 11, color: theme.text2, whiteSpace: 'nowrap' }}>
              Under voice
              <input
                type="range"
                aria-label="Node sound volume while the voiceover speaks"
                title="How loud node sounds stay while the voiceover speaks. 100% leaves them alone, 0% silences them."
                min={0}
                max={100}
                step={5}
                value={Math.round(nodeSoundUnderVoice * 100)}
                disabled={!nodeSounds || isRecordingVideo}
                onChange={(e) => onNodeSoundUnderVoiceChange(Number(e.target.value) / 100)}
                style={{ width: 80 }}
              />
              {Math.round(nodeSoundUnderVoice * 100)}%
            </div>
          </RibbonGroup>
        )}

        {activeTab === 'manage' && (
          <RibbonGroup title="Transition sounds" info="A short sound as each camera scene after the first comes on, here and in exported video. It is turned down under the voiceover by the same Under voice setting as node sounds. A single scene can be muted in its properties.">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, justifyContent: 'center', marginRight: 18, fontSize: 11, color: theme.text2, whiteSpace: 'nowrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <select aria-label="Transition sound" value={sceneSound} disabled={isRecordingVideo} onChange={(e) => onSceneSoundChange(e.target.value as SceneSound)} style={{ fontSize: 11 }}>
                  {SCENE_SOUND_OPTIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <button type="button" disabled={sceneSound === 'off'} onClick={() => sceneSound !== 'off' && playTransitionAloud(sceneSound, sceneSoundVolume)} style={{ fontSize: 11, cursor: 'pointer' }}>
                  Test
                </button>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                Volume
                <input
                  type="range"
                  aria-label="Transition sound volume"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(sceneSoundVolume * 100)}
                  disabled={sceneSound === 'off' || isRecordingVideo}
                  onChange={(e) => onSceneSoundVolumeChange(Number(e.target.value) / 100)}
                  style={{ width: 80 }}
                />
                {Math.round(sceneSoundVolume * 100)}%
              </label>
            </div>
          </RibbonGroup>
        )}

        {activeTab === 'manage' && (
          <RibbonGroup title="Templates" info="Save a board as a reusable starter, or begin a new project from one. Opening a template works on a copy.">
            <div style={{ display: 'flex', gap: 4, marginRight: 18 }}>
              <RibbonIconButton label="New From" title="New project from a template" onClick={onNewFromTemplate} icon={<TimelineIcon />} />
              <RibbonIconButton label="Save As" title="Save this board as a template" onClick={onSaveAsTemplate} icon={<SaveIcon />} />
            </div>
          </RibbonGroup>
        )}

        {activeTab === 'manage' && (
          <RibbonGroup
            title="Timeline"
            info="Opens a bottom panel with guide audio, scenes and text clips on one ruler. Drag a scene block's right edge to change how long it holds; drag text clips to retime them."
          >
            <RibbonIconButton
              label={timelinePanelOpen ? 'Close' : 'Edit Timeline'}
              title={timelinePanelOpen ? 'Close the timeline panel' : 'Open the bottom timeline panel'}
              active={timelinePanelOpen}
              onClick={onToggleTimelinePanel}
              icon={<TimelineIcon />}
            />
          </RibbonGroup>
        )}

        {activeTab === 'layers' && (
          <>
            <RibbonGroup title="Objects" info="Lists everything on the canvas: maps, nodes, paths, text and sketches. Click a row to select it, the padlock to lock or unlock it, the target to centre it on screen. Also on the status bar.">
              <MoreTileButton label={objectsShown ? 'Hide' : 'Objects'} title="List everything on the canvas" onClick={onShowObjects} />
            </RibbonGroup>
            <RibbonGroup title="Items" info="The kinds of item that travel on routes: shape, size and color.">
              <RibbonIconButton label="Items" title="Manage item types — shape, size, color" onClick={onOpenObjectsManager} icon={<ObjectsIcon />} />
            </RibbonGroup>
          </>
        )}
      </div>
    </div>
  );
}

function describeRecordEnd(end: RecordingEnd): string {
  if (end.endSec <= 0) return 'Nothing to record yet';
  const why = end.reason === 'audio' ? 'after audio' : end.reason === 'set' ? 'set by you' : 'after content';
  return `Stops at ${Math.round(end.endSec * 10) / 10}s, ${why}`;
}

/** "Est. ~24.5 MB • 10.5s": the size at the chosen bitrates. The encoder
 * only aims for them: plain boards come out far smaller. */
function describeEstimate(settings: ExportSettings, durationSec: number, withAudio: boolean): string {
  if (durationSec <= 0) return 'Est. size: nothing to record yet';
  const mb = estimateSizeMb(EXPORT_QUALITIES[settings.quality].videoBps, withAudio ? AUDIO_BITS_PER_SECOND : 0, durationSec);
  return `Est. ~${mb.toFixed(1)} MB • ${Math.round(durationSec * 10) / 10}s`;
}

function ExportQualityControls({
  settings,
  disabled,
  onChange,
  durationSec,
  withAudio,
}: {
  settings: ExportSettings;
  disabled: boolean;
  onChange: (settings: ExportSettings) => void;
  durationSec: number;
  withAudio: boolean;
}) {
  const row = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: 11, color: theme.text2 } as const;
  const select = { fontSize: 11, padding: '2px 4px', borderRadius: 4, border: `1px solid ${theme.borderStrong}`, background: theme.bgPanel, color: theme.text1 } as const;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, justifyContent: 'center' }}>
      <label style={row}>
        Quality
        <select
          aria-label="Export quality"
          value={settings.quality}
          disabled={disabled}
          onChange={(e) => onChange({ ...settings, quality: e.target.value as ExportQuality })}
          style={select}
        >
          {(Object.keys(EXPORT_QUALITIES) as ExportQuality[]).map((q) => (
            <option key={q} value={q}>
              {EXPORT_QUALITIES[q].label}
            </option>
          ))}
        </select>
      </label>
      <label style={row}>
        FPS
        <select
          aria-label="Export frames per second"
          value={settings.fps}
          disabled={disabled}
          onChange={(e) => onChange({ ...settings, fps: Number(e.target.value) as ExportFps })}
          style={select}
        >
          {EXPORT_FPS.map((fps) => (
            <option key={fps} value={fps}>
              {fps} fps
            </option>
          ))}
        </select>
      </label>
      <span
        title="Size of a Record from Start at this bitrate. The encoder only aims for it: boards with little movement usually record much smaller."
        style={{ fontSize: 10, color: theme.text3, whiteSpace: 'nowrap' }}
      >
        {describeEstimate(settings, durationSec, withAudio)}
      </span>
    </div>
  );
}

function IncludeAudioToggle({
  checked,
  hasAudio,
  disabled,
  onChange,
}: {
  checked: boolean;
  hasAudio: boolean;
  disabled: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label
      title={hasAudio ? "Put the Timeline's guide audio into the exported video" : 'No guide audio loaded: exports have no voiceover'}
      style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: hasAudio ? theme.text2 : theme.text3, cursor: 'pointer', whiteSpace: 'nowrap' }}
    >
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      Include audio
    </label>
  );
}

function NodeSoundsToggle({ checked, disabled, onChange }: { checked: boolean; disabled: boolean; onChange: (v: boolean) => void }) {
  return (
    <label
      title="Play node sounds, here and in exported video: sources as they send an item, other nodes as they receive one. Sinks start at full volume, the rest off; set each in its properties."
      style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: theme.text2, cursor: 'pointer', whiteSpace: 'nowrap' }}
    >
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      Node sounds
    </label>
  );
}

function PlaceholderTabContent({ tab }: { tab: RibbonTab }) {
  const copy: Record<string, string> = {
    layers: 'Layers — stacking floors along a z-axis. Not built yet.',
  };
  return (
    <RibbonGroup title={TABS.find((t) => t.tab === tab)?.label ?? ''} info={copy[tab]}>
      <span style={{ fontSize: 10, color: theme.text3 }}>Not built yet</span>
    </RibbonGroup>
  );
}

/** `info` (Falcon, 2026-09-09, "notes hidden on info icons ... for
 * cleaner view"): an optional collapsed-by-default explanation for
 * groups that used to carry a permanently-visible paragraph -- shown
 * via a small "i" badge in the group's corner (InfoTooltip) instead.
 * This is also why every ribbon tab is now the same height as HOME's
 * ("ribbons and all pannels be uniformly sized as the home tab"): a
 * group's box no longer has to grow to fit explanatory text. */
/** Falcon, 2026-09-09: factored out of the main Ribbon() body so the
 * Modify overflow panel (ModifyOverflowPanel below) can render the
 * exact same button + hover-flyout, not a re-implementation of it --
 * each instance owns its own anchor/open/pos state, so having one in
 * the ribbon row and another in the side panel at the same time (a
 * possible state, not just in-flight during a swap) never conflicts. */
function MultiSelectToolButton({
  multiSelectArmed,
  onArmMultiSelect,
  onQuickSelect,
}: {
  multiSelectArmed: boolean;
  onArmMultiSelect: (armed: boolean) => void;
  onQuickSelect: (kind: QuickSelectKind) => void;
}) {
  const quickSelectAnchorRef = useRef<HTMLDivElement>(null);
  const [quickSelectOpen, setQuickSelectOpen] = useState(false);
  const [quickSelectPos, setQuickSelectPos] = useState<{ top: number; left: number } | null>(null);
  const openQuickSelect = () => {
    const rect = quickSelectAnchorRef.current?.getBoundingClientRect();
    if (rect) setQuickSelectPos({ top: rect.bottom + 2, left: rect.left });
    setQuickSelectOpen(true);
  };

  return (
    <div ref={quickSelectAnchorRef} onMouseEnter={openQuickSelect} onMouseLeave={() => setQuickSelectOpen(false)}>
      <RibbonIconButton
        label="Multi-select"
        title="Click nodes to toggle them in, drag over empty canvas to box-select, or hover for quick-select"
        active={multiSelectArmed}
        onClick={() => onArmMultiSelect(!multiSelectArmed)}
        icon={<MultiSelectIcon />}
      />
      {quickSelectOpen &&
        quickSelectPos &&
        createPortal(
          <div
            style={{ ...quickSelectMenuStyle, top: quickSelectPos.top, left: quickSelectPos.left }}
            onMouseEnter={openQuickSelect}
            onMouseLeave={() => setQuickSelectOpen(false)}
          >
            {QUICK_SELECT_OPTIONS.map(({ kind, label }) => (
              <button
                key={kind}
                type="button"
                onClick={() => {
                  onQuickSelect(kind);
                  setQuickSelectOpen(false);
                }}
                style={quickSelectItemStyle}
              >
                {label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}

export function OverflowRowButton({
  preview,
  label,
  title,
  active,
  disabled,
  dangerous,
  onClick,
}: {
  preview: ReactNode;
  label: string;
  title: string;
  active?: boolean;
  disabled?: boolean;
  dangerous?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      style={overflowRowStyle({ active: !!active, disabled: !!disabled, dangerous: !!dangerous })}
    >
      <div style={{ width: 24, height: 24, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {preview}
      </div>
      <span style={overflowRowLabelStyle}>{label}</span>
    </button>
  );
}

/** Row version of SketchToolButton's flyout -- same anchor/open/pos
 * state, just anchored to a full-width row instead of a compact tile
 * so it matches every other row in the overflow panel. */
function SketchOverflowRow({
  sketchArmed,
  onArmSketch,
  sketchStyle,
  onSketchStyleChange,
}: {
  sketchArmed: boolean;
  onArmSketch: (armed: boolean) => void;
  sketchStyle: SketchStyle;
  onSketchStyleChange: (style: SketchStyle) => void;
}) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const openFlyout = () => {
    const rect = anchorRef.current?.getBoundingClientRect();
    if (rect) setPos({ top: rect.bottom + 2, left: rect.left });
    setOpen(true);
  };

  return (
    <div ref={anchorRef} onMouseEnter={openFlyout} onMouseLeave={() => setOpen(false)} style={{ width: '100%' }}>
      <OverflowRowButton
        preview={<SketchIcon />}
        label="Sketch"
        title={`Sketch a planning path — drag anywhere on the canvas, no simulation meaning (style: ${
          SKETCH_STYLE_OPTIONS.find((o) => o.style === sketchStyle)?.label ?? 'Single path'
        }; hover for more)`}
        active={sketchArmed}
        onClick={() => onArmSketch(!sketchArmed)}
      />
      {open &&
        pos &&
        createPortal(
          <div
            style={{ ...quickSelectMenuStyle, top: pos.top, left: pos.left, minWidth: 210 }}
            onMouseEnter={openFlyout}
            onMouseLeave={() => setOpen(false)}
          >
            {SKETCH_STYLE_OPTIONS.map(({ style, label, hint }) => (
              <button
                key={style}
                type="button"
                onClick={() => {
                  onSketchStyleChange(style);
                  setOpen(false);
                }}
                style={{ ...quickSelectItemStyle, background: sketchStyle === style ? theme.bgPanel2 : 'transparent' }}
              >
                <div>{label}</div>
                <div style={{ fontSize: 10, fontWeight: 400, color: theme.text3, marginTop: 1 }}>{hint}</div>
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}

/** Row version of MultiSelectToolButton's flyout -- see
 * SketchOverflowRow above. */
function MultiSelectOverflowRow({
  multiSelectArmed,
  onArmMultiSelect,
  onQuickSelect,
}: {
  multiSelectArmed: boolean;
  onArmMultiSelect: (armed: boolean) => void;
  onQuickSelect: (kind: QuickSelectKind) => void;
}) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const openFlyout = () => {
    const rect = anchorRef.current?.getBoundingClientRect();
    if (rect) setPos({ top: rect.bottom + 2, left: rect.left });
    setOpen(true);
  };

  return (
    <div ref={anchorRef} onMouseEnter={openFlyout} onMouseLeave={() => setOpen(false)} style={{ width: '100%' }}>
      <OverflowRowButton
        preview={<MultiSelectIcon />}
        label="Multi-select"
        title="Click nodes to toggle them in, drag over empty canvas to box-select, or hover for quick-select"
        active={multiSelectArmed}
        onClick={() => onArmMultiSelect(!multiSelectArmed)}
      />
      {open &&
        pos &&
        createPortal(
          <div style={{ ...quickSelectMenuStyle, top: pos.top, left: pos.left }} onMouseEnter={openFlyout} onMouseLeave={() => setOpen(false)}>
            {QUICK_SELECT_OPTIONS.map(({ kind, label }) => (
              <button
                key={kind}
                type="button"
                onClick={() => {
                  onQuickSelect(kind);
                  setOpen(false);
                }}
                style={quickSelectItemStyle}
              >
                {label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}

/** Falcon, 2026-09-09 ("the same from nodes sections... for
 * uniformity"): LeftPanel's full-list view for the HOME tab's Nodes
 * group, opened by that group's "More" tile -- all 7 kinds as
 * consistent bordered rows (Falcon, same day, circling the panel:
 * "i want all that of in the options panel to have or placed this
 * way" -- one shared row style across every overflow panel). */
export function NodesOverflowPanel({
  armedKind,
  onArmKind,
  onBack,
}: {
  armedKind: NodeKind | null;
  onArmKind: (kind: NodeKind | null) => void;
  onBack: () => void;
}) {
  return (
    <div style={overflowPanelListStyle}>
      <button type="button" onClick={onBack} style={overflowBackButtonStyle}>
        ✕ Close panel
      </button>
      <div style={overflowSectionLabelStyle}>Basic nodes</div>
      {BASIC_NODE_KINDS.map((kind) => (
        <OverflowRowButton
          key={kind}
          preview={<NodeIconPreview kind={kind} size={24} />}
          label={kind}
          title={`Place a ${kind}`}
          active={armedKind === kind}
          onClick={() => onArmKind(armedKind === kind ? null : kind)}
        />
      ))}
      <div style={overflowSectionLabelStyle}>Compound nodes</div>
      {COMPOUND_NODE_KINDS.map((kind) => (
        <OverflowRowButton
          key={kind}
          preview={<NodeIconPreview kind={kind} size={24} />}
          label={kind}
          title={`Place a ${kind}`}
          active={armedKind === kind}
          onClick={() => onArmKind(armedKind === kind ? null : kind)}
        />
      ))}
      <div style={overflowSectionLabelStyle}>Economics</div>
      {ECONOMICS_NODE_KINDS.map((kind) => (
        <OverflowRowButton
          key={kind}
          preview={<NodeIconPreview kind={kind} size={24} />}
          label={kind}
          title={`Place a ${kind}`}
          active={armedKind === kind}
          onClick={() => onArmKind(armedKind === kind ? null : kind)}
        />
      ))}
      <CalendarAssetRow />
      <div style={overflowSectionLabelStyle}>Charts / Market</div>
      {MARKET_NODE_KINDS.map((kind) => (
        <OverflowRowButton
          key={kind}
          preview={<NodeIconPreview kind={kind} size={24} />}
          label={nodeKindLabel(kind)}
          title={`Place: ${nodeKindLabel(kind)}`}
          active={armedKind === kind}
          onClick={() => onArmKind(armedKind === kind ? null : kind)}
        />
      ))}
    </div>
  );
}

/** Calendar ASSET (not a node): drag onto the canvas to place a
 * display-only month grid showing the shared simulation calendar. */
function CalendarAssetRow() {
  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('application/x-fluxboard-annotation-calendar', '1');
        e.dataTransfer.effectAllowed = 'copy';
      }}
      title="Drag onto the canvas to place a Calendar (display only)"
      style={{ ...overflowRowStyle({ active: false, disabled: false, dangerous: false }), cursor: 'grab' }}
    >
      <div style={{ width: 24, height: 24, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16 }}>
        📅
      </div>
      <span style={overflowRowLabelStyle}>calendar</span>
    </div>
  );
}

/** Same idea for the Paths group -- all 4 plain edge styles plus the
 * Sketch tool (with its own style flyout), as consistent rows. */
export function PathsOverflowPanel({
  armedEdgeStyle,
  onArmEdgeStyle,
  twoLaneArmed,
  onArmTwoLane,
  sketchArmed,
  onArmSketch,
  sketchStyle,
  onSketchStyleChange,
  onBack,
}: {
  armedEdgeStyle: EdgeStyle | null;
  onArmEdgeStyle: (style: EdgeStyle | null) => void;
  twoLaneArmed: boolean;
  onArmTwoLane: () => void;
  sketchArmed: boolean;
  onArmSketch: (armed: boolean) => void;
  sketchStyle: SketchStyle;
  onSketchStyleChange: (style: SketchStyle) => void;
  onBack: () => void;
}) {
  return (
    <div style={overflowPanelListStyle}>
      <button type="button" onClick={onBack} style={overflowBackButtonStyle}>
        ✕ Close panel
      </button>
      <div style={overflowSectionLabelStyle}>All routes</div>
      <OverflowRowButton
        preview={
          <svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 8h17M16 4.5 20 8l-4 3.5M21 16H4M8 12.5 4 16l4 3.5" />
          </svg>
        }
        label="Two-Lane Route"
        title="Drag from one chamber or node to another: one lane each way"
        active={twoLaneArmed}
        onClick={onArmTwoLane}
      />
      {EDGE_STYLES.map(({ style, label, color }) => (
        <OverflowRowButton
          key={style}
          preview={<PathIconPreview edgeStyle={style} color={color} size={24} />}
          label={label}
          title={
            style === 'copper'
              ? 'Draw a wire — only lands between compatible nodes (Sensor, Gate, Command, Counter, Time, Source)'
              : `Apply the ${label} style`
          }
          active={!twoLaneArmed && armedEdgeStyle === style}
          onClick={() => onArmEdgeStyle(armedEdgeStyle === style ? null : style)}
        />
      ))}
      <SketchOverflowRow
        sketchArmed={sketchArmed}
        onArmSketch={onArmSketch}
        sketchStyle={sketchStyle}
        onSketchStyleChange={onSketchStyleChange}
      />
    </div>
  );
}

/** Same idea for Modify -- all 9 actions, same click-to-act behavior
 * (and the same disabled/active states) the ribbon row uses, as
 * consistent rows. Unlike Nodes/Paths these aren't drag/arm-then-
 * place tools, they act on the CURRENT selection immediately when
 * clicked -- identical behavior whether clicked from the ribbon or
 * from here. */
export function ModifyOverflowPanel({
  canDelete,
  onDeleteSelection,
  multiSelectArmed,
  onArmMultiSelect,
  onQuickSelect,
  canDuplicate,
  onDuplicateSelection,
  moveArmed,
  onArmMove,
  rotateArmed,
  onArmRotate,
  canFlip,
  onFlipSelection,
  canGroup,
  onGroupSelection,
  canUngroup,
  onUngroupSelection,
  onBack,
}: {
  canDelete: boolean;
  onDeleteSelection: () => void;
  multiSelectArmed: boolean;
  onArmMultiSelect: (armed: boolean) => void;
  onQuickSelect: (kind: QuickSelectKind) => void;
  canDuplicate: boolean;
  onDuplicateSelection: () => void;
  moveArmed: boolean;
  onArmMove: (armed: boolean) => void;
  rotateArmed: boolean;
  onArmRotate: (armed: boolean) => void;
  canFlip: boolean;
  onFlipSelection: (axis: 'horizontal' | 'vertical') => void;
  canGroup: boolean;
  onGroupSelection: () => void;
  canUngroup: boolean;
  onUngroupSelection: () => void;
  onBack: () => void;
}) {
  return (
    <div style={overflowPanelListStyle}>
      <button type="button" onClick={onBack} style={overflowBackButtonStyle}>
        ✕ Close panel
      </button>
      <div style={overflowSectionLabelStyle}>All modify actions</div>
      <OverflowRowButton
        preview={<DeleteIcon />}
        label="Delete"
        title={canDelete ? 'Delete the selected node or path (Delete/Backspace)' : 'Select something first'}
        disabled={!canDelete}
        dangerous
        onClick={onDeleteSelection}
      />
      <MultiSelectOverflowRow multiSelectArmed={multiSelectArmed} onArmMultiSelect={onArmMultiSelect} onQuickSelect={onQuickSelect} />
      <OverflowRowButton
        preview={<DuplicateIcon />}
        label="Duplicate"
        title={canDuplicate ? 'Clone the selected node(s), offset a few grid cells over' : 'Select a node first'}
        disabled={!canDuplicate}
        onClick={onDuplicateSelection}
      />
      <OverflowRowButton
        preview={<MoveIcon />}
        label="Move"
        title="Drag to reshape the selected path/sketch's curve — its two ends stay pinned"
        active={moveArmed}
        onClick={() => onArmMove(!moveArmed)}
      />
      <OverflowRowButton
        preview={<RotateIcon />}
        label="Rotate"
        title="Drag to spin the selected path/sketch's curve around its own center — snaps near 15° steps"
        active={rotateArmed}
        onClick={() => onArmRotate(!rotateArmed)}
      />
      <OverflowRowButton
        preview={<FlipHIcon />}
        label="Flip H"
        title={canFlip ? "Mirror the selected path/sketch's curve left-right" : 'Select a path or sketch first'}
        disabled={!canFlip}
        onClick={() => onFlipSelection('horizontal')}
      />
      <OverflowRowButton
        preview={<FlipVIcon />}
        label="Flip V"
        title={canFlip ? "Mirror the selected path/sketch's curve top-bottom" : 'Select a path or sketch first'}
        disabled={!canFlip}
        onClick={() => onFlipSelection('vertical')}
      />
      <OverflowRowButton
        preview={<GroupIcon />}
        label="Group"
        title={canGroup ? 'Fold the current selection into one persisted group' : 'Select 2+ ungrouped items first'}
        disabled={!canGroup}
        onClick={onGroupSelection}
      />
      <OverflowRowButton
        preview={<UngroupIcon />}
        label="Ungroup"
        title={canUngroup ? 'Dissolve this group back into its individual items' : 'Select a group first'}
        disabled={!canUngroup}
        onClick={onUngroupSelection}
      />
    </div>
  );
}

/** The custom library only grows, so it scrolls inside one row of tiles,
 * the same height as every other group: it must never make the ribbon
 * taller and squeeze the canvas. The top padding keeps a tile's "×"
 * (offset -6px) from being clipped; the negative margin cancels its height. */
const customIconListStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignContent: 'flex-start',
  gap: 4,
  maxWidth: 340,
  maxHeight: 52,
  overflowY: 'auto',
  padding: '6px 6px 0 0',
  marginTop: -6,
};

function RibbonGroup({ title, info, children }: { title: string; info?: string; children: ReactNode }) {
  return (
    <div
      style={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        gap: 6,
        padding: '2px 12px',
        borderRight: `1px solid ${theme.borderSoft}`,
        flexShrink: 0,
      }}
    >
      {info && (
        <div style={{ position: 'absolute', top: 2, right: 4 }}>
          <InfoTooltip text={info} />
        </div>
      )}
      <div style={{ flex: 1, display: 'flex', alignItems: 'center' }}>{children}</div>
      <div
        style={{
          fontSize: 10,
          fontWeight: 600,
          color: theme.text3,
          textTransform: 'uppercase',
          letterSpacing: 0.4,
          textAlign: 'center',
        }}
      >
        {title}
      </div>
    </div>
  );
}

function tabButtonStyle(active: boolean): CSSProperties {
  return {
    padding: '7px 14px',
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    border: 'none',
    borderBottom: active ? `2px solid ${theme.accent}` : '2px solid transparent',
    background: active ? theme.accentSoft : 'transparent',
    color: active ? theme.accentStrong : theme.text2,
    cursor: 'pointer',
  };
}

/** Falcon, 2026-09-09 ("i want all that of in the options panel to
 * have or placed this way"): the node-kind canvas drawing, factored
 * out of NodeSwatchButton below so the overflow panel's rows can
 * reuse the exact same preview at a different size instead of each
 * panel inventing its own icon rendering. */
export function NodeIconPreview({ kind, size = 28 }: { kind: NodeKind; size?: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    const skin = nodeSkinDefaults[kind];
    const center = { x: size / 2, y: size / 2 };
    const radius = size * 0.42;
    traceClosedPath(ctx, octagonVertices(center, radius));
    ctx.fillStyle = skin.fill;
    ctx.fill();
    ctx.strokeStyle = skin.stroke;
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#ffffff';
    skin.icon(ctx, center.x, center.y, radius * 0.92);
  }, [kind, size]);

  return <canvas ref={canvasRef} style={{ flexShrink: 0 }} />;
}

/** Node kind swatch — reuses the exact same skin the canvas draws
 * full-size nodes with (nodeSkinDefaults/octagonVertices), same
 * technique NodePalette used, just smaller and laid out horizontally
 * for the ribbon. */
export function NodeSwatchButton({ kind, armed, onClick }: { kind: NodeKind; armed: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} title={`Place: ${nodeKindLabel(kind)}`} style={swatchButtonStyle(armed)}>
      <NodeIconPreview kind={kind} />
      <span style={swatchLabelStyle}>{nodeKindLabel(kind)}</span>
    </button>
  );
}

/** INSERT tab icon swatch (Falcon, 2026-09-09: "free-floating on
 * canvas for now" / "click-and-drag"): draggable rather than arm-
 * then-click like every other palette here, since Falcon specifically
 * picked drag-and-drop for this one — dataTransfer carries the icon
 * kind as plain text, read back by FluxCanvas's onDrop handler. */
function AnnotationSwatchButton({ kind }: { kind: AnnotationIconKind }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const size = 28;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const center = { x: size / 2, y: size / 2 };
    const r = size * 0.42;
    // Falcon, 2026-09-09: matches the canvas render -- no more white
    // badge circle behind the glyph, just the icon itself, so this
    // ribbon preview shows exactly what dropping it produces.
    ctx.fillStyle = ANNOTATION_ICON_COLOR[kind];
    ctx.strokeStyle = ANNOTATION_ICON_COLOR[kind];
    annotationIcons[kind](ctx, center.x, center.y, r * 1.6);
  }, [kind]);

  return (
    <button
      type="button"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('application/x-fluxboard-annotation-icon', kind);
        e.dataTransfer.effectAllowed = 'copy';
      }}
      title={`Drag onto the canvas to place a ${ANNOTATION_ICON_LABEL[kind]} annotation`}
      style={swatchButtonStyle(false)}
    >
      <canvas ref={canvasRef} />
      <span style={swatchLabelStyle}>{ANNOTATION_ICON_LABEL[kind]}</span>
    </button>
  );
}

/** Falcon, 2026-09-09 ("i want the icons to be in the left side
 * pannel never to collapse the ribbon in order to not scroll
 * sideward" / 2026-09-09 again, extending the same idea to "nodes
 * sections, paths and modify... for uniformity"): a non-draggable
 * tile -- unlike every swatch here, this doesn't drop or arm anything
 * itself, it just opens LeftPanel's full list view for whichever
 * group it belongs to (App.tsx owns which view is showing). Same
 * visual size/shape as the swatches next to it so it reads as part
 * of the same row rather than a stray control. */
function MoreTileButton({ label, title, onClick }: { label: string; title: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} title={title} style={swatchButtonStyle(false)}>
      <div style={{ width: 28, height: 28, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, fontWeight: 700, color: theme.text2 }}>
        ⋯
      </div>
      <span style={swatchLabelStyle}>{label}</span>
    </button>
  );
}

/** INSERT tab's plain text box tool (Falcon, 2026-09-09: "insert
 * textbox feature", scoped to "pure text, no icon"). Same draggable
 * convention as AnnotationSwatchButton just above, a separate
 * dataTransfer MIME type (no payload data needed — its presence alone
 * says "drop a text box here") so FluxCanvas's onDrop can tell the two
 * apart without overloading the icon key with a fake sentinel value. */
function CalloutSwatchButton() {
  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('application/x-fluxboard-annotation-callout', '1');
        e.dataTransfer.effectAllowed = 'copy';
      }}
      title="Drag onto the board or a node: an animated circle callout, from the playhead"
      style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, padding: '4px 6px', cursor: 'grab', fontFamily: 'system-ui, sans-serif', fontSize: 10, fontWeight: 600, color: theme.text1 }}
    >
      <svg width={28} height={28} viewBox="0 0 28 28" aria-hidden="true">
        <path d="M11 4.5C19 2 26 7.5 25 15s-8 11.5-15 9.5S1.500 15 4 10 10 4 16 4.500" fill="none" stroke="#f59e0b" strokeWidth={2.4} strokeLinecap="round" />
      </svg>
      Circle
    </div>
  );
}

/** The two pieces of the people world, dragged onto the board. */
function SceneryButton({ kind, label, title, surface = 'standard' }: { kind: 'walkway' | 'office'; label: string; title: string; surface?: Surface }) {
  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(`application/x-fluxboard-annotation-${kind}`, surface);
        e.dataTransfer.effectAllowed = 'copy';
      }}
      title={title}
      style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, padding: '4px 6px', cursor: 'grab', fontFamily: 'system-ui, sans-serif', fontSize: 10, fontWeight: 600, color: theme.text1 }}
    >
      <svg width={28} height={28} viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {kind === 'walkway' && surface === 'sidewalk' ? (
          <path d="M3 10h22M3 19h22M10 10v9M18 10v9" />
        ) : kind === 'walkway' && surface === 'crosswalk' ? (
          <path d="M5 7v14M11 7v14M17 7v14M23 7v14" strokeWidth={3} strokeLinecap="butt" />
        ) : kind === 'walkway' && surface === 'queue' ? (
          <path d="M5 23V10M14 23V10M23 23V10M5 11q4.5 5 9 0q4.5 5 9 0" />
        ) : kind === 'walkway' ? (
          <>
            <path d="M3 22C10 22 10 8 17 8h7" strokeDasharray="1 5" />
            <path d="M21 4.5 25 8l-4 3.5" />
          </>
        ) : (
          <>
            <rect x={3} y={4} width={22} height={20} rx={3} />
            <path d="M8 18h12M10 18v4M18 18v4M17 10l-2 5" />
          </>
        )}
      </svg>
      {label}
    </div>
  );
}

function FrameIcon() {
  return (
    <svg width={20} height={20} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden="true">
      <circle cx={10} cy={8} r={6} />
      <circle cx={10} cy={6.5} r={1.8} />
      <path d="M6.5 11.5c.6-1.8 6.4-1.8 7 0" />
      <rect x={4.5} y={14.5} width={11} height={3.5} rx={1.75} fill="currentColor" />
    </svg>
  );
}

function MediaIcon() {
  return (
    <svg width={20} height={20} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden="true">
      <rect x={2.5} y={3.5} width={15} height={13} rx={2} />
      <path d="M8 7.500l5 2.500-5 2.500z" fill="currentColor" />
    </svg>
  );
}

/** A default length in seconds; kept once it is a usable number. */
function DefaultSecondsInput({ label, value, onCommit }: { label: string; value: number; onCommit: (n: number) => void }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4, fontSize: 11, color: theme.text2, whiteSpace: 'nowrap' }}>
      {label}
      <input
        key={value}
        type="text"
        inputMode="decimal"
        aria-label={`Default length, ${label}`}
        defaultValue={String(value)}
        onBlur={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n) && n >= 0.2) onCommit(n);
          else e.target.value = String(value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        style={{ width: 40, fontSize: 11, padding: '2px 4px', borderRadius: 4, border: `1px solid ${theme.borderStrong}`, background: theme.bgPanel, color: theme.text1 }}
      />
    </label>
  );
}

function TextBoxSwatchButton() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const size = 28;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = theme.text1;
    ctx.fillText('T', size / 2, size / 2 + 1);
  }, []);

  return (
    <button
      type="button"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('application/x-fluxboard-annotation-text', '1');
        e.dataTransfer.effectAllowed = 'copy';
      }}
      title="Drag onto the canvas to place a plain text box"
      style={swatchButtonStyle(false)}
    >
      <canvas ref={canvasRef} />
      <span style={swatchLabelStyle}>Text</span>
    </button>
  );
}

/** One imported custom icon/image (Falcon, 2026-09-09). Unlike the
 * built-in swatches, the preview is just the stored data URL rendered
 * as a plain <img> — no canvas-drawing step needed since the data is
 * already a ready-to-display image (works identically for an SVG or a
 * raster import). A small "×" appears on hover to delete it from the
 * shared library — no confirmation dialog (matches this app's other
 * single-click destructive actions, e.g. Delete node/edge/sketch). */
/** A map's outline is too fine for a tile, so tiles show its silhouette. */
const THUMB_BACKDROP = { width: 100, tint: '#475569', fillOpacity: 1, lineOpacity: 1 };

function CustomIconSwatchButton({ icon, onDelete, label }: { icon: CustomIconDef; onDelete?: () => void; label?: string }) {
  const [hovered, setHovered] = useState(false);
  return (
    <div
      style={{ position: 'relative' }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData('application/x-fluxboard-annotation-custom', icon.id);
          e.dataTransfer.effectAllowed = 'copy';
        }}
        title={`Drag onto the canvas to place "${icon.name}"`}
        style={swatchButtonStyle(false)}
      >
        <img
          src={findMap(icon.id) ? backdropPicture(icon.dataUrl, THUMB_BACKDROP, INK_ON_PAPER).url : moodImageUrl(icon.dataUrl, 'neutral')}
          alt={icon.name}
          style={{ width: 28, height: 28, objectFit: 'contain', background: imageStates(icon.dataUrl).length > 0 || findMap(icon.id) ? '#ffffff' : undefined, borderRadius: 4 }}
        />
        <span style={{ ...swatchLabelStyle, maxWidth: label ? 56 : 44, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textTransform: label ? 'capitalize' : undefined }}>
          {label ?? icon.name}
        </span>
      </button>
      {hovered && onDelete && (
        <button
          type="button"
          title={`Remove "${icon.name}" from the shared library`}
          onClick={onDelete}
          style={{
            position: 'absolute',
            top: -6,
            right: -6,
            width: 16,
            height: 16,
            borderRadius: 8,
            border: 'none',
            background: theme.danger,
            color: '#ffffff',
            fontSize: 10,
            lineHeight: '16px',
            padding: 0,
            cursor: 'pointer',
          }}
        >
          ×
        </button>
      )}
    </div>
  );
}

/** Falcon, 2026-09-09 ("import svgs or images for user custom"): a
 * plain hidden file input, accepting both vector (.svg) and raster
 * image files in one picker — FileReader.readAsDataURL handles either
 * uniformly (the browser infers the right data: MIME type from the
 * file itself), so there's no need to branch on file type here or
 * anywhere downstream that draws it. Multi-file select imports each
 * one as its own library entry, named from its filename. */
function ImportCustomIconButton({ onImport }: { onImport: (name: string, dataUrl: string) => void }) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  function handleFiles(files: FileList | null): void {
    if (!files) return;
    for (const file of Array.from(files)) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          const name = file.name.replace(/\.[^./\\]+$/, '') || file.name;
          onImport(name, reader.result);
        }
      };
      reader.readAsDataURL(file);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        title="Import an SVG or image file into the shared custom icon library"
        style={{ ...swatchButtonStyle(false), color: theme.accentStrong, borderColor: theme.accent }}
      >
        <div style={{ width: 28, height: 28, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18 }}>
          +
        </div>
        <span style={swatchLabelStyle}>Import</span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".svg,image/*"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />
    </>
  );
}

/** Path style swatch — reuses PathPalette's exact alpha-matched
 * stand-in drawing (hexWithAlpha against pathSkin.ts's real values)
 * so the ribbon swatch still reads as "conveyor" vs "glass tube" vs
 * "nothing" at a glance. */
/** Falcon, 2026-09-09 ("i want all that of in the options panel to
 * have or placed this way"): same factoring as NodeIconPreview -- the
 * path-style canvas drawing on its own, reusable at any size. */
export function PathIconPreview({ edgeStyle, color, size = 28 }: { edgeStyle: EdgeStyle; color: string; size?: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const w = size;
    const h = size;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const midY = h / 2;
    if (edgeStyle === 'conveyor') {
      ctx.strokeStyle = hexWithAlpha(color, 0.28);
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(4, midY);
      ctx.lineTo(w - 4, midY);
      ctx.stroke();
      ctx.strokeStyle = hexWithAlpha(color, 0.55);
      ctx.lineWidth = 1.3;
      for (let x = 6; x < w - 3; x += 5) {
        ctx.beginPath();
        ctx.moveTo(x, midY - 3);
        ctx.lineTo(x, midY + 3);
        ctx.stroke();
      }
    } else if (edgeStyle === 'glassTube') {
      ctx.strokeStyle = hexWithAlpha(color, 0.16);
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(4, midY);
      ctx.lineTo(w - 4, midY);
      ctx.stroke();
      ctx.strokeStyle = hexWithAlpha(color, 0.65);
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(4, midY - 5);
      ctx.lineTo(w - 4, midY - 5);
      ctx.moveTo(4, midY + 5);
      ctx.lineTo(w - 4, midY + 5);
      ctx.stroke();
    } else if (edgeStyle === 'glow') {
      ctx.strokeStyle = hexWithAlpha(color, 0.45);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(4, midY);
      ctx.lineTo(w - 4, midY);
      ctx.stroke();
      ctx.fillStyle = color;
      for (const [x, dy, r] of [[8, -3, 1.6], [15, 2.5, 2], [w - 7, -1, 3]] as const) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.arc(x, midY + dy, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
    } else if (edgeStyle === 'trace') {
      // Matches the real drawPathUnder 'trace' render: a thin solid
      // line at full color opacity, plus a small arrowhead like
      // drawPathDirectionArrow draws on every real path.
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(4, midY);
      ctx.lineTo(w - 7, midY);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(w - 4, midY);
      ctx.lineTo(w - 9, midY - 3);
      ctx.lineTo(w - 9, midY + 3);
      ctx.closePath();
      ctx.fill();
    } else if (edgeStyle === 'copper') {
      // "Wire" (2026-09-11 follow-up) -- a soft idle glow (same
      // grey-orange COPPER_IDLE_COLOR the real signal-edge render
      // uses, design doc §5.5) under a solid core line, so this
      // swatch reads as its own distinct thing at a glance rather
      // than just a thin gray line like 'trace'.
      ctx.strokeStyle = hexWithAlpha(color, 0.35);
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(4, midY);
      ctx.lineTo(w - 4, midY);
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(4, midY);
      ctx.lineTo(w - 7, midY);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(w - 4, midY);
      ctx.lineTo(w - 9, midY - 3);
      ctx.lineTo(w - 9, midY + 3);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.strokeStyle = theme.borderStrong;
      ctx.lineWidth = 1.3;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(4, midY);
      ctx.lineTo(w - 4, midY);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }, [edgeStyle, color, size]);

  return <canvas ref={canvasRef} style={{ flexShrink: 0 }} />;
}

export function PathSwatchButton({
  edgeStyle,
  label,
  color,
  armed,
  onClick,
}: {
  edgeStyle: EdgeStyle;
  label: string;
  color: string;
  armed: boolean;
  onClick: () => void;
}) {
  const title =
    edgeStyle === 'copper'
      ? 'Draw a wire — only lands between compatible nodes (Sensor, Gate, Command, Counter, Time, Source)'
      : `Apply the ${label} style`;
  return (
    <button type="button" onClick={onClick} title={title} style={swatchButtonStyle(armed)}>
      <PathIconPreview edgeStyle={edgeStyle} color={color} />
      <span style={swatchLabelStyle}>{label}</span>
    </button>
  );
}

function BackgroundSwatchButton({
  bg,
  active,
  onClick,
}: {
  bg: CanvasBackground;
  active: boolean;
  onClick: () => void;
}) {
  const preset = CANVAS_THEMES[bg];
  return (
    <button
      type="button"
      onClick={onClick}
      title={`Workspace background: ${CANVAS_BACKGROUND_LABELS[bg]}`}
      style={swatchButtonStyle(active)}
    >
      <div
        style={{
          width: 28,
          height: 28,
          borderRadius: 5,
          background: preset.background,
          border: `1px solid ${theme.borderStrong}`,
          position: 'relative',
        }}
      >
        {active && (
          <svg
            width={12}
            height={12}
            viewBox="0 0 16 16"
            style={{ position: 'absolute', top: 2, right: 2 }}
            fill="none"
            stroke={theme.accentStrong}
            strokeWidth={2.4}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M3 8.5 6.5 12 13 4" />
          </svg>
        )}
      </div>
      <span style={swatchLabelStyle}>{CANVAS_BACKGROUND_LABELS[bg]}</span>
    </button>
  );
}

function RibbonNumberField({
  label,
  value,
  min,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  step: number;
  onChange: (v: number) => void;
}) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <span style={{ fontSize: 10, fontWeight: 600, color: theme.text2 }}>{label}</span>
      <input
        type="number"
        min={min}
        step={step}
        value={value}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (v > 0) onChange(v);
        }}
        style={{
          width: 84,
          fontSize: 12,
          padding: '5px 7px',
          borderRadius: 5,
          border: `1px solid ${theme.borderStrong}`,
          background: theme.bgPanel2,
          color: theme.text1,
          boxSizing: 'border-box',
        }}
      />
    </label>
  );
}

function RibbonToggleButton({
  label,
  hint,
  active,
  onClick,
}: {
  label: string;
  hint?: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={hint ? `${label} (${hint})` : label}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: '7px 10px',
        fontSize: 12,
        fontWeight: 600,
        fontFamily: 'system-ui, sans-serif',
        borderRadius: 6,
        border: '1px solid ' + (active ? theme.accent : theme.borderStrong),
        background: active ? theme.accent : theme.bgPanel2,
        color: active ? '#ffffff' : theme.text2,
        cursor: 'pointer',
      }}
    >
      {label} {hint ? `(${hint})` : ''} {active ? 'ON' : 'OFF'}
    </button>
  );
}

export function RibbonIconButton({
  label,
  title,
  icon,
  active,
  activeColor,
  disabled,
  dangerous,
  onClick,
}: {
  label: string;
  title: string;
  icon: ReactNode;
  active?: boolean;
  activeColor?: string;
  disabled?: boolean;
  dangerous?: boolean;
  onClick?: () => void;
}) {
  const accent = activeColor ?? theme.accent;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      style={{
        ...swatchButtonStyle(!!active, accent),
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.4 : 1,
        color: dangerous && !disabled ? theme.danger : theme.text1,
      }}
    >
      <div style={{ width: 28, height: 28, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{icon}</div>
      <span style={swatchLabelStyle}>{label}</span>
    </button>
  );
}

function swatchButtonStyle(active: boolean, accent: string = theme.accent): CSSProperties {
  return {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 3,
    padding: '5px 6px',
    borderRadius: 7,
    border: '1px solid ' + (active ? accent : theme.borderSoft),
    background: active ? hexWithAlpha(accent, 0.16) : theme.bgPanel2,
    cursor: 'pointer',
    textAlign: 'center',
  };
}

const swatchLabelStyle: CSSProperties = {
  fontSize: 9,
  fontWeight: 600,
  textTransform: 'capitalize',
  color: theme.text2,
  whiteSpace: 'nowrap',
};

// Multi-select's hover flyout (2026-09-05) — a small dropdown portaled
// into document.body, positioned via the anchor's live getBoundingClientRect
// (top/left set at render time, see the wrapper above).
const quickSelectMenuStyle: CSSProperties = {
  position: 'fixed',
  zIndex: 20,
  minWidth: 130,
  display: 'flex',
  flexDirection: 'column',
  background: theme.bgPanel2,
  border: `1px solid ${theme.borderStrong}`,
  borderRadius: 6,
  padding: 4,
  boxShadow: '0 4px 14px rgba(0,0,0,0.35)',
};

const quickSelectItemStyle: CSSProperties = {
  display: 'block',
  width: '100%',
  textAlign: 'left',
  fontSize: 11,
  fontWeight: 600,
  color: theme.text1,
  background: 'transparent',
  border: 'none',
  borderRadius: 4,
  padding: '6px 8px',
  cursor: 'pointer',
};

function iconProps(size = 16) {
  return { width: size, height: size, viewBox: '0 0 16 16', fill: 'none' as const, stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
}

export function PlayIcon() {
  return (
    <svg {...iconProps()} fill="currentColor" stroke="none">
      <path d="M4 2.5v11l9-5.5-9-5.5Z" />
    </svg>
  );
}

export function StopIcon() {
  return (
    <svg {...iconProps()} fill="currentColor" stroke="none">
      <rect x="3.5" y="3.5" width="9" height="9" rx="1.5" />
    </svg>
  );
}

export function PauseIcon() {
  return (
    <svg {...iconProps()} fill="currentColor" stroke="none">
      <rect x="3.5" y="2.5" width="3" height="11" rx="1" />
      <rect x="9.5" y="2.5" width="3" height="11" rx="1" />
    </svg>
  );
}

export function TimelineIcon() {
  return (
    <svg {...iconProps()}>
      <rect x="2" y="3" width="12" height="10" rx="1.5" />
      <path d="M2 6.5h12" />
      <path d="M6 3v3.5" />
      <path d="M11 3v3.5" />
    </svg>
  );
}

export function DeleteIcon() {
  return (
    <svg {...iconProps()}>
      <path d="M2.5 4.5h11" />
      <path d="M5.5 4.5V3a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1.5" />
      <path d="M3.5 4.5 4.2 13a1 1 0 0 0 1 .9h5.6a1 1 0 0 0 1-.9l.7-8.5" />
    </svg>
  );
}
export function MultiSelectIcon() {
  return (
    <svg {...iconProps()}>
      <rect x="2.5" y="2.5" width="11" height="11" rx="1.5" strokeDasharray="2.2 2.2" />
    </svg>
  );
}
export function DuplicateIcon() {
  return (
    <svg {...iconProps()}>
      <rect x="2.5" y="4.5" width="8" height="9" rx="1.2" />
      <path d="M5.5 4.5V3a1.2 1.2 0 0 1 1.2-1.2h6.1A1.2 1.2 0 0 1 14 3v6.1a1.2 1.2 0 0 1-1.2 1.2H11.5" />
    </svg>
  );
}
export function MoveIcon() {
  return (
    <svg {...iconProps()}>
      <path d="M8 2.5v11M2.5 8h11" />
      <path d="M8 2.5 6 4.5M8 2.5 10 4.5M8 13.5 6 11.5M8 13.5 10 11.5M2.5 8 4.5 6M2.5 8 4.5 10M13.5 8 11.5 6M13.5 8 11.5 10" />
    </svg>
  );
}
export function RotateIcon() {
  return (
    <svg {...iconProps()}>
      <path d="M12.5 8A4.5 4.5 0 1 1 10.7 4.4" />
      <path d="M12.8 2.6 12.5 5.6 9.6 5.1" />
    </svg>
  );
}
/** Falcon, 2026-09-14 (TOOLS tab's Measure tool): a small ruler
 * glyph — a diagonal bar with a few cross-tick "graduations", reading
 * as "measure" the same way the built-in icon set's other tool icons
 * (Move's arrows, Rotate's arc) read as their own action at a glance. */
export function MeasureIcon() {
  return (
    <svg {...iconProps()}>
      <path d="M3 13 13 3" />
      <path d="M4.6 11.4 6 10M7.4 8.6 8.8 7.2M10.2 5.8 11.6 4.4" />
    </svg>
  );
}
export function FlipHIcon() {
  return (
    <svg {...iconProps()}>
      <path d="M8 2v12" strokeDasharray="1.6 1.6" />
      <path d="M5.5 4.5 3 6v4l2.5 1.5Z" />
      <path d="M10.5 4.5 13 6v4l-2.5 1.5Z" />
    </svg>
  );
}
export function FlipVIcon() {
  return (
    <svg {...iconProps()}>
      <path d="M2 8h12" strokeDasharray="1.6 1.6" />
      <path d="M4.5 5.5 6 3h4l1.5 2.5Z" />
      <path d="M4.5 10.5 6 13h4l1.5-2.5Z" />
    </svg>
  );
}
export function GroupIcon() {
  return (
    <svg {...iconProps()}>
      <rect x="2.5" y="2.5" width="7" height="7" rx="1" />
      <rect x="6.5" y="6.5" width="7" height="7" rx="1" />
    </svg>
  );
}
export function UngroupIcon() {
  return (
    <svg {...iconProps()}>
      <rect x="2" y="2.5" width="5.2" height="5.2" rx="1" />
      <rect x="8.8" y="8.3" width="5.2" height="5.2" rx="1" />
    </svg>
  );
}
export function SketchIcon() {
  return (
    <svg {...iconProps()}>
      <path d="M11.5 2.5a1.4 1.4 0 0 1 2 2L5 13l-3 1 1-3 8.5-8.5Z" />
    </svg>
  );
}
function ObjectsIcon() {
  return (
    <svg {...iconProps()}>
      <circle cx="8" cy="8" r="5" />
    </svg>
  );
}

/** Title-strip icon button — smaller/flatter than the ribbon-group
 * swatch buttons below (`swatchButtonStyle`), no label underneath,
 * matching the mockup's QAT row. */
function QatIconButton({
  title,
  icon,
  disabled,
  onClick,
}: {
  title: string;
  icon: ReactNode;
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      style={{
        width: 26,
        height: 26,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        border: 'none',
        borderRadius: 5,
        background: 'transparent',
        color: theme.text2,
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.4 : 1,
      }}
    >
      {icon}
    </button>
  );
}

function FolderIcon() {
  return (
    <svg {...iconProps(14)}>
      <path d="M1.5 12.5v-9h4.5l1.5 2h7v7z" />
    </svg>
  );
}

function SaveIcon() {
  return (
    <svg {...iconProps(14)}>
      <path d="M2.5 2.5h9l2 2v9h-11z" />
      <path d="M4.5 2.5v4h6v-4" />
      <path d="M4.5 13.5v-4h7v4" />
    </svg>
  );
}
function ExportIcon() {
  return (
    <svg {...iconProps(14)}>
      <path d="M8 10.5V2.5" />
      <path d="M5 5.5 8 2.5l3 3" />
      <path d="M2.5 10.5v2.2a.8.8 0 0 0 .8.8h9.4a.8.8 0 0 0 .8-.8v-2.2" />
    </svg>
  );
}
function UndoIcon() {
  return (
    <svg {...iconProps(14)}>
      <path d="M4 4.5H10.5a3.5 3.5 0 0 1 0 7H7" />
      <path d="M6 2 3.5 4.5 6 7" />
    </svg>
  );
}
function RedoIcon() {
  return (
    <svg {...iconProps(14)}>
      <path d="M12 4.5H5.5a3.5 3.5 0 0 0 0 7H9" />
      <path d="M10 2l2.5 2.5L10 7" />
    </svg>
  );
}
