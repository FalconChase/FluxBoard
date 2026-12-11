import type { CSSProperties } from 'react';
import { theme } from './theme';

/**
 * Shared "named list row" primitives (Falcon, 2026-09-15, third pass —
 * "why its separate i desperately want it to render the same").
 *
 * The former Projects rail (FileTab.tsx) and CameraScenesPanel.tsx
 * both needed the identical row shape: a name button plus rename/delete
 * icon buttons. CameraScenesPanel was originally built by hand-copying
 * FileTab's version of these exact styles rather than sharing one
 * source — which is exactly how they drifted out of sync: the
 * long-name wrap fix (whiteSpace/overflowWrap replacing the old
 * overflow/textOverflow/nowrap ellipsis-truncation) landed on
 * CameraScenesPanel but was missed on FileTab's own separate copy for
 * a full round of testing. Pulling these into one file both import
 * from means that class of bug can't happen again — a future change
 * here always reaches both.
 *
 * IconLibraryPanel.tsx (and the Nodes/Paths/Modify overflow panels in
 * Ribbon.tsx) are a different row family on purpose, not folded in
 * here: those are plain drag icon+label rows with no rename/delete
 * affordances, already sharing their own styles via
 * overflowRowStyle.ts.
 */

export const sectionLabelStyle: CSSProperties = {
  fontSize: 11,
  fontWeight: 700,
  color: theme.text3,
  textTransform: 'uppercase',
  letterSpacing: 0.4,
  padding: '0 4px',
  marginBottom: 2,
};

export const newButtonStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  padding: '7px 8px',
  fontSize: 12,
  fontWeight: 600,
  fontFamily: 'system-ui, sans-serif',
  borderRadius: 6,
  border: `1px solid ${theme.accent}`,
  background: theme.accentSoft,
  color: theme.accentStrong,
  cursor: 'pointer',
  textAlign: 'left',
};

export function rowStyle(active: boolean): CSSProperties {
  return {
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    borderRadius: 6,
    border: '1px solid ' + (active ? theme.accent : theme.border),
    background: active ? theme.accentSoft : theme.bgPanel2,
    padding: '2px 2px 2px 6px',
  };
}

/**
 * `clickable` defaults to true (CameraScenesPanel's case — jumping to
 * an already-selected scene still does something, so it always shows
 * a pointer cursor). FileTab passes `!active` for it instead, since
 * clicking the already-open project is a no-op there and shows a
 * default cursor to match — the one real behavioral difference
 * between the two call sites, preserved rather than flattened away.
 */
export function rowNameButtonStyle(active: boolean, clickable: boolean = true): CSSProperties {
  return {
    flex: 1,
    minWidth: 0,
    textAlign: 'left',
    padding: '5px 2px',
    fontSize: 12,
    fontWeight: active ? 700 : 500,
    color: active ? theme.accentStrong : theme.text1,
    border: 'none',
    background: 'transparent',
    cursor: clickable ? 'pointer' : 'default',
    whiteSpace: 'normal',
    overflowWrap: 'anywhere',
  };
}

export const iconButtonStyle: CSSProperties = {
  width: 20,
  height: 20,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 0,
  border: `1px solid ${theme.border}`,
  borderRadius: 4,
  background: theme.bgElevated,
  color: theme.text2,
  cursor: 'pointer',
};

export function PlusIcon() {
  return (
    <svg width={11} height={11} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
      <line x1="8" y1="2" x2="8" y2="14" />
      <line x1="2" y1="8" x2="14" y2="8" />
    </svg>
  );
}

export function PencilIcon() {
  return (
    <svg width={11} height={11} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round">
      <path d="M11.5 2.5a1.4 1.4 0 0 1 2 2L5 13l-3 1 1-3 8.5-8.5Z" />
    </svg>
  );
}

export function TrashIcon() {
  return (
    <svg width={11} height={11} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 4.5h11" />
      <path d="M5.5 4.5V3a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1.5" />
      <path d="M6 7.5v4M10 7.5v4" />
      <path d="M3.5 4.5 4.2 13a1 1 0 0 0 1 .9h5.6a1 1 0 0 0 1-.9l.7-8.5" />
    </svg>
  );
}
