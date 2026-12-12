import type { CSSProperties } from 'react';
import { HAIRS, OUTFITS, PERSONA_NAMES, ROLES, type FigureLook, type Hair, type Outfit, type Persona, type Role } from '../skin/styles/figureParts';
import { ROLE_HAIR } from '../skin/styles/editorial';
import { wardrobe } from '../skin/styles/studio';
import { theme } from './theme';

const OUTFIT_NAMES: Record<Outfit, string> = { casual: 'Casual: jacket and trousers', commuter: 'Commuter: coat and bag', analyst: 'Analyst: blazer and tablet' };

const ROLE_NAMES: Record<Role, string> = {
  borrower: 'Borrower / Citizen: waistcoat',
  banker: 'Lender / Banker: collar and tie',
  worker: 'Worker / Specialist: belted tunic',
  advisor: 'Advisor / Executive: open jacket',
};
const HAIR_NAMES: Record<Hair, string> = { sidePart: 'Side part', crop: 'Short crop', ponytail: 'Ponytail', bun: 'Bun' };

const PERSONA_LABELS: Record<Persona, string> = {
  investor: 'Investor: blazer, collar and tie',
  analyst: 'Analyst: sweater',
  founder: 'Founder: open overshirt',
  saver: 'Saver: button-down shirt',
};

/** A figure's opt-in colours and clothes. Nothing set hands back undefined,
 * so an untouched figure saves nothing. */
export function FigureLookFields({
  style,
  look,
  onChange,
  showInk = true,
  preset,
}: {
  style: 'picto' | 'architectural' | 'editorial' | 'studio';
  /** What the character was inserted wearing, when its look names none. */
  preset?: FigureLook;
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
  const defaultRole = preset?.role ?? 'borrower';
  const role = look?.role ?? defaultRole;
  const defaultPersona = preset?.persona ?? 'investor';
  const persona = look?.persona ?? defaultPersona;
  const worn = wardrobe({ ...look, persona });
  const studio = style === 'studio';
  const colors = [
    ...(showInk ? [['ink', 'Ink'] as const] : []),
    ...(picto ? [['top', 'Top'] as const, ['bottom', 'Trousers'] as const] : []),
    ...(style === 'editorial' ? [['wash', 'Wash'] as const] : []),
    ...(studio ? [['top', 'Top'] as const, ['bottom', 'Bottom'] as const, ['skin', 'Skin'] as const, ['hairColor', 'Hair colour'] as const] : []),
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
      {style === 'editorial' && (
        <>
          <select aria-label="Preset" value={role} onChange={(e) => set({ role: ROLES.find((r) => r === e.target.value && r !== defaultRole) })} style={selectStyle}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_NAMES[r]}
              </option>
            ))}
          </select>
          <select aria-label="Hair" value={look?.hair ?? ''} onChange={(e) => set({ hair: HAIRS.find((h) => h === e.target.value) })} style={selectStyle}>
            <option value="">Hair: {HAIR_NAMES[ROLE_HAIR[role]].toLowerCase()} (preset)</option>
            {HAIRS.map((h) => (
              <option key={h} value={h}>
                Hair: {HAIR_NAMES[h].toLowerCase()}
              </option>
            ))}
          </select>
        </>
      )}
      {studio && (
        <>
          <select aria-label="Preset" value={persona} onChange={(e) => set({ persona: PERSONA_NAMES.find((p) => p === e.target.value && p !== defaultPersona) })} style={selectStyle}>
            {PERSONA_NAMES.map((p) => (
              <option key={p} value={p}>
                {PERSONA_LABELS[p]}
              </option>
            ))}
          </select>
          <select aria-label="Hair" value={look?.hair ?? ''} onChange={(e) => set({ hair: HAIRS.find((h) => h === e.target.value) })} style={selectStyle}>
            <option value="">Hair: {HAIR_NAMES[wardrobe({ persona }).hair].toLowerCase()} (preset)</option>
            {HAIRS.map((h) => (
              <option key={h} value={h}>
                Hair: {HAIR_NAMES[h].toLowerCase()}
              </option>
            ))}
          </select>
        </>
      )}
      {style === 'architectural' && (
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
          <input type="color" aria-label={`${name} colour`} value={look?.[key] ?? (studio ? (key === 'ink' ? '#14171c' : worn[key as 'top']) : (look?.ink ?? '#1f2937'))} onChange={(e) => set({ [key]: e.target.value })} style={swatchStyle} />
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
