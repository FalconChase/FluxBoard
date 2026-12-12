import type { Mood } from '../core/nodes/mood';

/**
 * Art that has been removed, and what stands in for it. A saved board keeps
 * the id it was saved with and is only drawn with the stand-in, so a better
 * one can be chosen later.
 *
 * The cartoon Trader and Piggy bank went on 2026-12-12 (no cartoon art), and
 * the sketch people Investor, Saver, Founder and Sam the day after (every
 * person is now a jointed figure).
 */
export const LEGACY_CHARACTERS: Readonly<Record<string, string>> = {
  'builtin-trader': 'builtin-line-stand',
  'builtin-investor': 'builtin-line-stand',
  'builtin-saver': 'builtin-line-stand',
  'builtin-founder': 'builtin-line-stand',
  'builtin-sam': 'builtin-line-stand',
  'builtin-piggy': 'builtin-bank',
};

export const currentCharacterId = (id: string): string => LEGACY_CHARACTERS[id] ?? id;
