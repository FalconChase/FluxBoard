import { DEFAULT_SEGMENT_COLORS, tankSettings } from '../core/nodes/tank';
import type { NodeDef } from '../core/types';
import { MARKET_ITEMS, MARKET_SHAPES } from '../skin/marketItems';
import { Num, Row, buttonStyle, hintStyle, inputStyle } from './MarketFields';

export function TankFields({ node, onChange }: { node: NodeDef; onChange: (fields: Record<string, unknown>) => void }) {
  const tank = tankSettings(node.config);
  const stacked = tank.mode === 'stacked';
  const colors = Object.entries(tank.segmentColors);
  const setColors = (next: [string, string][]) => onChange({ segmentColors: Object.fromEntries(next) });
  const countMode = (node.config.numberStyle as { countMode?: string } | undefined)?.countMode ?? 'odometer';
  const select = (label: string, value: string, key: string, options: [string, string][]) => (
    <Row label={label}>
      <select aria-label={label} value={value} style={inputStyle} onChange={(e) => onChange({ [key]: e.target.value })}>
        {options.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </Row>
  );
  const textRow = (label: string, key: string, value: string) => (
    <Row label={label}>
      <input aria-label={label} type="text" value={value} style={inputStyle} onChange={(e) => onChange({ [key]: e.target.value })} />
    </Row>
  );
  return (
    <>
      {select('Tank mode', tank.mode, 'tankMode', [['liquid', 'Liquid (glass)'], ['stacked', 'Stacked costs']])}
      {textRow('Title', 'title', typeof node.config.title === 'string' ? node.config.title : '')}
      <Num label="Capacity (top of the scale)" value={tank.capacity} min={0.01} max={1e9} onCommit={(capacity) => onChange({ capacity })} />
      <Num label="Starting level" value={tank.initialLevel} min={0} max={1e9} onCommit={(initialLevel) => onChange({ initialLevel })} />
      {textRow('Unit ($, ¢, mL…)', 'unitLabel', tank.unitLabel)}
      <Num label="Units per item (money adds its value)" value={tank.unitPerItem} min={0.01} max={1e9} onCommit={(unitPerItem) => onChange({ unitPerItem })} />
      <Num label="Send out every (s, 0 = hold)" value={tank.drainEvery} min={0} max={3600} onCommit={(drainEvery) => onChange({ drainEvery })} />
      <Num label="Units per item sent out" value={tank.drainAmount} min={0.01} max={1e9} onCommit={(drainAmount) => onChange({ drainAmount })} />
      <Row label={stacked ? 'Starting fill colour' : 'Liquid colour'}>
        <input aria-label="Fill colour" type="color" value={tank.fillColor} onChange={(e) => onChange({ fillColor: e.target.value })} />
      </Row>
      <Row label="Tick ruler">
        <input aria-label="Tick ruler" type="checkbox" checked={tank.showRuler} onChange={(e) => onChange({ showRuler: e.target.checked })} />
      </Row>
      <Row label="Number animation">
        <select aria-label="Number animation" value={countMode} style={inputStyle} onChange={(e) => onChange({ numberStyle: { countMode: e.target.value } })}>
          <option value="odometer">Odometer</option>
          <option value="diminish">Fast diminish</option>
          <option value="instant">Instant</option>
        </select>
      </Row>
      {stacked && (
        <>
          {select('Side silhouette', tank.silhouetteIcon, 'silhouetteIcon', [['', 'None'], ...MARKET_SHAPES.map((id): [string, string] => [id, MARKET_ITEMS[id].name])])}
          <p style={hintStyle}>Slices, bottom first: item type and colour.</p>
          {colors.map(([type, color], i) => (
            <div key={i} style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
              <input aria-label="Item type" type="text" value={type} style={inputStyle} onChange={(e) => setColors(colors.map((c, j) => (j === i ? [e.target.value, c[1]] : c)))} />
              <input aria-label="Slice colour" type="color" value={color} onChange={(e) => setColors(colors.map((c, j) => (j === i ? [c[0], e.target.value] : c)))} />
              <button type="button" style={buttonStyle} onClick={() => setColors(colors.filter((_, j) => j !== i))}>
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            style={buttonStyle}
            onClick={() => {
              const spare = Object.entries(DEFAULT_SEGMENT_COLORS).find(([type]) => !(type in tank.segmentColors));
              setColors([...colors, spare ?? [`type${colors.length + 1}`, '#6366f1']]);
            }}
          >
            + Add slice
          </button>
        </>
      )}
    </>
  );
}
