// The step and the posing write over what they kept instead of making it afresh. These hold what
// that must never change, whatever the content and the rules are: nothing handed out changes later,
// what is read late equals what was read at once, and every kept table reads as one built from
// nothing. No recorded numbers: each run is compared with itself.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Dir } from '../engine/iso';
import { content } from '../data/content';
import { makePiece, pieceLinks, type TrackKind } from '../world/track';
import { simWorld, line, type SimWorld } from '../testing/simWorld';
import { buildTrafficScenario, SCENARIO_GDT } from '../testing/trafficScenario';
import { rules, DEFAULT_RULES } from './rules';
import { setSupplyMode, DEFAULT_SUPPLY } from './supply';
import { setSeasonOffset } from './weather';
import { SimStep } from './step';
import { PeopleSim } from './people';
import { Train, defaultStop, resetTrainIds, type StopPlan } from './trains';
import { Station, resetStationIds } from './stations';
import { poseConsist, type VehicleSpec } from './body';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setSupplyMode(DEFAULT_SUPPLY);
  setSeasonOffset(0);
  resetTrainIds();
  resetStationIds();
});

const WEST = 10;
const EAST = 90;
const RINGS = 4;
const PER_RING = 4;

function piece(w: SimWorld, x: number, y: number, kind: TrackKind, a: Dir, b: Dir) {
  const rot = [...Array(8).keys()].find((r) =>
    pieceLinks(kind, r).some(([m, n]) => (m === a && n === b) || (m === b && n === a)),
  )!;
  w.track.set(x, y, makePiece(kind, rot, 'narrow'));
}

const call = (s: Station): StopPlan => ({ ...defaultStop(s.id), waitFull: false });

const narrowLocos = () =>
  content.locomotives.filter((d) => d.gauge === 'narrow' && d.type !== 'electric');

/** Sixteen trains on four narrow rings, with houses, works, water towers and semaphores. */
function busyWorld(seed: number) {
  resetTrainIds();
  resetStationIds();
  const w = simWorld({ seed, terrain: 'grass', size: 96 });
  const locos = narrowLocos();
  const wagons = content.wagons.filter((d) => d.gauge === 'narrow' && !d.service);
  let uid = 1;
  for (let r = 0; r < RINGS; r++) {
    const top = 4 + 20 * r;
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
    const quarry = new Station('quarry', 30 + r, row + 1);
    const depot = new Station('warehouse', 60 - r, top - 1);
    w.builder.stations.push(quarry, depot);
    w.builder.free = true;
    for (let i = 0; i < 10; i++) w.builder.placeDecor(20 + i * 6, top + 5, 'townhouse', 0);
    for (let i = 0; i < 5; i++) w.builder.placeDecor(22 + i * 12, top + 3, 'water_tower', 0);
    for (let i = 0; i < 2; i++) w.builder.placeBuilding(30 + i * 20, top + 8, 'kiln');
    for (let i = 0; i < 4; i++) w.builder.placeDecor(34 + i * 13, row, 'signal', 1);
    w.builder.free = false;
    for (let i = 0; i < PER_RING; i++) {
      const t = new Train([{ uid: uid++, level: 0, def: locos[(r + i + seed) % locos.length] }]);
      t.wagons = [0, 1, 2]
        .map((k) => wagons[(r + i + k + seed) % wagons.length])
        .map((def) => ({ uid: uid++, def, level: 0, cargo: null, amount: 0, origin: null }));
      const x = 24 + i * 18;
      if (!t.spawnAt(w.track, x, row, Dir.W)) throw new Error(`no train at ${x}`);
      t.oil = t.oilCap;
      t.coal = t.coalCap;
      t.water = t.waterCap;
      t.mode = 'schedule';
      t.schedule = i % 2 ? [call(depot), call(quarry)] : [call(quarry), call(depot)];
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

/** What was handed out, each with a copy taken then; `changed` lists those written to since. */
class HandedOut {
  private readonly all: { what: string; ref: unknown; copy: string }[] = [];
  private readonly seen = new Set<unknown>();
  take<T>(what: string, ref: T): T {
    if (!this.seen.has(ref)) {
      this.seen.add(ref);
      this.all.push({ what, ref, copy: JSON.stringify(ref) });
    }
    return ref;
  }
  changed() {
    return this.all.filter((h) => JSON.stringify(h.ref) !== h.copy).map((h) => h.what);
  }
  get count() {
    return this.all.length;
  }
}

/** The kept tables of the fleet, which only a test reads. */
interface Tables {
  occ: { keys(): Iterable<number>; get(k: number): readonly number[] | undefined };
  reserved: { keys(): Iterable<number>; get(k: number): number | undefined };
  idsOn(x: number, y: number, self: number): readonly number[];
  rebuildOccupancy(): void;
  rebuildReservations(): void;
}
const tables = (w: { fleet: object }) => w.fleet as unknown as Tables;
const entries = (m: { keys(): Iterable<number>; get(k: number): unknown }) =>
  [...m.keys()].map((k) => [k, m.get(k)]);

/** Occupancy, reservations and claims against plain Maps filled the same way. */
function checkTables(w: SimWorld, out: HandedOut) {
  const t = tables(w);
  t.rebuildOccupancy();
  t.rebuildReservations();
  const mw = w.map.w;
  const occ = new Map<number, number[]>();
  const reserved = new Map<number, number>();
  for (const train of w.fleet.trains) {
    for (const k of train.occupancyKeys(mw)) {
      const list = occ.get(k) ?? [];
      if (!list.includes(train.id)) list.push(train.id);
      occ.set(k, list);
    }
    if (train.state === 'moving') train.reservePathTiles(mw, 8, reserved);
  }
  expect(entries(t.occ)).toEqual([...occ]);
  expect(entries(t.reserved)).toEqual([...reserved]);
  for (const k of t.occ.keys()) {
    const x = k % mw;
    const y = (k - x) / mw;
    if (y < w.map.h) out.take(`ids on ${x},${y}`, t.idsOn(x, y, -1));
  }
  // the claims: the per-tile lookup, read off its dense copy, against the Map itself
  const claims = (w.fleet.traffic as unknown as { claims: Map<number, number> }).claims;
  const wrong = [...Map.prototype.entries.call(claims)].filter(([k, id]) => claims.get(k) !== id);
  expect(wrong).toEqual([]);
}

/** The places the walkers' world lists, against one that has kept none yet. */
function checkPlaces(w: SimWorld, out: HandedOut) {
  const places = w.people.places();
  expect(places).toEqual(new PeopleSim(w.map, w.builder).places());
  // and on its own: every entry its own object, standing where its key says
  expect(new Set(places).size).toBe(places.length);
  const stations = new Map(w.builder.stations.map((s) => [`s${s.id}`, s]));
  for (const p of places) {
    const at = stations.get(p.key);
    expect(p.key).toBe(at ? `s${at.id}` : `${p.key[0]}${p.x},${p.y}`);
    if (at) expect([p.x, p.y]).toEqual([at.x, at.y]);
  }
  places.forEach((p) => out.take(`place ${p.key}`, p));
}

const FRAMES = 240;

/**
 * Sixteen trains through `FRAMES` frames of three steps, as Game runs them. `eager`: every pose is
 * read the moment it can be. Otherwise the drawn poses are read late, at the frame's end, and in
 * some frames not at all, so that unread records are written over.
 */
function run(seed: number, eager: boolean) {
  const w = busyWorld(seed);
  const step = new SimStep(w);
  const ctx = { mode: 'play', weather: false } as const;
  const out = new HandedOut();
  /** per frame: the bodies as they stood at its start and at its end */
  const starts: string[] = [];
  const ends: string[] = [];
  const bodies = (get: (t: Train) => unknown, what: string) =>
    JSON.stringify(w.fleet.trains.map((t) => out.take(`${what} of ${t.id}`, get(t))));
  for (let f = 0; f < FRAMES; f++) {
    w.fleet.beginFrame();
    if (eager) starts[f] = bodies((t) => t.vehiclePoses, 'vehiclePoses');
    for (let s = 0; s < 3; s++) {
      w.clock.run((gdt) => step.run(gdt, ctx));
      for (const t of w.fleet.trains) {
        out.take(`poses of ${t.id}`, t.poses);
        out.take(`prevPoses of ${t.id}`, t.prevPoses);
        if (eager) out.take(`vehiclePoses of ${t.id}`, t.vehiclePoses);
      }
    }
    if (eager || f % 5 !== 4) {
      // a frame's start is read only here when not eager: after its steps have moved on
      if (!eager) starts[f] = bodies((t) => t.prevVehiclePoses, 'prevVehiclePoses');
      ends[f] = bodies((t) => t.vehiclePoses, 'vehiclePoses');
    }
    if (f % 20 === 0) {
      checkPlaces(w, out);
      checkTables(w, out);
      for (const t of w.fleet.trains) {
        out.take(`path of ${t.id}`, t.pathAhead());
        out.take(`tiles of ${t.id}`, t.occupancyKeys(w.map.w));
        const p = out.take(`physics of ${t.id}`, t.physics);
        expect([t.mass, t.effort, t.acceleration, t.maxSpeed, t.power]).toEqual([
          p.mass,
          p.effort,
          p.acceleration,
          p.vMax,
          p.haul,
        ]);
      }
    }
    // a house turned where it stands, one pulled down: no place kept for them may be handed out
    if (f === 90 || f === 170) {
      const houses = [...w.builder.decor.values()].filter((d) => d.id === 'townhouse');
      houses[0].rot = (houses[0].rot + 1) % 4;
      w.builder.decor.delete(houses[1].y * w.map.w + houses[1].x);
    }
  }
  checkPlaces(w, out);
  const end = JSON.stringify([
    w.fleet.trains.map((t) => t.toJSON()),
    (w.people as unknown as { persons: unknown[] }).persons,
    w.economy.money,
  ]);
  const moving = w.fleet.trains.filter((t) => t.state === 'moving').length;
  return { starts, ends, end, changed: out.changed(), count: out.count, moving };
}

describe('what the step and the posing keep', () => {
  it.each([4242, 7])(
    'reads late what it read at once, and writes to nothing handed out (seed %i)',
    (seed) => {
      const late = run(seed, false);
      const atOnce = run(seed, true);
      expect(late.changed).toEqual([]);
      expect(atOnce.changed).toEqual([]);
      expect(late.count).toBeGreaterThan(1000);
      expect(late.moving).toBeGreaterThan(0);
      const off: string[] = [];
      for (let f = 0; f < FRAMES; f++) {
        if (late.ends[f] === undefined) continue;
        if (late.starts[f] !== atOnce.starts[f]) off.push(`start of frame ${f}`);
        if (late.ends[f] !== atOnce.ends[f]) off.push(`end of frame ${f}`);
      }
      expect(off.slice(0, 5)).toEqual([]);
      expect(late.end).toBe(atOnce.end);
    },
    30_000,
  );

  it('keeps the tables and the handed out poses right while trains yield and turn round', () => {
    const s = buildTrafficScenario(5, false);
    const out = new HandedOut();
    for (let tick = 0; tick < 4800 && !s.done(); tick++) {
      s.fleet.beginFrame();
      s.step(SCENARIO_GDT, tick / 20);
      if (tick % 4) continue;
      for (const t of s.trains) {
        out.take(`vehiclePoses of ${t.id}`, t.vehiclePoses);
        out.take(`prevVehiclePoses of ${t.id}`, t.prevVehiclePoses);
        out.take(`poses of ${t.id}`, t.poses);
      }
    }
    expect(s.trains.some((t) => t.yieldCount > 0)).toBe(true);
    expect(out.changed()).toEqual([]);
  });

  it('gives a second train on a tile its own list, and writes to no list handed out', () => {
    const w = simWorld({ terrain: 'grass', size: 64 });
    line(w, 4, 10, 40);
    const def = content.locomotives.find((d) => !d.gauge && d.type === 'diesel')!;
    // two trains stood into each other, part of each on tiles of its own, and a third clear of both
    const [a, b, c] = [20, 21, 35].map((x, i) => {
      const t = new Train([{ uid: i + 1, level: 0, def }]);
      if (!t.spawnAt(w.track, x, 10, Dir.W)) throw new Error(`no train at ${x}`);
      w.fleet.trains.push(t);
      return t;
    });
    const out = new HandedOut();
    const t = tables(w);
    t.rebuildOccupancy();
    const alone = out.take('the third train alone', t.idsOn(35, 10, -1));
    const both = out.take('the two together', t.idsOn(20, 10, -1));
    expect(alone).toEqual([c.id]);
    expect(both).toEqual([a.id, b.id]);
    checkTables(w, out);
    // the first train leaves: what stood alone or together before must still read as it did
    w.fleet.trains.splice(0, 1);
    checkTables(w, out);
    expect(t.idsOn(20, 10, -1)).toEqual([b.id]);
    expect(out.changed()).toEqual([]);
  });

  it('lets a copy of a train pose without writing over the poses of the train', () => {
    const w = busyWorld(4242);
    const step = new SimStep(w);
    const train = w.fleet.trains[0];
    for (let f = 0; f < 3; f++) {
      w.fleet.beginFrame();
      w.clock.run((gdt) => step.run(gdt, { mode: 'play', weather: false }));
    }
    const own = train as unknown as {
      trail: { x: number; y: number }[];
      trailLen: number[];
      vehicleSpecs: VehicleSpec[];
      reversed: boolean;
    };
    // posed, and not yet read by anyone
    const want = poseConsist(own.trail, own.trailLen, own.vehicleSpecs, own.reversed).vehiclePoses;
    // as `Fleet` copies a train to try something out on it
    const copy = Object.assign(Object.create(Object.getPrototypeOf(train)) as Train, train);
    (copy as unknown as { reversed: boolean }).reversed = !own.reversed;
    copy.updatePoses();
    expect(train.vehiclePoses).toEqual(want);
  });
});
