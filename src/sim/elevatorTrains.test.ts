import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Dir } from '../engine/iso';
import { content } from '../data/content';
import { line, simWorld, station } from '../testing/simWorld';
import { cargoDef } from './cargo';
import { Elevator } from './elevator';
import { DEFAULT_RULES, rules, daySeconds } from './rules';
import { SimStep } from './step';
import { SIM_STEP } from './time';
import { defaultStop, Train } from './trains';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  rules.needsMul = 0;
});

const ROW = 20;

describe('trains at the Space Elevator', () => {
  it('bring what the stage asks from a depot, into its yard and no further', () => {
    const w = simWorld({ terrain: 'grass', size: 64 });
    line(w, 10, ROW, 50);
    const depot = station(w, 'warehouse', 14, ROW - 1);
    const lift = station(w, 'space_elevator', 36, ROW - 4);
    const again = w.builder.checkStation(44, ROW - 4, 'space_elevator', 0);
    expect(again.ok).toBe(false);
    w.builder.free = false;
    w.stores.refresh();
    w.stores.dockOf(depot)!.amounts.set('stone', 500);

    // wired as game.ts wires it
    const elevator = new Elevator({
      price: (c) => cargoDef(c).price,
      reactors: () => 0,
      earn: () => {},
    });
    w.fleet.landmarkWants = (s, c) => (s.def.elevator ? elevator.wants(c) : 0);
    w.fleet.landmarkCredit = (e) =>
      e.station.def.elevator ? elevator.credit(e.cargo, e.amount) : 0;

    const loco = content.locomotives.find((l) => l.id === 'sw1')!;
    const wagon = content.wagons.find((x) => x.id === 'steel_hopper')!;
    const t = new Train([{ uid: 1, level: 1, def: loco }]);
    t.wagons = [{ uid: 2, def: wagon, level: 1, cargo: null, amount: 0, origin: null }];
    expect(t.spawnAt(w.track, 24, ROW, Dir.W)).toBe(true);
    t.oil = t.oilCap;
    t.water = t.waterCap;
    w.fleet.trains.push(t);
    t.schedule = [defaultStop(depot.id), defaultStop(lift.id)].map((s) => ({
      ...s,
      waitFull: false,
    }));
    t.dispatch(w.track, w.builder, w.map);
    const step = new SimStep(w);
    const end = w.clock.time + 2 * daySeconds();
    while (w.clock.time < end && elevator.waiting('stone') < elevator.yardCap('stone')) {
      w.clock.time += SIM_STEP;
      step.run(SIM_STEP, { mode: 'editor', weather: false });
    }
    expect(elevator.waiting('stone')).toBe(elevator.yardCap('stone'));
  });
});
