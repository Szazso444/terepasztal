// The per-tick and per-frame garbage of a busy world was cut without changing a result. This pins
// the results: forty trains on eight rings with houses, works, water towers and semaphores, plus
// the refuge scenario with its yields, from several seeds; every pose (segments and bogies
// included), walker, place, claim and store as exact bits. The goldens were taken on b6b86d2,
// before the cut. A change to what the simulation computes fails it.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createHash, type Hash } from 'node:crypto';
import { Dir } from '../engine/iso';
import { content } from '../data/content';
import { makePiece, pieceLinks, type TrackKind } from '../world/track';
import { simWorld, type SimWorld } from '../testing/simWorld';
import { buildTrafficScenario, SCENARIO_GDT } from '../testing/trafficScenario';
import { rules, DEFAULT_RULES } from './rules';
import { setSupplyMode, DEFAULT_SUPPLY } from './supply';
import { setSeasonOffset } from './weather';
import { SimStep } from './step';
import { Train, defaultStop, resetTrainIds, type StopPlan } from './trains';
import { Station, resetStationIds } from './stations';
import { poseConsist, vehicleSpec, type BodyFields } from './body';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  rules.runningCostMul = 1;
  setSupplyMode(DEFAULT_SUPPLY);
  setSeasonOffset(0);
  resetTrainIds();
  resetStationIds();
});

const SIZE = 160;
const WEST = 10;
const EAST = 140;
const RINGS = 8;
const PER_RING = 5;

function piece(w: SimWorld, x: number, y: number, kind: TrackKind, a: Dir, b: Dir) {
  const rot = [...Array(8).keys()].find((r) =>
    pieceLinks(kind, r).some(([m, n]) => (m === a && n === b) || (m === b && n === a)),
  )!;
  w.track.set(x, y, makePiece(kind, rot, 'narrow'));
}

const call = (s: Station): StopPlan => ({ ...defaultStop(s.id), waitFull: false });

function busyWorld(seed: number) {
  resetTrainIds();
  resetStationIds();
  const w = simWorld({ seed, terrain: 'grass', size: SIZE });
  const locos = content.locomotives.filter(
    (d) => d.gauge === 'narrow' && d.type !== 'electric' && d.type !== 'nuclear',
  );
  const wagons = content.wagons.filter((d) => d.gauge === 'narrow' && !d.service);
  let uid = 1;
  for (let r = 0; r < RINGS; r++) {
    const top = 4 + 19 * r;
    const row = top + 12;
    for (let x = WEST + 1; x < EAST; x++) {
      piece(w, x, row, 'straight', Dir.E, Dir.W);
      piece(w, x, top, 'straight', Dir.E, Dir.W);
    }
    for (let y = top + 1; y < row; y++) {
      piece(w, WEST, y, 'straight', Dir.N, Dir.S);
      piece(w, EAST, y, 'straight', Dir.N, Dir.S);
    }
    piece(w, WEST, row, 'curve', Dir.N, Dir.E);
    piece(w, EAST, row, 'curve', Dir.N, Dir.W);
    piece(w, EAST, top, 'curve', Dir.S, Dir.W);
    piece(w, WEST, top, 'curve', Dir.S, Dir.E);
    const quarry = new Station('quarry', 40 + r, row + 1);
    const depot = new Station('warehouse', 100 - r, top - 1);
    const stop = new Station('station', 70 + r, top - 1);
    w.builder.stations.push(quarry, depot, stop);
    w.builder.free = true;
    for (let i = 0; i < 20; i++) w.builder.placeDecor(20 + i * 5, top + 5, 'townhouse', 0);
    for (let i = 0; i < 10; i++) w.builder.placeDecor(22 + i * 10, top + 3, 'water_tower', 0);
    for (let i = 0; i < 4; i++) w.builder.placeBuilding(30 + i * 20, top + 8, 'kiln');
    for (let i = 0; i < 6; i++) w.builder.placeDecor(34 + i * 17, row, 'signal', 1);
    w.builder.free = false;
    for (let i = 0; i < PER_RING; i++) {
      const loco = locos[(r + i + seed) % locos.length];
      const t = new Train([{ uid: uid++, level: 0, def: loco }]);
      t.wagons = [0, 1, 2]
        .map((k) => wagons[(r + i + k + seed) % wagons.length])
        .map((def) => ({ uid: uid++, def, level: 0, cargo: null, amount: 0, origin: null }));
      const x = 24 + i * 22;
      if (!t.spawnAt(w.track, x, row, Dir.W)) throw new Error(`no train at ${x}`);
      t.oil = t.oilCap;
      t.coal = t.coalCap;
      t.water = t.waterCap;
      t.battery = t.batteryCap;
      t.mode = 'schedule';
      t.schedule =
        i % 3 === 0
          ? [call(depot), call(quarry)]
          : i % 3 === 1
            ? [call(quarry), call(depot)]
            : [call(stop), call(quarry), call(depot)];
      w.fleet.trains.push(t);
      if (!t.dispatch(w.track, w.builder, w.map)) throw new Error(`train ${r}/${i} cannot start`);
      t.onPathReady({ builder: w.builder });
    }
  }
  let n = 0;
  for (const h of w.houses.houses.values()) {
    h.residents = 1 + (n++ % 4);
    h.progress = 1;
  }
  return w;
}

/** A running hash over values: numbers as their bits, objects key by key in their own order. */
class Digest {
  private readonly h: Hash = createHash('sha256');
  private readonly f = new Float64Array(1);
  private readonly bytes = new Uint8Array(this.f.buffer);
  add(v: unknown): this {
    if (typeof v === 'number') {
      this.f[0] = v;
      this.h.update(this.bytes);
    } else if (v === null || typeof v !== 'object') this.h.update(`${typeof v}:${String(v)};`);
    else if (Array.isArray(v) || v instanceof Set || v instanceof Map) {
      this.h.update('[');
      for (const x of v) this.add(x);
      this.h.update(']');
    } else {
      this.h.update('{');
      for (const [k, x] of Object.entries(v)) {
        this.h.update(k);
        this.add(x);
      }
      this.h.update('}');
    }
    return this;
  }
  get hex() {
    return this.h.digest('hex').slice(0, 24);
  }
}

/** standard stock with tenders and jointed bodies, posed along the narrow trains' trails */
const BIG = (() => {
  const of = (list: readonly { gauge?: string }[]) =>
    list.filter((d) => d.gauge !== 'narrow' && d.gauge !== 'hyperloop') as unknown as BodyFields[];
  const locos = of(content.locomotives).map(vehicleSpec);
  const cars = of(content.wagons).map(vehicleSpec);
  return locos.map((l, i) => [l, cars[i % cars.length], cars[(i + 1) % cars.length]]);
})();

interface Posing {
  trail: { x: number; y: number }[];
  trailLen: number[];
}

/**
 * Runs the rings for `ticks` steps as Game does: a new span captured every third step, the drawn
 * poses read after most spans but not all, so that unread ones are dropped too.
 */
function run(seed: number, ticks: number): string[] {
  const w = busyWorld(seed);
  const step = new SimStep(w);
  const ctx = { mode: 'play', weather: false } as const;
  const sums: string[] = [];
  let d = new Digest();
  const mw = w.map.w;
  for (let i = 0; i < ticks; i++) {
    if (i % 3 === 0) w.fleet.beginFrame();
    w.clock.run((gdt) => step.run(gdt, ctx));
    for (const t of w.fleet.trains) {
      d.add(t.state).add(t.speed).add(t.lastMessage).add(t.blockedTime).add(t.claimLimit);
      d.add(t.poses);
    }
    if (i % 3 === 2 && i % 21 !== 20)
      for (const t of w.fleet.trains) d.add(t.prevPoses).add(t.vehiclePoses);
    if (i % 7 === 0) for (const t of w.fleet.trains) d.add(t.prevVehiclePoses);
    if (i % 25 === 0) {
      for (const t of w.fleet.trains) {
        const trail = t as unknown as Posing;
        d.add(t.oil).add(t.coal).add(t.water).add(t.mass).add(t.effort).add(t.acceleration);
        d.add(t.maxSpeed).add(t.power).add(t.physics).add(t.occupancyKeys(mw));
        d.add(t.pathAhead().map((a) => [a.x, a.y, a.in, a.out, a.arc]));
        for (const g of t.wagons) d.add(g.cargo).add(g.amount);
        if (i % 500 === 0) {
          const big = BIG[(t.id + i / 500) % BIG.length];
          d.add(poseConsist(trail.trail, trail.trailLen, big, t.id % 2 === 0));
        }
      }
      for (let k = 0; k < mw * w.map.h; k++) {
        const x = k % mw;
        const y = (k - x) / mw;
        if (w.fleet.occupied(x, y, -1)) d.add(k).add(w.fleet.occupied(x, y, 1));
        const c = w.fleet.traffic.claimedBy(x, y, -1);
        if (c !== null) d.add(k).add(c);
      }
      d.add(w.fleet.postAspects());
      d.add(w.people.places().map((p) => [p.x, p.y, p.key, p.gathers, p.profession, p.door]));
      d.add((w.people as unknown as { persons: unknown[] }).persons);
      d.add(w.builder.crewSites()).add(w.builder.crewTotal());
      d.add(w.builder.stations.map((s) => [s.stock, s.passengerPopulation]));
      d.add(w.economy.money).add(w.economy.earned);
    }
    if (i % 1000 === 999) {
      sums.push(d.hex);
      d = new Digest();
    }
  }
  return sums;
}

/** The refuge scenario, where trains yield and back off: every train after every tick. */
function refuge(count: number, pinned: boolean): string {
  resetTrainIds();
  const s = buildTrafficScenario(count, pinned);
  const d = new Digest();
  for (let tick = 0; tick < 4800; tick++) {
    s.fleet.beginFrame();
    s.step(SCENARIO_GDT, tick / 20);
    for (const t of s.trains)
      d.add(t.state).add(t.speed).add(t.blockedTime).add(t.lastMessage).add(t.poses);
    if (tick % 4 === 0) for (const t of s.trains) d.add(t.vehiclePoses).add(t.prevVehiclePoses);
    if (s.done()) break;
  }
  return d.add(s.result()).hex;
}

const RING_GOLDEN: Record<number, string[]> = {
  4242: ['e223476e606aa264f352c68f', '5358f987ff5f9a4e8b5d16ff', 'dd1a6ef8570e183c205b76d5'],
  7: ['18aa251b42a910fbce506c15', 'd401144be29bd6bfdaaf84d0', '564fd409126517048eef9d85'],
  99: ['676d0edac100c08ba51c7571', '01fbf18b15e60d1e1a5b18f4', '4ceaaca73a18b123314a24ce'],
};
const REFUGE_GOLDEN = [
  'afbdc36cd678132cb7954e12',
  '4f4508fbab56fc0c4ac50d16',
  '4d48318afca4afc79acd7c46',
];

describe('a busy world', () => {
  it.each([4242, 7, 99])(
    'runs bit for bit as it did (seed %i)',
    (seed) => expect(run(seed, 3000)).toEqual(RING_GOLDEN[seed]),
    60_000,
  );

  it('yields and backs off bit for bit as it did', () => {
    expect([refuge(3, false), refuge(5, false), refuge(4, true)]).toEqual(REFUGE_GOLDEN);
  });
});
