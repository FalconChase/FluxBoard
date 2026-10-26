import { useState } from 'react';
import type { ProjectMeta } from './persistence';
import { theme } from './theme';
import { InfoTooltip } from './InfoTooltip';
import { sectionLabelStyle, newButtonStyle, rowStyle, rowNameButtonStyle, iconButtonStyle, PlusIcon, PencilIcon, TrashIcon } from './listRowStyles';

interface FileTabProps {
  projects: ProjectMeta[];
  activeProjectId: string | null;
  onSwitch: (id: string) => void;
  onCreate: (name: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  onExport: () => void;
  onOpenFile: () => void;
}

/**
 * Projects list (Falcon, 2026-09-03: "the file tab ( create new
 * projects, manages, and contains the existing/saved projects) on the
 * top"). Lists every project the manifest knows about (persistence.ts),
 * newest-opened first; clicking a non-active one switches to it
 * (App.tsx flushes the current project's autosave first, so nothing
 * is lost). Rename/delete use plain `window.prompt`/`window.confirm`
 * — a real native dialog, not a mockup — since a whole custom modal
 * for two rarely-used actions wasn't worth building yet. Delete is
 * disabled for the currently active project (App.tsx never has to
 * handle "what replaces the open canvas mid-delete" as a result).
 *
 * Retheme (Falcon, 2026-09-04, ribbon port): dark panel to match the
 * approved mockup; the rename/delete pencil and trash emoji became
 * plain SVG glyphs so they render crisply at any zoom, same reasoning
 * as everywhere else emoji got replaced this pass.
 */
export function FileTab({ projects, activeProjectId, onSwitch, onCreate, onRename, onDelete, onExport, onOpenFile }: FileTabProps) {
  const [pending, setPending] = useState(false);
  const sorted = [...projects].sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);

  return (
    <div
      style={{
        width: 200,
        flexShrink: 0,
        // Falcon, 2026-09-09: same nested-flex-scroll fix applied to
        // IconLibraryPanel (LeftPanel.tsx's other view) -- a long
        // enough project list would hit the identical "can't scroll,
        // bottom rows hidden" bug without these, it just hadn't shown
        // up here yet because project lists have stayed short so far.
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
        <div style={sectionLabelStyle}>Projects</div>
        <InfoTooltip
          align="left"
          text="Each project autosaves on its own — switching flushes the current one first. Persists only inside the real desktop app (npm run tauri:dev), not a plain browser dev tab."
        />
      </div>
      <button
        type="button"
        onClick={() => {
          const name = window.prompt('New project name', 'Untitled Project');
          if (!name || !name.trim() || pending) return;
          setPending(true);
          try {
            onCreate(name.trim());
          } finally {
            setPending(false);
          }
        }}
        style={newButtonStyle}
      >
        <PlusIcon /> New project
      </button>
      <button type="button" onClick={onOpenFile} style={newButtonStyle} title="Open a .fbd project file as a new project in this list">
        Open .fbd…
      </button>
      <button
        type="button"
        onClick={onExport}
        disabled={!activeProjectId}
        style={newButtonStyle}
        title="Save the current project as a standalone <project name>.fbd file"
      >
        Save as .fbd…
      </button>

      {projects.length === 0 && <p style={{ fontSize: 11, color: theme.text3, padding: '4px' }}>Loading…</p>}

      {sorted.map((p) => {
        const active = p.id === activeProjectId;
        return (
          <div key={p.id} style={rowStyle(active)}>
            <button
              type="button"
              onClick={() => !active && onSwitch(p.id)}
              style={rowNameButtonStyle(active, !active)}
              title={active ? `Current project: "${p.name}"` : `Switch to "${p.name}"`}
            >
              {p.name}
            </button>
            <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
              <button
                type="button"
                onClick={() => {
                  const name = window.prompt('Rename project', p.name);
                  if (name && name.trim()) onRename(p.id, name.trim());
                }}
                style={iconButtonStyle}
                title="Rename"
              >
                <PencilIcon />
              </button>
              <button
                type="button"
                disabled={active}
                onClick={() => {
                  onDelete(p.id);
                }}
                style={{ ...iconButtonStyle, opacity: active ? 0.3 : 1, cursor: active ? 'not-allowed' : 'pointer' }}
                title={active ? 'Switch away from this project first to delete it' : 'Delete'}
              >
                <TrashIcon />
              </button>
            </div>
          </div>
        );
      })}

    </div>
  );
}
