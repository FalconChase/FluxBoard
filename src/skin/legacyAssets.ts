import type { Mood } from '../core/nodes/mood';

/**
 * Art that has been removed, and what stands in for it. A board saved with an
 * old id opens with the replacement (and saves it under the new id).
 *
 * The cartoon Trader and Piggy bank went on 2026-12-12 (no cartoon art).
 */
export const LEGACY_CHARACTERS: Readonly<Record<string, string>> = {
  'builtin-trader': 'builtin-investor',
  'builtin-piggy': 'builtin-bank',
};

export const currentCharacterId = (id: string): string => LEGACY_CHARACTERS[id] ?? id;

/** The same for the separate pictures chosen per mood. */
export function currentSlots(slots: Partial<Record<Mood, string>>): Partial<Record<Mood, string>> {
  return Object.fromEntries(Object.entries(slots).map(([mood, id]) => [mood, currentCharacterId(id)]));
}
