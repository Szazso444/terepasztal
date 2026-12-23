import { afterEach, describe, it, expect } from 'vitest';
import { line, simWorld, station } from '../testing/simWorld';
import { Rng } from '../engine/rng';
import { isRetired, itemDef, levelMul, LOCOS, WAGONS, locoDef, wagonDef } from '../gacha/items';
import { lineOpen } from '../gacha/crafting';
import { rules } from './rules';
import { cargoDef } from './cargo';
import { nextGoals, suggestTrain } from './suggestTrain';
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
        expect(plan.blockers).toEqual([]);
        expect(plan.unlearned).toEqual([]);
        expect(plan.toBuild.length).toBeGreaterThan(0);
        for (const id of [...g.locos, ...g.wagons]) {
          expect(lineOpen(id, w.economy.tier), itemDef(id).id).toBe(true);
        }
      }
    }
    expect(offered).toBeGreaterThan(0);
  });
});
