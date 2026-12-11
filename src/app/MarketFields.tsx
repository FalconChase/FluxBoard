import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import type { GraphModel } from '../core/GraphModel';
import type { NodeDef, NodeId } from '../core/types';
import { COMPANIES, DEFAULT_SLOW_PACE, MARKET_UNITS, MAX_PACE, MIN_PACE, PACE_PRESETS, clampPace, formatMarket, marketSettings, marketSymbol, type Market, type MarketVerb, type PaceVerb } from '../core/market';
import { formatLeverage, maintenancePct, marginView, type Liquidation } from '../core/nodes/margin';
import type { RuntimeState } from '../core/NodeRuntimeState';
import { AGENT_BEHAVIORS, AGENT_ROLES, agentSettings, isShockRole, sidesToRest } from '../core/nodes/agent';
import { marketRoute } from '../core/nodes/desk';
import { itemShockUnits, shockUnits } from '../core/nodes/orderbook';
import { CARD_LIMITS, cardSideOf } from '../skin/marketSkin';
import { DEFAULT_DIMINISH_SPEED, DEFAULT_ODOMETER_SPEED, DEFAULT_POP_SCALE, isCountMode, numberStyleOf, type NumberStyleConfig } from '../skin/numberAnimator';
import { MAX_BLOCKS, MAX_RUNGS, MIN_RUNGS, ladderSettings } from '../skin/orderBlocks';
import { theme } from './theme';

/** Properties for the Charts / Market nodes. */
interface FieldsProps {
  node: NodeDef;
  graph: GraphModel;
  onChange: (fields: Record<string, unknown>) => void;
  onCommand: (verb: MarketVerb | PaceVerb) => void;
}

export function AgentFields({ node, graph, getNodeState, onChange, onCommand }: FieldsProps & { getNodeState: (id: NodeId) => RuntimeState | undefined }) {
  const s = agentSettings(node.config);
  const role = AGENT_ROLES[s.role];
  const behavior = AGENT_BEHAVIORS.find((b) => b.value === s.behavior)!;
  const route = routeOf(graph, node.id);
  return (
    <div>
      <p style={{ ...hintStyle, marginTop: 0, color: route ? theme.success : theme.danger }}>
        {route ? `✓ Sends orders to ${route.book.id}${route.edge.target === route.book.id ? '' : ` through ${route.edge.target}`}.` : '⚠ Not connected — draw a path from this Agent to an Order Book, or to a Trading Desk wired to one.'}
      </p>
      <Row label="Name on the board">
        <input aria-label="Name on the board" value={String(node.config.title ?? '')} placeholder={role.label} maxLength={24} style={inputStyle} onChange={(e) => onChange({ title: e.target.value })} />
      </Row>
      <Row label="Role">
        {/* A new role brings its own amounts and style. */}
        <select
          aria-label="Role"
          value={s.role}
          style={inputStyle}
          // A shock role is preprogrammed, so it starts on Automated.
          onChange={(e) => onChange({ role: e.target.value, ...ROLE_RESET, ...(isShockRole(e.target.value) ? { mode: 'auto' } : isShockRole(s.role) ? { mode: 'manual' } : {}) })}
        >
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
        <Num label="Auto: first move at tick" value={s.startAfter} onCommit={(v) => onChange({ startAfter: Math.round(v) })} />
        <Num label="Auto: moves (0 = no limit)" value={s.maxTurns} onCommit={(v) => onChange({ maxTurns: Math.round(v) })} />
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

      <MarginFields node={node} graph={graph} getNodeState={getNodeState} onChange={onChange} />

      <div style={headingStyle}>Holdings</div>
      <div style={pairStyle}>
        <Num label="Starting cash" value={s.startCash / 100} onCommit={(v) => onChange({ startCash: v })} />
        <Num label="Starting units" value={s.startShares} onCommit={(v) => onChange({ startShares: Math.round(v) })} />
      </div>
      <p style={hintStyle}>Starting amounts apply from Day 1 (press Reset). Money wired into the Agent is added to its cash. Prices are shown in the Order Book's unit.</p>
      <Check label="Show holdings on the board" checked={node.config.hideBadge !== true} onChange={(on) => onChange({ hideBadge: !on })} />
      <NumberStyleFields value={numberStyleOf(node.config.numberStyle)} onChange={(numberStyle) => onChange({ numberStyle })} />
    </div>
  );
}

/** Borrowed money: what is owed, the leverage and where a margin call hits. */
function MarginFields({ node, graph, getNodeState, onChange }: Pick<FieldsProps, 'node' | 'graph' | 'onChange'> & { getNodeState: (id: NodeId) => RuntimeState | undefined }) {
  // The figures keep up with a running simulation.
  const [, setBeat] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setBeat((n) => n + 1), 500);
    return () => window.clearInterval(id);
  }, []);
  const book = routeOf(graph, node.id)?.book;
  const wired = [...graph.inputEdges(node.id).map((e) => e.source), ...graph.outputEdges(node.id).map((e) => e.target)].some((id) => graph.getNode(id)?.kind === 'debt');
  const state = getNodeState(node.id) ?? {};
  const market = book ? (getNodeState(book.id)?.market as Market | undefined) : undefined;
  const view = marginView(node, state, market, (id) => graph.getNode(id), getNodeState);
  const liq = state.liquidation as Liquidation | undefined;
  const sym = book ? marketSymbol(book.config) : '';
  const money = (cents: number): string => formatMarket(cents, sym);
  const line = (label: string, value: string): ReactNode => (
    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: theme.text1, marginBottom: 3 }}>
      <span style={{ color: theme.text3 }}>{label}</span>
      <strong>{value}</strong>
    </div>
  );
  return (
    <>
      <div style={headingStyle}>Margin</div>
      <Num label="Maintenance margin %" value={maintenancePct(node.config)} max={95} onCommit={(v) => onChange({ maintenancePct: v })} />
      {view.borrowed > 0 || liq ? (
        <div style={{ marginBottom: 10 }}>
          {line('Borrowed', money(view.borrowed))}
          {line('Own equity', money(view.equity))}
          {line('Position', `${view.shares} sh · ${money(view.position)}`)}
          {line('Effective leverage', formatLeverage(view.leverage))}
          {line('Liquidation price', view.liqPrice === undefined ? 'none' : money(view.liqPrice))}
          {liq && line('Margin call', liq.stage === 'closed' ? (liq.shortfall > 0 ? `closed, ${money(liq.shortfall)} unpaid` : 'closed, loan repaid') : liq.stage === 'selling' ? 'force selling' : 'repaying')}
          {liq && line('Sent to lender', money(liq.repaid))}
        </div>
      ) : (
        <p style={hintStyle}>
          {wired ? 'Debt wired. Press Send loan on it (or tick its Day 1 option); leverage shows once the money arrives.' : 'Draw a path from a Debt node into this Agent to trade on borrowed money.'}
        </p>
      )}
      <p style={hintStyle}>A margin call hits when own equity falls to this share of the position: the Agent sells everything and repays the Debt. It then stops trading until Reset or a new loan.</p>
    </>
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
  startAfter: undefined,
  maxTurns: undefined,
};

const routeOf = (graph: GraphModel, id: NodeId) => marketRoute(graph.outputEdges(id), (n) => graph.getNode(n), (n) => graph.outputEdges(n));

const agentsInto = (graph: GraphModel, id: NodeId): number =>
  graph.inputEdges(id).reduce((sum, e) => {
    const kind = graph.getNode(e.source)?.kind;
    return sum + (kind === 'agent' ? 1 : kind === 'desk' ? agentsInto(graph, e.source) : 0);
  }, 0);

/** A Trading Desk has nothing to set: it only shows what is plugged in. */
export function DeskFields({ node, graph }: Pick<FieldsProps, 'node' | 'graph'>) {
  const book = graph.outputEdges(node.id).map((e) => graph.getNode(e.target)).find((n) => n?.kind === 'orderbook');
  const agents = agentsInto(graph, node.id);
  return (
    <div>
      <p style={{ ...hintStyle, marginTop: 0, color: book ? theme.success : theme.danger }}>
        {book ? `✓ Passes orders on to ${book.id}.` : '⚠ Not connected — draw a path from this desk to an Order Book.'}
      </p>
      <p style={hintStyle}>{agents === 0 ? 'No Agents plugged in.' : `${agents} Agent${agents === 1 ? '' : 's'} plugged in.`}</p>
      <p style={hintStyle}>An extension of the Order Book: wire up to 7 Market Agents into it, and use more desks for more traders. The extra path adds a little travel time to each order.</p>
    </div>
  );
}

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
  const agents = agentsInto(graph, node.id);
  // Only boards from before the Agents-only rule have anything else wired in.
  const objects = inputs.some((e) => e.edgeKind !== 'signal' && !['agent', 'desk'].includes(graph.getNode(e.source)?.kind ?? ''));
  const unit = MARKET_UNITS.find((u) => u.value === node.config.currencyLabel)?.value ?? 'none';
  const symbol = typeof node.config.symbol === 'string' ? node.config.symbol : 'ACME';
  const width = typeof node.config.cardWidth === 'number' ? node.config.cardWidth : CARD_LIMITS.defaultW;
  const height = typeof node.config.cardHeight === 'number' ? node.config.cardHeight : CARD_LIMITS.defaultH;
  const ladder = ladderSettings(node.config);
  return (
    <div>
      <Row label="Company">
        <select
          aria-label="Company"
          value={COMPANIES.some((c) => c.symbol === symbol) ? symbol : ''}
          style={inputStyle}
          onChange={(e) => {
            const company = COMPANIES.find((c) => c.symbol === e.target.value);
            if (company) onChange({ ...company });
          }}
        >
          {!COMPANIES.some((c) => c.symbol === symbol) && <option value="">Own name</option>}
          {COMPANIES.map((c) => {
            const listed = graph.getAllNodes().some((n) => n.id !== node.id && n.kind === 'orderbook' && n.config.symbol === c.symbol);
            return (
              <option key={c.symbol} value={c.symbol} disabled={listed}>
                {c.symbol} (starts at {c.startPrice}){listed ? ' — on another book' : ''}
              </option>
            );
          })}
        </select>
      </Row>
      <p style={hintStyle}>A board holds up to {COMPANIES.length} Order Books, one per company. A new starting price applies from Day 1 (press Reset).</p>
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

      <PacingFields node={node} onChange={onChange} onCommand={onCommand} />
      <NumberStyleFields value={numberStyleOf(node.config.numberStyle)} onChange={(numberStyle) => onChange({ numberStyle })} />

      <div style={headingStyle}>Chart and ladder</div>
      <Row label="View">
        <select aria-label="View" value={ladder.view} style={inputStyle} onChange={(e) => onChange({ cardView: e.target.value })}>
          <option value="both">Chart + Ladder</option>
          <option value="ladder">Ladder Only</option>
        </select>
      </Row>
      {ladder.view === 'both' && (
        <>
          <Row label="Chart style">
            <select aria-label="Chart style" value={node.config.chartStyle === 'line' ? 'line' : 'candles'} style={inputStyle} onChange={(e) => onChange({ chartStyle: e.target.value })}>
              <option value="candles">Candlestick (OHLC)</option>
              <option value="line">Smooth line / area</option>
            </select>
          </Row>
          <Check label="Show bid/ask depth ladder" checked={node.config.showDepth !== false} onChange={(showDepth) => onChange({ showDepth })} />
        </>
      )}
      {(ladder.view === 'ladder' || node.config.showDepth !== false) && (
        <>
          <Row label="Ladder Style">
            <select aria-label="Ladder Style" value={ladder.style} style={inputStyle} onChange={(e) => onChange({ ladderStyle: e.target.value })}>
              <option value="blocks">Order Blocks</option>
              <option value="bars">Bars</option>
            </select>
          </Row>
          {ladder.style === 'blocks' && (
            <>
              <Row label="Ladder Layout">
                <select aria-label="Ladder Layout" value={ladder.layout} style={inputStyle} onChange={(e) => onChange({ ladderLayout: e.target.value })}>
                  <option value="vertical">Vertical (sellers above, buyers below)</option>
                  <option value="horizontal">Horizontal (buyers left, sellers right)</option>
                </select>
              </Row>
              <div style={pairStyle}>
                <Num label="Price levels per side" value={ladder.rungs} min={MIN_RUNGS} max={MAX_RUNGS} onCommit={(v) => onChange({ ladderRungs: Math.round(v) })} />
                <Num label="Shares per block (0 = auto)" value={ladder.blockUnits} min={0} max={100000} onCommit={(v) => onChange({ blockUnits: Math.round(v) })} />
              </div>
              <p style={hintStyle}>Green blocks are waiting buy orders, red blocks waiting sell orders. Up to {MAX_BLOCKS} show on a price level; the rest count as +N.</p>
            </>
          )}
        </>
      )}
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
      <p style={hintStyle}>
        A Command set to Price shock fires the signal shock. To show who is selling or buying, wire in an Agent with a Shock role instead.
        {objects ? ' On this board, money wired in also buys at market and any other object sells.' : ''}
      </p>
      <Row label="Signal shock">
        <select aria-label="Signal shock" value={node.config.signalShock === 'supply' ? 'supply' : 'demand'} style={inputStyle} onChange={(e) => onChange({ signalShock: e.target.value })}>
          <option value="demand">Demand (sudden buying)</option>
          <option value="supply">Supply (sudden selling)</option>
        </select>
      </Row>
      <div style={pairStyle}>
        <Num label="Signal shock units" value={shockUnits(node.config)} onCommit={(v) => onChange({ shockUnits: Math.round(v) })} />
        {objects && <Num label="Units per object" value={itemShockUnits(node.config)} onCommit={(v) => onChange({ itemUnits: Math.round(v) })} />}
      </div>
    </div>
  );
}

function PacingFields({ node, onChange, onCommand }: Pick<FieldsProps, 'node' | 'onChange' | 'onCommand'>) {
  const pace = clampPace(node.config.pace, MAX_PACE);
  const slowPace = clampPace(node.config.slowPace, DEFAULT_SLOW_PACE);
  const preset = PACE_PRESETS.find((p) => p.value === pace);
  const percent = Math.round(pace * 100);
  return (
    <>
      <div style={headingStyle}>Pacing / Slow-Mo</div>
      <Row label="Market speed">
        <select aria-label="Market speed" value={preset ? String(pace) : ''} style={inputStyle} onChange={(e) => e.target.value && onChange({ pace: Number(e.target.value) })}>
          {!preset && <option value="">Own speed ({pace}x)</option>}
          {PACE_PRESETS.map((p) => (
            <option key={p.value} value={String(p.value)}>
              {p.label}
            </option>
          ))}
        </select>
      </Row>
      <Row label={`Fine tune: ${percent}%`}>
        <input type="range" aria-label="Market speed percent" min={MIN_PACE * 100} max={MAX_PACE * 100} step={5} value={percent} style={{ width: '100%' }} onChange={(e) => onChange({ pace: Number(e.target.value) / 100 })} />
      </Row>
      <p style={hintStyle}>
        Slows this book's trading, its Agents' automatic orders and the block animations. Camera scenes, captions and voiceover keep their own time.
      </p>
      <Row label="Speed for a Slow-Mo cue">
        <select aria-label="Speed for a Slow-Mo cue" value={String(slowPace)} style={inputStyle} onChange={(e) => onChange({ slowPace: Number(e.target.value) })}>
          {!PACE_PRESETS.some((p) => p.value === slowPace) && <option value={String(slowPace)}>Own speed ({slowPace}x)</option>}
          {PACE_PRESETS.filter((p) => p.value < MAX_PACE).map((p) => (
            <option key={p.value} value={String(p.value)}>
              {p.label}
            </option>
          ))}
        </select>
      </Row>
      <div style={buttonRowStyle}>
        <button type="button" style={buttonStyle} onClick={() => onCommand('slowOn')}>
          Slow-Mo On
        </button>
        <button type="button" style={buttonStyle} onClick={() => onCommand('slowOff')}>
          Normal Speed
        </button>
        <button type="button" style={buttonStyle} onClick={() => onCommand('slowRelease')}>
          Use setting
        </button>
      </div>
      <p style={hintStyle}>These switch the speed mid-run, as a Command wire does. “Use setting” and Reset go back to the speed above.</p>
      <Check label="Show slow-mo badge on the card" checked={node.config.showPaceBadge !== false} onChange={(showPaceBadge) => onChange({ showPaceBadge })} />
    </>
  );
}

/**
 * How a number on the board counts and pops (skin/numberAnimator.ts). Shared
 * by every place that shows one: a Counter's badge, the chart cards, an
 * Agent's holdings and a caption bound to a node. `onChange(undefined)` is
 * "back to plain", which is also what a board saved before this reads as.
 */
export function NumberStyleFields({ value, onChange }: { value: NumberStyleConfig | undefined; onChange: (next: NumberStyleConfig | undefined) => void }) {
  const style = value ?? {};
  const mode = style.countMode ?? 'instant';
  const set = (patch: Partial<NumberStyleConfig>): void => onChange({ ...style, ...patch });
  return (
    <>
      <div style={headingStyle}>Number animation</div>
      <Row label="Count mode">
        <select aria-label="Count mode" value={mode} style={inputStyle} onChange={(e) => isCountMode(e.target.value) && set({ countMode: e.target.value })}>
          <option value="instant">Instant</option>
          <option value="diminish">Fast Diminish (Crunch)</option>
          <option value="odometer">Odometer Roll</option>
        </select>
      </Row>
      {mode !== 'instant' && (
        <Num label="Speed" value={style.speed ?? (mode === 'odometer' ? DEFAULT_ODOMETER_SPEED : DEFAULT_DIMINISH_SPEED)} min={0.5} max={60} onCommit={(speed) => set({ speed })} />
      )}
      {mode === 'diminish' && <Check label="Motion blur while counting" checked={style.motionBlur === true} onChange={(motionBlur) => set({ motionBlur })} />}
      <Check label="Pop on value change" checked={style.popOnChange === true} onChange={(popOnChange) => set({ popOnChange })} />
      <Num label="Pop scale (also used by Timeline pops)" value={style.popScale ?? DEFAULT_POP_SCALE} min={1} max={3} onCommit={(popScale) => set({ popScale })} />
      <p style={hintStyle}>The count only moves while the simulation runs. A Timeline cue (“Scale Pop”, “Scale Up & Hold”) can also pop this number.</p>
    </>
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
export const buttonStyle: CSSProperties = { flex: 1, fontSize: 12, fontWeight: 600, fontFamily: 'inherit', padding: '6px 8px', borderRadius: 5, border: `1px solid ${theme.borderStrong}`, background: theme.bgPanel2, color: theme.text1, cursor: 'pointer' };
const labelStyle: CSSProperties = { fontSize: 11, fontWeight: 600, color: theme.text2, display: 'block', marginBottom: 3 };
export const inputStyle: CSSProperties = { width: '100%', fontSize: 13, padding: '5px 7px', borderRadius: 5, border: `1px solid ${theme.borderStrong}`, background: theme.bgPanel2, color: theme.text1, boxSizing: 'border-box' };
export const hintStyle: CSSProperties = { fontSize: 11, color: theme.text3, lineHeight: 1.5, marginTop: -4, marginBottom: 10 };
export const headingStyle: CSSProperties = { fontSize: 11, fontWeight: 700, color: theme.text3, textTransform: 'uppercase', letterSpacing: 0.4, margin: '14px 0 8px' };
export const pairStyle: CSSProperties = { display: 'flex', gap: 8, alignItems: 'flex-end' };
