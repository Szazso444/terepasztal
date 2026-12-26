import { describe, it, expect, beforeEach, vi } from 'vitest';
import { emptyMap } from '../world/mapgen';
import { Terrain } from '../world/tiles';
import { RegionState } from '../world/regions';
import { TrackGraph } from '../world/track';
import { content, validateContent, DEFAULT_CONTENT, type ContentBundle } from '../data/content';
import { STR } from '../strings';
import type { Rng } from '../engine/rng';
import { forAll, shrinkArray, shrinkInt } from '../testing/property';
import { MAX_LEVEL, levelCap, ageOfLevel } from './levels';
import { AGE_DEFS, LAST_AGE, ageDef } from './ages';
import { Builder } from './build';
import { Economy } from './economy';
import {
  Station,
  STATION_DEFS,
  LEVELS,
  MAX_LEVEL as STATION_MAX_LEVEL,
  resetStationIds,
} from './stations';
import {
  BUILDING_DEFS,
  BRIDGE_MAX_LEVEL,
  buildingFrame,
  buildingDef,
  buildingFromJSON,
  buildingLevel,
  buildingRate,
  buildingRecipe,
  buildingToJSON,
  buildingUpgradeCost,
  worksMaxLevel,
  worksUpgradeMax,
  type Building,
} from './buildings';
import { bridgeCapacity } from './bridges';
import { HOUSE_LOOKS, HouseRegistry, type House } from './houses';
import { TownRegistry } from './towns';
import { rules, DEFAULT_RULES, weekSeconds } from './rules';
import { storeWith } from '../testing/storeFixtures';

// the hiding machinery, tried with the Hyper Age hidden
vi.mock('../data/ages.json', async (original) => {
  const real = (await original<{ default: { id: string }[] }>()).default;
  return { default: real.map((a) => (a.id === 'hyper' ? { ...a, hidden: true } : a)) };
});

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  // the needs of houses have their own tests (needs.test.ts): off here
  rules.needsMul = 0;
  // these are the levels the ages open, not the time an upgrade takes (upgrade.test.ts)
  rules.upgradeTimeMul = 0;
  resetStationIds(1);
});

/** The full name of an age, the way the upgrade reasons name it. */
const ageName = (age: number) => STR.ages.name[ageDef(age).id];

/** A flat world in play mode, in `age`, with every resource in plenty. */
function world(age = 0) {
  const map = emptyMap(4242, 64, 64, Terrain.Grass),
    economy = new Economy();
  // the builder pays from a depot by the works, and so do the houses: the registry has no towns,
  // so the depot stands in for every house's town store
  const { stores, depot: stock } = storeWith(
    { wood: 1e6, stone: 1e6, iron: 1e6, goods: 1e6 },
    { x: 10, y: 10 },
  );
  stores.townStore = () => stock;
  const builder = new Builder(map, new RegionState(map), new TrackGraph(64, 64), economy, stores);
  economy.setAge(age);
  const towns = new TownRegistry(builder);
  const houses = new HouseRegistry(builder, towns);
  return { map, stock, economy, builder, houses };
}

/** A works placed the way the editor places one (no price, no age lock), then back to play. */
function works(builder: Builder, id: string, x: number, y: number): Building {
  const was = builder.free;
  builder.free = true;
  const b = builder.placeBuilding(x, y, id)!;
  builder.free = was;
  expect(b, id).not.toBeNull();
  return b;
}

/** A station standing in the builder, as a level file or a save puts one there. */
function placed(w: ReturnType<typeof world>, s: Station): Station {
  w.builder.stations.push(s);
  return s;
}

/** A finished house standing at (x, y), raised the way a level file raises one. */
function house(w: ReturnType<typeof world>, x: number, y: number): House {
  const was = w.builder.free;
  w.builder.free = true;
  const d = w.builder.spawnDecor(x, y, 'townhouse', 0)!;
  w.builder.free = was;
  w.houses.sync(d, false);
  w.houses.finishAll();
  return w.houses.at(x, y)!;
}

describe('levels by age', () => {
  it('gives one level per age from the age a building appears in', () => {
    // Hyper is hidden: its level (6) opens with Magnetic, the last age shown
    expect([0, 1, 2, 3, 4, 5].map((a) => levelCap(0, a))).toEqual([1, 2, 3, 4, 6, 6]);
    expect([1, 2, 3, 4, 5].map((a) => levelCap(1, a))).toEqual([1, 2, 3, 5, 5]);
    expect(levelCap(2, 5)).toBe(4);
    for (let first = 0; first <= LAST_AGE; first++)
      for (let age = -2; age <= LAST_AGE + 3; age++) {
        const cap = levelCap(first, age);
        expect(cap, `first ${first}, age ${age}`).toBeGreaterThanOrEqual(1);
        expect(cap, `first ${first}, age ${age}`).toBeLessThanOrEqual(MAX_LEVEL);
        // never falls as the ages pass
        expect(levelCap(first, age + 1)).toBeGreaterThanOrEqual(cap);
      }
    // a level opens in the (shown) age `ageOfLevel` names, and in no shown age before it
    const shown = AGE_DEFS.flatMap((a, i) => (a.hidden ? [] : [i]));
    for (let first = 0; first <= LAST_AGE; first++)
      for (let level = 2; level <= MAX_LEVEL; level++) {
        const opens = ageOfLevel(first, level);
        // a level no age opens is the building's last
        if (opens > LAST_AGE) continue;
        expect(shown, `first ${first} level ${level}`).toContain(opens);
        expect(levelCap(first, opens)).toBeGreaterThanOrEqual(level);
        for (const before of shown.filter((s) => s < opens))
          expect(levelCap(first, before)).toBeLessThan(level);
      }
    expect(STATION_MAX_LEVEL).toBe(MAX_LEVEL);
  });

  it('offers no upgrade in the Steam age', () => {
    const w = world(0),
      farm = placed(w, new Station('farm', 10, 10));
    const c = w.builder.canUpgrade(farm);
    expect(c.ok).toBe(false);
    expect(c.reason).toBe(STR.build.levelOpens(2, ageName(1)));
    expect(c.reason).toContain(STR.ages.name.diesel);
    const wood = w.stock.get('wood');
    expect(w.builder.upgradeStation(farm)).toBe(false);
    expect(farm.level).toBe(1);
    expect(w.stock.get('wood')).toBe(wood);

    w.economy.setAge(1);
    expect(w.builder.canUpgrade(farm).ok).toBe(true);
    expect(w.builder.upgradeStation(farm)).toBe(true);
    expect(farm.level).toBe(2);
    const next = w.builder.canUpgrade(farm);
    expect(next.ok).toBe(false);
    expect(next.reason).toBe(STR.build.levelOpens(3, ageName(2)));
    expect(next.reason).toContain(STR.ages.name.electric);
    // the panel can still show what the level will cost once it opens
    expect(next.cost).toEqual(farm.upgradeCost());
  });

  it('opens each station level in its age, whichever age the station appears in', () => {
    const w = world(0);
    for (const def of STATION_DEFS)
      for (let age = 0; age <= LAST_AGE; age++) {
        w.economy.tier = age;
        for (let level = 1; level < MAX_LEVEL; level++) {
          const s = new Station(def.id, 10, 10);
          s.level = level;
          const c = w.builder.canUpgrade(s),
            what = `${def.id} at level ${level} in age ${age}`;
          expect(s.firstAge, what).toBe(def.tier ?? 0);
          expect(c.ok, what).toBe(level < levelCap(s.firstAge, age));
          if (c.ok) continue;
          const opens = ageOfLevel(s.firstAge, level + 1);
          // a level no age opens is the station's last; otherwise the reason names its age
          expect(c.reason, what).toBe(
            opens > LAST_AGE ? STR.station.maxed : STR.build.levelOpens(level + 1, ageName(opens)),
          );
        }
      }
  });

  it('gives a level that opens in a hidden age to a shown one', () => {
    // a Farm Halt (first age 0) reaches level 4 in Nuclear, and 6 in Hyper, which is hidden:
    // Magnetic opens it
    const w = world(0);
    const s = new Station('farm', 10, 10);
    s.level = 3;
    w.economy.tier = 2;
    expect(w.builder.canUpgrade(s).reason).toBe(STR.build.levelOpens(4, ageName(3)));
    w.economy.tier = 3;
    expect(w.builder.canUpgrade(s).ok).toBe(true);
    s.level = 5;
    expect(w.builder.canUpgrade(s).reason).toBe(STR.build.levelOpens(6, ageName(4)));
    w.economy.tier = 4;
    expect(w.builder.canUpgrade(s).ok).toBe(true);
  });

  it('caps works and houses the same way', () => {
    const w = world(0);
    const mill = works(w.builder, 'windmill', 10, 10);
    expect(w.builder.canUpgradeBuilding(mill)).toMatchObject({
      ok: false,
      reason: STR.build.levelOpens(2, ageName(1)),
    });
    expect(w.builder.upgradeBuilding(mill)).toBe(false);
    expect(buildingLevel(mill)).toBe(1);

    // the refinery appears in the Diesel age: its second level opens with the Electric age
    const refinery = works(w.builder, 'refinery', 12, 10);
    w.economy.setAge(1);
    expect(w.builder.canUpgradeBuilding(refinery)).toMatchObject({
      ok: false,
      reason: STR.build.levelOpens(2, ageName(2)),
    });
    expect(w.builder.upgradeBuilding(mill)).toBe(true);
    expect(buildingLevel(mill)).toBe(2);
    expect(w.builder.canUpgradeBuilding(mill).reason).toBe(STR.build.levelOpens(3, ageName(2)));
    w.economy.setAge(2);
    expect(w.builder.upgradeBuilding(refinery)).toBe(true);
    expect(buildingLevel(refinery)).toBe(2);

    // every works, at every level and age, follows the age it appears in, and stops at the age of
    // its `lastTier` when it has one: the age the works is in counts no further than that
    for (const def of BUILDING_DEFS.filter((d) => !d.bridge))
      for (let age = 0; age <= LAST_AGE; age++) {
        w.economy.tier = age;
        for (let level = 1; level < MAX_LEVEL; level++) {
          const b: Building = { id: def.id, x: 0, y: 0, acc: 0, level, active: false, rate: 0 };
          const what = `${def.id} at ${level} in age ${age}`;
          const c = w.builder.canUpgradeBuilding(b);
          expect(c.ok, what).toBe(level < levelCap(def.tier, Math.min(age, def.lastTier ?? age)));
          if (def.lastTier !== undefined && level >= levelCap(def.tier, def.lastTier))
            expect(c.reason, what).toBe(STR.station.maxed);
        }
      }

    const h = house(w, 20, 20);
    w.economy.tier = 0;
    expect(w.houses.canUpgrade(h)).toMatchObject({
      ok: false,
      reason: STR.build.levelOpens(2, ageName(1)),
    });
    expect(w.houses.upgrade(h)).toBe(false);
    expect(h.level).toBe(1);
    w.economy.setAge(1);
    expect(w.houses.upgrade(h)).toBe(true);
    expect(h.level).toBe(2);
    expect(w.houses.canUpgrade(h).reason).toBe(STR.build.levelOpens(3, ageName(2)));
    w.economy.setAge(LAST_AGE);
    while (w.houses.upgrade(h));
    expect(h.level).toBe(MAX_LEVEL);
    expect(w.houses.canUpgrade(h)).toMatchObject({ ok: false, reason: STR.house.maxed });
  });

  it('reads a works the content editor left without an age as one of the first age', () => {
    // an override may leave `tier` out: the works then opens its levels from the Steam age, as a
    // station without one does, instead of naming no age at all
    const def = BUILDING_DEFS.find((d) => d.id === 'kiln')!;
    const tier = def.tier;
    delete (def as { tier?: number }).tier;
    try {
      const w = world(0);
      const kiln = works(w.builder, 'kiln', 10, 10);
      expect(w.builder.canUpgradeBuilding(kiln)).toMatchObject({
        ok: false,
        reason: STR.build.levelOpens(2, ageName(1)),
      });
      w.economy.setAge(1);
      expect(w.builder.canUpgradeBuilding(kiln).ok).toBe(true);
      expect(w.builder.upgradeBuilding(kiln)).toBe(true);
      expect(w.builder.canUpgradeBuilding(kiln).reason).toBe(STR.build.levelOpens(3, ageName(2)));
    } finally {
      def.tier = tier;
    }
  });

  it('keeps a level above the cap and offers no upgrade', () => {
    const w = world(0);
    // a level file and a save both bring a farm at level 3 into the Steam age
    const fromFile = Station.fromLevel({ defId: 'farm', x: 10, y: 10, level: 3, name: '' });
    const fromSave = Station.fromJSON(JSON.parse(JSON.stringify(fromFile.toJSON())));
    for (const s of [fromFile, fromSave]) {
      placed(w, s);
      expect(s.level).toBe(3);
      expect(s.productionPerWeek).toBe(LEVELS.staple[2]);
      expect(s.capacity).toBe(LEVELS.capacity[2]);
      s.tick(weekSeconds());
      expect(s.stored('wheat')).toBeCloseTo(LEVELS.staple[2]);
      const c = w.builder.canUpgrade(s);
      expect(c.ok).toBe(false);
      expect(c.reason).toBe(STR.build.levelOpens(4, ageName(3)));
      expect(w.builder.upgradeStation(s)).toBe(false);
      expect(s.level).toBe(3);
    }

    const mill = buildingFromJSON([10, 12, 'windmill', 0, 5]);
    w.builder.buildings.set(12 * w.map.w + 10, mill);
    expect(buildingLevel(mill)).toBe(5);
    expect(buildingRecipe(mill).out.food).toBe(13);
    expect(buildingToJSON(mill)[4]).toBe(5);
    expect(w.builder.upgradeBuilding(mill)).toBe(false);
    expect(buildingLevel(mill)).toBe(5);

    const h = house(w, 20, 20);
    w.houses.load({
      list: [{ x: 20, y: 20, level: 4, residents: 300, progress: 1 }],
      arrivals: [],
      visited: [],
    });
    expect(h.level).toBe(4);
    expect(h.residents).toBe(300);
    expect(w.houses.canUpgrade(h)).toMatchObject({
      ok: false,
      reason: STR.build.levelOpens(5, ageName(4)),
    });
    // the ages come: the next level opens
    w.economy.setAge(3);
    expect(w.builder.canUpgrade(fromFile)).toMatchObject({ ok: true });
    expect(w.houses.canUpgrade(h).ok).toBe(false);
    w.economy.setAge(4);
    expect(w.houses.canUpgrade(h).ok).toBe(true);
  });

  it('leaves the editor free and bridges at four levels', () => {
    const w = world(0);
    w.builder.free = true;
    const farm = placed(w, new Station('farm', 10, 10));
    while (w.builder.upgradeStation(farm));
    expect(farm.level).toBe(MAX_LEVEL);
    expect(w.builder.canUpgrade(farm)).toMatchObject({ ok: false, reason: STR.station.maxed });
    const mill = works(w.builder, 'windmill', 12, 10);
    upgradeToTop(w.builder, mill);
    expect(buildingLevel(mill)).toBe(MAX_LEVEL);
    expect(worksMaxLevel(mill)).toBe(MAX_LEVEL);
    expect(buildingUpgradeCost(mill)).toBeNull();
    const h = house(w, 20, 20);
    while (w.houses.upgrade(h));
    expect(h.level).toBe(MAX_LEVEL);

    // a bridge is strengthened in any age, the Steam age too, and stops at four levels
    w.builder.free = false;
    const bridge = works(w.builder, 'bridge_wood', 14, 10);
    const base = bridgeCapacity(bridge)!;
    expect(w.builder.canUpgradeBuilding(bridge).ok).toBe(true);
    upgradeToTop(w.builder, bridge);
    expect(buildingLevel(bridge)).toBe(BRIDGE_MAX_LEVEL);
    expect(BRIDGE_MAX_LEVEL).toBe(4);
    expect(worksMaxLevel(bridge)).toBe(4);
    expect(w.builder.canUpgradeBuilding(bridge)).toMatchObject({
      ok: false,
      reason: STR.station.maxed,
    });
    expect(bridgeCapacity(bridge)).toBeCloseTo(base * 1.75);
    // a bridge saved above four counts as four
    expect(buildingLevel({ ...bridge, level: 6 })).toBe(4);
  });

  it('draws the highest picture there is for the levels above it', () => {
    const w = world(0);
    const mill: Building = { id: 'windmill', x: 0, y: 0, acc: 0, active: false, rate: 0 };
    expect(buildingFrame(mill)).toBe('structures/windmill');
    const frames = [2, 3, 4, 5, 6].map((level) => buildingFrame({ ...mill, level }));
    expect(frames).toEqual([
      'structures/windmill_lv2',
      'structures/windmill_lv3',
      'structures/windmill_lv4',
      'structures/windmill_lv4',
      'structures/windmill_lv4',
    ]);
    const h = house(w, 20, 20);
    // every level has looks of its own, all of them met over a few tiles; past the last, the last
    for (const level of [1, 2, 3, 4, 5, 6, 7]) {
      const met = [...Array(40).keys()].map((x) => w.houses.frame({ ...h, x, level }));
      const looks = HOUSE_LOOKS[Math.min(level, HOUSE_LOOKS.length) - 1];
      expect(new Set(met), `level ${level}`).toEqual(
        new Set(looks.map((look) => `structures/townhouse${look}`)),
      );
    }
    const farm = new Station('farm', 10, 10);
    const sprites = [1, 2, 3, 4, 5, 6].map((level) => {
      farm.level = level;
      return farm.spriteLevel;
    });
    expect(sprites).toEqual([1, 2, 3, 4, 5, 5]);
  });

  it('has six values in every table', () => {
    expect(LEVELS).toEqual({
      capacity: [60, 120, 200, 320, 500, 750],
      loadRate: [4, 6, 9, 13, 18, 24],
      platforms: [1, 1, 2, 2, 3, 3],
      production: [90, 140, 210, 300, 400, 500],
      staple: [30, 50, 80, 120, 170, 230],
      crew: [2, 3, 5, 8, 12, 16],
      upgradeCostMul: [0, 0.8, 1.2, 1.8, 2.6, 3.6],
      spriteByLevel: [1, 2, 3, 4, 5, 5],
    });
    for (const v of Object.values(LEVELS)) expect(v).toHaveLength(MAX_LEVEL);
    expect(validateContent(DEFAULT_CONTENT)).toEqual([]);
    // a table one value short does not pass
    const short = structuredClone(DEFAULT_CONTENT) as ContentBundle;
    short.stations.levels.crew = short.stations.levels.crew.slice(0, -1);
    expect(validateContent(short)).toContain(`station levels: crew needs ${MAX_LEVEL} values`);

    const mill: Building = { id: 'windmill', x: 0, y: 0, acc: 0, level: 6, active: false, rate: 0 };
    expect(buildingRecipe(mill).out.food).toBe(15);

    const w = world(0);
    const h = house(w, 20, 20);
    const holds = [1, 2, 3, 4, 5, 6].map((level) => w.houses.capacity({ ...h, level }));
    expect(holds).toEqual([20, 60, 140, 300, 520, 800]);
    expect(w.houses.maxLevel).toBe(MAX_LEVEL);
    expect(content.houses.upgradeCost.slice(3)).toEqual([
      { stone: 420, iron: 180 },
      { stone: 640, iron: 320 },
    ]);
  });
});

/** A works' `lastTier` as the content editor may leave it: any value, or none (undefined). */
function withLastTier(id: string, lastTier: unknown, fn: () => void) {
  const def = BUILDING_DEFS.find((d) => d.id === id)! as unknown as { lastTier?: unknown };
  const had = 'lastTier' in def,
    before = def.lastTier;
  if (lastTier === undefined) delete def.lastTier;
  else def.lastTier = lastTier;
  try {
    fn();
  } finally {
    if (had) def.lastTier = before;
    else delete def.lastTier;
  }
}

/** Upgrade until the builder refuses, and say how many it took; a missing top cannot loop on. */
function upgradeToTop(builder: Builder, b: Building): number {
  let n = 0;
  while (builder.upgradeBuilding(b)) if (++n > 2 * MAX_LEVEL) throw new Error(`${b.id}: no top`);
  return n;
}

/** The top a works' `lastTier` gives, worked out from the data alone. */
const expectedTop = (id: string, lastTier: unknown) =>
  Number.isInteger(lastTier) ? levelCap(buildingDef(id).tier ?? 0, lastTier as number) : MAX_LEVEL;

describe('a works with a last age', () => {
  /** The stock a refused upgrade must leave alone. */
  const purse = (w: ReturnType<typeof world>) =>
    ['wood', 'stone', 'iron', 'goods'].map((k) => w.stock.get(k));

  /** A saved works standing in the builder, the way a load puts one there. */
  function loaded(w: ReturnType<typeof world>, json: Parameters<typeof buildingFromJSON>[0]) {
    const b = buildingFromJSON(json);
    w.builder.buildings.set(b.y * w.map.w + b.x, b);
    return b;
  }

  it('stops the charcoal kiln at level 3, in every age and in the editor', () => {
    const def = buildingDef('kiln');
    // the data this test stands on: the kiln ends at the Electric age, level 3
    expect(def.lastTier).toBe(2);
    expect(levelCap(def.tier ?? 0, def.lastTier!)).toBe(3);

    const w = world(0);
    const kiln = works(w.builder, 'kiln', 10, 10);
    expect(worksUpgradeMax(kiln)).toBe(3);
    // below the top nothing changes: each level opens in its own age
    expect(w.builder.canUpgradeBuilding(kiln)).toMatchObject({
      ok: false,
      reason: STR.build.levelOpens(2, ageName(1)),
    });
    w.economy.setAge(1);
    expect(w.builder.upgradeBuilding(kiln)).toBe(true);
    expect(buildingLevel(kiln)).toBe(2);
    expect(buildingUpgradeCost(kiln)).not.toBeNull();
    expect(w.builder.canUpgradeBuilding(kiln).reason).toBe(STR.build.levelOpens(3, ageName(2)));
    w.economy.setAge(2);
    expect(w.builder.upgradeBuilding(kiln)).toBe(true);
    expect(buildingLevel(kiln)).toBe(3);

    // at the top, in the Electric age and in every age after it: no upgrade, nothing paid
    for (let age = 2; age <= LAST_AGE; age++) {
      w.economy.setAge(age);
      const before = purse(w);
      expect(buildingUpgradeCost(kiln), `age ${age}`).toBeNull();
      expect(w.builder.canUpgradeBuilding(kiln), `age ${age}`).toMatchObject({
        ok: false,
        cost: {},
        reason: STR.station.maxed,
      });
      expect(w.builder.upgradeBuilding(kiln), `age ${age}`).toBe(false);
      expect(buildingLevel(kiln), `age ${age}`).toBe(3);
      expect(kiln.work, `age ${age}`).toBeUndefined();
      expect(purse(w), `age ${age}`).toEqual(before);
    }

    // the editor ignores the ages but not the top
    const e = world(0);
    e.builder.free = true;
    const editorKiln = works(e.builder, 'kiln', 10, 10);
    expect(upgradeToTop(e.builder, editorKiln)).toBe(2);
    expect(buildingLevel(editorKiln)).toBe(3);
    expect(buildingUpgradeCost(editorKiln)).toBeNull();
    expect(e.builder.canUpgradeBuilding(editorKiln)).toMatchObject({
      ok: false,
      reason: STR.station.maxed,
    });
    expect(e.builder.upgradeBuilding(editorKiln)).toBe(false);
    expect(buildingLevel(editorKiln)).toBe(3);
  });

  it('finishes a paid upgrade to the last level, and offers nothing after it', () => {
    rules.upgradeTimeMul = 1;
    const w = world(2);
    const kiln = works(w.builder, 'kiln', 10, 10);
    kiln.level = 2;
    const before = purse(w);
    expect(w.builder.upgradeBuilding(kiln)).toBe(true);
    expect(purse(w)).not.toEqual(before);
    expect(kiln.work?.to).toBe(3);
    expect(w.builder.canUpgradeBuilding(kiln).reason).toBe(STR.build.upgradingNow);
    w.builder.tickWorks(1e9);
    expect(kiln.work).toBeUndefined();
    expect(buildingLevel(kiln)).toBe(3);
    expect(w.builder.canUpgradeBuilding(kiln)).toMatchObject({
      ok: false,
      reason: STR.station.maxed,
    });
  });

  it('keeps a kiln above its last level, its rate and its work under way', () => {
    const w = world(LAST_AGE);
    const perWeek = buildingDef('kiln').perWeek;
    for (const free of [false, true]) {
      w.builder.free = free;
      for (const level of [4, 5, MAX_LEVEL]) {
        const kiln = loaded(w, [10, 12, 'kiln', 0, level]);
        const before = purse(w);
        expect(worksMaxLevel(kiln)).toBe(MAX_LEVEL);
        expect(buildingLevel(kiln)).toBe(level);
        expect(buildingRate(kiln)).toBeCloseTo(perWeek * (1 + (level - 1) * 0.5));
        expect(buildingToJSON(kiln)[4]).toBe(level);
        expect(buildingUpgradeCost(kiln)).toBeNull();
        expect(w.builder.canUpgradeBuilding(kiln)).toMatchObject({
          ok: false,
          reason: STR.station.maxed,
        });
        expect(w.builder.upgradeBuilding(kiln)).toBe(false);
        expect(buildingLevel(kiln)).toBe(level);
        expect(purse(w)).toEqual(before);
      }
    }

    // an upgrade the save had paid for finishes, to the level it was bought for
    w.builder.free = false;
    const work = { to: 4, left: 300, total: 600 };
    const kiln = loaded(w, [10, 12, 'kiln', 0, 3, work]);
    expect(kiln.work).toEqual(work);
    expect(w.builder.canUpgradeBuilding(kiln).reason).toBe(STR.build.upgradingNow);
    w.builder.tickWorks(1e9);
    expect(kiln.work).toBeUndefined();
    expect(buildingLevel(kiln)).toBe(4);
    expect(buildingToJSON(kiln)[4]).toBe(4);
    expect(w.builder.canUpgradeBuilding(kiln).reason).toBe(STR.station.maxed);
  });

  it('reads the data, not the id', () => {
    // the windmill appears in the Steam age: a last age of 3 ends it at level 4
    withLastTier('windmill', 3, () => {
      const w = world(LAST_AGE);
      const mill = works(w.builder, 'windmill', 10, 10);
      expect(upgradeToTop(w.builder, mill)).toBe(levelCap(0, 3) - 1);
      expect(buildingLevel(mill)).toBe(4);
      expect(w.builder.canUpgradeBuilding(mill).reason).toBe(STR.station.maxed);
      const e = world(0);
      e.builder.free = true;
      const free = works(e.builder, 'windmill', 10, 10);
      upgradeToTop(e.builder, free);
      expect(buildingLevel(free)).toBe(4);
    });
    // a last age before the works' own first one leaves it its one level
    expect(buildingDef('refinery').tier).toBe(1);
    withLastTier('refinery', 0, () => {
      const w = world(LAST_AGE);
      const b = works(w.builder, 'refinery', 10, 10);
      expect(worksUpgradeMax(b)).toBe(1);
      expect(w.builder.canUpgradeBuilding(b)).toMatchObject({
        ok: false,
        reason: STR.station.maxed,
      });
      expect(w.builder.upgradeBuilding(b)).toBe(false);
      expect(buildingLevel(b)).toBe(1);
    });
    // and without it the works opens again
    expect(buildingDef('windmill').lastTier).toBeUndefined();
    const w = world(LAST_AGE);
    const mill = works(w.builder, 'windmill', 10, 10);
    withLastTier('windmill', 1, () => {
      expect(w.builder.canUpgradeBuilding(mill).ok).toBe(true);
      mill.level = 2;
      expect(w.builder.canUpgradeBuilding(mill).ok).toBe(false);
      mill.level = 1;
    });
    expect(w.builder.canUpgradeBuilding(mill).ok).toBe(true);
    expect(upgradeToTop(w.builder, mill)).toBe(MAX_LEVEL - 1);
    expect(buildingLevel(mill)).toBe(MAX_LEVEL);
    // the data is back as the test found it
    expect(buildingDef('kiln').lastTier).toBe(2);
  });

  it('gives a works a top that is a whole number from 1 to MAX_LEVEL, whatever lastTier holds', () => {
    // a whole number is a last age; anything else is as good as none
    const held: unknown[] = [undefined, null, NaN, Infinity, -Infinity, 1.5, 0.1, '2', '', true];
    held.push([], {}, -3, -0, 0, 1, 2, 3, 4, 5, 6, 7, 99);
    for (const def of BUILDING_DEFS.filter((d) => !d.bridge))
      for (const lastTier of held)
        withLastTier(def.id, lastTier, () => {
          const what = `${def.id} with lastTier ${String(lastTier)} (${typeof lastTier})`;
          const b: Building = { id: def.id, x: 0, y: 0, acc: 0, level: 1, active: false, rate: 0 };
          const top = worksUpgradeMax(b);
          expect(top, what).toBe(expectedTop(def.id, lastTier));
          expect(Number.isInteger(top), what).toBe(true);
          expect(top, what).toBeGreaterThanOrEqual(1);
          expect(top, what).toBeLessThanOrEqual(MAX_LEVEL);
          expect(worksMaxLevel(b), what).toBe(MAX_LEVEL);
          // the cost is a price below the top and null at it, and the editor walks exactly there
          const w = world(0);
          w.builder.free = true;
          const placed = loaded(w, [10, 12, def.id, 0, 1]);
          for (let level = 1; level < top; level++) {
            placed.level = level;
            expect(buildingUpgradeCost(placed), `${what} at ${level}`).not.toBeNull();
            expect(w.builder.canUpgradeBuilding(placed).ok, `${what} at ${level}`).toBe(true);
          }
          placed.level = 1;
          expect(upgradeToTop(w.builder, placed), what).toBe(top - 1);
          expect(buildingLevel(placed), what).toBe(top);
          expect(buildingUpgradeCost(placed), what).toBeNull();
          expect(w.builder.canUpgradeBuilding(placed), what).toMatchObject({
            ok: false,
            reason: STR.station.maxed,
          });
          expect(Number.isNaN(buildingRate(placed)), what).toBe(false);
        });
  });

  it('leaves works without a last age and bridges as they were', () => {
    for (const def of BUILDING_DEFS) {
      const b: Building = { id: def.id, x: 0, y: 0, acc: 0, active: false, rate: 0 };
      if (def.bridge) {
        expect(worksUpgradeMax(b), def.id).toBe(BRIDGE_MAX_LEVEL);
        // a bridge keeps its four levels whatever lastTier says
        for (const lastTier of [0, 1, 2, NaN, 99])
          withLastTier(def.id, lastTier, () => {
            expect(worksUpgradeMax(b), `${def.id} ${lastTier}`).toBe(BRIDGE_MAX_LEVEL);
            const w = world(0);
            const bridge = works(w.builder, def.id, 10, 10);
            expect(upgradeToTop(w.builder, bridge)).toBe(BRIDGE_MAX_LEVEL - 1);
            expect(buildingLevel(bridge)).toBe(BRIDGE_MAX_LEVEL);
          });
      } else if (def.lastTier === undefined) {
        expect(worksUpgradeMax(b), def.id).toBe(MAX_LEVEL);
      }
    }
    // only the kiln and the one-level Laboratory say they end: the rest run to the sixth level
    expect(BUILDING_DEFS.filter((d) => d.lastTier !== undefined).map((d) => d.id)).toEqual([
      'kiln',
      'laboratory',
    ]);
  });
});

/** A works' first age as the content editor may leave it: a number, or none (null). */
function withTier(id: string, tier: number | null, fn: () => void) {
  const def = BUILDING_DEFS.find((d) => d.id === id)! as { tier?: number };
  const before = def.tier;
  if (tier === null) delete def.tier;
  else def.tier = tier;
  try {
    fn();
  } finally {
    def.tier = before;
  }
}

/** The parts of a building definition the oracle reads. */
interface OracleDef {
  bridge?: unknown;
  tier?: number;
  lastTier?: unknown;
}

/**
 * What the rules say about upgrading a works, worked out from its data one age at a time, never
 * through `levelCap`, `worksUpgradeMax` or `levelLocked`: a works has one level in the age it
 * appears in and gains one in each age after it, up to its last age when it has one (a whole
 * number: anything else is no last age) and to six; a bridge has four and ignores the ages.
 */
const oracle = {
  /** The level a works whose first age is `first` has reached once age `through` is over. */
  levelAfter(first: number, through: number) {
    let level = 1;
    for (let age = first + 1; age <= through; age++) level = Math.min(MAX_LEVEL, level + 1);
    return level;
  },
  /** The shown age that opens what age `i` opens: itself, else the next shown one, else the last. */
  home(i: number) {
    const shown = AGE_DEFS.flatMap((a, k) => (a.hidden ? [] : [k]));
    return shown.find((s) => s >= i) ?? shown[shown.length - 1];
  },
  /**
   * The level of a works whose first age is `first`, in `age`: the ages after the shown one it is in
   * whose levels open with it (hidden ones) count too, but a game that stands in a hidden age counts
   * only up to it.
   */
  levelIn(first: number, age: number) {
    let through = age;
    for (let i = age + 1; i <= LAST_AGE; i++) if (oracle.home(i) <= age) through = i;
    return oracle.levelAfter(first, through);
  },
  /** The level a works may be upgraded to, in any age. */
  top(def: OracleDef) {
    if (def.bridge) return BRIDGE_MAX_LEVEL;
    const last = def.lastTier;
    return typeof last === 'number' && Number.isInteger(last)
      ? oracle.levelIn(def.tier ?? 0, last)
      : MAX_LEVEL;
  },
  /** The answer `canUpgradeBuilding` must give for a works at `level` in `age`. */
  check(
    def: OracleDef,
    o: { level: number; age: number; free: boolean; working: boolean },
  ): { ok: boolean; reason?: string } {
    if (o.working) return { ok: false, reason: STR.build.upgradingNow };
    if (o.level >= oracle.top(def)) return { ok: false, reason: STR.station.maxed };
    if (o.free || def.bridge) return { ok: true };
    const first = def.tier ?? 0;
    if (o.level + 1 <= oracle.levelIn(first, o.age)) return { ok: true };
    // the next level opens `level` ages after the first one; no age opens it past the last
    const opens = first + o.level;
    return {
      ok: false,
      reason:
        opens > LAST_AGE
          ? STR.station.maxed
          : STR.build.levelOpens(o.level + 1, ageName(oracle.home(opens))),
    };
  },
};

/** Every works and bridge, the last ages a content editor might leave on one, and the first ages. */
const ALL_IDS = BUILDING_DEFS.map((d) => d.id);
const LAST_TIERS: unknown[] = [
  undefined,
  0,
  1,
  2,
  3,
  4,
  5,
  6,
  7,
  -1,
  1.5,
  NaN,
  Infinity,
  '2',
  null,
];
const FIRST_AGES: (number | null)[] = [null, 0, 1, 2, 3];

/** A last age as a failure message shows it, so that '2' and 2, NaN and null stay apart. */
const showLast = (v: unknown) => (v === undefined ? 'none' : `${typeof v} ${String(v)}`);

describe('works levels against an age-by-age oracle', () => {
  it('rises one level per age, ends at its last age, on the data the game ships', () => {
    // the oracle against the shipped data: the kiln ends at 3, a bridge has four, the rest six
    const tops = Object.fromEntries(BUILDING_DEFS.map((d) => [d.id, oracle.top(d)]));
    expect(tops).toMatchObject({ kiln: 3, windmill: 6, refinery: 6, bridge_wood: 4 });
    expect(oracle.levelAfter(0, 2)).toBe(3);
    expect(oracle.levelAfter(1, 0)).toBe(1);
    expect(oracle.levelAfter(0, 99)).toBe(MAX_LEVEL);
    for (const def of BUILDING_DEFS) {
      if (def.lastTier === undefined) continue;
      // a last age the data names is one the game can reach, from the works' own first age
      expect(Number.isInteger(def.lastTier), def.id).toBe(true);
      expect(def.lastTier, def.id).toBeGreaterThanOrEqual(def.tier ?? 0);
      expect(def.lastTier, def.id).toBeLessThanOrEqual(LAST_AGE);
    }
  });

  // slow because it asks the whole grid of works, last ages, first ages, modes, ages and levels:
  // about a second alone
  it('answers every upgrade check as the oracle does, whatever the ages and the level', () => {
    const w = world(0);
    let n = 0;
    for (const id of ALL_IDS)
      for (const lastTier of LAST_TIERS)
        withLastTier(id, lastTier, () => {
          for (const first of FIRST_AGES)
            withTier(id, first, () => {
              const def = buildingDef(id);
              for (const free of [false, true]) {
                w.builder.free = free;
                for (let age = 0; age <= LAST_AGE; age++) {
                  w.economy.tier = age;
                  for (let level = 1; level <= MAX_LEVEL; level++) {
                    const b: Building = { id, x: 0, y: 0, acc: 0, level, active: false, rate: 0 };
                    const mode = free ? 'editor' : 'play';
                    const what = `${id}, last age ${showLast(lastTier)}, first age ${first}, ${mode}, age ${age}, level ${level}`;
                    const want = oracle.check(def, { level, age, free, working: false });
                    const got = w.builder.canUpgradeBuilding(b);
                    expect(got.ok, what).toBe(want.ok);
                    expect(got.reason, what).toBe(want.reason);
                    // the price is there exactly when a next level exists at all
                    expect(buildingUpgradeCost(b) === null, what).toBe(level >= oracle.top(def));
                    n++;
                  }
                }
              }
            });
        });
    // not an empty sweep: every works, last age, first age, mode, age and level was asked
    expect(n).toBe(
      ALL_IDS.length * LAST_TIERS.length * FIRST_AGES.length * 2 * (LAST_AGE + 1) * MAX_LEVEL,
    );
  }, 60_000);

  it('keeps the last age of a works the content editor left without a first age', () => {
    // no first age counts as the Steam age, so the kiln's last age (Electric) still ends it at 3
    withTier('kiln', null, () => {
      const def = buildingDef('kiln');
      expect(def.tier).toBeUndefined();
      expect(def.lastTier).toBe(2);
      const w = world(LAST_AGE);
      const kiln = works(w.builder, 'kiln', 10, 10);
      expect(worksUpgradeMax(kiln)).toBe(3);
      expect(upgradeToTop(w.builder, kiln)).toBe(2);
      expect(buildingLevel(kiln)).toBe(3);
      expect(buildingUpgradeCost(kiln)).toBeNull();
      expect(w.builder.canUpgradeBuilding(kiln)).toMatchObject({
        ok: false,
        reason: STR.station.maxed,
      });
      const e = world(0);
      e.builder.free = true;
      const editorKiln = works(e.builder, 'kiln', 10, 10);
      expect(upgradeToTop(e.builder, editorKiln)).toBe(2);
      expect(buildingLevel(editorKiln)).toBe(3);
    });
  });
});

/** One thing a save, the player, the clock or the editor does to a works. */
type Move =
  | { do: 'age'; to: number }
  | { do: 'upgrade' }
  | { do: 'finish' }
  | { do: 'reload' }
  | { do: 'editor'; on: boolean };

/** A works with a last age (or a malformed one), a saved level and a run of moves. */
interface Campaign {
  id: string;
  lastTier: unknown;
  /** its first age, null for none */
  tier: number | null;
  /** the level the save held it at, 1 to MAX_LEVEL */
  level: number;
  /** the age the game starts in */
  age: number;
  /** upgrades take game time (a work under way) instead of being instant */
  slow: boolean;
  /** the save brings an upgrade under way, to the level after the one it holds (if it has one) */
  carried: boolean;
  moves: Move[];
}

function genCampaign(rng: Rng): Campaign {
  const moves: Move[] = [];
  for (let i = rng.int(2, 30); i > 0; i--) {
    const r = rng.next();
    // an upgrade and then a save, so that the save is made while it runs
    const saved: Move[] = [{ do: 'upgrade' }, { do: 'reload' }];
    if (r < 0.25) moves.push({ do: 'upgrade' });
    else if (r < 0.4) moves.push(...saved);
    else if (r < 0.5) moves.push({ do: 'age', to: rng.int(0, LAST_AGE) });
    else if (r < 0.7) moves.push({ do: 'finish' });
    else if (r < 0.85) moves.push({ do: 'reload' });
    else moves.push({ do: 'editor', on: rng.chance(0.5) });
  }
  return {
    id: rng.pick(ALL_IDS),
    lastTier: rng.pick(LAST_TIERS),
    tier: rng.pick(FIRST_AGES),
    // mostly a works with levels to gain, now and then one saved above its top
    level: rng.chance(0.7) ? rng.int(1, 3) : rng.int(1, MAX_LEVEL),
    age: rng.int(0, LAST_AGE),
    slow: rng.chance(0.5),
    carried: rng.chance(0.25),
    moves,
  };
}

/** Simpler campaigns first: fewer moves, then the plainest works, last age, first age and level. */
function* shrinkCampaign(c: Campaign): Iterable<Campaign> {
  for (const moves of shrinkArray(c.moves)) yield { ...c, moves };
  if (c.lastTier !== undefined) yield { ...c, lastTier: undefined };
  if (c.tier !== null) yield { ...c, tier: null };
  if (c.slow) yield { ...c, slow: false };
  if (c.carried) yield { ...c, carried: false };
  for (const age of shrinkInt(c.age, 0)) yield { ...c, age };
  for (const level of shrinkInt(c.level, 1)) yield { ...c, level };
  if (c.id !== 'windmill') yield { ...c, id: 'windmill' };
}

const showCampaign = (c: Campaign) => JSON.stringify({ ...c, lastTier: showLast(c.lastTier) });

/** What a run of campaigns reached, so that the property is known not to hold only vacuously. */
interface Reach {
  cappedByLastTier: number;
  keptAboveTop: number;
  carriedPastTop: number;
  reloadedMidWork: number;
  finishedWork: number;
}

describe('a works through ages, saves and the editor', () => {
  /**
   * Plays the moves on a works and, after each, holds the game to the oracle: the level, the work
   * under way, the answer of the check, the refusal or acceptance of an upgrade (and what it pays),
   * and the report of every level that rose.
   */
  function play(c: Campaign, reach: Reach) {
    withLastTier(c.id, c.lastTier, () =>
      withTier(c.id, c.tier, () => {
        rules.upgradeTimeMul = c.slow ? 1 : 0;
        const w = world(c.age),
          def = buildingDef(c.id),
          top = oracle.top(def),
          heldMax = def.bridge ? BRIDGE_MAX_LEVEL : MAX_LEVEL,
          key = 10 * w.map.w + 10,
          purse = () => ['wood', 'stone', 'iron', 'goods'].map((k) => w.stock.get(k)),
          reported: number[] = [];
        w.builder.onUpgraded = (e) => reported.push(e.level);
        const put = (json: Parameters<typeof buildingFromJSON>[0]) => {
          const b = buildingFromJSON(json);
          w.builder.buildings.set(key, b);
          return b;
        };

        // the save brings the level it holds, whatever the top is; a bridge is held to its four.
        // An upgrade it had paid for is kept when it leads to the next level, which may lie past
        // the top: the save was made before the top was set
        if (def.bridge) works(w.builder, c.id, 10, 10);
        let level = Math.min(heldMax, c.level);
        const carried = c.carried && level + 1 <= heldMax;
        let work: number | null = carried ? level + 1 : null,
          age = c.age,
          free = false;
        let b = put([
          10,
          10,
          c.id,
          0,
          c.level,
          carried ? { to: level + 1, left: 100, total: 200 } : null,
        ]);
        // it never stands higher than it was saved at, that upgrade included, or than its top
        const ceiling = Math.max(level + (carried ? 1 : 0), top);
        if (carried && level + 1 > top) reach.carriedPastTop++;

        const settle = (at: string) => {
          expect(buildingLevel(b), `${at}: level`).toBe(level);
          expect(b.work?.to ?? null, `${at}: work under way`).toBe(work);
          expect(Number.isInteger(level) && level >= 1 && level <= heldMax, `${at}: ${level}`).toBe(
            true,
          );
          expect(level, `${at}: above the top`).toBeLessThanOrEqual(ceiling);
          if (!def.bridge) expect(Number.isFinite(buildingRate(b)), `${at}: rate`).toBe(true);
          const want = oracle.check(def, { level, age, free, working: work !== null });
          const got = w.builder.canUpgradeBuilding(b);
          expect(got.ok, `${at}: can upgrade`).toBe(want.ok);
          expect(got.reason, `${at}: reason`).toBe(want.reason);
          if (level > top) reach.keptAboveTop++;
        };
        settle('saved');

        c.moves.forEach((m, i) => {
          const at = `move ${i + 1} ${JSON.stringify(m)}`;
          switch (m.do) {
            case 'age':
              w.economy.setAge(m.to);
              age = Math.max(age, m.to);
              break;
            case 'editor':
              w.builder.free = m.on;
              free = m.on;
              break;
            case 'upgrade': {
              const want = oracle.check(def, { level, age, free, working: work !== null });
              const before = purse(),
                told = reported.length;
              const done = w.builder.upgradeBuilding(b);
              expect(done, `${at}: accepted`).toBe(want.ok);
              if (!done) {
                expect(purse(), `${at}: paid for a refusal`).toEqual(before);
                expect(reported.length, `${at}: reported a refusal`).toBe(told);
                const ageOpens = free || level + 1 <= oracle.levelIn(def.tier ?? 0, age);
                if (work === null && level >= top && top < heldMax && ageOpens)
                  reach.cappedByLastTier++;
              } else {
                // the editor charges nothing; play pays when the upgrade starts
                if (free) expect(purse(), `${at}: the editor paid`).toEqual(before);
                else expect(purse(), `${at}: paid nothing`).not.toEqual(before);
                if (free || !c.slow) {
                  level++;
                  expect(reported, `${at}: reports`).toEqual([...reported.slice(0, told), level]);
                } else {
                  work = level + 1;
                  expect(reported.length, `${at}: reported a rise before it ended`).toBe(told);
                }
              }
              break;
            }
            case 'finish': {
              const told = reported.length;
              w.builder.tickWorks(1e9);
              if (work === null) expect(reported.length, `${at}: nothing to finish`).toBe(told);
              else {
                level = work;
                work = null;
                reach.finishedWork++;
                expect(reported, `${at}: reports`).toEqual([...reported.slice(0, told), level]);
              }
              break;
            }
            case 'reload': {
              // saved and loaded: the level and the paid upgrade come back exactly as they were
              const was = { level: buildingLevel(b), work: b.work ? { ...b.work } : undefined };
              b = put(JSON.parse(JSON.stringify(buildingToJSON(b))));
              expect({ level: buildingLevel(b), work: b.work }, `${at}: reloaded`).toEqual(was);
              if (work !== null) reach.reloadedMidWork++;
              break;
            }
          }
          settle(at);
        });
      }),
    );
  }

  // slow because 300 seeded campaigns of upgrades, saves and reloads are each played against the
  // oracle: half a second alone
  it('follows the oracle for any last age, first age, saved level and run of moves', () => {
    const reach: Reach = {
      cappedByLastTier: 0,
      keptAboveTop: 0,
      carriedPastTop: 0,
      reloadedMidWork: 0,
      finishedWork: 0,
    };
    forAll(genCampaign, (c) => play(c, reach), {
      seeds: Array.from({ length: 300 }, (_, i) => i + 1),
      shrink: shrinkCampaign,
      format: showCampaign,
    });
    // the seeds reach what the property is about: a last age that stops an upgrade the age would
    // allow, a level kept above the top, a save made while an upgrade runs, and one that finishes
    expect(reach.cappedByLastTier).toBeGreaterThanOrEqual(200);
    expect(reach.keptAboveTop).toBeGreaterThanOrEqual(600);
    expect(reach.carriedPastTop).toBeGreaterThanOrEqual(10);
    expect(reach.reloadedMidWork).toBeGreaterThanOrEqual(100);
    expect(reach.finishedWork).toBeGreaterThanOrEqual(50);
  }, 30_000);
});
