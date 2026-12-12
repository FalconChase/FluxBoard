/**
 * Scene layout controls: the section in a Camera Scene's properties, and the
 * per-element fields shown while that scene's layout is being edited.
 */
import { useState, type CSSProperties } from 'react';
import { ACTION_LABEL, CHARACTER_ACTIONS, isCharacterAction, type CharacterAction } from '../core/actions';
import { ANNOTATION_KEY } from '../core/cues';
import type { GraphModel } from '../core/GraphModel';
import { SCALE_LIMITS, isEmptyLayout, type ElementOverride, type SceneLayout } from '../core/sceneLayout';
import type { FloorLayout } from '../floor/floorLayout';
import type { AnnotationLayer } from './annotationLayer';
import type { CameraScene } from './cameraScenes';
import type { Selection } from './selection';
import { theme } from './theme';

const buttonStyle: CSSProperties = {
  flex: 1,
  fontSize: 12,
  padding: '5px 8px',
  borderRadius: 6,
  border: `1px solid ${theme.borderStrong}`,
  background: theme.bgPanel,
  color: theme.text1,
  cursor: 'pointer',
};
const labelStyle: CSSProperties = { display: 'block', fontSize: 11, color: theme.text3, marginBottom: 2 };
const inputStyle: CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  fontSize: 12,
  padding: '4px 6px',
  borderRadius: 6,
  border: `1px solid ${theme.borderStrong}`,
  background: theme.bgPanel,
  color: theme.text1,
};
const hintStyle: CSSProperties = { fontSize: 10, color: theme.text3, lineHeight: 1.4, margin: '4px 0 8px' };
const headingStyle: CSSProperties = { fontSize: 12, fontWeight: 700, marginBottom: 6, color: theme.text1 };
const rowStyle: CSSProperties = { display: 'flex', gap: 6, marginBottom: 6 };

/** Follows outside changes (a drag on the canvas) except while being typed in. */
function Field({ label, value, step = 1, onCommit }: { label: string; value: number; step?: number; onCommit: (n: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label style={{ flex: 1, minWidth: 0 }}>
      <span style={labelStyle}>{label}</span>
      <input
        type="number"
        step={step}
        style={inputStyle}
        value={draft ?? String(Math.round(value * 100) / 100)}
        onChange={(e) => {
          setDraft(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value.trim() !== '' && Number.isFinite(n)) onCommit(n);
        }}
        onBlur={() => setDraft(null)}
      />
    </label>
  );
}

export function SceneLayoutSection({
  scene,
  editing,
  hasPrevious,
  onEdit,
  onDone,
  onCopyPrevious,
  onApplyToBoard,
  onClear,
}: {
  scene: CameraScene;
  editing: boolean;
  hasPrevious: boolean;
  onEdit: () => void;
  onDone: () => void;
  onCopyPrevious: () => void;
  onApplyToBoard: () => void;
  onClear: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const elements = Object.keys(scene.layout?.elements ?? {}).length;
  const paths = Object.keys(scene.layout?.edges ?? {}).length;
  const acting = Object.keys(scene.layout?.actions ?? {}).length;
  const empty = isEmptyLayout(scene.layout);
  return (
    <div style={{ marginBottom: 12, paddingTop: 8, borderTop: `1px solid ${theme.border}` }}>
      <div style={headingStyle}>Layout</div>
      <p style={{ fontSize: 12, color: theme.text2, margin: '0 0 6px' }}>
        {empty ? 'Resting board.' : `${elements} element${elements === 1 ? '' : 's'}, ${paths} path${paths === 1 ? '' : 's'} changed${acting > 0 ? `, ${acting} acting` : ''}.`}
      </p>
      <div style={rowStyle}>
        <button type="button" style={buttonStyle} onClick={editing ? onDone : onEdit}>
          {editing ? 'Done editing' : 'Edit layout'}
        </button>
        {hasPrevious && (
          <button type="button" style={buttonStyle} onClick={onCopyPrevious} title="Start from the previous scene's layout">
            Copy previous
          </button>
        )}
      </div>
      {!empty && (
        <div style={rowStyle}>
          <button
            type="button"
            style={buttonStyle}
            onClick={() => {
              if (confirming) onApplyToBoard();
              setConfirming(!confirming);
            }}
            onBlur={() => setConfirming(false)}
          >
            {confirming ? 'Click again to apply' : 'Apply to board'}
          </button>
          <button type="button" style={{ ...buttonStyle, color: theme.danger }} onClick={onClear}>
            Clear layout
          </button>
        </div>
      )}
      <p style={hintStyle}>
        While editing, drag items to place them for this scene only. The board morphs into the layout over this scene's transition.
        “Apply to board” makes its positions and bends the resting ones.
      </p>
    </div>
  );
}

export function SceneElementFields({
  selection,
  layout,
  graph,
  floorLayout,
  annotationLayer,
  onElement,
  onEdgeBow,
  onResetElement,
  onResetEdge,
  canAct,
  onAction,
}: {
  selection: Selection;
  layout: SceneLayout | undefined;
  graph: GraphModel;
  floorLayout: FloorLayout;
  annotationLayer: AnnotationLayer;
  onElement: (key: string, patch: ElementOverride) => void;
  onEdgeBow: (edgeId: string, bow: number) => void;
  onResetElement: (key: string) => void;
  onResetEdge: (edgeId: string) => void;
  /** Whether this element wears a jointed figure. */
  canAct: (key: string) => boolean;
  onAction: (key: string, action: CharacterAction | undefined) => void;
}) {
  if (selection.type === 'edge') {
    // Both lanes of a two-lane route bend as one.
    const id = graph.getEdge(selection.id)?.laneOf ?? selection.id;
    if ((floorLayout.getEdgeInteriorPoints(id)?.length ?? 0) > 0 || floorLayout.getEdgeRouteKind(id) === 'pcb') {
      return <p style={hintStyle}>This path follows its ends in a scene; its bend can't be changed per scene.</p>;
    }
    const override = layout?.edges?.[id]?.bow;
    return (
      <Box>
        <div style={rowStyle}>
          <Field label="Bend (0 = straight)" step={0.05} value={override ?? floorLayout.getEffectiveBow(id)} onCommit={(n) => onEdgeBow(id, n)} />
        </div>
        {override !== undefined && <Reset onClick={() => onResetEdge(id)} />}
      </Box>
    );
  }

  let key: string;
  let rest: { x: number; y: number } | undefined;
  let onScreen = false;
  if (selection.type === 'node') {
    if (graph.getNode(selection.id)?.kind === 'station') return <p style={hintStyle}>Chambers can't be moved by a scene layout.</p>;
    key = selection.id;
    rest = floorLayout.getNodePosition(selection.id);
  } else if (selection.type === 'annotation') {
    const a = annotationLayer.get(selection.id);
    if (!a || a.backdrop || a.walkway || a.office) return <p style={hintStyle}>Backdrops, walkways and offices can't be moved by a scene layout.</p>;
    key = `${ANNOTATION_KEY}${a.id}`;
    rest = a.position;
    onScreen = a.anchorMode === 'screen';
  } else {
    return <p style={hintStyle}>Drag to move the selection in this scene. Select one item to change its size, turn or opacity.</p>;
  }
  if (!rest) return null;
  const o = layout?.elements?.[key];
  // A caption fixed to the screen is placed as a share of the frame.
  const unit = onScreen ? 100 : 1;
  return (
    <Box>
      <div style={rowStyle}>
        <Field label={onScreen ? 'X (%)' : 'X'} value={(o?.x ?? rest.x) * unit} onCommit={(n) => onElement(key, { x: n / unit })} />
        <Field label={onScreen ? 'Y (%)' : 'Y'} value={(o?.y ?? rest.y) * unit} onCommit={(n) => onElement(key, { y: n / unit })} />
      </div>
      <div style={rowStyle}>
        <Field label="Scale (%)" step={5} value={(o?.scale ?? 1) * 100} onCommit={(n) => onElement(key, { scale: Math.min(SCALE_LIMITS.max, Math.max(SCALE_LIMITS.min, n / 100)) })} />
        <Field label="Turn (°)" step={5} value={o?.rotation ?? 0} onCommit={(n) => onElement(key, { rotation: n })} />
        <Field label="Opacity (%)" step={10} value={(o?.opacity ?? 1) * 100} onCommit={(n) => onElement(key, { opacity: Math.min(1, Math.max(0, n / 100)) })} />
      </div>
      {canAct(key) && (
        <label style={{ display: 'block', marginBottom: 6 }}>
          <span style={labelStyle}>Action</span>
          <select aria-label="Scene action" style={inputStyle} value={layout?.actions?.[key] ?? ''} onChange={(e) => onAction(key, isCharacterAction(e.target.value) ? e.target.value : undefined)}>
            <option value="">Its own default</option>
            {CHARACTER_ACTIONS.map((a) => (
              <option key={a} value={a}>
                {ACTION_LABEL[a]}
              </option>
            ))}
          </select>
        </label>
      )}
      {o && <Reset onClick={() => onResetElement(key)} />}
    </Box>
  );
}

function Box({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 12, paddingBottom: 8, borderBottom: `1px solid ${theme.border}` }}>
      <div style={headingStyle}>In this scene</div>
      {children}
    </div>
  );
}

function Reset({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" style={{ ...buttonStyle, width: '100%' }} onClick={onClick}>
      Reset to resting
    </button>
  );
}
