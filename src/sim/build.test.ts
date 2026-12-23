import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setGameMode, offeredInMode } from './gameMode';
import { stationDef } from './stations';
import { simWorld, line, station } from '../testing/simWorld';
import { rules, DEFAULT_RULES, daySeconds } from './rules';
import type { Station } from './stations';
import { STR } from '../strings';
import { cargoWord } from './cargo';
import { townWith, warehouseWith } from '../testing/storeFixtures';
import { landmarkDef } from '../data/content';
import { footprintOf } from '../world/track';
import { LandmarkRegistry } from './landmarks';
import type { Builder, PlacementCheck } from './build';

beforeEach(() => Object.assign(rules, DEFAULT_RULES));

/** A flat world with a long line on row 30, every chunk owned so the builder may pay anywhere. */
function world() {
  const w = simWorld({ terrain: 'grass', size: 96 });
  w.regions.unlocked.fill(true);
  line(w, 2, 30, 90);
  return w;
}

/** The store of a depot the builder placed. */
function storeOf(w: ReturnType<typeof world>, depot: Station) {
  return w.stores.byKey(`st:${depot.id}`)!;
}

describe('paying from stores', () => {
  it('a station pays from the nearest store that holds its cost', () => {
    const w = world();
    // the farm goes at (40, 29): depot A is 5 tiles off, depot B 12
    const a = storeOf(w, station(w, 'depot', 40, 24));
    const b = storeOf(w, station(w, 'depot', 52, 24));
    a.add('wood', 10);
    a.add('stone', 100);
    b.add('wood', 100);
    b.add('stone', 100);
    const check = w.builder.checkStation(40, 29, 'farm');
    expect(check).toMatchObject({ ok: true, cost: { wood: 30, stone: 10 }, payer: b.key });
    expect(w.builder.payerAt(check.cost, 40, 29)!.key).toBe(b.key);
    expect(w.builder.placeStation(40, 29, 'farm')).not.toBeNull();
    expect([b.get('wood'), b.get('stone')]).toEqual([70, 90]);
    expect([a.get('wood'), a.get('stone')]).toEqual([10, 100]);
  });

  it('nothing in reach: refused with the reach in the reason', () => {
    const w = world();
    const far = storeOf(w, station(w, 'depot', 70, 24));
    far.add('wood', 1000);
    far.add('stone', 1000);
    const check = w.builder.checkStation(40, 29, 'farm');
    expect(check.ok).toBe(false);
    expect(check.reason).toBe(STR.build.noStoreInReach(24, '30 wood, 10 stone'));
    expect(w.builder.placeStation(40, 29, 'farm')).toBeNull();
    expect(far.get('wood')).toBe(1000);
  });

  it('two stores together are not enough', () => {
    const w = world();
    const a = storeOf(w, station(w, 'depot', 40, 24));
    const b = storeOf(w, station(w, 'depot', 52, 24));
    for (const s of [a, b]) {
      s.add('wood', 20);
      s.add('stone', 100);
    }
    const check = w.builder.checkStation(40, 29, 'farm');
    expect(check.ok).toBe(false);
    // the shortfall named is the nearest store's, not the two summed
    expect(check.reason).toBe(STR.build.noStoreInReach(24, '10 wood'));
    expect(w.builder.placeStation(40, 29, 'farm')).toBeNull();
    expect([a.get('wood'), b.get('wood')]).toEqual([20, 20]);
  });

  it('a removed station refunds to the nearest store', () => {
    const w = world();
    const a = storeOf(w, station(w, 'depot', 40, 24));
    const b = storeOf(w, station(w, 'depot', 52, 24));
    a.add('wood', 30);
    a.add('stone', 10);
    const farm = w.builder.placeStation(40, 29, 'farm')!;
    expect([a.get('wood'), a.get('stone')]).toEqual([0, 0]);
    expect(w.builder.removeStation(farm)).toBe(true);
    // half the list price comes back, to A and not to B
    expect([a.get('wood'), a.get('stone')]).toEqual([15, 5]);
    expect([b.get('wood'), b.get('stone')]).toEqual([0, 0]);
  });

  it('free mode pays nothing', () => {
    const w = world();
    const a = storeOf(w, station(w, 'depot', 40, 24));
    a.add('wood', 30);
    a.add('stone', 10);
    w.builder.free = true;
    const farm = w.builder.placeStation(40, 29, 'farm')!;
    expect(farm).not.toBeNull();
    expect([a.get('wood'), a.get('stone')]).toEqual([30, 10]);
    // nor does it need a store in reach
    expect(w.builder.placeStation(80, 29, 'farm')).not.toBeNull();
    w.builder.removeStation(farm);
    expect([a.get('wood'), a.get('stone')]).toEqual([30, 10]);
  });
});

// On Normal and Easy building pays from the global stock, in any place, and refunds go back to it.
describe('paying from the global stock', () => {
  /** A flat Normal world, every chunk owned, with the depot that gives the stock its room. */
  function normal() {
    const w = simWorld({ terrain: 'grass', size: 96, mode: 'normal' });
    w.regions.unlocked.fill(true);
    line(w, 2, 30, 90);
    station(w, 'depot', 6, 24);
    return w;
  }
  const FAR = { x: 80, y: 29 };

  it('builds anywhere from the stock, however far the nearest store', () => {
    const w = normal();
    warehouseWith(w, {}, { x: 10, y: 29 });
    expect(w.stores.nearest(FAR.x, FAR.y), 'premise: no store in reach').toEqual([]);
    w.stores.global.amounts.set('wood', 999);
    w.stores.global.amounts.set('stone', 999);
    const far = w.builder.placeStation(FAR.x, FAR.y, 'warehouse');
    expect(far).not.toBeNull();
    expect(w.stores.global.get('wood')).toBeLessThan(999);
    expect(w.stores.global.get('stone')).toBeLessThan(999);
  });

  it('names the stock as the payer, and the build card with it', () => {
    const w = normal();
    w.stores.global.amounts.set('wood', 999);
    w.stores.global.amounts.set('stone', 999);
    const c = w.builder.checkStation(FAR.x, FAR.y, 'warehouse');
    expect(c.ok).toBe(true);
    expect(c.payer).toBe(w.stores.global.key);
    expect(w.builder.payerAt(c.cost, FAR.x, FAR.y)).toBe(w.stores.global);
  });

  it('names what the stock lacks, and takes nothing from a warehouse', () => {
    const w = normal();
    const warehouse = warehouseWith(w, { wood: 999, stone: 999 }, { x: 10, y: 29 });
    const c = w.builder.affordable({ wood: 10 }, 5, 5);
    expect(c.ok).toBe(false);
    expect(c.reason).toBe(STR.build.noStock(`10 ${cargoWord('wood')}`));
    expect(w.builder.placeStation(12, 29, 'warehouse')).toBeNull();
    expect([warehouse.get('wood'), warehouse.get('stone')]).toEqual([999, 999]);
  });

  it('does not add a store to the stock: what it lacks is its own shortfall', () => {
    const w = normal();
    w.stores.global.amounts.set('wood', 4);
    const c = w.builder.affordable({ wood: 10 }, FAR.x, FAR.y);
    expect(c.reason).toBe(STR.build.noStock(`6 ${cargoWord('wood')}`));
  });

  it('gives a refund back to the stock', () => {
    const w = normal();
    w.stores.global.amounts.set('wood', 999);
    w.stores.global.amounts.set('stone', 999);
    const s = w.builder.placeStation(FAR.x, FAR.y, 'warehouse')!;
    const left = w.stores.global.get('wood');
    const warehouse = w.stores.byKey(`st:${s.id}`)!;
    w.builder.removeStation(s);
    expect(w.stores.global.get('wood')).toBeGreaterThan(left);
    expect(warehouse.get('wood'), 'the warehouse is gone, nothing went to it').toBe(0);
  });

  it('refunds to the stock, not to the town store that supplies the tile', () => {
    const w = normal();
    const town = townWith(w, {}, { x: 30, y: 29 });
    w.stores.global.amounts.set('wood', 999);
    w.stores.global.amounts.set('stone', 999);
    const s = w.builder.placeStation(36, 29, 'warehouse')!;
    const left = w.stores.global.get('wood');
    w.builder.removeStation(s);
    expect(w.stores.global.get('wood')).toBeGreaterThan(left);
    expect(town.get('wood')).toBe(0);
  });

  it('still pays from the nearest store on Hard', () => {
    const w = simWorld({ terrain: 'grass', size: 96 });
    w.regions.unlocked.fill(true);
    expect(w.builder.affordable({ wood: 10 }, FAR.x, FAR.y).reason).toBe(
      STR.build.noStoreInReach(24, `10 ${cargoWord('wood')}`),
    );
  });
});

describe('on Easy', () => {
  afterEach(() => setGameMode('hard'));

  it('offers no warehouse, and refuses to place one', () => {
    const w = simWorld({ terrain: 'grass', size: 96, mode: 'easy' });
    w.regions.unlocked.fill(true);
    line(w, 2, 30, 90);
    const def = stationDef('warehouse');
    const town = stationDef('town');
    expect(offeredInMode(def)).toBe(false);
    expect(offeredInMode(town)).toBe(true);
    expect(w.builder.checkStation(40, 29, 'warehouse').reason).toBe(STR.build.supplyLocked);
    expect(w.builder.placeStation(40, 29, 'warehouse')).toBeNull();
    expect(w.builder.checkStation(40, 29, 'farm').reason).not.toBe(STR.build.supplyLocked);
  });

  it('offers the warehouse on Normal and Hard', () => {
    for (const m of ['normal', 'hard'] as const) {
      setGameMode(m);
      expect(offeredInMode(stationDef('warehouse'))).toBe(true);
    }
  });
});

describe('construction sites (Hard)', () => {
  /** A site world: a depot on row 24 holding `amounts`, the line on row 30 under the farm at 40. */
  function siteWorld(amounts: Record<string, number> = { wood: 999, stone: 999, iron: 999 }) {
    const w = simWorld({ terrain: 'grass', size: 96, sites: true });
    w.regions.unlocked.fill(true);
    w.economy.tier = 5;
    line(w, 2, 30, 90);
    const store = storeOf(w, station(w, 'depot', 40, 24));
    for (const [id, n] of Object.entries(amounts)) store.amounts.set(id, n);
    return { w, store };
  }
  /** Advance the works by `days` game days, in tenths of a day. */
  function tickDays(w: ReturnType<typeof world>, days: number) {
    const step = daySeconds() / 10;
    for (let i = 0; i < days * 10; i++) {
      w.builder.tickWorks(step);
      w.houses.tickWorks(step);
    }
  }

  it('places a station as a site, at no cost, even with nothing in reach', () => {
    const { w } = siteWorld({});
    const s = w.builder.placeStation(80, 29, 'farm')!;
    expect(s).not.toBeNull();
    expect(s.closed).toBe(true);
    expect(s.work?.site?.need).toEqual({ wood: 30, stone: 10 });
    expect(w.builder.checkStation(80, 29, 'farm', 0).site).toBeUndefined();
  });

  it('finishes when the stores in reach have delivered it all, and keeps its level', () => {
    const { w, store } = siteWorld();
    const s = w.builder.placeStation(40, 29, 'farm')!;
    tickDays(w, 0.5);
    expect(s.closed).toBe(true);
    tickDays(w, 2);
    expect(s.closed).toBe(false);
    expect(s.level).toBe(1);
    expect([store.get('wood'), store.get('stone')]).toEqual([969, 989]);
  });

  it('carries on when a train fills a store in reach', () => {
    const { w, store } = siteWorld({});
    const s = w.builder.placeStation(40, 29, 'farm')!;
    tickDays(w, 2);
    expect(s.closed).toBe(true);
    store.add('wood', 999);
    store.add('stone', 999);
    tickDays(w, 3);
    expect(s.closed).toBe(false);
  });

  it('gives back all that was delivered when a site is removed, with no refund rate', () => {
    const { w, store } = siteWorld();
    const s = w.builder.placeStation(40, 29, 'farm')!;
    tickDays(w, 0.5);
    const got = Object.values(s.work!.site!.got).reduce((a, b) => a + b, 0);
    expect(got).toBeGreaterThan(0);
    expect(w.builder.removeStation(s)).toBe(true);
    expect(store.get('wood')).toBeCloseTo(999, 6);
    expect(store.get('stone')).toBeCloseTo(999, 6);
  });

  it('sites an upgrade, a works and a house the same way', () => {
    const { w } = siteWorld();
    const s = w.builder.placeStation(40, 29, 'farm')!;
    tickDays(w, 3);
    expect(s.closed).toBe(false);
    expect(w.builder.canUpgrade(s).site).toBe(true);
    expect(w.builder.upgradeStation(s)).toBe(true);
    expect(s.work?.site).toBeDefined();
    expect(s.work?.to).toBe(2);
    tickDays(w, 5);
    expect(s.level).toBe(2);
    expect(s.work).toBeNull();

    const b = w.builder.placeBuilding(35, 40, 'windmill', 1)!;
    expect(b.work?.site).toBeDefined();
    tickDays(w, 10);
    expect(b.work).toBeUndefined();
    expect(b.level ?? 1).toBe(1);

    const d = w.builder.placeDecor(45, 40, 'townhouse', 0)!;
    const h = w.houses.at(d.x, d.y)!;
    expect(h.work?.site).toBeDefined();
    // its own construction waits for the site
    tickDays(w, 0.1);
    w.houses.tick(daySeconds(), 0);
    expect(h.progress).toBe(0);
    tickDays(w, 10);
    expect(h.work).toBeUndefined();
    expect(h.level).toBe(1);
    w.houses.tick(daySeconds(), 0);
    expect(h.progress).toBeGreaterThan(0);
  });

  it('pays for track, a road and a bridge platform at once from a store in reach', () => {
    const { w, store } = siteWorld();
    expect(w.builder.placeTrack(40, 34, { kind: 'straight', cls: 'branch' }, 1)).toBe(true);
    expect(store.get('wood')).toBeLessThan(999);
  });

  it('never sites the free path: the editor and the start depot', () => {
    const { w } = siteWorld({});
    expect(w.builder.depots()[0].closed).toBe(false);
    w.builder.free = true;
    expect(w.builder.checkStation(80, 29, 'farm').site).toBeUndefined();
    expect(w.builder.placeStation(80, 29, 'farm')!.closed).toBe(false);
  });

  it('is off unless set: the check pays at once', () => {
    const w = simWorld({ terrain: 'grass', size: 96 });
    w.regions.unlocked.fill(true);
    line(w, 2, 30, 90);
    expect(w.builder.sitesOn).toBe(false);
    expect(w.builder.checkStation(40, 29, 'farm').ok).toBe(false);
  });
});

describe('landmark tiles block building', () => {
  const item = { kind: 'straight', cls: 'branch', cls2: 'branch' } as const;
  /** One landmark in the registry the builder asks, its footprint reaching down to row 29. */
  function withLandmark(def: string) {
    const w = world();
    w.builder.free = true;
    const reg = new LandmarkRegistry({
      clock: w.clock,
      economy: w.economy,
      stores: w.stores,
      windLevel: () => 'calm',
    });
    const d = landmarkDef(def)!;
    const x = 40;
    const y = 30 - d.d;
    reg.addPlacements([{ id: def, x, y, cx: 1, cy: 1 }]);
    w.builder.landmarks = reg;
    const inside = [];
    for (let i = 0; i < d.w; i++) for (let j = 0; j < d.d; j++) inside.push({ x: x + i, y: y + j });
    return { w, inside, outside: { x: x + d.w + 1, y: 29 } };
  }
  /** Every tool, as a check of its own on one tile. */
  const tools: Record<string, (b: Builder, x: number, y: number) => PlacementCheck> = {
    track: (b, x, y) => b.checkTrack(x, y, item, 0),
    line: (b, x, y) => {
      const c = b.checkLine([{ kind: 'track', x, y, item, rot: 0 }]);
      return { ok: c.ok, cost: c.cost, reason: c.reason };
    },
    station: (b, x, y) => b.checkStation(x, y, 'farm'),
    building: (b, x, y) => b.checkBuilding(x, y, 'windmill'),
    decor: (b, x, y) => b.checkDecor(x, y, 'townhouse'),
    road: (b, x, y) => b.checkRoad(x, y),
  };

  for (const def of ['bellkeepers_refuge', 'house_between_seasons']) {
    for (const [name, check] of Object.entries(tools)) {
      it(`${name} is refused on every tile of ${def}, allowed one tile outside`, () => {
        const { w, inside, outside } = withLandmark(def);
        for (const t of inside) {
          const c = check(w.builder, t.x, t.y);
          expect(c.ok, `${t.x},${t.y}`).toBe(false);
          expect(c.reason).toBe(STR.build.landmark);
        }
        expect(check(w.builder, outside.x, outside.y)).toMatchObject({ ok: true });
      });
    }
  }

  it('placing refuses too, and a stroke of road leaves the landmark tiles out', () => {
    const { w, inside, outside } = withLandmark('house_between_seasons');
    const t = inside[0];
    expect(w.builder.placeTrack(t.x, t.y, item, 0)).toBe(false);
    expect(w.builder.placeStation(t.x, t.y, 'farm')).toBeNull();
    expect(w.builder.placeBuilding(t.x, t.y, 'windmill')).toBeNull();
    expect(w.builder.placeDecor(t.x, t.y, 'townhouse', 0)).toBeNull();
    const laid = w.builder.placeRoads([t, outside], t);
    expect(laid).toEqual([outside]);
  });

  it('a clear member of a curve may not cover a landmark tile either', () => {
    const { w, inside } = withLandmark('house_between_seasons');
    const curve = { kind: 'curve', cls: 'branch', cls2: 'branch' } as const;
    // anchored just outside, its footprint reaches in
    for (let rot = 0; rot < 4; rot++)
      for (let dx = -3; dx <= 0; dx++)
        for (let dy = -3; dy <= 0; dy++) {
          const c = w.builder.checkTrack(inside[0].x + dx, inside[0].y + dy, curve, rot);
          const covers = footprintOf(
            inside[0].x + dx,
            inside[0].y + dy,
            'curve',
            rot,
            'branch',
          ).some((f) => w.builder.landmarks!.occupies(f.x, f.y));
          if (covers) expect(c.ok).toBe(false);
        }
  });
});

describe('the opening harvest', () => {
  it('fills only the first station of a kind that harvests, and is off unless a game sets it', () => {
    const w = simWorld({ terrain: 'grass', size: 48 });
    w.builder.free = true;
    expect(w.builder.placeStation(6, 6, 'farm')!.totalStored()).toBe(0);
    w.builder.removeStation(w.builder.stations[0]);
    w.builder.openingHarvest = 10;
    expect(w.builder.placeStation(6, 6, 'farm')!.stored('wheat')).toBe(10);
    expect(w.builder.placeStation(12, 6, 'farm')!.totalStored()).toBe(0);
    expect(w.builder.placeStation(18, 6, 'station')!.totalStored()).toBe(0);
  });
});
