import { describe, it, expect, beforeEach } from 'vitest';
import { rules, DEFAULT_RULES, daySeconds } from './rules';
import { storesWith } from '../testing/storeFixtures';

beforeEach(() => Object.assign(rules, DEFAULT_RULES));

/** One store with a clock: the goods it begins with are not flows. */
function world() {
  const { stores, depots } = storesWith([{ amounts: { wood: 500 }, at: { x: 0, y: 0 } }]);
  stores.beginFlowHistory();
  const [store] = depots;
  const day = (n: number) => stores.tickUpkeep(daySeconds() * n, new Map());
  return { stores, store, day };
}

describe('the book a store keeps for the top bar (windowFlow)', () => {
  it('covers no days before the game has run, and the days there have been after', () => {
    const { store, day } = world();
    expect(store.windowFlow('wood').days).toBe(0);
    day(2.5);
    expect(store.windowFlow('wood').days).toBeCloseTo(2.5, 9);
    day(10);
    // never more than the window
    expect(store.windowFlow('wood').days).toBe(7);
  });

  it('keeps what building takes out of what is made and used', () => {
    const { store, day } = world();
    store.add('wood', 40);
    store.take('wood', 10);
    // a price paid and a site's delivery are construction
    store.take('wood', 60, false, true);
    day(1);
    const w = store.windowFlow('wood');
    expect(w.produced).toBe(40);
    expect(w.consumed).toBe(10);
    expect(w.built).toBe(60);
    expect(w.builtToday).toBe(0);
    // the old figures of `weeklyFlow` do not hold construction either
    expect(store.weeklyFlow('wood')).toEqual({ produced: 40, consumed: 10 });
  });

  it('counts what construction hands back against what it took, never as production', () => {
    const { store } = world();
    store.take('wood', 50, false, true);
    store.add('wood', 20, false, true);
    const w = store.windowFlow('wood');
    expect(w.built).toBe(30);
    expect(w.produced).toBe(0);
    // more handed back than taken in this window (a demolished old work): not below nothing
    store.add('wood', 100, false, true);
    expect(store.windowFlow('wood').built).toBe(0);
  });

  it('reports what was built in the calendar day the clock is in', () => {
    const { store, day } = world();
    store.take('wood', 25, false, true);
    expect(store.windowFlow('wood').builtToday).toBe(25);
    day(1.01);
    expect(store.windowFlow('wood').builtToday).toBe(0);
    expect(store.windowFlow('wood').built).toBe(25);
  });

  it('spend and refund book as construction when told to, and as use otherwise', () => {
    const { store } = world();
    expect(store.spend({ wood: 30 }, 1, true)).toBe(true);
    store.refund({ wood: 30 }, 0.5, true);
    expect(store.spend({ wood: 5 })).toBe(true);
    const w = store.windowFlow('wood');
    expect(w.built).toBe(15);
    expect(w.consumed).toBe(5);
    expect(w.produced).toBe(0);
  });

  it('a works store and a drawing store read the same book as their own store', () => {
    const { stores, store } = world();
    store.take('wood', 7, false, true);
    store.add('wood', 3);
    expect(stores.withGrid(store).windowFlow('wood')).toEqual(store.windowFlow('wood'));
    const drawn = stores.drawsFrom(store)!;
    expect(drawn.windowFlow('wood')).toEqual(store.windowFlow('wood'));
    // a take through the drawing store with the construction flag is booked as such
    drawn.take('wood', 4, false, true);
    expect(store.windowFlow('wood').built).toBe(11);
  });

  it('nets hauls: goods a train brought and took away cancel', () => {
    const { store } = world();
    store.add('wood', 30, true);
    store.take('wood', 10, true);
    const w = store.windowFlow('wood');
    expect(w.trainsIn).toBe(20);
    expect(w.trainsOut).toBe(0);
  });
});
