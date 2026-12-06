import { useEffect, useState } from 'react';
import type { GraphModel } from '../core/GraphModel';
import { MARKET_UNITS } from '../core/market';
import { MAX_DAYS, MAX_TRACKED } from '../core/nodes/progress';
import type { RuntimeState } from '../core/NodeRuntimeState';
import type { NodeDef, NodeId } from '../core/types';
import { CARD_LIMITS, cardSideOf } from '../skin/marketSkin';
import { FLOW_PERIODS, PROGRESS_STYLES, WINDOW_CHOICES, formatAmount, progressStyleOf, progressSeries, progressSymbol, windowDaysOf, type SeriesStyle } from '../skin/progressSkin';
import { numberStyleOf } from '../skin/numberAnimator';
import type { SkinConfig } from '../skin/SkinConfig';
import { Check, Num, NumberStyleFields, Row, headingStyle, hintStyle, inputStyle, pairStyle } from './MarketFields';
import { theme } from './theme';

/** Properties for the Progress / Balance Graph node. */
export function ProgressFields({
  node,
  graph,
  skinConfig,
  getNodeState,
  onChange,
}: {
  node: NodeDef;
  graph: GraphModel;
  skinConfig: SkinConfig;
  getNodeState: (id: NodeId) => RuntimeState | undefined;
  onChange: (fields: Record<string, unknown>) => void;
}) {
  // The current figures keep up with a running simulation.
  const [, setBeat] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setBeat((n) => n + 1), 500);
    return () => window.clearInterval(id);
  }, []);
  const config = node.config;
  const style = progressStyleOf(config);
  const series = progressSeries(node, graph, skinConfig, getNodeState);
  const symbol = progressSymbol(config, series.map((s) => graph.getNode(s.id)!));
  const unit = MARKET_UNITS.find((u) => u.value === config.currencyLabel)?.value ?? 'auto';
  const styles = (config.seriesStyles ?? {}) as Record<string, SeriesStyle>;
  const setSeries = (id: NodeId, patch: SeriesStyle): void => onChange({ seriesStyles: { ...styles, [id]: { ...styles[id], ...patch } } });
  const goalEnabled = config.goalEnabled === true;
  const goalAmount = typeof config.goalAmount === 'number' ? config.goalAmount : 0;
  const width = typeof config.cardWidth === 'number' ? config.cardWidth : CARD_LIMITS.defaultW;
  const height = typeof config.cardHeight === 'number' ? config.cardHeight : CARD_LIMITS.defaultH;
  return (
    <div>
      <Row label="Chart title">
        <input aria-label="Chart title" value={typeof config.title === 'string' ? config.title : ''} maxLength={48} placeholder="Progress" style={inputStyle} onChange={(e) => onChange({ title: e.target.value })} />
      </Row>
      <Row label="Chart style">
        <select aria-label="Chart style" value={style} style={inputStyle} onChange={(e) => onChange({ chartStyle: e.target.value })}>
          {PROGRESS_STYLES.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </Row>
      {style !== 'bar' && (
        <Row label="Days shown">
          <select aria-label="Days shown" value={windowDaysOf(config)} style={inputStyle} onChange={(e) => onChange({ windowDays: Number(e.target.value) })}>
            {WINDOW_CHOICES.map((d) => (
              <option key={d} value={d}>
                {d === 0 ? `Whole run (up to ${MAX_DAYS} days)` : `Last ${d} days`}
              </option>
            ))}
          </select>
        </Row>
      )}
      {(style === 'passbook' || style === 'flow') && series.length > 1 && (
        <Row label={style === 'passbook' ? 'Entries from' : 'Cash flow of'}>
          <select aria-label="Account shown" value={series.some((s) => s.id === config.focus) ? String(config.focus) : 'all'} style={inputStyle} onChange={(e) => onChange({ focus: e.target.value })}>
            <option value="all">All tracked</option>
            {series.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </Row>
      )}
      {style === 'flow' && (
        <Row label="One bar per">
          <select aria-label="One bar per" value={typeof config.flowPeriod === 'number' ? config.flowPeriod : 0} style={inputStyle} onChange={(e) => onChange({ flowPeriod: Number(e.target.value) })}>
            {FLOW_PERIODS.map((p) => (
              <option key={p} value={p}>
                {p === 0 ? 'Automatic' : p === 1 ? 'Day' : p === 7 ? '7 days' : 'Month (30 days)'}
              </option>
            ))}
          </select>
        </Row>
      )}
      <p style={hintStyle}>A balance only rises while money comes in and nothing leaves: give the account payouts to see it spent.</p>
      <Row label="Currency / unit symbol">
        <select aria-label="Currency / unit symbol" value={unit} style={inputStyle} onChange={(e) => onChange({ currencyLabel: e.target.value })}>
          <option value="auto">Match the tracked nodes</option>
          {MARKET_UNITS.map((u) => (
            <option key={u.value} value={u.value}>
              {u.label}
            </option>
          ))}
        </select>
      </Row>
      {unit === 'custom' && (
        <Row label="Symbol (up to 4 characters)">
          <input aria-label="Symbol" value={String(config.customSymbol ?? '')} maxLength={4} style={inputStyle} onChange={(e) => onChange({ customSymbol: e.target.value })} />
        </Row>
      )}

      <div style={headingStyle}>Goal line</div>
      <Check label="Add up the tracked figures in the title" checked={config.showTotal === true} onChange={(on) => onChange({ showTotal: on })} />
      <Check label="Show a goal / target line" checked={goalEnabled} onChange={(on) => onChange({ goalEnabled: on })} />
      {goalEnabled && (
        <>
          <Num label="Target amount" value={goalAmount} min={-Number.MAX_SAFE_INTEGER} onCommit={(v) => onChange({ goalAmount: v })} />
          <p style={hintStyle}>For a debt payoff, set 0. The header's % follows the first tracked series.</p>
        </>
      )}

      <div style={headingStyle}>
        Tracked series ({series.length}/{MAX_TRACKED})
      </div>
      {series.length === 0 && <p style={{ ...hintStyle, color: theme.danger }}>⚠ Nothing tracked — draw a path from an Account (or Debt, Yield, Silo…) into this graph.</p>}
      {series.map((s) => (
        <div key={s.id} style={{ marginBottom: 10 }}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input
              type="color"
              aria-label={`Color of ${s.label}`}
              value={s.color}
              style={{ width: 30, height: 28, padding: 0, border: 'none', background: 'transparent', cursor: 'pointer', flexShrink: 0 }}
              onChange={(e) => setSeries(s.id, { color: e.target.value })}
            />
            <input
              aria-label={`Label of ${s.defaultLabel}`}
              value={styles[s.id]?.label ?? ''}
              placeholder={s.defaultLabel}
              maxLength={24}
              style={inputStyle}
              onChange={(e) => setSeries(s.id, { label: e.target.value })}
            />
          </div>
          <div style={{ fontSize: 11, color: theme.text3, marginTop: 3 }}>
            {s.id} · now {formatAmount(s.current, s.money ? symbol : '')}
          </div>
          <Check label="Hide its link on the board" checked={s.hideLink === true} onChange={(on) => setSeries(s.id, { hideLink: on })} />
        </div>
      ))}
      <p style={hintStyle}>Tracking only reads: nothing is taken from the node. To stop, select its dashed link and delete it.</p>

      <div style={headingStyle}>Card</div>
      <Row label="Card position">
        <select aria-label="Card position" value={cardSideOf(config)} style={inputStyle} onChange={(e) => onChange({ cardSide: e.target.value })}>
          <option value="above">Above the node</option>
          <option value="below">Below the node</option>
          <option value="left">Left of the node</option>
          <option value="right">Right of the node</option>
        </select>
      </Row>
      <div style={pairStyle}>
        <Num label="Width" value={width} min={CARD_LIMITS.minW} max={CARD_LIMITS.maxW} onCommit={(v) => onChange({ cardWidth: Math.round(v) })} />
        <Num label="Height" value={height} min={CARD_LIMITS.minH} max={CARD_LIMITS.maxH} onCommit={(v) => onChange({ cardHeight: Math.round(v) })} />
      </div>
      <p style={hintStyle}>Or drag the square at the card's outer corner while the node is selected.</p>
      <NumberStyleFields value={numberStyleOf(node.config.numberStyle)} onChange={(numberStyle) => onChange({ numberStyle })} />
    </div>
  );
}
