import { actionsFor, cueGroup, isCueAction, isOneShot } from '../core/cues';
import { Num, Row, buttonStyle, hintStyle, inputStyle } from './MarketFields';
import { theme } from './theme';
import type { CueTarget, TimelineCue } from './timelineCues';

/** Properties for one Timeline cue. */
export function CueFields({
  cue,
  targets,
  onChange,
  onDelete,
  onJump,
  onClose,
}: {
  cue: TimelineCue;
  targets: readonly CueTarget[];
  onChange: (patch: Partial<TimelineCue>) => void;
  onDelete: () => void;
  onJump: () => void;
  onClose: () => void;
}) {
  const target = targets.find((t) => t.key === cue.target);
  const actions = target ? actionsFor(target.kinds) : [];
  const headings = [...new Set(actions.map((a) => a.heading))];

  function chooseTarget(key: string): void {
    const next = targets.find((t) => t.key === key);
    if (!next) return;
    const allowed = actionsFor(next.kinds);
    const action = allowed.some((a) => a.id === cue.action) ? cue.action : allowed[0]!.id;
    onChange({ target: key, action, value: action === 'do:rate' ? next.rate : action === 'do:level' ? next.level : undefined });
  }

  return (
    <div>
      <div style={{ fontSize: 13, fontWeight: 700, color: theme.text1, marginBottom: 10 }}>◆ Timeline cue</div>
      <Num label="Timestamp (s)" value={cue.atSec} min={0} max={36000} onCommit={(atSec) => onChange({ atSec })} />
      <Row label="Target object">
        <select aria-label="Target object" value={target ? cue.target : ''} style={inputStyle} onChange={(e) => chooseTarget(e.target.value)}>
          {!target && <option value="">Missing — pick another</option>}
          {targets.map((t) => (
            <option key={t.key} value={t.key}>
              {t.name}
            </option>
          ))}
        </select>
      </Row>
      <Row label="Action / setting change">
        <select aria-label="Action" value={cue.action} disabled={!target} style={inputStyle} onChange={(e) => isCueAction(e.target.value) && onChange({ action: e.target.value, value: e.target.value === 'do:rate' ? (cue.value ?? target?.rate) : e.target.value === 'do:level' ? (cue.value ?? target?.level) : undefined })}>
          {headings.map((heading) => (
            <optgroup key={heading} label={heading}>
              {actions
                .filter((a) => a.heading === heading)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </Row>
      {cue.action === 'do:rate' && <Num label="New rate (quote units for 1 base)" value={cue.value ?? target?.rate ?? 1} min={0.000001} max={1e9} onCommit={(value) => onChange({ value })} />}
      {cue.action === 'do:level' && <Num label="New level (tank units)" value={cue.value ?? target?.level ?? 0} min={0} max={1e9} onCommit={(value) => onChange({ value })} />}
      <p style={hintStyle}>
        {cue.action === 'do:emit' || cue.action === 'do:burst'
          ? 'Sends from this node at this time, even while it is held. An Account pays only what its balance covers.'
          : cue.action === 'do:wipe' || cue.action === 'do:reset'
            ? 'Removes items in flight once, as the playhead crosses it.'
            : isOneShot(cueGroup(cue.action))
          ? 'Fires once as the playhead crosses it.'
          : cueGroup(cue.action) === 'power'
            ? 'Switched off, the node sends nothing; what it owes waits inside it until it is switched on.'
            : cueGroup(cue.action) === 'speed'
              ? 'Changes how fast the whole board runs (packets, Agents and charts together; below 1x is slow motion) until a later cue changes it. Captions, scenes and audio keep real time.'
              : 'Stays until a later cue changes it.'}{' '}
        Your saved settings are not edited: Reset puts them back.
      </p>
      <div style={{ display: 'flex', gap: 6 }}>
        <button type="button" style={buttonStyle} onClick={onJump}>
          Playhead here
        </button>
        <button type="button" style={{ ...buttonStyle, color: theme.danger }} onClick={onDelete}>
          Delete cue
        </button>
        <button type="button" style={buttonStyle} onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  );
}
