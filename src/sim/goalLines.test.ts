// What keeps the goals coming: a train counts on the rails it stands on and nowhere else, a
// successor stays on its own side, a yard is part of a goal's price, works leave a goal its
// material, and spare goods pay for a recipe.

import { describe, expect, it } from 'vitest';
import { simWorld, station, type SimWorld } from '../testing/simWorld';
import { craftResources } from '../gacha/crafting';
import { buildingFromLevel } from './buildings';
import { pacedStops, quickStops } from './autoStops';
import { TrainLoop } from './trainLoop';
import { goalPlan, stationPrice, type TrainGoal } from './trainGoal';
import { saleForMoney } from './supplyAdvice';
import { goalSteps } from './goalSteps';
import { depotSpot, goalStop } from './stopSpots';
import { nextGoals } from './suggestTrain';
import { grantDepot } from './startDepot';
import { defaultStop } from './trains';

const narrow = { kind: 'straight', cls: 'narrow', cls2: 'narrow' } as const;

/** A narrow depot with a line out of each side, not joined by rail. */
function twoLines() {
  const w = simWorld({ terrain: 'grass', size: 48, mode: 'normal' });
  w.builder.free = true;
  const depot = station(w, 'narrow_depot', 20, 20);
  const xs = depot.gateTiles().map((g) => g.x);
  const [west, east] = [Math.min(...xs), Math.max(...xs)];
  for (let i = 0; i <= 9; i++) {
    w.builder.placeTrack(east + i, 20, narrow, 1);
    w.builder.placeTrack(west - i, 20, narrow, 1);
  }
  const farm = station(w, 'farm', east + 5, 19);
  const quarry = station(w, 'quarry', west - 5, 19);
  w.builder.free = false;
  for (const id of ['rocket', 'mav490', 'narrow_box', 'mine_tub']) w.crafting.recipes.add(id);
  const store = w.stores.selected!;
  for (const id of [...craftResources(), 'water', 'food']) store.add(id, 5000);
  const loop = new TrainLoop(w, () => w.clock.time);
  return { w, loop, depot, farm, quarry, store, east, west };
}

function send(loop: TrainLoop, goal: TrainGoal, stop: number, depot: number) {
  const res = loop.buildAndSend(goal, { stops: [defaultStop(stop), defaultStop(depot)] });
  if (res.kind !== 'sent') throw new Error(JSON.stringify(res));
  return res.train;
}

describe('a train on its line', () => {
  it('takes no room on a line it does not stand on', () => {
    const { w, loop, depot, farm, east, west } = twoLines();
    const goal: TrainGoal = { locos: ['rocket'], wagons: ['narrow_box'], depotId: depot.id };
    const t = send(loop, goal, farm.id, depot.id);
    expect(t.headTile!.x).toBeGreaterThanOrEqual(east);
    expect(w.fleet.jamsFrom({ x: east, y: 20 })).toBe(true);
    expect(w.fleet.jamsFrom({ x: west, y: 20 })).toBe(false);
    expect([
      w.fleet.trainsFrom({ x: east, y: 20 }),
      w.fleet.trainsFrom({ x: west, y: 20 }),
    ]).toEqual([1, 0]);
  });

  it('is followed by one out of its own gate, or by none', () => {
    const { w, loop, depot, farm, quarry, west } = twoLines();
    const goal: TrainGoal = { locos: ['rocket'], wagons: ['narrow_box'], depotId: depot.id };
    send(loop, goal, farm.id, depot.id);
    const mine: TrainGoal = { locos: ['rocket'], wagons: ['mine_tub'], depotId: depot.id };
    const t = send(loop, mine, quarry.id, depot.id);
    expect(w.fleet.gateOfOwn(t)).toMatchObject({ x: west, y: 20 });
    const next = loop.buildAndSend({ ...mine, wagons: ['mine_tub', 'mine_tub'], replaces: t.id });
    expect(next.kind).toBe('sent');
    if (next.kind === 'sent') expect(next.train.headTile!.x).toBeLessThanOrEqual(west);
  });

  it('is followed on the rails it stands on, also with more of its stops on the other line', () => {
    const { w, loop, depot, farm, quarry, east, west } = twoLines();
    w.builder.free = true;
    const far = station(w, 'quarry', west - 8, 19);
    w.builder.free = false;
    const goal: TrainGoal = { locos: ['rocket'], wagons: ['narrow_box'], depotId: depot.id };
    const t = send(loop, goal, farm.id, depot.id);
    send(loop, { ...goal, wagons: ['mine_tub'] }, quarry.id, depot.id);
    t.schedule = [farm, depot, quarry, far].map((s) => defaultStop(s.id));
    expect(w.fleet.gateOfOwn(t)).toMatchObject({ x: east, y: 20 });
  });
});

describe('the place for a station', () => {
  it('is beside the rails of the gate that has none yet, and one put there serves the goal', () => {
    const { w, loop, depot, farm, quarry, west } = twoLines();
    const goal: TrainGoal = { locos: ['rocket'], wagons: ['mine_tub'], depotId: depot.id };
    send(loop, { ...goal, wagons: ['narrow_box'] }, farm.id, depot.id);
    w.builder.removeStation(quarry);
    expect(loop.plan(goal).blockers).toMatchObject([{ kind: 'stop', own: true }]);
    const step = goalSteps({ ...goal, wagons: ['narrow_tank'] }, w)?.find((s) => s.kind === 'stop');
    if (step) expect(step).toMatchObject({ own: true, done: false });
    const { spots } = goalStop(loop, goal);
    expect(spots.length).toBeGreaterThan(0);
    for (const p of spots) expect(p.x).toBeLessThan(west);
    const [at] = spots;
    const rot = [0, 1, 2, 3].find((v) => w.builder.checkStation(at.x, at.y, 'quarry', v).ok)!;
    expect(w.builder.placeStation(at.x, at.y, 'quarry', rot)).toBeTruthy();
    expect(loop.plan(goal).blockers).toEqual([]);
  });
});

describe('the place for a further depot', () => {
  it('takes the depot, clear of the rails there are, with room for a line before a gate', () => {
    const { w, loop } = twoLines();
    const at = depotSpot(loop, 'depot')!;
    expect(at).not.toBeNull();
    const built = grantDepot(w.builder, 'depot', at.x, at.y, at.rot)!;
    expect(built).not.toBeNull();
    const goal: TrainGoal = { locos: ['mav375'], wagons: ['flatbed'], depotId: built.id };
    expect(loop.gateLine(goal)).not.toBeNull();
  });
});

describe('track laid in one press', () => {
  it('runs out of the free gate, is paid for, and has room for the station the goal wants', () => {
    const { w, loop, depot, farm, quarry, west } = twoLines();
    const goal: TrainGoal = { locos: ['rocket'], wagons: ['mine_tub'], depotId: depot.id };
    send(loop, { ...goal, wagons: ['narrow_box'] }, farm.id, depot.id);
    w.builder.removeStation(quarry);
    for (let x = west - 9; x < west; x++) w.builder.removeTrack(x, 20);
    expect(goalStop(loop, goal)).toMatchObject({ spots: [], gates: [{ x: west, y: 20 }] });
    const plan = loop.gateLine(goal)!;
    expect(plan.affordable).toBe(true);
    // its price is told with the train's own, the station's too, and leaves it once it is laid
    const row = (id: string) => loop.allRows({ ...goal }).find((r) => r.id === id)?.need ?? 0;
    const [asked, own] = [row('wood'), loop.plan(goal).cost.wood ?? 0];
    expect(asked).toBeGreaterThanOrEqual(own + (plan.cost.wood ?? 0));
    const wood = w.stores.selected!.get('wood');
    expect(loop.layGateLine(goal)).toMatchObject({ gate: { x: west, y: 20 } });
    expect(w.stores.selected!.get('wood')).toBeCloseTo(wood - (plan.cost.wood ?? 0));
    expect(row('wood')).toBeCloseTo(asked - (plan.cost.wood ?? 0));
    expect(goalStop(loop, goal).spots.length).toBeGreaterThan(0);
  });

  it('is not offered where nothing can be laid', () => {
    const { w, loop, depot, farm } = twoLines();
    const goal: TrainGoal = { locos: ['rocket'], wagons: ['mine_tub'], depotId: depot.id };
    send(loop, goal, farm.id, depot.id);
    // both gates lead to a station: there is none to start from
    expect(w.fleet.freeGates(depot)).toEqual([]);
    expect(loop.gateLine(goal)).toBeNull();
  });
});

describe('a yard a goal asks for', () => {
  const ask = (w: SimWorld, depot: number): TrainGoal => ({
    locos: ['rocket'],
    wagons: ['mine_tub'],
    depotId: depot,
    yard: { defId: 'quarry', count: w.builder.kindCount('quarry') + 1 },
  });

  it('is in its price until it stands, and is a step only once it can be paid', () => {
    const { w, depot, store } = twoLines();
    const goal = ask(w, depot.id);
    const plain = goalPlan({ ...goal, yard: undefined }, w).cost;
    const price = stationPrice('quarry', w.builder);
    const full = goalPlan(goal, w);
    for (const [id, n] of Object.entries(price)) expect(full.cost[id]).toBe((plain[id] ?? 0) + n);
    expect(full.blockers).toMatchObject([{ kind: 'yard', defId: 'quarry' }]);
    store.take('wood', store.get('wood'));
    const poor = goalPlan(goal, w);
    expect(poor.blockers.filter((b) => b.kind === 'yard')).toEqual([]);
    expect(poor.rows.find((r) => r.id === 'wood')!.short).toBeGreaterThan(0);
    expect(poor.ready).toBe(false);
  });
});

describe('works beside the goal', () => {
  it('leave it the material it needs more than what they make', () => {
    const { loop, store, depot } = twoLines();
    const grinder = buildingFromLevel([5, 5, 'grinder', 0] as never);
    const goal: TrainGoal = { locos: ['mav490'], wagons: ['mine_tub'], depotId: depot.id };
    expect(loop.keepsBack(grinder, store)).toBe(false);
    loop.deps.crafting.goal = { ...goal, locos: ['mav490', 'mav490'] };
    const cost = loop.plan(loop.goal!).cost;
    store.take('stone', store.get('stone') - cost.stone * 0.9);
    expect(loop.keepsBack(grinder, store)).toBe(true);
    // iron is what the goal lacks most: the stone is for the works then
    store.take('iron', store.get('iron'));
    expect(loop.keepsBack(grinder, store)).toBe(false);
  });
});

describe('goods to spare', () => {
  it('pay for what the money does not, and never with what the goal takes', () => {
    const { w, store } = twoLines();
    for (const [id, n] of [...store.held()]) store.take(id, n);
    w.economy.money = 0;
    store.add('iron', 100);
    expect(saleForMoney(1000, w)).toMatchObject({ kind: 'sell', good: 'iron' });
    expect(saleForMoney(1000, w)!.money).toBeGreaterThanOrEqual(1000);
    expect(saleForMoney(1000, w, { iron: 100 })).toBeNull();
    expect(saleForMoney(1e9, w)).toBeNull();
    // toward a sum out of reach, only where that is asked for
    expect(saleForMoney(1e9, w, {}, true)).toMatchObject({ kind: 'sell', good: 'iron' });
    w.economy.money = 1000;
    expect(saleForMoney(1000, w)).toBeNull();
  });
});

describe('waits on an automatic route', () => {
  it('are shared as it grows, and never longer than on a new train', () => {
    const stops = [1, 2, 3, 4, 5].map((id) => ({ ...defaultStop(id), waitFull: true }));
    const quick = quickStops(stops)[0].maxDwell!;
    const total = (n: number) => pacedStops(stops.slice(0, n)).reduce((a, s) => a + s.maxDwell!, 0);
    for (let n = 1; n <= 5; n++) {
      expect(pacedStops(stops.slice(0, n)).every((s) => s.maxDwell! <= quick)).toBe(true);
      expect(total(n)).toBeLessThanOrEqual(quick + 1e-6);
    }
  });

  it('are never longer than the train ever waits by itself', () => {
    const stops = [1, 2, 3].map((id) => ({ ...defaultStop(id), waitFull: true }));
    for (const s of [...quickStops(stops, 20), ...pacedStops(stops, 20)]) {
      expect(s.maxDwell).toBeLessThanOrEqual(20);
      expect(s.firstDwell).toBeLessThanOrEqual(20);
    }
    // a limit the player set stands
    expect(quickStops([{ ...stops[0], maxDwell: 90 }], 20)[0].maxDwell).toBe(90);
  });
});

describe('a player with full lines', () => {
  it('is offered the next engine to learn in an old one’s place, once spare goods pay for it', () => {
    const { w, loop, depot, farm, quarry } = twoLines();
    const goal: TrainGoal = { locos: ['mav490'], wagons: ['narrow_box'], depotId: depot.id };
    send(loop, goal, farm.id, depot.id);
    send(loop, { ...goal, wagons: ['mine_tub'] }, quarry.id, depot.id);
    for (const g of nextGoals(w)) expect(loop.plan(g).blockers.length).toBeLessThanOrEqual(2);
    expect(nextGoals(w).length).toBeGreaterThan(0);
  });
});
