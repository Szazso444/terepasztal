// A tick of busy traffic makes garbage; the work was cut without changing a result. This pins the
// results: a seeded world of five trains calling at two stations along one line with a siding,
// stepped through SimStep, and every train's state, place, speed, fuel, cargo and the money as
// exact float bits after each hundred ticks. Any change to what a tick computes, however small,
// fails it. The golden was taken on the code before the garbage was cut.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { Dir } from '../engine/iso';
import { content } from '../data/content';
import { makePiece, pieceLinks, type TrackKind } from '../world/track';
import { simWorld, type SimWorld } from '../testing/simWorld';
import { rules, DEFAULT_RULES } from './rules';
import { setSupplyMode, DEFAULT_SUPPLY } from './supply';
import { setSeasonOffset } from './weather';
import { SimStep } from './step';
import { Train, defaultStop, resetTrainIds, type StopPlan } from './trains';
import { Station, resetStationIds } from './stations';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  // the pinned runs were taken with fuel burnt at x1
  rules.runningCostMul = 1;
  setSupplyMode(DEFAULT_SUPPLY);
  setSeasonOffset(0);
  resetTrainIds();
  resetStationIds();
});

const ROW = 30;
const TOP = 18;
const WEST = 10;
const EAST = 56;

/** Lays a narrow piece joining the sides `a` and `b`. */
function piece(w: SimWorld, x: number, y: number, kind: TrackKind, a: Dir, b: Dir) {
  const rot = [...Array(8).keys()].find((r) =>
    pieceLinks(kind, r).some(([m, n]) => (m === a && n === b) || (m === b && n === a)),
  )!;
  w.track.set(x, y, makePiece(kind, rot, 'narrow'));
}

const call = (s: Station): StopPlan => ({ ...defaultStop(s.id), waitFull: false });

/** The narrow ring alone: rows 18 and 30 from x 10 to 56, joined by curves. */
function ringWorld() {
  const w = simWorld({ terrain: 'grass', size: 64 });
  for (let x = WEST + 1; x < EAST; x++) {
    piece(w, x, ROW, 'straight', Dir.E, Dir.W);
    piece(w, x, TOP, 'straight', Dir.E, Dir.W);
  }
  for (let y = TOP + 1; y < ROW; y++) {
    piece(w, WEST, y, 'straight', Dir.N, Dir.S);
    piece(w, EAST, y, 'straight', Dir.N, Dir.S);
  }
  piece(w, WEST, ROW, 'curve', Dir.N, Dir.E);
  piece(w, EAST, ROW, 'curve', Dir.N, Dir.W);
  piece(w, EAST, TOP, 'curve', Dir.S, Dir.W);
  piece(w, WEST, TOP, 'curve', Dir.S, Dir.E);
  return w;
}

/** A narrow ring (x 10 to 56, rows 18 and 30) with a quarry and a warehouse beside it, and five diesels circling it. */
function busyWorld() {
  const w = ringWorld();
  const quarry = new Station('quarry', 30, ROW + 1);
  const depot = new Station('warehouse', 46, TOP - 1);
  w.builder.stations.push(quarry, depot);
  const def = content.locomotives.find((d) => d.gauge === 'narrow' && d.type === 'diesel')!;
  [14, 20, 26, 32, 38].forEach((x, i) => {
    const t = new Train([{ uid: i + 1, level: 0, def }]);
    if (!t.spawnAt(w.track, x, ROW, Dir.W)) throw new Error(`no train at ${x}`);
    t.oil = t.oilCap;
    t.mode = 'schedule';
    t.schedule = i % 2 ? [call(depot), call(quarry)] : [call(quarry), call(depot)];
    w.fleet.trains.push(t);
    if (!t.dispatch(w.track, w.builder, w.map)) throw new Error(`train ${i} cannot start`);
    t.onPathReady({ builder: w.builder });
  });
  return w;
}

/** Every number a tick settles, as the bits of the doubles. */
function digest(w: SimWorld): string {
  const h = createHash('sha256');
  const buf = new DataView(new ArrayBuffer(8));
  const num = (v: number) => {
    buf.setFloat64(0, v);
    h.update(buf.getBigUint64(0).toString(16) + ',');
  };
  const str = (s: string) => h.update(s + ',');
  for (const t of w.fleet.trains) {
    str(t.state);
    str(t.lastMessage);
    num(t.speed);
    num(t.oil);
    num(t.water);
    num(t.blockedTime);
    num(t.yieldCount);
    num(t.headTile?.x ?? -1);
    num(t.headTile?.y ?? -1);
    for (const p of t.poses) {
      num(p.x);
      num(p.y);
    }
    for (const wg of t.wagons) {
      str(String(wg.cargo));
      num(wg.amount);
    }
  }
  num(w.economy.money);
  num(w.economy.earned);
  return h.digest('hex');
}

/** Steps `ticks` loop ticks through SimStep as Game runs them, `each` seeing the world after every one. */
function runBusy(ticks: number, each: (i: number, w: SimWorld) => void) {
  const w = busyWorld();
  const step = new SimStep(w);
  const ctx = { mode: 'play', weather: false } as const;
  for (let i = 0; i < ticks; i++) {
    w.clock.run((gdt) => step.run(gdt, ctx));
    each(i, w);
  }
  return w;
}

/** The digest after every thousandth tick, taken on the code before the garbage was cut. */
const GOLDEN = [
  '39ca579723e94a03fce8c4b8556b4d44e785f98084a5cb1106519274f1650aea',
  '3aaa34c0274423f0666b87c14505f4c753b40f9f816475585b3dacde524241c6',
  '7708c1bfa23653882918b1ef3b486d315c6e2563a7e6859ce26404cbbde7df8d',
  'b5be4305f429cb9d592070aab36d48c2e3cf119a160dc625fc2dba820e62883f',
  '6fcfe65869d446c915d60a78e1a3eb33df87d2881c126c6e10fc35511c14a4db',
  '3c6164e25042c7d0aa9f73809a12390a745d3e199d9ce43d1774a7c29f6aebab',
];

describe('a busy tick', () => {
  it('settles every train, load and coin bit for bit as it did', () => {
    const sums: string[] = [];
    const w = runBusy(6000, (i, world) => {
      if (i % 1000 === 999) sums.push(digest(world));
    });
    expect(sums).toEqual(GOLDEN);
    // the scenario really runs: trains under way or at a platform, none jammed
    expect(w.fleet.trains.every((t) => t.state === 'moving' || t.state === 'loading')).toBe(true);
  });

  it('reads the occupied tiles off the same sample points as occupancyPoints', () => {
    // a long consist on the ring, so that the samples half a tile apart each count
    const w = ringWorld();
    const loco = content.locomotives.find((d) => d.gauge === 'narrow' && d.type === 'diesel')!;
    const wagon = content.wagons.find((d) => d.gauge === 'narrow' && !d.service)!;
    const t = new Train([{ uid: 1, level: 0, def: loco }]);
    t.wagons = [2, 3, 4, 5, 6].map((uid) => ({
      uid,
      def: wagon,
      level: 0,
      cargo: null,
      amount: 0,
      origin: null,
    }));
    if (!t.spawnAt(w.track, 40, ROW, Dir.W)) throw new Error('no long train');
    t.oil = t.oilCap;
    w.fleet.trains.push(t);
    const step = new SimStep(w);
    const ctx = { mode: 'play', weather: false } as const;
    const mw = w.map.w;
    let checked = 0;
    for (let i = 0; i < 400; i++) {
      if (i % 20 === 0) {
        const keys: number[] = [];
        for (const p of t.occupancyPoints()) {
          const k = Math.floor(p.y + 0.5) * mw + Math.floor(p.x + 0.5);
          if (!keys.includes(k)) keys.push(k);
        }
        expect(keys.length).toBeGreaterThan(3);
        expect([...t.occupancyKeys(mw)]).toEqual(keys);
        checked++;
      }
      w.clock.run((gdt) => step.run(gdt, ctx));
    }
    expect(checked).toBe(20);
  });

  it('reserves each path tile for the first train that lists it, as the set did', () => {
    let overlaps = 0;
    runBusy(1500, (i, world) => {
      if (i % 100 !== 99) return;
      const mw = world.map.w;
      // the whole path, so that the trains' reservations overlap and the first must win
      const want = new Map<number, number>();
      const got = new Map<number, number>();
      for (const t of world.fleet.trains) {
        for (const k of t.pathTileKeys(mw, Infinity))
          if (!want.has(k)) want.set(k, t.id);
          else if (want.get(k) !== t.id) overlaps++;
        t.reservePathTiles(mw, Infinity, got);
      }
      expect([...got]).toEqual([...want]);
    });
    expect(overlaps).toBeGreaterThan(0);
  });
});
