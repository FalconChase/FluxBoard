import type { CSSProperties } from 'react';
import { DEFAULT_MOTION, MOTION_LIMITS, MOTION_MODES, type MotionMode, type MotionSettings } from '../core/motion';
import { hintStyle } from './MarketFields';
import { theme } from './theme';

const labelStyle: CSSProperties = { fontSize: 11, fontWeight: 600, color: theme.text2, display: 'block', marginBottom: 3 };
const inputStyle: CSSProperties = {
  width: '100%',
  fontSize: 13,
  padding: '5px 7px',
  borderRadius: 5,
  border: `1px solid ${theme.borderStrong}`,
  background: theme.bgPanel2,
  color: theme.text1,
  boxSizing: 'border-box',
};
const blockStyle: CSSProperties = { display: 'block', marginBottom: 8 };

function Slider({ label, value, min, max, step, onChange }: { label: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void }) {
  return (
    <label style={blockStyle}>
      <span style={labelStyle}>{label}</span>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} style={{ width: '100%' }} />
    </label>
  );
}

function NumberInput({ label, value, step, min, onChange }: { label: string; value: number; step: number; min: number; onChange: (value: number) => void }) {
  return (
    <label style={{ flex: 1, minWidth: 0 }}>
      <span style={labelStyle}>{label}</span>
      <input type="number" aria-label={label} min={min} step={step} defaultValue={value} onChange={(e) => e.target.value !== '' && Number(e.target.value) >= min && onChange(Number(e.target.value))} style={inputStyle} />
    </label>
  );
}

/** Living motion of one node or media frame. */
export function MotionFields({ value, onChange }: { value: MotionSettings | undefined; onChange: (value: MotionSettings | undefined) => void }) {
  const m = { ...DEFAULT_MOTION, ...value };
  const set = (patch: Partial<MotionSettings>): void => onChange({ ...m, ...patch });
  return (
    <>
      <label style={blockStyle}>
        <span style={labelStyle}>Motion</span>
        <select aria-label="Motion" value={m.mode} style={inputStyle} onChange={(e) => (e.target.value === 'none' ? onChange(undefined) : set({ mode: e.target.value as MotionMode }))}>
          {MOTION_MODES.map((mode) => (
            <option key={mode.id} value={mode.id}>
              {mode.label}
            </option>
          ))}
        </select>
      </label>
      {m.mode !== 'none' && (
        <>
          <Slider label={`Strength ${Math.round(m.intensity * 100)}%`} value={m.intensity} min={0.1} max={1} step={0.05} onChange={(intensity) => set({ intensity })} />
          {m.mode === 'beat' ? (
            <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
              <NumberInput label="Beats per minute" value={m.bpm} step={1} min={MOTION_LIMITS.bpm.min} onChange={(bpm) => set({ bpm })} />
              <NumberInput label="First beat (s)" value={m.offsetSec} step={0.05} min={0} onChange={(offsetSec) => set({ offsetSec })} />
            </div>
          ) : (
            <Slider label={`Speed ${m.speed}×`} value={m.speed} min={MOTION_LIMITS.speed.min} max={MOTION_LIMITS.speed.max} step={0.25} onChange={(speed) => set({ speed })} />
          )}
          <div style={hintStyle}>Moves while the Timeline plays or is scrubbed, and in exported video.</div>
        </>
      )}
    </>
  );
}
