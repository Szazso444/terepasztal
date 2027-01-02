import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setGameMode } from './gameMode';
import { simWorld, line, station, type SimWorld } from '../testing/simWorld';
import { rules, DEFAULT_RULES } from './rules';
import { startWork } from './upgrade';
import { buildingRecipe, effectiveRate, type Building } from './buildings';
import type { ResourceStore } from './stores';
import type { Station } from './stations';
import type { TownMembers } from './towns';
import { Rng } from '../engine/rng';
import { HOUSE_ID } from './houses';

beforeEach(() => Object.assign(rules, DEFAULT_RULES));

/** Runs `act` with `builder.free` set (the editor's way: no price, no lock), then plays on. */
function freely<T>(w: SimWorld, act: () => T): T {
  w.builder.free = true;
  try {
    return act();
  } finally {
    w.builder.free = false;
  }
}

/**
 * A town hall on a line, with two farms, a windmill, a kiln and a finished house in its reach:
 * something made, something used and someone fed.
 */
function town() {
  const w = simWorld({ terrain: 'grass', size: 64 });
  line(w, 2, 30, 40);
  const hall = station(w, 'town', 20, 29);
  const farms = [station(w, 'farm', 16, 29), station(w, 'farm', 24, 31)];
  const works = freely(w, () => [
    w.builder.placeBuilding(18, 26, 'windmill')!,
    w.builder.placeBuilding(22, 26, 'kiln')!,
  ]);
  expect(freely(w, () => w.builder.spawnDecor(20, 25, 'townhouse', 0))).not.toBeNull();
  w.houses.finishAll();
  const home = w.houses.at(20, 25)!;
  w.towns.refresh();
  const t = w.towns.byStation(hall.id)!;
  return { w, t, farms, works, home };
}

/** Close a station or works for an upgrade to level 2, or open it again. */
function setClosed(x: Station | Building, closed: boolean) {
  const work = closed ? startWork(2)! : null;
  if ('def' in x) x.work = work;
  else if (work) x.work = work;
  else delete x.work;
}

describe("a town's weekly figures", () => {
  it('count a station or works closed for its upgrade as nothing, and the rest in full', () => {
    const { w, t, farms, works } = town();
    const m = w.towns.members(t);
    const members: (Station | Building)[] = [...farms, ...works];
    for (const s of farms) expect(m.stations).toContain(s);
    for (const b of works) expect(m.buildings).toContain(b);
    const makes = w.towns.production(t),
      uses = w.towns.consumption(t);
    // the figures are worth comparing: every member adds to them while it is open
    for (const k of ['wheat', 'food', 'coal']) expect(makes[k], k).toBeGreaterThan(0);
    for (const k of ['wheat', 'wood', 'food']) expect(uses[k], k).toBeGreaterThan(0);
    /** The town's members with the given ones left out. */
    const without = (gone: (Station | Building)[]): TownMembers => ({
      ...m,
      stations: m.stations.filter((s) => !gone.includes(s)),
      buildings: m.buildings.filter((b) => !gone.includes(b)),
    });
    // every set of closed members, from none to all four
    for (let mask = 0; mask < 1 << members.length; mask++) {
      const closed = members.filter((_, i) => mask & (1 << i));
      for (const x of members) setClosed(x, closed.includes(x));
      const label = `closed ${mask.toString(2).padStart(members.length, '0')}`;
      expect(w.towns.production(t), label).toEqual(w.towns.production(t, without(closed)));
      expect(w.towns.consumption(t), label).toEqual(w.towns.consumption(t, without(closed)));
      if (closed.length) expect(w.towns.production(t), label).not.toEqual(makes);
    }
    for (const x of members) setClosed(x, false);
    expect(w.towns.production(t)).toEqual(makes);
    expect(w.towns.consumption(t)).toEqual(uses);
  });

  it('still feed the residents of a house being upgraded', () => {
    const { w, t, home } = town();
    expect(home.residents).toBeGreaterThan(0);
    const food = w.towns.consumption(t).food;
    home.work = startWork(2)!;
    // the residents stay while it is closed, and eat
    expect(w.towns.consumption(t).food).toBe(food);
  });
});

describe('on Easy', () => {
  afterEach(() => setGameMode('hard'));

  it('founds a town with a House and no warehouse', () => {
    const w = simWorld({ terrain: 'grass', size: 64, mode: 'easy' });
    line(w, 2, 30, 40);
    const hall = station(w, 'town', 20, 29);
    w.towns.refresh();
    const t = w.towns.byStation(hall.id)!;
    expect(w.towns.founded(t)).toBe(false);
    expect(freely(w, () => w.builder.spawnDecor(20, 25, 'townhouse', 0))).not.toBeNull();
    w.houses.finishAll();
    expect(w.towns.members(t).warehouses).toBe(0);
    expect(w.towns.founded(t)).toBe(true);
  });

  it('wants the warehouse on Normal', () => {
    const w = simWorld({ terrain: 'grass', size: 64, mode: 'normal' });
    line(w, 2, 30, 40);
    const hall = station(w, 'town', 20, 29);
    freely(w, () => w.builder.spawnDecor(20, 25, 'townhouse', 0));
    w.houses.finishAll();
    w.towns.refresh();
    const t = w.towns.byStation(hall.id)!;
    expect(w.towns.founded(t)).toBe(false);
    station(w, 'warehouse', 24, 29);
    expect(w.towns.founded(t)).toBe(true);
  });
});

describe("a town's works output", () => {
  /** The town with its kiln's own store attached; `famine` shows through a wrapper of that store. */
  function kilnTown() {
    const x = town();
    const kiln = x.works[1];
    const real = x.w.stores.worksStore(kiln)!;
    expect(real).not.toBeNull();
    let famine = false;
    const store = {
      get famine() {
        return famine;
      },
      get: (id: string) => real.get(id),
      cap: (id: string) => real.cap(id),
      canAfford: (c: Parameters<typeof real.canAfford>[0]) => real.canAfford(c),
    } as unknown as ResourceStore;
    x.w.towns.worksStoreOf = () => store;
    const without = (m: TownMembers): TownMembers => ({
      ...m,
      buildings: m.buildings.filter((b) => b !== kiln),
    });
    /** what the kiln alone adds to the town's weekly figures, per cargo */
    const shown = () => {
      const m = x.w.towns.members(x.t);
      const all = x.w.towns.production(x.t, m);
      const rest = x.w.towns.production(x.t, without(m));
      return Object.fromEntries(
        Object.keys(buildingRecipe(kiln).out).map((k) => [k, (all[k] ?? 0) - (rest[k] ?? 0)]),
      );
    };
    const stock = () => {
      for (const c of Object.keys(buildingRecipe(kiln).in)) real.add(c, 1000);
    };
    return { ...x, kiln, store, real, shown, stock, setFamine: (f: boolean) => (famine = f) };
  }

  it('is what the tick makes: the panel and the tick share one rate', () => {
    const { kiln, store, shown, stock } = kilnTown();
    stock();
    const batches = effectiveRate(kiln, store);
    expect(batches).toBeGreaterThan(0);
    for (const [k, v] of Object.entries(buildingRecipe(kiln).out))
      expect(shown()[k]).toBeCloseTo(v * batches);
  });

  it('follows the production multiplier and famine, and is nothing without inputs or a store', () => {
    const { w, kiln, shown, stock, setFamine } = kilnTown();
    const k = Object.keys(buildingRecipe(kiln).out)[0];
    expect(shown()[k]).toBe(0);
    stock();
    const base = shown()[k];
    expect(base).toBeGreaterThan(0);
    rules.productionMul = 2;
    expect(shown()[k]).toBeCloseTo(base * 2);
    rules.productionMul = 1;
    setFamine(true);
    expect(shown()[k]).toBeCloseTo(base / 2);
    w.towns.worksStoreOf = () => null;
    expect(shown()[k]).toBe(0);
  });
});

describe('how many live in a town', () => {
  it('is the same counted from its members or without them, where two towns overlap too', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const rng = new Rng(seed),
        w = simWorld({ terrain: 'grass', size: 48, seed });
      line(w, 2, 21, 40);
      const halls = [station(w, 'town', 14, 20), station(w, 'town', 40, 20)];
      // placing keeps town stations far apart; a save or a level may still bring two this close
      halls[1].x = 24;
      w.builder.free = true;
      for (let i = 0; i < 80; i++)
        w.builder.placeDecor(rng.int(4, 36), rng.int(10, 30), i % 4 ? HOUSE_ID : 'pylon', 0);
      w.houses.finishAll();
      for (const h of w.houses.houses.values()) h.residents = rng.int(0, 9);
      w.towns.refresh();
      let both = 0;
      for (const hall of halls) {
        const t = w.towns.byStation(hall.id)!;
        const n = w.towns.population(t);
        expect(n, `seed ${seed}`).toBe(w.towns.population(t, w.towns.members(t)));
        both += n;
      }
      // every house in a town's reach counts in one of them, and in one only
      const reached = [...w.houses.houses.values()].filter((h) => w.towns.townAt(h.x, h.y));
      expect(both, `seed ${seed}`).toBe(reached.reduce((n, h) => n + h.residents, 0));
      expect(both, `seed ${seed}`).toBeGreaterThan(0);
    }
  });
});
