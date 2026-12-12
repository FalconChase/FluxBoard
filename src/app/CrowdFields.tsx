import { FigureLookFields } from './FigureLookFields';
import { PERSON_STYLES } from '../skin/people';
import { useState, type CSSProperties } from 'react';
import { MAX_DESKS, MAX_PEOPLE, SURFACES, connection, type Office, type OfficeSettings, type WalkwaySettings } from '../skin/crowd';
import type { GraphModel } from '../core/GraphModel';
import type { AnnotationLayer } from './annotationLayer';
import { theme } from './theme';

/** Properties for the scenery people: a walkway or an office. */

export const officesOn = (layer: AnnotationLayer): Office[] => layer.getAll().flatMap((a) => (a.office ? [{ ...a.office, id: a.id, position: a.position }] : []));

function Slider({ label, value, min, max, step = 1, unit = '', onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void }) {
  return (
    <label style={rowStyle}>
      <span style={labelStyle}>
        {label}: {value}
        {unit}
      </span>
      <input type="range" min={min} max={max} step={step} value={value} style={{ width: '100%' }} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label style={{ ...rowStyle, display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, color: theme.text1 }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

function WalkwayFields({ id, layer, onChange }: { id: string; layer: AnnotationLayer; onChange: () => void }) {
  const a = layer.get(id)!;
  const w = a.walkway!;
  const set = (patch: Partial<WalkwaySettings>): void => {
    layer.update(id, { walkway: { ...layer.get(id)!.walkway!, ...patch } });
    onChange();
  };
  const office = connection({ ...w, id, position: a.position }, officesOn(layer))?.office;
  return (
    <>
      <div style={titleStyle}>Path</div>
      <p style={noteStyle}>
        {office
          ? `Leads to "${office.title ?? 'Office'}": people come in from the other end, work at a desk and leave.`
          : 'People walk from the start to the arrow. Drag an end into an office to send them to work there.'}
      </p>
      <p style={noteStyle}>Drag the round handles to move the ends, or a small one to add a bend.</p>
      <p style={noteStyle}>To handle money, put one end on a chamber node and the other in an office or on another chamber node.</p>
      <label style={rowStyle}>
        <span style={labelStyle}>Surface</span>
        <select value={w.surface ?? 'standard'} style={inputStyle} onChange={(e) => set({ surface: SURFACES.find((s) => s.value === e.target.value)?.value })}>
          {SURFACES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      <Slider label="People" value={w.people} min={0} max={MAX_PEOPLE} onChange={(people) => set({ people })} />
      <label style={rowStyle}>
        <span style={labelStyle}>Look</span>
        <select value={w.style} style={inputStyle} onChange={(e) => set({ style: PERSON_STYLES.find((v) => v === e.target.value) ?? 'picto' })}>
          <option value="picto">Pictogram</option>
          <option value="line">Line figure</option>
          <option value="architectural">Architectural</option>
          <option value="editorial">Editorial Ink</option>
          <option value="studio">Graphic Studio</option>
        </select>
      </label>
      {w.style !== 'line' && <FigureLookFields style={w.style} look={w.look} onChange={(look) => set({ look })} />}
      <Slider label="Height" value={w.height} min={24} max={160} step={4} onChange={(height) => set({ height })} />
      <Slider label="Pace" value={w.pace} min={0.4} max={2.5} step={0.1} unit="x" onChange={(pace) => set({ pace })} />
      {!office && <Check label="Walk there and back" checked={!!w.bothWays} onChange={(bothWays) => set({ bothWays })} />}
      <Check label="Show the line in video" checked={!!w.showInVideo} onChange={(showInVideo) => set({ showInVideo })} />
      {w.points.length > 2 && (
        <button type="button" style={buttonStyle} onClick={() => set({ points: [w.points[0]!, w.points.at(-1)!] })}>
          Straighten
        </button>
      )}
    </>
  );
}

function OfficeRoomFields({ id, layer, onChange }: { id: string; layer: AnnotationLayer; onChange: () => void }) {
  const o = layer.get(id)!.office!;
  const set = (patch: Partial<OfficeSettings>): void => {
    layer.update(id, { office: { ...layer.get(id)!.office!, ...patch } });
    onChange();
  };
  return (
    <>
      <div style={titleStyle}>Office</div>
      <p style={noteStyle}>Decoration only: drag a path&rsquo;s end into this room.</p>
      <label style={rowStyle}>
        <span style={labelStyle}>Name on the room</span>
        <input type="text" value={o.title ?? ''} style={inputStyle} onChange={(e) => set({ title: e.target.value })} />
      </label>
      <Slider label="Desks" value={o.desks} min={1} max={MAX_DESKS} onChange={(desks) => set({ desks })} />
      <Slider label="Time at a desk" value={o.workSec} min={3} max={60} unit=" s" onChange={(workSec) => set({ workSec })} />
      <Slider label="Size" value={o.height} min={24} max={160} step={4} onChange={(height) => set({ height })} />
    </>
  );
}

export function CrowdFields({ annotationId, annotationLayer, graph }: { annotationId: string; annotationLayer: AnnotationLayer; graph: GraphModel }) {
  const [, setRevision] = useState(0);
  const a = annotationLayer.get(annotationId);
  const onChange = (): void => setRevision((n) => n + 1);
  if (a?.walkway) return <WalkwayFields id={annotationId} layer={annotationLayer} onChange={onChange} />;
  if (a?.office) return <OfficeRoomFields id={annotationId} layer={annotationLayer} onChange={onChange} />;
  return null;
}

const titleStyle: CSSProperties = { fontSize: 13, fontWeight: 700, color: theme.text1, marginBottom: 2 };
const noteStyle: CSSProperties = { fontSize: 12, color: theme.text3, lineHeight: 1.5 };
const rowStyle: CSSProperties = { display: 'block', marginBottom: 10 };
const labelStyle: CSSProperties = { display: 'block', fontSize: 11, fontWeight: 600, color: theme.text2, marginBottom: 3 };
const inputStyle: CSSProperties = { width: '100%', fontSize: 13, padding: '5px 7px', borderRadius: 5, border: `1px solid ${theme.borderStrong}`, background: theme.bgPanel2, color: theme.text1, boxSizing: 'border-box' };
const buttonStyle: CSSProperties = { fontSize: 11, padding: '5px 8px', borderRadius: 5, border: `1px solid ${theme.borderStrong}`, background: theme.bgPanel2, color: theme.text1, cursor: 'pointer', marginBottom: 10 };
