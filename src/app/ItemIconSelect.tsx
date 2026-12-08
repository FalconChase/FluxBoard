import type { CSSProperties } from 'react';
import type { ObjectRegistry } from '../skin/ObjectRegistry';

const COMMON = ['wheat', 'crate', 'gear', 'bill', 'coin'];

/** "Item icon": what travels along a route; Automatic goes by the item. */
export function ItemIconSelect({ value, registry, style, onChange }: { value: string; registry: ObjectRegistry; style: CSSProperties; onChange: (id: string | undefined) => void }) {
  const types = registry.listWithEconomics();
  const option = (id: string) => (
    <option key={id} value={id}>
      {types.find((t) => t.id === id)?.name ?? id}
    </option>
  );
  return (
    <select value={value} style={style} onChange={(e) => onChange(e.target.value || undefined)}>
      <option value="">Automatic</option>
      <optgroup label="Common">{COMMON.map(option)}</optgroup>
      <optgroup label="All">{types.filter((t) => !COMMON.includes(t.id)).map((t) => option(t.id))}</optgroup>
    </select>
  );
}
