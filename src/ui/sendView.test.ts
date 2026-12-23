import { describe, expect, it, vi } from 'vitest';
import { simWorld, station, line, type SimWorld } from '../testing/simWorld';
import { craftResources } from '../gacha/crafting';
import { TrainLoop, FIRST_ROUND_DWELL } from '../sim/trainLoop';
import { rules } from '../sim/rules';
import { goalPlan, type TrainGoal } from '../sim/trainGoal';
import { daySeconds } from '../sim/rules';
import { SimStep } from '../sim/step';
import { SIM_STEP } from '../sim/time';
import { loopOffer, sendStep, stopFor } from './sendView';
import { changeLine, goalShare, spent } from './goalCardView';
import { itemDef } from '../gacha/items';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

/** A standard depot with a farm `track` tiles of branch line out of one gate; 0 lays none. */
function world(track = 14, farm = true) {
  const w = simWorld({ terrain: 'grass', size: 64, mode: 'normal' });
  w.builder.free = true;
  const depot = station(w, 'depot', 12, 30);
  w.builder.free = false;
  const gate = [...depot.gateTiles()].sort((a, b) => b.x - a.x)[0];
  if (track) line(w, gate.x, gate.y, gate.x + track - 1);
  w.builder.free = true;
  if (track && farm) station(w, 'farm', gate.x + track - 2, gate.y - 1);
  w.builder.free = false;
  w.economy.money = rules.startMoney;
  for (const id of ['mav375', 'flatbed', 'mav490', 'narrow_box']) w.crafting.recipes.add(id);
  const store = w.stores.selected!;
  for (const id of [...craftResources(), 'water', 'food']) store.add(id, 1000);
  const loop = new TrainLoop(w, () => w.clock.time);
  const goal: TrainGoal = { locos: ['mav375'], wagons: ['flatbed'], depotId: depot.id };
  return { w, loop, goal, depot, gate };
}

function run(w: SimWorld, seconds: number) {
  const step = new SimStep(w);
  for (let t = 0; t < seconds; t += SIM_STEP) {
    w.clock.time += SIM_STEP;
    step.run(SIM_STEP, { mode: 'play', weather: false });
  }
}

describe('sendStep', () => {
  it('says the one thing in the way, and says nothing once it is fixed', () => {
    expect(sendStep(world(0).goal, world(0).loop.deps)?.kind).toBe('noTrack');
    const { w, loop, goal, gate } = world(14, false);
    const step = sendStep(goal, loop.deps)!;
    expect(step.kind).toBe('noStation');
    expect(step.report).toBeTruthy();
    w.builder.free = true;
    station(w, 'farm', gate.x + 12, gate.y - 1);
    expect(sendStep(goal, loop.deps)?.kind).toBe('ready');
  });

  it('offers the way out when a train is already out on the single line', () => {
    const { loop, goal } = world();
    expect(loop.buildAndSend(goal).kind).toBe('sent');
    const step = sendStep(goal, loop.deps)!;
    expect(['jam', 'busy']).toContain(step.kind);
  });

  it('a narrow line at the depot is no line of a standard train', () => {
    const { w, loop, goal, depot } = world(0);
    const west = [...depot.gateTiles()].sort((a, b) => a.x - b.x)[0];
    w.builder.free = true;
    for (let x = west.x; x > west.x - 8; x--)
      w.builder.placeTrack(x, west.y, { kind: 'straight', cls: 'narrow', cls2: 'narrow' }, 1);
    station(w, 'farm', west.x - 6, west.y - 1);
    w.builder.free = false;
    expect(sendStep(goal, loop.deps)?.kind).toBe('noTrack');
    expect(loop.jams(goal)).toBe(false);
  });
});

describe('the track a train needs out of the gate', () => {
  it('is not asked for again when a train stands ahead on track that is long enough', () => {
    const { w, loop, goal, depot } = world(8);
    expect(goalPlan(goal, loop.deps).blockers).toEqual([]);
    expect(loop.buildAndSend(goal).kind).toBe('sent');
    const train = w.fleet.trains[0];
    // wherever the first train has got to, the track is as long as it was
    for (let i = 0; i < 40 && train; i++) {
      run(w, 1);
      expect(w.fleet.runShort(goal.locos, goal.wagons, depot)).toBeNull();
    }
  });
});

describe('a train the game routed', () => {
  it('leaves its first stop soon, with what it has, and later ones within the rule', () => {
    const { w, loop, goal } = world();
    const res = loop.buildAndSend(goal);
    expect(res.kind).toBe('sent');
    const train = w.fleet.trains[0];
    for (const s of train.schedule.filter((s) => s.waitFull)) {
      expect(s.firstDwell).toBe(FIRST_ROUND_DWELL);
      expect(s.maxDwell).toBe(rules.firstTrainWaitSeconds);
    }
    let waited = 0;
    for (let t = 0; t < daySeconds() * 2 && !train.lastTrip; t += 1) {
      run(w, 1);
      if (train.state === 'loading') waited = Math.max(waited, train.stateTime);
    }
    expect(train.lastTrip).not.toBeNull();
    expect(waited).toBeLessThanOrEqual(FIRST_ROUND_DWELL + 1);
  });

  it('keeps a schedule the player set', () => {
    const { w, loop, goal, depot } = world();
    const stops = w.fleet.autoSchedule(depot);
    expect(loop.buildAndSend(goal, { stops }).kind).toBe('sent');
    expect(w.fleet.trains[0].schedule.every((s) => !s.firstDwell && !s.maxDwell)).toBe(true);
  });
});

describe('the goal’s materials', () => {
  const rows = [{ id: 'coal', have: 8.4, need: 12, short: 3.6 }];
  it('counts what has gone since the last look', () => {
    expect(spent(new Map([['coal', 10.9]]), rows)).toEqual([{ id: 'coal', used: 2 }]);
    expect(spent(new Map([['coal', 8]]), rows)).toEqual([]);
    expect(spent(new Map(), rows)).toEqual([]);
  });
  it('says how much of a delivery the goal lacked', () => {
    const wood = { id: 'wood', have: 60, need: 24, short: 0 };
    expect(goalShare({ wood: 48 }, [wood])).toEqual([{ id: 'wood', units: 48, share: 12 }]);
    expect(goalShare({ wood: 4 }, [wood])).toEqual([]);
    expect(goalShare({ wheat: 4 }, [wood])).toEqual([]);
  });
  it('puts a station that makes what is short on an empty line', () => {
    const goal = { locos: ['mav375'], wagons: ['wood_hopper', 'flatbed'], depotId: null };
    expect(stopFor(goal, ['wood'], 0)).toBe('lumber');
    expect(stopFor(goal, [], 0)).toBe('farm');
  });
});

describe('the words of a proposed train', () => {
  const goal = { locos: ['mav375'], wagons: ['flatbed'], depotId: null };
  it('name the engine and say what it brings', () => {
    const said = changeLine(goal, new Set(['mav375']), 0, false, new Set(['wood']));
    expect(said.engine).toBe(itemDef('mav375').name);
    expect(said.brings).toContain('wood');
  });
});

describe('a passing loop the game offers', () => {
  const goal = { locos: ['mav375'], wagons: [], depotId: null };
  it('is none while the game cannot lay one, or says why not', () => {
    expect(loopOffer({}, goal)).toBeNull();
    expect(loopOffer({ passingLoop: () => ({ reason: 'no' }), layLoop: () => 1 }, goal)).toBeNull();
  });
  it('carries its cost and lays the loop', () => {
    const lay = vi.fn();
    const found = { cost: { wood: 3 }, at: { x: 1, y: 2 }, affordable: true };
    const offer = loopOffer({ passingLoop: () => found, layLoop: lay }, goal)!;
    offer.lay();
    expect(offer.cost).toEqual({ wood: 3 });
    expect(lay).toHaveBeenCalledWith(goal);
  });
});
