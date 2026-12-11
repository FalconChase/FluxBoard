import { useEffect, useState, type CSSProperties } from 'react';
import type { Point } from '../floor/bezier';
import { OBJECT_GROUPS, filterObjects, listObjects, toggleObjectLock, type ObjectRow, type ObjectSources } from './objectList';
import { overflowBackButtonStyle } from './overflowRowStyle';
import type { Selection } from './selection';
import { theme } from './theme';

export interface ObjectsPanelProps {
  sources: ObjectSources;
  selection: Selection | null;
  onSelect: (selection: Selection) => void;
  /** Moves the view to a point on the board. */
  onLocate: (at: Point) => void;
}

const isSelected = (row: ObjectRow, selection: Selection | null): boolean => {
  if (!selection) return false;
  if (selection.type === 'multi') {
    const ids = row.selection.type === 'node' ? selection.nodeIds : row.selection.type === 'edge' ? selection.edgeIds : row.selection.type === 'sketch' ? selection.sketchIds : [];
    return ids.includes(row.selection.id);
  }
  return selection.type === row.selection.type && selection.id === row.selection.id;
};

/** The left panel's list of everything on the canvas. */
export function ObjectsPanel({ sources, selection, onSelect, onLocate, onClose }: ObjectsPanelProps & { onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [, setRevision] = useState(0);
  // The canvas edits its stores without telling React, so look again often.
  useEffect(() => {
    const timer = window.setInterval(() => setRevision((n) => n + 1), 500);
    return () => window.clearInterval(timer);
  }, []);
  const all = listObjects(sources);
  const rows = filterObjects(all, query);

  return (
    <>
      <button type="button" onClick={onClose} style={{ ...overflowBackButtonStyle, margin: '10px 10px 0' }}>
        ✕ Close panel
      </button>
      <div style={{ padding: '8px 10px 6px' }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: theme.text1, marginBottom: 6 }}>Objects on canvas ({all.length})</div>
        <input aria-label="Search objects" placeholder="Search…" value={query} style={searchStyle} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 6px 10px' }}>
        {rows.length === 0 && <p style={emptyStyle}>{all.length === 0 ? 'The board is empty.' : 'Nothing matches.'}</p>}
        {OBJECT_GROUPS.map((group) => {
          const members = rows.filter((r) => r.group === group.id);
          if (members.length === 0) return null;
          return (
            <section key={group.id}>
              <div style={headingStyle}>
                {group.title} ({members.length})
              </div>
              {members.map((row) => {
                const on = isSelected(row, selection);
                return (
                  <div key={row.key} style={{ ...rowStyle, background: on ? theme.bgPanel2 : 'transparent', borderColor: on ? theme.accent : 'transparent' }}>
                    <button type="button" aria-pressed={on} title={`Select ${row.name}`} style={nameStyle} onClick={() => onSelect(row.selection)}>
                      <span style={lineStyle}>{row.name}</span>
                      <span style={{ ...lineStyle, fontSize: 10, color: theme.text3 }}>{row.detail}</span>
                    </button>
                    {row.locked !== undefined && (
                      <button
                        type="button"
                        aria-label={`${row.locked ? 'Unlock' : 'Lock'} ${row.name}`}
                        title={row.locked ? 'Locked — click to unlock' : 'Unlocked — click to lock'}
                        style={{ ...iconStyle, opacity: row.locked ? 1 : 0.45 }}
                        onClick={() => {
                          toggleObjectLock(row, sources);
                          onSelect(row.selection);
                          setRevision((n) => n + 1);
                        }}
                      >
                        {row.locked ? '🔒' : '🔓'}
                      </button>
                    )}
                    {row.at && (
                      <button
                        type="button"
                        aria-label={`Show ${row.name} on canvas`}
                        title="Select and centre it on screen"
                        style={iconStyle}
                        onClick={() => {
                          onSelect(row.selection);
                          onLocate(row.at!);
                        }}
                      >
                        ◎
                      </button>
                    )}
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
    </>
  );
}

const searchStyle: CSSProperties = { width: '100%', boxSizing: 'border-box', fontSize: 12, padding: '5px 7px', borderRadius: 5, border: `1px solid ${theme.borderStrong}`, background: theme.bgPanel2, color: theme.text1 };
const headingStyle: CSSProperties = { fontSize: 10, fontWeight: 700, color: theme.text3, textTransform: 'uppercase', letterSpacing: 0.4, padding: '10px 4px 4px' };
const rowStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 2, border: '1px solid', borderRadius: 5, padding: '1px 2px' };
const nameStyle: CSSProperties = { flex: 1, minWidth: 0, textAlign: 'left', background: 'none', border: 'none', padding: '3px 4px', cursor: 'pointer', color: theme.text1, fontFamily: 'inherit', fontSize: 12 };
const lineStyle: CSSProperties = { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const iconStyle: CSSProperties = { flexShrink: 0, width: 24, height: 24, background: 'none', border: 'none', borderRadius: 4, cursor: 'pointer', color: theme.text2, fontSize: 12, padding: 0 };
const emptyStyle: CSSProperties = { fontSize: 11, color: theme.text3, padding: '4px 6px' };
