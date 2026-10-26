import type { ProjectMeta } from './persistence';
import { FileTab } from './FileTab';
import { IconLibraryPanel } from './IconLibraryPanel';
import { NodesOverflowPanel, PathsOverflowPanel, ModifyOverflowPanel, type QuickSelectKind } from './Ribbon';
import { CameraScenesPanel } from './CameraScenesPanel';
import type { CameraScene } from './cameraScenes';
import type { NodeKind } from '../core/types';
import type { EdgeStyle } from '../skin/pathSkin';
import type { SketchStyle } from './FluxCanvas';
import { theme } from './theme';

interface LeftPanelProps {
  /** Projects (Falcon, 2026-09-03: "the file tab... on the top"; then
   * 2026-09-04, approving the ribbon-shell mockup: "MODIFY group...
   * ribbon = quick actions, left rail = just Projects now" -- NODES/
   * PATHS/OBJECTS moved fully into the Ribbon's HOME tab, so this
   * rail's only remaining job is project switching). State and the
   * actual disk I/O both live in App.tsx (persistence.ts); this panel
   * is purely a view over it, same as before. */
  projects: ProjectMeta[];
  activeProjectId: string | null;
  onSwitchProject: (id: string) => void;
  onCreateProject: (name: string) => void;
  onRenameProject: (id: string, name: string) => void;
  onDeleteProject: (id: string) => void;
  onExportProject: () => void;
  onOpenProjectFile: () => void;
  /** Falcon, 2026-09-09 ("i want the icons to be in the left side
   * pannel never to collapse the ribbon in order to not scroll
   * sideward"): this rail now swaps between the Projects list and the
   * full built-in icon library (IconLibraryPanel) -- 'icons' only
   * when the INSERT tab's "More" tile was clicked (App.tsx owns
   * `leftPanelView` and resets it back to 'projects' on tab change). */
  /** Falcon, 2026-09-09 ("the same from nodes sections, paths and
   * modify... for uniformity"): each HOME-tab group's own "More" tile
   * now swaps this rail to its own full-list view, same mechanism the
   * Icons view already established.
   *
   * 'cameraScenes' (2026-09-15, second pass) — MANAGE tab's "Scenes"
   * tile; 'none' — every tab with nothing of its own to show here yet
   * (VIEW, TOOLS) now that 'projects' is HOME-only (Falcon: "i want it
   * the projects list only visible only when i go to home tab") —
   * `view === 'none'` matches none of the branches below, so the rail
   * just renders empty rather than needing its own no-op branch. */
  view: 'projects' | 'icons' | 'nodes' | 'paths' | 'modify' | 'cameraScenes' | 'none';
  onBackToProjects: () => void;

  /** Camera Scenes (2026-09-15, second pass, cameraScenes.ts) — the
   * 'cameraScenes' view's data/handlers. `activeCameraSceneId` mirrors
   * `activeProjectId`'s highlight role in the Projects list above. */
  cameraScenes: CameraScene[];
  activeCameraSceneId: string | null;
  onSaveCameraScene: (name: string) => void;
  onSelectCameraScene: (id: string) => void;
  /** Up/down reorder arrows (Falcon, third pass: "i only want up and
   * down since the properties panel is where the editing and deleting
   * happens") -- rename lives in PropertiesPanel now, delete already
   * did. */
  onMoveCameraScene: (id: string, direction: 'up' | 'down') => void;

  armedKind: NodeKind | null;
  onArmKind: (kind: NodeKind | null) => void;
  armedEdgeStyle: EdgeStyle | null;
  onArmEdgeStyle: (style: EdgeStyle | null) => void;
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

/**
 * Left-docked rail -- the panel Falcon has called "the options panel"
 * since 2026-09-09 ("i cant scroll the options panel"; see also
 * overflowRowStyle.ts's own doc comment). Used to be a 4-way NODES/
 * PATHS/OBJECTS/FILE tab switcher (SES026); the ribbon port (Falcon,
 * 2026-09-04) absorbed NODES/PATHS/OBJECTS into the Ribbon's HOME tab,
 * leaving just the Projects list -- until 2026-09-09, when Falcon
 * asked for the full built-in icon set to live here too (rather than
 * the ribbon's INSERT tab needing horizontal scroll), reachable via a
 * "More" tile there. `view` picks which shows; App.tsx owns that
 * state, resetting it on every ribbon tab change (HOME -> 'projects',
 * MANAGE -> handled by its own "Scenes" tile via `onSelectCameraScene`'s
 * sibling `onShowCameraScenes` prop on Ribbon, everything else ->
 * 'none') per Falcon, 2026-09-15: "i want it the projects list only
 * visible only when i go to home tab".
 */
export function LeftPanel({
  projects,
  activeProjectId,
  onSwitchProject,
  onExportProject,
  onOpenProjectFile,
  onCreateProject,
  onRenameProject,
  onDeleteProject,
  view,
  onBackToProjects,
  cameraScenes,
  activeCameraSceneId,
  onSaveCameraScene,
  onSelectCameraScene,
  onMoveCameraScene,
  armedKind,
  onArmKind,
  armedEdgeStyle,
  onArmEdgeStyle,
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
      {view === 'icons' && <IconLibraryPanel onBack={onBackToProjects} />}
      {view === 'nodes' && <NodesOverflowPanel armedKind={armedKind} onArmKind={onArmKind} onBack={onBackToProjects} />}
      {view === 'paths' && (
        <PathsOverflowPanel
          armedEdgeStyle={armedEdgeStyle}
          onArmEdgeStyle={onArmEdgeStyle}
          sketchArmed={sketchArmed}
          onArmSketch={onArmSketch}
          sketchStyle={sketchStyle}
          onSketchStyleChange={onSketchStyleChange}
          onBack={onBackToProjects}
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
          onBack={onBackToProjects}
        />
      )}
      {view === 'cameraScenes' && (
        <CameraScenesPanel
          scenes={cameraScenes}
          activeSceneId={activeCameraSceneId}
          onSave={onSaveCameraScene}
          onSelect={onSelectCameraScene}
          onMove={onMoveCameraScene}
        />
      )}
      {view === 'projects' && (
        <FileTab
          projects={projects}
          activeProjectId={activeProjectId}
          onSwitch={onSwitchProject}
          onCreate={onCreateProject}
          onRename={onRenameProject}
          onDelete={onDeleteProject}
          onExport={onExportProject}
          onOpenFile={onOpenProjectFile}
        />
      )}
    </div>
  );
}
