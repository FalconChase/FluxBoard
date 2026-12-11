import { useState, type CSSProperties } from 'react';
import { CAMERA_SCENE_MODES, FOCUS_LIMITS, GLIDE_DEFAULTS, GLIDE_LIMITS, GLIDE_PRESETS, focusSettings, followSettings, glideSettings, sceneMode, type CameraScene, type CameraSceneMode, type FollowSmoothing } from './cameraScenes';
import { Check, Num, hintStyle, inputStyle } from './MarketFields';
import { sectionsModeOf } from '../core/nodes/progressSections';
import { filterObjects, listObjects, type ObjectSources } from './objectList';
import { theme } from './theme';

/** The smart-camera part of a scene's properties. */
export function CameraSceneModeFields({
  scene,
  sources,
  onUpdate,
  onSetGlideEnd,
}: {
  scene: CameraScene;
  sources: ObjectSources;
  onUpdate: (id: string, patch: Partial<CameraScene>) => void;
  onSetGlideEnd: (id: string) => void;
}) {
  const mode = sceneMode(scene);
  const [query, setQuery] = useState('');
  const objects = mode === 'focus' || mode === 'follow' ? listObjects(sources) : [];
  const nodes = objects.filter((o) => o.group === 'nodes');

  function setMode(next: CameraSceneMode): void {
    // Choosing Glide for a scene with no glide of its own starts it subtle.
    onUpdate(scene.id, next === 'glide' && !scene.glide ? { mode: next, glide: { ...GLIDE_DEFAULTS } } : { mode: next });
  }

  const slider = (label: string, value: number, min: number, max: number, show: string, onChange: (v: number) => void) => (
    <div style={{ marginBottom: 10 }}>
      <label style={labelStyle}>
        {label}: {show}
      </label>
      <input type="range" min={min} max={max} step={1} aria-label={label} value={value} style={{ width: '100%' }} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );

  const glide = glideSettings(scene);
  const focus = focusSettings(scene);
  const follow = followSettings(scene);
  const patchGlide = (fields: Partial<typeof glide>) => onUpdate(scene.id, { glide: { ...glide, ...fields } });
  const patchFocus = (fields: Partial<typeof focus>) => onUpdate(scene.id, { focus: { ...focus, ...fields } });
  const patchFollow = (fields: Partial<typeof follow>) => onUpdate(scene.id, { follow: { ...follow, ...fields } });
  const sourceValue = follow.source ? `${follow.source.kind}:${follow.source.id}` : '';

  return (
    <div style={{ marginBottom: 10 }}>
      <label style={labelStyle}>Camera mode</label>
      <select aria-label="Camera mode" value={mode} style={{ ...inputStyle, marginBottom: 8 }} onChange={(e) => setMode(e.target.value as CameraSceneMode)}>
        {CAMERA_SCENE_MODES.map((m) => (
          <option key={m.id} value={m.id}>
            {m.label}
          </option>
        ))}
      </select>

      {mode === 'glide' && (
        <>
          <p style={hintStyle}>Starts on the saved position and drifts for the whole scene, so its length sets the pace.</p>
          <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
            {GLIDE_PRESETS.map((preset) => (
              <button key={preset.id} type="button" style={buttonStyle} onClick={() => onUpdate(scene.id, { glide: { ...preset.glide } })}>
                {preset.label}
              </button>
            ))}
          </div>
          <Num label="Zoom change (%)" value={glide.zoomPct} min={GLIDE_LIMITS.minZoomPct} max={GLIDE_LIMITS.maxZoomPct} onCommit={(zoomPct) => patchGlide({ zoomPct })} />
          <div style={{ display: 'flex', gap: 6 }}>
            <Num label="Drift right (%)" value={glide.panXPct} min={-GLIDE_LIMITS.maxPanPct} max={GLIDE_LIMITS.maxPanPct} onCommit={(panXPct) => patchGlide({ panXPct })} />
            <Num label="Drift down (%)" value={glide.panYPct} min={-GLIDE_LIMITS.maxPanPct} max={GLIDE_LIMITS.maxPanPct} onCommit={(panYPct) => patchGlide({ panYPct })} />
          </div>
          <button type="button" style={buttonStyle} onClick={() => onSetGlideEnd(scene.id)}>
            Use current view as the end
          </button>
          <p style={hintStyle}>Negative zoom pulls out; negative drift goes left or up. Drift is a share of the video frame.</p>
        </>
      )}

      {mode === 'focus' && (
        <>
          <p style={hintStyle}>
            {focus.nodeIds.length === 0 ? 'Tick the nodes or visualizers to frame.' : `Framing ${focus.nodeIds.length} of them, fitted to the video format.`}
          </p>
          <input aria-label="Search nodes" placeholder="Search nodes…" value={query} style={{ ...inputStyle, marginBottom: 4 }} onChange={(e) => setQuery(e.target.value)} />
          <div style={listStyle}>
            {filterObjects(nodes, query).map((node) => {
              const id = node.selection.id;
              const on = focus.nodeIds.includes(id);
              return (
                <label key={id} style={itemStyle}>
                  <input type="checkbox" checked={on} onChange={() => patchFocus({ nodeIds: on ? focus.nodeIds.filter((n) => n !== id) : [...focus.nodeIds, id] })} />
                  <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {node.name} <span style={{ color: theme.text3, fontSize: 10 }}>{id}</span>
                  </span>
                </label>
              );
            })}
          </div>
          {slider('Breathing room', Math.round(focus.padding * 100), 0, 150, `${Math.round(focus.padding * 100)}%`, (v) => patchFocus({ padding: v / 100 }))}
          <Num label="Closest zoom" value={focus.maxZoom} min={FOCUS_LIMITS.minZoom} max={FOCUS_LIMITS.maxZoom} onCommit={(maxZoom) => patchFocus({ maxZoom })} />
          <Check label="Spotlight Dim (dim everything else)" checked={focus.spotlight} onChange={(spotlight) => patchFocus({ spotlight })} />
          {focus.spotlight && slider('Dim strength', Math.round(focus.dim * 100), 10, 90, `${Math.round(focus.dim * 100)}%`, (v) => patchFocus({ dim: v / 100 }))}
        </>
      )}

      {mode === 'follow' && (
        <>
          <label style={labelStyle}>Follow items from</label>
          <select
            aria-label="Follow items from"
            value={sourceValue}
            style={{ ...inputStyle, marginBottom: 8 }}
            onChange={(e) => {
              const [kind, ...rest] = e.target.value.split(':');
              patchFollow({ source: kind === 'node' || kind === 'edge' || kind === 'playhead' ? { kind, id: rest.join(':') } : null });
            }}
          >
            <option value="">Choose a path or node…</option>
            <optgroup label="Paths">
              {objects
                .filter((o) => o.group === 'paths')
                .map((o) => (
                  <option key={o.key} value={`edge:${o.selection.id}`}>
                    {o.name} ({o.selection.id})
                  </option>
                ))}
            </optgroup>
            <optgroup label="A graph's &quot;now&quot; playhead (rides along as it grows)">
              {nodes
                .filter((o) => {
                  const n = sources.graph.getNode(o.selection.id);
                  return n?.kind === 'progress' && sectionsModeOf(n.config);
                })
                .map((o) => (
                  <option key={o.key} value={`playhead:${o.selection.id}`}>
                    {o.name} ({o.selection.id})
                  </option>
                ))}
            </optgroup>
            <optgroup label="Whatever leaves a node">
              {nodes.map((o) => (
                <option key={o.key} value={`node:${o.selection.id}`}>
                  {o.name} ({o.selection.id})
                </option>
              ))}
            </optgroup>
          </select>
          <Num label="Zoom while following" value={Math.round(scene.zoom * 100) / 100} min={0.1} max={8} onCommit={(zoom) => onUpdate(scene.id, { zoom })} />
          <label style={labelStyle}>Camera feel</label>
          <select aria-label="Camera feel" value={follow.smoothing} style={{ ...inputStyle, marginBottom: 8 }} onChange={(e) => patchFollow({ smoothing: e.target.value as FollowSmoothing })}>
            <option value="tight">Tight (stays close)</option>
            <option value="smooth">Smooth</option>
            <option value="loose">Loose (floaty)</option>
          </select>
          <Check label="Ride onward through nodes" checked={follow.rideOn} onChange={(rideOn) => patchFollow({ rideOn })} />
          <p style={hintStyle}>The simulation must be running. When a ride ends, the camera picks up the next item from the start.</p>
        </>
      )}
    </div>
  );
}

const labelStyle: CSSProperties = { fontSize: 11, fontWeight: 600, color: theme.text2, display: 'block', marginBottom: 3 };
const buttonStyle: CSSProperties = { width: '100%', fontSize: 12, fontFamily: 'inherit', padding: '6px 8px', borderRadius: 5, border: `1px solid ${theme.borderStrong}`, background: theme.bgPanel2, color: theme.text1, cursor: 'pointer', marginBottom: 6 };
const listStyle: CSSProperties = { maxHeight: 150, overflowY: 'auto', border: `1px solid ${theme.borderStrong}`, borderRadius: 5, padding: 4, marginBottom: 10 };
const itemStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: theme.text1, padding: '2px 0', cursor: 'pointer' };
