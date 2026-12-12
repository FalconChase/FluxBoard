import type { Mood } from '../core/nodes/mood';

/**
 * Art that has been removed, and what stands in for it. A saved board keeps
 * the id it was saved with and is only drawn with the stand-in, so a better
 * one can be chosen later.
 *
 * The cartoon Trader and Piggy bank went on 2026-12-12 (no cartoon art), and
 * the sketch people Investor, Saver, Founder and Sam the day after (every
 * person is now a jointed figure, each in its closest preset).
 */
export const LEGACY_CHARACTERS: Readonly<Record<string, string>> = {
  'builtin-trader': 'builtin-studio-analyst',
  'builtin-investor': 'builtin-studio-stand',
  'builtin-saver': 'builtin-studio-saver',
  'builtin-founder': 'builtin-studio-founder',
  // Sam was the everyday, empty-handed one: the editorial citizen.
  'builtin-sam': 'builtin-editorial-stand',
  'builtin-piggy': 'builtin-bank',
};

export const currentCharacterId = (id: string): string => LEGACY_CHARACTERS[id] ?? id;
