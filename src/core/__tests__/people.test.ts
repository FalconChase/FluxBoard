import { describe, expect, it } from 'vitest';
import type { RuntimeState } from '../NodeRuntimeState';
import { runRule, stationBalance, stationOutbox, stationSettings, SECTORS } from '../nodes/station';
import { stepPeople, type PeopleMap, type Workers } from '../people';
import type { NodeDef } from '../types';

const map: PeopleMap = {
  places: [{ id: 'home', ticks: 3 }, { id: 'farm', ticks: 4 }, { id: 'office', ticks: 4 }],
  links: [{ id: 'a', a: 'home', b: 'farm', ticks: 2 }, { id: 'b', a: 'farm', b: 'office', ticks: 2 }],
  workers: [{ id: 'w', home: 'home', tasks: ['farm', 'office'] }],
};

function run(ticks: number, balance = 100000) {
  const nodes: NodeDef[] = [
    { id: 'farm', kind: 'station', config: { sector: 'agricultural' } },
    { id: 'office', kind: 'station', config: { sector: 'office' } },
  ];
  const states: Record<string, RuntimeState> = { office: { balance } };
  const world = {
    getNode: (id: string) => nodes.find((n) => n.id === id),
    getState: (id: string) => states[id] ?? {},
    setState: (id: string, s: RuntimeState) => void (states[id] = s),
  };
  let workers: Workers = {};
  const visited: string[] = [];
  for (let t = 1; t <= ticks; t++) {
    workers = stepPeople(map, workers, world, t);
    const now = workers.w!.now;
    if (now.kind === 'work' && visited.at(-1) !== now.at) visited.push(now.at);
  }
  return { workers, states, visited };
}

describe('workers', () => {
  it('works each chamber in order, comes home, and goes again', () => {
    expect(run(40).visited.slice(0, 5)).toEqual(['home', 'farm', 'office', 'home', 'farm']);
  });

  it('runs a chamber rule once per finished shift', () => {
    const { states } = run(18);
    expect(stationOutbox(states.farm!)).toEqual([{ type: 'crop' }]);
    expect(stationOutbox(states.office!)).toEqual([{ type: 'money', value: 10000 }]);
    expect(stationBalance(states.office!)).toBe(90000);
  });

  it('produces nothing when the input is short', () => {
    expect(stationOutbox(run(18, 0).states.office ?? {})).toEqual([]);
  });

  it('is identical from one run to the next', () => {
    expect(run(60)).toEqual(run(60));
  });
});

describe('sector rules', () => {
  it('gives every sector a rule that can run once supplied', () => {
    for (const { value } of SECTORS.filter((s) => s.value !== 'elevator' && s.value !== 'storage')) {
      expect(runRule({ sector: value }, { balance: 1_000_000, goods: 10 }), value).toBeDefined();
    }
  });

  it('keeps money in centavos and goods as counts', () => {
    expect(stationSettings({ sector: 'commercial' })).toMatchObject({ takeQty: 1, giveQty: 10000 });
  });
});
