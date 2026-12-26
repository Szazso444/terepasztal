// A goal that replaces a running train: only what is new is built, no vehicle is lost or doubled,
// a refusal costs nothing, the goal survives a save, and the replacements offered are steps up.

import { describe, expect, it } from 'vitest';
import { simWorld, station, type SimWorld } from '../testing/simWorld';
import { craftResources, sanitizeGoal } from '../gacha/crafting';
import { itemDef, locoDef } from '../gacha/items';
import { gaugeOf } from './compat';
import { Rng } from '../engine/rng';
import { TrainLoop } from './trainLoop';
import { goalPlan, type TrainGoal } from './trainGoal';
import { nextGoals } from './suggestTrain';
import type { TrainReward } from './trainReward';

/** A narrow depot with a farm down one line, which one train has to itself. */
function world() {
  const w = simWorld({ terrain: 'grass', size: 48, mode: 'normal' });
  w.builder.free = true;
  const depot = station(w, 'narrow_depot', 20, 20);
  const gate = Math.max(...depot.gateTiles().map((g) => g.x));
  for (let x = gate; x <= gate + 5; x++)
    w.builder.placeTrack(x, 20, { kind: 'straight', cls: 'narrow', cls2: 'narrow' }, 1);
  const farm = station(w, 'farm', gate + 4, 19);
  w.builder.free = false;
  for (const id of ['rocket', 'mav490', 'narrow_box', 'mine_tub']) w.crafting.recipes.add(id);
  const store = w.stores.selected!;
  for (const id of [...craftResources(), 'water', 'food']) store.add(id, 5000);
  const loop = new TrainLoop(w, () => w.clock.time);
  const goal: TrainGoal = { locos: ['rocket'], wagons: ['narrow_box'], depotId: depot.id };
  const sent = loop.buildAndSend(goal);
  if (sent.kind !== 'sent') throw new Error(sent.kind);
  return { w, loop, depot, farm, store, train: sent.train, goal };
}

const stock = (w: SimWorld) => craftResources().map((id) => w.stores.selected!.get(id));
const uids = (w: SimWorld) => w.inventory.items.map((i) => i.uid).sort((a, b) => a - b);

/** Every vehicle is in the shed or in exactly the one train that holds it. */
function consistent(w: SimWorld) {
  const held = w.fleet.trains.flatMap((t) =>
    [...t.locos, ...t.wagons].map((v) => ({ uid: v.uid, train: t.id })),
  );
  expect(new Set(held.map((h) => h.uid)).size).toBe(held.length);
  for (const h of held) expect(w.inventory.byUid(h.uid)?.assigned).toBe(h.train);
  expect(w.inventory.items.filter((i) => i.assigned !== null)).toHaveLength(held.length);
}

describe('a goal that replaces a train', () => {
  it('builds only what is new and takes over the stops, mode, name and colour', () => {
    const { w, loop, train } = world();
    train.colour = 3;
    const before = stock(w);
    const goal: TrainGoal = {
      locos: ['mav490'],
      wagons: ['narrow_box', 'narrow_box', 'narrow_box'],
      depotId: null,
      replaces: train.id,
    };
    const plan = loop.plan(goal);
    expect(plan.replaces).toBe(train.id);
    expect(plan.blockers).toEqual([]);
    const free = w.inventory.free('wagon').filter((i) => i.defId === 'narrow_box').length;
    // the free mav490 and the wagons in the shed are taken before anything is built
    expect(plan.toBuild).toEqual(Array(2 - free).fill('narrow_box'));
    expect(loop.jams(goal)).toBe(false);
    const old = w.inventory.byUid(train.locos[0].uid)!;
    const stops = train.schedule.map((s) => s.stationId);
    const res = loop.buildAndSend(goal);
    expect(res).toMatchObject({ kind: 'sent', replaced: { id: train.id, name: train.name } });
    if (res.kind !== 'sent') return;
    expect(w.fleet.trains).toEqual([res.train]);
    expect(res.train.schedule.map((s) => s.stationId)).toEqual(stops);
    // named after its engine until the player names it
    expect([res.train.name, res.train.mode, res.train.colour]).toEqual([
      `${locoDef(goal.locos[0]).name} ${train.id}`,
      train.mode,
      3,
    ]);
    expect(old.assigned).toBeNull();
    expect(stock(w)).not.toEqual(before);
    consistent(w);
  });

  it('keeps the old train and every material when it refuses', () => {
    const { w, loop, depot, train } = world();
    // the line is cut: the new train could not reach the old one's stop
    w.builder.removeTrack(Math.max(...depot.gateTiles().map((g) => g.x)) + 2, 20);
    const goal: TrainGoal = {
      locos: ['mav490'],
      wagons: ['narrow_box', 'narrow_box', 'narrow_box'],
      depotId: null,
      replaces: train.id,
    };
    const before = [stock(w), uids(w)];
    expect(loop.buildAndSend(goal).kind).not.toBe('sent');
    expect([stock(w), uids(w)]).toEqual(before);
    expect(w.fleet.trains).toEqual([train]);
    consistent(w);
  });

  it('neither loses nor doubles a vehicle over random replacements', () => {
    const { w, loop } = world();
    const rng = new Rng(7);
    let replaced = 0;
    for (let i = 0; i < 40; i++) {
      for (const id of craftResources()) w.stores.selected!.add(id, 500);
      const old = w.fleet.trains[0];
      const had = uids(w);
      const res = loop.buildAndSend({
        locos: [rng.next() < 0.5 ? 'rocket' : 'mav490'],
        wagons: Array.from({ length: 1 + Math.floor(rng.next() * 6) }, () =>
          rng.next() < 0.5 ? 'narrow_box' : 'mine_tub',
        ),
        depotId: null,
        replaces: old.id,
      });
      const built = res.kind === 'sent' ? res.built.length : 0;
      if (res.kind === 'sent') replaced++;
      expect(uids(w)).toEqual(expect.arrayContaining(had));
      expect(uids(w)).toHaveLength(had.length + built);
      expect(w.fleet.trains).toHaveLength(1);
      consistent(w);
    }
    expect(replaced).toBeGreaterThan(20);
  });

  it('is an ordinary goal once the train is gone', () => {
    const { w, loop, train } = world();
    const goal: TrainGoal = {
      locos: ['rocket'],
      wagons: ['narrow_box'],
      depotId: null,
      replaces: train.id,
    };
    loop.setGoal(goal);
    w.fleet.recall(train);
    expect(goalPlan(goal, w).replaces).toBeUndefined();
    loop.tick();
    expect(loop.goal).toEqual({ locos: goal.locos, wagons: goal.wagons, depotId: null });
  });

  it('travels with the save; a save without it stays as it was', () => {
    const { w, loop, train } = world();
    const goal: TrainGoal = { locos: ['mav490'], wagons: [], depotId: null, replaces: train.id };
    loop.setGoal(goal);
    w.crafting.saved = [goal];
    const json = JSON.parse(JSON.stringify(w.crafting.toJSON()));
    expect(json.goal.replaces).toBe(train.id);
    // a saved consist is not tied to a train of one game
    expect(json.saved[0].replaces).toBeUndefined();
    w.crafting.load(json);
    expect(w.crafting.goal).toEqual(goal);
    const plain = { locos: goal.locos, wagons: goal.wagons, depotId: null };
    expect(sanitizeGoal(plain)).toEqual(plain);
    expect(sanitizeGoal({ ...plain, replaces: 'x' })).toEqual(plain);
  });

  it('is told against what the old train brought', () => {
    const { w, loop, train } = world();
    train.lastTrip = { ...train.trip, startedAt: 0, endedAt: 1, worth: 70, income: 0 };
    const told: TrainReward[] = [];
    loop.listen({ reward: (r) => told.push(r) });
    const res = loop.buildAndSend({
      locos: ['rocket'],
      wagons: ['narrow_box', 'narrow_box'],
      depotId: null,
      replaces: train.id,
    });
    if (res.kind !== 'sent') throw new Error(res.kind);
    res.train.trip.delivered.wheat = 100;
    res.train.trip.worth = 200;
    res.train.state = 'moving';
    loop.tick();
    w.clock.time += 10;
    loop.tick();
    expect(told).toMatchObject([{ perDayBefore: 70, perDayAfter: 200, replaced: train.name }]);
  });
});

/** The same, with a second farm and train out of the other gates: no gate and no line is free. */
function full() {
  const one = world();
  const { w, loop, depot } = one;
  w.builder.free = true;
  const gate = Math.min(...depot.gateTiles().map((g) => g.x));
  for (let x = gate - 5; x <= gate; x++)
    w.builder.placeTrack(x, 20, { kind: 'straight', cls: 'narrow', cls2: 'narrow' }, 1);
  station(w, 'farm', gate - 4, 19);
  w.builder.free = false;
  const sent = loop.buildAndSend({ locos: ['rocket'], wagons: ['narrow_box'], depotId: depot.id });
  if (sent.kind !== 'sent') throw new Error(sent.kind);
  expect(w.fleet.freeGates(depot)).toEqual([]);
  return one;
}

describe('with every line taken', () => {
  it('offers only steps up for the running train', () => {
    const { w, loop, farm } = full();
    farm.store('wheat', 500);
    let rounds = 0;
    for (; rounds < 6; rounds++) {
      const offered = nextGoals(w);
      // no further narrow train could run; a dream of a wider gauge has a depot of its own
      for (const g of offered.filter((g) => g.replaces === undefined))
        expect(gaugeOf(itemDef(g.locos[0]))).not.toBe('narrow');
      const goals = offered.filter((g) => g.replaces !== undefined);
      if (!goals.length) break;
      const next = goals[0];
      const old = w.fleet.byId(next.replaces!)!;
      const was = old.locos[0].def;
      const now = locoDef(next.locos[0]);
      expect(now.power).toBeGreaterThanOrEqual(was.power);
      expect(now.speed).toBeGreaterThanOrEqual(was.speed);
      expect(next.wagons.length).toBeGreaterThanOrEqual(old.wagons.length);
      expect(next.locos[0] !== was.id || next.wagons.length > old.wagons.length).toBe(true);
      // a yard it asks for is a step of its own (goalLines.test.ts), and nothing else may stand in the way
      if (next.yard) {
        expect(loop.plan(next).blockers.map((b) => b.kind)).toEqual(['yard']);
        break;
      }
      // one longer than its rails asks for more of them first, and the game can lay them
      if (loop.plan(next).blockers.some((b) => b.kind === 'room'))
        expect(loop.layGateLine(next)).not.toBeNull();
      // the other train may hang over the gate out of the shed: it moves on
      for (let i = 0; i < 6000 && loop.waitsForGate(next); i++) {
        w.clock.time += 0.1;
        w.fleet.tick(0.1, w.clock.time);
      }
      expect(loop.buildAndSend(next).kind).toBe('sent');
      expect(w.fleet.trains).toHaveLength(2);
      consistent(w);
    }
    expect(rounds).toBeGreaterThan(0);
  });

  it('leaves a train on a contract alone', () => {
    const { w, farm, train } = full();
    farm.store('wheat', 500);
    train.job = {} as never;
    expect(nextGoals(w).filter((g) => g.replaces === train.id)).toEqual([]);
  });
});
