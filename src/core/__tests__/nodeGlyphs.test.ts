import { describe, expect, it } from 'vitest';
import { NODE_RADIUS } from '../../floor/floorLayout';
import { annotationIcons } from '../../skin/annotationIcons';
import { defaultNodeGlyph } from '../../skin/nodeGlyphs';
import { nodeSkinDefaults } from '../../skin/nodeSkin';
import { CURRENCIES } from '../money';
import type { NodeDef, NodeKind } from '../types';

const node = (kind: NodeKind, config: Record<string, unknown> = {}) => ({ id: 'n', kind, config }) as unknown as NodeDef;

describe('automatic node glyphs', () => {
  it('cover every kind of node, with a glyph that exists', () => {
    for (const kind of Object.keys(nodeSkinDefaults) as NodeKind[]) {
      const g = defaultNodeGlyph(node(kind));
      expect(g.size).toBeGreaterThanOrEqual(NODE_RADIUS * 2);
      if (g.icon) expect(annotationIcons[g.icon]).toBeTypeOf('function');
    }
  });

  it('follow the currency a Salary pays and the item a Source sends', () => {
    for (const c of CURRENCIES) expect(annotationIcons[defaultNodeGlyph(node('salary', { currencyLabel: c.value })).icon!]).toBeTypeOf('function');
    expect(defaultNodeGlyph(node('source', { itemType: 'bill' })).icon).toBe('banknote');
    expect(defaultNodeGlyph(node('source', { itemType: 'toString' })).icon).toBe('goods');
  });
});
