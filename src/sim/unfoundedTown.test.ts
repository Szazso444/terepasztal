// On Normal a town has a store of its own once it is founded: until then its Townhouse takes nothing
// away from the common stock, which pays for the trains.
import { afterEach, describe, expect, it } from 'vitest';
import { rules, DEFAULT_RULES, modeRules } from './rules';
import { setGameMode, type GameMode } from './gameMode';
import { setSupplyMode } from './supply';
import { HOUSE_ID } from './houses';
import { line, simWorld, station, type SimWorld } from '../testing/simWorld';

afterEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setGameMode(undefined);
  setSupplyMode(undefined);
});

/** A depot and, beside it, a Townhouse with a lumber yard in its reach. */
function world(mode: GameMode) {
  Object.assign(rules, DEFAULT_RULES, modeRules(mode));
  const w = simWorld({ terrain: 'grass', size: 64, mode, supply: 'full' });
  line(w, 2, 30, 60);
  const depot = station(w, 'depot', 30, 24);
  const hall = station(w, 'town', 22, 29);
  const yard = station(w, 'lumber', 18, 29);
  const key = `town:${w.towns.byStation(hall.id)!.id}`;
  return { w, depot, hall, yard, key };
}
function house(w: SimWorld, x = 22, y = 33) {
  w.builder.free = true;
  const d = w.builder.placeDecor(x, y, HOUSE_ID, 0);
  w.builder.free = false;
  if (!d) throw new Error(`no house at ${x},${y}`);
  return d;
}
const warehouse = (w: SimWorld) => station(w, 'warehouse', 26, 29);

describe('a Townhouse without its town, on Normal', () => {
  it('has no store, and the works beside the depot go on with the common stock', () => {
    const { w, hall, yard, key } = world('normal');
    expect(w.stores.byKey(key)).toBeUndefined();
    expect(hall.dock).toBeNull();
    expect(w.stores.townStore(yard.x, yard.y)).toBeNull();
    expect(w.stores.worksSupplier(28, 28)).toBe(w.stores.global);
  });

  it('gets its store with the last of House and Warehouse, whichever comes last', () => {
    for (const first of ['house', 'warehouse'] as const) {
      const { w, hall, key } = world('normal');
      if (first === 'house') house(w);
      else warehouse(w);
      expect(w.stores.byKey(key), first).toBeUndefined();
      if (first === 'house') warehouse(w);
      else house(w);
      expect(w.stores.byKey(key)?.cap('wood'), first).toBeGreaterThan(0);
      expect(hall.dock, first).toBe(w.stores.byKey(key));
      expect(w.stores.townStore(hall.x, hall.y), first).toBe(w.stores.byKey(key));
    }
  });

  it('takes a lone Warehouse for a store of its own, and hands its goods to the town', () => {
    const { w, key } = world('normal');
    const wh = warehouse(w);
    const own = w.stores.byKey(`st:${wh.id}`)!;
    expect(wh.dock).toBe(own);
    own.amounts.set('wood', 40);
    house(w);
    expect(w.stores.byKey(`st:${wh.id}`)).toBeUndefined();
    expect(w.stores.byKey(key)!.get('wood')).toBe(40);
  });
});

describe('a town that loses its last House', () => {
  /** A founded town with 50 wood that loses its House. */
  function lost() {
    const at = world('normal');
    warehouse(at.w);
    const d = house(at.w);
    at.w.stores.byKey(at.key)!.amounts.set('wood', 50);
    at.w.builder.dropDecor(d);
    return at;
  }

  it('keeps its goods at the Townhouse for a train, out of the common stock, and takes no more', () => {
    const { w, hall, yard, key } = lost();
    const left = w.stores.byKey(key)!;
    expect(left.get('wood')).toBe(50);
    expect(w.stores.global.get('wood')).toBe(0);
    expect(hall.dock).toBe(left);
    expect(hall.roomFor('wood')).toBe(0);
    expect(w.stores.townStore(yard.x, yard.y)).toBeNull();
    expect(w.stores.nearest(yard.x, yard.y)).not.toContain(left);
  });

  it('keeps them through a save and a load', () => {
    const { w, key } = lost();
    w.stores.load(w.stores.toJSON());
    expect(w.stores.byKey(key)!.get('wood')).toBe(50);
    expect(w.stores.global.get('wood')).toBe(0);
  });

  it('has no store left once the goods are gone', () => {
    const { w, key } = lost();
    w.stores.byKey(key)!.amounts.set('wood', 0);
    w.stores.refresh();
    expect(w.stores.byKey(key)).toBeUndefined();
  });
});

it('changes nothing on Hard, where there is no common stock: the Townhouse is a store at once', () => {
  const { w, hall, key } = world('hard');
  expect(hall.dock).toBe(w.stores.byKey(key));
  expect(w.stores.byKey(key)!.cap('wood')).toBeGreaterThan(0);
});

it('tells the player once, when the town opens its store', () => {
  const { w } = world('normal');
  const said: string[] = [];
  w.stores.onMessage = (m) => said.push(m);
  house(w);
  expect(said).toEqual([]);
  warehouse(w);
  w.stores.refresh();
  expect(said).toHaveLength(1);
});
