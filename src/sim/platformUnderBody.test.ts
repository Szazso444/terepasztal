// A train whose body stands on a platform of its next stop (a long consist at one station covers the
// platform of the next on a short line) is at that stop, and a depot refusal names what is really
// wrong. Found by hand in the running game: seed 4242, a narrow depot at 79,79, narrow track along
// row 79 from x 81 to 101, a Farm at 85,80 and a Town at 83,78 (its platform is 83,79 and 84,79).
// A Mav 490 with two boxcars and a tank wagon loaded at the farm with its tail on 81,79, the whole
// town platform under its own body, and stood in `noRoute` for good.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { simWorld, station, type SimWorld } from '../testing/simWorld';
import { sceneLengths } from '../testing/modelFixtures';
import { STR } from '../strings';
import { rules, DEFAULT_RULES } from './rules';
import { SimStep, type StepContext } from './step';
import { setSupplyMode, DEFAULT_SUPPLY } from './supply';
import { defaultStop, resetTrainIds, type StopPlan } from './trains';
import { resetStationIds, type Station } from './stations';

// a scene laid out tile by tile: see sceneLengths
sceneLengths();

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setSupplyMode(DEFAULT_SUPPLY);
  resetTrainIds();
  resetStationIds();
});

const ROW = 79;
/** Each case steps a few thousand ticks under the one shared sim step. */
const SLOW = { timeout: 180_000 };

/** The layout above; `last` is the east end of the narrow line, `cars` what follows the engine. */
function scene(
  cars: string[],
  last: number,
  stops?: (w: SimWorld, farm: Station, town: Station) => StopPlan[],
) {
  const w = simWorld({ terrain: 'grass', size: 128 });
  w.builder.free = true;
  const depot = station(w, 'narrow_depot', 79, ROW, 0);
  for (let x = 81; x <= last; x++)
    if (!w.builder.placeTrack(x, ROW, { kind: 'straight', cls: 'narrow' }, 1))
      throw new Error(`no track at ${x},${ROW}`);
  const farm = station(w, 'farm', 85, ROW + 1, 0);
  const town = station(w, 'town', 83, ROW - 1, 0);
  const loco = w.inventory.add('mav490', 0);
  const wagons = cars.map((id) => w.inventory.add(id, 0).uid);
  const plan = stops ? stops(w, farm, town) : w.fleet.autoSchedule(depot);
  const t = w.fleet.create([loco.uid], wagons, plan, 'T1', 'schedule', depot.id);
  if (typeof t === 'string') throw new Error(t);
  t.coal = t.coalCap;
  t.water = t.waterCap;
  t.oil = t.oilCap;
  return { w, depot, farm, town, t };
}

/** Steps the world for `seconds` of game time, calling `each` after every step. */
function run(w: SimWorld, seconds: number, each: () => void) {
  const step = new SimStep(w);
  const ctx: StepContext = { mode: 'play', weather: false };
  const end = w.clock.time + seconds;
  while (w.clock.time < end) {
    w.clock.run((gdt) => step.run(gdt, ctx));
    each();
  }
}

const LONG = ['narrow_box', 'narrow_box', 'narrow_tank'];

describe('a train with its body on the platform of its next stop', () => {
  it('is at that stop: it never stands in noRoute, and calls at both stations', SLOW, () => {
    const { w, t, farm, town } = scene(LONG, 101);
    // the layout is the one that failed: the town's whole platform is under the train at the farm
    expect(w.builder.platformTiles(town).map((p) => p.x)).toEqual([83, 84]);
    expect(t.length).toBeGreaterThan(w.builder.platformTiles(town).length + 1);
    const called = new Set<number>();
    const states = new Set<string>();
    run(w, 400, () => {
      states.add(t.state);
      if (t.atStation) called.add(t.atStation.id);
    });
    expect(states.has('noRoute')).toBe(false);
    expect(called.has(farm.id)).toBe(true);
    expect(called.has(town.id)).toBe(true);
  });

  it('is at that stop wherever the line ends', SLOW, () => {
    // the same two stations on a line that ends at once behind the farm, and on longer ones
    for (const last of [86, 90, 101]) {
      const { w, t, town } = scene(LONG, last);
      const called = new Set<number>();
      run(w, 300, () => {
        expect(t.state, `line to ${last}`).not.toBe('noRoute');
        if (t.atStation) called.add(t.atStation.id);
      });
      expect(called.has(town.id), `line to ${last}`).toBe(true);
    }
  });

  it('does not call at a stop it only stands over when that is not its next one', SLOW, () => {
    // farm, then a warehouse far down the line: the town platform under the train at the farm is
    // passed, and the train calls nowhere but where it is bound
    const { w, t, farm, town } = scene(LONG, 120, (ww, f) => {
      const far = station(ww, 'warehouse', 110, ROW + 1, 0);
      return [defaultStop(f.id), defaultStop(far.id)];
    });
    const called: number[] = [];
    run(w, 600, () => {
      const id = t.atStation?.id;
      if (id !== undefined && called[called.length - 1] !== id) called.push(id);
      expect(t.state).not.toBe('noRoute');
    });
    expect(called).not.toContain(town.id);
    expect(called[0]).toBe(farm.id);
    expect(called.length).toBeGreaterThan(1);
  });
});

describe('the depot refusal while a train stands just past its gate', () => {
  it('never says the track ends where it goes on', SLOW, () => {
    const { w, t, depot } = scene(LONG, 101);
    // the first train loads at the farm with its tail on the first tiles of the line
    run(w, 30, () => undefined);
    expect(t.state).toBe('loading');
    const loco = w.inventory.add('mav490', 0);
    const check = w.fleet.dispatchCheck([loco.uid], [], [], depot.id);
    expect(check.gate).toBeNull();
    expect(check.reason).not.toBeNull();
    // the line beyond the gate runs on for twenty tiles: no refusal may say it ends
    for (const g of depot.gateTiles())
      expect(check.reason).not.toContain(STR.compat.gateStub(g.x, g.y));
    expect(check.reason).toMatch(/train|vonat/i);
  });
});
