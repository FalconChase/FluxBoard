/** Bursts: one spawn or payday released as several packets in quick
 * succession. Their count, timing and amount can be randomised. The random
 * numbers come from the node, its seed and how many releases came before, so
 * a replay or a video export repeats the preview exactly. */
export const MAX_BURST = 60;
/** Path progress between one packet of a burst and the next. */
export const BURST_LAG = 0.045;

type Config = Record<string, unknown>;

export function burstSize(config: Config): number {
  const v = config.burst;
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(MAX_BURST, Math.max(1, Math.round(v))) : 1;
}

/** The most packets a release may have; the burst size = never random. */
export function burstMax(config: Config): number {
  return Math.max(burstSize(config), burstSize({ burst: config.burstMax }));
}

/** A "varies by" setting, stored as a percent, as 0..1. */
export function variation(config: Config, key: 'timingVariation' | 'amountVariation'): number {
  const v = config[key];
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, v)) / 100 : 0;
}

/** 0..1, the same for the same node, seed, release and purpose. */
export function roll(nodeId: string, config: Config, release: number, purpose: string): number {
  const seed = typeof config.randomSeed === 'number' ? Math.round(config.randomSeed) : 1;
  const text = `${nodeId}|${seed}|${release}|${purpose}`;
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** `value` moved up or down by at most `spread` (0..1) of itself. */
export function vary(value: number, spread: number, random: number): number {
  return value * (1 + (random * 2 - 1) * spread);
}

export function rolledBurst(nodeId: string, config: Config, release: number): number {
  const min = burstSize(config);
  return min + Math.floor(roll(nodeId, config, release, 'count') * (burstMax(config) - min + 1));
}

/** Where each packet of a release starts, as path progress behind the first.
 * Varied timing makes the gaps uneven, never zero. */
export function burstLags(nodeId: string, config: Config, release: number, count: number): number[] {
  const spread = variation(config, 'timingVariation') * 0.8;
  const lags: number[] = [];
  let lag = 0;
  for (let i = 0; i < count; i++) {
    lags.push(lag);
    lag += vary(BURST_LAG, spread, roll(nodeId, config, release, `gap${i}`));
  }
  return lags;
}
