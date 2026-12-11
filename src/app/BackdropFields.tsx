import { useState, type CSSProperties } from 'react';
import { BACKDROP_LIMITS, backdropSettings, clampBackdropWidth, type BackdropSettings } from '../skin/backdrop';
import { svgFromDataUrl } from '../skin/reactiveSvg';
import type { AnnotationLayer } from './annotationLayer';
import { Check, Num, hintStyle, inputStyle } from './MarketFields';
import { theme } from './theme';

/** Properties of a map or illustration used as a backdrop. */
export function BackdropFields({ annotationId, annotationLayer, dataUrl, removable, onRemoved }: { annotationId: string; annotationLayer: AnnotationLayer; dataUrl: string; removable: boolean; onRemoved: () => void }) {
  const [, setRevision] = useState(0);
  const backdrop = annotationLayer.get(annotationId)?.backdrop;
  if (!backdrop) return null;
  const s = backdropSettings(backdrop);
  const isSvg = svgFromDataUrl(dataUrl) !== undefined;

  function patch(fields: Partial<BackdropSettings> | undefined): void {
    const current = annotationLayer.get(annotationId)?.backdrop;
    annotationLayer.update(annotationId, { backdrop: fields ? { ...(current ?? s), ...fields } : undefined });
    setRevision((n) => n + 1);
  }

  const slider = (label: string, value: number, onChange: (v: number) => void) => (
    <div style={{ marginBottom: 10 }}>
      <label style={labelStyle}>
        {label}: {Math.round(value * 100)}%
      </label>
      <input type="range" min={0} max={100} step={1} aria-label={label} value={Math.round(value * 100)} style={{ width: '100%' }} onChange={(e) => onChange(Number(e.target.value) / 100)} />
    </div>
  );

  return (
    <div>
      <button
        type="button"
        aria-pressed={s.locked}
        onClick={() => patch({ locked: !s.locked })}
        style={{ ...lockStyle, borderColor: s.locked ? '#f59e0b' : theme.borderStrong, color: s.locked ? '#f59e0b' : theme.text1 }}
      >
        {s.locked ? '🔒 Locked as Background — click to unlock' : '🔓 Lock as Background'}
      </button>
      <p style={hintStyle}>
        {s.locked
          ? 'Clicks and drags pass through, so you can build on top of it. Double-click bare map to unlock and select it.'
          : 'Drag anywhere inside its frame, resize from any corner square, then lock it. It always draws behind nodes and wires.'}
      </p>
      <Num label="Width" value={s.width} min={BACKDROP_LIMITS.minW} max={BACKDROP_LIMITS.maxW} onCommit={(v) => patch({ width: clampBackdropWidth(v) })} />
      {slider(s.restyle && isSvg ? 'Line Opacity' : 'Opacity', s.lineOpacity, (lineOpacity) => patch({ lineOpacity }))}
      {isSvg && <Check label="Blueprint style (ink lines + tint)" checked={s.restyle} onChange={(restyle) => patch({ restyle })} />}
      {isSvg && s.restyle ? (
        <>
          <div style={{ marginBottom: 10 }}>
            <label style={labelStyle}>Tint / Fill colour</label>
            <input type="color" aria-label="Tint colour" value={s.tint} style={{ ...inputStyle, padding: 2, height: 30 }} onChange={(e) => patch({ tint: e.target.value })} />
          </div>
          {slider('Fill strength', s.fillOpacity, (fillOpacity) => patch({ fillOpacity }))}
        </>
      ) : (
        <p style={hintStyle}>{isSvg ? 'Showing the file’s own colours.' : 'Tint and line styling need an .svg file.'}</p>
      )}
      {removable && (
        <button
          type="button"
          style={plainStyle}
          onClick={() => {
            patch(undefined);
            onRemoved();
          }}
        >
          Back to an ordinary icon
        </button>
      )}
    </div>
  );
}

const labelStyle: CSSProperties = { fontSize: 11, fontWeight: 600, color: theme.text2, display: 'block', marginBottom: 3 };
const lockStyle: CSSProperties = { width: '100%', fontSize: 12, fontWeight: 700, fontFamily: 'inherit', padding: '8px', borderRadius: 5, border: '1px solid', background: theme.bgPanel2, cursor: 'pointer', marginBottom: 8 };
const plainStyle: CSSProperties = { width: '100%', fontSize: 12, fontFamily: 'inherit', padding: '6px 8px', borderRadius: 5, border: `1px solid ${theme.borderStrong}`, background: theme.bgPanel2, color: theme.text1, cursor: 'pointer', marginBottom: 10 };
