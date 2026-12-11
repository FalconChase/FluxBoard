import { useState, type CSSProperties } from 'react';
import { PencilIcon, PlusIcon, TrashIcon, iconButtonStyle } from './listRowStyles';
import type { ProjectMeta } from './persistence';
import { Modal, TemplateGallery, buttonStyle, inputStyle, noteStyle } from './TemplateDialogs';
import type { Template } from './templates';
import { theme } from './theme';

export type HubTab = 'projects' | 'templates';

interface ProjectsHubProps {
  initialTab: HubTab;
  projects: ProjectMeta[];
  activeProjectId: string | null;
  /** True while a confirmation sits on top: Esc belongs to that. */
  blocked: boolean;
  onClose: () => void;
  onOpenProject: (id: string) => void;
  onCreateProject: (name: string) => void;
  onRenameProject: (id: string, name: string) => void;
  /** Resolves with a message if the copy could not be made. */
  onDuplicateProject: (id: string) => Promise<string | undefined>;
  /** Asks for confirmation first. */
  onDeleteProject: (id: string) => void;
  onOpenFile: () => void;
  onSaveAsFile: () => void;
  onSaveAsTemplate: () => void;
  onUseTemplate: (t: Template) => void;
}

/** Projects and templates in one floating window, opened from the folder
 * button in the title bar or with Ctrl+O. */
export function ProjectsHub(props: ProjectsHubProps) {
  const { projects, activeProjectId, blocked, onClose } = props;
  const [tab, setTab] = useState<HubTab>(props.initialTab);
  const [newName, setNewName] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [duplicating, setDuplicating] = useState(false);
  const [error, setError] = useState('');
  const [confirmingTemplate, setConfirmingTemplate] = useState(false);
  const sorted = [...projects].sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);

  function commitRename(): void {
    if (!renaming) return;
    const name = renaming.name.trim();
    const before = projects.find((p) => p.id === renaming.id);
    if (name && before && (name !== before.name || before.needsName)) props.onRenameProject(renaming.id, name);
    setRenaming(null);
  }

  async function duplicate(id: string): Promise<void> {
    if (duplicating) return;
    setDuplicating(true);
    setError((await props.onDuplicateProject(id)) ?? '');
    setDuplicating(false);
  }

  const row = (p: ProjectMeta) => {
    const active = p.id === activeProjectId;
    return (
      <li key={p.id} style={{ ...projectRowStyle, borderColor: active ? theme.accent : theme.border, background: active ? theme.accentSoft : theme.bgPanel2 }}>
        {renaming?.id === p.id ? (
          <input
            autoFocus
            aria-label={`New name for “${p.name}”`}
            onFocus={(e) => e.target.select()}
            value={renaming.name}
            onChange={(e) => setRenaming({ id: p.id, name: e.target.value })}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitRename();
              if (e.key === 'Escape') {
                e.stopPropagation();
                setRenaming(null);
              }
            }}
            style={{ ...inputStyle, flex: 1, minWidth: 0, margin: '4px 0' }}
          />
        ) : (
          <button type="button" onClick={() => props.onOpenProject(p.id)} title={active ? 'Back to this project' : `Open “${p.name}”`} style={openStyle}>
            <span style={{ fontSize: 13, fontWeight: 600, color: active ? theme.accentStrong : theme.text1, overflowWrap: 'anywhere' }}>
              {p.name}
              {p.needsName && <span style={{ color: theme.text3, fontStyle: 'italic', fontWeight: 500 }}> (unnamed)</span>}
            </span>
            <span style={noteStyle}>Opened {openedLabel(p.lastOpenedAt)}</span>
          </button>
        )}
        {active && <span style={activeBadgeStyle}>● Open now</span>}
        <button type="button" onClick={() => setRenaming({ id: p.id, name: p.name })} title="Rename" style={actionStyle}>
          <PencilIcon />
        </button>
        <button type="button" onClick={() => void duplicate(p.id)} disabled={duplicating} title="Duplicate" style={actionStyle}>
          <CopyIcon />
        </button>
        <button
          type="button"
          disabled={active}
          onClick={() => props.onDeleteProject(p.id)}
          title={active ? 'Open another project first to delete this one' : 'Delete'}
          style={{ ...actionStyle, opacity: active ? 0.3 : 1, cursor: active ? 'not-allowed' : 'pointer' }}
        >
          <TrashIcon />
        </button>
      </li>
    );
  };

  const tabButton = (id: HubTab, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === id}
      autoFocus={props.initialTab === id}
      onClick={() => setTab(id)}
      style={{ ...tabStyle, color: tab === id ? theme.accentStrong : theme.text2, borderBottomColor: tab === id ? theme.accent : 'transparent' }}
    >
      {label}
    </button>
  );

  return (
    <Modal title="Projects & Templates" width={720} height={580} onClose={blocked || confirmingTemplate ? noop : onClose} closeButton>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button type="button" onClick={() => setNewName('Untitled Project')} style={{ ...headerStyle, background: theme.accent, borderColor: theme.accent, color: '#fff' }}>
          <PlusIcon /> Blank Project
        </button>
        <button type="button" onClick={props.onOpenFile} title="Open a .fbd file as a new project" style={headerStyle}>
          Open .fbd…
        </button>
        <button type="button" onClick={props.onSaveAsFile} disabled={!activeProjectId} title="Save the open project as a standalone .fbd file" style={headerStyle}>
          Save Current as .fbd…
        </button>
        <button type="button" onClick={props.onSaveAsTemplate} disabled={!activeProjectId} title="Keep this board as a reusable starter" style={headerStyle}>
          Save Current as Template…
        </button>
      </div>

      {newName !== null && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (newName.trim()) props.onCreateProject(newName.trim());
          }}
          style={{ display: 'flex', gap: 8 }}
        >
          <input
            autoFocus
            aria-label="New project name"
            onFocus={(e) => e.target.select()}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              e.stopPropagation();
              setNewName(null);
            }}
            style={{ ...inputStyle, flex: 1, minWidth: 0 }}
          />
          <button type="submit" disabled={!newName.trim()} style={{ ...buttonStyle, fontWeight: 600 }}>
            Create
          </button>
          <button type="button" onClick={() => setNewName(null)} style={buttonStyle}>
            Cancel
          </button>
        </form>
      )}

      <div role="tablist" style={{ display: 'flex', gap: 4, borderBottom: `1px solid ${theme.border}` }}>
        {tabButton('projects', `My Projects (${projects.length})`)}
        {tabButton('templates', 'Templates')}
      </div>

      <div role="tabpanel" style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {tab === 'projects' ? (
          <>
            {projects.length === 0 && <div style={noteStyle}>Loading…</div>}
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>{sorted.map(row)}</ul>
          </>
        ) : (
          <TemplateGallery onUse={props.onUseTemplate} onConfirmingChange={setConfirmingTemplate} />
        )}
      </div>

      {error && <div style={{ fontSize: 12, color: theme.danger }}>{error}</div>}
      <div style={noteStyle}>Projects autosave in the desktop app. Press Esc to close.</div>
    </Modal>
  );
}

function openedLabel(at: number): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return date.toDateString() === new Date().toDateString() ? `today, ${time}` : date.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
}

function noop(): void {}

function CopyIcon() {
  return (
    <svg width={11} height={11} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round">
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M3.5 10.5H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h6.5a1 1 0 0 1 1 1v.5" />
    </svg>
  );
}

const headerStyle: CSSProperties = { ...buttonStyle, display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 12 };
const tabStyle: CSSProperties = { padding: '6px 12px', fontSize: 13, fontWeight: 600, fontFamily: 'inherit', background: 'transparent', border: 'none', borderBottom: '2px solid transparent', cursor: 'pointer' };
const projectRowStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, padding: '2px 8px 2px 10px', borderRadius: 8, border: '1px solid transparent' };
const openStyle: CSSProperties = { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2, padding: '6px 0', textAlign: 'left', border: 'none', background: 'transparent', fontFamily: 'inherit', cursor: 'pointer' };
const activeBadgeStyle: CSSProperties = { fontSize: 11, fontWeight: 700, color: theme.accentStrong, flexShrink: 0 };
const actionStyle: CSSProperties = { ...iconButtonStyle, width: 26, height: 26, flexShrink: 0 };
