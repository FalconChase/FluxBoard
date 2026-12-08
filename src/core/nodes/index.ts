import type { NodeDef } from '../types';
import type { NodeBehavior } from './contract';
import { sourceBehavior } from './source';
import { sinkBehavior } from './sink';
import { distributorBehavior } from './distributor';
import { mergerBehavior } from './merger';
import { sorterBehavior } from './sorter';
import { mixerBehavior } from './mixer';
import { bufferBehavior } from './buffer';
import { gateBehavior } from './gate';
import { sensorBehavior } from './sensor';
import { counterBehavior } from './counter';
import { commandBehavior } from './command';
import { transformBehavior } from './transform';
import { timeBehavior } from './time';
import { operationBehavior } from './operation';
import { salaryBehavior } from './salary';
import { allocatorBehavior } from './allocator';
import { accountBehavior } from './account';
import { yieldBehavior } from './yield';
import { priceBehavior } from './price';
import { deductiveBehavior } from './deductive';
import { debtBehavior } from './debt';
import { agentBehavior } from './agent';
import { deskBehavior } from './desk';
import { orderBookBehavior } from './orderbook';
import { progressBehavior } from './progress';
import { fxBehavior } from './fx';
import { stationBehavior } from './station';
import { tankBehavior } from './tank';

export * from './contract';
export { hasSignalInput } from './gate';
export { watchedNodeIds } from './sensor';
export { defaultVerbForTargetKind, isMoodOnlyTarget } from './command';
export { resolveOperandEdges } from './operation';

/**
 * Node-kind behavior registry — SimEngine dispatches to this by
 * NodeDef.kind. Each kind's logic lives in its own file; this module
 * just assembles them (design doc §4.2, §4.3, §9 step 3).
 */
export const nodeHandlers: Partial<Record<NodeDef['kind'], NodeBehavior>> = {
  source: sourceBehavior,
  sink: sinkBehavior,
  distributor: distributorBehavior,
  merger: mergerBehavior,
  sorter: sorterBehavior,
  mixer: mixerBehavior,
  buffer: bufferBehavior,
  gate: gateBehavior,
  sensor: sensorBehavior,
  counter: counterBehavior,
  command: commandBehavior,
  transform: transformBehavior,
  time: timeBehavior,
  operation: operationBehavior,
  salary: salaryBehavior,
  allocator: allocatorBehavior,
  account: accountBehavior,
  yield: yieldBehavior,
  price: priceBehavior,
  deductive: deductiveBehavior,
  debt: debtBehavior,
  agent: agentBehavior,
  desk: deskBehavior,
  orderbook: orderBookBehavior,
  progress: progressBehavior,
  fx: fxBehavior,
  station: stationBehavior,
  tank: tankBehavior,
};
