import { afterEach, describe, expect, it } from 'vitest';
import { simWorld } from '../testing/simWorld';
import { rules, DEFAULT_RULES, modeRules, tankCap } from './rules';
import { setGameMode, supplyOfMode, type GameMode } from './gameMode';
import { setSupplyMode } from './supply';
import { grantDepot } from './startDepot';
import { supplyAdvice } from './supplyAdvice';
import { locoDef } from '../gacha/items';
import { tickBuildings } from './buildings';
import { Train } from './trains';

afterEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setGameMode(undefined);
  setSupplyMode(undefined);
});

/** A flat world of `mode` with a depot at (10, 10). */
function world(mode: GameMode, reach: number) {
  Object.assign(rules, DEFAULT_RULES, modeRules(mode));
  rules.depotWorksReach = reach;
  const w = simWorld({ terrain: 'grass', size: 64, mode, supply: supplyOfMode(mode) });
  const depot = grantDepot(w.builder, 'narrow_depot', 10, 10, 0)!;
  const works = (x: number) => {
    w.builder.free = true;
    const b = w.builder.placeBuilding(x, 10, 'grinder')!;
    w.builder.free = false;
    return b;
  };
  const warehouse = (x: number) => {
    w.builder.free = true;
    const item = { kind: 'straight', cls: 'narrow', cls2: 'narrow' } as const;
    w.builder.placeTrack(x, 13, item, 1);
    const s = w.builder.placeStation(x, 14, 'warehouse', 0)!;
    w.builder.free = false;
    return s;
  };
  return { w, depot, works, warehouse };
}

describe('a works beside a depot (depotWorksReach)', () => {
  it('is off at 0: on Normal the works has no store', () => {
    const { w, works } = world('normal', 0);
    expect(w.stores.worksStore(works(16))).toBeNull();
  });

  it('runs from the global stock within the reach, and not beyond it', () => {
    const { w, works } = world('normal', 8);
    const near = works(16);
    expect(w.stores.worksStore(near)?.key).toBe(w.stores.global.key);
    expect(w.stores.worksStore(works(30))).toBeNull();
    w.stores.global.add('stone', 40);
    const before = w.stores.global.get('iron');
    for (let i = 0; i < 600; i++) {
      w.clock.time += 1;
      tickBuildings(w.builder.buildings.values(), (v) => w.stores.worksStore(v), 1);
    }
    expect(w.stores.global.get('iron')).toBeGreaterThan(before);
  });

  it('yields to a warehouse no farther than the depot, and wins over a farther one', () => {
    const { w, works, warehouse } = world('normal', 8);
    const b = works(16);
    const far = warehouse(26);
    expect(w.stores.worksStore(b)?.key).toBe(w.stores.global.key);
    const close = warehouse(19);
    expect(w.stores.worksStore(b)?.key).toBe(w.stores.dockOf(close)!.key);
    expect(far).toBeTruthy();
  });

  it('uses the depot store on Hard, as before', () => {
    const { w, depot, works } = world('hard', 8);
    expect(w.stores.worksStore(works(16))?.key).toBe(w.stores.dockOf(depot)!.key);
  });

  it('is what the advice for a new works says', () => {
    const { w } = world('normal', 8);
    w.economy.money = 100000;
    for (const good of ['wood', 'stone']) w.stores.global.add(good, 500);
    const deps = w as unknown as Parameters<typeof supplyAdvice>[2];
    const fix = supplyAdvice('iron', 50, deps).fix;
    expect(fix).toMatchObject({ kind: 'build', maker: 'works' });
    expect(fix.kind === 'build' && fix.store).toEqual({ reach: 8, byTrain: false, depot: true });
  });
});

describe('tanks follow the fuel use', () => {
  const engine = (level = 1) =>
    new Train([{ uid: 1, def: locoDef('mav490'), level, mode: 'lead', inCab: false }], 't', 1);

  it('keep their size at 1, the value of an old save, and shrink with a lighter burn', () => {
    const full = locoDef('mav490').fuelCap!;
    rules.runningCostMul = 1;
    expect(engine().coalCap).toBe(full);
    rules.runningCostMul = 0.25;
    expect(engine().coalCap).toBe(tankCap(full));
    expect(engine().coalCap).toBeCloseTo(full * 0.4, 0);
    // the range is still above what a full tank gave at 1
    expect(engine().coalCap / engine().coalRate).toBeGreaterThan(full / (engine().coalRate / 0.25));
  });

  it('leaves a train with more aboard than the cap what it has', () => {
    rules.runningCostMul = 0.25;
    const t = engine();
    t.coal = 200;
    expect(t.coal).toBe(200);
    expect(t.tankFraction).toBeGreaterThanOrEqual(0);
  });
});
