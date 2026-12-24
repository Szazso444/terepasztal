// The Nuclear Age's chain and its engine: uranium to fuel rods to power, and an engine that runs on
// the rods alone. The age is hidden in the data, which the simulation itself does not ask about.
import { afterEach, describe, expect, it } from 'vitest';
import { content } from '../data/content';
import { line, simWorld, station, type SimWorld } from '../testing/simWorld';
import { Dir } from '../engine/iso';
import { ENGLISH } from '../strings';
import { isAtomic, ROD } from './atomic';
import { buildingDef, buildingRate } from './buildings';
import { cargoDef } from './cargo';
import type { GameMode } from './gameMode';
import { NEEDS } from './needs';
import { DEFAULT_RULES, daySeconds, rules, weekSeconds } from './rules';
import { SimStep } from './step';
import { SIM_STEP } from './time';
import { BUY_MUL, SELL_MUL } from './trade';
import { Train, defaultStop } from './trains';

afterEach(() => {
  Object.assign(rules, DEFAULT_RULES);
});

const ROW = 31;
const engine = () => content.locomotives.find((l) => l.id === 'atomic_loco')!;

/** An atomic train at its depot's end of a bare Trunk Line, between two towns. */
function world(mode: GameMode, scheduled = true) {
  const w = simWorld({ terrain: 'grass', size: 64, seed: 7, supply: 'full', mode });
  const { builder } = w;
  builder.free = true;
  for (let x = 2; x <= 60; x++)
    if (!builder.placeTrack(x, ROW, { kind: 'straight', cls: 'trunk', cls2: 'trunk' }, 1))
      throw new Error(`no track at ${x}`);
  const a = station(w, 'town', 14, ROW - 1);
  const b = station(w, 'town', 48, ROW - 1);
  const depot = station(w, 'depot', 4, 45);
  builder.free = false;
  w.towns.refresh();
  w.stores.refresh();
  const t = new Train([{ uid: 1, level: 1, def: engine() }]);
  if (!t.spawnAt(w.track, 24, ROW, Dir.W)) throw new Error('no place for the train');
  t.depotId = depot.id;
  w.fleet.trains.push(t);
  if (scheduled) {
    t.schedule = [defaultStop(a.id), defaultStop(b.id)].map((s) => ({ ...s, waitFull: false }));
    t.dispatch(w.track, builder, w.map);
  }
  return { w, t, depot };
}

function run(w: SimWorld, seconds: number, each?: () => void) {
  const step = new SimStep(w);
  const end = w.clock.time + seconds;
  while (w.clock.time < end - SIM_STEP / 2) {
    w.clock.time += SIM_STEP;
    step.run(SIM_STEP, { mode: 'editor', weather: false });
    each?.();
  }
}

describe('the atomic engine', () => {
  it('is the strongest there is, about 1.4 times the Little Joe, with no tank and no wire', () => {
    const def = engine();
    const others = content.locomotives.filter((l) => l !== def);
    expect(def.power).toBeGreaterThan(Math.max(...others.map((l) => l.power)));
    const joe = others.find((l) => l.id === 'little_joe')!;
    expect(def.power / joe.power).toBeCloseTo(1.4, 1);
    expect([def.fuelCap, def.waterCap, def.powerPerTile, def.collector]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(others.filter(isAtomic)).toEqual([]);
  });

  it('runs bare rails on one rod a week and never goes to refuel', () => {
    const { w, t, depot } = world('hard');
    const store = w.stores.dockOf(depot)!;
    store.amounts.set(ROD, 3);
    let longest = 0;
    let top = 0;
    run(w, weekSeconds(), () => {
      expect(t.detour).toBeNull();
      expect(t.state).not.toBe('noFuel');
      longest = Math.max(longest, t.distance);
      top = Math.max(top, t.speed);
    });
    expect(store.get(ROD)).toBeCloseTo(2, 3);
    expect(t.rangeTiles).toBe(Infinity);
    expect(t.hasElectric).toBe(false);
    expect(longest).toBeGreaterThan(40);
    expect(top).toBeGreaterThan(1);
  });

  it('uses its rod evenly, standing as well as moving', () => {
    const { w, depot } = world('hard', false);
    const store = w.stores.dockOf(depot)!;
    store.amounts.set(ROD, 1);
    run(w, weekSeconds() / 4);
    expect(store.get(ROD)).toBeCloseTo(0.75, 3);
  });

  it('draws on the global stock where there is one', () => {
    const { w } = world('normal');
    w.stores.global.amounts.set(ROD, 2);
    run(w, daySeconds());
    expect(w.stores.global.get(ROD)).toBeCloseTo(2 - 1 / 7, 3);
  });

  it('stands with no rods, says so, and goes on by itself when some arrive', () => {
    const { w, t, depot } = world('hard');
    run(w, 30);
    expect(t.state).toBe('noFuel');
    expect(t.outOfRods).toBe(true);
    expect(t.lastMessage).toBe(ENGLISH.trainNote.noRods);
    expect(w.fleet.emergencyRefuel(t)).toEqual({});
    w.notices.refresh({
      trains: w.fleet.trains,
      builder: w.builder,
      power: w.power,
      wear: w.builder.wear,
    });
    expect(w.notices.list.map((n) => n.text)).toContain(`${t.name}: no fuel rods`);
    expect(Train.fromJSON(t.toJSON(), w.track).outOfRods, 'loaded').toBe(true);
    const stood = t.distance;
    w.stores.dockOf(depot)!.amounts.set(ROD, 1);
    run(w, 60);
    expect(t.distance).toBeGreaterThan(stood);
    expect(t.lastMessage).not.toBe(ENGLISH.trainNote.noRods);
  });

  it('adds nothing to what a save holds of a train', () => {
    const { w, t } = world('hard');
    const joe = content.locomotives.find((l) => l.id === 'little_joe')!;
    const other = new Train([{ uid: 2, level: 1, def: joe }]);
    expect(Object.keys(t.toJSON()).sort()).toEqual(Object.keys(other.toJSON()).sort());
    expect(Train.fromJSON(t.toJSON(), w.track).locoDef.id).toBe('atomic_loco');
  });
});

describe('the chain of the fuel rod', () => {
  it('makes no wagon heavier in the sums of an earlier age', () => {
    // the offered trains count a wagon full of the heaviest good it takes, whatever its age
    const heaviest = (kind: string, late: boolean) =>
      Math.max(
        0,
        ...content.cargo
          .filter((c) => c.class === kind && (c.tier ?? 0) > 0 === late)
          .map((c) => c.weight),
      );
    for (const kind of ['bulk', 'mineral'])
      expect(heaviest(kind, true), kind).toBeLessThanOrEqual(heaviest(kind, false));
  });

  const works = (id: string) => buildingDef(id);

  it('presses ten rods a week and makes the power of about five coal plants', () => {
    expect(works('fuel_works').recipe).toEqual({
      in: { uranium: 3, power: 1 },
      out: { fuel_rod: 1 },
    });
    expect(buildingRate({ id: 'fuel_works', level: 1 })).toBe(10);
    expect(works('reactor').recipe).toEqual({
      in: { fuel_rod: 1, water: 10 },
      out: { power: 40 },
    });
    const made = (id: string) => works(id).perWeek * works(id).recipe.out.power;
    expect(made('reactor') / made('power_plant')).toBeGreaterThan(4.5);
    expect(made('reactor') / made('power_plant')).toBeLessThan(6);
  });

  it('prices a rod over what goes into it, and no market round trip through it pays', () => {
    const price = (id: string) => cargoDef(id).price;
    const power = NEEDS.find((n) => n.good === 'power')!.price!;
    expect(price(ROD)).toBeGreaterThan(3 * price('uranium') + power);
    expect(price(ROD) * SELL_MUL).toBeLessThan(3 * price('uranium') * BUY_MUL);
    expect(price('uranium') * SELL_MUL).toBeLessThan(price('uranium') * BUY_MUL);
  });

  it('is run by the works, from the ore to the current', () => {
    const w = simWorld({ terrain: 'grass', size: 64, seed: 7, supply: 'simple', mode: 'normal' });
    w.builder.free = true;
    station(w, 'depot', 4, 45);
    // the works draw on a store in reach, and through it on the stock
    line(w, 23, 22, 27);
    station(w, 'warehouse', 25, 23);
    if (!w.builder.placeBuilding(20, 20, 'fuel_works', 0)) throw new Error('no fuel works');
    if (!w.builder.placeBuilding(30, 20, 'reactor', 0)) throw new Error('no reactor');
    w.builder.free = false;
    w.towns.refresh();
    w.stores.refresh();
    const stock = w.stores.global;
    stock.amounts.set('uranium', 40);
    stock.amounts.set('water', 100);
    stock.amounts.set(ROD, 1);
    w.stores.grid.amounts.set('power', 20);
    run(w, weekSeconds() / 2);
    expect(stock.get(ROD)).toBeGreaterThanOrEqual(1);
    expect(stock.get('uranium')).toBeLessThan(40);
    expect(stock.get('water')).toBeLessThan(100);
    expect(w.stores.grid.get('power')).toBeGreaterThan(20);
  });
});
