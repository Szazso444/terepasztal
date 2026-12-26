// What the people of a house use (src/sim/needs.ts): the invariants of drawing, counting, paying
// and keeping it. Flat grass, one town (Townhouse and warehouse), houses set up by hand.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { simWorld, line, station, type SimWorld } from '../testing/simWorld';
import { DEFAULT_RULES, daySeconds, modeRules, rules, weekSeconds } from './rules';
import { SimStep, eaters, type StepContext } from './step';
import { HOUSE_ID, type House } from './houses';
import { goodsAt, needsProblems, stockPriceMul, NEEDS } from './needs';
import { forAll } from '../testing/property';
import { setSeasonOffset } from './weather';
import { migrate, type SaveGame } from './save';
import { content } from '../data/content';
import type { GameMode } from './gameMode';
import type { Store } from './stores';

// The goods of the later needs, at the tiers of their ages; luxury is left out, as a good that does
// not exist yet. Entries the cargo table already has stay as they are.
vi.mock('../data/cargo.json', async (original) => {
  const real = (await original<{ default: { id: string }[] }>()).default;
  const stub = (id: string, tier: number) => ({
    id,
    name: id,
    class: 'bulk',
    basic: false,
    tier,
    price: 100,
    color: 'cargoIron',
    weight: 1,
  });
  const extra = [stub('goods', 1), stub('electronics', 3), stub('plastics', 4)];
  return { default: [...real, ...extra.filter((e) => !real.some((c) => c.id === e.id))] };
});

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  // one long autumn: heating at factor 1
  rules.seasonDays = 1000;
  rules.upgradeTimeMul = 0;
  setSeasonOffset(2);
});

const PLAY: StepContext = { mode: 'play', weather: false };
const HOUR = () => daySeconds() / 24;
const GOODS = ['food', 'coal', 'goods', 'plastics'];
const price = (id: string) => content.cargo.find((c) => c.id === id)!.price;

interface Scene {
  w: SimWorld;
  store: Store;
  houses: House[];
  sim: SimStep;
  said: string[];
}

function scene(opts: { level?: number; count?: number; mode?: GameMode } = {}): Scene {
  const { level = 1, count = 3, mode } = opts;
  const w = simWorld({ terrain: 'grass', size: 64, seed: 7, supply: 'full', mode });
  line(w, 2, 31, 60);
  const hall = station(w, 'town', 30, 30);
  station(w, 'warehouse', 34, 30);
  const town = w.towns.byStation(hall.id)!;
  w.builder.free = true;
  for (let i = 0; i < count; i++) w.builder.placeDecor(26, 24 + 2 * i, HOUSE_ID, 0);
  w.builder.free = false;
  w.houses.finishAll();
  const houses = [...w.houses.houses.values()];
  for (const h of houses) {
    h.level = level;
    h.residents = w.houses.capacity(h);
  }
  w.towns.refresh();
  w.stores.refresh();
  const store =
    mode === 'easy' || mode === 'normal' ? w.stores.global : w.stores.byKey(`town:${town.id}`)!;
  const said: string[] = [];
  w.houses.onMessage = (m) => said.push(m);
  return { w, store, houses, sim: new SimStep(w), said };
}

const fill = (s: Scene, except: string[] = [], n = 200) => {
  for (const id of GOODS) s.store.amounts.set(id, except.includes(id) ? 0 : n);
};

/** Run `days` of the step an hour at a time, the store kept full of all but `without`. */
function run(s: Scene, days: number, without: string[] = []) {
  for (let i = 0; i < Math.round(days * 24); i++) {
    fill(s, without);
    s.w.clock.time += HOUR();
    s.sim.run(HOUR(), PLAY);
  }
}

const residents = (s: Scene) => s.houses.reduce((n, h) => n + h.residents, 0);
/** One step of the needs alone, so nothing else touches the stores. */
const draw = (s: Scene, dt = HOUR()) => s.w.houses.needs.tick(dt, s.w.clock.time, s.w.economy);
const owed = (s: Scene) => s.w.houses.needs.toJSON()!.owed;

describe('the needs table', () => {
  it('is valid, and a broken one is reported', () => {
    expect(needsProblems(NEEDS, 6)).toEqual([]);
    expect(needsProblems([{ id: 'a', good: 'coal', fromLevel: 9 }], 6)).toHaveLength(2);
    expect(needsProblems({}, 6)).toHaveLength(1);
  });

  it('asks only what the level has, and no good of a hidden age or one that does not exist', () => {
    const ids = (level: number) =>
      scene({ level }).w.houses.needs.townUse([...scene({ level }).w.houses.houses.values()]);
    expect(Object.keys(ids(1))).toEqual(['coal']);
    expect(Object.keys(ids(2)).sort()).toEqual(['coal', 'goods']);
    const s = scene({ level: 6 });
    s.w.houses.powered = () => true;
    const town = s.w.towns.towns[0];
    expect(s.w.houses.needs.townNeeds(town).map((n) => n.id)).toEqual([
      'food',
      'heating',
      'goods',
      'power',
      'electronics',
      'plastics',
      'luxury',
    ]);
  });
});

describe('drawing what the houses use', () => {
  it('takes from the store exactly what the residents use, scaled by the rule and the season', () => {
    for (const [mul, season, factor] of [
      [1, 2, 1],
      [2, 3, 1.5],
      [1, 0, 0.5],
      [1, 1, 0],
    ]) {
      rules.needsMul = mul;
      setSeasonOffset(season);
      const s = scene({ level: 2 });
      fill(s);
      draw(s);
      const week = (residents(s) * HOUR()) / weekSeconds();
      expect(200 - s.store.get('coal')).toBeCloseTo(week * 0.24 * mul * factor, 9);
      expect(200 - s.store.get('goods')).toBeCloseTo(week * 0.4 * mul, 9);
      expect(s.store.get('food')).toBe(200);
    }
  });

  it('takes power from the grid, for houses with current only', () => {
    const s = scene({ level: 3 });
    s.w.stores.grid.amounts.set('power', 50);
    s.w.houses.powered = (_x, y) => y === s.houses[0].y;
    fill(s);
    draw(s);
    const used = (s.houses[0].residents * 0.2 * HOUR()) / weekSeconds();
    expect(50 - s.w.stores.grid.get('power')).toBeCloseTo(used, 9);
    expect(s.w.houses.needs.lacks(s.houses[0])).toEqual([]);
    expect(s.w.houses.needs.lacks(s.houses[1])).toEqual(['power']);
  });

  it('never goes below zero', () => {
    const s = scene({ level: 3 });
    s.w.houses.powered = () => true;
    for (const id of GOODS) s.store.amounts.set(id, 0.01);
    for (let i = 0; i < 20; i++) draw(s, daySeconds());
    for (const [, n] of s.store.held()) expect(n).toBeGreaterThanOrEqual(0);
    expect(s.w.stores.grid.get('power')).toBe(0);
  });
});

describe('going without', () => {
  it('grows while fed, stops after a day, loses people after three, and recovers', () => {
    const s = scene({ level: 2 });
    const [h] = s.houses;
    const floor = content.houses.capacity[0];
    for (const x of s.houses) x.residents = floor + 4;
    run(s, 1.1);
    expect(h.metDays).toBe(1);
    expect(h.residents).toBeGreaterThan(floor + 4);
    run(s, 1.2, ['goods']);
    const stopped = h.residents;
    expect(h.unmetDays).toBeGreaterThanOrEqual(1);
    expect(s.w.houses.growthDaysLeft(h)).toBeNull();
    run(s, 1.5, ['goods']);
    expect(h.residents).toBe(stopped);
    run(s, 1.5, ['goods']);
    expect(h.residents).toBeLessThan(stopped);
    run(s, 20, ['goods']);
    expect(h.residents).toBe(floor);
    run(s, 2);
    expect([h.unmetDays, h.metDays]).toEqual([0, 1]);
    expect(h.residents).toBeGreaterThan(floor);
  });

  it('keeps the first residents of a level 1 house, however long the shortage', () => {
    const s = scene();
    run(s, 30, ['coal']);
    for (const h of s.houses) expect(h.residents).toBe(content.houses.startResidents);
  });

  it('counts food as one of the needs', () => {
    const s = scene();
    run(s, 1.5, ['food']);
    expect(s.w.houses.needs.lacks(s.houses[0])).toEqual(['food']);
    expect(s.houses[0].unmetDays).toBeGreaterThanOrEqual(1);
  });

  it('warns once a day short and once when people leave, and again only after it was met', () => {
    const s = scene({ level: 2 });
    const count = (part: string) => s.said.filter((m) => m.includes(part)).length;
    run(s, 0.9, ['goods']);
    expect(s.said).toEqual([]);
    run(s, 8, ['goods']);
    expect([s.w.houses.needs.shortTowns().map((t) => t.good), count('leaving')]).toEqual([
      ['goods'],
      1,
    ]);
    run(s, 2);
    run(s, 8, ['goods']);
    expect([s.w.houses.needs.shortTowns().map((t) => t.good), count('leaving')]).toEqual([
      ['goods'],
      2,
    ]);
  });

  it('has nothing short once the needs are turned off in the running game', () => {
    const s = scene({ level: 2 });
    run(s, 2, ['goods']);
    expect(s.w.houses.needs.shortTowns()).not.toEqual([]);
    rules.needsMul = 0;
    expect(s.w.houses.needs.shortTowns()).toEqual([]);
    run(s, 0.1, ['goods']);
    rules.needsMul = 1;
    expect(s.w.houses.needs.shortTowns()).toEqual([]);
  });

  it('refuses the upgrade until every need has been met for a day, naming what is short', () => {
    const s = scene();
    const [h] = s.houses;
    s.w.economy.tier = 5;
    for (const id of ['wood', 'stone', 'iron']) s.store.amounts.set(id, 1000);
    expect(s.w.houses.canUpgrade(h).ok).toBe(false);
    run(s, 0.5, ['coal']);
    expect(s.w.houses.canUpgrade(h).reason).toContain('coal');
    expect(s.w.houses.councilUpgrade(h)).toBe(false);
    s.w.builder.free = true;
    expect(s.w.houses.canUpgrade(h).ok).toBe(true);
    s.w.builder.free = false;
    run(s, 2);
    expect(s.w.houses.upgrade(h)).toBe(true);
    // the new level asks for more, which has to be met for a day of its own
    expect([h.level, h.metDays]).toEqual([2, 0]);
  });
});

describe('with the needs off', () => {
  it('runs as a world without needs, and keeps nothing of them', () => {
    rules.needsMul = 0;
    const state = (stub: boolean) => {
      const s = scene({ level: 2 });
      if (stub) s.w.houses.needs.tick = () => {};
      for (const h of s.houses) h.residents = 30;
      run(s, 8, ['coal', 'goods']);
      return JSON.stringify([s.w.houses.toJSON(), s.w.stores.toJSON(), s.w.economy.toJSON()]);
    };
    const off = state(false);
    expect(off).toBe(state(true));
    expect(off).not.toContain('needs');
    expect(off).not.toContain('metDays');
  });
});

describe('paying for what is used', () => {
  it('follows the days of stock, in straight lines between the bands', () => {
    for (const [days, mul] of [
      [0, 1.5],
      [1, 1.5],
      [1.5, 1.25],
      [2, 1],
      [4, 1],
      [4.5, 0.85],
      [5, 0.7],
      [99, 0.7],
    ])
      expect(stockPriceMul(days)).toBeCloseTo(mul, 9);
  });

  it('charges what came out of stock at the price of that stock', () => {
    for (const days of [0.5, 3, 10]) {
      const s = scene();
      const daily = (residents(s) * 0.24) / 7;
      s.store.amounts.set('coal', daily * days);
      draw(s);
      const units = (residents(s) * 0.24 * HOUR()) / weekSeconds();
      expect(owed(s)).toBeCloseTo(units * price('coal') * stockPriceMul(days), 6);
    }
  });

  it('charges food as the crews and residents eat it', () => {
    const s = scene();
    fill(s, ['coal'], 500);
    s.w.stores.tickUpkeep(HOUR(), eaters(s.w.houses, s.w.builder));
    draw(s);
    const units = (residents(s) * HOUR()) / weekSeconds();
    expect(owed(s)).toBeCloseTo(units * price('food') * 0.7, 6);
  });

  it('charges nothing for what was bought because the stock ran out', () => {
    const s = scene();
    s.w.trade.autoBuy.add('coal');
    s.w.stores.market = {
      buys: (id) => id === 'coal',
      buy: (_id, n) => n,
    };
    draw(s);
    expect(owed(s)).toBe(0);
    expect(s.w.houses.needs.lacks(s.houses[0])).toEqual([]);
  });

  it('credits it at most once a game hour, as one sum of town income', () => {
    const s = scene();
    const gains: string[] = [];
    s.w.economy.onGain = (e) => gains.push(e.source);
    for (let i = 0; i < 100; i++) {
      fill(s);
      s.w.clock.time += HOUR() / 10;
      draw(s, HOUR() / 10);
    }
    expect(gains.length).toBeGreaterThan(5);
    expect(gains.length).toBeLessThanOrEqual(10);
    expect(new Set(gains)).toEqual(new Set(['town']));
    expect(s.w.economy.ledger.window().by.town).toBeGreaterThan(0);
  });
});

describe('the three difficulties', () => {
  for (const mode of ['easy', 'normal', 'hard'] as const)
    it(`goes short and recovers on ${mode}`, () => {
      Object.assign(rules, modeRules(mode), { seasonDays: 1000, upgradeTimeMul: 0 });
      const s = scene({ mode, level: 2 });
      run(s, 2, ['goods']);
      expect(s.w.houses.needs.lacks(s.houses[0])).toEqual(['goods']);
      expect(s.w.houses.needs.servedByLevel()[1]).toBe(0);
      run(s, 2);
      expect(s.w.houses.needs.lacks(s.houses[0])).toEqual([]);
      expect(s.w.houses.needs.servedByLevel()[2]).toBe(residents(s));
      expect(s.w.houses.needs.servedByLevel()[3]).toBe(0);
    });
});

describe('the residents the age goals count', () => {
  /** A good goes short at the scene's town store, or at the grid for power, as of this moment. */
  const goShort = (s: Scene, goods: string[]) => {
    const needs = s.w.houses.needs;
    needs.load({
      shares: NEEDS.filter((n) => goods.includes(n.good)).map((n) => [
        n.good === 'power' ? s.w.stores.grid.key : s.store.key,
        n.id,
        0,
      ]),
      short: [],
      left: [],
      owed: 0,
      payAt: 0,
    });
  };
  const LEVELS = [1, 2, 3, 4, 5, 6];

  it('counts a house short of any one of its needs at no level, and again once supplied', () => {
    for (const level of LEVELS) {
      const s = scene({ level });
      s.w.houses.powered = () => true;
      const all = residents(s);
      const full = [0, 1, 2, 3, 4, 5, 6].map((l) => (l <= level ? all : 0));
      expect(s.w.houses.needs.servedByLevel(), `level ${level}`).toEqual(full);
      for (const good of goodsAt(level)) {
        goShort(s, [good]);
        expect(s.w.houses.needs.servedByLevel(), `level ${level}, no ${good}`).toEqual(
          full.map(() => 0),
        );
        goShort(s, []);
        expect(s.w.houses.needs.servedByLevel(), `level ${level}, ${good} back`).toEqual(full);
      }
    }
  });

  it('counts houses at and above a level, never below it, and only those that go without nothing', () => {
    const s = scene({ count: 6 });
    const goods = goodsAt(6);
    forAll(
      (rng) => ({
        houses: s.houses.map(() => ({
          level: rng.int(1, 6),
          residents: rng.int(0, 800),
          current: rng.chance(0.8),
        })),
        short: goods.filter(() => rng.chance(0.15)),
      }),
      (c) => {
        const current = new Set<number>();
        s.houses.forEach((h, i) => {
          h.level = c.houses[i].level;
          h.residents = c.houses[i].residents;
          if (c.houses[i].current) current.add(h.y);
        });
        s.w.houses.powered = (_x, y) => current.has(y);
        goShort(s, c.short);
        const want = [0, 1, 2, 3, 4, 5, 6].map((l) =>
          c.houses.reduce((sum, h) => {
            const served = goodsAt(h.level).every(
              (g) => !c.short.includes(g) && (g !== 'power' || h.current),
            );
            return sum + (served && h.level >= l ? h.residents : 0);
          }, 0),
        );
        expect(s.w.houses.needs.servedByLevel()).toEqual(want);
      },
    );
  });

  it('counts no construction site, and nobody outside every town while needs are on', () => {
    const s = scene();
    const inTown = residents(s);
    s.w.builder.free = true;
    s.w.builder.placeDecor(55, 24, HOUSE_ID, 0);
    s.w.builder.placeDecor(26, 34, HOUSE_ID, 0);
    s.w.builder.free = false;
    const added = [...s.w.houses.houses.values()].filter((h) => !s.houses.includes(h));
    expect(added).toHaveLength(2);
    const [far, site] = added[0].x === 55 ? added : [added[1], added[0]];
    far.progress = 1;
    far.residents = 7;
    expect(s.w.houses.finished(far)).toBe(true);
    expect(s.w.houses.needs.servedByLevel()[1]).toBe(inTown);
    expect(s.w.houses.finished(site)).toBe(false);
    site.residents = 9;
    rules.needsMul = 0;
    expect(s.w.houses.needs.servedByLevel()[1]).toBe(inTown + 7);
  });

  it('counts everybody with needs off, whatever is short', () => {
    const s = scene({ level: 6 });
    s.w.houses.powered = () => false;
    goShort(s, goodsAt(6));
    expect(s.w.houses.needs.servedByLevel()[1]).toBe(0);
    rules.needsMul = 0;
    for (const l of LEVELS) expect(s.w.houses.needs.servedByLevel()[l]).toBe(residents(s));
  });

  it('follows the step: a good missing for days takes the residents off the count, supply brings them back', () => {
    // food too, which only the upkeep eats, and power, which the grid gives
    const cases = [
      { level: 1, good: 'food' },
      { level: 1, good: 'coal' },
      { level: 2, good: 'goods' },
      { level: 3, good: 'power' },
    ];
    for (const { level, good } of cases) {
      const s = scene({ level });
      let lit = true;
      s.w.houses.powered = () => lit;
      s.w.stores.grid.amounts.set('power', 1e6);
      run(s, 2);
      expect(s.w.houses.needs.servedByLevel()[level], good).toBe(residents(s));
      if (good === 'power') lit = false;
      run(s, 2, [good]);
      expect(s.w.houses.needs.servedByLevel()[1], `no ${good}`).toBe(0);
      lit = true;
      run(s, 2);
      expect(s.w.houses.needs.servedByLevel()[level], `${good} back`).toBe(residents(s));
    }
  });
});

describe('saving', () => {
  it('carries a shortage through a round trip', () => {
    const a = scene({ level: 2 });
    run(a, 2.5, ['goods']);
    const saved = JSON.parse(JSON.stringify(a.w.houses.toJSON()));
    const b = scene({ level: 2 });
    b.w.clock.time = a.w.clock.time;
    b.w.houses.load(saved);
    expect(b.w.houses.toJSON()).toEqual(a.w.houses.toJSON());
    run(a, 3, ['goods']);
    run(b, 3, ['goods']);
    expect(b.w.houses.toJSON()).toEqual(a.w.houses.toJSON());
    // the shortage goes on where it stood: still told, and people left on the day they would have
    expect(b.w.houses.needs.shortTowns()).toEqual(a.w.houses.needs.shortTowns());
    expect(b.said).toEqual(a.said);
  });

  it('gives an older save nothing unmet, and its difficulty its share of the needs', () => {
    const house = { x: 1, y: 1, level: 2, residents: 30, progress: 1 };
    const j = migrate({
      version: 36,
      seed: 1,
      mode: 'hard',
      rules: {},
      houses: { list: [house, { ...house, progress: 0.5 }], arrivals: [], visited: [] },
    } as unknown as SaveGame);
    expect(j.houses!.list.map((h) => h.metDays)).toEqual([1, undefined]);
    expect(j.houses!.list[0].unmetDays).toBeUndefined();
    expect(j.rules!.needsMul).toBe(modeRules('hard').needsMul);
  });
});
