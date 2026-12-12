/**
 * What a character is doing, and how far into it.
 *
 * Priority: a Timeline cue, then the Camera Scene's action, then the
 * character's own default. None of them leaves the mood's posture showing.
 *
 * Pure: the answer depends only on the cues, the scenes and the time asked
 * about, so scrubbing, playing and exporting show the same frame.
 */

export const CHARACTER_ACTIONS = ['idle', 'walk', 'run', 'jump', 'dance', 'celebrate', 'think', 'point'] as const;
export type CharacterAction = (typeof CHARACTER_ACTIONS)[number];

export const ACTION_LABEL: Record<CharacterAction, string> = {
  idle: 'Idle',
  walk: 'Walk',
  run: 'Run',
  jump: 'Jump',
  dance: 'Dance',
  celebrate: 'Celebrate',
  think: 'Think',
  point: 'Point',
};

export const isCharacterAction = (v: unknown): v is CharacterAction => CHARACTER_ACTIONS.includes(v as CharacterAction);

/** These need the legs in view, so a node's badge stops cropping for them. */
export const isFullBodyAction = (a: CharacterAction | undefined): boolean => a === 'walk' || a === 'run' || a === 'jump' || a === 'dance';

/** How long an action cue lasts when it doesn't say. */
export const DEFAULT_ACTION_MS = 3000;
/** The cross-fade from one action to the next. */
export const ACTION_FADE_MS = 300;

export interface ActionCue {
  atSec: number;
  target: string;
  /** Only `do:<action>` entries count. */
  action: string;
  durationMs?: number;
}

export interface ActionSpan {
  startSec: number;
  endSec: number;
  layout?: { actions?: Record<string, CharacterAction> };
}

export interface ActionSources {
  cues: readonly ActionCue[];
  spans: readonly ActionSpan[];
  /** The character's cue key: a node id, or `a:<annotation id>`. */
  key: string;
  /** Its own default action. */
  fallback?: CharacterAction;
  /** The action of the scene picked for editing, while nothing is playing. */
  picked?: CharacterAction;
  /** Position on the Timeline; undefined when it is parked at 0:00. */
  timelineMs?: number;
  /** The clock a default action runs by when the Timeline is parked. */
  ambientMs: number;
}

export interface Playing {
  /** Undefined: the mood's posture. */
  action: CharacterAction | undefined;
  /** Time into the action's cycle. */
  ms: number;
  /** Not started by anything on the Timeline: neighbours may run out of step. */
  ambient: boolean;
}

export interface ActionState {
  to: Playing;
  /** Present while cross-fading. */
  from?: Playing;
  /** 0..1 from `from` to `to`. */
  t: number;
}

interface Pick {
  action: CharacterAction | undefined;
  /** When it took over, for the cross-fade. */
  since: number;
  /** Where its cycle starts. */
  origin: number;
  ambient: boolean;
}

const actionOf = (cueAction: string): CharacterAction | undefined => {
  const name = cueAction.startsWith('do:') ? cueAction.slice(3) : undefined;
  return isCharacterAction(name) ? name : undefined;
};

function pick(s: ActionSources, time: number): Pick {
  if (s.timelineMs === undefined) return { action: s.picked ?? s.fallback, since: -Infinity, origin: 0, ambient: !s.picked };

  let cue: { action: CharacterAction; start: number; end: number } | undefined;
  for (const c of s.cues) {
    if (c.target !== s.key) continue;
    const action = actionOf(c.action);
    const start = c.atSec * 1000;
    if (!action || start > time || (cue && start < cue.start)) continue;
    cue = { action, start, end: start + (c.durationMs ?? DEFAULT_ACTION_MS) };
  }
  if (cue && time < cue.end) return { action: cue.action, since: cue.start, origin: cue.start, ambient: false };
  const freed = cue?.end ?? -Infinity;

  // The last scene's action holds once the scenes are over, as its layout does.
  let index = s.spans.findIndex((span) => span.endSec * 1000 > time);
  if (index < 0) index = s.spans.length - 1;
  const at = (i: number): CharacterAction | undefined => s.spans[i]?.layout?.actions?.[s.key];
  const scene = at(index);
  let first = index;
  while (first > 0 && at(first - 1) === scene) first--;
  const runStart = (s.spans[first]?.startSec ?? 0) * 1000;
  // A run that began with the first scene was never taken over from anything.
  const since = Math.max(first > 0 ? runStart : -Infinity, freed);
  if (scene) return { action: scene, since, origin: runStart, ambient: false };
  return { action: s.fallback, since, origin: 0, ambient: true };
}

export function resolveAction(s: ActionSources): ActionState {
  const time = s.timelineMs ?? s.ambientMs;
  const playing = (p: Pick): Playing => ({ action: p.action, ms: time - p.origin, ambient: p.ambient });
  const now = pick(s, time);
  const t = (time - now.since) / ACTION_FADE_MS;
  if (t >= 1) return { to: playing(now), t: 1 };
  const before = pick(s, now.since - 0.01);
  if (before.action === now.action && before.origin === now.origin) return { to: playing(now), t: 1 };
  return { to: playing(now), from: playing(before), t: Math.max(0, t) };
}
