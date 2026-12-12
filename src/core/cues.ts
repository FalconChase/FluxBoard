/**
 * Timeline cues: setting changes made at a point in time. A cue never edits
 * the saved board. It writes a temporary override into runtime state, so
 * Reset (which clears runtime state) puts every setting back.
 *
 * The key a cue acts on is a node id, `a:<annotation id>` for a character
 * placed on the canvas, `e:<edge id>` for one path, WIPE_ALL for every item
 * in flight, or SIM_KEY for the simulation as a whole.
 */
import { commandSignals, withMarketCommand } from './market';
import type { RuntimeState } from './NodeRuntimeState';

export type CueTargetKind = 'orderbook' | 'agent' | 'power' | 'character' | 'sim' | 'emit' | 'node' | 'path' | 'board' | 'number' | 'fx' | 'tank' | 'reveal' | 'cascade' | 'actor';

/** What a cue overrides. 'do' is a one-off action and overrides nothing. */
export type CueGroup = 'view' | 'style' | 'layout' | 'pace' | 'auto' | 'power' | 'mood' | 'gesture' | 'speed' | 'do';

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
  { id: 'gesture:agree', kind: 'character', heading: 'Gesture (one-shot)', label: 'Gesture: Agree (nod)', short: 'Agree' },
  { id: 'gesture:disagree', kind: 'character', heading: 'Gesture (one-shot)', label: 'Gesture: Disagree (head shake)', short: 'Disagree' },
  { id: 'speed:1', kind: 'sim', heading: 'Simulation Speed', label: '1x (Normal)', short: 'Speed 1x' },
  { id: 'speed:2', kind: 'sim', heading: 'Simulation Speed', label: '2x', short: 'Speed 2x' },
  { id: 'speed:3', kind: 'sim', heading: 'Simulation Speed', label: '3x', short: 'Speed 3x' },
  { id: 'speed:4', kind: 'sim', heading: 'Simulation Speed', label: '4x', short: 'Speed 4x' },
  { id: 'speed:5', kind: 'sim', heading: 'Simulation Speed', label: '5x', short: 'Speed 5x' },
  // Slow motion: the whole board (packets, Agents, charts) slows together.
  // Listed after 5x so the action a new Speed cue starts on stays 1x.
  { id: 'speed:0.5', kind: 'sim', heading: 'Simulation Speed', label: '0.5x (Slow)', short: 'Speed 0.5x' },
  { id: 'speed:0.25', kind: 'sim', heading: 'Simulation Speed', label: '0.25x (Slower)', short: 'Speed 0.25x' },
  { id: 'speed:0.2', kind: 'sim', heading: 'Simulation Speed', label: '0.2x (Very Slow)', short: 'Speed 0.2x' },
  { id: 'speed:0.1', kind: 'sim', heading: 'Simulation Speed', label: '0.1x (Slowest)', short: 'Speed 0.1x' },
  // Last, so the actions a new cue starts on stay what they were.
  { id: 'do:emit', kind: 'emit', heading: 'Trigger', label: 'Fire Item (trigger / emit)', short: 'Fire' },
  { id: 'do:burst', kind: 'emit', heading: 'Trigger', label: 'Fire Burst (3 items)', short: 'Burst' },
  { id: 'do:wipe', kind: 'node', heading: 'Clear', label: 'Clear Packets on its paths', short: 'Wipe' },
  { id: 'do:reset', kind: 'node', heading: 'Clear', label: 'Clear Packets + Reset Node (balance 0)', short: 'Reset node' },
  { id: 'do:wipe', kind: 'path', heading: 'Clear', label: 'Clear Packets', short: 'Wipe' },
  { id: 'do:wipe', kind: 'board', heading: 'Clear', label: 'Clear Packets (all paths)', short: 'Wipe all' },
  { id: 'do:rate', kind: 'fx', heading: 'Exchange Rate', label: 'Set Rate to…', short: 'Rate' },
  { id: 'do:break', kind: 'fx', heading: 'Exchange Rate', label: 'Break the Peg', short: 'Break peg' },
  { id: 'do:level', kind: 'tank', heading: 'Tank', label: 'Set Level to…', short: 'Level' },
  // What is drawn, not how the sim runs: worked out in reveal.ts.
  { id: 'do:reveal', kind: 'reveal', heading: 'Appear / Disappear', label: 'Reveal (draw on / pop in)', short: 'Reveal' },
  { id: 'do:hide', kind: 'reveal', heading: 'Appear / Disappear', label: 'Hide (retract / fade out)', short: 'Hide' },
  { id: 'do:cascade', kind: 'cascade', heading: 'Appear / Disappear', label: 'Cascade Reveal from here', short: 'Cascade' },
  // What a jointed figure does, not how the sim runs: worked out in actions.ts.
  { id: 'do:idle', kind: 'actor', heading: 'Action', label: 'Action: Idle', short: 'Idle' },
  { id: 'do:walk', kind: 'actor', heading: 'Action', label: 'Action: Walk', short: 'Walk' },
  { id: 'do:run', kind: 'actor', heading: 'Action', label: 'Action: Run', short: 'Run' },
  { id: 'do:jump', kind: 'actor', heading: 'Action', label: 'Action: Jump', short: 'Jump' },
  { id: 'do:dance', kind: 'actor', heading: 'Action', label: 'Action: Dance', short: 'Dance' },
  { id: 'do:celebrate', kind: 'actor', heading: 'Action', label: 'Action: Celebrate', short: 'Celebrate' },
  { id: 'do:think', kind: 'actor', heading: 'Action', label: 'Action: Think', short: 'Think' },
  { id: 'do:point', kind: 'actor', heading: 'Action', label: 'Action: Point', short: 'Point' },
] as const;

export type CueAction = (typeof CUE_ACTIONS)[number]['id'];

export const isCueAction = (v: unknown): v is CueAction => CUE_ACTIONS.some((a) => a.id === v);
export const cueGroup = (action: CueAction): CueGroup => action.slice(0, action.indexOf(':')) as CueGroup;
/** One-off groups fire once as the playhead crosses and leave nothing to release or replay. */
export const isOneShot = (group: CueGroup): boolean => group === 'do' || group === 'gesture';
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
export function applyCueAction(state: RuntimeState, action: CueAction, value?: number): RuntimeState {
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
    case 'speed:1':
    case 'speed:2':
    case 'speed:3':
    case 'speed:4':
    case 'speed:5':
    case 'speed:0.5':
    case 'speed:0.25':
    case 'speed:0.2':
    case 'speed:0.1':
      return { ...state, cueSpeed: speedOfAction(action) };
    case 'gesture:agree':
    case 'gesture:disagree':
      // `seq` lets the character tell a fresh gesture from one it already played.
      return { ...state, cueGesture: { kind: action.slice('gesture:'.length), seq: gestureSeq(state) + 1 } };
    case 'do:emit':
    case 'do:burst':
      return { ...state, emitQueue: queuedEmits(state) + (action === 'do:burst' ? BURST_ITEMS : 1) };
    case 'do:rate': {
      if (!(typeof value === 'number' && value > 0)) return state;
      // A rate given along with a break is where the broken peg lands.
      if (state.breakQueued === true) return { ...without(state, 'breakQueued'), broken: true, rate: value };
      return { ...state, rate: value };
    }
    case 'do:break':
      return { ...state, breakQueued: true };
    // Clearing acts on the items in flight, which the sim holds itself.
    case 'do:wipe':
    case 'do:reset':
    // Needs the tank's own settings: applied by the engine.
    case 'do:level':
    // Drawing only (reveal.ts).
    case 'do:reveal':
    case 'do:hide':
    case 'do:cascade':
    // Drawing only (actions.ts).
    case 'do:idle':
    case 'do:walk':
    case 'do:run':
    case 'do:jump':
    case 'do:dance':
    case 'do:celebrate':
    case 'do:think':
    case 'do:point':
      return state;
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
  if (group === 'gesture') return without(state, 'cueGesture');
  if (group === 'speed') return without(state, 'cueSpeed');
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
  /** The figure an action like Set Rate carries. */
  value?: number;
}

export const ANNOTATION_KEY = 'a:';
/** The simulation as a whole. Node ids never start with '@'. */
export const SIM_KEY = '@sim';
/** Every item in flight on every path. */
export const WIPE_ALL = '@all';
export const PATH_KEY = 'e:';

export const BURST_ITEMS = 3;
/** Items a Fire cue still owes; one leaves each tick. */
export const queuedEmits = (state: RuntimeState | undefined): number => (typeof state?.emitQueue === 'number' ? state.emitQueue : 0);

/** The speed a Simulation Speed action sets; undefined for any other. */
export const speedOfAction = (action: CueAction): number | undefined => (cueGroup(action) === 'speed' ? Number(action.slice('speed:'.length)) : undefined);

/** How many times normal speed the sim's clock runs. 1 unless a cue says so. */
export const simSpeed = (state: RuntimeState | undefined): number => (typeof state?.cueSpeed === 'number' && state.cueSpeed > 0 ? state.cueSpeed : 1);

export type GestureKind = 'agree' | 'disagree';
export interface CueGesture {
  kind: GestureKind;
  seq: number;
}
/** The latest gesture cue a character was given, if any. */
export const cueGesture = (state: RuntimeState | undefined): CueGesture | undefined => {
  const g = state?.cueGesture as CueGesture | undefined;
  return g && (g.kind === 'agree' || g.kind === 'disagree') && typeof g.seq === 'number' ? g : undefined;
};
const gestureSeq = (state: RuntimeState): number => cueGesture(state)?.seq ?? 0;
