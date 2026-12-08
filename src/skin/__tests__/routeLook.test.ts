import { describe, expect, it } from 'vitest';
import { ObjectRegistry } from '../ObjectRegistry';
import { routeLook } from '../routeLook';

const registry = new ObjectRegistry();
const look = (type: string, value?: number, chamber = true, override?: string) => routeLook(registry, { type, value }, { chamber, override })?.shape;

describe('route icons', () => {
  it('gives each of the chambers\' goods and wages its own picture', () => {
    expect([look('crop'), look('box'), look('product'), look('money', 500)]).toEqual(['wheat', 'crate', 'gear', 'bill']);
    expect(look('item', 500)).toBe('bill');
    expect(look('item')).toBe('crate');
  });

  it('leaves boards without chambers as they were', () => {
    expect(look('item', 500, false)).toBeUndefined();
    expect(look('money', 500, false)).toBeUndefined();
  });

  it('lets a route pick the icon', () => {
    expect(look('crop', undefined, true, 'coin')).toBe('coin');
  });
});
