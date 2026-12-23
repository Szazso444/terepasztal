// What the cards about the land, the works and the town change (src/sim/researchEffects.ts): each
// rule read without its card and with it.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Rng } from '../engine/rng';
import { forAll } from '../testing/property';
import { line, simWorld, station, type SimWorld } from '../testing/simWorld';
import { BRIDGE_SLOW_SHARE, bridgeCapacity, slowsOnBridge } from './bridges';
import { tickBuildings } from './buildings';
import { Commands } from './commands';
import { HOUSE_ID } from './houses';
import { Research } from './research';
import { isMarketDay, setResearchEffects } from './researchEffects';
import { DEFAULT_RULES, daySeconds, rules } from './rules';
import { SimStep } from './step';
import { startSite, startWork } from './upgrade';
import { Weather, productionMul, setSeasonOffset } from './weather';
import { pieceCost, TRACK_ITEMS, type TrackItem } from '../world/track';
import { Terrain } from '../world/tiles';

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setResearchEffects();
});
afterEach(() => {
  setResearchEffects();
  setSeasonOffset(0);
  Object.assign(rules, DEFAULT_RULES);
});

const STRAIGHT: TrackItem = { kind: 'straight', cls: 'branch' };
const NARROW: TrackItem = { kind: 'straight', cls: 'narrow' };
const EW = 1;
const GOODS = ['wood', 'stone', 'iron'] as const;

/** Flat grass, all owned, deep in the ages, with a depot full of goods. */
function world() {
  const w = simWorld({ terrain: 'grass', size: 64 });
  for (let i = 0; i < w.regions.unlocked.length; i++) w.regions.own(i);
  w.economy.tier = 5;
  const depot = station(w, 'depot', 30, 10);
  const stock = w.stores.byKey(`st:${depot.id}`)!;
  for (const id of GOODS) stock.amounts.set(id, 2000);
  return { ...w, depot, stock };
}
const held = (w: ReturnType<typeof world>) => GOODS.map((id) => w.stock.get(id));

describe('Crushed Ballast', () => {
  it('rain and fog slow no train', () => {
    const weather = new Weather(new Rng(1));
    weather.visible = 1;
    for (const kind of ['rain', 'fog'] as const) {
      weather.kind = kind;
      setResearchEffects();
      expect(weather.speedFactor()).toBeLessThan(1);
      setResearchEffects(['ballast']);
      expect(weather.speedFactor()).toBe(1);
    }
  });
});

describe('Salvaged Rail', () => {
  it('a removed piece and a replaced piece give back all of their list price', () => {
    for (const card of [false, true]) {
      setResearchEffects(card ? ['salvaged_rail'] : []);
      const w = world();
      w.builder.placeTrack(20, 20, { kind: 'curve', cls: 'branch' }, 0);
      const curve = pieceCost('curve', 'branch');
      const back = GOODS.map((id) => (card ? curve[id] : Math.floor(curve[id] * 0.5)));
      expect(w.builder.refundFor(w.track.get(20, 20)!)).toEqual(
        card ? curve : { wood: 1, stone: 2, iron: 1 },
      );
      let was = held(w);
      w.builder.removeTrack(20, 20);
      expect(held(w)).toEqual(was.map((n, i) => n + back[i]));

      w.builder.placeTrack(24, 20, STRAIGHT, EW);
      was = held(w);
      const old = pieceCost('straight', 'branch');
      const now = pieceCost('straight', 'main');
      w.builder.placeTrack(24, 20, { kind: 'straight', cls: 'main' }, EW);
      expect(held(w)).toEqual(
        was.map((n, i) => n - now[GOODS[i]] + Math.floor(old[GOODS[i]] * (card ? 1 : 0.5))),
      );
    }
  });

  it('gives back only what is not worn off, and never less than without the card', () => {
    setResearchEffects(['salvaged_rail']);
    const w = world();
    w.builder.placeTrack(20, 20, { kind: 'curve', cls: 'main' }, 0);
    const list = pieceCost('curve', 'main');
    for (const health of [1, 0.8, 0.5, 0.1]) {
      w.track.get(20, 20)!.wear.health = health;
      const back = w.builder.refundFor(w.track.get(20, 20)!);
      for (const id of GOODS)
        expect(back[id] ?? 0).toBe(Math.floor((list[id] ?? 0) * Math.max(0.5, health)));
    }
  });

  it('gives back no more than was paid under a low build cost', () => {
    setResearchEffects(['salvaged_rail']);
    rules.buildCostMul = 0.5;
    const w = world();
    const was = held(w);
    w.builder.placeTrack(20, 20, STRAIGHT, EW);
    w.builder.removeTrack(20, 20);
    held(w).forEach((n, i) => expect(n).toBeLessThanOrEqual(was[i]));
  });

  it('building, removing, replacing, undoing and redoing never make a profit', () => {
    const items = TRACK_ITEMS.filter(
      (i) =>
        ['straight', 'curve', 'switch', 'crossing'].includes(i.kind) &&
        ['narrow', 'branch', 'main', 'trunk'].includes(i.cls),
    );
    const OPS = ['place', 'place', 'place', 'remove', 'up', 'down', 'undo', 'redo'] as const;
    const gen = (rng: Rng) => ({
      buildCostMul: [0.5, 1, 1.35][rng.int(0, 2)],
      repeatCostStep: rng.int(0, 1) * 0.5,
      steps: Array.from({ length: 60 }, () => ({
        op: OPS[rng.int(0, OPS.length - 1)],
        item: rng.int(0, items.length - 1),
        x: rng.int(20, 25),
        y: rng.int(20, 23),
        rot: rng.int(0, 7),
      })),
    });
    let removed = 0;
    forAll(
      gen,
      (c) => {
        Object.assign(rules, DEFAULT_RULES, {
          buildCostMul: c.buildCostMul,
          repeatCostStep: c.repeatCostStep,
        });
        setResearchEffects(['salvaged_rail']);
        const w = world();
        const commands = new Commands(w);
        const start = held(w);
        // the goods held and the list price, as paid at least, of the track that stands
        const worth = () => {
          const total = held(w);
          for (const { piece } of w.track.anchors()) {
            const list = pieceCost(piece.kind, piece.cls, piece.cls2);
            GOODS.forEach((id, i) => {
              total[i] += Math.floor((list[id] ?? 0) * Math.min(1, c.buildCostMul));
            });
          }
          return total;
        };
        for (const s of c.steps) {
          const tile = [{ x: s.x, y: s.y }];
          if (s.op === 'undo') commands.history.undo();
          else if (s.op === 'redo') commands.history.redo();
          else
            commands.act(() => {
              if (s.op === 'place') w.builder.placeTrack(s.x, s.y, items[s.item], s.rot);
              else if (s.op === 'remove') removed += +w.builder.removeTrack(s.x, s.y);
              else w.builder.reclassTrack(tile, s.op === 'up' ? 'up' : 'down');
            });
          worth().forEach((n, i) => expect(n).toBeLessThanOrEqual(start[i]));
        }
      },
      { seeds: Array.from({ length: 40 }, (_, i) => i + 1) },
    );
    expect(removed).toBeGreaterThan(50);
  });
});

describe('Forest Trail', () => {
  it('Narrow Gauge pays on forest, hill, rock and mountain what it pays on grass', () => {
    const w = world();
    const price = (item: TrackItem, t: Terrain) => {
      w.map.terrain[20 * w.map.w + 20] = t;
      return w.builder.terrainMul(20, 20, item);
    };
    const grass = price(NARROW, Terrain.Grass);
    for (const t of [Terrain.Forest, Terrain.Hill, Terrain.Rock, Terrain.Mountain]) {
      setResearchEffects();
      const without = price(NARROW, t);
      expect(without).toBeGreaterThan(grass);
      setResearchEffects(['forest_trail']);
      expect(price(NARROW, t)).toBe(grass);
      expect(price(STRAIGHT, t)).toBe(without);
    }
    // sand is no part of the card
    expect(price(NARROW, Terrain.Sand)).toBeGreaterThan(grass);
    // and the price of a piece follows
    w.map.terrain[20 * w.map.w + 20] = Terrain.Forest;
    const trail = w.builder.checkTrack(20, 20, NARROW, EW).cost;
    w.map.terrain[20 * w.map.w + 20] = Terrain.Grass;
    expect(w.builder.checkTrack(20, 20, NARROW, EW).cost).toEqual(trail);
  });
});

describe('Winter Crops', () => {
  it('harvesters make in winter what they make in spring', () => {
    for (const id of ['farm', 'lumber', 'quarry']) {
      setResearchEffects();
      expect(productionMul(id, 'winter')).toBeLessThan(productionMul(id, 'spring'));
      setResearchEffects(['winter_crops']);
      expect(productionMul(id, 'winter')).toBe(productionMul(id, 'spring'));
    }
    expect(productionMul('farm', 'autumn')).toBe(1.35);
  });
});

/** One town of houses at level 1 in a long season, its store full. */
function town(season: number) {
  rules.seasonDays = 1000;
  rules.upgradeTimeMul = 0;
  setSeasonOffset(season);
  const w = simWorld({ terrain: 'grass', size: 64, seed: 7, supply: 'full' });
  line(w, 2, 31, 60);
  const hall = station(w, 'town', 30, 30);
  station(w, 'warehouse', 34, 30);
  w.builder.free = true;
  for (let i = 0; i < 3; i++) w.builder.placeDecor(26, 24 + 2 * i, HOUSE_ID, 0);
  w.builder.free = false;
  w.houses.finishAll();
  const houses = [...w.houses.houses.values()];
  for (const h of houses) h.residents = w.houses.capacity(h);
  w.towns.refresh();
  w.stores.refresh();
  const store = w.stores.byKey(`town:${w.towns.byStation(hall.id)!.id}`)!;
  for (const id of ['food', 'coal']) store.amounts.set(id, 200);
  return { w, houses };
}
const heating = (w: SimWorld, houses: ReturnType<typeof town>['houses']) =>
  w.houses.needs.townUse(houses).coal;
/** What an hour of the needs adds to what the residents owe on day `day`. */
function owed(day: number) {
  const { w } = town(2);
  w.houses.needs.dayOf = () => day;
  w.houses.needs.tick(daySeconds() / 24, w.clock.time, w.economy);
  return w.houses.needs.toJSON()!.owed;
}

describe('Tiled Stove', () => {
  it('winter heating asks no more than autumn', () => {
    const autumn = town(2);
    const fall = heating(autumn.w, autumn.houses);
    setResearchEffects(['tiled_stove']);
    expect(heating(autumn.w, autumn.houses)).toBe(fall);
    setResearchEffects();
    const winter = town(3);
    expect(heating(winter.w, winter.houses)).toBeCloseTo(fall * 1.5, 9);
    setResearchEffects(['tiled_stove']);
    expect(heating(winter.w, winter.houses)).toBe(fall);
    expect(winter.w.houses.needs.townNeeds(winter.w.towns.towns[0])[1].perWeek).toBe(fall);
  });
});

describe('Market Day', () => {
  it('is one day in seven, and no day without the card', () => {
    expect(isMarketDay(6)).toBe(false);
    setResearchEffects(['market_day']);
    const days = Array.from({ length: 21 }, (_, i) => i + 1).filter(isMarketDay);
    expect(days).toEqual([6, 13, 20]);
  });

  it('residents pay half as much again for what they use on it', () => {
    const plain = owed(6);
    expect(plain).toBeGreaterThan(0);
    setResearchEffects(['market_day']);
    expect(owed(5)).toBeCloseTo(plain, 9);
    expect(owed(6)).toBeCloseTo(plain * 1.5, 9);
    expect(owed(7)).toBeCloseTo(plain, 9);
  });

  it('the market pays a quarter more on the day, and a weekly deal one day of it', () => {
    const w = world();
    const step = new SimStep(w);
    w.clock.time = 5 * daySeconds() + 1;
    step.run(0.05, { mode: 'play', weather: false });
    const { sell, buy } = w.trade.spotQuote('wood');
    const deal = w.trade.sellPrice('wood');
    setResearchEffects(['market_day']);
    expect(w.trade.spotQuote('wood').sell).toBeCloseTo(sell * 1.25, 2);
    expect(w.trade.spotQuote('wood').buy).toBe(buy);
    expect(w.trade.sellPrice('wood')).toBeCloseTo(deal * (1 + 0.25 / 7), 9);
    w.clock.time += daySeconds();
    step.run(0.05, { mode: 'play', weather: false });
    expect(w.trade.spotQuote('wood').sell).toBe(sell);
  });
});

describe('the town repeatable', () => {
  it('raises what residents pay for their needs', () => {
    const plain = owed(1);
    setResearchEffects([], { track: 0, machine: 0, town: 3 });
    expect(owed(1)).toBeCloseTo(plain * 1.06, 9);
  });
});

describe('Braced Bridges', () => {
  it('a standing bridge carries half as much again once refreshed, and slows nothing', () => {
    const w = world();
    w.builder.free = true;
    const deck = w.builder.placeBuilding(20, 20, 'bridge_wood')!;
    w.builder.placeTrack(20, 20, STRAIGHT, EW);
    const base = bridgeCapacity(deck)!;
    const heavy = base * BRIDGE_SLOW_SHARE + 1;
    expect(slowsOnBridge(heavy, base)).toBe(true);
    const version = w.track.version;
    setResearchEffects(['braced_bridges']);
    w.builder.refreshResearch();
    expect(w.track.get(20, 20)!.bridgeCapacity).toBe(base * 1.5);
    expect(w.track.version).toBeGreaterThan(version);
    expect(slowsOnBridge(base * 1.5, base * 1.5)).toBe(false);
    // and a load of a game without the card takes it back
    setResearchEffects();
    w.builder.refreshResearch();
    expect(w.track.get(20, 20)!.bridgeCapacity).toBe(base);
  });
});

describe('Treated Sleepers', () => {
  it('a day takes nothing from track, and the ballast still settles', () => {
    for (const card of [false, true]) {
      setResearchEffects(card ? ['treated_sleepers'] : []);
      const w = world();
      w.builder.placeTrack(20, 20, STRAIGHT, EW);
      w.builder.wear.bed(20, 20);
      const days = w.track.get(20, 20)!.wear.bedding!;
      w.builder.wear.daily();
      const { wear } = w.track.get(20, 20)!;
      expect(wear.bedding).toBe(days - 1);
      if (card) expect(wear.health).toBe(1);
      else expect(wear.health).toBeLessThan(1);
    }
  });
});

describe('Open During Works', () => {
  it('an upgrade shuts nothing, a site that never stood still does nothing', () => {
    const w = world();
    w.builder.free = true;
    line(w, 36, 21, 46);
    const farm = w.builder.placeStation(40, 20, 'farm')!;
    const lab = w.builder.placeBuilding(20, 20, 'laboratory')!;
    const plant = w.builder.placeBuilding(24, 24, 'power_plant')!;
    const research = new Research({
      seed: () => 1,
      tier: () => 1,
      residents: () => 100,
      buildings: () => w.builder.buildings.values(),
    });
    const running = () => {
      tickBuildings([lab, plant], () => w.stock, 1);
      w.builder.refreshResearch();
      return {
        closed: farm.closed,
        makes: farm.productionPerWeek > 0,
        labs: research.laboratories().length,
        plants: w.builder.plantCount(),
        upgrading: plant.reason === 'upgrading',
        powered: w.power.isPowered(plant.x, plant.y),
      };
    };
    const shut = {
      closed: true,
      makes: false,
      labs: 0,
      plants: 0,
      upgrading: true,
      powered: false,
    };
    const open = {
      closed: false,
      makes: true,
      labs: 1,
      plants: 1,
      upgrading: false,
      powered: true,
    };
    expect(running()).toEqual(open);
    for (const b of [farm, lab, plant]) b.work = startWork(2);
    expect(running()).toEqual(shut);
    setResearchEffects(['open_during_works']);
    expect(running()).toEqual(open);
    // an upgrade that waits for material is an upgrade all the same
    for (const b of [farm, lab, plant]) b.work = startSite(2, { wood: 5 });
    expect(running()).toEqual(open);
    for (const b of [farm, lab, plant]) b.work = startSite(1, { wood: 5 });
    expect(running()).toEqual(shut);
  });
});
