// Where research meets the train loop: what the loop says of fuel and of a works being raised holds
// with the cards that change both, and a train that is replaced hands on what was fired as it is.

import { afterEach, describe, expect, it } from 'vitest';
import { content } from '../data/content';
import { line, simWorld, station } from '../testing/simWorld';
import { buildingLevel, tickBuildings } from './buildings';
import { setResearchEffects } from './researchEffects';
import { rules, daySeconds } from './rules';
import { dieselFuelId } from './supply';
import { FUEL_DAYS, fuelDays } from './suggestTrain';
import { fuelTrouble, saleForMoney, supplyAdvice } from './supplyAdvice';
import { TrainLoop } from './trainLoop';
import { coalToFire, LIQUID_PER_COAL, WOOD_PER_COAL } from './trains';

const before = { ...rules };
afterEach(() => {
  Object.assign(rules, before);
  setResearchEffects();
});

/** A steam train out of a depot, its tanks full of water, with this much coal aboard. */
function world(coal: number) {
  const w = simWorld({ terrain: 'grass', size: 64, mode: 'normal', supply: 'full' });
  line(w, 8, 30, 50);
  const depot = station(w, 'depot', 51, 29);
  station(w, 'farm', 30, 29);
  const uid = (id: string) => w.inventory.add(id, 0).uid;
  const t = w.fleet.create([uid('adler')], [uid('flatbed')], [], undefined, 'schedule', depot.id);
  if (typeof t === 'string') throw new Error(t);
  t.coal = coal;
  t.fired = {};
  t.water = t.waterCap;
  w.stores.global.add('water', 2000);
  w.economy.money = 100000;
  return { w, t, loop: new TrainLoop(w, () => w.clock.time) };
}

/** Each card, the good it lets a steam engine burn, and how much of it is one of coal. */
const FIRES = [
  ['wood_firing', () => 'wood', WOOD_PER_COAL],
  ['oil_firing', dieselFuelId, LIQUID_PER_COAL],
] as const;

describe('a fleet that can fire something else than coal', () => {
  for (const [card, good, per] of FIRES) {
    it(`${card}: a dry train is filled from what is in store, not from the market`, () => {
      const { w, t, loop } = world(0);
      t.state = 'noFuel';
      w.stores.global.add(good(), 2 * t.coalCap * per);
      expect(fuelTrouble(w)?.fix.next).toMatchObject({ kind: 'buy', good: 'coal' });
      expect(loop.refuel()).toEqual([]);
      setResearchEffects([card]);
      expect(fuelTrouble(w)?.fix.next).toMatchObject({ kind: 'refuel', trains: [t.id] });
      expect(loop.refuel()).toEqual([t.id]);
      expect(t.coal).toBeCloseTo(t.coalCap, 6);
    });
    it(`${card}: no coal in store is no trouble while the other fuel lasts`, () => {
      const { w } = world(3);
      // what a Charcoal Kiln costs, so that there is something to do about it
      w.economy.tier = 1;
      for (const id of ['wood', 'stone', 'iron']) w.stores.global.add(id, 3000);
      w.stores.global.add(good(), 3000);
      expect(fuelDays('coal', w)).toBeLessThan(FUEL_DAYS);
      expect(fuelTrouble(w)?.good).toBe('coal');
      setResearchEffects([card]);
      expect(fuelDays('coal', w)).toBeGreaterThan(FUEL_DAYS);
      expect(fuelTrouble(w)).toBeNull();
    });
  }
  it('burns the wood there is, and is not told to sell it for coal', () => {
    const { w, t, loop } = world(0);
    t.state = 'noFuel';
    w.economy.money = 0;
    // most of what carts bring a dry train, and nothing else to sell
    w.stores.global.take('water', 2000);
    const wood = 2 * t.coalCap * WOOD_PER_COAL - 20;
    w.stores.global.add('wood', wood);
    setResearchEffects(['wood_firing']);
    // sold beyond what is kept to build with, it would pay for coal and leave less to burn
    const short = 2 * t.coalCap - coalToFire(w.stores.global);
    const price = short * w.trade.spotQuote('coal').buy;
    w.stores.global.add('wood', 200);
    expect(saleForMoney(price, w)).toMatchObject({ kind: 'sell', good: 'wood' });
    w.stores.global.take('wood', 200);
    expect(fuelTrouble(w)?.fix.next).toMatchObject({ kind: 'refuel', trains: [t.id] });
    expect(loop.refuel()).toEqual([t.id]);
    expect(t.coal).toBeCloseTo(wood / WOOD_PER_COAL / 2, 6);
  });
  it('without the cards a dry train still waits for all of its coal', () => {
    const { w, t, loop } = world(0);
    t.state = 'noFuel';
    w.economy.money = 0;
    w.stores.global.add('coal', 2 * t.coalCap - 1);
    expect(fuelTrouble(w)?.fix.next.kind).not.toBe('refuel');
    expect(loop.refuel()).toEqual([]);
  });
  it('counts only the oil its diesel engines leave', () => {
    const { w, t } = world(3);
    setResearchEffects(['oil_firing']);
    w.stores.global.add(dieselFuelId(), 200);
    const alone = fuelDays('coal', w);
    expect(alone).toBeGreaterThan(FUEL_DAYS);
    // a diesel engine that burns more than that in the days that count
    const diesel = Object.create(t) as typeof t;
    Object.defineProperties(diesel, {
      coalRate: { value: 0 },
      coal: { value: 0 },
      oilRate: { value: t.coalRate * 1000 },
    });
    w.fleet.trains.push(diesel);
    expect(fuelDays('coal', w)).toBeLessThan(FUEL_DAYS);
    expect(coalToFire(w.stores.global, 150)).toBeCloseTo(50 / LIQUID_PER_COAL, 6);
    expect(coalToFire(w.stores.global, 500)).toBe(0);
  });
  it('is still told when neither coal nor the other fuel is there', () => {
    const { w, t } = world(0);
    t.state = 'noFuel';
    setResearchEffects(['wood_firing', 'oil_firing']);
    expect(fuelTrouble(w)?.fix.next).toMatchObject({ kind: 'buy', good: 'coal' });
  });
});

it('wood in a kiln goes further than wood under a boiler', () => {
  const { in: takes, out } = content.buildings.find((b) => b.id === 'kiln')!.recipe;
  expect(takes.wood / out.coal).toBeLessThan(WOOD_PER_COAL);
});

describe('a works being raised', () => {
  it('is said to stand only when it does', () => {
    const { w } = world(3);
    w.stores.global.add('wood', 3000);
    w.stores.global.add('stone', 3000);
    w.stores.global.add('iron', 3000);
    w.economy.tier = 1;
    // at a depot of its own, the store it works from, on ground the player holds
    line(w, 8, 20, 15);
    station(w, 'depot', 16, 19);
    const works = w.builder.placeBuilding(16, 15, 'kiln', 0);
    if (!works) throw new Error(w.builder.checkBuilding(16, 15, 'kiln', 0).reason);
    works.work = { to: buildingLevel(works) + 1, left: 1e6, total: 1e6 };
    const says = () => {
      const m = supplyAdvice('coal', 5000, w).makers.find((x) => x.kind === 'works')!;
      const had = w.stores.global.get('coal');
      tickBuildings([works], (b) => w.stores.worksStore(b), daySeconds());
      return { state: m.state, perDay: m.perDay, made: w.stores.global.get('coal') - had };
    };
    expect(says()).toEqual({ state: 'paused', perDay: 0, made: 0 });
    setResearchEffects(['open_during_works']);
    const open = says();
    expect(open.state).toBe('running');
    expect(open.perDay).toBeGreaterThan(0);
    expect(open.made).toBeGreaterThan(0);
  });
});

describe('a train that takes over another one’s tanks', () => {
  for (const [card, good, per] of FIRES)
    it(`${card}: keeps what was fired as what it is`, () => {
      const { w, t } = world(0);
      const next = world(0).t;
      setResearchEffects([card]);
      w.stores.global.add(good(), 10 * per);
      t.refuel(w.stores.global, { fuel: true, water: false });
      t.coal += 5;
      const had = t.coal;
      t.handTanksTo(next);
      expect(next.coal + t.coal).toBeCloseTo(had, 6);
      for (const x of [t, next]) x.drainTo(w.stores.global, w.stores.grid);
      expect(w.stores.global.get(good())).toBeCloseTo(10 * per, 6);
      expect(w.stores.global.get('coal')).toBeCloseTo(5, 6);
    });
});
