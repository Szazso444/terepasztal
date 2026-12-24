import { afterEach, describe, it, expect } from 'vitest';
import { line, simWorld, station } from '../testing/simWorld';
import { Rng } from '../engine/rng';
import { isRetired, itemDef, levelMul, LOCOS, WAGONS, locoDef, wagonDef } from '../gacha/items';
import { BASIC_WAGONS, lineOpen } from '../gacha/crafting';
import { rules } from './rules';
import { cargoDef } from './cargo';
import { fitEngine, fitWagons, nextGoals, suggestTrain, wishGoal } from './suggestTrain';
import { goalSteps } from './goalSteps';
import { gaugeOf } from './compat';
import { goalPlan } from './trainGoal';

const before = { ...rules };
afterEach(() => Object.assign(rules, before));

/** A regular depot and a farm, lumber mill and quarry along one line. */
function world() {
  const w = simWorld({ terrain: 'grass', size: 64 });
  line(w, 8, 30, 50);
  station(w, 'farm', 12, 29);
  station(w, 'lumber', 24, 29);
  station(w, 'quarry', 36, 29);
  const depot = station(w, 'depot', 51, 29);
  return { w, depot };
}
const MODELS = [...LOCOS, ...WAGONS].filter((d) => !isRetired(d.id)).map((d) => d.id);

describe('suggestTrain', () => {
  it('uses free stock only, hauls what it is given fully loaded, and can be sent out', () => {
    const { w, depot } = world();
    const rng = new Rng(11);
    let found = 0;
    for (let n = 0; n < 120; n++) {
      w.inventory.items.length = 0;
      for (let i = rng.int(1, 14); i > 0; i--) w.inventory.add(rng.pick(MODELS), 0);
      const goal = suggestTrain(depot, w);
      if (!goal) continue;
      found++;
      expect(goal.wagons.length).toBeGreaterThan(0);
      const plan = goalPlan(goal, w);
      expect(plan.toBuild).toEqual([]);
      for (const id of goal.wagons) {
        const d = wagonDef(id);
        expect(d.service || d.maintenance).toBeFalsy();
      }
      const power = locoDef(goal.locos[0]).power * levelMul(1);
      const load = goal.wagons.reduce((a, id) => {
        const d = wagonDef(id);
        return a + d.weight + d.capacity * Math.max(...d.accepts!.map((c) => cargoDef(c).weight));
      }, 0);
      expect(load).toBeLessThanOrEqual(power);
      const check = w.fleet.dispatchCheck(plan.useUids.locos, plan.useUids.wagons, [], depot.id);
      // the gate may be too short for the consist; nothing else refuses it
      if (check.reason) expect(check.gate).toBeNull();
    }
    expect(found).toBeGreaterThan(0);
  });

  it('suggests nothing with no route or no engine', () => {
    const { w, depot } = world();
    w.inventory.items.length = 0;
    expect(suggestTrain(depot, w)).toBeNull();
    const bare = simWorld({ terrain: 'grass', size: 48 });
    const alone = station(bare, 'narrow_depot', 20, 20);
    expect(suggestTrain(alone, bare)).toBeNull();
  });
});

describe('nextGoals', () => {
  it('offers at most two different goals, each able to run and needing a build', () => {
    const { w } = world();
    const rng = new Rng(5);
    let offered = 0;
    for (let n = 0; n < 60; n++) {
      w.economy.tier = rng.pick([0, 1, 2, 4]);
      w.crafting.recipes.clear();
      for (let i = rng.int(0, 10); i > 0; i--) w.crafting.recipes.add(rng.pick(MODELS));
      const goals = nextGoals(w);
      expect(goals.length).toBeLessThanOrEqual(2);
      if (goals.length === 2) expect(goals[0]).not.toEqual(goals[1]);
      for (const g of goals) {
        offered++;
        const plan = goalPlan(g, w);
        // one of them may be a train to wish for: its recipes are still to be drawn
        const wish = plan.unlearned.length > 0;
        const kinds = plan.blockers.map((b) => b.kind);
        if (wish) expect(kinds.filter((k) => !['recipe', 'depot', 'gate'].includes(k))).toEqual([]);
        else expect(kinds).toEqual([]);
        expect(plan.toBuild.length).toBeGreaterThan(0);
        for (const id of [...g.locos, ...g.wagons]) {
          expect(lineOpen(id, w.economy.tier), itemDef(id).id).toBe(true);
        }
      }
      expect(goals.filter((g) => goalPlan(g, w).unlearned.length).length).toBeLessThanOrEqual(1);
    }
    expect(offered).toBeGreaterThan(0);
  });
});

/** The start of a game: narrow stock only, a narrow depot with a line to a farm. */
function start() {
  const w = simWorld({ terrain: 'grass', size: 48, mode: 'normal' });
  w.builder.free = true;
  const depot = station(w, 'narrow_depot', 20, 20);
  const gate = Math.max(...depot.gateTiles().map((g) => g.x));
  for (let x = gate; x <= gate + 10; x++)
    w.builder.placeTrack(x, 20, { kind: 'straight', cls: 'narrow', cls2: 'narrow' }, 1);
  station(w, 'farm', gate + 9, 19);
  w.builder.free = false;
  w.inventory.items.length = 0;
  w.crafting.recipes.clear();
  for (const id of ['mav490', 'narrow_box']) {
    w.inventory.add(id, 0);
    w.crafting.recipes.add(id);
  }
  return { w, depot };
}

describe('a train to wish for', () => {
  it('while all is narrow: an engine of the wider line with a wagon, its recipe to be drawn', () => {
    const { w } = start();
    const wish = wishGoal(w)!;
    expect(gaugeOf(itemDef(wish.locos[0]))).toBe('regular');
    expect(w.crafting.knows(wish.locos[0])).toBe(false);
    expect(wish.wagons.length).toBeGreaterThan(0);
    for (const id of wish.wagons) expect(gaugeOf(itemDef(id))).toBe('regular');
    expect(nextGoals(w)).toContainEqual(wish);
  });

  it('is reached step by step, each step done in turn', () => {
    const { w } = start();
    const wish = wishGoal(w)!;
    const next = () => goalSteps(wish, w)!.find((s) => !s.done)!.kind;
    expect(next()).toBe('recipe');
    for (const id of wish.locos) w.crafting.recipes.add(id);
    // the basic wagon is not to be drawn for: the depot brings it
    expect(wish.wagons.every((id) => (BASIC_WAGONS as readonly string[]).includes(id))).toBe(true);
    expect(next()).toBe('depot');
    w.builder.free = true;
    const depot = station(w, 'depot', 20, 30);
    w.builder.free = false;
    w.crafting.learnBasics();
    expect(next()).toBe('track');
    w.builder.free = true;
    const gate = Math.max(...depot.gateTiles().map((g) => g.x));
    const row = depot.gateTiles().find((g) => g.x === gate)!.y;
    for (let x = gate; x <= gate + 10; x++)
      w.builder.placeTrack(x, row, { kind: 'straight', cls: 'branch', cls2: 'branch' }, 1);
    expect(next()).toBe('stop');
    station(w, 'farm', gate + 9, row - 1);
    w.builder.free = false;
    for (const [k, v] of Object.entries(goalPlan(wish, w).cost)) w.stores.selected!.add(k, v);
    expect(goalSteps(wish, w)!.every((s) => s.done)).toBe(true);
    expect(goalPlan(wish, w).ready).toBe(true);
  });

  it('has no steps for more of what is owned', () => {
    const { w } = start();
    expect(goalSteps({ locos: ['mav490'], wagons: ['narrow_box'], depotId: null }, w)).toBeNull();
  });

  it('gives lone wagons an engine of their gauge', () => {
    const { w } = start();
    expect(fitEngine('narrow_box', w)).toBe('mav490');
    expect(fitEngine('flatbed', w)).toBeNull();
  });

  it('gives a lone engine wagons of its gauge', () => {
    const { w } = start();
    const wagons = fitWagons('mav490', w);
    expect(wagons.length).toBeGreaterThan(0);
    expect(wagons.every((id) => id === 'narrow_box')).toBe(true);
  });
});
