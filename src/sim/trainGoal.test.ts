import { afterEach, describe, it, expect } from 'vitest';
import type { Game } from '../game';
import { station, simWorld, line } from '../testing/simWorld';
import { Rng } from '../engine/rng';
import { LOCOS, WAGONS, isRetired } from '../gacha/items';
import { craftResources } from '../gacha/crafting';
import { MAX_LOCOS, MAX_WAGONS } from './fleet';
import { rules } from './rules';
import {
  addToGoal,
  buildGoal,
  emptyGoal,
  goalOf,
  goalPlan,
  removeFromGoal,
  type LoopDeps,
  type TrainGoal,
} from './trainGoal';

// both a headless world and the game itself give the loop what it reads
const satisfied: Game extends LoopDeps ? true : never = true;

const before = { ...rules };
afterEach(() => Object.assign(rules, before));

/** A narrow depot with a line to a farm, and a stock of every building material. */
function world(amount = 5000, farm = true) {
  const w = simWorld({ terrain: 'grass', size: 48 });
  const depot = station(w, 'narrow_depot', 20, 20);
  const gate = depot.gateTiles()[0];
  w.builder.free = true;
  for (let i = 0; i < 8; i++) {
    const dx = gate.x > depot.x ? 1 : -1;
    w.builder.placeTrack(
      gate.x + dx * i,
      gate.y,
      { kind: 'straight', cls: 'narrow', cls2: 'narrow' },
      1,
    );
  }
  if (farm) station(w, 'farm', gate.x + (gate.x > depot.x ? 6 : -6), gate.y - 1);
  w.builder.free = false;
  const store = w.stores.selected!;
  for (const id of craftResources()) store.add(id, amount);
  return { w, depot, store };
}

const MODELS = [...LOCOS, ...WAGONS].filter((d) => !isRetired(d.id)).map((d) => d.id);

describe('goalPlan', () => {
  it('accounts for every vehicle once, takes free copies first and sums the cost', () => {
    expect(satisfied).toBe(true);
    const { w } = world();
    const rng = new Rng(3);
    for (let n = 0; n < 200; n++) {
      let goal = emptyGoal();
      for (let i = rng.int(0, 11); i >= 0; i--) goal = addToGoal(goal, rng.pick(MODELS));
      const plan = goalPlan(goal, w);
      const used = [...plan.useUids.locos, ...plan.useUids.wagons];
      expect(new Set(used).size).toBe(used.length);
      expect(used.length + plan.toBuild.length).toBe(goal.locos.length + goal.wagons.length);
      for (const uid of used) expect(w.inventory.byUid(uid)!.assigned).toBeNull();
      for (const id of plan.toBuild) {
        const free = w.inventory.items.filter((i) => i.defId === id).map((i) => i.uid);
        expect(free.every((u) => used.includes(u))).toBe(true);
      }
      const sum: Record<string, number> = {};
      for (const id of plan.toBuild)
        for (const [k, v] of Object.entries(w.crafting.instanceCost(id)))
          sum[k] = (sum[k] ?? 0) + v;
      expect(plan.cost).toEqual(sum);
      // short rows lead, by the relative gap
      const gaps = plan.rows.map((r) => r.short / r.need);
      expect(gaps).toEqual([...gaps].sort((a, b) => b - a));
      if (plan.ready) expect([...plan.unlearned, ...plan.blockers]).toEqual([]);
    }
  });

  it('takes the highest level first', () => {
    const { w } = world();
    const best = w.inventory.add('mine_tub', 0);
    best.level = 4;
    const plan = goalPlan({ ...emptyGoal(), wagons: ['mine_tub'] }, w);
    expect(plan.useUids.wagons).toEqual([best.uid]);
  });

  it('names what stands in the way', () => {
    const { w, depot } = world();
    const kinds = (goal: TrainGoal) => goalPlan(goal, w).blockers.map((b) => b.kind);
    const of = (locos: string[], wagons: string[] = []) => ({ locos, wagons, depotId: null });
    expect(kinds(of(['rocket'], ['mine_tub']))).toEqual([]);
    expect(kinds(of(['rocket'], ['flatbed']))).toContain('mixed');
    expect(kinds(of(['general']))).toEqual(expect.arrayContaining(['depot', 'recipe']));
    expect(kinds(of(['transrapid']))).toContain('age');
    const bare = station(w, 'depot', 5, 5);
    w.crafting.recipes.add('flatbed');
    expect(goalPlan(of([], ['flatbed']), w).blockers).toEqual([{ kind: 'gate', depotId: bare.id }]);
    expect(depot.def.gauge).toBe('narrow');
    // a free-standing straight elsewhere gives that depot no track either
    line(w, 30, 40, 34);
    expect(kinds(of([], ['flatbed']))).toEqual(['gate']);
  });
});

describe('a line with nowhere to go', () => {
  it('stands in the way until a station is on the depot rails', () => {
    const { w } = world(5000, false);
    w.crafting.recipes.add('mav490').add('narrow_box');
    const goal = { locos: ['mav490'], wagons: ['narrow_box'], depotId: null };
    expect(goalPlan(goal, w).blockers.map((b) => b.kind)).toEqual(['stop']);
    expect(goalPlan(goal, w).ready).toBe(false);
  });
});

describe('a train longer than the track out of the gate', () => {
  it('is known before anything is built', () => {
    const { w, store } = world();
    w.crafting.recipes.add('mav490').add('narrow_box');
    const goal = { locos: ['mav490'], wagons: Array<string>(14).fill('narrow_box'), depotId: null };
    const plan = goalPlan(goal, w);
    expect(plan.blockers.map((b) => b.kind)).toContain('room');
    const iron = store.get('iron');
    expect(buildGoal(goal, w, 0)).toBeNull();
    expect(store.get('iron')).toBe(iron);
  });
});

describe('buildGoal', () => {
  const goal: TrainGoal = { locos: ['rocket', 'mav490'], wagons: ['mine_tub'], depotId: null };
  for (let i = 0; i < 5; i++) goal.wagons.push('mine_tub');

  it('pays for all of it and gives uids Fleet.create takes', () => {
    const { w, store } = world();
    w.crafting.recipes.add('mav490').add('mine_tub').add('rocket');
    const plan = goalPlan(goal, w);
    const had = Object.fromEntries(Object.keys(plan.cost).map((k) => [k, store.get(k)]));
    w.crafting.rng.chance = () => false;
    const res = buildGoal(goal, w, 0)!;
    expect(res.failed).toEqual([]);
    expect(res.locos).toHaveLength(goal.locos.length);
    expect(res.wagons).toHaveLength(goal.wagons.length);
    for (const [k, v] of Object.entries(plan.cost)) expect(store.get(k)).toBe(had[k] - v);
    expect(goalPlan(goal, w).toBuild).toEqual([]);
  });

  it('does nothing when one material falls short', () => {
    const { w, store } = world();
    w.crafting.recipes.add('mav490').add('mine_tub');
    const plan = goalPlan(goal, w);
    for (const [k, v] of Object.entries(plan.cost)) {
      store.take(k, store.get(k));
      store.add(k, v);
    }
    store.take('iron', 1);
    const items = w.inventory.items.length;
    const held = [...store.held()];
    expect(buildGoal(goal, w, 0)).toBeNull();
    expect(w.inventory.items).toHaveLength(items);
    expect([...store.held()]).toEqual(held);
  });

  it('reports a failed vehicle and returns its share', () => {
    const { w, store } = world();
    w.crafting.recipes.add('mav490').add('mine_tub');
    const { toBuild, cost } = goalPlan(goal, w);
    const iron = store.get('iron');
    // shipped content never fails a build; an edited table still can
    w.crafting.failChance = () => 0.5;
    w.crafting.rng.chance = () => true;
    const res = buildGoal(goal, w, 0)!;
    expect(res.failed).toEqual(toBuild);
    expect(res.built).toEqual([]);
    expect(store.get('iron')).toBe(iron - cost.iron + res.refund.iron);
  });
});

describe('the goal helpers', () => {
  it('never outgrow a train, and removing undoes adding', () => {
    let g = emptyGoal();
    for (let i = 0; i < 40; i++) g = addToGoal(addToGoal(g, 'rocket'), 'mine_tub');
    expect(g.locos).toHaveLength(MAX_LOCOS);
    expect(g.wagons).toHaveLength(MAX_WAGONS);
    const one = addToGoal(emptyGoal(), 'rocket');
    expect(removeFromGoal(one, 'rocket')).toEqual(emptyGoal());
    expect(removeFromGoal(one, 'mine_tub')).toBe(one);
  });

  it('copies an existing train', () => {
    const train = {
      locos: [{ def: { id: 'rocket' } }],
      wagons: [{ def: { id: 'mine_tub' } }],
      depotId: 4,
      name: 'A',
    };
    expect(goalOf(train as never)).toEqual({
      locos: ['rocket'],
      wagons: ['mine_tub'],
      depotId: 4,
      name: 'A',
    });
  });
});
