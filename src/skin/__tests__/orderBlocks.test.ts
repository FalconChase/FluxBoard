import { describe, expect, it } from 'vitest';
import { MAX_TAPE, createMarket, marketSettings, submitOrder, cancelOrders, tickMarket, type Market, type Order } from '../../core/market';
import { FADE_MS, FLASH_MS, LadderAnimator, MAX_BLOCKS, POP_MS, SLIDE_MS, blockCount, chooseUnit, ladderSettings, niceUnit, type LadderView, type RungView } from '../orderBlocks';
import { cardLayout } from '../marketSkin';

const quiet = marketSettings({ simulator: false });

/** The book after some orders, as a new object like a sim tick makes. */
function after(m: Market, ...orders: Order[]): Market {
  const next = structuredClone(m);
  tickMarket(next, quiet);
  for (const order of orders) submitOrder(next, order);
  return next;
}

const empty = (): Market => createMarket(quiet, 'book');
const settings = ladderSettings({ blockUnits: 10 });
const rung = (view: LadderView, side: 'buy' | 'sell', price: number): RungView | undefined => view.rungs.find((r) => r.side === side && r.price === price);
const kinds = (view: LadderView, side: 'buy' | 'sell', price: number): string[] =>
  (rung(view, side, price)?.blocks ?? []).slice().sort((a, b) => a.index - b.index).map((b) => b.kind);

describe('block sizes', () => {
  it('rounds to 1, 2, 5, 10… and counts part blocks as blocks', () => {
    expect([0.4, 1.2, 3, 7, 40, 120].map(niceUnit)).toEqual([1, 2, 5, 10, 50, 200]);
    expect([0, 1, 10, 11].map((q) => blockCount(q, 10))).toEqual([0, 1, 1, 2]);
  });

  it('keeps a typical level to a handful of blocks, and holds the size while it still fits', () => {
    expect(chooseUnit([], undefined)).toBe(1);
    expect(chooseUnit([5], undefined)).toBe(1);
    expect(chooseUnit([100, 120, 90], undefined)).toBe(20);
    expect(chooseUnit([100, 120, 90], 50)).toBe(50);
    expect(chooseUnit([100, 120, 90], 1)).toBe(20);
  });

  it('defaults to vertical Order Blocks beside the chart', () => {
    expect(ladderSettings({})).toMatchObject({ style: 'blocks', layout: 'vertical', view: 'both', blockUnits: 0 });
    expect(ladderSettings({ ladderStyle: 'bars', ladderLayout: 'horizontal', cardView: 'ladder', ladderRungs: 99 })).toMatchObject({ style: 'bars', layout: 'horizontal', view: 'ladder', rungs: 8 });
  });
});

describe('card layout', () => {
  it('gives Ladder Only the whole card, and puts sideways rungs under the chart', () => {
    expect(cardLayout(400, 300, ladderSettings({ cardView: 'ladder' }), false)).toEqual({ chart: undefined, ladder: { x: 0, y: 48, w: 400, h: 252 } });
    expect(cardLayout(400, 300, ladderSettings({}), false).ladder).toBeUndefined();
    const side = cardLayout(400, 300, ladderSettings({}), true);
    expect(side.ladder!.x).toBe(side.chart!.w);
    const under = cardLayout(400, 300, ladderSettings({ ladderLayout: 'horizontal' }), true);
    expect(under.ladder!.w).toBe(400);
    expect(under.ladder!.y).toBeGreaterThanOrEqual(under.chart!.y + under.chart!.h);
  });
});

describe('the trade tape', () => {
  it('records each resting order eaten, and stays short', () => {
    let m = after(empty(), { owner: 'a', side: 'sell', qty: 5, limit: 10100 }, { owner: 'b', side: 'sell', qty: 5, limit: 10200 });
    m = after(m, { owner: 'c', side: 'buy', qty: 8 });
    expect(m.tape).toEqual([
      { n: 1, side: 'sell', price: 10100, qty: 5 },
      { n: 2, side: 'sell', price: 10200, qty: 3 },
    ]);
    for (let i = 0; i < MAX_TAPE + 20; i++) {
      submitOrder(m, { owner: 'a', side: 'sell', qty: 1, limit: 10100 });
      submitOrder(m, { owner: 'c', side: 'buy', qty: 1, limit: 10100 });
    }
    expect(m.tape).toHaveLength(MAX_TAPE);
  });
});

describe('ladder animation', () => {
  it('starts with the book already in place', () => {
    const view = new LadderAnimator().view('b', after(empty(), { owner: 'a', side: 'buy', qty: 25, limit: 9900 }), settings, 0);
    expect(kinds(view, 'buy', 9900)).toEqual(['rest', 'rest', 'rest']);
    expect(rung(view, 'buy', 9900)!.lastShare).toBeCloseTo(0.5);
  });

  it('slides new blocks into line one after another', () => {
    const ladder = new LadderAnimator();
    const m = empty();
    ladder.view('b', m, settings, 0);
    const next = after(m, { owner: 'a', side: 'buy', qty: 20, limit: 9900 });
    expect(kinds(ladder.view('b', next, settings, 100), 'buy', 9900)).toEqual(['arrive']);
    expect(kinds(ladder.view('b', next, settings, 200), 'buy', 9900)).toEqual(['arrive', 'arrive']);
    expect(kinds(ladder.view('b', next, settings, 200 + SLIDE_MS), 'buy', 9900)).toEqual(['rest', 'rest']);
  });

  it('eats blocks one by one, level after level, and walks the price with them', () => {
    const ladder = new LadderAnimator();
    const m = after(empty(), { owner: 'a', side: 'sell', qty: 20, limit: 10100 }, { owner: 'a', side: 'sell', qty: 20, limit: 10200 });
    ladder.view('b', m, settings, 0);
    const next = after(m, { owner: 'buyer', side: 'buy', qty: 30 });
    let view = ladder.view('b', next, settings, 1000);
    // The outermost block of the best price goes first; the rest wait.
    expect(kinds(view, 'sell', 10100)).toEqual(['rest', 'fill']);
    expect(kinds(view, 'sell', 10200)).toEqual(['rest', 'rest']);
    expect(view.price).toBe(10100);
    expect(rung(view, 'sell', 10100)!.hit).toBe(true);
    view = ladder.view('b', next, settings, 1100);
    expect(kinds(view, 'sell', 10100)).toEqual(['fill', 'fill']);
    expect(view.price).toBe(10100);
    view = ladder.view('b', next, settings, 1200);
    expect(kinds(view, 'sell', 10200)).toEqual(['rest', 'fill']);
    expect(view.price).toBe(10200);
    expect(view.direction).toBe(1);
    view = ladder.view('b', next, settings, 1200 + FLASH_MS + POP_MS + 400);
    // The emptied level is gone and the next one closes up to the best place.
    expect(rung(view, 'sell', 10100)).toBeUndefined();
    view = ladder.view('b', next, settings, 3000);
    expect(rung(view, 'sell', 10200)).toMatchObject({ rank: 0, qty: 10, hit: false });
    expect(kinds(view, 'sell', 10200)).toEqual(['rest']);
  });

  it('flashes the last block when a trade takes less than a block', () => {
    const ladder = new LadderAnimator();
    const m = after(empty(), { owner: 'a', side: 'buy', qty: 20, limit: 9900 });
    ladder.view('b', m, settings, 0);
    const view = ladder.view('b', after(m, { owner: 's', side: 'sell', qty: 2 }), settings, 500);
    expect(rung(view, 'buy', 9900)!.qty).toBe(18);
    expect(kinds(view, 'buy', 9900)).toEqual(['rest', 'nibble']);
  });

  it('fades cancelled blocks without moving the price', () => {
    const ladder = new LadderAnimator();
    const m = after(empty(), { owner: 'a', side: 'buy', qty: 20, limit: 9900 });
    ladder.view('b', m, settings, 0);
    const next = structuredClone(m);
    tickMarket(next, quiet);
    cancelOrders(next, 'a');
    let view = ladder.view('b', next, settings, 500);
    expect(kinds(view, 'buy', 9900)).toEqual(['cancel', 'cancel']);
    expect(view.price).toBe(m.last);
    view = ladder.view('b', next, settings, 500 + FADE_MS);
    expect(view.rungs).toEqual([]);
  });

  it('counts what does not fit as overflow', () => {
    const view = new LadderAnimator().view('b', after(empty(), { owner: 'whale', side: 'sell', qty: 600, limit: 10100 }), settings, 0);
    const level = rung(view, 'sell', 10100)!;
    expect(level.blocks).toHaveLength(MAX_BLOCKS);
    expect(level.overflow).toBe(60 - MAX_BLOCKS);
  });

  /** Eight sell blocks across two prices, then a buy that takes them all. */
  const sweep = () => {
    const before = after(empty(), { owner: 'a', side: 'sell', qty: 40, limit: 10100 }, { owner: 'a', side: 'sell', qty: 40, limit: 10200 });
    return { before, next: after(before, { owner: 'buyer', side: 'buy', qty: 80 }) };
  };
  const waiting = (view: LadderView): number => view.rungs.flatMap((r) => r.blocks).filter((b) => b.kind === 'rest').length;

  it('stretches the eating, flash and price walk by the pace', () => {
    for (const [pace, whole] of [[1, 600], [0.25, 2400], [0.1, 6000]] as const) {
      const { before, next } = sweep();
      const ladder = new LadderAnimator();
      ladder.view('b', before, settings, 0, true, pace);
      ladder.view('b', next, settings, 1000, true, pace);
      const half = ladder.view('b', next, settings, 1000 + whole / 2, true, pace);
      expect(waiting(half)).toBe(3);
      expect(half.price).toBe(10200);
      const last = ladder.view('b', next, settings, 1000 + (whole * 7) / 8 + 1, true, pace);
      expect(waiting(last)).toBe(0);
      // The last block is still popping, for FLASH + POP stretched the same way.
      const life = (FLASH_MS + POP_MS) / pace;
      expect(ladder.view('b', next, settings, 1000 + (whole * 7) / 8 + life - 5, true, pace).rungs).not.toEqual([]);
      expect(ladder.view('b', next, settings, 1000 + (whole * 7) / 8 + life + 5, true, pace).rungs).toEqual([]);
    }
  });

  it('reports a slowed block on the normal time scale', () => {
    const ladder = new LadderAnimator();
    const m = empty();
    ladder.view('b', m, settings, 0, true, 0.25);
    const next = after(m, { owner: 'a', side: 'buy', qty: 10, limit: 9900 });
    ladder.view('b', next, settings, 100, true, 0.25);
    expect(rung(ladder.view('b', next, settings, 500, true, 0.25), 'buy', 9900)!.blocks[0]).toMatchObject({ kind: 'arrive', age: 100 });
    expect(kinds(ladder.view('b', next, settings, 100 + SLIDE_MS * 4, true, 0.25), 'buy', 9900)).toEqual(['rest']);
  });

  it('queues a second slowed order behind the first, so no block is skipped', () => {
    const { before } = sweep();
    const first = after(before, { owner: 'buyer', side: 'buy', qty: 40 });
    const second = after(first, { owner: 'buyer', side: 'buy', qty: 20 });
    const ladder = new LadderAnimator();
    ladder.view('b', before, settings, 0, true, 0.25);
    ladder.view('b', first, settings, 1000, true, 0.25);
    const view = ladder.view('b', second, settings, 1100, true, 0.25);
    expect(kinds(view, 'sell', 10200)).toEqual(['rest', 'rest', 'rest', 'rest']);
    expect(view.price).toBe(10100);
  });

  it('just shows the book after a Reset or a change made on HOLD', () => {
    const ladder = new LadderAnimator();
    const m = after(empty(), { owner: 'a', side: 'buy', qty: 20, limit: 9900 });
    ladder.view('b', m, settings, 0);
    const held = after(m, { owner: 'a', side: 'buy', qty: 20, limit: 9800 });
    expect(kinds(ladder.view('b', held, settings, 0, false), 'buy', 9800)).toEqual(['rest', 'rest']);
    expect(ladder.view('b', empty(), settings, 0, false).rungs).toEqual([]);
  });
});
