import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DIRS, DIR_DX, DIR_DY } from '../engine/iso';
import { repairBuiltTiles } from '../engine/loadRepair';
import { Rng } from '../engine/rng';
import { forAll, shrinkArray } from '../testing/property';
import { storeWith } from '../testing/storeFixtures';
import { tileLevels } from '../world/elevation';
import { emptyMap } from '../world/mapgen';
import { RegionState } from '../world/regions';
import { Terrain } from '../world/tiles';
import { TrackGraph } from '../world/track';
import { Builder } from './build';
import { Economy } from './economy';
import { DEFAULT_RULES, rules } from './rules';
import {
  FLOOR_LEVELS,
  MAX_FLOOR,
  RAMP_LENGTH,
  TUNNEL_COVER,
  Underground,
  floorLevel,
  groundLevelToJSON,
  groundTerrainToJSON,
  rampRise,
  restoreGround,
  type Face,
} from './underground';

// the build rules play a sound when something is dug
vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

/**
 * Invariants of the tunnels (#736; spec 2026-12-01-tunnels-step-2-design.md sections 2, 4, 6, 10
 * and 11): whatever order Drill, Ramp, Raise, Lower and back-fill run in, the store and the ground
 * stay consistent, and a refused step changes nothing and charges nothing.
 */

const SIZE = 24;
type Tile = { x: number; y: number };
const FACE_STEP: Record<Face, Tile> = {
  N: { x: DIR_DX[DIRS[0]], y: DIR_DY[DIRS[0]] },
  E: { x: DIR_DX[DIRS[1]], y: DIR_DY[DIRS[1]] },
  S: { x: DIR_DX[DIRS[2]], y: DIR_DY[DIRS[2]] },
  W: { x: DIR_DX[DIRS[3]], y: DIR_DY[DIRS[3]] },
};

/** Grass with a generated plane of `levels` (level 0 on the border), money to spare. */
function world(levels: (x: number, y: number) => number) {
  const map = emptyMap(7, SIZE, SIZE, Terrain.Grass),
    regions = new RegionState(map);
  for (let i = 0; i < regions.unlocked.length; i++) regions.own(i);
  const plane = new Uint8Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++)
      plane[y * SIZE + x] = x && y && x < SIZE - 1 && y < SIZE - 1 ? levels(x, y) : 0;
  map.generatedLevel = plane;
  map.groundLevel = undefined;
  const economy = new Economy();
  economy.money = 100_000_000;
  const { stores } = storeWith({}, { x: SIZE - 1, y: SIZE - 1 });
  const builder = new Builder(map, regions, new TrackGraph(SIZE, SIZE), economy, stores);
  return { map, economy, builder, under: builder.underground };
}
type World = ReturnType<typeof world>;

/** Three seeded pyramids of up to level 16, a slope of 3 a tile: floors 0 to 3 all have ground. */
function hills(rng: Rng) {
  const peaks = Array.from({ length: 3 }, () => ({
    x: rng.int(4, SIZE - 5),
    y: rng.int(4, SIZE - 5),
    h: rng.int(9, 16),
  }));
  return (x: number, y: number) =>
    Math.max(0, ...peaks.map((p) => p.h - 3 * Math.max(Math.abs(x - p.x), Math.abs(y - p.y))));
}

type Op =
  | { kind: 'drill'; floor: number; from: 'high' | 'dug'; n: number; dir: number; len: number }
  | { kind: 'ramp'; n: number; dir: number; rise: 1 | -1 }
  | { kind: 'ground'; delta: 1 | -1; n: number; dx: number; dy: number; w: number; h: number }
  | { kind: 'fill'; n: number };

function genOp(rng: Rng): Op {
  const r = rng.next();
  if (r < 0.35)
    return {
      kind: 'drill',
      floor: rng.int(0, MAX_FLOOR),
      from: rng.chance(0.3) ? 'dug' : 'high',
      n: rng.int(0, 1000),
      dir: rng.int(0, 3),
      len: rng.int(1, 7),
    };
  if (r < 0.6)
    return {
      kind: 'ramp',
      n: rng.int(0, 1000),
      dir: rng.int(0, 3),
      rise: rng.chance(0.7) ? 1 : -1,
    };
  if (r < 0.9)
    return {
      kind: 'ground',
      delta: rng.chance(0.5) ? 1 : -1,
      n: rng.int(0, 1000),
      dx: rng.int(-1, 1),
      dy: rng.int(-1, 1),
      w: rng.int(1, 3),
      h: rng.int(1, 3),
    };
  return { kind: 'fill', n: rng.int(0, 1000) };
}

const dugTiles = (u: Underground): Tile[] => u.toJSON().dug.map(([x, y]) => ({ x, y }));

/** What a store and its ground hold, for comparing before and after a refused step. */
function snapshot({ map, economy, under }: World): string {
  return JSON.stringify({
    store: under.toJSON(),
    plane: map.groundLevel ? [...map.groundLevel] : null,
    terrain: [...map.terrain],
    money: economy.money,
  });
}

/** Run one op; the answer is what the Builder said, and what its check said it would cost. */
function run(w: World, op: Op): { ok: boolean; cost?: number } {
  const { builder, map, under } = w;
  if (op.kind === 'drill') {
    const dug = dugTiles(under);
    let start: Tile | undefined;
    if (op.from === 'dug') start = dug[op.n % (dug.length || 1)];
    else {
      const levels = tileLevels(map);
      const high: Tile[] = [];
      for (let y = 0; y < SIZE; y++)
        for (let x = 0; x < SIZE; x++)
          if (levels[y * SIZE + x] >= floorLevel(op.floor) + TUNNEL_COVER) high.push({ x, y });
      start = high[op.n % (high.length || 1)];
    }
    if (!start) return { ok: false };
    const tiles = Array.from({ length: op.len }, (_, i) => ({
      x: start.x + DIR_DX[DIRS[op.dir]] * i,
      y: start.y + DIR_DY[DIRS[op.dir]] * i,
    }));
    const c = builder.checkDig(tiles, op.floor);
    return { ok: builder.dig(tiles, op.floor), cost: c.cost.money ?? 0 };
  }
  if (op.kind === 'ramp') {
    const dug = dugTiles(under);
    if (!dug.length) return { ok: false };
    const from = dug[op.n % dug.length];
    const c = builder.checkRamp(from, DIRS[op.dir], op.rise);
    return { ok: builder.ramp(from, DIRS[op.dir], op.rise), cost: c.cost.money ?? 0 };
  }
  if (op.kind === 'ground') {
    const dug = dugTiles(under);
    const at = dug.length ? dug[op.n % dug.length] : { x: SIZE >> 1, y: SIZE >> 1 };
    const tiles: Tile[] = [];
    for (let y = 0; y < op.h; y++)
      for (let x = 0; x < op.w; x++) tiles.push({ x: at.x + op.dx + x, y: at.y + op.dy + y });
    const inside = tiles.filter((t) => t.x >= 0 && t.y >= 0 && t.x < SIZE && t.y < SIZE);
    const c = builder.checkGround(inside, op.delta);
    return { ok: builder.reshapeGround(inside, op.delta), cost: c.cost.money ?? 0 };
  }
  const where = [...dugTiles(under), ...under.toJSON().cuts.map(([x, y]) => ({ x, y }))];
  if (!where.length) return { ok: false };
  const t = where[op.n % where.length];
  return { ok: builder.fillDug(t.x, t.y) };
}

/** Every dug tile whose ground stands under its bed + TUNNEL_COVER, one line each. */
function coverViolations({ map, under }: World): string[] {
  const levels = tileLevels(map);
  return under
    .toJSON()
    .dug.filter(([x, y, bed]) => levels[y * SIZE + x] < bed + TUNNEL_COVER)
    .map(([x, y, bed]) => `dug ${x},${y} bed ${bed} has ground ${levels[y * SIZE + x]}`);
}

/** Every broken rule of the store but the cover: levels, one floor to a tile, portals. */
function storeViolations({ under }: World): string[] {
  const out: string[] = [];
  const json = under.toJSON();
  const dugKeys = new Set<number>();
  for (const [x, y, bed] of json.dug) {
    const k = y * SIZE + x;
    if (dugKeys.has(k)) out.push(`${x},${y} is dug on two floors`);
    dugKeys.add(k);
    if (bed < 0 || bed > floorLevel(MAX_FLOOR)) out.push(`dug ${x},${y} bed ${bed} out of range`);
  }
  for (const [x, y] of json.cuts) if (dugKeys.has(y * SIZE + x)) out.push(`${x},${y} dug and cut`);
  for (const p of json.portals) {
    const name = `portal ${p.x},${p.y},${p.face} floor ${p.floor}`;
    if (under.floorAt(p.x, p.y) !== p.floor)
      out.push(`${name}: its tile is dug at ${under.floorAt(p.x, p.y)}`);
  }
  return out;
}

/** Every portal whose face is not a cut at its floor or ground at or below it, one line each. */
function portalFaceViolations({ map, under }: World): string[] {
  const out: string[] = [];
  const levels = tileLevels(map);
  for (const p of under.toJSON().portals) {
    const name = `portal ${p.x},${p.y},${p.face} floor ${p.floor}`;
    const f = { x: p.x + FACE_STEP[p.face].x, y: p.y + FACE_STEP[p.face].y };
    if (f.x < 0 || f.y < 0 || f.x >= SIZE || f.y >= SIZE) {
      out.push(`${name} looks off the map`);
      continue;
    }
    const cut = under.cutAt(f.x, f.y),
      ground = levels[f.y * SIZE + f.x];
    if (!(cut === p.floor || (cut === undefined && ground <= p.floor)))
      out.push(`${name} faces ${f.x},${f.y}: cut at ${cut}, ground ${ground}`);
    if (under.isDug(f.x, f.y)) out.push(`${name} faces a dug tile`);
  }
  return out;
}

/** Every dug tile at a level no room has that lies on no whole ramp (a stub), one line each. */
function stubViolations({ under }: World): string[] {
  return under
    .toJSON()
    .dug.filter(([x, y, bed]) => bed % FLOOR_LEVELS && !under.rampAt(x, y))
    .map(([x, y, bed]) => `dug ${x},${y} bed ${bed} is no room and on no whole ramp`);
}

/** Whole ramps in the store: rooms 4 levels apart, the tiles between at `rampRise` steps. */
function rampViolations({ under }: World): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const [x, y, bed] of under.toJSON().dug) {
    if (bed % FLOOR_LEVELS === 0) continue;
    const r = under.rampAt(x, y);
    if (!r) continue;
    const id = `${r.from.x},${r.from.y}>${r.to.x},${r.to.y}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const run = [r.from, ...r.tiles, r.to].map((t) => under.floorAt(t.x, t.y)!);
    const a = run[0],
      b = run[run.length - 1],
      sign = Math.sign(b - a);
    if (Math.abs(b - a) !== FLOOR_LEVELS || a % FLOOR_LEVELS || b % FLOOR_LEVELS)
      out.push(`ramp ${id} rooms at ${a} and ${b}`);
    if (run.length !== RAMP_LENGTH) out.push(`ramp ${id} has ${run.length} tiles`);
    run.forEach((v, i) => {
      if (v !== a + sign * rampRise(i)) out.push(`ramp ${id} tile ${i} at ${v}`);
      if (i && (v - run[i - 1]) * sign < 0) out.push(`ramp ${id} falls at tile ${i}`);
      if (i && Math.abs(v - run[i - 1]) > 1) out.push(`ramp ${id} jumps at tile ${i}`);
    });
  }
  return out;
}

const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
const STEPS = 40;

describe('tunnel invariants over random sequences of Drill, Ramp, Raise, Lower and back-fill', () => {
  beforeEach(() => {
    Object.assign(rules, DEFAULT_RULES);
  });

  /** A sequence of ops on the hills of its own seed; the hills' seed is part of the case. */
  type Case = { seed: number; ops: Op[] };
  const gen = (rng: Rng): Case => ({
    seed: rng.int(1, 1_000_000),
    ops: Array.from({ length: STEPS }, () => genOp(rng)),
  });
  const shrink = (c: Case) => [...shrinkArray(c.ops)].map((ops) => ({ seed: c.seed, ops }));
  const worldOf = (seed: number) => world(hills(new Rng(seed)));
  const opts = { seeds: SEEDS, shrink, format: (c: Case) => JSON.stringify(c) };

  /** Replay a case, checking `check` after each step; throws at the first thing broken. */
  const holds = (check: (w: World) => string[]) => (c: Case) => {
    const w = worldOf(c.seed);
    for (const [i, op] of c.ops.entries()) {
      const before = snapshot(w),
        money = w.economy.money;
      const { ok, cost } = run(w, op);
      const at = `step ${i} ${JSON.stringify(op)} ${ok ? 'done' : 'refused'}`;
      if (!ok && snapshot(w) !== before) throw new Error(`${at}: a refused step changed things`);
      if (!ok && w.economy.money !== money) throw new Error(`${at}: a refused step charged`);
      if (ok && op.kind !== 'fill' && money - w.economy.money !== cost)
        throw new Error(`${at}: charged ${money - w.economy.money}, its check said ${cost}`);
      const broken = check(w);
      if (broken.length) throw new Error(`${at}: ${broken.slice(0, 3).join('; ')}`);
    }
  };

  it('keeps the cover over every dug tile, a refused step changing and charging nothing', () => {
    forAll(gen, holds(coverViolations), opts);
  });

  it('keeps levels, ramps, one floor to a tile and portals consistent', () => {
    forAll(
      gen,
      holds((w) => [...storeViolations(w), ...rampViolations(w)]),
      opts,
    );
  });

  // FINDING (#736): a Drill on floor 0 whose drag crosses a cut made for another floor (a floor-1
  // cut, bed 4) leaves portals on floor 0 looking out at it: `kindsOf` calls any cut a cut, but
  // `leadsOut` says a cut at another bed is no way out. Remove `.fails` when it is fixed.
  it.fails('every portal faces a cut at its floor or ground at or below it', () => {
    forAll(gen, holds(portalFaceViolations), opts);
  });

  // FINDING (#736): `Builder.fillDug` takes a ramp whole when asked for one of its six own tiles,
  // but a back-fill of a ramp's end room (no track on it) takes that room alone and leaves the six
  // ramp tiles with one room: a stub, no longer a ramp (`rampAt` is undefined). Spec section 4
  // says no stub is left. Remove `.fails` when it is fixed.
  it.fails('a back-fill leaves no stub of a ramp', () => {
    forAll(gen, holds(stubViolations), opts);
  });

  it('is not vacuous: every kind of step is accepted, on upper floors too, in these seeds', () => {
    const done = { drill: 0, ramp: 0, raise: 0, lower: 0, fill: 0, upper: 0, portal: 0, floor3: 0 };
    for (const c of SEEDS.map((s) => gen(new Rng(s)))) {
      const w = worldOf(c.seed);
      for (const op of c.ops) {
        if (!run(w, op).ok) continue;
        if (op.kind === 'drill') done.drill++;
        else if (op.kind === 'ramp') done.ramp++;
        else if (op.kind === 'fill') done.fill++;
        else if (op.delta > 0) done.raise++;
        else done.lower++;
      }
      const { dug, portals } = w.under.toJSON();
      if (dug.some(([, , f]) => f >= FLOOR_LEVELS)) done.upper++;
      if (dug.some(([, , f]) => f === floorLevel(MAX_FLOOR))) done.floor3++;
      if (portals.some((p) => p.floor >= FLOOR_LEVELS)) done.portal++;
    }
    for (const [kind, n] of Object.entries(done)) expect(n, kind).toBeGreaterThan(0);
  });

  it('saves a random store and its ground, and a load keeps the cover and the store', () => {
    forAll(
      gen,
      (c) => {
        const w = worldOf(c.seed);
        for (const op of c.ops) run(w, op);
        const text = JSON.stringify(w.under.toJSON());
        const back = Underground.fromJSON(JSON.parse(text), SIZE, SIZE);
        expect(JSON.stringify(back.toJSON())).toBe(text);
        // a load puts the saved ground on a map that has only its generated plane
        const fresh = worldOf(c.seed);
        const plane = JSON.stringify(groundLevelToJSON(w.map.groundLevel, SIZE));
        restoreGround(fresh.map, {
          groundLevel: JSON.parse(plane),
          groundTerrain: groundTerrainToJSON(w.builder.terrainEdits, SIZE),
        });
        expect(JSON.stringify(groundLevelToJSON(fresh.map.groundLevel, SIZE))).toBe(plane);
        expect(coverViolations({ ...fresh, under: back })).toEqual([]);
      },
      opts,
    );
  });
});

describe('Lower under a floor', () => {
  beforeEach(() => {
    Object.assign(rules, DEFAULT_RULES);
  });

  for (let floor = 0; floor <= MAX_FLOOR; floor++) {
    it(`refuses to take the cover of floor ${floor}, listing the tile, and changes nothing`, () => {
      const need = floorLevel(floor) + TUNNEL_COVER;
      // ground one over the cover, a slope of 4 a tile down to the border
      const w = world((x, y) => Math.min(need + 1, 4 * Math.min(x, y, SIZE - 1 - x, SIZE - 1 - y)));
      const row = Array.from({ length: 5 }, (_, i) => ({ x: 9 + i, y: 12 }));
      expect(w.builder.dig(row, floor), `dig on floor ${floor}`).toBe(true);
      const t = row[2];
      // down to the cover is allowed...
      expect(w.builder.reshapeGround([t], -1)).toBe(true);
      expect(tileLevels(w.map)[t.y * SIZE + t.x]).toBe(need);
      expect(storeViolations(w)).toEqual([]);
      // ...and no lower, for that tile alone or in a drag with tiles that could go
      const before = snapshot(w);
      for (const tiles of [[t], row]) {
        const c = w.builder.checkGround(tiles, -1);
        expect(c.ok).toBe(false);
        expect(c.refused).toContainEqual(t);
        expect(c.cost).toEqual({});
        expect(w.builder.reshapeGround(tiles, -1)).toBe(false);
        expect(snapshot(w)).toBe(before);
      }
      expect(coverViolations(w)).toEqual([]);
    });
  }
});

describe('a stacked store in a save', () => {
  beforeEach(() => {
    Object.assign(rules, DEFAULT_RULES);
  });

  /** Ground by distance `d` from the border: 0, 1, 2, 3, 7, 11, 15, then 16, so every floor has cover. */
  const ring = (x: number, y: number) =>
    [0, 1, 2, 3, 7, 11, 15, 16][Math.min(7, x, y, SIZE - 1 - x, SIZE - 1 - y)];

  /** Rooms on all four floors with portals and cuts, and a ramp from each floor up to the next. */
  function stacked() {
    const w = world(ring);
    const row = (y: number, from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, i) => ({ x: from + i, y }));
    // each row of rooms comes out of the slope at its west end
    expect(w.builder.dig(row(12, 1, 9), 0), 'floor 0').toBe(true);
    expect(w.builder.dig(row(4, 4, 11), 1), 'floor 1').toBe(true);
    expect(w.builder.dig(row(5, 5, 12), 2), 'floor 2').toBe(true);
    expect(w.builder.dig(row(6, 6, 13), 3), 'floor 3').toBe(true);
    // a ramp up from floor 0 to 1 to 2 to 3, in the high ground inside
    expect(w.builder.dig([{ x: 8, y: 10 }], 0), 'a room to start from').toBe(true);
    expect(w.builder.ramp({ x: 8, y: 10 }, DIRS[1], 1), 'ramp 0 to 1').toBe(true);
    expect(w.builder.ramp({ x: 15, y: 10 }, DIRS[2], 1), 'ramp 1 to 2').toBe(true);
    expect(w.builder.ramp({ x: 15, y: 17 }, DIRS[3], 1), 'ramp 2 to 3').toBe(true);
    return w;
  }

  it('holds rooms, ramps, cuts and portals on several floors', () => {
    const w = stacked();
    const { dug, cuts, portals } = w.under.toJSON();
    expect(new Set(dug.map(([, , f]) => f))).toEqual(
      new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]),
    );
    expect(new Set(cuts.map(([, , f]) => f))).toContain(0);
    expect(new Set(portals.map((p) => p.floor))).toEqual(new Set([0, 4, 8, 12]));
    expect(storeViolations(w)).toEqual([]);
    expect(rampViolations(w)).toEqual([]);
    expect(coverViolations(w)).toEqual([]);
  });

  it('round-trips toJSON -> fromJSON -> toJSON identically', () => {
    const { under } = stacked();
    const text = JSON.stringify(under.toJSON());
    const back = Underground.fromJSON(JSON.parse(text), SIZE, SIZE);
    expect(JSON.stringify(back.toJSON())).toBe(text);
    expect(JSON.stringify(Underground.fromJSON(back.toJSON(), SIZE, SIZE).toJSON())).toBe(text);
    for (const t of dugTiles(under)) expect(back.floorAt(t.x, t.y)).toBe(under.floorAt(t.x, t.y));
    expect(back.toJSON().portals).toEqual(under.toJSON().portals);
  });

  it('a load keeps the ground over every dug tile on every floor', () => {
    const w = stacked();
    const fresh = world(ring);
    restoreGround(fresh.map, {
      groundLevel: JSON.parse(JSON.stringify(groundLevelToJSON(w.map.groundLevel, SIZE))),
    });
    expect(coverViolations({ ...fresh, under: w.under })).toEqual([]);
  });
});

describe('load repair keeps the ground over a dug tile on every floor', () => {
  for (let floor = 0; floor <= MAX_FLOOR; floor++) {
    it(`floor ${floor}, over rock and a mountain, under track and decor`, () => {
      for (const terrain of [Terrain.Rock, Terrain.Mountain]) {
        const map = emptyMap(7, 9, 9, terrain);
        const under = new Underground(9, 9);
        under.dig(4, 4, floorLevel(floor));
        under.dig(5, 4, floorLevel(floor));
        const built = {
          track: [[4, 4, 'straight', 0, 'branch']] as never,
          stations: [],
          underground: under.toJSON(),
        };
        const at = (x: number, y: number) => (r: { x: number; y: number }) =>
          r.x === x && r.y === y;
        expect(repairBuiltTiles(map, built).filter(at(4, 4))).toEqual([]);
        const decor = { ...built, decor: [[5, 4, 'water_tower', 0]] } as never;
        expect(repairBuiltTiles(map, decor).filter(at(5, 4))).toEqual([]);
        // the same piece on stone nobody dug is the repair's, so this would notice a repair gone
        const open = { ...built, decor: [[2, 4, 'water_tower', 0]] } as never;
        expect(repairBuiltTiles(map, open).some(at(2, 4))).toBe(true);
      }
    });
  }
});
