/** The glyph every node wears until one is chosen for it: a badge big enough
 * to cover the node, sized by role (money holders large, control helpers
 * small). */
import { isCurrency } from '../core/money';
import type { NodeDef, NodeKind } from '../core/types';
import type { AnnotationIconKind } from './annotationIcons';

const LARGE = 64;
const MEDIUM = 54;
const SMALL = 46;

/** A kind with no icon here keeps its own symbol inside the badge: nothing in
 * the glyph list says "split", "merge" or "gate" as plainly. */
const GLYPHS: Record<NodeKind, { icon?: AnnotationIconKind; size: number }> = {
  source: { icon: 'goods', size: LARGE },
  salary: { icon: 'briefcase', size: LARGE },
  account: { icon: 'wallet', size: LARGE },
  debt: { icon: 'creditCard', size: LARGE },
  fx: { icon: 'moneyAlt', size: LARGE },
  tank: { icon: 'machineTank', size: LARGE },
  collector: { size: LARGE },
  station: { icon: 'money', size: LARGE },
  orderbook: { icon: 'bizBarChart', size: LARGE },
  price: { icon: 'trendUp', size: LARGE },
  sink: { icon: 'target', size: MEDIUM },
  buffer: { size: MEDIUM },
  distributor: { size: MEDIUM },
  merger: { size: MEDIUM },
  sorter: { size: MEDIUM },
  allocator: { size: MEDIUM },
  mixer: { size: MEDIUM },
  transform: { size: MEDIUM },
  operation: { size: MEDIUM },
  counter: { icon: 'calculator', size: MEDIUM },
  time: { icon: 'hourglass', size: MEDIUM },
  yield: { icon: 'piggyBank', size: MEDIUM },
  deductive: { icon: 'receipt', size: MEDIUM },
  agent: { icon: 'person', size: MEDIUM },
  desk: { icon: 'people', size: MEDIUM },
  progress: { size: MEDIUM },
  gate: { size: SMALL },
  sensor: { size: SMALL },
  command: { size: SMALL },
};

/** What a Source sends decides its glyph. */
const SENDS: Record<string, AnnotationIconKind> = {
  money: 'money',
  coin: 'coins',
  bill: 'banknote',
  paper: 'paperLine',
  contract: 'envelope',
  cattle: 'farm',
  pig: 'farm',
  chicken: 'farm',
  fish: 'food',
  rice: 'farm',
  wheat: 'farm',
  vegetable: 'farm',
  egg: 'farm',
  coffee: 'farm',
  bread: 'food',
  fruit: 'food',
  oil: 'factory',
  cookingOil: 'factory',
  petrol: 'factory',
  gas: 'factory',
  coal: 'factory',
  silver: 'bank',
  copper: 'factory',
  steel: 'factory',
  minerals: 'factory',
  diamond: 'bank',
  lithium: 'factory',
  gold: 'bank',
  clothing: 'factory',
  phone: 'factory',
  car: 'factory',
  repair: 'services',
  health: 'services',
  delivery: 'services',
  lesson: 'services',
};

export function defaultNodeGlyph(node: NodeDef): { icon?: AnnotationIconKind; size: number } {
  const glyph = GLYPHS[node.kind];
  const { currencyLabel, itemType } = node.config;
  // A Salary wears the coin of the currency it pays.
  if (node.kind === 'salary' && isCurrency(currencyLabel)) {
    return { ...glyph, icon: `coin${currencyLabel.charAt(0).toUpperCase()}${currencyLabel.slice(1)}` as AnnotationIconKind };
  }
  if (node.kind === 'source' && typeof itemType === 'string' && Object.hasOwn(SENDS, itemType)) {
    return { ...glyph, icon: SENDS[itemType] };
  }
  return glyph;
}
