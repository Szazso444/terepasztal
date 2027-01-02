import { describe, it, expect, beforeEach, vi } from 'vitest';
import { simWorld, line, station, type SimWorld } from '../testing/simWorld';
import { asFounded, townWith } from '../testing/storeFixtures';
import { TrackGraph } from '../world/track';
import { Dir } from '../engine/iso';
import { locoDef, wagonDef } from '../gacha/items';
import { rules, DEFAULT_RULES, daySeconds, weekSeconds } from './rules';
import { setSupplyMode, DEFAULT_SUPPLY, sandPerTile } from './supply';
import {
  Train,
  defaultStop,
  resetTrainIds,
  FAMINE_SPEED_MUL,
  type StopPlan,
  type TickCtx,
} from './trains';
import type { Station } from './stations';
import { SimStep, startStock, type StepContext } from './step';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

// Trains and the stores (sub-project 1, task 5): a train fills its tanks from the store of the
// depot or warehouse it stops at, or from the store that supplies a coaling stage or water tower
// within `rules.fuelReach`; its crew's food and the sand it spreads are owed on the line and
// settled at the next store it fills up at; electric trains draw from and brake into the grid.

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setSupplyMode(DEFAULT_SUPPLY);
  resetTrainIds();
});

const ROW = 20;
const GDT = 0.05;

/** A flat grass world, in the production chain given. */
const grass = (supply?: 'simple' | 'full') => simWorld({ terrain: 'grass', size: 64, supply });

/** A stop that loads and unloads nothing and does not wait. */
const quiet = (id: number): StopPlan => ({
  ...defaultStop(id),
  load: 'none',
  unload: 'none',
  waitFull: false,
});

/** The context the fleet hands its trains in a tick at `now`. */
const ctxOf = (w: SimWorld, now = 0) =>
  (w.fleet as unknown as { ctx(n: number, s: number): TickCtx }).ctx(now, 1);

/**
 * A train of `loco` and an empty `wagon` (a hopper unless named) on the line at column `x` facing west, in the fleet, with
 * the stops given (none: it stands where it is).
 */
function onLine(
  w: SimWorld,
  loco: string,
  x: number,
  stops: Station[] = [],
  wagon = 'wood_hopper',
) {
  const t = new Train([{ uid: 1, level: 1, def: locoDef(loco) }]);
  t.wagons = [{ uid: 2, def: wagonDef(wagon), level: 1, cargo: null, amount: 0, origin: null }];
  expect(t.spawnAt(w.track, x, ROW, Dir.E)).not.toBe(false);
  w.fleet.trains.push(t);
  if (stops.length) {
    t.schedule = stops.map((s) => quiet(s.id));
    expect(t.dispatch(w.track, w.builder, w.map), 'a way to the first stop').toBe(true);
    t.onPathReady(ctxOf(w));
  }
  return t;
}

/** Fleet ticks of GDT until `done` holds (at most `max`); the ticks run. */
function runUntil(w: SimWorld, done: () => boolean, max = 40000) {
  let n = 0;
  for (; n < max && !done(); n++) w.fleet.tick(GDT, (w.clock.time += GDT));
  expect(done(), `done within ${max} ticks`).toBe(true);
  return n;
}

/** Food a train's crew eats in `seconds` of game time. */
const ration = (t: Train, seconds: number) =>
  (t.crew * rules.wheatPerCrew * seconds) / weekSeconds();

/** A depot at the west end of a line along ROW, and its store. */
function depotLine(w: SimWorld) {
  const depot = station(w, 'depot', 4, ROW);
  line(w, 6, ROW, 60);
  return { depot, store: w.stores.byKey(`st:${depot.id}`)! };
}

describe('trains and the stores', () => {
  it('a train refuels at a depot from the depot store', () => {
    const w = grass();
    const { depot, store } = depotLine(w);
    const quarry = station(w, 'quarry', 40, ROW - 1);
    store.amounts.set('coal', 1000);
    store.amounts.set('water', 1000);
    // a nearly empty tender: enough for the 16 tiles to the depot
    const t = onLine(w, 'general', 20, [depot, quarry]);
    t.coal = 10;
    t.water = t.waterCap;
    runUntil(w, () => t.coal >= t.coalCap - 1e-9);
    const taken = t.trip.fuel['refuel_coal'] ?? 0;
    expect(taken, 'coal taken').toBeGreaterThan(t.coalCap - 10 - 1e-9);
    expect(1000 - store.get('coal'), 'the depot store gave what the tender took').toBeCloseTo(
      taken,
      9,
    );
  });

  it('a coaling stage in a town draws from the town store', () => {
    const w = grass();
    line(w, 2, ROW, 60);
    const town = townWith(w, { coal: 1000, water: 1000 }, { x: 34, y: ROW - 1 });
    w.builder.free = true;
    expect(w.builder.placeDecor(30, ROW + 1, 'fuel_stop', 2)).not.toBeNull();
    expect(w.builder.placeDecor(32, ROW + 1, 'water_tower', 2)).not.toBeNull();
    w.builder.free = false;
    const quarry = station(w, 'quarry', 50, ROW - 1);
    const t = onLine(w, 'general', 10, [quarry]);
    t.coal = t.coalCap * 0.3;
    t.water = t.waterCap * 0.3;
    // eastward: the train turns to face the quarry
    runUntil(w, () => t.coal > t.coalCap * 0.9 && t.water > t.waterCap * 0.9);
    const coal = t.trip.fuel['refuel_coal'] ?? 0;
    const water = t.trip.fuel['refuel_water'] ?? 0;
    expect(coal, 'coal taken').toBeGreaterThan(0);
    expect(1000 - town.get('coal'), 'from the town store').toBeCloseTo(coal, 9);
    expect(1000 - town.get('water'), 'from the town store').toBeCloseTo(water, 9);
  });

  it('a coaling stage with no store within 8 tiles serves nothing', () => {
    // the stage faces column 30; a warehouse at column 30 + gap is that far
    const plan = (gap: number) => {
      const w = grass();
      line(w, 2, ROW, 60);
      const house = station(w, 'warehouse', 30 + gap, ROW - 1);
      const store = w.stores.byKey(`st:${house.id}`)!;
      store.amounts.set('coal', 500);
      store.amounts.set('water', 500);
      w.builder.free = true;
      expect(w.builder.placeDecor(30, ROW + 1, 'fuel_stop', 2)).not.toBeNull();
      expect(w.builder.placeDecor(30, ROW - 1, 'water_tower', 0)).not.toBeNull();
      w.builder.free = false;
      expect(w.stores.supplierFor(30, ROW), 'premise: it supplies the stage').toBe(store);
      const quarry = station(w, 'quarry', 56, ROW - 1);
      const t = onLine(w, 'general', 10, [quarry]);
      t.coal = t.coalCap * 0.3;
      t.water = t.waterCap * 0.3;
      return { planned: t.planFuelDetour(ctxOf(w)), end: t.pathAhead().at(-1) };
    };
    const near = plan(rules.fuelReach);
    expect(rules.fuelReach).toBe(8);
    expect(near.planned, 'a store 8 tiles away serves the stage').toBe(true);
    expect(near.end?.x).toBeGreaterThanOrEqual(28);
    expect(near.end?.x).toBeLessThanOrEqual(32);
    expect(plan(rules.fuelReach + 1).planned, 'one 9 tiles away does not').toBe(false);
  });

  it('crew food is owed on the line and settled at the next store', () => {
    const w = grass();
    const { depot, store } = depotLine(w);
    store.amounts.set('food', 100);
    const t = onLine(w, 'f7', 12);
    t.oil = t.oilCap;
    // half a day standing on the line, no stop
    const half = Math.round(daySeconds() / 2 / GDT);
    for (let i = 0; i < half; i++) w.fleet.tick(GDT, (w.clock.time += GDT));
    expect(t.owed.food, 'owed for half a day').toBeCloseTo(ration(t, half * GDT), 9);
    expect(store.get('food'), 'nothing taken on the line').toBe(100);
    t.schedule = [quiet(depot.id)];
    expect(t.dispatch(w.track, w.builder, w.map)).toBe(true);
    t.onPathReady(ctxOf(w, w.clock.time));
    const more = runUntil(w, () => store.get('food') < 100);
    // half a day, and the few seconds to the depot
    expect(more * GDT, 'premise: the depot is close').toBeLessThan(daySeconds() / 20);
    expect(100 - store.get('food'), 'the half-day ration').toBeCloseTo(
      ration(t, (half + more) * GDT),
      9,
    );
    expect(t.owed.food, 'settled').toBe(0);
  });

  it('a train owed more than a day of food is slowed', () => {
    const day = (t: Train) => ration(t, daySeconds());
    const bare = new Train([{ uid: 1, level: 1, def: locoDef('f7') }]);
    bare.owed.food = day(bare);
    expect(bare.hungry, 'a day owed').toBe(false);
    bare.owed.food = day(bare) * 1.001;
    expect(bare.hungry, 'more than a day owed').toBe(true);
    const first = (share: number) => {
      const w = grass();
      line(w, 2, ROW, 60);
      const quarry = station(w, 'quarry', 50, ROW - 1);
      const t = onLine(w, 'f7', 10, [quarry]);
      t.oil = t.oilCap;
      t.owed.food = day(t) * share;
      w.fleet.tick(GDT, GDT);
      expect(t.state).toBe('moving');
      return t;
    };
    const fed = first(0.9);
    const hungry = first(1.1);
    expect(fed.hungry).toBe(false);
    expect(hungry.hungry).toBe(true);
    expect(fed.freeSpeed).toBeGreaterThan(0);
    expect(hungry.freeSpeed).toBeCloseTo(fed.freeSpeed * FAMINE_SPEED_MUL, 12);
  });

  it('sand is settled at a store in full mode', () => {
    const w = grass('full');
    expect(sandPerTile(), 'premise: trains spread sand').toBeGreaterThan(0);
    const { depot, store } = depotLine(w);
    store.amounts.set('sand', 100);
    const t = onLine(w, 'f7', 40, [depot]);
    t.oil = t.oilCap;
    runUntil(w, () => t.distance > 10);
    expect(store.get('sand'), 'none taken on the line').toBe(100);
    expect(t.owed.sand, 'owed for the tiles run').toBeCloseTo(sandPerTile() * t.distance, 9);
    runUntil(w, () => store.get('sand') < 100);
    expect(100 - store.get('sand'), 'settled at the depot').toBeCloseTo(
      sandPerTile() * t.distance,
      9,
    );
    expect(t.owed.sand).toBe(0);
  });

  it('braking feeds the power grid', () => {
    const w = grass();
    line(w, 2, ROW, 60);
    w.fleet.powered = () => true;
    w.fleet.supplyAt = () => 'catenary';
    const grid = w.stores.grid;
    grid.amounts.set('power', 50);
    const quarry = station(w, 'quarry', 50, ROW - 1);
    const t = onLine(w, 'kando_v40', 10, [quarry]);
    // running faster than it may: the tick brakes
    t.speed = t.maxSpeed * 3;
    const d0 = t.distance;
    w.fleet.tick(GDT, GDT);
    const step = t.distance - d0;
    expect(step, 'it ran').toBeGreaterThan(0);
    expect(t.speed, 'it braked').toBeLessThan(t.maxSpeed * 3);
    // the motors draw the step's power from the grid, and braking gives 30 % of it back
    expect(grid.get('power') - 50).toBeCloseTo(-t.powerRate * step + 0.3 * t.powerRate * step, 9);
  });

  it('a new train fills its tanks from its depot store', () => {
    const w = grass();
    const { depot, store } = depotLine(w);
    const quarry = station(w, 'quarry', 40, ROW - 1);
    store.amounts.set('coal', 1000);
    store.amounts.set('water', 1000);
    const loco = w.inventory.add('general', 0);
    const t = w.fleet.create([loco.uid], [], [depot.id, quarry.id]);
    if (typeof t === 'string') throw new Error(`fleet.create: ${t}`);
    expect(t.coal).toBe(t.coalCap);
    expect(t.water).toBe(t.waterCap);
    expect(store.get('coal')).toBeCloseTo(1000 - t.coalCap, 9);
    expect(store.get('water')).toBeCloseTo(1000 - t.waterCap, 9);
  });

  /**
   * Runs the train until it has called at `at` and left it: it must have stood there over a day.
   * Then it is not hungry, owes almost nothing and `store` gave its crew's food for the stay (and
   * for the way there, where it did not fill up on arrival).
   */
  function leavesFed(w: SimWorld, t: Train, at: Station, store: { get(id: string): number }) {
    runUntil(w, () => t.atStation === at && t.state === 'loading');
    const arrived = w.clock.time;
    const food = store.get('food');
    runUntil(w, () => t.atStation !== at);
    const stay = w.clock.time - arrived;
    expect(stay, 'premise: it stood there over a day').toBeGreaterThan(daySeconds());
    expect(t.hungry, 'not hungry as it leaves').toBe(false);
    expect(t.owed.food, 'owes no more than a tick of food').toBeLessThan(ration(t, 1));
    expect(food - store.get('food'), 'the crew ate there').toBeGreaterThan(ration(t, stay) * 0.999);
  }

  it('a train standing long at a store pays for its crew there before it leaves', () => {
    const w = grass();
    const { depot } = depotLine(w);
    const house = station(w, 'warehouse', 30, ROW - 1);
    const store = w.stores.byKey(`st:${house.id}`)!;
    store.amounts.set('food', 100);
    const t = onLine(w, 'f7', 20, [house, depot]);
    t.oil = t.oilCap;
    // a stay of a day and a half: a warehouse makes nothing, so nobody waits there for full wagons
    const stay = daySeconds() * 1.5;
    t.schedule = [{ ...quiet(house.id), minDwell: stay, maxDwell: stay }, quiet(depot.id)];
    leavesFed(w, t, house, store);
  });

  it('a train waiting for full wagons at a harvester in a town pays for its crew there', () => {
    const w = grass();
    const { depot } = depotLine(w);
    const town = townWith(w, { food: 100 }, { x: 34, y: ROW - 1 });
    const farm = station(w, 'farm', 38, ROW - 1);
    expect(farm.outlet, 'premise: the farm makes into the town store').toBe(town);
    const t = onLine(w, 'f7', 20, [farm, depot], 'flatbed');
    t.oil = t.oilCap;
    t.schedule = [{ ...defaultStop(farm.id), unload: 'none', waitFull: true }, quiet(depot.id)];
    leavesFed(w, t, farm, town);
  });

  it('owes nothing after a load of a file without what it owes, and keeps what it owes', () => {
    const track = new TrackGraph(8, 8);
    const t = new Train([{ uid: 1, level: 1, def: locoDef('f7') }]);
    t.owed = { food: 0.25, sand: 0.5 };
    const j = t.toJSON();
    expect(Train.fromJSON(j, track).owed).toEqual({ food: 0.25, sand: 0.5 });
    delete j.owed;
    expect(Train.fromJSON(j, track).owed).toEqual({ food: 0, sand: 0 });
  });

  it('with no store in reach, an emergency delivery sends nothing', () => {
    const w = grass();
    line(w, 2, ROW, 60);
    const t = onLine(w, 'f7', 30);
    expect(w.fleet.supplierOf(t)).toBeNull();
    expect(w.fleet.emergencyRefuel(t)).toEqual({});
    expect(t.oil).toBe(0);
  });

  it('an emergency delivery the store cannot fill takes nothing', () => {
    const w = grass();
    const { store } = depotLine(w);
    const t = onLine(w, 'f7', 12);
    store.amounts.set('oil', 2 * t.oilCap - 1);
    store.amounts.set('food', 10);
    t.owed.food = 1;
    expect(w.fleet.emergencyRefuel(t)).toEqual({});
    expect(t.oil).toBe(0);
    expect(store.get('oil')).toBe(2 * t.oilCap - 1);
    expect(store.get('food'), 'the crew pays nothing either').toBe(10);
    expect(t.owed.food).toBe(1);
    store.amounts.set('oil', 2 * t.oilCap);
    expect(w.fleet.emergencyRefuel(t)).toEqual({ oil: t.oilCap });
    expect(t.oil).toBe(t.oilCap);
    expect(store.get('oil')).toBeCloseTo(0, 9);
    expect(store.get('food')).toBe(9);
    expect(t.owed.food).toBe(0);
  });

  it('an electric train with no store in reach still charges from the grid', () => {
    const w = grass();
    line(w, 2, ROW, 60);
    w.stores.grid.amounts.set('power', 1000);
    const t = onLine(w, 'kando_v40', 30, [], 'battery_cart');
    expect(w.fleet.supplierOf(t)).toBeNull();
    expect(t.batteryCap, 'premise: it has a battery').toBeGreaterThan(0);
    expect(w.fleet.emergencyRefuel(t)).toEqual({ power: t.batteryCap });
    expect(t.battery).toBe(t.batteryCap);
    expect(w.stores.grid.get('power')).toBeCloseTo(1000 - 2 * t.batteryCap, 9);
  });

  it('a recalled train with no place on the map empties its tanks into the depot store', () => {
    const w = grass();
    const { store } = depotLine(w);
    const t = new Train([{ uid: 1, level: 1, def: locoDef('f7') }]);
    w.fleet.trains.push(t);
    expect(t.headTile, 'premise: nowhere on the map').toBeNull();
    t.oil = 40;
    w.fleet.recall(t);
    expect(store.get(t.oilKind)).toBeCloseTo(40, 9);
  });

  it('a recalled train empties its tanks into the store that supplies its tile', () => {
    const w = grass();
    const { store } = depotLine(w);
    const t = onLine(w, 'f7', 12);
    t.oil = 40;
    w.fleet.recall(t);
    expect(store.get(t.oilKind)).toBeCloseTo(40, 9);
  });
});

// On Normal a train draws what its store lacks from the global stock; at a fuel stop the stock
// alone serves it, and the fuel reach does not apply.
describe('trains and the global stock', () => {
  const normal = () =>
    asFounded(simWorld({ terrain: 'grass', size: 64, supply: 'full', mode: 'normal' }));
  /** What a diesel engine burns on Normal's chains. */
  const diesel = 'diesel';

  /** A coaling stage and a water tower on a line along ROW, far from every store. */
  function fuelStop(w: SimWorld) {
    line(w, 2, ROW, 60);
    w.builder.free = true;
    expect(w.builder.placeDecor(30, ROW + 1, 'fuel_stop', 2)).not.toBeNull();
    expect(w.builder.placeDecor(32, ROW + 1, 'water_tower', 2)).not.toBeNull();
    w.builder.free = false;
  }

  it('a train at a fuel stop with no store in reach fills up from the stock', () => {
    const w = normal();
    fuelStop(w);
    const quarry = station(w, 'quarry', 50, ROW - 1);
    expect(w.stores.nearest(32, ROW, rules.fuelReach), 'premise: no store in reach').toEqual([]);
    w.stores.global.amounts.set('coal', 1000);
    w.stores.global.amounts.set('water', 1000);
    const t = onLine(w, 'general', 10, [quarry]);
    t.coal = t.coalCap * 0.3;
    t.water = t.waterCap * 0.3;
    runUntil(w, () => t.coal > t.coalCap * 0.9 && t.water > t.waterCap * 0.9);
    const coal = t.trip.fuel['refuel_coal'] ?? 0;
    const water = t.trip.fuel['refuel_water'] ?? 0;
    expect(coal, 'coal taken').toBeGreaterThan(0);
    expect(1000 - w.stores.global.get('coal'), 'from the stock').toBeCloseTo(coal, 9);
    expect(1000 - w.stores.global.get('water'), 'from the stock').toBeCloseTo(water, 9);
  });

  it('a fuel stop in a town fills from the stock, and leaves the town store alone', () => {
    const w = normal();
    fuelStop(w);
    const town = townWith(w, { coal: 1000, water: 1000 }, { x: 34, y: ROW - 1 });
    const quarry = station(w, 'quarry', 50, ROW - 1);
    w.stores.global.amounts.set('coal', 1000);
    w.stores.global.amounts.set('water', 1000);
    const t = onLine(w, 'general', 10, [quarry]);
    t.coal = t.coalCap * 0.3;
    t.water = t.waterCap * 0.3;
    runUntil(w, () => t.coal > t.coalCap * 0.9 && t.water > t.waterCap * 0.9);
    expect(town.get('coal')).toBe(1000);
    expect(town.get('water')).toBe(1000);
    expect(w.stores.global.get('coal')).toBeLessThan(1000);
  });

  it("a train at a Townhouse takes its town's store first, then the stock", () => {
    const w = normal();
    line(w, 2, ROW, 60);
    const hall = station(w, 'town', 44, ROW - 1);
    const town = w.stores.byKey(`town:${w.towns.byStation(hall.id)!.id}`)!;
    town.amounts.set('coal', 5);
    w.stores.global.amounts.set('coal', 1000);
    const t = onLine(w, 'general', 20, [hall]);
    t.coal = t.coalCap * 0.3;
    t.water = t.waterCap;
    runUntil(w, () => t.atStation === hall && t.coal >= t.coalCap - 1e-9);
    const taken = t.trip.fuel['refuel_coal'] ?? 0;
    expect(taken, 'premise: more than the town holds').toBeGreaterThan(5);
    expect(town.get('coal')).toBe(0);
    expect(1000 - w.stores.global.get('coal')).toBeCloseTo(taken - 5, 9);
  });

  it('a Townhouse still docks at its own store: goods go in and out there, not the stock', () => {
    const w = normal();
    line(w, 2, ROW, 60);
    const hall = station(w, 'town', 44, ROW - 1);
    const town = w.stores.byKey(`town:${w.towns.byStation(hall.id)!.id}`)!;
    expect(hall.dock).toBe(town);
    w.stores.global.amounts.set('food', 50);
    expect(hall.stored('food'), 'the stock is not on the platform').toBe(0);
  });

  it('a crew pays at a harvester in a town from the stock when the town store is empty', () => {
    const w = normal();
    line(w, 2, ROW, 60);
    const town = townWith(w, {}, { x: 34, y: ROW - 1 });
    const farm = station(w, 'farm', 38, ROW - 1);
    const end = station(w, 'quarry', 52, ROW - 1);
    expect(farm.outlet, 'premise: the farm makes into the town store').toBe(town);
    w.stores.global.amounts.set('food', 100);
    const t = onLine(w, 'f7', 20, [farm, end]);
    t.oil = t.oilCap;
    t.owed.food = 2;
    runUntil(w, () => t.atStation === end);
    expect(t.owed.food).toBeLessThan(2);
    expect(100 - w.stores.global.get('food'), 'the stock paid').toBeGreaterThan(2 * 0.999);
    expect(town.get('food')).toBe(0);
  });

  it('a recalled train empties its tanks into the store that supplies its tile, not the stock', () => {
    const w = normal();
    line(w, 2, ROW, 60);
    const town = townWith(w, {}, { x: 34, y: ROW - 1 });
    const t = onLine(w, 'f7', 30);
    t.oil = 40;
    w.fleet.recall(t);
    expect(town.get(t.oilKind)).toBeCloseTo(40, 9);
    expect(w.stores.global.get(t.oilKind)).toBe(0);
  });

  it('a recalled train far from every store empties its tanks into the stock', () => {
    const w = normal();
    // the depot gives the stock its room; it is a store of no place
    station(w, 'depot', 4, ROW);
    line(w, 6, ROW, 60);
    // a store at any distance is not looked for: this one is out of reach of the train
    const far = townWith(w, {}, { x: 56, y: ROW - 1 });
    const t = onLine(w, 'f7', 8);
    expect(w.stores.nearest(8, ROW), 'premise: no store in reach').toEqual([]);
    expect(w.stores.nearest(8, ROW, Infinity)[0]?.key, 'premise: one farther off').toBe(far.key);
    t.oil = 40;
    w.fleet.recall(t);
    expect(w.stores.global.get(t.oilKind)).toBeCloseTo(40, 9);
    expect(far.get(t.oilKind)).toBe(0);
  });

  it('a recalled train with no place on the map gives its tanks to the stock', () => {
    const w = normal();
    station(w, 'depot', 4, ROW);
    const t = new Train([{ uid: 1, level: 1, def: locoDef('f7') }]);
    w.fleet.trains.push(t);
    expect(t.headTile, 'premise: nowhere on the map').toBeNull();
    t.oil = 40;
    w.fleet.recall(t);
    expect(w.stores.global.get(t.oilKind)).toBeCloseTo(40, 9);
  });

  it('an emergency delivery takes from the supplier, then the stock', () => {
    const w = normal();
    line(w, 2, ROW, 60);
    const town = townWith(w, { [diesel]: 10 }, { x: 34, y: ROW - 1 });
    w.stores.global.amounts.set(diesel, 1000);
    const t = onLine(w, 'f7', 30);
    expect(w.fleet.supplierOf(t)?.key).toBe(town.key);
    expect(w.fleet.emergencyRefuel(t)).toEqual({ [diesel]: t.oilCap });
    expect(t.oil).toBe(t.oilCap);
    expect(town.get(diesel)).toBe(0);
    expect(1000 - w.stores.global.get(diesel)).toBeCloseTo(2 * t.oilCap - 10, 9);
  });

  it('an emergency delivery with no store in reach comes from the stock', () => {
    const w = normal();
    line(w, 2, ROW, 60);
    w.stores.global.amounts.set(diesel, 1000);
    const t = onLine(w, 'f7', 30);
    expect(w.fleet.supplierOf(t)).toBe(w.stores.global);
    expect(w.fleet.emergencyRefuel(t)).toEqual({ [diesel]: t.oilCap });
    expect(1000 - w.stores.global.get(diesel)).toBeCloseTo(2 * t.oilCap, 9);
  });

  it('an emergency delivery with wood in stock but no water takes nothing', () => {
    const w = normal();
    line(w, 2, ROW, 60);
    w.stores.global.amounts.set('wood', 1000);
    const t = onLine(w, 'general', 30);
    expect(t.coal, 'premise: out of fuel').toBe(0);
    expect(t.water).toBe(0);
    expect(w.fleet.emergencyRefuel(t)).toEqual({});
    expect(t.coal).toBe(0);
    expect(w.stores.global.get('wood')).toBe(1000);
    expect(t.fuelProblem(ctxOf(w), GDT), 'it stays out of fuel').toBe('noFuel');
  });

  it('an emergency delivery counts the own store and the stock together', () => {
    const w = normal();
    line(w, 2, ROW, 60);
    const town = townWith(w, {}, { x: 34, y: ROW - 1 });
    const t = onLine(w, 'f7', 30);
    town.amounts.set(diesel, t.oilCap);
    w.stores.global.amounts.set(diesel, t.oilCap - 1);
    expect(w.fleet.emergencyRefuel(t), 'one short').toEqual({});
    expect(town.get(diesel)).toBe(t.oilCap);
    w.stores.global.amounts.set(diesel, t.oilCap);
    expect(w.fleet.emergencyRefuel(t)).toEqual({ [diesel]: t.oilCap });
    expect(town.get(diesel)).toBe(0);
    expect(w.stores.global.get(diesel)).toBeCloseTo(0, 9);
  });

  it('refuels a group from the one stock once: trains in two towns do not count it twice', () => {
    const w = normal();
    line(w, 2, ROW, 60);
    const west = townWith(w, {}, { x: 14, y: ROW - 1 });
    const east = townWith(w, {}, { x: 48, y: ROW - 1 });
    const a = onLine(w, 'f7', 16);
    const b = onLine(w, 'f7', 46);
    expect([w.fleet.supplierOf(a)?.key, w.fleet.supplierOf(b)?.key]).toEqual([west.key, east.key]);
    const stock = w.stores.global;
    stock.amounts.set(diesel, 2 * a.oilCap + 1);
    expect(w.fleet.refuelAll([a, b]), 'the stock fills one, not both').toBe(false);
    expect([a.oil, b.oil]).toEqual([0, 0]);
    expect(stock.get(diesel)).toBe(2 * a.oilCap + 1);
    stock.amounts.set(diesel, 2 * (a.oilCap + b.oilCap));
    expect(w.fleet.refuelAll([a, b])).toBe(true);
    expect([a.oil, b.oil]).toEqual([a.oilCap, b.oilCap]);
    expect(stock.get(diesel)).toBeCloseTo(0, 9);
  });
});

// Section 5 of the resource modes spec: a train burns what is in stock; only under auto-buy does it
// buy fuel, at a stop, and an emergency delivery never buys.
describe('trains and the market', () => {
  /** Normal with a market: a depot, a line, a fuel stop far from every store and a steam engine. */
  function marketLine() {
    const w = simWorld({
      terrain: 'grass',
      size: 64,
      supply: 'full',
      mode: 'normal',
      market: true,
    });
    station(w, 'depot', 2, ROW);
    line(w, 4, ROW, 60);
    w.builder.free = true;
    expect(w.builder.placeDecor(30, ROW + 1, 'fuel_stop', 2)).not.toBeNull();
    expect(w.builder.placeDecor(32, ROW + 1, 'water_tower', 2)).not.toBeNull();
    w.builder.free = false;
    const quarry = station(w, 'quarry', 50, ROW - 1);
    const log: Record<string, number> = {};
    const market = w.stores.market!;
    w.stores.market = {
      buys: (id) => market.buys(id),
      buy: (id, n) => {
        log[id] = (log[id] ?? 0) + n;
        return market.buy(id, n);
      },
    };
    const steam = onLine(w, 'general', 12, [quarry]);
    steam.coal = steam.coalCap * 0.3;
    steam.water = steam.waterCap;
    return { w, steam, quarry, bought: () => log };
  }

  it('buys the rest of its coal once the stock is out, under auto-buy', () => {
    const { w, steam, bought } = marketLine();
    w.trade.autoBuy.add('coal');
    steam.coal = 0;
    w.stores.global.amounts.set('coal', 10);
    steam.refuel(w.stores.drawsFrom(w.stores.global)!, { fuel: true, water: false });
    expect(bought().coal).toBeCloseTo(steam.coalCap - 10, 9);
    expect(steam.coal).toBe(steam.coalCap);
  });

  it('takes what the stock holds and no more with auto-buy off', () => {
    const { w, steam, bought } = marketLine();
    steam.coal = 0;
    w.stores.global.amounts.set('coal', 10);
    steam.refuel(w.stores.drawsFrom(w.stores.global)!, { fuel: true, water: false });
    expect(bought()).toEqual({});
    expect(steam.coal).toBe(10);
  });

  it('goes to a fuel stop with nothing in stock only under auto-buy', () => {
    const { w, steam } = marketLine();
    expect(steam.planFuelDetour(ctxOf(w))).toBe(false);
    w.trade.autoBuy.add('coal');
    expect(steam.planFuelDetour(ctxOf(w))).toBe(true);
  });

  it('goes to a water tower with no water in stock only under auto-buy', () => {
    const { w, steam } = marketLine();
    steam.coal = steam.coalCap;
    steam.water = steam.waterCap * 0.3;
    expect(steam.planFuelDetour(ctxOf(w))).toBe(false);
    w.trade.autoBuy.add('water');
    expect(steam.planFuelDetour(ctxOf(w))).toBe(true);
  });

  it('fills up at a fuel stop on what it buys, and the money pays', () => {
    const { w, steam, bought } = marketLine();
    w.trade.autoBuy.add('coal');
    const money = w.economy.money;
    runUntil(w, () => steam.coal > steam.coalCap * 0.9);
    expect(bought().coal).toBeGreaterThan(0);
    expect(w.economy.money).toBeLessThan(money);
    expect(w.stores.global.get('coal')).toBe(0);
  });

  it('runs out and stands when nothing fills it', () => {
    const { w, steam, bought } = marketLine();
    steam.coal = 0;
    w.fleet.tick(GDT, GDT);
    expect(steam.state).not.toBe('moving');
    expect(bought()).toEqual({});
  });

  it('buys the food a crew owes, and pays its sand with what is there, auto-buy or not', () => {
    const { w, steam, bought } = marketLine();
    w.trade.autoBuy.add('sand');
    w.stores.global.amounts.set('sand', 1);
    steam.owed = { food: 2, sand: 3 };
    steam.settle(w.stores.drawsFrom(w.stores.global)!);
    expect(bought()).toEqual({ food: 2 });
    expect(w.stores.global.get('sand')).toBe(0);
    expect(steam.owed).toEqual({ food: 0, sand: 0 });
  });

  it('an emergency delivery never buys: the stock fills it, or nothing does', () => {
    const { w, steam, bought } = marketLine();
    const t = onLine(w, 'f7', 30);
    const diesel = 'diesel';
    w.trade.autoBuy.add(diesel);
    const money = w.economy.money;
    t.owed.food = 1;
    w.stores.global.amounts.set(diesel, 2 * t.oilCap - 1);
    expect(w.fleet.emergencyRefuel(t)).toEqual({});
    expect(w.fleet.refuelAll([t, steam])).toBe(false);
    expect(t.oil).toBe(0);
    w.stores.global.amounts.set(diesel, 2 * t.oilCap);
    expect(w.fleet.emergencyRefuel(t)).toEqual({ [diesel]: t.oilCap });
    expect(bought()).toEqual({});
    expect(w.economy.money).toBe(money);
  });

  it('an emergency delivery on Hard takes stock alone as well', () => {
    const w = simWorld({ terrain: 'grass', size: 64, supply: 'full', market: true });
    const { store } = depotLine(w);
    const t = onLine(w, 'f7', 12);
    w.trade.autoBuy.add('diesel');
    const money = w.economy.money;
    store.amounts.set('diesel', 2 * t.oilCap - 1);
    expect(w.fleet.refuelAll([t])).toBe(false);
    store.amounts.set('diesel', 2 * t.oilCap);
    expect(w.fleet.refuelAll([t])).toBe(true);
    expect(t.oil).toBe(t.oilCap);
    expect(w.economy.money).toBe(money);
  });
});

// Goods between the stores (the final review's C1 and I3): a train on a schedule loads and unloads
// at any station whose goods are a store's (a depot, a warehouse, a Townhouse) or at a harvester in
// a town; a roaming freight train never picks goods up at one, it only takes a producer's own pile
// to the nearest store.
describe('trains moving goods between stores', () => {
  /** A finished house with residents at (x, y), in the editor's way. */
  function home(w: SimWorld, x: number, y: number) {
    w.builder.free = true;
    expect(w.builder.spawnDecor(x, y, 'townhouse', 0)).not.toBeNull();
    w.builder.free = false;
    w.houses.finishAll();
  }
  /** The town store of the Townhouse `hall`, as the registry keeps it. */
  const townOf = (w: SimWorld, hall: Station) =>
    w.stores.byKey(`town:${w.towns.byStation(hall.id)!.id}`)!;
  /** Step the whole world (`SimStep`) until `done` holds. */
  function stepUntil(w: SimWorld, done: () => boolean, max = 40000) {
    const step = new SimStep(w);
    const ctx: StepContext = { mode: 'play', weather: false };
    let n = 0;
    for (; n < max && !done(); n++) w.clock.run((gdt) => step.run(gdt, ctx));
    expect(done(), `done within ${max} steps`).toBe(true);
  }
  /** An empty roaming freight train of an F7 and two hoppers at column `x`, facing west. */
  function roamer(w: SimWorld, x: number) {
    const t = onLine(w, 'f7', x);
    t.wagons.push({ ...t.wagons[0], uid: 3 });
    t.oil = t.oilCap;
    expect(w.fleet.setMode(t, 'freight')).toEqual({ ok: true });
    return t;
  }

  it('full mode: a scheduled train takes the start food from the depot to a town, whose residents are fed', () => {
    const w = grass('full');
    const { depot, store } = depotLine(w);
    for (const [id, n] of Object.entries(startStock())) store.amounts.set(id, n);
    // a flatbed takes the good of its kind the depot holds most of
    const bulk = ['food', 'wheat', 'wood', 'wire'];
    expect(
      bulk.every((c) => c === 'food' || store.get(c) < store.get('food')),
      'premise: food is the most of it',
    ).toBe(true);
    const hall = station(w, 'town', 44, ROW - 1);
    const house = station(w, 'warehouse', 40, ROW - 1);
    const town = townOf(w, hall);
    expect(house.dock!.key, 'premise: the warehouse is a dock of the town store').toBe(town.key);
    home(w, 46, ROW - 4);
    expect(w.houses.residentsTotal(), 'premise: people live there').toBeGreaterThan(0);
    const food = store.get('food');
    const t = onLine(w, 'f7', 20, [depot, house], 'flatbed');
    t.oil = t.oilCap;
    // a player's run: load at the depot, unload in the town
    t.schedule = [
      { ...defaultStop(depot.id), unload: 'none' },
      { ...defaultStop(house.id), load: 'none' },
    ];
    // it loads at the depot, then unloads in the town and sets off again
    let unloaded = false;
    stepUntil(w, () => {
      if (t.atStation === house && town.get('food') > 0) unloaded = true;
      return unloaded && t.atStation !== house;
    });
    expect(store.get('food'), 'out of the depot store').toBeLessThan(food);
    expect(town.get('food'), 'into the town store').toBeGreaterThan(0);
    // a day later the residents have eaten from it and are not starving
    const day = w.clock.time + daySeconds();
    stepUntil(w, () => w.clock.time >= day);
    expect(town.famine).toBe(false);
    expect(town.get('food')).toBeGreaterThan(0);
  });

  it('a scheduled train unloads at a Townhouse into its town store, and loads there', () => {
    const w = grass('full');
    const { depot } = depotLine(w);
    const hall = station(w, 'town', 44, ROW - 1);
    const town = townOf(w, hall);
    expect(w.stores.dockOf(hall)?.key, 'the Townhouse is a dock of its town store').toBe(town.key);
    expect(hall.dock?.key).toBe(town.key);
    const t = onLine(w, 'f7', 20, [hall, depot]);
    t.oil = t.oilCap;
    t.wagons[0] = { ...t.wagons[0], cargo: 'food', amount: 20, origin: depot.id };
    t.schedule = [{ ...defaultStop(hall.id), load: 'none' }, quiet(depot.id)];
    runUntil(w, () => t.atStation === hall && t.wagons[0].amount === 0);
    expect(town.get('food')).toBeCloseTo(20, 9);
    expect(hall.availableCargo()).toContain('food');
    expect(hall.stored('food')).toBeCloseTo(20, 9);
  });

  it('a roaming freight train never picks goods up at a depot, a warehouse, a Townhouse or a harvester in a town', () => {
    const w = grass('full');
    const { depot, store } = depotLine(w);
    store.amounts.set('stone', 500);
    const hall = station(w, 'town', 30, ROW - 1);
    const inTown = station(w, 'warehouse', 26, ROW - 1);
    const farm = station(w, 'farm', 34, ROW - 1);
    const alone = station(w, 'warehouse', 56, ROW - 1);
    const town = townOf(w, hall);
    town.amounts.set('stone', 500);
    town.amounts.set('wheat', 500);
    w.stores.byKey(`st:${alone.id}`)!.amounts.set('stone', 500);
    expect(farm.outlet, 'premise: the farm makes into the town store').not.toBeNull();
    for (const s of [depot, inTown, hall, farm, alone])
      expect(s.availableCargo().length, `premise: goods on hand at ${s.name}`).toBeGreaterThan(0);
    const t = roamer(w, 44);
    expect(w.fleet.chooseNext(t)).toBeNull();
    // and running, nothing comes aboard anywhere
    runUntil(w, () => w.clock.time > 300, 1e6);
    expect(t.wagons.every((g) => !g.cargo && g.amount === 0)).toBe(true);
    expect(t.trip.loaded).toEqual({});
  });

  it('a roaming freight train takes a harvester outside every town to the nearest store, a Townhouse too', () => {
    const w = grass('full');
    const { store } = depotLine(w);
    const quarry = station(w, 'quarry', 30, ROW - 1);
    quarry.storage.set('stone', 40);
    const hall = station(w, 'town', 42, ROW - 1);
    const town = townOf(w, hall);
    expect(quarry.outlet, 'premise: the quarry is outside every town').toBeNull();
    const t = roamer(w, 20);
    expect(w.fleet.chooseNext(t), 'the quarry is the pickup').toBe(quarry.id);
    // the Townhouse is nearer the quarry than the depot: the stone goes there
    runUntil(w, () => town.get('stone') >= 20, 1e6);
    expect(store.get('stone'), 'none to the depot').toBe(0);
    expect(quarry.stored('stone')).toBeLessThan(40);
  });
});

describe('a train at the Townhouse of a town not founded yet, on Normal', () => {
  /** What is left of five wood from a depot or a lumber yard after a call at the Townhouse. */
  function left(from: 'depot' | 'lumber', founded: boolean) {
    const made = simWorld({ terrain: 'grass', size: 64, supply: 'full', mode: 'normal' });
    const w = founded ? asFounded(made) : made;
    line(w, 2, ROW, 60);
    const hall = station(w, 'town', 34, ROW - 1);
    const end = station(w, 'quarry', 52, ROW - 1);
    const t = onLine(w, 'f7', 20, [hall, end], 'flatbed');
    for (const stop of t.schedule) stop.unload = 'auto';
    const origin = station(w, from, 6, from === 'depot' ? ROW - 6 : ROW - 1);
    t.oil = t.oilCap;
    Object.assign(t.wagons[0], { cargo: 'wood', amount: 5, origin: origin.id });
    runUntil(w, () => t.atStation === hall);
    runUntil(w, () => t.atStation === end);
    return t.wagons[0].cargo === 'wood' ? t.wagons[0].amount : 0;
  }

  it('takes its surplus on, and puts down what a depot sent', () => {
    expect(left('lumber', false)).toBe(5);
    expect(left('depot', false)).toBe(0);
  });

  it('puts both down once the town is founded', () => {
    expect(left('lumber', true)).toBe(0);
    expect(left('depot', true)).toBe(0);
  });
});
