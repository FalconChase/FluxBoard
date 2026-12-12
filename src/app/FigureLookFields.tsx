import type { CSSProperties } from 'react';
import { OUTFITS, type FigureLook, type Outfit } from '../skin/styles/figureParts';
import { theme } from './theme';

const OUTFIT_NAMES: Record<Outfit, string> = { casual: 'Casual: jacket and trousers', commuter: 'Commuter: coat and bag', analyst: 'Analyst: blazer and tablet' };

/** A figure's opt-in colours and clothes. Nothing set hands back undefined,
 * so an untouched figure saves nothing. */
export function FigureLookFields({
  style,
  look,
  onChange,
  showInk = true,
}: {
  style: 'picto' | 'architectural';
  look: FigureLook | undefined;
  onChange: (look: FigureLook | undefined) => void;
  showInk?: boolean;
}) {
  function set(patch: Partial<FigureLook>): void {
    const next = { ...look, ...patch };
    const kept = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined && v !== false)) as FigureLook;
    onChange(Object.keys(kept).length > 0 ? kept : undefined);
  }
  const picto = style === 'picto';
  const colors = [
    ...(showInk ? [['ink', 'Ink'] as const] : []),
    ...(picto ? [['top', 'Top'] as const, ['bottom', 'Trousers'] as const] : []),
  ];
  const checks = picto
    ? ([
        ['hands', 'Hands'],
        ['feet', 'Feet'],
        ['depth', 'Shadow and rim light'],
      ] as const)
    : [];
  return (
    <div style={{ marginBottom: 8 }}>
      {(colors.length > 0 || !picto) && <span style={labelStyle}>{picto ? 'Pictogram look' : 'Figure look'}</span>}
      {!picto && (
        <select
          aria-label="Outfit"
          value={look?.outfit ?? 'casual'}
          onChange={(e) => set({ outfit: OUTFITS.find((o) => o === e.target.value && o !== 'casual') })}
          style={selectStyle}
        >
          {OUTFITS.map((o) => (
            <option key={o} value={o}>
              {OUTFIT_NAMES[o]}
            </option>
          ))}
        </select>
      )}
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
const selectStyle: CSSProperties = { width: '100%', fontSize: 12, padding: '5px 7px', borderRadius: 5, border: `1px solid ${theme.borderStrong}`, background: theme.bgPanel, color: theme.text1, marginBottom: 6 };
const swatchStyle: CSSProperties = { width: 30, height: 22, padding: 0, border: 'none', background: 'none', cursor: 'pointer' };
const autoStyle: CSSProperties = { fontSize: 11, padding: '2px 8px', borderRadius: 5, border: `1px solid ${theme.borderStrong}`, background: theme.bgPanel2, color: theme.text1, cursor: 'pointer' };
