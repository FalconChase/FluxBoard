import { useRef, useState, type CSSProperties } from 'react';
import type { GraphModel } from '../core/GraphModel';
import { MOODS, MOOD_LABEL, isReactiveKind, moodSubject, type Mood, type MoodSetting } from '../core/nodes/mood';
import type { NodeId } from '../core/types';
import { nodeKindLabel } from '../skin/nodeSkin';
import { BUILTIN_CHARACTERS } from '../skin/characters';
import type { CustomIconLibrary } from '../skin/customIconLibrary';
import { NODE_CHARACTER_DEFAULT_SIZE, moodPicture, type ReactiveSettings } from '../skin/reactiveCharacter';
import { PERSON_STYLES, characterShape, presetRole } from '../skin/people';
import { currentCharacterId } from '../skin/legacyAssets';
import { FigureLookFields } from './FigureLookFields';
import { ACTION_LABEL, CHARACTER_ACTIONS, isCharacterAction } from '../core/actions';
import { imageStates } from '../skin/reactiveSvg';
import type { SkinConfig } from '../skin/SkinConfig';
import { theme } from './theme';

/** Properties for reactive characters, on a node or free on the board. */

export type ImportPicture = (name: string, dataUrl: string) => string;

function ImportButton({ label, title, onImport, onDone }: { label: string; title: string; onImport: ImportPicture; onDone: (id: string) => void }) {
  const input = useRef<HTMLInputElement | null>(null);
  return (
    <>
      <button type="button" style={buttonStyle} title={title} onClick={() => input.current?.click()}>
        {label}
      </button>
      <input
        ref={input}
        type="file"
        accept=".svg,image/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') onDone(onImport(file.name.replace(/\.[^./\\]+$/, '') || file.name, reader.result));
          };
          reader.readAsDataURL(file);
        }}
      />
    </>
  );
}

function PictureOptions({ library }: { library: CustomIconLibrary }) {
  const own = library.getAll();
  return (
    <>
      <optgroup label="Built-in">
        {BUILTIN_CHARACTERS.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </optgroup>
      {own.length > 0 && (
        <optgroup label="Imported">
          {own.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {imageStates(c.dataUrl).length > 0 ? ' (multi-state)' : ''}
            </option>
          ))}
        </optgroup>
      )}
    </>
  );
}

/** Mood, what it follows, the four pictures and motion. */
export function ReactiveFields({
  character,
  settings,
  host,
  graph,
  library,
  onImport,
  onChange,
}: {
  character: string;
  settings: ReactiveSettings;
  /** The node it sits on; undefined for one free on the board. */
  host: NodeId | undefined;
  graph: GraphModel;
  library: CustomIconLibrary;
  onImport: ImportPicture;
  onChange: (patch: Partial<ReactiveSettings>) => void;
}) {
  const mood = settings.mood ?? 'auto';
  const slots = settings.slots ?? {};
  const watched = settings.follow && graph.getNode(settings.follow) ? settings.follow : host;
  const subject =
    watched === undefined
      ? undefined
      : moodSubject(watched, {
          getNode: (id) => graph.getNode(id),
          getState: () => undefined,
          getInputEdges: (id) => graph.inputEdges(id),
          getOutputEdges: (id) => graph.outputEdges(id),
        });
  const subjectKind = subject === undefined ? undefined : graph.getNode(subject)?.kind;
  const choices = graph.getAllNodes().filter((n) => isReactiveKind(n.kind) && n.id !== host);

  function setSlot(m: Mood, id: string): void {
    const next = { ...slots };
    if (id === '') delete next[m];
    else next[m] = id;
    onChange({ slots: next });
  }

  const figureStyle = PERSON_STYLES.find((v) => characterShape(character)?.startsWith(`${v}-`));
  return (
    <>
      <div style={rowStyle}>
        <label style={labelStyle}>Mood</label>
        <select value={mood} style={inputStyle} onChange={(e) => onChange({ mood: e.target.value as MoodSetting })}>
          <option value="auto">Auto (react to the money)</option>
          {MOODS.map((m) => (
            <option key={m} value={m}>
              {MOOD_LABEL[m]}
            </option>
          ))}
        </select>
      </div>
      <div style={rowStyle}>
        <label style={labelStyle}>Reacts to</label>
        <select value={settings.follow ?? ''} style={inputStyle} onChange={(e) => onChange({ follow: e.target.value || undefined })}>
          <option value="">{host === undefined ? 'Nothing (set by hand)' : 'This node, or one wired to it'}</option>
          {choices.map((n) => (
            <option key={n.id} value={n.id}>
              {nodeKindLabel(n.kind)} · {typeof n.config.title === 'string' && n.config.title ? n.config.title : n.id}
            </option>
          ))}
        </select>
        <div style={{ ...hintStyle, color: subject ? theme.success : theme.text3 }}>
          {mood !== 'auto'
            ? 'Mood is set by hand.'
            : subject
              ? `✓ Auto reads ${subject} (${nodeKindLabel(subjectKind!)}).`
              : 'Nothing with money to read: stays Neutral unless a Command says otherwise.'}
        </div>
      </div>
      {(subjectKind === 'account' || subjectKind === 'yield') && (
        <div style={rowStyle}>
          <label style={labelStyle}>Happy once balance reaches</label>
          <input
            type="number"
            min={0}
            value={settings.goal ?? ''}
            placeholder="(no goal)"
            style={inputStyle}
            onChange={(e) => {
              const n = Number(e.target.value);
              onChange({ goal: e.target.value !== '' && n > 0 ? n : undefined });
            }}
          />
        </div>
      )}
      {figureStyle && figureStyle !== 'line' && <FigureLookFields style={figureStyle} defaultRole={presetRole(character)} look={settings.look} onChange={(look) => onChange({ look })} />}
      {characterShape(character) && (
        <>
          <div style={rowStyle}>
            <label style={labelStyle}>Action</label>
            <select aria-label="Default action" value={settings.action ?? ''} style={inputStyle} onChange={(e) => onChange({ action: isCharacterAction(e.target.value) ? e.target.value : undefined })}>
              <option value="">From its mood and pose</option>
              {CHARACTER_ACTIONS.map((a) => (
                <option key={a} value={a}>
                  {ACTION_LABEL[a]}
                </option>
              ))}
            </select>
            <div style={{ ...hintStyle, color: theme.text3 }}>Timeline cues and Camera Scenes can override this.</div>
          </div>
          <div style={rowStyle}>
            <label style={labelStyle}>Facing</label>
            <select aria-label="Facing" value={settings.facing ?? 'right'} style={inputStyle} onChange={(e) => onChange({ facing: e.target.value === 'left' ? 'left' : undefined })}>
              <option value="right">Right</option>
              <option value="left">Left</option>
            </select>
          </div>
        </>
      )}
      <div style={rowStyle}>
        <label style={{ ...labelStyle, display: 'flex', alignItems: 'center', gap: 6 }}>
          <input type="checkbox" checked={settings.motion !== false} onChange={(e) => onChange({ motion: e.target.checked })} />
          Motion (breathe, bounce, tremble, slump)
        </label>
      </div>
      <div style={rowStyle}>
        <label style={labelStyle}>Picture per mood</label>
        {MOODS.map((m) => {
          const url = moodPicture(library, character, slots, m);
          return (
            <div key={m} style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 5 }}>
              <div style={thumbStyle}>{url && <img src={url} alt={m} style={{ width: 30, height: 30, objectFit: 'contain' }} />}</div>
              <select value={currentCharacterId(slots[m] ?? '')} style={{ ...inputStyle, flex: 1, minWidth: 0 }} title={`Picture shown when ${MOOD_LABEL[m]}`} onChange={(e) => setSlot(m, e.target.value)}>
                <option value="">{MOOD_LABEL[m]}: from main</option>
                <PictureOptions library={library} />
              </select>
              <ImportButton label="…" title={`Import a file for ${MOOD_LABEL[m]}`} onImport={onImport} onDone={(id) => setSlot(m, id)} />
            </div>
          );
        })}
      </div>
    </>
  );
}

export function NodeCharacterFields({
  nodeId,
  graph,
  skinConfig,
  library,
  onImport,
}: {
  nodeId: NodeId;
  graph: GraphModel;
  skinConfig: SkinConfig;
  library: CustomIconLibrary;
  onImport: ImportPicture;
}) {
  const [, setRevision] = useState(0);
  const current = skinConfig.getNodeCharacter(nodeId);
  const redraw = (): void => setRevision((n) => n + 1);

  function choose(id: string): void {
    if (id === '') skinConfig.removeNodeCharacter(nodeId);
    else skinConfig.setNodeCharacter(nodeId, { character: id });
    redraw();
  }
  function patch(fields: Parameters<SkinConfig['setNodeCharacter']>[1]): void {
    skinConfig.setNodeCharacter(nodeId, fields);
    redraw();
  }

  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
        <select value={currentCharacterId(current?.character ?? '')} style={{ ...inputStyle, flex: 1, minWidth: 0 }} onChange={(e) => choose(e.target.value)}>
          <option value="">None</option>
          <PictureOptions library={library} />
        </select>
        <ImportButton label="Import…" title="Import your own SVG or image and use it here" onImport={onImport} onDone={choose} />
      </div>
      {current && (
        <>
          <ReactiveFields character={current.character} settings={current} host={nodeId} graph={graph} library={library} onImport={onImport} onChange={patch} />
          <div style={rowStyle}>
            <label style={labelStyle}>Size</label>
            <input
              type="number"
              min={10}
              max={400}
              value={current.size ?? NODE_CHARACTER_DEFAULT_SIZE}
              style={inputStyle}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isFinite(n) && n > 0) patch({ size: n });
              }}
            />
          </div>
          <div style={rowStyle}>
            <label style={{ ...labelStyle, display: 'flex', alignItems: 'center', gap: 6 }}>
              <input type="checkbox" checked={current.badge !== false} onChange={(e) => patch({ badge: e.target.checked })} />
              Badge circle tinted by mood
            </label>
          </div>
          {current.badge !== false && characterShape(current.character) && (
            <div style={rowStyle}>
              <label style={{ ...labelStyle, display: 'flex', alignItems: 'center', gap: 6 }}>
                <input type="checkbox" checked={current.fullBody === true} onChange={(e) => patch({ fullBody: e.target.checked || undefined })} />
                Full body (walk, run, jump and dance show it anyway)
              </label>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const rowStyle: CSSProperties = { marginBottom: 8 };
const labelStyle: CSSProperties = { display: 'block', fontSize: 11, color: theme.text3, marginBottom: 3 };
const hintStyle: CSSProperties = { fontSize: 11, lineHeight: 1.5, marginTop: 3 };
const inputStyle: CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '5px 6px',
  fontSize: 12,
  border: `1px solid ${theme.borderStrong}`,
  borderRadius: 5,
  background: theme.bgPanel,
  color: theme.text1,
};
const buttonStyle: CSSProperties = { ...inputStyle, width: 'auto', cursor: 'pointer', flexShrink: 0 };
const thumbStyle: CSSProperties = {
  width: 34,
  height: 34,
  flexShrink: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: '#ffffff',
  border: `1px solid ${theme.border}`,
  borderRadius: 5,
};
