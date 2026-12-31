// A digest of everything a busy world computes, to compare two commits: forty trains on eight rings
// and the refuge scenario, every pose, walker, place, claim and store as exact bits, printed. It
// asserts nothing: content and rules change the numbers, so only two runs over the same content
// compare. Run it on both commits and compare the lines:
//
//   npx vitest run --config tools/perf/vitest.perf.config.ts digest

import { describe, it, beforeEach, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { Dir } from '../../src/engine/iso';
import { content } from '../../src/data/content';
import { makePiece, pieceLinks } from '../../src/world/track';
import { simWorld } from '../../src/testing/simWorld';
import { buildTrafficScenario, SCENARIO_GDT } from '../../src/testing/trafficScenario';
import { rules, DEFAULT_RULES } from '../../src/sim/rules';
import { setSupplyMode, DEFAULT_SUPPLY } from '../../src/sim/supply';
import { setSeasonOffset } from '../../src/sim/weather';
import { SimStep } from '../../src/sim/step';
import { Train, defaultStop, resetTrainIds } from '../../src/sim/trains';
import { Station, resetStationIds } from '../../src/sim/stations';
import { poseConsist, vehicleSpec } from '../../src/sim/body';
vi.mock('../../src/engine/audio', () => ({ sfx: vi.fn() }));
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
function piece(w, x, y, kind, a, b) {
  const rot = [...Array(8).keys()].find((r) =>
    pieceLinks(kind, r).some(([m, n]) => (m === a && n === b) || (m === b && n === a)),
  );
  w.track.set(x, y, makePiece(kind, rot, 'narrow'));
}
const call = (s) => ({ ...defaultStop(s.id), waitFull: false });
function busyWorld(seed) {
  resetTrainIds();
  resetStationIds();
  const w = simWorld({ seed, terrain: 'grass', size: SIZE });
  const locos = content.locomotives.filter((d) => d.gauge === 'narrow' && d.type !== 'electric');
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
class Digest {
  h = createHash('sha256');
  f = new Float64Array(1);
  bytes = new Uint8Array(this.f.buffer);
  add(v) {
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
const BIG = (() => {
  const of = (list) => list.filter((d) => d.gauge !== 'narrow' && d.gauge !== 'hyperloop');
  const locos = of(content.locomotives).map(vehicleSpec);
  const cars = of(content.wagons).map(vehicleSpec);
  return locos.map((l, i) => [l, cars[i % cars.length], cars[(i + 1) % cars.length]]);
})();
function run(seed, ticks) {
  const w = busyWorld(seed);
  const step = new SimStep(w);
  const ctx = { mode: 'play', weather: false };
  const sums = [];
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
        const trail = t;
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
      d.add(w.people.persons);
      d.add(w.builder.crewSites()).add(w.builder.crewTotal());
      d.add(w.builder.stations.map((s) => [s.storage, s.passengerPopulation, s.dock?.key]));
      d.add(w.economy.money).add(w.economy.earned);
    }
    if (i % 1e3 === 999) {
      sums.push(d.hex);
      d = new Digest();
    }
  }
  return sums;
}
function refuge(count, pinned) {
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
describe('digest', () => {
  it.each([4242, 7, 99])('rings, seed %i', (seed) => console.log(`rings ${seed}`, run(seed, 3e3)));
  it('refuge', () => console.log('refuge', [refuge(3, false), refuge(5, false), refuge(4, true)]));
});
