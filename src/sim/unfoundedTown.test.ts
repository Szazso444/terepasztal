// On Normal what is made in a town's reach is the town's once it is founded: until then it stays with
// the common stock, which pays for the trains.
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
  it('takes nothing that is made around it: works beside the depot keep to the common stock', () => {
    const { w, yard } = world('normal');
    expect(w.stores.townStore(yard.x, yard.y)).toBeNull();
    expect(yard.outlet).toBeNull();
    expect(w.stores.worksSupplier(28, 28)).toBe(w.stores.global);
  });

  it('still takes what a train sets down, so that no train is stuck with its load', () => {
    const { w, hall, key } = world('normal');
    expect(hall.dock).toBe(w.stores.byKey(key));
    expect(hall.roomFor('wood')).toBeGreaterThan(0);
  });

  it('is no store for a works far from every depot: that one needs a Warehouse', () => {
    const { w } = world('normal');
    expect(w.stores.worksSupplier(8, 34)).toBeNull();
    const wh = warehouse(w);
    expect(w.stores.worksSupplier(8, 34)).toBe(wh.dock);
  });

  it('takes over the land around it with the last of House and Warehouse, whichever that is', () => {
    for (const first of ['house', 'warehouse'] as const) {
      const { w, yard, key } = world('normal');
      if (first === 'house') house(w);
      else warehouse(w);
      expect(w.stores.townStore(yard.x, yard.y), first).toBeNull();
      if (first === 'house') warehouse(w);
      else house(w);
      expect(w.stores.townStore(yard.x, yard.y), first).toBe(w.stores.byKey(key));
      expect(yard.outlet, first).toBe(w.stores.byKey(key));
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

  it('keeps the goods of a town that loses its House, out of the common stock, through a save', () => {
    const { w, yard, key } = world('normal');
    warehouse(w);
    const d = house(w);
    w.stores.byKey(key)!.amounts.set('wood', 50);
    w.builder.dropDecor(d);
    w.stores.load(w.stores.toJSON());
    expect(w.stores.townStore(yard.x, yard.y)).toBeNull();
    expect(w.stores.byKey(key)!.get('wood')).toBe(50);
    expect(w.stores.global.get('wood')).toBe(0);
  });
});

it('changes nothing on Hard, which has no common stock: the Townhouse serves its land at once', () => {
  const { w, yard, key } = world('hard');
  expect(w.stores.townStore(yard.x, yard.y)).toBe(w.stores.byKey(key));
  expect(yard.outlet).toBe(w.stores.byKey(key));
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
