import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { content } from '../data/content';
import { wagonDef } from '../gacha/items';
import { Dir } from '../engine/iso';
import { CLIMB_SPEED, DESCENT_SPEED } from '../world/railProfile';
import { cargoDef } from './cargo';
import { climbSpeedFactor, setResearchEffects } from './researchEffects';
import { rules, DEFAULT_RULES } from './rules';
import { SimStep, type StepContext } from './step';
import { setSupplyMode } from './supply';
import {
  Train,
  consistPhysics,
  defaultStop,
  LIQUID_PER_COAL,
  WOOD_PER_COAL,
  type LocoMode,
  type TickCtx,
} from './trains';
import { depotWith, looseStore } from '../testing/storeFixtures';
import { line, simWorld, station, type SimWorld } from '../testing/simWorld';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setSupplyMode('simple');
});
afterEach(() => setResearchEffects());

const GDT = 0.1;
const loco = (id: string, uid = 1) => ({
  uid,
  level: 1,
  def: content.locomotives.find((d) => d.id === id)!,
});
const engine = (...ids: string[]) => new Train(ids.map((id, i) => loco(id, i + 1)));
const car = (
  id: string,
  cargo: string | null = null,
  amount = 0,
  origin: number | null = null,
) => ({
  uid: 100,
  def: wagonDef(id),
  level: 0,
  cargo,
  amount,
  origin,
});
const researched = (...ids: string[]) => setResearchEffects(ids);
const repeats = (track: number, machine: number) =>
  setResearchEffects([], { track, machine, town: 0 });
const ctxOf = (w: SimWorld) =>
  (w.fleet as unknown as { ctx(now: number, speed: number): TickCtx }).ctx(0, 1);

describe('tanks and burn', () => {
  it('Feedwater Heater halves the water a steam engine uses, and only the water', () => {
    const t = engine('mallard');
    const { coalRate, waterRate } = t;
    researched('feedwater_heater');
    expect(t.waterRate).toBeCloseTo(waterRate / 2);
    expect(t.coalRate).toBe(coalRate);
  });

  it('Big Tender doubles a steam engine’s own tanks: not the cart, not a diesel', () => {
    const t = engine('mallard', 'f7');
    t.wagons = [car('coal_cart'), car('fuel_cart')];
    const cart = wagonDef('coal_cart').serviceCap!;
    const { coalCap, waterCap, oilCap } = t;
    t.coal = coalCap;
    researched('big_tender');
    expect(t.coalCap).toBe((coalCap - cart) * 2 + cart);
    expect(t.waterCap).toBe(waterCap * 2);
    expect(t.oilCap).toBe(oilCap);
    // what it holds stays
    expect(t.coal).toBe(coalCap);
  });

  it('a tank above its cap after a load keeps its fuel', () => {
    const w = simWorld({ terrain: 'grass', size: 32 });
    const t = engine('mallard');
    researched('big_tender');
    t.coal = t.coalCap;
    t.water = t.waterCap;
    const held = [t.coal, t.water];
    setResearchEffects();
    const back = Train.fromJSON(t.toJSON(), w.track);
    const store = looseStore({ coal: 100, water: 100 });
    expect(back.refuel(store, { fuel: true, water: true })).toEqual({});
    expect([back.coal, back.water]).toEqual(held);
  });

  it('the Engines repeats cut what every engine burns', () => {
    const t = engine('mallard', 'f7', 'taurus');
    const rates = () => [t.coalRate, t.waterRate, t.oilRate, t.powerRate];
    const before = rates();
    expect(before.every((r) => r > 0)).toBe(true);
    repeats(0, 5);
    rates().forEach((r, i) => expect(r).toBeCloseTo(before[i] * 0.9));
  });
});

describe('firing a boiler with something else', () => {
  const fill = (stock: Record<string, number>) => {
    const t = engine('mallard');
    const store = looseStore(stock);
    const taken = t.refuel(store, { fuel: true, water: false });
    return { t, store, taken };
  };

  it('takes coal alone without a card', () => {
    const { t, store, taken } = fill({ coal: 10, wood: 1000, oil: 1000 });
    expect([t.coal, taken]).toEqual([10, { coal: 10 }]);
    expect([store.get('wood'), store.get('oil')]).toEqual([1000, 1000]);
  });

  it('Wood Firing makes up the missing coal with wood', () => {
    researched('wood_firing');
    const { t, taken } = fill({ coal: 10, wood: 1000 });
    expect(t.coal).toBeCloseTo(t.coalCap);
    expect(taken).toEqual({ coal: 10, wood: (t.coalCap - 10) * WOOD_PER_COAL });
  });

  it('Oil Firing does it with the diesels’ fuel, after wood when both are known', () => {
    researched('oil_firing');
    const only = fill({ coal: 10, wood: 1000, oil: 1000 });
    expect(only.taken).toEqual({ coal: 10, oil: (only.t.coalCap - 10) * LIQUID_PER_COAL });
    expect(only.store.get('wood')).toBe(1000);
    researched('oil_firing', 'wood_firing');
    const both = fill({ coal: 10, wood: 20, oil: 1000 });
    const rest = both.t.coalCap - 10 - 20 / WOOD_PER_COAL;
    expect(both.taken).toEqual({ coal: 10, wood: 20, oil: rest * LIQUID_PER_COAL });
    expect(both.t.coal).toBeCloseTo(both.t.coalCap);
  });

  it('a recall gives back what was fired, so a tank turns no wood or oil into coal', () => {
    researched('wood_firing', 'oil_firing');
    const w = simWorld({ terrain: 'grass', size: 32 });
    const cap = engine('mallard').coalCap;
    const stock = { coal: 10, wood: 20, oil: cap };
    const { t, store } = fill(stock);
    // a save in between keeps it
    const back = Train.fromJSON(JSON.parse(JSON.stringify(t.toJSON())), w.track);
    back.drainTo(store, looseStore({}));
    for (const [id, n] of Object.entries(stock)) expect(store.get(id), id).toBeCloseTo(n);
    expect([back.coal, back.fired]).toEqual([0, {}]);
  });

  it('what was fired burns first', () => {
    researched('wood_firing');
    const w = simWorld({ terrain: 'grass', size: 64 });
    line(w, 2, 30, 60);
    const t = engine('mav375');
    t.spawnAt(w.track, 10, 30, Dir.W);
    t.route = [station(w, 'quarry', 50, 29).id];
    t.refuel(looseStore({ coal: t.coalCap / 2, wood: 1000, water: 1000 }), {
      fuel: true,
      water: true,
    });
    expect(t.fired.wood).toBeCloseTo(t.coalCap / 2);
    // two tiles' worth of wood in the firebox, the rest coal
    t.fired.wood = t.coalRate * 2;
    const full = t.coal;
    w.fleet.trains.push(t);
    expect(t.dispatch(w.track, w.builder, w.map)).toBe(true);
    const ctx = ctxOf(w);
    const run = (tiles: number) => {
      for (let i = 0; i < 4000 && t.coal > full - t.coalRate * tiles; i++) t.tick(GDT, ctx);
      return full - t.coal;
    };
    const burnt = run(1);
    expect(t.fired.wood).toBeCloseTo(t.coalRate * 2 - burnt);
    expect(run(3)).toBeGreaterThan(t.coalRate * 2);
    expect(t.fired).toEqual({});
  });

  it('buys coal only when the stock of wood and fuel is used up', () => {
    const bought: [string, number][] = [];
    const w = simWorld({ terrain: 'grass', size: 32 });
    const depot = depotWith(w, {}, { x: 10, y: 10 });
    w.stores.market = {
      buys: (id) => id === 'coal',
      buy: (id, n) => (bought.push([id, n]), n),
    };
    const store = w.stores.drawsFrom(depot)!;
    researched('wood_firing', 'oil_firing');
    const t = engine('mallard');
    depot.amounts.set('wood', 10_000);
    t.refuel(store, { fuel: true, water: false });
    expect(bought).toEqual([]);
    t.coal = 0;
    depot.amounts.set('wood', 20);
    depot.amounts.set('oil', 5);
    t.refuel(store, { fuel: true, water: false });
    const rest = t.coalCap - 20 / WOOD_PER_COAL - 5 / LIQUID_PER_COAL;
    expect(bought).toEqual([['coal', rest]]);
    expect(t.coal).toBeCloseTo(t.coalCap);
  });

  it('a train low on coal detours to a stage that only has wood once it may burn it', () => {
    const w = simWorld({ terrain: 'grass', size: 64 });
    line(w, 2, 30, 60);
    const depot = depotWith(w, { water: 500 }, { x: 30, y: 33 });
    w.builder.free = true;
    w.builder.placeDecor(30, 29, 'fuel_stop', 0);
    const t = engine('mav375');
    t.spawnAt(w.track, 20, 30, Dir.W);
    const st = station(w, 'quarry', 50, 29);
    t.route = [st.id];
    t.coal = t.coalRate * 20;
    t.water = t.waterCap;
    w.fleet.trains.push(t);
    expect(t.dispatch(w.track, w.builder, w.map)).toBe(true);
    depot.amounts.set('wood', 500);
    expect(t.planFuelDetour(ctxOf(w))).toBe(false);
    researched('wood_firing');
    expect(t.planFuelDetour(ctxOf(w))).toBe(true);
  });
});

describe('pulling', () => {
  it('Common Control gives a double-headed train its full effort', () => {
    const locos = ['mallard', 'mallard'].map((id, i) => ({
      ...loco(id, i + 1),
      mode: (i ? 'doubleHeaded' : 'leading') as LocoMode,
      engaged: true,
    }));
    const full = locos.reduce((a, l) => a + l.def.power * content.track.physics.effortPerTonne, 0);
    expect(consistPhysics(locos, []).effort).toBeCloseTo(
      full * content.track.physics.doubleHeadEfficiency,
    );
    researched('multiple_control');
    expect(consistPhysics(locos, []).effort).toBeCloseTo(full);
  });

  it('Hill Gearing halves what a climb takes off a moving train, and nothing else', () => {
    /** the free speed of a train setting off, on a grade of the given factor */
    const speed = (grade: number) => {
      const w = simWorld({ terrain: 'grass', size: 64 });
      line(w, 2, 30, 60);
      const t = engine('mav375');
      t.spawnAt(w.track, 10, 30, Dir.W);
      t.route = [station(w, 'quarry', 50, 29).id];
      t.coal = t.coalCap;
      t.water = t.waterCap;
      w.fleet.trains.push(t);
      expect(t.dispatch(w.track, w.builder, w.map)).toBe(true);
      const ctx = ctxOf(w);
      ctx.gradeAt = () => grade;
      t.state = 'moving';
      t.tick(GDT, ctx);
      return t.freeSpeed;
    };
    const flat = speed(1);
    expect(flat).toBeGreaterThan(0);
    expect(speed(CLIMB_SPEED)).toBeCloseTo(flat * CLIMB_SPEED);
    expect(climbSpeedFactor()).toBe(CLIMB_SPEED);
    researched('hill_gearing');
    expect(climbSpeedFactor()).toBeCloseTo(0.75);
    expect(speed(CLIMB_SPEED)).toBeCloseTo(flat * 0.75);
    expect(speed(DESCENT_SPEED)).toBeCloseTo(flat * DESCENT_SPEED);
  });
});

/** A train standing at a station, loading: one `tickLoad` step of it. */
function atStop(stationId: string, cargoWagons: ReturnType<typeof car>[]) {
  const w = simWorld({ terrain: 'grass', size: 64 });
  line(w, 2, 30, 62);
  const here = station(w, stationId, 4, 29);
  const there = station(w, 'warehouse', 20, 29);
  const t = engine('big_boy');
  t.wagons = cargoWagons;
  t.schedule = [defaultStop(here.id), defaultStop(there.id)];
  // a wagon with goods aboard is only unloaded here, so a step's moves read plainly
  if (cargoWagons.some((c) => c.cargo)) t.schedule[0].load = 'none';
  t.atStation = here;
  t.state = 'loading';
  t.stateTime = 1;
  const step = (ctx = ctxOf(w)) =>
    (t as unknown as { tickLoad(gdt: number, c: TickCtx): void }).tickLoad(GDT, ctx);
  const rate = here.loadRate * here.loadBoost * GDT;
  return { w, here, there, t, step, rate };
}

describe('loading', () => {
  const unloaded = () => {
    const s = atStop('warehouse', [car('steel_hopper', 'coal', 20)]);
    s.step();
    return { moved: 20 - s.t.wagons[0].amount, rate: s.rate };
  };
  const loaded = () => {
    const s = atStop('warehouse', [car('steel_hopper')]);
    s.here.dock!.add('coal', 100);
    s.step();
    return { moved: s.t.wagons[0].amount, rate: s.rate };
  };

  it('Loading Cranes moves freight twice as fast, both ways', () => {
    for (const run of [unloaded, loaded]) {
      setResearchEffects();
      const plain = run();
      expect(plain.moved).toBeCloseTo(plain.rate);
      researched('loading_cranes');
      expect(run().moved).toBeCloseTo(plain.rate * 2);
    }
  });

  it('passengers are not sped up by cranes', () => {
    const run = () => {
      const s = atStop('station', [car('steel_coach', 'passengers', 100, null)]);
      s.step();
      return { moved: 100 - s.t.wagons[0].amount, rate: s.rate };
    };
    const plain = run();
    expect(plain.moved).toBeCloseTo(plain.rate);
    researched('loading_cranes');
    expect(run().moved).toBeCloseTo(plain.rate);
  });

  it('passengers and freight share the time of one step, each at its own rate', () => {
    const run = () => {
      const s = atStop('station', [
        car('steel_coach', 'passengers', 0, null),
        car('steel_hopper', 'coal', 20, 999),
      ]);
      s.t.wagons[0].amount = s.rate / 2;
      const ctx = ctxOf(s.w);
      ctx.landmarkWants = () => 1000;
      ctx.landmarkCredit = (e) => e.amount;
      s.step(ctx);
      return { coal: 20 - s.t.wagons[1].amount, rate: s.rate };
    };
    // half the step goes on the passengers, the other half on the coal
    const plain = run();
    expect(plain.coal).toBeCloseTo(plain.rate / 2);
    researched('loading_cranes');
    expect(run().coal).toBeCloseTo(plain.rate);
  });

  it('the Track repeats load faster', () => {
    repeats(5, 0);
    const { moved, rate } = unloaded();
    expect(moved).toBeCloseTo(rate * 1.1);
  });
});

describe('selling what a full store has no room for', () => {
  const full = () => {
    const s = atStop('warehouse', [car('steel_hopper', 'coal', 20, 999)]);
    const dock = s.here.dock!;
    dock.add('coal', dock.cap('coal'));
    s.w.fleet.market = s.w.trade;
    return { ...s, cargo: () => s.t.wagons[0].amount };
  };

  it('keeps the load aboard without the card', () => {
    const s = full();
    const money = s.w.economy.money;
    s.step();
    expect([s.cargo(), s.w.economy.money]).toEqual([20, money]);
  });

  it('sells it at the market’s price, at the pace of unloading, as a trade', () => {
    researched('overflow_sales');
    const s = full();
    const money = s.w.economy.money;
    const gains: string[] = [];
    s.w.economy.onGain = (e) => gains.push(e.source);
    s.step();
    const sold = 20 - s.cargo();
    expect(sold).toBeCloseTo(s.rate);
    expect(s.w.economy.money - money).toBeCloseTo(sold * s.w.trade.sellPrice('coal'));
    expect(s.t.trip.income).toBeCloseTo(sold * s.w.trade.sellPrice('coal'));
    expect(gains).toEqual(['trade']);
  });

  it('leaves what is still wanted there, and a contract’s load bound elsewhere', () => {
    researched('overflow_sales');
    const wanted = full();
    const ctx = ctxOf(wanted.w);
    let credited = 0;
    ctx.landmarkWants = () => 1000;
    ctx.landmarkCredit = (e) => ((credited += e.amount), e.amount);
    const money = wanted.w.economy.money;
    wanted.step(ctx);
    expect(credited).toBeCloseTo(wanted.rate);
    expect(wanted.w.economy.money).toBe(money);

    const hauling = full();
    hauling.t.job = {
      contractId: 1,
      name: 'x',
      cargo: 'coal',
      originId: 999,
      destId: hauling.there.id,
    };
    hauling.step();
    expect(hauling.cargo()).toBe(20);
    // at its own destination the surplus is sold like any other
    hauling.t.job.destId = hauling.here.id;
    hauling.step();
    expect(hauling.cargo()).toBeLessThan(20);
  });

  it('sells once the step has handed the trade desk to the fleet', () => {
    const w = simWorld({ terrain: 'grass', size: 32 });
    const ctx = { mode: 'play', weather: false } as StepContext;
    new SimStep(w).run(GDT, ctx);
    expect(w.fleet.market).toBe(w.trade);
  });
});

describe('fares', () => {
  const fare = (tiles: number) => {
    const s = atStop('station', [car('steel_coach', 'passengers', 1000, null)]);
    const origin = station(s.w, 'station', 4 + tiles, 29);
    s.t.wagons[0].origin = origin.id;
    s.step();
    return s.t.trip.income / (s.rate * cargoDef('passengers').price);
  };

  it('Distance Fares grows the distance factor twice as fast, to the same limit', () => {
    expect(fare(40)).toBeCloseTo(2);
    researched('distance_fares');
    expect(fare(40)).toBeCloseTo(3);
  });

  it('keeps the limit of 3', () => {
    researched('distance_fares');
    const s = atStop('station', [car('steel_coach', 'passengers', 1000, null)]);
    line(s.w, 2, 50, 62);
    s.t.wagons[0].origin = station(s.w, 'station', 50, 49).id;
    s.step();
    // 66 tiles: past the 60 where the factor stops growing
    expect(s.t.trip.income / (s.rate * cargoDef('passengers').price)).toBeCloseTo(4);
  });
});
