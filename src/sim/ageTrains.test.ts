// Each later age's wagons run behind an engine of that age on the line of their class: loaded at
// one town, unloaded at the next, over the simulation's own step.
import { afterEach, describe, expect, it } from 'vitest';
import { content, type LocoDef, type WagonDef } from '../data/content';
import { simWorld, station } from '../testing/simWorld';
import { Dir } from '../engine/iso';
import { CLASS_LINE, classRunsOn, classOf } from './compat';
import { DEFAULT_RULES, daySeconds, rules } from './rules';
import { SimStep } from './step';
import { SIM_STEP } from './time';
import { Train, defaultStop } from './trains';
import { opensIn } from './unlocks';

afterEach(() => {
  Object.assign(rules, DEFAULT_RULES);
});

const ROW = 31;
const FROM = 2;
const TO = 60;

/** The good a freight wagon is tried with: the first it takes that both chains have. */
function goodOf(w: WagonDef): string {
  const good = (w.accepts ?? []).find((id) => content.cargo.some((c) => c.id === id && !c.supply));
  if (!good) throw new Error(`${w.id} takes nothing`);
  return good;
}

/** Run `loco` with `wagon` from one town to another; what arrived there, and how the train stands. */
function haul(loco: LocoDef, wagon: WagonDef) {
  const w = simWorld({ terrain: 'grass', size: 64, seed: 7, supply: 'full', mode: 'hard' });
  const cls = CLASS_LINE[classOf(loco)];
  const { builder } = w;
  builder.free = true;
  for (let x = FROM; x <= TO; x++)
    if (!builder.placeTrack(x, ROW, { kind: 'straight', cls, cls2: cls }, 1))
      throw new Error(`no ${cls} at ${x}`);
  const a = station(w, 'town', 14, ROW - 1);
  const b = station(w, 'town', 48, ROW - 1);
  if (loco.type === 'electric') {
    for (let x = FROM; x <= TO; x++)
      if (!builder.placeSupply(x, ROW, 'catenary')) throw new Error(`no wire at ${x}`);
    for (let x = 6; x <= 58; x += 10) {
      if (!builder.placeBuilding(x, ROW + 1, 'substation', 0)) throw new Error(`no battery ${x}`);
      if (!builder.placeBuilding(x, ROW + 3, 'hydro_plant', 0))
        if (!builder.placeBuilding(x, ROW + 3, 'power_plant', 0)) throw new Error(`no plant ${x}`);
    }
    w.stores.grid.amounts.set('power', 10_000);
  }
  builder.free = false;
  w.towns.refresh();
  w.stores.refresh();
  const good = goodOf(wagon);
  const [from, to] = [w.stores.dockOf(a)!, w.stores.dockOf(b)!];
  from.amounts.set(good, 200);
  const t = new Train([{ uid: 1, level: 1, def: loco }]);
  t.wagons = [{ uid: 2, def: wagon, level: 1, cargo: null, amount: 0, origin: null }];
  if (!t.spawnAt(w.track, 24, ROW, Dir.W)) throw new Error('no place for the train');
  t.oil = t.oilCap;
  t.water = t.waterCap;
  w.fleet.trains.push(t);
  t.schedule = [defaultStop(a.id), defaultStop(b.id)].map((s) => ({ ...s, waitFull: false }));
  t.dispatch(w.track, builder, w.map);
  const step = new SimStep(w);
  const end = w.clock.time + 2 * daySeconds();
  while (w.clock.time < end && to.get(good) <= 0) {
    w.clock.time += SIM_STEP;
    step.run(SIM_STEP, { mode: 'editor', weather: false });
  }
  return { arrived: to.get(good), state: t.state };
}

/** An engine of the wagon's own age and class: the strongest, or none. */
function engineFor(wagon: WagonDef): LocoDef | undefined {
  const age = opensIn(`wagon:${wagon.id}`);
  return content.locomotives
    .filter((l) => !l.retired && opensIn(`loco:${l.id}`) === age && classOf(l) === classOf(wagon))
    .sort((x, y) => y.power - x.power)[0];
}

describe('the rolling stock of the later ages', () => {
  const freight = content.wagons.filter(
    (w) => !w.retired && w.capacity > 0 && w.carries !== 'people' && opensIn(`wagon:${w.id}`) >= 1,
  );
  it('has freight wagons to try', () => {
    expect(freight.length).toBeGreaterThan(5);
  });
  for (const wagon of freight)
    it(`hauls a load in the ${wagon.name} behind an engine of its age and class`, () => {
      const loco = engineFor(wagon);
      expect(loco, `an engine for ${wagon.id}`).toBeTruthy();
      expect(classRunsOn(classOf(wagon), CLASS_LINE[classOf(loco!)])).toBe(true);
      const { arrived, state } = haul(loco!, wagon);
      expect(arrived, `${loco!.id} + ${wagon.id}: ${state}`).toBeGreaterThan(0);
    });
});
