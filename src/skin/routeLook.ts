/** What an item looks like while it rides a route. The chambers' goods and
 * wages get a drawn icon each; a route or chamber can pick another. Purely
 * cosmetic: the item's own type, and so the simulation, is untouched. */
import { DEFAULT_OBJECT_TYPE_ID, MINI_OBJECT_TYPES, type ObjectRegistry, type ObjectTypeDef } from './ObjectRegistry';

const tile = (id: string): ObjectTypeDef => ({ ...MINI_OBJECT_TYPES[id]!, size: 8 });

/** Item types that had no picture of their own, so these apply everywhere. */
const ALWAYS: Record<string, string> = { crop: 'wheat', box: 'crate', product: 'gear' };
/** These already had a glyph, which boards without chambers keep. */
const BY_CHAMBER: Record<string, string> = { goods: 'crate', money: 'bill' };

/** Undefined when the item should look as its type always has. */
export function routeLook(
  registry: ObjectRegistry,
  item: { type: string; value?: number },
  route: { override?: string; chamber: boolean },
): ObjectTypeDef | undefined {
  if (route.override) return registry.resolve(route.override);
  // A type the user made or restyled keeps their look.
  if (item.type !== DEFAULT_OBJECT_TYPE_ID && registry.get(item.type)) return undefined;
  if (ALWAYS[item.type]) return tile(ALWAYS[item.type]!);
  if (!route.chamber) return undefined;
  if (BY_CHAMBER[item.type]) return tile(BY_CHAMBER[item.type]!);
  // Anything that would be a plain dot: money if it is worth something.
  if (registry.resolve(item.type).id === DEFAULT_OBJECT_TYPE_ID) return tile(item.value ? 'bill' : 'crate');
  return undefined;
}
