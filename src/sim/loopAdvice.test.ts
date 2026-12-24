// What keeps the train loop going: a train standing dry is spoken of first, goods that wait get a
// stop on a train already out, automatic trains carry nothing back out of a depot, and the engine
// just built is not the next one offered.

import { afterEach, describe, expect, it } from 'vitest';
import { line, simWorld, station } from '../testing/simWorld';
import { rules } from './rules';
import { fuelTrouble, supplyAdvice } from './supplyAdvice';
import { TrainLoop } from './trainLoop';
import { nextGoals } from './suggestTrain';

const before = { ...rules };
afterEach(() => Object.assign(rules, before));

/** A standard depot at the east end of a line with a warehouse and a farm along it. */
function world() {
  const w = simWorld({ terrain: 'grass', size: 64, mode: 'normal', supply: 'full' });
  line(w, 8, 30, 50);
  const depot = station(w, 'depot', 51, 29);
  const farm = station(w, 'farm', 30, 29);
  return { w, depot, farm, loop: new TrainLoop(w, () => w.clock.time) };
}

const spare = (w: ReturnType<typeof world>['w'], id: string) => w.inventory.add(id, 0).uid;

function send(w: ReturnType<typeof world>['w'], depotId: number, wagon = 'flatbed') {
  const t = w.fleet.create(
    [spare(w, 'adler')],
    [spare(w, wagon)],
    [],
    undefined,
    'schedule',
    depotId,
  );
  if (typeof t === 'string') throw new Error(t);
  return t;
}

describe('an automatic route', () => {
  it('unloads at the depot and takes nothing out of it, and only fetches from a warehouse', () => {
    const { w, depot } = world();
    const ware = station(w, 'warehouse', 20, 29);
    const t = send(w, depot.id);
    const stop = (id: number) => t.schedule.find((s) => s.stationId === id);
    expect(stop(depot.id)).toMatchObject({ load: 'none', unload: 'auto' });
    expect(stop(ware.id)).toMatchObject({ load: 'auto', unload: 'none' });
    expect(t.autoRoute).toBe(true);
  });
});

describe('a train standing dry', () => {
  function dry() {
    const s = world();
    const t = send(s.w, s.depot.id);
    t.state = 'noFuel';
    t.coal = 0;
    return { ...s, t };
  }

  it('comes before whatever good is asked about, and is filled from store', () => {
    const { w, t, loop } = dry();
    w.stores.global.add('coal', 1000);
    w.stores.global.add('water', 2000);
    for (const good of ['iron', 'wood'])
      expect(supplyAdvice(good, 5000, w).fix).toMatchObject({
        kind: 'fuel',
        good: 'coal',
        trains: [t.id],
        next: { kind: 'refuel' },
      });
    expect(loop.refuel()).toEqual([t.id]);
    expect(t.coal).toBeGreaterThan(0);
  });

  it('of water alone is filled though the store holds no coal', () => {
    const { w, t, loop } = dry();
    t.coal = t.coalCap;
    t.water = 0;
    w.stores.global.take('coal', w.stores.global.get('coal'));
    w.stores.global.add('water', 2000);
    expect(fuelTrouble(w)?.fix).toMatchObject({ good: 'water', next: { kind: 'refuel' } });
    expect(loop.refuel()).toEqual([t.id]);
    expect(t.water).toBeCloseTo(t.waterCap, 6);
    // half a tank of coal, and still none in store: water is what it stands for
    t.coal = t.coalCap / 2;
    t.water = 0;
    expect(fuelTrouble(w)?.fix).toMatchObject({ good: 'water', next: { kind: 'refuel' } });
    expect(loop.refuel()).toEqual([t.id]);
    expect(t.water).toBeCloseTo(t.waterCap, 6);
  });

  it('has coal bought where the store has none', () => {
    const { w } = dry();
    w.economy.money = 100000;
    expect(fuelTrouble(w)?.fix.next).toMatchObject({ kind: 'buy', good: 'coal' });
  });
});

describe('goods waiting in a warehouse', () => {
  it('get a stop on the train that runs that line and can carry them', () => {
    const { w, depot, loop } = world();
    const t = send(w, depot.id);
    const ware = station(w, 'warehouse', 20, 29);
    // chosen stops, so the line's new station is not taken in by itself
    t.schedule = t.schedule.filter((s) => s.stationId !== ware.id);
    w.stores.dockOf(ware)!.add('wood', 40);
    expect(supplyAdvice('wood', 500, w).fix).toMatchObject({
      kind: 'serve',
      at: { id: ware.id },
      train: t.id,
    });
    expect(loop.serve(ware)).toBe(t);
    expect(t.schedule.map((s) => s.stationId)).toContain(ware.id);
    expect(loop.serve(ware)).toBeNull();
  });
});

describe('the next trains offered', () => {
  it('do not ask for one more of the engine just built while another can be had', () => {
    const { w } = world();
    for (const id of ['mav375', 'general', 'flatbed']) w.crafting.recipes.add(id);
    for (const good of ['iron', 'wood', 'stone', 'coal']) w.stores.global.add(good, 2000);
    expect(w.crafting.craft('mav375', w.stores.global, 0)?.ok).toBe(true);
    w.inventory.items.find((i) => i.defId === 'mav375')!.assigned = 99;
    expect(w.crafting.lastEngine).toBe('mav375');
    const offered = nextGoals(w);
    expect(offered.length).toBeGreaterThan(0);
    expect(offered[0].locos).not.toContain('mav375');
  });
});
