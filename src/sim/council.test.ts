// The town council (src/sim/council.ts): the invariants of growth without the player. Flat grass,
// one town (Townhouse and warehouse) beside a line, stocked by hand.
import { beforeEach, describe, expect, it } from 'vitest';
import { simWorld, line, station, type SimWorld } from '../testing/simWorld';
import { DEFAULT_RULES, daySeconds, rules } from './rules';
import { SimStep, type StepContext } from './step';
import {
  COUNCIL_LEVELS,
  DEFAULT_RESERVE,
  FOOD_WEEKS,
  HOMES_BEFORE_STOREYS,
  TownCouncil,
} from './council';
import { hallSquare } from './townPlots';
import { TOWN_RANKS, townRank, townRankIndex } from './townRank';
import { HOUSE_ID, type House } from './houses';
import { doorsOf } from './doors';
import { decorPlace } from './build';
import { Terrain } from '../world/tiles';
import type { Town } from './towns';
import type { Store } from './stores';

// the needs of houses have their own tests (needs.test.ts): off here
beforeEach(() => Object.assign(rules, DEFAULT_RULES, { needsMul: 0 }));

const PLAY: StepContext = { mode: 'play', weather: false };
const GOODS = ['wood', 'stone', 'iron'] as const;

interface Scene {
  w: SimWorld;
  town: Town;
  store: Store;
  sim: SimStep;
}

/** A town at (30, 30) with a warehouse and `houses` finished full houses, the store well stocked. */
function scene(opts: { houses?: number; seed?: number; full?: boolean; council?: boolean } = {}) {
  const { houses = 3, seed = 7, full = true, council = true } = opts;
  const w = simWorld({ terrain: 'grass', size: 64, seed, supply: 'full' });
  line(w, 2, 31, 60);
  const hall = station(w, 'town', 30, 30);
  station(w, 'warehouse', 34, 30);
  const town = w.towns.byStation(hall.id)!;
  w.builder.free = true;
  for (let i = 0; i < houses; i++) w.builder.placeDecor(26, 24 + 2 * i, HOUSE_ID, 0);
  w.builder.free = false;
  w.houses.finishAll();
  if (full) for (const h of w.houses.houses.values()) h.residents = w.houses.capacity(h);
  w.towns.refresh();
  w.stores.refresh();
  const store = w.stores.byKey(`town:${town.id}`)!;
  stock(store, 1200);
  w.economy.money = 100_000;
  const sim = new SimStep(council ? w : { ...w, council: undefined });
  return { w, town, store, sim } satisfies Scene;
}

function stock(store: Store, n: number) {
  for (const id of [...GOODS, 'food']) store.amounts.set(id, n);
}

/** Run `hours` game hours of the step, the food kept at `food` when given. */
function run(s: Scene, hours: number, food?: number, after?: () => void) {
  const gdt = daySeconds() / 24;
  for (let i = 0; i < hours; i++) {
    if (food !== undefined) s.store.amounts.set('food', food);
    s.w.clock.time += gdt;
    s.sim.run(gdt, PLAY);
    after?.();
  }
}

/** A council of `level`, bought for nothing so the store and the money stay as they are. */
function govern(s: Scene, level: number) {
  const st = s.w.council.state(s.town.id);
  st.level = level;
  st.on = true;
}

const houseList = (w: SimWorld) => [...w.houses.houses.values()];
const built = (w: SimWorld) => houseList(w).filter((h) => h.council);
const snapshot = (w: SimWorld) =>
  JSON.stringify({
    decor: [...w.builder.decor.values()],
    houses: w.houses.toJSON(),
    roads: w.builder.roads.toJSON(),
    stores: w.stores.toJSON(),
    stations: w.builder.stations.map((st) => st.toJSON()),
    money: w.economy.money,
  });

/** Free land a way can run over: buildable ground with nothing standing on it. */
function openComponents(w: SimWorld): number {
  const { map, builder } = w;
  const open = (x: number, y: number) =>
    x >= 0 &&
    y >= 0 &&
    x < map.w &&
    y < map.h &&
    map.terrain[y * map.w + x] !== Terrain.Water &&
    !builder.decorAt(x, y) &&
    !builder.buildingAt(x, y) &&
    !builder.stationAt(x, y);
  const seen = new Set<number>();
  let n = 0;
  for (let y = 0; y < map.h; y++)
    for (let x = 0; x < map.w; x++) {
      if (!open(x, y) || seen.has(y * map.w + x)) continue;
      n++;
      const todo = [[x, y]];
      seen.add(y * map.w + x);
      while (todo.length) {
        const [cx, cy] = todo.pop()!;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (open(nx, ny) && !seen.has(ny * map.w + nx)) {
            seen.add(ny * map.w + nx);
            todo.push([nx, ny]);
          }
        }
      }
    }
  return n;
}

const near = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/** Everything a house must keep clear of, checked against the finished world. */
function badPlot(w: SimWorld, h: House): string | null {
  const b = w.builder;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const x = h.x + dx;
      const y = h.y + dy;
      if (b.track.has(x, y)) return 'beside track';
      if (b.stationAt(x, y)) return 'beside a station';
      if (b.buildingAt(x, y)) return 'beside a works';
    }
  if (b.roads.has(h.x, h.y)) return 'on a road';
  const places = [...b.doorPlaces()].filter((p) => !(p.x === h.x && p.y === h.y));
  for (const p of places)
    for (const d of doorsOf(p.def, p.x, p.y, p.rot))
      if (d.reach.x === h.x && d.reach.y === h.y) return 'in front of a door';
  const own = doorsOf(decorPlace(b.decorAt(h.x, h.y)!).def, h.x, h.y, b.decorAt(h.x, h.y)!.rot);
  for (const d of own)
    if (b.decorAt(d.reach.x, d.reach.y) || b.stationAt(d.reach.x, d.reach.y))
      return 'its own door is walled up';
  return null;
}

describe('town ranks', () => {
  it('go up with residents and never down as they grow', () => {
    expect(townRank(0)).toBe('hamlet');
    expect(townRank(49)).toBe('hamlet');
    expect(townRank(50)).toBe('village');
    expect(townRank(200)).toBe('town');
    expect(townRank(600)).toBe('city');
    let last = 0;
    for (let n = 0; n < 2000; n += 7) {
      expect(townRankIndex(n)).toBeGreaterThanOrEqual(last);
      last = townRankIndex(n);
    }
    expect(last).toBe(TOWN_RANKS.length - 1);
  });
});

describe('buying a council', () => {
  it('asks for a founded town with enough residents, and takes money and goods once', () => {
    const s = scene({ houses: 3 });
    const before = s.store.get('wood');
    const check = s.w.council.canBuyLevel(s.town);
    expect(check.ok).toBe(true);
    expect(s.w.council.buyLevel(s.town)).toBe(true);
    expect(s.w.council.state(s.town.id)).toMatchObject({
      level: 1,
      on: true,
      reserve: DEFAULT_RESERVE,
    });
    expect(s.store.get('wood')).toBe(before - COUNCIL_LEVELS[0].goods.wood);
    expect(s.w.economy.money).toBe(100_000 - COUNCIL_LEVELS[0].money);
    // level 2 wants more people than the three houses hold
    expect(s.w.council.canBuyLevel(s.town).ok).toBe(false);
    expect(s.w.council.buyLevel(s.town)).toBe(false);
  });

  it('tells the price to a town that is not founded yet too', () => {
    const s = scene({ houses: 0 });
    expect(s.w.council.canBuyLevel(s.town)).toMatchObject({
      ok: false,
      money: COUNCIL_LEVELS[0].money,
      cost: COUNCIL_LEVELS[0].goods,
    });
  });

  it('is refused to a hamlet and to a town that cannot pay', () => {
    const small = scene({ houses: 1 });
    expect(small.w.council.buyLevel(small.town)).toBe(false);
    const poor = scene({ houses: 3 });
    poor.w.economy.money = 10;
    expect(poor.w.council.buyLevel(poor.town)).toBe(false);
    stock(poor.store, 0);
    poor.w.economy.money = 100_000;
    expect(poor.w.council.buyLevel(poor.town)).toBe(false);
  });
});

describe('without a council at work, a town is as before', () => {
  const days = 24 * 12;

  it('none bought: the step leaves the world as a step with no council at all', () => {
    const a = scene({ council: true });
    run(a, days);
    const after = snapshot(a.w);
    const b = scene({ council: false });
    run(b, days);
    expect(after).toBe(snapshot(b.w));
  });

  it('switched off: the same', () => {
    const a = scene();
    govern(a, 3);
    a.w.council.setOn(a.town, false);
    run(a, days);
    const after = snapshot(a.w);
    const b = scene({ council: false });
    run(b, days);
    expect(after).toBe(snapshot(b.w));
  });
});

describe('a council at work', () => {
  it('raises a short town: new houses or storeys appear, paid from the store', () => {
    const s = scene();
    govern(s, 1);
    const wood = s.store.get('wood');
    run(s, 24 * 3, 1200);
    expect(built(s.w).length).toBeGreaterThan(0);
    expect(s.store.get('wood')).toBeLessThan(wood);
    expect(s.w.economy.money).toBe(100_000);
  });

  it('never breaks the reserve', () => {
    for (const reserve of [50, 200, 400]) {
      const s = scene();
      govern(s, 3);
      s.w.council.setReserve(s.town, reserve);
      stock(s.store, reserve + 130);
      run(s, 24 * 20, 1200, () => {
        for (const g of GOODS) expect(s.store.get(g)).toBeGreaterThanOrEqual(reserve);
        for (const h of houseList(s.w)) h.residents = Math.max(h.residents, 0);
      });
    }
  });

  it('adds no room a short pantry cannot feed', () => {
    const s = scene();
    govern(s, 3);
    run(s, 24 * 5, 40);
    expect(built(s.w)).toEqual([]);
    expect(s.w.council.report(s.town).decision.state).toBe('food');
    // and whenever it does build, two weeks of food for the full town are there
    const t = scene();
    govern(t, 1);
    let homes = t.w.houses.houses.size;
    run(t, 24 * 20, 400, () => {
      if (t.w.houses.houses.size === homes) return;
      homes = t.w.houses.houses.size;
      let places = 0;
      for (const h of houseList(t.w)) places += t.w.houses.capacity(h);
      expect(400).toBeGreaterThanOrEqual(places * rules.wheatPerCrew * FOOD_WEEKS);
    });
    expect(homes).toBeGreaterThan(3);
  });

  it('builds no new home while people go without a need, and says which', () => {
    rules.needsMul = 1;
    const s = scene();
    govern(s, 1);
    s.store.amounts.set('coal', 0);
    run(s, 100, 1200, () => s.store.amounts.set('coal', 0));
    expect(s.w.council.report(s.town).decision).toEqual({ state: 'short', good: 'coal' });
    s.store.amounts.set('coal', 1200);
    run(s, 40, 1200);
    expect(s.w.council.report(s.town).decision.state).not.toBe('short');
  });

  it('raises no house whose people would go without at once, and says for want of what', () => {
    rules.needsMul = 1;
    const s = scene({ houses: 12 });
    s.w.economy.setAge(2);
    govern(s, 1);
    const top = () => Math.max(...houseList(s.w).map((h) => h.level));
    const keep = (goods: number) => () => {
      for (const id of [...GOODS, 'coal']) s.store.amounts.set(id, 1200);
      s.store.amounts.set('goods', goods);
      for (const h of houseList(s.w)) if (h.progress >= 1) h.residents = s.w.houses.capacity(h);
    };
    keep(0)();
    run(s, 24 * 10, 1200, keep(0));
    expect(top()).toBe(1);
    // goods come: homes rise to level 2, and stop there while no current reaches them
    run(s, 24 * 20, 1200, keep(1200));
    expect(top()).toBe(2);
    expect(s.w.houses.needs.shortTowns()).toEqual([]);
    const second = houseList(s.w).find((h) => h.level === 2)!;
    expect(s.w.houses.needs.missingFor(second, 3)).toBe('power');
    s.w.houses.powered = () => true;
    s.w.stores.grid.amounts.set('power', 1200);
    expect(s.w.houses.needs.missingFor(second, 3)).toBeNull();
  });

  it('keeps every new house clear of track, buildings and doors, and closes no way', () => {
    const s = scene({ houses: 3 });
    govern(s, 2);
    const stations = s.w.builder.stations.length;
    const first = [...s.w.builder.decor.values()].map((d) => `${d.x},${d.y}`);
    let components = openComponents(s.w);
    // people fill whatever is built, so the town keeps wanting more
    run(s, 24 * 40, 1200, () => {
      for (const g of GOODS) s.store.amounts.set(g, 1200);
      for (const h of houseList(s.w)) if (h.progress >= 1) h.residents = s.w.houses.capacity(h);
      const now = openComponents(s.w);
      expect(now).toBeLessThanOrEqual(components);
      components = now;
    });
    const made = built(s.w);
    expect(made.length).toBeGreaterThan(8);
    for (const h of made) expect([h.x, h.y, badPlot(s.w, h)]).toEqual([h.x, h.y, null]);
    // nothing was demolished
    expect(s.w.builder.stations.length).toBe(stations);
    for (const k of first)
      expect(s.w.builder.decorAt(...(k.split(',').map(Number) as [number, number]))).toBeDefined();
    for (const h of made) expect(near(h, s.w.towns.station(s.town)!)).toBeLessThanOrEqual(7);
  });

  it('works one at a time at level 1', () => {
    const s = scene();
    govern(s, 1);
    run(s, 24 * 10, 1200, () => {
      const under = houseList(s.w).filter((h) => h.progress < 1 || h.work).length;
      expect(under).toBeLessThanOrEqual(1);
    });
  });

  it('gives the same town for the same seed', () => {
    const grow = () => {
      const s = scene({ seed: 99 });
      govern(s, 3);
      run(s, 24 * 25, 1200);
      return snapshot(s.w);
    };
    expect(grow()).toBe(grow());
  });

  it("leaves the player's next house at its old price", () => {
    const s = scene();
    const price = () => s.w.builder.checkDecor(20, 20, HOUSE_ID).cost;
    const was = price();
    govern(s, 1);
    run(s, 24 * 6, 1200);
    expect(built(s.w).length).toBeGreaterThan(0);
    expect(price()).toEqual(was);
  });

  it('lays a street from the town hall when no plot stands on one', () => {
    const s = scene();
    govern(s, 2);
    const stone = s.store.get('stone');
    run(s, 24, 1200);
    expect(s.w.builder.roads.size).toBeGreaterThan(0);
    expect(s.store.get('stone')).toBeLessThan(stone);
    for (const { x, y } of s.w.builder.roads.list())
      expect(s.w.builder.track.has(x, y)).toBe(false);
  });

  it('lays its first street from another door when the town hall’s is blocked', () => {
    const s = scene();
    s.w.builder.free = true;
    // the town hall’s street door opens onto (30, 29)
    s.w.builder.placeDecor(30, 29, HOUSE_ID, 0);
    s.w.builder.free = false;
    s.w.houses.finishAll();
    for (const h of s.w.houses.houses.values()) h.residents = s.w.houses.capacity(h);
    govern(s, 2);
    run(s, 24, 1200);
    expect(s.w.builder.roads.size).toBeGreaterThan(0);
  });

  it('widens before it rises: a storey waits for enough homes while a plot is left', () => {
    const s = scene({ houses: 3 });
    govern(s, 2);
    s.w.economy.tier = 5;
    let least = Infinity;
    for (let day = 0; day < 60; day++) {
      for (const h of houseList(s.w)) if (h.progress >= 1) h.residents = s.w.houses.capacity(h);
      stock(s.store, 1200);
      run(s, 24, 5000, () => {
        for (const h of houseList(s.w))
          if (h.level > 1 || h.work) {
            const homes = houseList(s.w).length;
            least = Math.min(least, homes - HOMES_BEFORE_STOREYS[(h.work?.to ?? h.level) - 2]);
          }
      });
    }
    // some house did rise, and none before the town was wide enough for it
    expect(least).toBeGreaterThanOrEqual(0);
    expect(least).toBeLessThan(Infinity);
    // and it stands on streets
    expect(s.w.builder.roads.list().length).toBeGreaterThan(3);
  });

  it('leaves the square before the town hall free', () => {
    const s = scene({ houses: 1 });
    govern(s, 3);
    for (let day = 0; day < 50; day++) {
      for (const h of houseList(s.w)) if (h.progress >= 1) h.residents = s.w.houses.capacity(h);
      stock(s.store, 1200);
      run(s, 24, 5000);
    }
    const square = hallSquare(s.w.towns.station(s.town)!, (x, y) => s.w.builder.track.has(x, y));
    expect(square.length).toBeGreaterThan(8);
    const homes = new Set(built(s.w).map((h) => `${h.x},${h.y}`));
    expect(homes.size).toBeGreaterThan(5);
    for (const t of square) expect(homes.has(`${t.x},${t.y}`), `${t.x},${t.y}`).toBe(false);
  });

  it('upgrades a station of the town only at level 3', () => {
    const at2 = scene({ full: false });
    at2.w.economy.tier = 1;
    govern(at2, 2);
    run(at2, 24 * 10, 1200);
    expect(at2.w.builder.stations.every((st) => st.level === 1 && !st.work)).toBe(true);
    const at3 = scene({ full: false });
    at3.w.economy.tier = 1;
    govern(at3, 3);
    run(at3, 24 * 10, 1200);
    expect(at3.w.builder.stations.some((st) => st.level > 1 || st.work)).toBe(true);
  });
});

describe('rank notices', () => {
  it('tell each new rank once, and nothing about the town a session found', () => {
    const s = scene({ houses: 1, full: false });
    const told: number[] = [];
    s.w.council.onRank = (_t, rank) => told.push(rank);
    run(s, 2);
    expect(told).toEqual([]);
    s.w.builder.free = true;
    for (let i = 0; i < 3; i++) s.w.builder.placeDecor(24, 24 + 2 * i, HOUSE_ID, 0);
    s.w.builder.free = false;
    s.w.houses.finishAll();
    for (const h of houseList(s.w)) h.residents = s.w.houses.capacity(h);
    run(s, 3);
    expect(told).toEqual([1]);
    // a town that loses people and grows back is not told again
    for (const h of houseList(s.w)) h.residents = 0;
    run(s, 2);
    for (const h of houseList(s.w)) h.residents = s.w.houses.capacity(h);
    run(s, 2);
    expect(told).toEqual([1]);
  });
});

describe('the council in a save', () => {
  it('comes back as it was, with the houses it built', () => {
    const s = scene();
    govern(s, 2);
    s.w.council.setReserve(s.town, 400);
    run(s, 24 * 8, 1200);
    const json = JSON.parse(JSON.stringify(s.w.council.toJSON()));
    const again = new TownCouncil(s.w.builder, s.w.houses, s.w.towns, 7);
    again.load(json);
    expect(again.toJSON()).toEqual(s.w.council.toJSON());
    expect(again.state(s.town.id)).toMatchObject({ level: 2, on: true, reserve: 400 });
    expect(s.w.houses.toJSON().list.some((h) => h.council)).toBe(true);
  });

  it('reads nonsense as no council', () => {
    const s = scene();
    for (const bad of [undefined, null, {}, { list: 3 }, { list: [{ town: 'x', level: 9 }] }]) {
      s.w.council.load(bad);
      expect(s.w.council.state(s.town.id)).toMatchObject({ level: 0, on: false });
    }
  });
});
