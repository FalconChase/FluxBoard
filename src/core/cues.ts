/**
 * Timeline cues: setting changes made at a point in time. A cue never edits
 * the saved board. It writes a temporary override into runtime state, so
 * Reset (which clears runtime state) puts every setting back.
 *
 * The key a cue acts on is a node id, or `a:<annotation id>` for a character
 * placed on the canvas.
 */
import { commandSignals, withMarketCommand } from './market';
import type { RuntimeState } from './NodeRuntimeState';

export type CueTargetKind = 'orderbook' | 'agent' | 'power' | 'character' | 'number';

/** What a cue overrides. 'do' is a one-off action and overrides nothing. */
export type CueGroup = 'view' | 'style' | 'layout' | 'pace' | 'auto' | 'power' | 'mood' | 'do';

export const CUE_ACTIONS = [
  { id: 'view:ladder', kind: 'orderbook', heading: 'View', label: 'Ladder Only', short: 'Ladder Only' },
  { id: 'view:both', kind: 'orderbook', heading: 'View', label: 'Chart + Ladder', short: 'Chart + Ladder' },
  { id: 'style:blocks', kind: 'orderbook', heading: 'Ladder Style', label: 'Order Blocks', short: 'Blocks' },
  { id: 'style:bars', kind: 'orderbook', heading: 'Ladder Style', label: 'Bars', short: 'Bars' },
  { id: 'layout:vertical', kind: 'orderbook', heading: 'Ladder Layout', label: 'Vertical', short: 'Vertical' },
  { id: 'layout:horizontal', kind: 'orderbook', heading: 'Ladder Layout', label: 'Horizontal', short: 'Horizontal' },
  { id: 'pace:slow', kind: 'orderbook', heading: 'Pacing', label: 'Slow-Mo On', short: 'Slow-Mo' },
  { id: 'pace:normal', kind: 'orderbook', heading: 'Pacing', label: 'Normal Speed', short: 'Normal Speed' },
  { id: 'auto:on', kind: 'orderbook', heading: 'Automation', label: 'Auto On (all Agents)', short: 'Auto On' },
  { id: 'auto:off', kind: 'orderbook', heading: 'Automation', label: 'Auto Off (all Agents)', short: 'Auto Off' },
  { id: 'do:step', kind: 'orderbook', heading: 'Automation', label: 'Step All', short: 'Step All' },
  { id: 'do:buy', kind: 'agent', heading: 'Order', label: 'Trigger Buy', short: 'Buy' },
  { id: 'do:sell', kind: 'agent', heading: 'Order', label: 'Trigger Sell', short: 'Sell' },
  { id: 'do:step', kind: 'agent', heading: 'Order', label: 'Step', short: 'Step' },
  { id: 'auto:on', kind: 'agent', heading: 'Automation', label: 'Auto On', short: 'Auto On' },
  { id: 'auto:off', kind: 'agent', heading: 'Automation', label: 'Auto Off', short: 'Auto Off' },
  { id: 'power:on', kind: 'power', heading: 'Switch', label: 'Switch On / Active', short: 'On' },
  { id: 'power:off', kind: 'power', heading: 'Switch', label: 'Switch Off / Hold', short: 'Hold' },
  { id: 'do:pop', kind: 'number', heading: 'Number Emphasis', label: 'Scale Pop (Punch)', short: 'Pop' },
  { id: 'do:pop-hold', kind: 'number', heading: 'Number Emphasis', label: 'Scale Up & Hold', short: 'Hold Scale' },
  { id: 'mood:auto', kind: 'character', heading: 'Mood', label: 'Mood: Auto', short: 'Auto mood' },
  { id: 'mood:neutral', kind: 'character', heading: 'Mood', label: 'Mood: Neutral', short: 'Neutral' },
  { id: 'mood:happy', kind: 'character', heading: 'Mood', label: 'Mood: Happy', short: 'Happy' },
  { id: 'mood:worried', kind: 'character', heading: 'Mood', label: 'Mood: Worried', short: 'Worried' },
  { id: 'mood:sad', kind: 'character', heading: 'Mood', label: 'Mood: Sad', short: 'Sad' },
] as const;

export type CueAction = (typeof CUE_ACTIONS)[number]['id'];

export const isCueAction = (v: unknown): v is CueAction => CUE_ACTIONS.some((a) => a.id === v);
export const cueGroup = (action: CueAction): CueGroup => action.slice(0, action.indexOf(':')) as CueGroup;
export const actionsFor = (kinds: readonly CueTargetKind[]) => CUE_ACTIONS.filter((a) => kinds.includes(a.kind));

export function cueActionInfo(action: CueAction, kinds: readonly CueTargetKind[] = []) {
  return CUE_ACTIONS.find((a) => a.id === action && kinds.includes(a.kind)) ?? CUE_ACTIONS.find((a) => a.id === action)!;
}

/** Settings an Order Book card takes from cues, over its own. */
export interface CueView {
  cardView?: 'ladder' | 'both';
  showDepth?: boolean;
  ladderStyle?: 'blocks' | 'bars';
  ladderLayout?: 'vertical' | 'horizontal';
}

export const cueView = (state: RuntimeState | undefined): CueView => (state?.cueView as CueView | undefined) ?? {};

/** The state of a cue's target once the cue has fired. */
export function applyCueAction(state: RuntimeState, action: CueAction): RuntimeState {
  const view = (patch: CueView): RuntimeState => ({ ...state, cueView: { ...cueView(state), ...patch } });
  switch (action) {
    case 'view:ladder':
      return view({ cardView: 'ladder' });
    case 'view:both':
      return view({ cardView: 'both', showDepth: true });
    case 'style:blocks':
      return view({ ladderStyle: 'blocks' });
    case 'style:bars':
      return view({ ladderStyle: 'bars' });
    case 'layout:vertical':
      return view({ ladderLayout: 'vertical' });
    case 'layout:horizontal':
      return view({ ladderLayout: 'horizontal' });
    case 'pace:slow':
      return withMarketCommand(state, 'slowOn');
    case 'pace:normal':
      return withMarketCommand(state, 'slowOff');
    case 'auto:on':
      return withMarketCommand(state, 'autoOn');
    case 'auto:off':
      return withMarketCommand(state, 'autoOff');
    case 'do:step':
      return withMarketCommand(state, 'trigger');
    case 'do:buy':
      return withMarketCommand(state, 'buy');
    case 'do:sell':
      return withMarketCommand(state, 'sell');
    case 'do:pop':
    case 'do:pop-hold':
      // The skin sees the bumped sequence on its next frame and plays the
      // pop once; Reset clears runtime state, which lets go of a hold.
      return { ...state, cuePopSeq: (Number(state.cuePopSeq) || 0) + 1, cuePopMode: action === 'do:pop-hold' ? 'hold' : 'punch' };
    case 'power:on':
      return { ...state, cueActive: true };
    case 'power:off':
      return { ...state, cueActive: false };
    default:
      return { ...state, cueMood: action.slice('mood:'.length) };
  }
}

function without(state: RuntimeState, key: string): RuntimeState {
  if (!(key in state)) return state;
  const next = { ...state };
  delete next[key];
  return next;
}

/** Hands one overridden setting back to the board's own. */
export function releaseCueGroup(state: RuntimeState, group: CueGroup): RuntimeState {
  if (group === 'view' || group === 'style' || group === 'layout') {
    if (!state.cueView) return state;
    const view = { ...cueView(state) };
    if (group === 'view') {
      delete view.cardView;
      delete view.showDepth;
    } else delete view[group === 'style' ? 'ladderStyle' : 'ladderLayout'];
    return Object.keys(view).length > 0 ? { ...state, cueView: view } : without(state, 'cueView');
  }
  if (group === 'pace') return without(state, 'paceCue');
  if (group === 'power') return without(state, 'cueActive');
  if (group === 'mood') return without(state, 'cueMood');
  if (group === 'auto') {
    const command = commandSignals(state);
    if (command.auto === undefined) return state;
    // A switch with no value: Agents fall back to the mode in Properties.
    return { ...state, command: { ...command, auto: undefined, autoSeq: command.autoSeq + 1 } };
  }
  return state;
}

/** A cue to be fired by the sim itself, once it has run `tick` ticks. */
export interface ScheduledCue {
  tick: number;
  key: string;
  action: CueAction;
}

export const ANNOTATION_KEY = 'a:';
