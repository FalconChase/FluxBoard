import { DEFAULT_ACTION_MS, isCharacterAction } from '../core/actions';
import { actionsFor, cueGroup, isCueAction, isOneShot } from '../core/cues';
import { Num, Row, buttonStyle, hintStyle, inputStyle } from './MarketFields';
import { theme } from './theme';
import type { CueTarget, TimelineCue } from './timelineCues';
import { DEFAULT_EDGE_DELAY_MS, DEFAULT_HIDE_MS, DEFAULT_NODE_POP_DELAY_MS, DEFAULT_REVEAL_MS, REVEAL_EASINGS, isRevealAction, type RevealEasing } from '../core/reveal';

const EASING_LABELS: Record<RevealEasing, string> = { linear: 'Linear', easeIn: 'Ease in', easeOut: 'Ease out', easeInOut: 'Ease in and out' };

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
      {target?.kinds.includes('actor') && isCharacterAction(cue.action.slice('do:'.length)) && (
        <Num label="Duration (ms)" value={cue.durationMs ?? DEFAULT_ACTION_MS} min={1} max={60000} onCommit={(durationMs) => onChange({ durationMs })} />
      )}
      {isRevealAction(cue.action) && (
        <>
          <Num label="Duration (ms)" value={cue.durationMs ?? (cue.action === 'do:hide' ? DEFAULT_HIDE_MS : DEFAULT_REVEAL_MS)} min={1} max={60000} onCommit={(durationMs) => onChange({ durationMs })} />
          <Row label="Easing">
            <select aria-label="Easing" value={cue.easing ?? (cue.action === 'do:hide' ? 'easeInOut' : 'easeOut')} style={inputStyle} onChange={(e) => onChange({ easing: e.target.value as RevealEasing })}>
              {REVEAL_EASINGS.map((id) => (
                <option key={id} value={id}>
                  {EASING_LABELS[id]}
                </option>
              ))}
            </select>
          </Row>
          {cue.action === 'do:cascade' && (
            <>
              <Num label="Route delay (ms)" value={cue.edgeDelayMs ?? DEFAULT_EDGE_DELAY_MS} min={0} max={60000} onCommit={(edgeDelayMs) => onChange({ edgeDelayMs })} />
              <Num label="Node pop delay (ms)" value={cue.nodePopDelayMs ?? DEFAULT_NODE_POP_DELAY_MS} min={0} max={60000} onCommit={(nodePopDelayMs) => onChange({ nodePopDelayMs })} />
            </>
          )}
          {cue.action !== 'do:hide' && (
            <label style={{ ...hintStyle, display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" checked={cue.glowTip !== false} onChange={(e) => onChange({ glowTip: e.target.checked ? undefined : false })} />
              Glow on the drawing end of a route
            </label>
          )}
          {cue.action === 'do:reveal' && target && !target.hidden && <p style={hintStyle}>This is not marked Initially Hidden, so Reveal only does something after a Hide cue.</p>}
        </>
      )}
      <p style={hintStyle}>
        {isRevealAction(cue.action)
          ? cue.action === 'do:cascade'
            ? 'Draws what is hidden downstream of this node, one step after another. The simulation itself is not affected.'
            : 'Changes only what is drawn; the simulation runs on either way.'
          : isCharacterAction(cue.action.slice('do:'.length))
            ? 'The figure does this for the duration, then goes back to its scene or default action.'
            : cue.action === 'do:emit' || cue.action === 'do:burst'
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
