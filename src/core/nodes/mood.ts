import { pesoToCentavos } from '../money';
import type { Market } from '../market';
import type { RuntimeState } from '../NodeRuntimeState';
import type { EdgeDef, EdgeId, NodeDef, NodeId } from '../types';
import { agentAccount } from './agent';
import { debtOverdue, debtOwed } from './debt';
import { marginView, type Liquidation } from './margin';
import { marketRoute } from './desk';

/**
 * Moods: how a character on the board feels about the money it watches.
 *
 * Nothing here changes the simulation. A mood is read from node state
 * (readMood), remembered across ticks (MoodTracker), and can be overridden
 * by hand or by a Command wire (state.moods, written by SimEngine).
 */

export const MOODS = ['neutral', 'happy', 'worried', 'sad'] as const;
export type Mood = (typeof MOODS)[number];
export type MoodSetting = 'auto' | Mood;

export const MOOD_LABEL: Record<Mood, string> = { neutral: 'Neutral', happy: 'Happy', worried: 'Worried', sad: 'Sad' };

export const isMood = (v: unknown): v is Mood => MOODS.includes(v as Mood);

/* ---------------------------------------------------------------- commands */

/** What a Command can tell a node's character. */
export const MOOD_VERBS = [
  { value: 'moodHappy', label: 'Mood: Happy' },
  { value: 'moodNeutral', label: 'Mood: Neutral' },
  { value: 'moodWorried', label: 'Mood: Worried' },
  { value: 'moodSad', label: 'Mood: Sad' },
  { value: 'moodAuto', label: 'Mood: back to Auto' },
] as const;
export type MoodVerb = (typeof MOOD_VERBS)[number]['value'];
export const isMoodVerb = (v: unknown): v is MoodVerb => MOOD_VERBS.some((o) => o.value === v);

const VERB_MOOD: Record<MoodVerb, Mood | 'auto'> = {
  moodHappy: 'happy',
  moodNeutral: 'neutral',
  moodWorried: 'worried',
  moodSad: 'sad',
  moodAuto: 'auto',
};
export const moodOfVerb = (verb: MoodVerb): Mood | 'auto' => VERB_MOOD[verb];

interface MoodHold {
  /** The Command's output edge. */
  by: EdgeId;
  mood: Mood;
}

const holdsOf = (state: RuntimeState): MoodHold[] => (state.moods as MoodHold[] | undefined) ?? [];

/** A node's state after the Command on edge `by` says `mood`: a mood to
 * show, null to let go of its own, or 'auto' to clear every Command's. */
export function withMood(state: RuntimeState, by: EdgeId, mood: Mood | 'auto' | null): RuntimeState {
  if (mood === 'auto') return { ...state, moods: [] };
  const rest = holdsOf(state).filter((h) => h.by !== by);
  return { ...state, moods: mood === null ? rest : [...rest, { by, mood }] };
}

/** The newest Command mood whose wire is still there. */
export function commandedMood(state: RuntimeState, isLive: (edge: EdgeId) => boolean): Mood | undefined {
  const holds = holdsOf(state);
  for (let i = holds.length - 1; i >= 0; i--) if (isLive(holds[i]!.by)) return holds[i]!.mood;
  return undefined;
}

/* ----------------------------------------------------------------- reading */

export interface MoodDeps {
  getNode: (id: NodeId) => NodeDef | undefined;
  getState: (id: NodeId) => RuntimeState | undefined;
  getInputEdges: (id: NodeId) => EdgeDef[];
  getOutputEdges: (id: NodeId) => EdgeDef[];
}

/** Node kinds with money (or a price) a character can react to. */
const REACTIVE_KINDS: readonly NodeDef['kind'][] = ['agent', 'account', 'yield', 'debt', 'orderbook'];
export const isReactiveKind = (kind: NodeDef['kind']): boolean => REACTIVE_KINDS.includes(kind);

/** The node a character on `nodeId` reacts to: that node if it has money of
 * its own, otherwise the first such node wired to it. */
export function moodSubject(nodeId: NodeId, deps: MoodDeps): NodeId | undefined {
  const node = deps.getNode(nodeId);
  if (!node) return undefined;
  if (isReactiveKind(node.kind)) return nodeId;
  const wired = [
    ...deps.getInputEdges(nodeId).map((e) => ({ e, other: e.source })),
    ...deps.getOutputEdges(nodeId).map((e) => ({ e, other: e.target })),
  ];
  for (const { e, other } of wired) {
    if (e.edgeKind === 'signal') continue;
    const kind = deps.getNode(other)?.kind;
    if (kind && isReactiveKind(kind)) return other;
  }
  return undefined;
}

export interface MoodReading {
  /** How things stand right now. */
  standing?: Mood;
  /** A number that only matters when it moves: up is a gain. */
  score?: number;
  /** Whether the score going down is bad news too. */
  fallHurts?: boolean;
  /** Money held, for the "under a quarter of its best" warning. */
  level?: number;
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Gains and losses within this share of the start are "steady". */
const EQUITY_BAND = 0.02;
/** Worried once the price is within this much of a forced sale. */
const NEAR_CALL = 1.15;

/** A goal in centavos: the character's own, or a Progress Graph's. */
function goalOf(nodeId: NodeId, deps: MoodDeps, ownGoal: number | undefined): number | undefined {
  if (ownGoal !== undefined && ownGoal > 0) return pesoToCentavos(ownGoal);
  for (const e of deps.getOutputEdges(nodeId)) {
    const target = deps.getNode(e.target);
    if (target?.kind === 'progress' && target.config.goalEnabled === true && num(target.config.goalAmount) > 0) {
      return pesoToCentavos(num(target.config.goalAmount));
    }
  }
  return undefined;
}

export function readMood(nodeId: NodeId, deps: MoodDeps, ownGoal?: number): MoodReading {
  const node = deps.getNode(nodeId);
  if (!node) return {};
  const state = deps.getState(nodeId) ?? {};

  if (node.kind === 'account' || node.kind === 'yield') {
    const balance = num(state.balance);
    const everFunded = num(state.totalIn) > 0 || num(state.paidCount) > 0;
    const reading: MoodReading = { score: num(state.totalIn), level: balance };
    const goal = goalOf(nodeId, deps, ownGoal);
    const waiting = Array.isArray(state.queue) && state.queue.length > 0;
    if (balance < 0 || (everFunded && balance === 0)) reading.standing = 'sad';
    else if (waiting) reading.standing = 'worried';
    else if (goal !== undefined && balance >= goal) reading.standing = 'happy';
    return reading;
  }

  if (node.kind === 'debt') {
    // Paying down is good news; owing more is not.
    const reading: MoodReading = { score: -debtOwed(state), fallHurts: true };
    if (debtOverdue(state) > 0) reading.standing = 'sad';
    return reading;
  }

  if (node.kind === 'orderbook') {
    const market = state.market as Market | undefined;
    if (!market || market.open <= 0) return {};
    const move = market.last / market.open - 1;
    return { standing: move <= -0.2 ? 'sad' : move <= -EQUITY_BAND ? 'worried' : move >= EQUITY_BAND ? 'happy' : undefined };
  }

  if (node.kind === 'agent') {
    if (state.liquidation as Liquidation | undefined) return { standing: 'sad' };
    const book = marketRoute(deps.getOutputEdges(nodeId), deps.getNode, deps.getOutputEdges)?.book;
    const market = book && (deps.getState(book.id)?.market as Market | undefined);
    if (!market) return {};
    const view = marginView(node, state, market, deps.getNode, deps.getState);
    const start = agentAccount(node.config, {});
    const base = start.cash + start.shares * market.open;
    if (view.called) return { standing: 'sad' };
    if (view.liqPrice !== undefined && market.last <= view.liqPrice * NEAR_CALL) return { standing: 'worried' };
    if (base <= 0) return {};
    if (view.equity <= 0) return { standing: 'sad' };
    const change = view.equity / base - 1;
    return { standing: change <= -EQUITY_BAND ? 'worried' : change >= EQUITY_BAND ? 'happy' : undefined };
  }

  return {};
}

/* ---------------------------------------------------------------- tracking */

/** How long a gain or a setback shows, in running (animation) time. */
export const MOOD_HOLD_MS = 1800;
/** Money under this share of the most it has held is worrying. */
export const LOW_SHARE = 0.25;

interface Track {
  tick: number;
  score: number | undefined;
  peak: number;
  gainAt: number;
  lossAt: number;
  mood: Mood | undefined;
  sinceMs: number;
}

const fresh = (tick: number): Track => ({ tick, score: undefined, peak: 0, gainAt: -Infinity, lossAt: -Infinity, mood: undefined, sinceMs: -Infinity });

/** Remembers what each character has seen. Times are the canvas's animation
 * clock, which only runs while the simulation does. */
export class MoodTracker {
  private tracks = new Map<string, Track>();

  private track(key: string, tick: number): Track {
    let t = this.tracks.get(key);
    // The sim went back (Reset, Record From Start): forget everything.
    if (!t || tick < t.tick) {
      t = fresh(tick);
      this.tracks.set(key, t);
    }
    t.tick = tick;
    return t;
  }

  /** The mood a reading calls for. Call once per frame. */
  auto(key: string, reading: MoodReading, tick: number, nowMs: number): Mood {
    const t = this.track(key, tick);
    if (reading.score !== undefined) {
      if (t.score !== undefined && reading.score > t.score) t.gainAt = nowMs;
      if (t.score !== undefined && reading.score < t.score && reading.fallHurts) t.lossAt = nowMs;
      t.score = reading.score;
    }
    if (reading.level !== undefined) t.peak = Math.max(t.peak, reading.level);
    if (reading.standing === 'sad') return 'sad';
    const gain = nowMs - t.gainAt < MOOD_HOLD_MS;
    const loss = nowMs - t.lossAt < MOOD_HOLD_MS;
    if (gain && (!loss || t.gainAt >= t.lossAt)) return 'happy';
    const low = reading.level !== undefined && t.peak > 0 && reading.level < t.peak * LOW_SHARE;
    if (loss || low || reading.standing === 'worried') return 'worried';
    return reading.standing ?? 'neutral';
  }

  /** Notes the mood being shown; returns when it began (-Infinity when it
   * was there from the start, or changed while the clock stood still). */
  since(key: string, mood: Mood, tick: number, nowMs: number, running: boolean): number {
    const t = this.track(key, tick);
    if (t.mood !== mood) {
      t.sinceMs = t.mood !== undefined && running ? nowMs : -Infinity;
      t.mood = mood;
    }
    return t.sinceMs;
  }

  clear(): void {
    this.tracks.clear();
  }
}
