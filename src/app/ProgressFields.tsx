import { useEffect, useState } from 'react';
import type { GraphModel } from '../core/GraphModel';
import { MARKET_UNITS } from '../core/market';
import { collectorStrands } from '../core/nodes/collector';
import { MAX_DAYS, MAX_TRACKED, progressHistory } from '../core/nodes/progress';
import { AXIS_UNITS, scaleModeOf, scaleRatioOf, COLUMN_WIDTH, MAX_COLUMNS, axisUnitOf, periodOf, startDateOf, viewUntilOf, autoPeriodOf, cardThemeOf, freezeColumnOf, MAX_MARKERS, MAX_PORTS, MAX_SECTIONS, PORT_METRICS, SECTION_HEIGHT, SECTION_LOOKS, columnWidthOf, graphMarkersOf, graphPortsOf, graphSectionsOf, migrateToPorts, portLabel, portsModeOf, portsOpenOf, sectionsModeOf, showPlayheadOf, windowPeriodsOf, withNewPort, withNewSection, withoutPort, wouldCreateCycle, type GraphMarker, type GraphPort, type ProjectAxis, type GraphSection, type PortMetric } from '../core/nodes/progressSections';
import type { RuntimeState } from '../core/NodeRuntimeState';
import type { NodeDef, NodeId } from '../core/types';
import { CARD_LIMITS, cardSideOf } from '../skin/marketSkin';
import { nodeKindLabel } from '../skin/nodeSkin';
import { FLOW_PERIODS, PROGRESS_STYLES, WINDOW_CHOICES, formatAmount, progressStyleOf, progressSeries, progressSymbol, windowDaysOf, type SeriesStyle } from '../skin/progressSkin';
import { numberStyleOf } from '../skin/numberAnimator';
import type { SkinConfig } from '../skin/SkinConfig';
import { InfoTip } from './InfoTip';
import { Check, Num, NumberStyleFields, Row, buttonStyle, headingStyle, hintStyle, inputStyle, pairStyle } from './MarketFields';
import { theme } from './theme';

const METRIC_LABELS: Record<PortMetric, string> = {
  value: 'Balance / value',
  inflow: 'Money in',
  outflow: 'Money out',
  net: 'Net (in − out)',
};

/** Ready-made fixed ratios for the whole graph (money units per unit of height). */
const SCALE_PRESETS: readonly number[] = [1, 10, 100, 1000, 10000, 100000];

/** Properties for the Progress / Balance Graph node. */
export function ProgressFields({
  node,
  graph,
  skinConfig,
  getNodeState,
  projectPeriod = 1,
  projectAxis = {},
  onChange,
}: {
  node: NodeDef;
  graph: GraphModel;
  skinConfig: SkinConfig;
  getNodeState: (id: NodeId) => RuntimeState | undefined;
  /** The project's days per column (View tab). */
  projectPeriod?: number;
  /** The project's default axis labels (View tab). */
  projectAxis?: ProjectAxis;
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
  const symbol = progressSymbol(config, series.map((s) => graph.getNode(s.nodeId ?? s.id)!));
  const portsMode = portsModeOf(config);
  const ports = graphPortsOf(config);
  // The observer links into the graph, and what each one reads.
  const links = graph.inputEdges(node.id).filter((e) => e.active && e.edgeKind === 'signal');
  const linkName = (edgeId: string): string => {
    const source = graph.getNode(links.find((e) => e.id === edgeId)?.source ?? '');
    return source ? `${skinConfig.getNodeIcon(source.id)?.label?.trim() || nodeKindLabel(source.kind)} (${source.id})` : '';
  };
  const nodeName = (id: NodeId): string => {
    const n = graph.getNode(id);
    return n ? `${skinConfig.getNodeIcon(n.id)?.label?.trim() || nodeKindLabel(n.kind)} (${n.id})` : id;
  };
  /** The nodes a collector wire carries, when `edgeId` comes from one. */
  const strandsOf = (edgeId: string): NodeId[] | undefined => {
    const from = graph.getNode(links.find((e) => e.id === edgeId)?.source ?? '');
    return from?.kind === 'collector' ? collectorStrands(from.id, { node: (id) => graph.getNode(id), inputs: (id) => graph.inputEdges(id) }) : undefined;
  };
  const setPorts = (next: GraphPort[]): void => onChange({ ports: next });
  const setPort = (id: string, patch: Partial<GraphPort>): void => setPorts(ports.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  /** Plugs a link into one port; a link feeds only one port at a time. */
  const bindPort = (id: string, edgeId: string): void =>
    setPorts(ports.map((p) => (p.id === id ? { ...p, ...(edgeId ? { edgeId } : { edgeId: undefined }) } : p.edgeId === edgeId ? { ...p, edgeId: undefined } : p)));
  const portsOpen = portsOpenOf(config);
  const sectionsMode = sectionsModeOf(config);
  const sections = graphSectionsOf(config, ports);
  const markers = graphMarkersOf(config);
  const setSections = (next: GraphSection[]): void => onChange({ sections: next });
  const setSection = (id: string, patch: Partial<GraphSection>): void => setSections(sections.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const setMarkers = (next: GraphMarker[]): void => onChange({ markers: next });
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
      {!sectionsMode && (<>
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
      <InfoTip>A balance only rises while money comes in and nothing leaves: give the account payouts to see it spent.</InfoTip>
      </>)}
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

      {!sectionsMode && (<>
      <div style={headingStyle}>Goal line</div>
      <Check label="Add up the tracked figures in the title" checked={config.showTotal === true} onChange={(on) => onChange({ showTotal: on })} />
      <Check label="Show a goal / target line" checked={goalEnabled} onChange={(on) => onChange({ goalEnabled: on })} />
      {goalEnabled && (
        <>
          <Num label="Target amount" value={goalAmount} min={-Number.MAX_SAFE_INTEGER} onCommit={(v) => onChange({ goalAmount: v })} />
          <InfoTip>For a debt payoff, set 0. The header's % follows the first tracked series.</InfoTip>
        </>
      )}
      </>)}

      {portsMode && (
        <>
          <div style={{ ...headingStyle, display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              aria-label={portsOpen ? 'Collapse the ports' : 'Expand the ports'}
              aria-expanded={portsOpen}
              title={portsOpen ? 'Collapse the ports' : 'Expand the ports'}
              style={{ ...buttonStyle, flex: 'none', width: 24, height: 24, padding: 0, lineHeight: '20px', borderRadius: 12 }}
              onClick={() => onChange({ portsOpen: !portsOpen })}
            >
              {portsOpen ? '−' : '+'}
            </button>
            <span style={{ flex: 1 }}>
              Ports ({ports.length}/{MAX_PORTS})
            </span>
            <button
              type="button"
              style={{ ...buttonStyle, flex: 'none', padding: '3px 8px' }}
              disabled={ports.length >= MAX_PORTS}
              onClick={() => {
                const next = withNewPort(ports);
                if (next) onChange({ ports: next, portsOpen: true });
              }}
            >
              Add Port
            </button>
          </div>
          {portsOpen &&
            ports.map((port, i) => {
              const name = portLabel(port, i);
              const linked = port.edgeId && links.some((e) => e.id === port.edgeId) ? port.edgeId : '';
              return (
                <div key={port.id} style={{ marginBottom: 10 }}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <input
                      type="color"
                      aria-label={`Color of ${name}`}
                      value={port.color}
                      style={{ width: 30, height: 28, padding: 0, border: 'none', background: 'transparent', cursor: 'pointer', flexShrink: 0 }}
                      onChange={(e) => setPort(port.id, { color: e.target.value })}
                    />
                    <input aria-label={`Name of ${name}`} value={port.label ?? ''} placeholder={`Port ${i + 1}`} maxLength={24} style={inputStyle} onChange={(e) => setPort(port.id, { label: e.target.value })} />
                    <button
                      type="button"
                      aria-label={`Remove ${name}`}
                      title="Remove this port"
                      style={{ ...buttonStyle, flex: 'none', padding: '4px 9px' }}
                      onClick={() => onChange(withoutPort(config, port.id))}
                    >
                      ×
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                    <select aria-label={`Reading of ${name}`} value={port.metric} style={inputStyle} onChange={(e) => setPort(port.id, { metric: e.target.value as PortMetric })}>
                      {PORT_METRICS.map((m) => (
                        <option key={m} value={m}>
                          {METRIC_LABELS[m]}
                        </option>
                      ))}
                    </select>
                    <select aria-label={`Source of ${name}`} value={linked} style={inputStyle} onChange={(e) => bindPort(port.id, e.target.value)}>
                      <option value="">Not connected</option>
                      {links.map((e) => (
                        <option key={e.id} value={e.id}>
                          {linkName(e.id)}
                        </option>
                      ))}
                    </select>
                  </div>
                  {linked && strandsOf(linked) && (
                    <select aria-label={`Strand of ${name}`} value={port.via ?? ''} style={{ ...inputStyle, marginTop: 4 }} onChange={(e) => setPort(port.id, { via: e.target.value || undefined })}>
                      <option value="">Next strand in order</option>
                      {strandsOf(linked)!.map((id) => (
                        <option key={id} value={id}>
                          {nodeName(id)}
                        </option>
                      ))}
                    </select>
                  )}
                  {linked && (
                    <div style={{ fontSize: 11, color: theme.text3, marginTop: 3 }}>
                      reads {(() => {
                        const read = series.find((x) => x.id === port.id)?.nodeId;
                        return read && strandsOf(linked) ? nodeName(read) : linkName(linked);
                      })()}
                      {(() => {
                        const s = series.find((x) => x.id === port.id);
                        return s ? ` · now ${formatAmount(s.current, s.money ? symbol : '')}` : '';
                      })()}
                    </div>
                  )}
                </div>
              );
            })}
          {ports.length === 0 && <InfoTip>No ports yet: press Add Port, or draw a link from a node into this graph and it plugs into a port.</InfoTip>}
          <InfoTip>A port only reads: nothing is taken from the node. Draw a link from a node into this graph and it plugs into the first free port; the same node can fill several ports with different readings.</InfoTip>
          <div style={{ ...headingStyle, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ flex: 1 }}>
              Sections ({sections.length}/{MAX_SECTIONS})
            </span>
            <button
              type="button"
              style={{ ...buttonStyle, flex: 'none', padding: '3px 8px' }}
              disabled={sections.length >= MAX_SECTIONS}
              onClick={() => {
                const next = withNewSection(sections);
                if (next) setSections(next);
              }}
            >
              Add section
            </button>
          </div>
          {sections.length === 0 && <InfoTip>Add a section to draw this graph as bands on one shared time grid, each listening to the ports you choose, like CASH, SALES and OPEX.</InfoTip>}
          {sections.map((section) => (
            <div key={section.id} style={{ border: `1px solid ${theme.borderStrong}`, borderRadius: 6, padding: 8, marginBottom: 10 }}>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input aria-label="Section name" value={section.label} maxLength={24} style={inputStyle} onChange={(e) => setSection(section.id, { label: e.target.value })} />
                <button type="button" aria-label={`Remove ${section.label}`} title="Remove this section" style={{ ...buttonStyle, flex: 'none', padding: '4px 9px' }} onClick={() => setSections(sections.filter((s) => s.id !== section.id))}>
                  ×
                </button>
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                <select aria-label={`Shape of ${section.label}`} value={section.mode} style={inputStyle} onChange={(e) => setSection(section.id, e.target.value === 'area' ? { mode: 'area', ...(section.curve === 'smooth' ? { curve: 'straight' as const } : {}), ...(section.look === 'coins' || section.look === 'liquid' ? { look: 'plain' as const } : {}) } : { mode: e.target.value === 'stacked' ? 'stacked' : 'line' })}>
                  <option value="line">Line</option>
                  <option value="stacked">Color-stacked bands</option>
                  <option value="area">Stacked area (layers over time)</option>
                </select>
                {section.mode !== 'stacked' && (
                  <select aria-label={`Curve of ${section.label}`} value={section.curve} style={inputStyle} onChange={(e) => setSection(section.id, { curve: e.target.value === 'step' ? 'step' : e.target.value === 'straight' ? 'straight' : 'smooth' })}>
                    <option value="smooth">Smooth</option>
                    <option value="straight">Straight</option>
                    <option value="step">Stepped</option>
                  </select>
                )}
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                <select aria-label={`Look of ${section.label}`} value={section.mode === 'area' && (section.look === 'coins' || section.look === 'liquid') ? 'plain' : section.look} style={inputStyle} onChange={(e) => setSection(section.id, { look: SECTION_LOOKS.find((l) => l === e.target.value) ?? 'plain' })}>
                  <option value="plain">Look: plain</option>
                  {section.mode !== 'area' && <option value="coins">Look: coin stacks</option>}
                  {section.mode !== 'area' && <option value="liquid">Look: liquid cylinders</option>}
                  <option value="glow">Look: neon glow</option>
                </select>
              </div>
              {section.mode === 'area' && <InfoTip>Each port of this section is a layer, stacked from zero, so you can see how each cost changes. Their names show in a key under the card.</InfoTip>}
              {section.mode === 'line' && (section.look === 'coins' || section.look === 'liquid') && <InfoTip>Coins and liquid draw one column per period, from this section's total.</InfoTip>}
              <div style={{ ...pairStyle, marginTop: 6 }}>
                <Num label="Height" value={section.height} min={SECTION_HEIGHT.min} max={SECTION_HEIGHT.max} onCommit={(v) => setSection(section.id, { height: Math.round(v) })} />
                <div style={{ flex: 1, minWidth: 0, marginBottom: 10 }}>
                  <label style={{ fontSize: 11, color: theme.text3, display: 'block', marginBottom: 3 }}>Ratio (money per unit of height)</label>
                  <select aria-label={`Ratio of ${section.label}`} value={section.ratio === undefined ? 'auto' : 'set'} style={inputStyle} onChange={(e) => setSection(section.id, { ratio: e.target.value === 'auto' ? undefined : 50 })}>
                    <option value="auto">{scaleModeOf(config) === 'own' ? 'Auto (fits the figures)' : 'Follow the graph scale'}</option>
                    <option value="set">Set</option>
                  </select>
                </div>
              </div>
              {section.ratio !== undefined && <Num label="1 : N, N money units per unit of height" value={section.ratio} min={0.01} onCommit={(v) => setSection(section.id, { ratio: v })} />}
              <Check label="Running total (a balance built up from each period)" checked={section.accumulate} onChange={(on) => setSection(section.id, { accumulate: on, warnBelowZero: on })} />
              <Check label="Shade below zero and flag when it first happens" checked={section.warnBelowZero} onChange={(on) => setSection(section.id, { warnBelowZero: on })} />
              <Check label="Flatline when it falls to a limit" checked={section.stopAt !== undefined} onChange={(on) => setSection(section.id, { stopAt: on ? 0 : undefined })} />
              {section.stopAt !== undefined && (
                <>
                  <Num label="Limit (0 = runs out)" value={section.stopAt} min={-Number.MAX_SAFE_INTEGER} onCommit={(v) => setSection(section.id, { stopAt: v })} />
                  <InfoTip>The first time this section's figure falls to the limit (after having been above it), it holds there as a flat line for the rest of the run and that day is flagged red. The simulation and the other sections carry on.</InfoTip>
                </>
              )}
              <div style={{ fontSize: 11, color: theme.text3, margin: '4px 0 2px' }}>Listens to</div>
              {ports.length === 0 && <div style={{ fontSize: 11, color: theme.text3 }}>No ports yet.</div>}
              {ports.map((port, i) => (
                <label key={port.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: theme.text1, cursor: 'pointer', marginBottom: 2 }}>
                  <input type="checkbox" checked={section.ports.includes(port.id)} onChange={(e) => setSection(section.id, { ports: e.target.checked ? [...section.ports, port.id] : section.ports.filter((p) => p !== port.id) })} />
                  <span style={{ width: 10, height: 10, borderRadius: 5, background: port.color, flexShrink: 0 }} />
                  {portLabel(port, i)}
                </label>
              ))}
              <div style={{ fontSize: 11, color: theme.text3, margin: '6px 0 2px' }}>Formula over other sections</div>
              {section.ops.map((op, k) => (
                <div key={k} style={{ display: 'flex', gap: 6, marginBottom: 4 }}>
                  <select aria-label="Add or subtract" value={op.op} style={{ ...inputStyle, width: 70, flex: 'none' }} onChange={(e) => setSection(section.id, { ops: section.ops.map((o, j) => (j === k ? { ...o, op: e.target.value === 'subtract' ? 'subtract' : 'add' } : o)) })}>
                    <option value="add">+</option>
                    <option value="subtract">{'\u2212'}</option>
                  </select>
                  <select aria-label="Section used" value={op.section} style={inputStyle} onChange={(e) => setSection(section.id, { ops: section.ops.map((o, j) => (j === k ? { ...o, section: e.target.value } : o)) })}>
                    {sections
                      .filter((o) => o.id === op.section || (o.id !== section.id && !section.ops.some((x) => x.section === o.id) && !wouldCreateCycle(sections, section.id, o.id)))
                      .map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.label}
                        </option>
                      ))}
                  </select>
                  <button type="button" aria-label="Remove formula" style={{ ...buttonStyle, flex: 'none', padding: '4px 9px' }} onClick={() => setSection(section.id, { ops: section.ops.filter((_, j) => j !== k) })}>
                    ×
                  </button>
                </div>
              ))}
              {(() => {
                const usable = sections.find((o) => o.id !== section.id && !section.ops.some((x) => x.section === o.id) && !wouldCreateCycle(sections, section.id, o.id));
                return usable ? (
                  <button type="button" style={{ ...buttonStyle, flex: 'none', padding: '3px 8px' }} onClick={() => setSection(section.id, { ops: [...section.ops, { op: 'add', section: usable.id }] })}>
                    Add formula
                  </button>
                ) : null;
              })()}
            </div>
          ))}
          {sections.length > 0 && (
            <>
              <div style={headingStyle}>Grid</div>
              <div style={pairStyle}>
                <Num label="Column width" value={columnWidthOf(config)} min={COLUMN_WIDTH.min} max={COLUMN_WIDTH.max} onCommit={(v) => onChange({ columnWidth: Math.round(v) })} />
                <Num label="Latest periods shown (0 = auto)" value={windowPeriodsOf(config)} min={0} onCommit={(v) => onChange({ windowPeriods: Math.round(v) })} />
              </div>
              <Row label="Card look">
                <select aria-label="Card look" value={cardThemeOf(config)} style={inputStyle} onChange={(e) => onChange({ cardTheme: e.target.value === 'light' ? 'light' : 'dark' })}>
                  <option value="dark">Dark (glow)</option>
                  <option value="light">Light (minimal, white)</option>
                </select>
              </Row>
              <Row label="Period (days per column)">
                <select
                  aria-label="Period"
                  value={config.followProjectPeriod === false ? String(typeof config.period === 'number' ? config.period : 1) : 'project'}
                  style={inputStyle}
                  onChange={(e) => (e.target.value === 'project' ? onChange({ followProjectPeriod: true }) : onChange({ followProjectPeriod: false, period: Number(e.target.value) }))}
                >
                  <option value="project">Follow the project ({projectPeriod === 1 ? '1 day' : `${projectPeriod} days`})</option>
                  <option value="1">1 day</option>
                  <option value="7">7 days</option>
                  <option value="30">Month (30 days)</option>
                  <option value="90">Quarter (90 days)</option>
                  <option value="365">Year (365 days)</option>
                </select>
              </Row>
              <Row label="Scale of all sections">
                <select
                  aria-label="Scale of all sections"
                  value={scaleModeOf(config) === 'fixed' ? (SCALE_PRESETS.includes(scaleRatioOf(config)) ? String(scaleRatioOf(config)) : 'custom') : scaleModeOf(config)}
                  style={inputStyle}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === 'own' || v === 'shared') onChange({ scaleMode: v });
                    else if (v === 'custom') onChange({ scaleMode: 'fixed', scaleRatio: SCALE_PRESETS.includes(scaleRatioOf(config)) ? 5 : scaleRatioOf(config) });
                    else onChange({ scaleMode: 'fixed', scaleRatio: Number(v) });
                  }}
                >
                  <option value="own">Each section on its own (auto)</option>
                  <option value="shared">Shared, auto-fitted</option>
                  {SCALE_PRESETS.map((n) => (
                    <option key={n} value={String(n)}>
                      {`1 : ${n.toLocaleString('en-US')}`}
                    </option>
                  ))}
                  <option value="custom">Custom 1 : N …</option>
                </select>
              </Row>
              {scaleModeOf(config) === 'fixed' && !SCALE_PRESETS.includes(scaleRatioOf(config)) && <Num label="1 : N, N money units per unit of height (all sections)" value={scaleRatioOf(config)} min={0.01} onCommit={(v) => onChange({ scaleMode: 'fixed', scaleRatio: v })} />}
              <InfoTip>Each section on its own fits its own figures, so a small section can look as big as a large one. Shared draws every section at the same ratio, picked so the biggest just fits: sections then compare honestly. 1 : 1 and Custom fix the ratio for all of them; a figure past the top is cut off and marked. A section with its own ratio keeps it.</InfoTip>
              <Row label="Axis labels">
                <select aria-label="Axis labels" value={AXIS_UNITS.some((u) => u === config.axisUnit) ? String(config.axisUnit) : 'project'} style={inputStyle} onChange={(e) => onChange({ axisUnit: e.target.value === 'project' ? undefined : e.target.value })}>
                  <option value="project">Follow the project ({{ day: 'Days', week: 'Weeks', month: 'Months', year: 'Years', date: 'Dates' }[axisUnitOf({}, projectAxis)]})</option>
                  {AXIS_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {{ day: 'Days (1, 2, 3 …)', week: 'Weeks (W1, W2 …)', month: 'Months (M1, M2 …)', year: 'Years (Y1, Y2 …)', date: 'Dates (from a start date)' }[u]}
                    </option>
                  ))}
                </select>
              </Row>
              {axisUnitOf(config, projectAxis) === 'date' && (
                <Row label="Day 1 is on (start date)">
                  <input aria-label="Start date" type="date" style={inputStyle} value={startDateOf(config, projectAxis).toISOString().slice(0, 10)} onChange={(e) => e.target.value && onChange({ startDate: e.target.value })} />
                </Row>
              )}
              {(() => {
                const lastDay = progressHistory(getNodeState(node.id) ?? {}).days.slice(-1)[0] ?? 1;
                const until = viewUntilOf(config);
                const step = Math.max(1, (windowPeriodsOf(config) || 10) * periodOf(config, projectPeriod));
                return (
                  <>
                    <Num label={`Look back: show up to day (0 = now, day ${lastDay})`} value={until} min={0} onCommit={(v) => onChange({ viewUntil: Math.max(0, Math.round(v)) })} />
                    <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                      <button type="button" style={buttonStyle} onClick={() => onChange({ viewUntil: Math.max(1, (until || lastDay) - step) })}>◀ Earlier</button>
                      <button type="button" style={buttonStyle} disabled={until === 0} onClick={() => onChange({ viewUntil: until + step >= lastDay ? 0 : until + step })}>Later ▶</button>
                      <button type="button" style={buttonStyle} disabled={until === 0} onClick={() => onChange({ viewUntil: 0 })}>Back to now</button>
                    </div>
                    <InfoTip>The card shows only the record up to that day, so you can see what happened earlier. The simulation keeps running; the record is kept.</InfoTip>
                  </>
                );
              })()}
              <Check label={`Merge into longer periods past ${MAX_COLUMNS} columns`} checked={autoPeriodOf(config)} onChange={(on) => onChange({ autoPeriod: on })} />
              <InfoTip>Every section shares this period and column width, so the grid lines up. A period still filling up shows its latest figure. At most {MAX_COLUMNS} columns show: a long run merges week by week, then month, quarter and year; with merging off, only the latest {MAX_COLUMNS} columns show.</InfoTip>
              <Check label="Freeze the first column (names and scale) while the camera pans" checked={freezeColumnOf(config)} onChange={(on) => onChange({ freezeColumn: on })} />
              <Check label={'Show the "now" playhead'} checked={showPlayheadOf(config)} onChange={(on) => onChange({ showPlayhead: on })} />
              <InfoTip>A bright line at the day reached. In a camera scene set to Follow, pick this graph's playhead and the camera rides along it as the card grows.</InfoTip>
              <div style={{ ...headingStyle, display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ flex: 1 }}>
                  Event flags ({markers.length}/{MAX_MARKERS})
                </span>
                <button type="button" style={{ ...buttonStyle, flex: 'none', padding: '3px 8px' }} disabled={markers.length >= MAX_MARKERS} onClick={() => setMarkers([...markers, { day: Math.max(1, ...markers.map((m) => m.day)) + 1, label: 'Event', color: '#fbbf24' }])}>
                  Add flag
                </button>
              </div>
              {markers.map((m, k) => (
                <div key={k} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
                  <input type="color" aria-label="Flag color" value={m.color} style={{ width: 30, height: 28, padding: 0, border: 'none', background: 'transparent', cursor: 'pointer', flexShrink: 0 }} onChange={(e) => setMarkers(markers.map((x, j) => (j === k ? { ...x, color: e.target.value } : x)))} />
                  <input aria-label="Flag text" value={m.label} maxLength={32} style={inputStyle} onChange={(e) => setMarkers(markers.map((x, j) => (j === k ? { ...x, label: e.target.value } : x)))} />
                  <input aria-label="Flag day" type="number" min={1} value={m.day} style={{ ...inputStyle, width: 70, flex: 'none' }} onChange={(e) => setMarkers(markers.map((x, j) => (j === k ? { ...x, day: Math.max(1, Math.round(Number(e.target.value) || 1)) } : x)))} />
                  <button type="button" aria-label="Remove flag" style={{ ...buttonStyle, flex: 'none', padding: '4px 9px' }} onClick={() => setMarkers(markers.filter((_, j) => j !== k))}>
                    ×
                  </button>
                </div>
              ))}
              {markers.length > 0 && <InfoTip>A flag marks the period containing that calendar day, across every section.</InfoTip>}
            </>
          )}
        </>
      )}
      {!portsMode && (
        <>
          <div style={headingStyle}>Numbered ports</div>
          <InfoTip>Switch this graph to Port 1..N: more than three nodes, and a choice of reading per node (balance, money in, money out or net). The nodes it tracks now become Port 1, 2, 3 with their colors and names.</InfoTip>
          <button type="button" style={buttonStyle} onClick={() => onChange({ ports: graphPortsOf(migrateToPorts(config, links)) })}>
            Use numbered ports
          </button>
        </>
      )}
      {!portsMode && (
        <>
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
      <InfoTip>Tracking only reads: nothing is taken from the node. To stop, select its dashed link and delete it.</InfoTip>
        </>
      )}

      <div style={headingStyle}>Card</div>
      {!sectionsMode && (
      <Row label="Card position">
        <select aria-label="Card position" value={cardSideOf(config)} style={inputStyle} onChange={(e) => onChange({ cardSide: e.target.value })}>
          <option value="above">Above the node</option>
          <option value="below">Below the node</option>
          <option value="left">Left of the node</option>
          <option value="right">Right of the node</option>
        </select>
      </Row>
      )}
      {sectionsMode ? (
        <InfoTip>The card hangs under its node, as wide as its periods and as tall as its sections. Select the node, then drag the grips on the card: a section's lower edge sets its height, the bottom row sets the column width. Or type them above.</InfoTip>
      ) : (<>
      <div style={pairStyle}>
        <Num label="Width" value={width} min={CARD_LIMITS.minW} max={CARD_LIMITS.maxW} onCommit={(v) => onChange({ cardWidth: Math.round(v) })} />
        <Num label="Height" value={height} min={CARD_LIMITS.minH} max={CARD_LIMITS.maxH} onCommit={(v) => onChange({ cardHeight: Math.round(v) })} />
      </div>
      <InfoTip>Or drag the square at the card's outer corner while the node is selected.</InfoTip>
      </>)}
      <NumberStyleFields value={numberStyleOf(node.config.numberStyle)} onChange={(numberStyle) => onChange({ numberStyle })} />
    </div>
  );
}
