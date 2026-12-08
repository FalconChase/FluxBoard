import { useSyncExternalStore } from 'react';
import type { CursorStore, ViewStore } from './cursorStore';
import { theme } from './theme';

interface StatusBarProps {
  isRunning: boolean;
  onPlayPauseClick: () => void;
  /** Opens the "Reset to Day 1?" confirmation. */
  onResetClick: () => void;
  /** Shows or hides the list of everything on the canvas. */
  onToggleObjects: () => void;
  objectsShown: boolean;
  instructionText: string;
  /** Live world-space cursor position. A store rather than a value, so
   * hovering the canvas re-renders only the readout. */
  cursorStore: CursorStore;
  /** The camera's zoom and position, likewise. */
  viewStore: ViewStore;
  snapToGrid: boolean;
  gridSpacing: number;
  /** Falcon, 2026-09-05: a rejected connection/placement attempt
   * shows its reason here instead of the normal contextual hint —
   * this flags that case so the text reads as a warning, not routine
   * guidance. */
  isWarning?: boolean;
}

/**
 * Bottom status bar (design mockup's bottom strip). Replaces the old
 * plain `<footer>` — same Run/Hold button and instruction text as
 * before, plus a coordinate readout and a grid/snap summary so the
 * ribbon port doesn't lose the header's old "Snap to grid ON/OFF"
 * visibility now that the toggle itself moved into the ribbon's VIEW
 * tab.
 */
export function StatusBar({ isRunning, onPlayPauseClick, onResetClick, onToggleObjects, objectsShown, instructionText, cursorStore, viewStore, snapToGrid, gridSpacing, isWarning }: StatusBarProps) {
  return (
    <footer
      style={{
        display: 'flex',
        alignItems: 'center',
        // In a narrow window the readouts move to a second line.
        flexWrap: 'wrap',
        gap: 14,
        padding: '0.45rem 1rem',
        borderTop: `1px solid ${theme.border}`,
        background: theme.bgPanel,
        fontSize: 12,
        color: theme.text2,
        flexShrink: 0,
      }}
    >
      <button
        type="button"
        onClick={onToggleObjects}
        aria-pressed={objectsShown}
        title="List everything on the canvas, to select, find or unlock it"
        style={{
          flexShrink: 0,
          padding: '5px 12px',
          fontSize: 13,
          fontWeight: 600,
          fontFamily: 'system-ui, sans-serif',
          border: `1px solid ${objectsShown ? theme.accent : theme.borderStrong}`,
          borderRadius: 6,
          background: theme.bgPanel2,
          color: objectsShown ? theme.accentStrong : theme.text1,
          cursor: 'pointer',
        }}
      >
        ☰ Objects
      </button>
      <button
        type="button"
        onClick={onPlayPauseClick}
        style={{
          flexShrink: 0,
          padding: '5px 14px',
          fontSize: 13,
          fontWeight: 600,
          fontFamily: 'system-ui, sans-serif',
          border: '1px solid ' + (isRunning ? '#d8555a' : '#2f8f57'),
          borderRadius: 6,
          background: isRunning ? theme.danger : theme.success,
          color: '#fff',
          cursor: 'pointer',
        }}
      >
        {isRunning ? '⏸ Hold' : '▶ Run'}
      </button>
      <button
        type="button"
        onClick={onResetClick}
        title="Reset the simulation to Day 1 (asks first)"
        style={{
          flexShrink: 0,
          padding: '5px 12px',
          fontSize: 13,
          fontWeight: 600,
          fontFamily: 'system-ui, sans-serif',
          border: `1px solid ${theme.borderStrong}`,
          borderRadius: 6,
          background: theme.bgPanel2,
          color: theme.text1,
          cursor: 'pointer',
        }}
      >
        ↺ Reset
      </button>

      <span
        style={{
          color: isWarning ? theme.danger : theme.text2,
          fontWeight: isWarning ? 600 : 400,
          flex: '1 1 240px',
          minWidth: 0,
          whiteSpace: 'normal',
          overflowWrap: 'anywhere',
        }}
      >
        {instructionText}
      </span>

      <CursorReadout store={viewStore} />
      <CursorReadout store={cursorStore} />

      <span style={{ flexShrink: 0, color: theme.text3 }}>
        Grid {gridSpacing} · Snap {snapToGrid ? 'ON' : 'OFF'} (F8)
      </span>
    </footer>
  );
}

function CursorReadout({ store }: { store: CursorStore | ViewStore }) {
  const text = useSyncExternalStore(store.subscribe, store.getText);
  return <span style={{ flexShrink: 0, fontVariantNumeric: 'tabular-nums', color: theme.text3 }}>{text}</span>;
}
