import { describe, expect, it } from 'vitest';
import { burstSize, MAX_BURST } from '../nodes/burst';
import { salaryBehavior } from '../nodes/salary';
import { sourceBehavior } from '../nodes/source';
import type { EdgeDef, NodeDef } from '../types';
import { glowLane, glowOffset, glowStrength } from '../../skin/glowStream';

const edge = { id: 'e', source: 'n', target: 't', sourcePort: 0, targetPort: 0, flowRate: 0.2, active: true } as EdgeDef;
let next = 0;
const makeId = () => `i${next++}`;

describe('burst', () => {
  it('is 1 unless set, and capped', () => {
    expect(burstSize({})).toBe(1);
    expect(burstSize({ burst: 0 })).toBe(1);
    expect(burstSize({ burst: 999 })).toBe(MAX_BURST);
  });

  it('a Source releases that many packets, one behind another', () => {
    const node = { id: 'n', kind: 'source', config: { burst: 5, cooldown: 0 } } as unknown as NodeDef;
    const r = sourceBehavior.trySpawn!(node, { cooldownRemaining: 0 }, [edge], 1, makeId);
    const lags = r.actions.map((a) => (a.type === 'send' ? a.lag : undefined));
    expect(lags).toHaveLength(5);
    expect(new Set(lags).size).toBe(5);
    expect(r.newState.spawnedCount).toBe(5);
  });

  it('a spawn limit cuts the last burst short', () => {
    const node = { id: 'n', kind: 'source', config: { burst: 5, cooldown: 0, spawnLimitEnabled: true, spawnLimit: 3 } } as unknown as NodeDef;
    expect(sourceBehavior.trySpawn!(node, { cooldownRemaining: 0 }, [edge], 1, makeId).actions).toHaveLength(3);
  });

  it('a Salary splits the same money across the burst', () => {
    const node = { id: 'n', kind: 'salary', config: { amount: 100, burst: 3 } } as unknown as NodeDef;
    const r = salaryBehavior.trySpawn!(node, {}, [edge], 1, makeId);
    const values = r.actions.map((a) => (a.type === 'send' ? a.item.value! : 0));
    expect(values).toHaveLength(3);
    expect(values.reduce((a, b) => a + b, 0)).toBe(10000);
    expect(r.newState.paidCount).toBe(1);
  });
});

describe('glow strength', () => {
  it('is full on a quiet path and dims as it fills, never to nothing', () => {
    expect(glowStrength(1)).toBe(1);
    expect(glowStrength(48)).toBeCloseTo(0.5);
    expect(glowStrength(5000)).toBe(0.25);
  });
});

describe('glow lanes', () => {
  it('are stable, spread out, and meet at both ends', () => {
    expect(glowLane('item-7')).toBe(glowLane('item-7'));
    const lanes = Array.from({ length: 40 }, (_, i) => glowLane(`item-${i}`));
    expect(Math.max(...lanes)).toBeGreaterThan(0.5);
    expect(Math.min(...lanes)).toBeLessThan(-0.5);
    expect(lanes.every((l) => l >= -1 && l <= 1)).toBe(true);
    expect(glowOffset(1, 0, 10)).toBeCloseTo(0);
    expect(glowOffset(1, 1, 10)).toBeCloseTo(0);
    expect(glowOffset(1, 0.5, 10)).toBeCloseTo(10);
  });
});


describe('random output', () => {
  const run = (config: Record<string, unknown>, releases = 30) => {
    const node = { id: 'n', kind: 'source', config: { cooldown: 10, ...config } } as unknown as NodeDef;
    let state: Record<string, unknown> = {};
    return Array.from({ length: releases }, () => {
      const r = sourceBehavior.trySpawn!(node, { ...state, cooldownRemaining: 0 }, [edge], 1, makeId);
      state = r.newState;
      return { count: r.actions.length, wait: r.newState.cooldownRemaining as number };
    });
  };

  it('is fixed unless asked for', () => {
    expect(run({ burst: 3 }).every((r) => r.count === 3 && r.wait === 10)).toBe(true);
  });

  it('varies count and timing within the limits, and replays the same', () => {
    const config = { burst: 2, burstMax: 6, timingVariation: 50 };
    const a = run(config);
    expect(a).toEqual(run(config));
    expect(a).not.toEqual(run({ ...config, randomSeed: 2 }));
    expect(new Set(a.map((r) => r.count)).size).toBeGreaterThan(2);
    expect(a.every((r) => r.count >= 2 && r.count <= 6 && r.wait >= 5 && r.wait <= 15)).toBe(true);
  });

  it('a Salary can pay a different amount each time, still split exactly', () => {
    const node = { id: 'n', kind: 'salary', config: { amount: 100, burst: 3, amountVariation: 20 } } as unknown as NodeDef;
    const totals = [0, 1, 2, 3].map((paidCount) =>
      salaryBehavior.trySpawn!(node, { paidCount, pending: 1 }, [edge], 1, makeId)
        .actions.reduce((sum, a) => sum + (a.type === 'send' ? a.item.value! : 0), 0),
    );
    expect(new Set(totals).size).toBeGreaterThan(1);
    expect(totals.every((t) => t >= 8000 && t <= 12000)).toBe(true);
  });
});
