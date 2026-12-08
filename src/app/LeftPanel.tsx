import type { Sector } from '../core/nodes/station';
import { PeopleOverflowPanel } from './Ribbon';
import { IconLibraryPanel } from './IconLibraryPanel';
import { NodesOverflowPanel, PathsOverflowPanel, ModifyOverflowPanel, type QuickSelectKind } from './Ribbon';
import { CameraScenesPanel } from './CameraScenesPanel';
import { ObjectsPanel, type ObjectsPanelProps } from './ObjectsPanel';
import type { CameraScene } from './cameraScenes';
import type { NodeKind } from '../core/types';
import type { EdgeStyle } from '../skin/pathSkin';
import type { SketchStyle } from './FluxCanvas';
import { overflowBackButtonStyle } from './overflowRowStyle';
import { theme } from './theme';

interface LeftPanelProps {
  /** Which tool list shows: the full icon library (INSERT's "More"), a
   * HOME group's full list, or Camera Scenes (MANAGE's "Scenes"). The
   * rail is only mounted while one is open (App.tsx owns the state), so
   * the canvas otherwise reaches the window's left edge. Projects live
   * in ProjectsHub. */
  view: 'icons' | 'nodes' | 'paths' | 'modify' | 'chambers' | 'walks' | 'cameraScenes' | 'objects';
  armedStation: Sector | null;
  onArmStation: (mode: Sector) => void;
  /** The 'objects' view's data/handlers. */
  objects: ObjectsPanelProps;
  onClose: () => void;

  /** Camera Scenes (2026-09-15, second pass, cameraScenes.ts) — the
   * 'cameraScenes' view's data/handlers. */
  cameraScenes: CameraScene[];
  activeCameraSceneId: string | null;
  onSaveCameraScene: (name: string) => void;
  onSelectCameraScene: (id: string) => void;
  /** Up/down reorder arrows (Falcon, third pass: "i only want up and
   * down since the properties panel is where the editing and deleting
   * happens") -- rename lives in PropertiesPanel now, delete already
   * did. */
  onMoveCameraScene: (id: string, direction: 'up' | 'down') => void;
  onRecordCameraScene: (id: string) => void;
  recordingBusy: boolean;

  armedKind: NodeKind | null;
  onArmKind: (kind: NodeKind | null) => void;
  armedEdgeStyle: EdgeStyle | null;
  onArmEdgeStyle: (style: EdgeStyle | null) => void;
  twoLaneArmed: boolean;
  onArmTwoLane: () => void;
  sketchArmed: boolean;
  onArmSketch: (armed: boolean) => void;
  sketchStyle: SketchStyle;
  onSketchStyleChange: (style: SketchStyle) => void;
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
}

/** Left-docked rail for the full tool lists (Falcon, 2026-09-09: "i want
 * the icons to be in the left side pannel never to collapse the ribbon"). */
export function LeftPanel({
  view,
  armedStation,
  onArmStation,
  objects,
  onClose,
  cameraScenes,
  activeCameraSceneId,
  onSaveCameraScene,
  onSelectCameraScene,
  onMoveCameraScene,
  onRecordCameraScene,
  recordingBusy,
  armedKind,
  onArmKind,
  armedEdgeStyle,
  onArmEdgeStyle,
  twoLaneArmed,
  onArmTwoLane,
  sketchArmed,
  onArmSketch,
  sketchStyle,
  onSketchStyleChange,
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
}: LeftPanelProps) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: 220,
        flexShrink: 0,
        height: '100%',
        // Falcon, 2026-09-09 ("i cant scroll the options panel" /
        // "the buttom was truncated"): without minHeight: 0 here, a
        // flex item's default min-height is its content's own height
        // ("auto"), not the height this panel was actually given --
        // so a long child (IconLibraryPanel's 19 rows) just overflows
        // past this panel's real bottom edge instead of being clipped
        // and scrolled internally. Classic flexbox nested-scroll gotcha.
        minHeight: 0,
        background: theme.bgPanel,
        borderRight: `1px solid ${theme.border}`,
      }}
    >
      {view === 'icons' && <IconLibraryPanel onBack={onClose} />}
      {(view === 'chambers' || view === 'walks') && <PeopleOverflowPanel show={view} armedStation={armedStation} onArmStation={onArmStation} onBack={onClose} />}
      {view === 'nodes' && <NodesOverflowPanel armedKind={armedKind} onArmKind={onArmKind} onBack={onClose} />}
      {view === 'paths' && (
        <PathsOverflowPanel
          armedEdgeStyle={armedEdgeStyle}
          onArmEdgeStyle={onArmEdgeStyle}
          twoLaneArmed={twoLaneArmed}
          onArmTwoLane={onArmTwoLane}
          sketchArmed={sketchArmed}
          onArmSketch={onArmSketch}
          sketchStyle={sketchStyle}
          onSketchStyleChange={onSketchStyleChange}
          onBack={onClose}
        />
      )}
      {view === 'modify' && (
        <ModifyOverflowPanel
          canDelete={canDelete}
          onDeleteSelection={onDeleteSelection}
          multiSelectArmed={multiSelectArmed}
          onArmMultiSelect={onArmMultiSelect}
          onQuickSelect={onQuickSelect}
          canDuplicate={canDuplicate}
          onDuplicateSelection={onDuplicateSelection}
          moveArmed={moveArmed}
          onArmMove={onArmMove}
          rotateArmed={rotateArmed}
          onArmRotate={onArmRotate}
          canFlip={canFlip}
          onFlipSelection={onFlipSelection}
          canGroup={canGroup}
          onGroupSelection={onGroupSelection}
          canUngroup={canUngroup}
          onUngroupSelection={onUngroupSelection}
          onBack={onClose}
        />
      )}
      {view === 'objects' && <ObjectsPanel {...objects} onClose={onClose} />}
      {view === 'cameraScenes' && (
        <>
          <button type="button" onClick={onClose} style={{ ...overflowBackButtonStyle, margin: '10px 10px 0' }}>
            ✕ Close panel
          </button>
          <CameraScenesPanel
            scenes={cameraScenes}
            activeSceneId={activeCameraSceneId}
            onSave={onSaveCameraScene}
            onSelect={onSelectCameraScene}
            onMove={onMoveCameraScene}
            onRecord={onRecordCameraScene}
            recordingBusy={recordingBusy}
          />
        </>
      )}
    </div>
  );
}
