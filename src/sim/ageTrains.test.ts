// Each later age's wagons and coaches run behind an engine of that age on the line of their class:
// loaded at one stop, unloaded at the next, over the simulation's own step.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { content, type LocoDef, type WagonDef } from '../data/content';
import { simWorld, station } from '../testing/simWorld';
import { Dir } from '../engine/iso';
import { drawsWire, isAtomic, ROD } from './atomic';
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

// the stock of an age still hidden is tried too: ages.json with every age shown
vi.mock('../data/ages.json', async (original) => {
  const real = (await original<{ default: { hidden?: boolean }[] }>()).default;
  return { default: real.map((a) => ({ ...a, hidden: false })) };
});

const PEOPLE = 'passengers';

/** What a wagon is tried with: people in a coach, else the first good it takes that both chains have. */
function goodOf(w: WagonDef): string {
  if (w.carries === 'people') return PEOPLE;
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
  const good = goodOf(wagon);
  // people travel between passenger stations, goods between towns
  const kind = good === PEOPLE ? 'station' : 'town';
  const a = station(w, kind, 14, ROW - 1);
  const b = station(w, kind, 48, ROW - 1);
  if (loco.gauge === 'hyperloop') {
    // the tube takes no wire: a terminal on the line, on the grid, feeds it
    station(w, 'tube_terminal', 52, ROW);
    w.fleet.onGrid = () => true;
    w.stores.grid.amounts.set('power', 10_000);
  } else if (drawsWire(loco)) {
    for (let x = FROM; x <= TO; x++)
      if (!builder.placeSupply(x, ROW, 'catenary')) throw new Error(`no wire at ${x}`);
    for (let x = 6; x <= 58; x += 10) {
      if (!builder.placeBuilding(x, ROW + 1, 'substation', 0)) throw new Error(`no battery ${x}`);
      if (!builder.placeBuilding(x, ROW + 3, 'hydro_plant', 0))
        if (!builder.placeBuilding(x, ROW + 3, 'power_plant', 0)) throw new Error(`no plant ${x}`);
    }
    w.stores.grid.amounts.set('power', 10_000);
  }
  // passenger stations keep no goods: an atomic engine's rods need a store somewhere
  if (isAtomic(loco) && good === PEOPLE) station(w, 'warehouse', 32, ROW - 1);
  builder.free = false;
  w.towns.refresh();
  w.stores.refresh();
  // with no depot here, an atomic engine takes its rods from the store the player looks at
  if (isAtomic(loco)) w.stores.selected!.add(ROD, 5);
  if (good === PEOPLE) a.store(PEOPLE, 100);
  else w.stores.dockOf(a)!.amounts.set(good, 200);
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
  // goods land in the far town's store; people leave the train at the far station and are gone
  let aboard = 0;
  let alighted = 0;
  const arrived = () => (good === PEOPLE ? alighted : w.stores.dockOf(b)!.get(good));
  while (w.clock.time < end && arrived() <= 0) {
    w.clock.time += SIM_STEP;
    step.run(SIM_STEP, { mode: 'editor', weather: false });
    const now = t.wagons[0].cargo === PEOPLE ? t.wagons[0].amount : 0;
    if (now < aboard) alighted += aboard - now;
    aboard = now;
  }
  return { arrived: arrived(), state: t.state };
}

/** An engine of the wagon's own age and class: the strongest, or none. */
function engineFor(wagon: WagonDef): LocoDef | undefined {
  const age = opensIn(`wagon:${wagon.id}`);
  return content.locomotives
    .filter((l) => !l.retired && opensIn(`loco:${l.id}`) === age && classOf(l) === classOf(wagon))
    .sort((x, y) => y.power - x.power)[0];
}

describe('the rolling stock of the later ages', () => {
  const later = content.wagons.filter(
    (w) => !w.retired && w.capacity > 0 && opensIn(`wagon:${w.id}`) >= 1,
  );
  it('has freight wagons and coaches to try', () => {
    expect(later.filter((w) => w.carries !== 'people').length).toBeGreaterThan(5);
    expect(later.filter((w) => w.carries === 'people').length).toBeGreaterThan(3);
  });
  for (const wagon of later)
    it(`hauls a load in the ${wagon.name} behind an engine of its age and class`, () => {
      const loco = engineFor(wagon);
      expect(loco, `an engine for ${wagon.id}`).toBeTruthy();
      expect(classRunsOn(classOf(wagon), CLASS_LINE[classOf(loco!)])).toBe(true);
      const { arrived, state } = haul(loco!, wagon);
      expect(arrived, `${loco!.id} + ${wagon.id}: ${state}`).toBeGreaterThan(0);
    });

  // the loop above takes the strongest engine of a class: every maglev set runs with every maglev car
  const maglev = <T extends { gauge?: string }>(list: T[]) =>
    list.filter((v) => v.gauge === 'maglev');
  for (const loco of maglev(content.locomotives))
    for (const wagon of maglev(content.wagons))
      it(`hauls a load in the ${wagon.name} behind the ${loco.name}`, () => {
        const { arrived, state } = haul(loco, wagon);
        expect(arrived, state).toBeGreaterThan(0);
      });
});
