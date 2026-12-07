import { describe, expect, it } from 'vitest';
import { MARKET_ITEMS, MARKET_SHAPES } from '../marketItems';
import { ECONOMICS_OBJECT_TYPES, ObjectRegistry } from '../ObjectRegistry';

describe('market items', () => {
  const registry = new ObjectRegistry();

  it('are all pickable, under a heading, and draw as themselves', () => {
    const listed = registry.listWithEconomics();
    for (const id of MARKET_SHAPES) {
      expect(listed.find((t) => t.id === id)?.group).toBe(MARKET_ITEMS[id].group);
      expect(registry.resolve(id).shape).toBe(id);
    }
  });

  it('leave the existing Goods and Services types as they were', () => {
    expect(registry.resolve('goods')).toBe(ECONOMICS_OBJECT_TYPES.goods);
    expect(registry.resolve('services')).toBe(ECONOMICS_OBJECT_TYPES.services);
  });
});
