// A train that finds no way though track leads to its stop says what bars it: a line its class may
// not use, or a bridge too weak for it. Found in the running game: a Black Five on a line that an
// older save turned into Branch Line said only "No track leads to ...", with the track in plain view.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { simWorld, station, type SimWorld } from '../testing/simWorld';
import { sceneLengths } from '../testing/modelFixtures';
import { ENGLISH } from '../strings';
import type { TrackClass } from '../world/track';
import { rules, DEFAULT_RULES } from './rules';
import { SimStep } from './step';
import { setSupplyMode, DEFAULT_SUPPLY } from './supply';
import { defaultStop, resetTrainIds, type Train } from './trains';
import { resetStationIds } from './stations';

sceneLengths();
vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setSupplyMode(DEFAULT_SUPPLY);
  resetTrainIds();
  resetStationIds();
});

const EAST = 72;
/** the row of the line: that of the depot's gate */
let ROW = 0;

/** A depot, a farm and a town on one straight Main Line, and a train on its way to the farm. */
function scene(): { w: SimWorld; t: Train } {
  const w = simWorld({ terrain: 'grass', size: 96 });
  w.builder.free = true;
  const depot = station(w, 'depot', 20, 40, 0),
    gate = depot.gateTiles().reduce((a, b) => (b.x + b.y > a.x + a.y ? b : a));
  ROW = gate.y;
  for (let x = gate.x; x <= EAST; x++)
    if (!w.builder.placeTrack(x, ROW, { kind: 'straight', cls: 'main' }, 1))
      throw new Error(`no track at ${x},${ROW}`);
  const farm = station(w, 'farm', 55, ROW + 1, 0);
  const town = station(w, 'town', 66, ROW + 1, 0);
  const loco = w.inventory.add('black_five', 0);
  const t = w.fleet.create(
    [loco.uid],
    [w.inventory.add('boxcar', 0).uid],
    [defaultStop(farm.id), defaultStop(town.id)],
    'T1',
    'schedule',
    depot.id,
  );
  if (typeof t === 'string') throw new Error(t);
  t.coal = t.coalCap;
  t.water = t.waterCap;
  return { w, t };
}
/** Lays the line between the depot and the farm again, of another class. */
function relay(w: SimWorld, cls: TrackClass) {
  for (let x = 45; x <= 47; x++) {
    w.builder.removeTrack(x, ROW);
    if (!w.builder.placeTrack(x, ROW, { kind: 'straight', cls }, 1)) throw new Error('no track');
  }
}

/** Steps the world for `seconds` of game time. */
function run(w: SimWorld, seconds: number) {
  const step = new SimStep(w),
    end = w.clock.time + seconds;
  while (w.clock.time < end) w.clock.run((gdt) => step.run(gdt, { mode: 'play', weather: false }));
}

describe('a way that is barred', () => {
  it('goes unmentioned while the train can run it', () => {
    const { t } = scene();
    expect(t.state).toBe('moving');
    expect(t.lastMessage).toBe('');
  });

  it('names the line the train may not use, until the line is upgraded', () => {
    const { w, t } = scene();
    relay(w, 'branch');
    run(w, 30);
    expect(t.state).toBe('noRoute');
    expect(t.lastMessage).toBe(ENGLISH.trainNote.lineBars(ENGLISH.toolbar.trackClass.branch));
    run(w, 10);
    expect(t.lastMessage).toBe(ENGLISH.trainNote.lineBars(ENGLISH.toolbar.trackClass.branch));
    relay(w, 'main');
    run(w, 10);
    expect(t.state).toBe('moving');
    expect(t.lastMessage).toBe('');
  });

  it('names a bridge that is too weak for the train', () => {
    const { w, t } = scene();
    w.track.get(46, ROW)!.bridgeCapacity = 50;
    expect(t.dispatch(w.track, w.builder, w.map)).toBe(false);
    expect(t.lastMessage).toBe(ENGLISH.trainNote.bridgeBars(50));
  });

  it('says nothing of a line when no track leads there at all', () => {
    const { w, t } = scene();
    relay(w, 'branch');
    w.builder.removeTrack(50, ROW);
    t.lastMessage = '';
    expect(t.dispatch(w.track, w.builder, w.map)).toBe(false);
    expect(t.lastMessage).toBe('');
  });
});
