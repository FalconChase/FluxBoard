import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import type { GraphModel } from '../core/GraphModel';
import type { NodeDef } from '../core/types';
import { MARKET_UNITS, marketSettings, type MarketVerb } from '../core/market';
import { AGENT_BEHAVIORS, AGENT_ROLES, agentSettings, sidesToRest } from '../core/nodes/agent';
import { itemShockUnits, shockUnits } from '../core/nodes/orderbook';
import { CARD_LIMITS, cardSideOf } from '../skin/marketSkin';
import { theme } from './theme';

/** Properties for the Charts / Market nodes. */
interface FieldsProps {
  node: NodeDef;
  graph: GraphModel;
  onChange: (fields: Record<string, unknown>) => void;
  onCommand: (verb: MarketVerb) => void;
}

export function AgentFields({ node, graph, onChange, onCommand }: FieldsProps) {
  const s = agentSettings(node.config);
  const role = AGENT_ROLES[s.role];
  const behavior = AGENT_BEHAVIORS.find((b) => b.value === s.behavior)!;
  const book = graph.outputEdges(node.id).find((e) => e.active && graph.getNode(e.target)?.kind === 'orderbook');
  return (
    <div>
      <p style={{ ...hintStyle, marginTop: 0, color: book ? theme.success : theme.danger }}>
        {book ? `✓ Sends orders to ${book.target}.` : '⚠ Not connected — draw a path from this Agent to an Order Book.'}
      </p>
      <Row label="Role">
        {/* A new role brings its own amounts and style. */}
        <select aria-label="Role" value={s.role} style={inputStyle} onChange={(e) => onChange({ role: e.target.value, ...ROLE_RESET })}>
          {Object.entries(AGENT_ROLES).map(([value, r]) => (
            <option key={value} value={value}>
              {r.label}
            </option>
          ))}
        </select>
      </Row>
      <p style={hintStyle}>{role.hint}</p>

      <div style={headingStyle}>Control</div>
      <div role="group" aria-label="Mode" style={buttonRowStyle}>
        <Toggle label="Manual Trigger" active={s.mode === 'manual'} onClick={() => onChange({ mode: 'manual' })} />
        <Toggle label="Automated" active={s.mode === 'auto'} onClick={() => onChange({ mode: 'auto' })} />
      </div>
      <TriggerButtons onCommand={onCommand} />
      <p style={hintStyle}>
        {s.mode === 'manual'
          ? 'Keeps its resting orders in the book and only trades when triggered.'
          : `Trades on its own every ${s.periodTicks} ticks.`}{' '}
        An Auto On / Auto Off Command overrides the mode while running; the badge on the node shows which is live.
      </p>
      <Row label="Trade style (what Step does)">
        <select aria-label="Trade style" value={s.behavior} style={inputStyle} onChange={(e) => onChange({ behavior: e.target.value })}>
          {AGENT_BEHAVIORS.map((b) => (
            <option key={b.value} value={b.value}>
              {b.label}
            </option>
          ))}
        </select>
      </Row>
      <p style={hintStyle}>{behavior.hint}</p>
      {s.behavior === 'value' && (
        <div style={pairStyle}>
          <Num label="Target price" value={s.targetPrice / 100} min={0.01} onCommit={(v) => onChange({ targetPrice: v })} />
          <Num label="Band ± %" value={s.bandPct} onCommit={(v) => onChange({ bandPct: v })} />
        </div>
      )}
      {s.behavior === 'trend' && (
        <div style={pairStyle}>
          <Num label="Move needed %" value={s.trendPct} onCommit={(v) => onChange({ trendPct: v })} />
          <Num label="Looking back (ticks)" value={s.lookbackTicks} min={1} onCommit={(v) => onChange({ lookbackTicks: Math.round(v) })} />
        </div>
      )}

      <div style={headingStyle}>Orders</div>
      <div style={pairStyle}>
        <Num label="Order size (units)" value={s.orderQty} min={1} onCommit={(v) => onChange({ orderQty: Math.round(v) })} />
        <Num label="Auto: every … ticks" value={s.periodTicks} min={1} onCommit={(v) => onChange({ periodTicks: Math.round(v) })} />
      </div>
      <div style={pairStyle}>
        <Num label="Resting levels" value={s.restLevels} max={6} onCommit={(v) => onChange({ restLevels: Math.round(v) })} />
        <Num label="Resting spread %" value={s.spreadPct} min={0.1} onCommit={(v) => onChange({ spreadPct: v })} />
      </div>
      <Row label="Resting orders">
        <select aria-label="Resting orders" value={s.restSides} style={inputStyle} onChange={(e) => onChange({ restSides: e.target.value })}>
          <option value="match">Match trade style</option>
          <option value="both">Both sides</option>
          <option value="buy">Buys only</option>
          <option value="sell">Sells only</option>
        </select>
      </Row>
      <p style={hintStyle}>
        Keeps one order size waiting at each level: {sidesToRest(s).length === 2 ? 'offers to buy and to sell' : sidesToRest(s)[0] === 'buy' ? 'offers to buy only' : 'offers to sell only'}. 0 levels keeps nothing in the book. Orders
        already waiting stay until they trade; press Reset to clear them.
      </p>

      <div style={headingStyle}>Holdings</div>
      <div style={pairStyle}>
        <Num label="Starting cash" value={s.startCash / 100} onCommit={(v) => onChange({ startCash: v })} />
        <Num label="Starting units" value={s.startShares} onCommit={(v) => onChange({ startShares: Math.round(v) })} />
      </div>
      <p style={hintStyle}>Starting amounts apply from Day 1 (press Reset). Money wired into the Agent is added to its cash. Prices are shown in the Order Book's unit.</p>
      <Check label="Show holdings on the board" checked={node.config.hideBadge !== true} onChange={(on) => onChange({ hideBadge: !on })} />
    </div>
  );
}

/** Clears a role's editable amounts, so the newly picked role's apply. */
const ROLE_RESET = {
  behavior: undefined,
  startCash: undefined,
  startShares: undefined,
  orderQty: undefined,
  periodTicks: undefined,
  restLevels: undefined,
  spreadPct: undefined,
};

function TriggerButtons({ onCommand, all = '' }: { onCommand: FieldsProps['onCommand']; all?: string }) {
  return (
    <div style={buttonRowStyle}>
      <button type="button" style={{ ...buttonStyle, flex: 2 }} onClick={() => onCommand('trigger')}>
        ▶ Step{all}
      </button>
      <button type="button" style={{ ...buttonStyle, background: '#16a34a', borderColor: '#16a34a', color: '#fff' }} onClick={() => onCommand('buy')}>
        Buy
      </button>
      <button type="button" style={{ ...buttonStyle, background: '#dc2626', borderColor: '#dc2626', color: '#fff' }} onClick={() => onCommand('sell')}>
        Sell
      </button>
    </div>
  );
}

function Toggle({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      style={{ ...buttonStyle, ...(active ? { background: theme.accentSoft, borderColor: theme.accent, color: theme.accentStrong } : {}) }}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

export function OrderBookFields({ node, graph, onChange, onCommand }: FieldsProps) {
  const s = marketSettings(node.config);
  const inputs = graph.inputEdges(node.id);
  const agents = inputs.filter((e) => graph.getNode(e.source)?.kind === 'agent').length;
  const unit = MARKET_UNITS.find((u) => u.value === node.config.currencyLabel)?.value ?? 'none';
  const symbol = typeof node.config.symbol === 'string' ? node.config.symbol : 'ACME';
  const width = typeof node.config.cardWidth === 'number' ? node.config.cardWidth : CARD_LIMITS.defaultW;
  const height = typeof node.config.cardHeight === 'number' ? node.config.cardHeight : CARD_LIMITS.defaultH;
  return (
    <div>
      <Row label="Name on the chart">
        <input aria-label="Name on the chart" value={symbol} maxLength={16} style={inputStyle} onChange={(e) => onChange({ symbol: e.target.value })} />
      </Row>
      <p style={hintStyle}>{agents === 0 ? 'No Agents connected.' : `${agents} Agent${agents === 1 ? '' : 's'} connected.`}</p>
      <Row label="Show prices as">
        <select aria-label="Show prices as" value={unit} style={inputStyle} onChange={(e) => onChange({ currencyLabel: e.target.value })}>
          {MARKET_UNITS.map((u) => (
            <option key={u.value} value={u.value}>
              {u.label}
            </option>
          ))}
        </select>
      </Row>
      {unit === 'custom' && (
        <Row label="Symbol (up to 4 characters)">
          <input aria-label="Symbol" value={String(node.config.customSymbol ?? '')} maxLength={4} style={inputStyle} onChange={(e) => onChange({ customSymbol: e.target.value })} />
        </Row>
      )}

      <div style={headingStyle}>All connected Agents</div>
      <TriggerButtons onCommand={onCommand} all=" all" />
      <div style={buttonRowStyle}>
        <button type="button" style={buttonStyle} onClick={() => onCommand('autoOn')}>
          Auto On
        </button>
        <button type="button" style={buttonStyle} onClick={() => onCommand('autoOff')}>
          Auto Off
        </button>
      </div>

      <div style={headingStyle}>Chart</div>
      <Row label="Style">
        <select aria-label="Chart style" value={node.config.chartStyle === 'line' ? 'line' : 'candles'} style={inputStyle} onChange={(e) => onChange({ chartStyle: e.target.value })}>
          <option value="candles">Candlestick (OHLC)</option>
          <option value="line">Smooth line / area</option>
        </select>
      </Row>
      <Check label="Show bid/ask depth ladder" checked={node.config.showDepth !== false} onChange={(showDepth) => onChange({ showDepth })} />
      <Row label="Card position">
        <select aria-label="Card position" value={cardSideOf(node.config)} style={inputStyle} onChange={(e) => onChange({ cardSide: e.target.value })}>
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

      <div style={headingStyle}>Market</div>
      <Check label="Built-in order simulator" checked={s.simulator} onChange={(simulator) => onChange({ simulator })} />
      <p style={hintStyle}>
        {s.simulator
          ? 'Trades on its own, so the chart moves with nothing wired in.'
          : 'Only wired orders trade: a buyer needs a seller (or a Market Maker) before the price moves.'}
      </p>
      {s.simulator && (
        <Row label="Activity">
          <select aria-label="Activity" value={s.simIntensity} style={inputStyle} onChange={(e) => onChange({ simIntensity: e.target.value })}>
            <option value="calm">Calm</option>
            <option value="normal">Normal</option>
            <option value="wild">Wild</option>
          </select>
        </Row>
      )}
      <div style={pairStyle}>
        <Num label="Starting price" value={s.startPrice / 100} min={0.01} onCommit={(v) => onChange({ startPrice: v })} />
        <Num label="Ticks per candle" value={s.candleTicks} min={1} onCommit={(v) => onChange({ candleTicks: Math.round(v) })} />
      </div>
      <Num label="Replay seed" value={s.seed} onCommit={(v) => onChange({ seed: Math.round(v) })} />
      <p style={hintStyle}>The same seed replays the same chart. Starting price and seed apply from Day 1 (press Reset).</p>

      <div style={headingStyle}>Shocks</div>
      <p style={hintStyle}>Money wired in buys at market (demand). Any other object sells (supply). A Command set to Price shock fires the signal shock.</p>
      <Row label="Signal shock">
        <select aria-label="Signal shock" value={node.config.signalShock === 'supply' ? 'supply' : 'demand'} style={inputStyle} onChange={(e) => onChange({ signalShock: e.target.value })}>
          <option value="demand">Demand (sudden buying)</option>
          <option value="supply">Supply (sudden selling)</option>
        </select>
      </Row>
      <div style={pairStyle}>
        <Num label="Signal shock units" value={shockUnits(node.config)} onCommit={(v) => onChange({ shockUnits: Math.round(v) })} />
        <Num label="Units per object" value={itemShockUnits(node.config)} onCommit={(v) => onChange({ itemUnits: Math.round(v) })} />
      </div>
    </div>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <label style={labelStyle}>{label}</label>
      {children}
    </div>
  );
}

export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label style={{ ...labelStyle, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10 }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** A number box that only commits values in range, and can be half-typed. */
export function Num({ label, value, min = 0, max = Number.MAX_SAFE_INTEGER, onCommit }: { label: string; value: number; min?: number; max?: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => {
    setDraft((d) => (d.trim() !== '' && Number(d) === value ? d : String(value)));
  }, [value]);
  return (
    <div style={{ marginBottom: 10, flex: 1, minWidth: 0 }}>
      <label style={labelStyle}>{label}</label>
      <input
        type="text"
        inputMode="decimal"
        aria-label={label}
        value={draft}
        style={inputStyle}
        onChange={(e) => {
          setDraft(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value.trim() !== '' && Number.isFinite(n) && n >= min && n <= max) onCommit(n);
        }}
        onBlur={() => setDraft(String(value))}
      />
    </div>
  );
}

const buttonRowStyle: CSSProperties = { display: 'flex', gap: 6, marginBottom: 8 };
const buttonStyle: CSSProperties = { flex: 1, fontSize: 12, fontWeight: 600, fontFamily: 'inherit', padding: '6px 8px', borderRadius: 5, border: `1px solid ${theme.borderStrong}`, background: theme.bgPanel2, color: theme.text1, cursor: 'pointer' };
const labelStyle: CSSProperties = { fontSize: 11, fontWeight: 600, color: theme.text2, display: 'block', marginBottom: 3 };
export const inputStyle: CSSProperties = { width: '100%', fontSize: 13, padding: '5px 7px', borderRadius: 5, border: `1px solid ${theme.borderStrong}`, background: theme.bgPanel2, color: theme.text1, boxSizing: 'border-box' };
export const hintStyle: CSSProperties = { fontSize: 11, color: theme.text3, lineHeight: 1.5, marginTop: -4, marginBottom: 10 };
export const headingStyle: CSSProperties = { fontSize: 11, fontWeight: 700, color: theme.text3, textTransform: 'uppercase', letterSpacing: 0.4, margin: '14px 0 8px' };
export const pairStyle: CSSProperties = { display: 'flex', gap: 8, alignItems: 'flex-end' };
