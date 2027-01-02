import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Dir } from '../engine/iso';
import {
  TRACK_ITEMS,
  TrackGraph,
  pieceCost,
  type TrackClass,
  type TrackItem,
} from '../world/track';
import { planReclass } from '../world/reclass';
import { repairBuiltTiles } from '../engine/loadRepair';
import { Terrain } from '../world/tiles';
import { content } from '../data/content';
import { locoDef, wagonDef } from '../gacha/items';
import { findPath, type PathSegment } from '../world/pathfinding';
import { layRun, planRun } from '../ui/autoCrossing';
import { lineTiles } from '../ui/dragPath';
import { simWorld, station, type SimWorld } from '../testing/simWorld';
import { sharedTiles } from '../testing/trafficScenario';
import { ENGLISH, STR } from '../strings';
import { cargoDef } from './cargo';
import { BUY_MUL, SELL_MUL } from './trade';
import { rules, DEFAULT_RULES } from './rules';
import { MAX_DWELL, MAX_DWELL_POD, Train } from './trains';
import { TrainLoop } from './trainLoop';
import { tubeLive } from './tube';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  rules.needsMul = 0;
});

const ROW = 20;
const GDT = 0.05;
const BELOW: TrackClass[] = ['narrow', 'branch', 'main', 'trunk', 'maglev'];
const TUBE: TrackItem = { kind: 'straight', cls: 'hyperloop' };
const over = (cls2: TrackClass): TrackItem => ({ kind: 'crossing', cls: 'hyperloop', cls2 });

/** Flat grass with a builder that pays nothing and asks no age, and a full grid. */
function world(): SimWorld {
  const w = simWorld({ terrain: 'grass', size: 64 });
  w.builder.free = true;
  w.stores.grid.add('power', 1e4);
  return w;
}
const water = (w: SimWorld, x: number, y: number) =>
  (w.map.terrain[y * w.map.w + x] = Terrain.Water);

/** A tube along ROW from x0 to x1, through whatever terminals stand on it. */
function tube(w: SimWorld, x0 = 4, x1 = 48) {
  for (let x = x0; x <= x1; x++)
    if (!w.builder.placeTrack(x, ROW, TUBE, 1))
      throw new Error(`no tube at ${x}: ${w.builder.checkTrack(x, ROW, TUBE, 1).reason}`);
}

describe('the tube pieces', () => {
  it('is a straight and a crossing over every line, another tube among them', () => {
    const mine = TRACK_ITEMS.filter((i) => i.cls === 'hyperloop');
    const all = [...BELOW, 'hyperloop'];
    expect(mine.map((i) => i.kind)).toEqual(['straight', ...all.map(() => 'crossing')]);
    expect(mine.slice(1).map((i) => i.cls2)).toEqual(all);
    expect(TRACK_ITEMS.some((i) => i.cls2 === 'hyperloop' && i.cls !== 'hyperloop')).toBe(false);
  });

  it('costs iron and electronics, one electronics a tile', () => {
    expect(pieceCost('straight', 'hyperloop')).toEqual({ iron: 8, electronics: 1 });
    for (const c of BELOW)
      expect(pieceCost('crossing', 'hyperloop', c)).toMatchObject({ iron: 12, electronics: 1 });
  });

  it('passes over every line, a road and water, and water takes no bridge', () => {
    for (const below of BELOW) {
      const w = world();
      expect(w.builder.placeTrack(10, ROW, { kind: 'straight', cls: below }, 0)).toBe(true);
      expect(w.builder.checkTrack(10, ROW, over(below), 1).ok, below).toBe(true);
    }
    const w = world();
    water(w, 12, ROW);
    water(w, 13, ROW);
    expect(w.builder.checkTrack(12, ROW, TUBE, 1).ok).toBe(true);
    expect(w.builder.checkTrack(12, ROW, { kind: 'straight', cls: 'branch' }, 1).reason).toBe(
      STR.build.needBridge,
    );
    expect(w.builder.routeGround(12, ROW, 'hyperloop', 1)).toBe('land');
    // a road laid under the tube, and a tube laid over a road, either way along: no level crossing
    expect(w.builder.placeRoad(20, ROW)).toBe(true);
    for (const rot of [0, 1]) expect(w.builder.checkTrack(20, ROW, TUBE, rot).ok).toBe(true);
    expect(w.builder.placeTrack(20, ROW, TUBE, 1)).toBe(true);
    expect(w.builder.roads.isCrossing(20, ROW)).toBe(false);
    expect(w.builder.placeTrack(22, ROW, TUBE, 1)).toBe(true);
    expect(w.builder.placeRoad(22, ROW)).toBe(true);
    // a wired line keeps its wire under the tube, and the tube alone takes none
    expect(w.builder.placeTrack(30, ROW, { kind: 'straight', cls: 'main' }, 0)).toBe(true);
    expect(w.builder.placeSupply(30, ROW, 'catenary')).toBe(true);
    expect(w.builder.placeTrack(30, ROW, over('main'), 1)).toBe(true);
    expect(w.catenary.supplyAt(30, ROW)).toBe('catenary');
    expect(w.builder.checkSupply(22, ROW, 'catenary').reason).toBe(STR.build.tubeNoWire);
  });

  it('is laid by dragging one straight line over what is in the way', () => {
    const w = world();
    for (const [x, cls] of [
      [10, 'branch'],
      [11, 'maglev'],
    ] as const)
      for (let y = ROW - 3; y <= ROW + 3; y++)
        expect(w.builder.placeTrack(x, y, { kind: 'straight', cls }, 0)).toBe(true);
    water(w, 13, ROW);
    const plan = planRun(w.builder, lineTiles({ x: 6, y: ROW }, { x: 16, y: ROW }), TUBE);
    expect(plan.steps.map((s) => s.reason)).toEqual(plan.steps.map(() => undefined));
    expect(plan.crossings).toBe(2);
    expect(layRun(w.builder, plan)).toBe(plan.end);
    for (let x = 6; x <= 16; x++) expect(w.track.get(x, ROW)?.cls, `tile ${x}`).toBe('hyperloop');
  });

  it('refuses curves, buildings, stations and houses, and crosses another tube', () => {
    const w = world();
    expect(w.builder.checkTrack(10, 10, { kind: 'curve', cls: 'hyperloop' }, 0).ok).toBe(false);
    expect(w.builder.checkTrack(10, 10, { kind: 'switch', cls: 'hyperloop' }, 0).ok).toBe(false);
    expect(w.builder.placeBuilding(12, 30, 'windmill')).not.toBeNull();
    expect(w.builder.checkTrack(12, 30, TUBE, 1).reason).toBe(STR.build.occupied);
    expect(w.builder.placeTrack(20, 29, { kind: 'straight', cls: 'branch' }, 1)).toBe(true);
    station(w, 'station', 20, 30);
    expect(w.builder.checkTrack(20, 30, TUBE, 1).reason).toBe(STR.build.occupied);
    // no rail depot takes the tube through its shed
    const depot = station(w, 'depot', 26, 30);
    expect(w.builder.checkTrack(depot.x, depot.y, TUBE, 1).reason).toBe(STR.build.depotThrough);
    expect(w.builder.placeDecor(34, 30, 'townhouse', 0)).toBeTruthy();
    expect(w.builder.checkTrack(34, 30, TUBE, 1).reason).toBe(STR.build.occupied);
    // across a standing tube
    tube(w);
    expect(w.builder.checkTrack(30, ROW, TUBE, 0).reason).toBe(STR.build.tubeAcross);
    for (let y = ROW + 1; y < ROW + 4; y++) expect(w.builder.placeTrack(40, y, TUBE, 0)).toBe(true);
    const plan = planRun(w.builder, lineTiles({ x: 40, y: ROW + 3 }, { x: 40, y: ROW - 3 }), TUBE);
    const across = plan.steps.find((s) => s.y === ROW)!;
    // a drag goes over it, with the crossing piece
    expect([across.ok, across.item.kind, across.item.cls2]).toEqual([
      true,
      'crossing',
      'hyperloop',
    ]);
  });

  it('runs on through a Tube Terminal, which takes nothing but the tube', () => {
    const w = world();
    tube(w, 4, 20);
    // put into a standing line, and built on by the line afterwards
    const mid = station(w, 'tube_terminal', 10, ROW);
    expect(w.builder.checkStation(12, ROW, 'tube_terminal', 0).ok).toBe(false);
    const end = station(w, 'tube_terminal', 24, ROW);
    tube(w, 21, 32);
    expect([mid, end].map((s) => s.def.gauge)).toEqual(['hyperloop', 'hyperloop']);
    const rail: TrackItem = { kind: 'straight', cls: 'branch' };
    expect(w.builder.checkTrack(25, ROW, rail, 1).reason).toBe(STR.build.depotThrough);
    expect(w.builder.checkTrack(25, ROW, over('branch'), 1).ok).toBe(false);
    // as many as the line has stops
    w.builder.free = false;
    w.economy.tier = 5;
    expect(w.builder.checkStation(40, ROW, 'tube_terminal', 0).reason).not.toBe(
      STR.build.depotLocked(w.builder.depotsAllowed() * 9 + w.regions.startCount - 1),
    );
  });

  it('keeps the rail line under it through an upgrade', () => {
    const g = new TrackGraph(16, 16);
    g.place(5, 5, 'crossing', 0, 'hyperloop', 'branch');
    const changes = planReclass(g, [{ x: 5, y: 5 }], 'up').changes;
    expect(changes.map((c) => [c.kind, c.cls, c.cls2])).toEqual([
      ['crossing', 'hyperloop', 'main'],
    ]);
  });

  it('keeps its water through the load repair, over a river and a railway', () => {
    const w = world();
    water(w, 12, ROW);
    expect(w.builder.placeTrack(12, ROW, TUBE, 1)).toBe(true);
    expect(w.builder.placeTrack(13, ROW, { kind: 'straight', cls: 'branch' }, 0)).toBe(true);
    expect(w.builder.placeTrack(13, ROW, over('branch'), 1)).toBe(true);
    const built = { track: w.track.tuples(), stations: [] };
    expect(repairBuiltTiles(w.map, built)).toEqual([]);
  });

  it('is stored as it stands and reads back', () => {
    const g = new TrackGraph(16, 16);
    for (const [i, below] of BELOW.entries()) g.place(i + 2, 5, 'crossing', 1, 'hyperloop', below);
    g.place(9, 5, 'straight', 1, 'hyperloop');
    const back = new TrackGraph(16, 16);
    for (const t of g.tuples()) back.placeTuple(t);
    expect(back.tuples()).toEqual(g.tuples());
    expect(back.overpass(2, 5)).toBe(true);
    expect(back.overpass(9, 5)).toBe(false);
  });
});

type Meet = { rail: TrackClass; a: number; b: number };

/** A rail train and a pod making for the overpass at (20, 20) from `a` and `b` tiles off. */
function meet({ rail, a, b }: Meet) {
  const w = world();
  w.builder.free = true;
  station(w, 'tube_terminal', 19, 2, 1);
  // a tube below wants a terminal of its own, to carry the current
  if (rail === 'hyperloop') station(w, 'tube_terminal', 38, ROW, 0);
  for (let i = 2; i <= 40; i++) {
    if (i === ROW) continue;
    w.track.place(i, ROW, 'straight', 1, rail);
    if (i > 5) w.track.place(20, i, 'straight', 0, 'hyperloop');
  }
  for (let y = 2; y <= 5; y++) w.track.place(20, y, 'straight', 0, 'hyperloop');
  w.track.place(20, ROW, 'crossing', 0, 'hyperloop', rail);
  w.fleet.onGrid = () => true;
  const make = (def: string, uid: number, x: number, y: number, entry: Dir) => {
    const t = new Train([{ uid, def: locoDef(def), level: 1 }], def, uid);
    if (!t.spawnAt(w.track, x, y, entry)) throw new Error(`${def} cannot stand at ${x},${y}`);
    t.oil = t.coal = t.water = 1e6;
    const end = entry === Dir.W ? { x: 36, y } : { x, y: 36 };
    const path = findPath(w.track, { x, y, in: entry }, (px, py) => px === end.x && py === end.y);
    const own = t as unknown as {
      setPath(p: PathSegment[], m: unknown, g: TrackGraph, b: unknown): void;
      trackVersion: number;
    };
    own.setPath(path!, w.map, w.track, w.builder);
    own.trackVersion = w.track.version;
    t.state = 'moving';
    w.fleet.trains.push(t);
    return t;
  };
  const railway =
    rail === 'hyperloop'
      ? 'hyperloop_pod'
      : rail === 'maglev'
        ? 'transrapid'
        : rail === 'narrow'
          ? 'mav490'
          : 'f7';
  return {
    w,
    trains: [
      make(railway, 1, ROW - a, ROW, Dir.W),
      make('hyperloop_pod', 2, 20, ROW - b, Dir.N),
    ] as const,
  };
}

describe('a train below and a pod above', () => {
  // two trains are driven for up to 60 game seconds in each case
  it('never wait for each other, though they stand on one tile at once', () => {
    let together = 0;
    // a second pod below among them: two of a kind tell their levels apart by the way they run
    for (const rail of [...BELOW, 'hyperloop'] as const)
      for (const [a, b] of [
        [3, 3],
        [4, 8],
        [2, 9],
        [8, 8],
      ]) {
        const { w, trains } = meet({ rail, a, b });
        const at = ROW * w.map.w + 20;
        const over = at + w.map.w * w.track.h;
        const through = new Set<number>();
        for (let tick = 0; tick < 1200 && through.size < 2; tick++) {
          w.fleet.tick(GDT, tick * GDT);
          expect(sharedTiles(trains, w.map.w), `${rail} ${a} ${b}`).toEqual([]);
          const [below, pod] = trains;
          if (
            below.occupancyKeys(w.map.w).includes(at) &&
            pod.occupancyKeys(w.map.w).includes(over)
          )
            together++;
          for (const t of trains) {
            expect(t.blocked, `${t.name} ${rail} ${a} ${b}`).toBe(false);
            const h = t.headTile;
            if (h && (h.x > 24 || h.y > 24)) through.add(t.id);
          }
        }
        expect(
          through.size,
          `${rail} ${a} ${b} ${trains.map((t) => `${JSON.stringify(t.headTile)} ${t.state} ${t.lastMessage}`)}`,
        ).toBe(2);
      }
    expect(together).toBeGreaterThan(0);
  }, 70_000);
});

/**
 * Three Tube Terminals on one line, a passenger station beside it near each end, and a pod with
 * a car of each kind sent out from the west terminal.
 */
function line(powered = true) {
  const w = world();
  const [west, mid, east] = [4, 22, 44].map((x) => station(w, 'tube_terminal', x, ROW));
  tube(w, 3, 50);
  const halts = [14, 36].map((x) => station(w, 'station', x, ROW + 1));
  w.fleet.onGrid = () => powered;
  const uid = (id: string) => w.inventory.add(id, 0).uid;
  return {
    w,
    west,
    mid,
    east,
    halts,
    send() {
      const t = w.fleet.create(
        [uid('hyperloop_pod')],
        [uid('hyperloop_car'), uid('hyperloop_freight')],
        [west.id, halts[0].id, mid.id, halts[1].id, east.id],
        undefined,
        'schedule',
        west.id,
      );
      if (typeof t === 'string') throw new Error(t);
      return t;
    },
  };
}
const run = (w: SimWorld, done: () => boolean, max = 20000) => {
  for (let n = 0; n < max && !done(); n++) w.fleet.tick(GDT, (w.clock.time += GDT));
};

describe('a pod on its line', () => {
  it('carries people and light goods, and takes no coal', () => {
    for (const id of ['food', 'goods', 'electronics', 'plastics', 'luxury'])
      expect(wagonDef('hyperloop_freight').accepts, id).toContain(id);
    const heavy = content.cargo.filter((c) => c.class === 'mineral' || c.class === 'liquid');
    for (const c of [...heavy.map((c) => c.id), 'wood', 'wheat', 'fuel_rod'])
      expect(wagonDef('hyperloop_freight').accepts, c).not.toContain(c);
    expect(wagonDef('hyperloop_car').accepts).toEqual(['passengers']);
  });

  it('is the fastest, at twice the L0 and more', () => {
    for (const l of content.locomotives)
      if (l.id !== 'hyperloop_pod') expect(l.speed * 2, l.id).toBeLessThanOrEqual(10);
    expect(locoDef('hyperloop_pod').speed).toBeGreaterThanOrEqual(locoDef('scmaglev').speed * 2);
  });

  it('runs from terminal to terminal with stops between and back', () => {
    const l = line();
    const west = l.w.stores.byKey(`st:${l.west.id}`)!;
    west.add('coal', 50);
    west.add('luxury', 30);
    l.halts[0].store('passengers', 30);
    const t = l.send();
    expect(t.maxSpeed).toBeCloseTo(10 * rules.trainSpeedMul);
    const seen: number[] = [];
    let carried = 0;
    run(l.w, () => {
      const at = t.atStation;
      if (at && seen.at(-1) !== at.id) seen.push(at.id);
      for (const wagon of t.wagons) {
        expect(wagon.cargo).not.toBe('coal');
        if (wagon.cargo === 'passengers') carried = Math.max(carried, wagon.amount);
      }
      return seen.length >= 7;
    });
    // the stops in the order asked: out along the line, and home to the west end
    const order = [l.halts[0], l.mid, l.halts[1], l.east, l.west].map((st) => st.id);
    const at = order.map((id) => seen.indexOf(id));
    expect(at, seen.join()).toEqual([...at].sort((a, b) => a - b));
    for (const s of [l.west, l.mid, l.east, ...l.halts]) expect(seen, s.name).toContain(s.id);
    expect(carried).toBeGreaterThan(0);
    expect(t.wagons[0].amount).toBe(0);
    expect(west.get('coal')).toBe(50);
    expect(west.get('luxury')).toBeLessThan(30);
  }, 30_000);

  it('stops without current and says why, and runs on when the terminal has it', () => {
    let on = false;
    const l = line();
    l.w.fleet.onGrid = () => on;
    const t = l.send();
    run(l.w, () => false, 200);
    expect(t.state).toBe('noPower');
    expect(t.lastMessage).toBe(ENGLISH.trainNote.noTubePower);
    expect(tubeLive(l.w.track, l.w.builder.stations, 30, ROW, () => on)).toBe(false);
    on = true;
    expect(tubeLive(l.w.track, l.w.builder.stations, 30, ROW, () => on)).toBe(true);
    const from = t.distance;
    run(l.w, () => false, 200);
    expect(t.distance).toBeGreaterThan(from);
  });

  it('is fed only by a terminal on its own stretch', () => {
    const l = line();
    const powered = (x: number) => x < 10;
    expect(tubeLive(l.w.track, l.w.builder.stations, 50, ROW, powered)).toBe(true);
    l.w.track.removeAt(12, ROW);
    expect(tubeLive(l.w.track, l.w.builder.stations, 50, ROW, powered)).toBe(false);
    expect(tubeLive(l.w.track, l.w.builder.stations, 10, ROW, powered)).toBe(true);
  });

  it('is read back from a save over a railway, on its own level still', () => {
    const { w, trains } = meet({ rail: 'branch', a: 3, b: 3 });
    const at = ROW * w.map.w + 20;
    const over = at + w.map.w * w.track.h;
    const pod = trains[1];
    run(w, () => pod.occupancyKeys(w.map.w).includes(over), 600);
    const back = Train.fromJSON(pod.toJSON(), w.track);
    back.layOn(w.track);
    expect(back.occupancyKeys(w.map.w)).toContain(over);
    expect(back.occupancyKeys(w.map.w)).not.toContain(at);
  });
});

describe('a pod on the route the game chose', () => {
  it('waits for full cars no longer than a pod does', () => {
    const w = world();
    const home = station(w, 'tube_terminal', 4, ROW);
    for (let x = 3; x < 60; x++) if (!w.track.has(x, ROW)) w.builder.placeTrack(x, ROW, TUBE, 1);
    const halts = [16, 50].map((x) => station(w, 'station', x, ROW + 1));
    const uid = (id: string) => w.inventory.add(id, 0).uid;
    const t = w.fleet.create(
      [uid('hyperloop_pod')],
      [uid('hyperloop_car')],
      halts.map((s) => s.id),
      undefined,
      'schedule',
      home.id,
    );
    if (typeof t === 'string') throw new Error(t);
    expect(t.fullWait).toBe(MAX_DWELL_POD);
    new TrainLoop(w, () => 0).sentOut(t, [], true);
    for (const s of t.schedule) expect(s.maxDwell).toBeLessThanOrEqual(MAX_DWELL_POD);
  });
});

describe('a pod at a stop', () => {
  it('never stands loading longer than it would wait for full cars', () => {
    const l = line();
    const t = l.send();
    expect(t.loadingWait).toBeLessThanOrEqual(t.fullWait);
    expect(t.loadingWait).toBeLessThan(MAX_DWELL);
  });

  it('leaves a station that keeps handing it passengers by its limit', () => {
    const l = line();
    // a slow platform and a crowd: the car would take minutes to fill
    rules.loadRateMul = 0.01;
    const halt = l.halts[0];
    halt.store('passengers', 1000);
    const t = l.send();
    const stop = t.schedule.find((s) => s.stationId === halt.id)!;
    // the player told this stop not to wait for full cars, and set no limit of its own
    stop.waitFull = false;
    expect(stop.maxDwell ?? 0).toBe(0);
    let stood = 0;
    run(l.w, () => {
      if (t.atStation === halt) stood = t.stateTime;
      return stood > 0 && t.atStation !== halt;
    });
    expect(t.wagons[0].amount).toBeGreaterThan(0);
    expect(t.wagons[0].amount).toBeLessThan(t.wagons[0].def.capacity);
    expect(stood).toBeGreaterThanOrEqual(MAX_DWELL_POD - 1);
    expect(stood).toBeLessThanOrEqual(MAX_DWELL_POD + 1);
  }, 30_000);
});

describe('luxury', () => {
  it('is never worth making from bought goods to sell again', () => {
    const worth = (l: Record<string, number>) =>
      Object.entries(l).reduce((n, [c, v]) => n + v * cargoDef(c).price, 0);
    for (const b of content.buildings) {
      const r = b.recipe;
      if (r?.out.luxury) expect(worth(r.out) * SELL_MUL, b.id).toBeLessThan(worth(r.in) * BUY_MUL);
    }
  });
});

/** Fares in seven game minutes of one train of six cars between two halts `len` tiles apart. */
function fares(cls: 'hyperloop' | 'maglev', len: number) {
  const [depot, engine, car] =
    cls === 'hyperloop'
      ? ['tube_terminal', 'hyperloop_pod', 'hyperloop_car']
      : ['maglev_depot', 'scmaglev', 'scmaglev_car'];
  const w = simWorld({ terrain: 'grass', size: len + 40 });
  w.builder.free = true;
  const home = station(w, depot, 4, ROW);
  station(w, depot, 20 + len, ROW);
  for (let x = 3; x < 30 + len; x++)
    if (!w.track.has(x, ROW)) w.builder.placeTrack(x, ROW, { kind: 'straight', cls }, 1);
  const halts = [12, 12 + len].map((x) => station(w, 'station', x, ROW + 1));
  for (const s of halts) s.level = 6;
  w.fleet.onGrid = () => true;
  const uid = (id: string) => w.inventory.add(id, 0).uid;
  const t = w.fleet.create(
    [uid(engine)],
    Array.from({ length: 6 }, () => uid(car)),
    halts.map((s) => s.id),
    undefined,
    'schedule',
    home.id,
  );
  if (typeof t === 'string') throw new Error(t);
  const from = w.economy.money;
  run(
    w,
    () => {
      // as many passengers as it can carry, and current enough
      for (const s of halts) s.store('passengers', 1000);
      w.stores.grid.add('power', 100);
      return false;
    },
    420 / GDT,
  );
  return {
    earned: w.economy.money - from,
    seats: t.wagons.reduce((n, c) => n + c.def.capacity, 0),
  };
}

describe('the tube as the last age reward', () => {
  it('out-earns a guideway of its length by far, seat for seat, when the line is long', () => {
    const tube = fares('hyperloop', 120);
    const guideway = fares('maglev', 120);
    expect(tube.seats).toBe(guideway.seats);
    expect(guideway.earned).toBeGreaterThan(0);
    expect(tube.earned).toBeGreaterThan(guideway.earned * 1.5);
  }, 30_000);

  it('has its own pace of driving and loading, and changes no other train', () => {
    for (const l of content.locomotives) {
      const own = [l.accel, l.brake, l.loadMul].some((v) => v !== undefined);
      expect(own, l.id).toBe(l.id === 'hyperloop_pod');
    }
  });
});
