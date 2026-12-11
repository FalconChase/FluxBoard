import type { GraphModel } from '../core/GraphModel';
import { CURRENCIES, currencySymbol } from '../core/money';
import { fxOutputSides, fxSettings } from '../core/nodes/fx';
import type { NodeDef } from '../core/types';
import { CARD_LIMITS } from '../skin/marketSkin';
import { numberStyleOf } from '../skin/numberAnimator';
import { nodeKindLabel } from '../skin/nodeSkin';
import { Num, NumberStyleFields, Row, hintStyle, inputStyle } from './MarketFields';

/** Properties for a Currency Exchange. */
export function FxFields({ node, graph, onChange }: { node: NodeDef; graph: GraphModel; onChange: (fields: Record<string, unknown>) => void }) {
  const s = fxSettings(node.config);
  const base = currencySymbol(s.base).trim();
  const quote = currencySymbol(s.quote).trim();
  const outputs = graph.outputEdges(node.id);
  const sides = fxOutputSides(node, outputs, (id) => graph.getNode(id));
  const width = typeof node.config.cardWidth === 'number' ? node.config.cardWidth : CARD_LIMITS.defaultW;
  const height = typeof node.config.cardHeight === 'number' ? node.config.cardHeight : CARD_LIMITS.defaultH;

  const currency = (label: string, field: 'base' | 'quote') => (
    <Row label={label}>
      <select aria-label={label} value={s[field]} style={inputStyle} onChange={(e) => onChange({ [field]: e.target.value })}>
        {CURRENCIES.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
    </Row>
  );

  return (
    <div>
      <Row label="Name on the card">
        <input aria-label="Name on the card" value={String(node.config.title ?? '')} placeholder={`${base} / ${quote}`} maxLength={24} style={inputStyle} onChange={(e) => onChange({ title: e.target.value })} />
      </Row>
      {currency('Base currency', 'base')}
      {currency('Quote currency', 'quote')}
      <Num label={`Starting rate: ${base}1 = ${quote}`} value={s.rate} min={0.000001} onCommit={(rate) => onChange({ rate })} />

      <Row label="How the rate moves">
        <select aria-label="How the rate moves" value={s.mode} style={inputStyle} onChange={(e) => onChange({ mode: e.target.value })}>
          <option value="set">Set by me (Timeline cues)</option>
          <option value="pressure">Buying pressure (tug-of-war)</option>
          <option value="peg">Peg held by reserves</option>
        </select>
      </Row>
      <p style={hintStyle}>
        {s.mode === 'set'
          ? 'Stays at the starting rate until a “Set Rate to…” cue on the Timeline changes it.'
          : s.mode === 'pressure'
            ? 'Each packet moves the rate toward the currency it is buying.'
            : `Selling ${quote} is paid out of the reserves. The first sale they cannot cover breaks the peg, as does a “Break the Peg” cue.`}
      </p>
      {s.mode !== 'set' && <Num label={s.mode === 'peg' ? 'Move per packet after the break (%)' : 'Move per packet (%)'} value={s.stepPct} min={0} max={50} onCommit={(stepPct) => onChange({ stepPct })} />}
      {s.mode === 'peg' && (
        <>
          <Num label={`Reserves (${base})`} value={s.reserves / 100} min={0} onCommit={(reserves) => onChange({ reserves })} />
          <Num label="Jump when the peg breaks (%)" value={s.breakJumpPct} min={0} max={500} onCommit={(breakJumpPct) => onChange({ breakJumpPct })} />
        </>
      )}

      {[...sides].map(([edgeId, side]) => {
        const target = graph.getNode(outputs.find((e) => e.id === edgeId)!.target);
        const label = `Path to ${target ? nodeKindLabel(target.kind) : '?'} (${edgeId}) carries`;
        return (
          <Row key={edgeId} label={label}>
            <select
              aria-label={label}
              value={side}
              style={inputStyle}
              onChange={(e) => onChange({ sides: { ...(node.config.sides as Record<string, string> | undefined), [edgeId]: e.target.value } })}
            >
              <option value="base">{base} (base)</option>
              <option value="quote">{quote} (quote)</option>
            </select>
          </Row>
        );
      })}
      <p style={hintStyle}>
        {sides.size === 0
          ? `Draw a path out for ${quote} and another for ${base}. Money arriving in either currency leaves as the other.`
          : sides.size === 1
            ? 'With one path out, everything leaves on it.'
            : 'Money arriving in either currency leaves on the other one’s path.'}
      </p>
      <label style={{ display: 'flex', gap: 6, fontSize: 12, marginBottom: 10, cursor: 'pointer' }}>
        <input type="checkbox" checked={node.config.showTokenValue !== false} onChange={(e) => onChange({ showTokenValue: e.target.checked })} />
        Show amounts on the packets
      </label>

      <NumberStyleFields value={numberStyleOf(node.config.numberStyle)} onChange={(numberStyle) => onChange({ numberStyle })} />

      <Row label="Card position">
        <select aria-label="Card position" value={String(node.config.cardSide ?? 'above')} style={inputStyle} onChange={(e) => onChange({ cardSide: e.target.value })}>
          <option value="above">Above</option>
          <option value="below">Below</option>
          <option value="left">Left</option>
          <option value="right">Right</option>
        </select>
      </Row>
      <Num label="Card width" value={width} min={CARD_LIMITS.minW} max={CARD_LIMITS.maxW} onCommit={(cardWidth) => onChange({ cardWidth })} />
      <Num label="Card height" value={height} min={CARD_LIMITS.minH} max={CARD_LIMITS.maxH} onCommit={(cardHeight) => onChange({ cardHeight })} />
    </div>
  );
}
