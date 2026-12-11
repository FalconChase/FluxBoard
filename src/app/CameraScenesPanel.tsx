import { CAMERA_SCENE_MODES, sceneMode, type CameraScene } from './cameraScenes';
import { theme } from './theme';
import { InfoTooltip } from './InfoTooltip';
import { sectionLabelStyle, newButtonStyle, rowStyle, rowNameButtonStyle, iconButtonStyle, PlusIcon } from './listRowStyles';

interface CameraScenesPanelProps {
  scenes: CameraScene[];
  /** The scene currently selected for editing in PropertiesPanel (or
   * null) — highlighted the same way FileTab highlights the active
   * project, so it's visually obvious which row's properties are
   * showing on the right. */
  activeSceneId: string | null;
  onSave: (name: string) => void;
  /** Clicking a row does double duty: jumps the camera there AND
   * selects it (App.tsx's handleSelectCameraScene) — one click, not
   * two separate gestures, since "go look at this scene" and "now
   * let me edit it" are the same intent 99% of the time here. */
  onSelect: (id: string) => void;
  /** Up/down reorder (Falcon, third pass: "i want to add rearranging
   * features for scenes like reordering... i only want up and down
   * since the properties panel is where the editing and deleting
   * happens so i only want to see the up/down arrow per row only") --
   * rename and delete both moved to PropertiesPanel's own scene view,
   * so this row only ever shows the name button plus these two. */
  onMove: (id: string, direction: 'up' | 'down') => void;
  /** Records just this scene to a video file. */
  onRecord: (id: string) => void;
  recordingBusy: boolean;
}

/**
 * Camera Scenes list (Falcon, 2026-09-15, second pass — corrects a
 * misread of "options panel" as the right-docked PropertiesPanel; he
 * meant this rail, LeftPanel.tsx, the one he's called "the options
 * panel" since 2026-09-09). Reached via MANAGE tab's "Scenes" tile
 * (App.tsx sets `leftPanelView('cameraScenes')`), same mechanism as
 * every other "More" overflow view.
 *
 * Rows are the shared named-list rows (listRowStyles.tsx): a scene needs
 * its own second control per row, which a single-button overflow row has
 * no room for. LeftPanel adds the button that closes the rail.
 *
 * Third pass (Falcon: "i want to add rearranging features for scenes
 * like reordering... i only want up and down since the properties
 * panel is where the editing and deleting happens"): rename and
 * delete both moved to PropertiesPanel's own scene view, so each row
 * here now only has the name button plus up/down reorder arrows.
 * Order is just array order (App.tsx's `cameraScenes` state) -- no
 * separate position field.
 */
export function CameraScenesPanel({ scenes, activeSceneId, onSave, onSelect, onMove, onRecord, recordingBusy }: CameraScenesPanelProps) {
  return (
    <div
      style={{
        width: 200,
        flexShrink: 0,
        flex: 1,
        minHeight: 0,
        padding: '12px 10px',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        overflowY: 'auto',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={sectionLabelStyle}>Camera scenes</div>
        <InfoTooltip
          align="left"
          text='Save the camera’s current position and zoom under a name. Click a scene to jump there and edit its position/transition in the Properties panel.'
        />
      </div>
      <button
        type="button"
        onClick={() => {
          const name = window.prompt('Scene name', `Scene ${scenes.length + 1}`);
          if (!name || !name.trim()) return;
          onSave(name.trim());
        }}
        style={newButtonStyle}
      >
        <PlusIcon /> Save current view
      </button>

      {scenes.length === 0 && <p style={{ fontSize: 11, color: theme.text3, padding: '4px' }}>No scenes saved yet.</p>}

      {scenes.map((scene, index) => {
        const active = scene.id === activeSceneId;
        const isFirst = index === 0;
        const isLast = index === scenes.length - 1;
        return (
          <div key={scene.id} style={rowStyle(active)}>
            <button
              type="button"
              onClick={() => onSelect(scene.id)}
              style={rowNameButtonStyle(active)}
              title={`Jump to "${scene.name}" and edit it`}
            >
              {scene.name}
              {sceneMode(scene) !== 'static' && <span style={{ marginLeft: 5, fontSize: 9, color: theme.text3 }}>{CAMERA_SCENE_MODES.find((m) => m.id === sceneMode(scene))?.short}</span>}
            </button>
            <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
              <button
                type="button"
                disabled={recordingBusy}
                onClick={() => onRecord(scene.id)}
                style={{ ...iconButtonStyle, color: theme.danger, fontSize: 10, opacity: recordingBusy ? 0.3 : 1 }}
                title={`Record only "${scene.name}"`}
                aria-label={`Record only ${scene.name}`}
              >
                ●
              </button>
              <button
                type="button"
                disabled={isFirst}
                onClick={() => onMove(scene.id, 'up')}
                style={{ ...iconButtonStyle, opacity: isFirst ? 0.3 : 1, cursor: isFirst ? 'not-allowed' : 'pointer' }}
                title="Move up"
              >
                <ChevronUpIcon />
              </button>
              <button
                type="button"
                disabled={isLast}
                onClick={() => onMove(scene.id, 'down')}
                style={{ ...iconButtonStyle, opacity: isLast ? 0.3 : 1, cursor: isLast ? 'not-allowed' : 'pointer' }}
                title="Move down"
              >
                <ChevronDownIcon />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ChevronUpIcon() {
  return (
    <svg width={11} height={11} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 10l5-5 5 5" />
    </svg>
  );
}

function ChevronDownIcon() {
  return (
    <svg width={11} height={11} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 6l5 5 5-5" />
    </svg>
  );
}
