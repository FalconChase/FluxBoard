import type { CSSProperties } from 'react';
import type { PictoLook } from '../skin/styles/pictogram';
import { theme } from './theme';

/** A pictogram's opt-in colours and extras. Nothing set hands back undefined,
 * so an untouched figure saves nothing. */
export function PictoLookFields({ look, onChange, showInk = true }: { look: PictoLook | undefined; onChange: (look: PictoLook | undefined) => void; showInk?: boolean }) {
  function set(patch: Partial<PictoLook>): void {
    const next = { ...look, ...patch };
    const kept = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined && v !== false)) as PictoLook;
    onChange(Object.keys(kept).length > 0 ? kept : undefined);
  }
  const colors = [
    ...(showInk ? [['ink', 'Ink'] as const] : []),
    ['top', 'Top'] as const,
    ['bottom', 'Trousers'] as const,
  ];
  const checks = [
    ['hands', 'Hands'],
    ['feet', 'Feet'],
    ['depth', 'Shadow and rim light'],
  ] as const;
  return (
    <div style={{ marginBottom: 8 }}>
      <span style={labelStyle}>Pictogram look</span>
      {colors.map(([key, name]) => (
        <div key={key} style={rowStyle}>
          <input type="color" aria-label={`${name} colour`} value={look?.[key] ?? look?.ink ?? '#1f2937'} onChange={(e) => set({ [key]: e.target.value })} style={swatchStyle} />
          <span style={{ flex: 1 }}>{name}</span>
          {look?.[key] ? (
            <button type="button" style={autoStyle} onClick={() => set({ [key]: undefined })} title="Back to automatic">
              Auto
            </button>
          ) : (
            <span style={{ color: theme.text3 }}>Auto</span>
          )}
        </div>
      ))}
      {checks.map(([key, name]) => (
        <label key={key} style={rowStyle}>
          <input type="checkbox" checked={look?.[key] === true} onChange={(e) => set({ [key]: e.target.checked })} />
          {name}
        </label>
      ))}
    </div>
  );
}

const labelStyle: CSSProperties = { display: 'block', fontSize: 11, color: theme.text3, marginBottom: 3 };
const rowStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: theme.text1, marginBottom: 4 };
const swatchStyle: CSSProperties = { width: 30, height: 22, padding: 0, border: 'none', background: 'none', cursor: 'pointer' };
const autoStyle: CSSProperties = { fontSize: 11, padding: '2px 8px', borderRadius: 5, border: `1px solid ${theme.borderStrong}`, background: theme.bgPanel2, color: theme.text1, cursor: 'pointer' };
