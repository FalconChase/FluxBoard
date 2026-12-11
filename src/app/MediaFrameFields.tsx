import { useState, type CSSProperties, type ReactNode } from 'react';
import { CAPTION_STYLES, FRAME_LIMITS, FRAME_SHAPES, shapeSize } from '../skin/mediaFrameSkin';
import type { AnnotationLayer, CaptionStyle, FrameSettings, FrameShape } from './annotationLayer';
import { buttonStyle, hintStyle } from './MarketFields';
import { MotionFields } from './MotionFields';
import { importFramePicture } from './mediaStore';
import { theme } from './theme';

const headingStyle: CSSProperties = { fontSize: 11, fontWeight: 700, color: theme.text3, textTransform: 'uppercase', letterSpacing: 0.4, margin: '14px 0 8px' };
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
const rowStyle: CSSProperties = { display: 'flex', gap: 8, marginBottom: 8, alignItems: 'flex-end' };
const checkStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: theme.text1, marginBottom: 8 };

function Slot({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label style={{ flex: 1, minWidth: 0 }}>
      <span style={labelStyle}>{label}</span>
      {children}
    </label>
  );
}

function Colour({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <Slot label={label}>
      <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} style={{ ...inputStyle, padding: 2, height: 28 }} />
    </Slot>
  );
}

function Slider({ label, value, min, max, step, onChange }: { label: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void }) {
  return (
    <label style={{ display: 'block', marginBottom: 8 }}>
      <span style={labelStyle}>{label}</span>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} style={{ width: '100%' }} />
    </label>
  );
}

export function MediaFrameFields({ annotationId, annotationLayer }: { annotationId: string; annotationLayer: AnnotationLayer }) {
  const [, setRevision] = useState(0);
  const [problem, setProblem] = useState('');
  const a = annotationLayer.get(annotationId);
  const f = a?.frame;
  if (!a || !f) return null;

  const change = (patch: Parameters<AnnotationLayer['update']>[1]): void => {
    annotationLayer.update(annotationId, patch);
    setRevision((n) => n + 1);
  };
  const set = (patch: Partial<FrameSettings>): void => change({ frame: { ...annotationLayer.get(annotationId)!.frame!, ...patch } });
  const aspect = a.media?.aspect ?? 1;

  function pickShape(shape: FrameShape): void {
    // The longer side stays the same, so switching shape never shrinks it.
    const longest = Math.max(f!.width, f!.height);
    const width = shape === 'book' ? longest / 1.5 : shape === 'cutout' ? longest * Math.min(1, aspect) : longest;
    set({
      shape,
      ...shapeSize(shape, width, aspect),
      fit: shape === 'oval' || shape === 'book' ? 'cover' : 'contain',
      border: shape === 'oval',
      background: shape === 'pill' ? '#ffffff' : '',
      zoom: 1,
      offsetX: 0,
      offsetY: 0,
    });
  }

  async function replacePicture(): Promise<void> {
    setProblem('');
    try {
      const media = await importFramePicture();
      if (!media) return;
      const frame = annotationLayer.get(annotationId)!.frame!;
      change({
        media,
        frame: { ...frame, ...(frame.shape === 'cutout' ? shapeSize('cutout', frame.width, media.aspect) : {}), zoom: 1, offsetX: 0, offsetY: 0 },
      });
    } catch {
      setProblem('Could not open that file — use PNG, JPG, WebP or GIF.');
    }
  }

  return (
    <>
      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 2, color: theme.text1 }}>Media frame</div>
      <p style={{ ...hintStyle, overflowWrap: 'anywhere' }}>{a.media?.name ?? 'No picture'}</p>
      <button type="button" style={{ ...buttonStyle, width: '100%' }} onClick={() => void replacePicture()}>
        Replace picture…
      </button>
      {problem && <p style={{ ...hintStyle, color: theme.danger }}>{problem}</p>}

      <div style={headingStyle}>Shape</div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 8 }}>
        {FRAME_SHAPES.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={f.shape === s.id}
            onClick={() => f.shape !== s.id && pickShape(s.id)}
            style={{ ...buttonStyle, fontWeight: 700, color: f.shape === s.id ? theme.accentStrong : theme.text1, borderColor: f.shape === s.id ? theme.accent : theme.borderStrong }}
          >
            {s.label}
          </button>
        ))}
      </div>
      <div style={rowStyle}>
        {(['width', 'height'] as const).map((side) => (
          <Slot key={side} label={side === 'width' ? 'Width' : 'Height'}>
            <input
              type="number"
              min={FRAME_LIMITS.minSize}
              max={FRAME_LIMITS.maxSize}
              value={Math.round(f[side])}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (n >= FRAME_LIMITS.minSize && n <= FRAME_LIMITS.maxSize) set({ [side]: n });
              }}
              style={inputStyle}
            />
          </Slot>
        ))}
        <Slot label="Turn (°)">
          <input type="number" step={5} value={f.rotation} onChange={(e) => set({ rotation: Number(e.target.value) || 0 })} style={inputStyle} />
        </Slot>
      </div>
      {f.shape === 'cutout' && (
        <>
          <div style={rowStyle}>
            <Slot label="Lift off the board">
              <select value={f.effect} onChange={(e) => set({ effect: e.target.value as FrameSettings['effect'] })} style={inputStyle}>
                <option value="shadow">Drop shadow</option>
                <option value="glow">Rim glow</option>
                <option value="none">Nothing</option>
              </select>
            </Slot>
            {f.effect === 'glow' && <Colour label="Glow colour" value={f.glowColor} onChange={(glowColor) => set({ glowColor })} />}
          </div>
        </>
      )}
      {f.shape === 'pill' && <Slider label="Corner roundness" value={f.roundness} min={0} max={1} step={0.05} onChange={(roundness) => set({ roundness })} />}
      {f.shape !== 'cutout' && (
        <>
          <label style={checkStyle}>
            <input type="checkbox" checked={f.border} onChange={(e) => set({ border: e.target.checked })} />
            Border
          </label>
          <div style={rowStyle}>
            {f.border && <Colour label="Border colour" value={f.borderColor} onChange={(borderColor) => set({ borderColor })} />}
            <Colour label="Background" value={f.background || (f.shape === 'book' ? '#2b3240' : '#ffffff')} onChange={(background) => set({ background })} />
          </div>
        </>
      )}

      <div style={headingStyle}>Picture</div>
      <div style={rowStyle}>
        <Slot label="Fit">
          <select value={f.fit} onChange={(e) => set({ fit: e.target.value as FrameSettings['fit'], offsetX: 0, offsetY: 0 })} style={inputStyle}>
            <option value="cover">Fill the shape</option>
            <option value="contain">Show it all</option>
          </select>
        </Slot>
      </div>
      <Slider label={`Zoom ${Math.round(f.zoom * 100)}%`} value={f.zoom} min={FRAME_LIMITS.minZoom} max={FRAME_LIMITS.maxZoom} step={0.05} onChange={(zoom) => set({ zoom })} />
      <Slider label="Pan left / right" value={f.offsetX} min={-1} max={1} step={0.02} onChange={(offsetX) => set({ offsetX })} />
      <Slider label="Pan up / down" value={f.offsetY} min={-1} max={1} step={0.02} onChange={(offsetY) => set({ offsetY })} />
      <button type="button" style={{ ...buttonStyle, width: '100%' }} onClick={() => set({ zoom: 1, offsetX: 0, offsetY: 0 })}>
        Reset zoom and pan
      </button>
      <p style={hintStyle}>On the canvas, Alt-drag inside the selected frame to move the picture.</p>

      <div style={headingStyle}>Caption</div>
      <div style={{ marginBottom: 8 }}>
        <input
          type="text"
          aria-label="Caption text"
          placeholder="Author, book or company"
          value={a.label ?? ''}
          onChange={(e) => change({ label: e.target.value })}
          style={inputStyle}
        />
      </div>
      <div style={rowStyle}>
        <Slot label="Style">
          <select value={f.captionStyle} onChange={(e) => set({ captionStyle: e.target.value as CaptionStyle })} style={inputStyle}>
            {CAPTION_STYLES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </Slot>
        <Slot label="Size">
          <input type="number" min={6} max={200} value={f.captionSize} onChange={(e) => Number(e.target.value) >= 6 && set({ captionSize: Number(e.target.value) })} style={inputStyle} />
        </Slot>
      </div>
      {f.captionStyle === 'pill' && (
        <div style={rowStyle}>
          <Colour label="Pill colour" value={f.pillColor} onChange={(pillColor) => set({ pillColor })} />
          <Colour label="Text colour" value={f.pillTextColor} onChange={(pillTextColor) => set({ pillTextColor })} />
        </div>
      )}
      {f.captionStyle === 'under' && (
        <>
          <div style={rowStyle}>
            <Colour label="Text colour" value={f.underColor || '#1f2430'} onChange={(underColor) => set({ underColor })} />
          </div>
          {f.underColor && (
            <button type="button" style={{ ...buttonStyle, width: '100%' }} onClick={() => set({ underColor: '' })}>
              Match the canvas again
            </button>
          )}
        </>
      )}

      <div style={headingStyle}>Living motion</div>
      <MotionFields value={f.motion} onChange={(motion) => set({ motion })} />
    </>
  );
}
