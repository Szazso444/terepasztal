// Invariants of track wear (issue #779): what health may do, what a repair restores, how a train
// behaves on a failed piece and how a route treats one. Generated from seeded `Rng` streams, with
// the seed in every failure message. These do not pin numbers; they state what must hold for any
// input of the class. The fixtures follow `wearFailure.test.ts`. The audio module is a no-op under
// Node (see `src/testing/simWorld.ts`), so it needs no mock.

import { beforeEach, describe, expect, it } from 'vitest';
import { Dir } from '../engine/iso';
import { Rng } from '../engine/rng';
import { content } from '../data/content';
import { findPath } from '../world/pathfinding';
import { makePiece, pieceLinks, type TrackClass, type TrackKind } from '../world/track';
import { line, simWorld, type SimWorld } from '../testing/simWorld';
import { rules, DEFAULT_RULES } from './rules';
import { Station } from './stations';
import { Train, defaultStop, type StopPlan } from './trains';
import { lineWearMul, maxHp, stateOf, wearsAtAll } from './wear';

beforeEach(() => Object.assign(rules, DEFAULT_RULES));

const SEEDS = [1, 2, 3, 7, 42, 1234, 99991, 314159];
const WEARING: TrackClass[] = ['narrow', 'branch', 'main', 'trunk'];
const DIRS = [Dir.N, Dir.E, Dir.S, Dir.W];

/** A world with one piece of each shape and line laid out apart along y 10. */
function shapes() {
  const w = simWorld({ terrain: 'grass', size: 64 });
  const list: { x: number; y: number; kind: TrackKind; cls: TrackClass }[] = [];
  let x = 4;
  for (const cls of WEARING)
    for (const kind of ['straight', 'curve', 'switch'] as TrackKind[]) {
      w.track.place(x, 10, kind, 0, cls);
      list.push({ x, y: 10, kind, cls });
      x += 4;
    }
  return { w, list };
}

describe('health never leaves its range and never rises without a repair', () => {
  for (const seed of SEEDS)
    it(`random hits and days (seed ${seed})`, () => {
      const rng = new Rng(seed);
      const { w, list } = shapes();
      const wear = w.builder.wear;
      w.track.place(60, 60, 'straight', 1, 'maglev');
      const piece = (i: number) => w.track.get(list[i].x, list[i].y)!;
      for (let step = 0; step < 400; step++) {
        const i = rng.int(0, list.length - 1);
        const before = list.map((_, j) => piece(j).wear.health);
        const op = rng.int(0, 2);
        if (op === 0) wear.hit(list[i].x, list[i].y, rng.pick(DIRS), rng.range(0, 800));
        else if (op === 1) wear.daily();
        else wear.hit(60, 60, Dir.E, 500);
        const ctx = `seed ${seed}, step ${step}, op ${op}`;
        list.forEach((_, j) => {
          const h = piece(j).wear.health;
          expect(h, ctx).toBeGreaterThanOrEqual(0);
          expect(h, ctx).toBeLessThanOrEqual(1);
          expect(h, ctx).toBeLessThanOrEqual(before[j]);
        });
        expect(w.track.get(60, 60)!.wear.health, ctx).toBe(1);
        wear.flush();
        // the unusable set is exactly the tiles of pieces at zero
        const want: number[] = [];
        for (const [k, p] of w.track.pieces) if (p.wear.health <= 0) want.push(k);
        expect(
          [...wear.unusable].sort((a, b) => a - b),
          ctx,
        ).toEqual(want.sort((a, b) => a - b));
      }
    });

  for (const seed of SEEDS)
    it(`restore and setHealth stay in range, restore never lowers (seed ${seed})`, () => {
      const rng = new Rng(seed);
      const { w, list } = shapes();
      const wear = w.builder.wear;
      for (let step = 0; step < 300; step++) {
        const s = rng.pick(list);
        const p = w.track.get(s.x, s.y)!;
        const before = p.wear.health;
        const ctx = `seed ${seed}, step ${step}`;
        const r = rng.int(0, 3);
        if (r === 0) {
          wear.restore(s.x, s.y, rng.range(-1, 2));
          expect(p.wear.health, ctx).toBeGreaterThanOrEqual(before);
        } else if (r === 1) wear.setHealth(s.x, s.y, rng.range(-3, 3));
        else if (r === 2) wear.setHealth(s.x, s.y, NaN);
        else wear.hit(s.x, s.y, Dir.E, rng.range(0, 3000));
        expect(p.wear.health, ctx).toBeGreaterThanOrEqual(0);
        expect(p.wear.health, ctx).toBeLessThanOrEqual(1);
        expect(Number.isFinite(p.wear.health), ctx).toBe(true);
      }
    });
});

describe('wear follows the rules', () => {
  it('a hit on healthy track is linear in tonnes and the global multiplier', () => {
    for (const seed of SEEDS) {
      const rng = new Rng(seed);
      for (const cls of WEARING) {
        const w = simWorld({ terrain: 'grass', size: 32 });
        w.track.place(5, 5, 'straight', 1, cls);
        const p = w.track.get(5, 5)!;
        const t = rng.range(10, 200);
        const lost = (tonnes: number) => {
          p.wear.health = 1;
          w.builder.wear.hit(5, 5, Dir.W, tonnes);
          return 1 - p.wear.health;
        };
        const one = lost(t);
        const ctx = `seed ${seed}, ${cls}, ${t} t`;
        expect(one, ctx).toBeGreaterThan(0);
        expect(lost(2 * t), ctx).toBeCloseTo(2 * one, 9);
        expect(lost(0), ctx).toBe(0);
        rules.trackWearMul = 2;
        expect(lost(t), ctx).toBeCloseTo(2 * one, 9);
        rules.trackWearMul = 0;
        expect(lost(t), ctx).toBe(0);
        rules.trackWearMul = 1;
        // the HP lost is tonnes times the per-tonne rate times the line's multiplier
        expect(one * maxHp(p), ctx).toBeCloseTo(t * rules.trackWearPerTonne * lineWearMul(cls), 9);
      }
    }
  });

  it('a degraded piece loses trackDegradedWear times what a healthy one does', () => {
    for (const seed of SEEDS) {
      const rng = new Rng(seed);
      const w = simWorld({ terrain: 'grass', size: 32 });
      w.track.place(5, 5, 'straight', 1, 'main');
      const p = w.track.get(5, 5)!;
      const tonnes = rng.range(20, 120);
      p.wear.health = 1;
      w.builder.wear.hit(5, 5, Dir.W, tonnes);
      const healthyLoss = 1 - p.wear.health;
      p.wear.health = rng.range(0.1, rules.trackDegradedAt - 0.01);
      const from = p.wear.health;
      w.builder.wear.hit(5, 5, Dir.W, tonnes);
      expect(from - p.wear.health, `seed ${seed}`).toBeCloseTo(
        healthyLoss * rules.trackDegradedWear,
        9,
      );
    }
  });

  it('time alone wears a standing piece by a bounded share a day, and never mends it', () => {
    for (const seed of SEEDS) {
      const rng = new Rng(seed);
      const w = simWorld({ terrain: 'grass', size: 32 });
      w.track.place(5, 5, 'straight', 1, rng.pick(WEARING));
      const p = w.track.get(5, 5)!;
      const daily = rules.trackTimeWear * rules.trackWearMul * Math.max(1, rules.trackDegradedWear);
      let last = p.wear.health;
      const days = rng.int(5, 400);
      for (let d = 0; d < days; d++) {
        w.builder.wear.daily();
        expect(p.wear.health, `seed ${seed}, day ${d}`).toBeLessThanOrEqual(last);
        expect(last - p.wear.health, `seed ${seed}, day ${d}`).toBeLessThanOrEqual(daily + 1e-12);
        last = p.wear.health;
      }
      expect(1 - p.wear.health, `seed ${seed}`).toBeLessThanOrEqual(days * daily + 1e-12);
    }
  });

  it('more traffic never means less wear', () => {
    for (const seed of SEEDS) {
      const rng = new Rng(seed);
      const w = simWorld({ terrain: 'grass', size: 32 });
      w.track.place(5, 5, 'straight', 1, 'branch');
      const p = w.track.get(5, 5)!;
      let last = p.wear.health;
      for (let n = 0; n < 200; n++) {
        w.builder.wear.hit(5, 5, Dir.W, rng.range(0, 150));
        expect(p.wear.health, `seed ${seed}, hit ${n}`).toBeLessThanOrEqual(last);
        last = p.wear.health;
      }
    }
  });

  it('wearsAtAll holds exactly for pieces with no maglev or hyperloop axis', () => {
    for (const c of ['maglev', 'hyperloop'] as TrackClass[])
      for (const o of [...WEARING, c])
        expect(wearsAtAll({ ...makePiece('crossing', 0, c), cls2: o }), `${c}+${o}`).toBe(false);
    for (const a of WEARING)
      for (const b of WEARING)
        expect(wearsAtAll({ ...makePiece('crossing', 0, a), cls2: b }), `${a}+${b}`).toBe(true);
  });
});

describe('repair restores every tile of a piece', () => {
  for (const kind of ['curve', 'switch', 'straight'] as TrackKind[])
    for (const cls of WEARING)
      it(`${cls} ${kind}: failing and mending from any tile reaches the whole footprint`, () => {
        const w = simWorld({ terrain: 'grass', size: 32 });
        const g = w.track;
        // a neighbour that must stay as it was
        g.place(20, 20, 'straight', 1, cls);
        g.get(20, 20)!.wear.health = 0.42;
        const tiles = g.place(8, 8, kind, 0, cls);
        const wear = w.builder.wear;
        const key = (t: { x: number; y: number }) => g.key(t.x, t.y);
        const unit = g.unitTiles(8, 8);
        expect(unit.map(key).sort()).toEqual(tiles.map(key).sort());
        for (const from of unit) {
          wear.setHealth(8, 8, 0);
          for (const t of unit) {
            expect(g.get(t.x, t.y)!.wear.health).toBe(0);
            expect(wear.unusable.has(key(t))).toBe(true);
          }
          const v = g.version;
          wear.restore(from.x, from.y, 1);
          expect(g.version, 'mending a failed piece tells the trains').toBeGreaterThan(v);
          for (const t of unit) {
            expect(g.get(t.x, t.y)!.wear.health, `tile ${t.x},${t.y}`).toBe(1);
            expect(stateOf(g.get(t.x, t.y)!)).toBe('healthy');
            expect(wear.unusable.has(key(t))).toBe(false);
          }
          expect(g.get(20, 20)!.wear.health).toBe(0.42);
        }
      });

  it('a partial repair of a failed piece leaves it degraded on every tile', () => {
    const w = simWorld({ terrain: 'grass', size: 32 });
    const tiles = w.track.place(8, 8, 'curve', 0, 'main');
    w.builder.wear.setHealth(8, 8, 0);
    const last = tiles[tiles.length - 1];
    w.builder.wear.restore(last.x, last.y, 0.1);
    for (const t of tiles) {
      expect(stateOf(w.track.get(t.x, t.y)!)).toBe('degraded');
      expect(w.builder.wear.unusable.has(w.track.key(t.x, t.y))).toBe(false);
    }
  });

  it('a failed switch that re-forms stays failed on every tile of its new footprint', () => {
    const w = simWorld({ terrain: 'grass', size: 32 });
    const g = w.track;
    g.place(4, 4, 'switch', 1, 'branch');
    w.builder.wear.setHealth(4, 4, 0);
    const e = g.switchExit(4, 4, 1, 'branch', 'parallel');
    g.place(e.x, e.y, 'straight', e.out === Dir.N || e.out === Dir.S ? 0 : 1, 'branch');
    g.refreshSwitchForms([e]);
    const set = w.builder.wear.unusable;
    for (const t of g.unitTiles(4, 4)) {
      expect(g.get(t.x, t.y)!.wear.health).toBe(0);
      expect(set.has(g.key(t.x, t.y))).toBe(true);
    }
  });
});

// ---- trains -------------------------------------------------------------------------------

const ROW = 20;
const GDT = 0.05;
const CRAWL = () => rules.trackCrawlSpeed + 1e-9;
const call = (s: Station): StopPlan => ({ ...defaultStop(s.id), waitFull: false });

function quarry(w: SimWorld, x: number) {
  const st = new Station('quarry', x, ROW - 1);
  w.builder.stations.push(st);
  return st;
}
function placed(w: SimWorld, x: number, entry: Dir, stop: Station, loco: string, units = 1) {
  const def = content.locomotives.find((d) => d.id === loco)!;
  const t = new Train(Array.from({ length: units }, (_, i) => ({ uid: i + 1, level: 0, def })));
  expect(t.spawnAt(w.track, x, ROW, entry)).toBe(true);
  t.schedule = [call(stop)];
  t.oil = t.oilCap;
  w.fleet.trains.push(t);
  expect(t.dispatch(w.track, w.builder, w.map)).toBe(true);
  t.onPathReady({ builder: w.builder });
  return t;
}
function fail(w: SimWorld, ...tiles: [number, number][]) {
  for (const [x, y] of tiles) {
    const p = w.track.get(x, y)!;
    p.wear.health = 1e-9;
    w.builder.wear.hit(x, y, p.links[0][0], 100);
    expect(stateOf(p)).toBe('unusable');
  }
  w.builder.wear.flush();
}
function clock(w: SimWorld) {
  let now = 0;
  return {
    until(done: () => boolean, seconds: number, each?: () => void) {
      for (let i = 0; i < seconds / GDT && !done(); i++) {
        w.fleet.tick(GDT, (now += GDT));
        each?.();
      }
      return done();
    },
  };
}
const onFailed = (w: SimWorld, t: Train) =>
  t.occupancyKeys(w.track.w).some((k) => w.builder.wear.unusable.has(k));

describe('a train on a piece that fails crawls', () => {
  for (const seed of SEEDS)
    it(`never above the crawl speed, never dead, never jumping (seed ${seed})`, () => {
      const rng = new Rng(seed);
      const units = rng.int(1, 3);
      const w = simWorld({ terrain: 'grass', size: 64 });
      line(w, 4, ROW, 56);
      const st = quarry(w, 6);
      const t = placed(w, 50, Dir.E, st, 'f7', units);
      const c = clock(w);
      // let it get up to speed, then fail a piece it stands on, head or tail
      c.until(() => t.headTile!.x <= 36 - rng.int(0, 6), 60);
      expect(t.speed, `seed ${seed}`).toBeGreaterThan(CRAWL());
      const keys = t.occupancyKeys(w.track.w);
      const at = rng.pick(keys) % w.track.w;
      fail(w, [at, ROW]);
      let prev = t.headTile!;
      let ticksOn = 0;
      const ctx = `seed ${seed}, ${units} units, failed x ${at}`;
      c.until(
        () => ticksOn > 0 && !onFailed(w, t),
        120,
        () => {
          const h = t.headTile!;
          // no teleport: the head moves at most one tile in a step
          expect(Math.abs(h.x - prev.x) + Math.abs(h.y - prev.y), ctx).toBeLessThanOrEqual(1);
          prev = h;
          if (!onFailed(w, t)) return;
          ticksOn++;
          // a second of braking is allowance enough; after that it crawls, and it never stands
          if (ticksOn > 20) {
            expect(t.speed, `${ctx}: over the crawl speed`).toBeLessThanOrEqual(CRAWL());
            expect(t.speed, `${ctx}: stopped dead on a failed piece`).toBeGreaterThan(0);
          }
        },
      );
      expect(ticksOn, ctx).toBeGreaterThan(0);
      expect(onFailed(w, t), `${ctx}: it crawled off`).toBe(false);
    });
});

/**
 * A narrow line along ROW from x 4 to 40 with a loop south of it from a switch at x 20 to one at
 * x 30 (as in `wearFailure.test.ts`), and a narrow diesel running east from x 8 to a quarry at 36.
 */
function loopLine() {
  const w = simWorld({ terrain: 'grass', size: 64 });
  const piece = (x: number, y: number, kind: TrackKind, a: Dir, b: Dir, c?: Dir) => {
    const rot = [...Array(8).keys()].find((r) => {
      const links = pieceLinks(kind, r);
      const has = (p: Dir, q: Dir) =>
        links.some(([m, n]) => (m === p && n === q) || (m === q && n === p));
      return has(a, b) && (c === undefined || has(a, c));
    })!;
    w.track.set(x, y, makePiece(kind, rot, 'narrow'));
  };
  for (let x = 4; x <= 40; x++) if (x !== 20 && x !== 30) piece(x, ROW, 'straight', Dir.E, Dir.W);
  piece(20, ROW, 'switch', Dir.W, Dir.E, Dir.S);
  piece(30, ROW, 'switch', Dir.E, Dir.W, Dir.S);
  for (const x of [20, 30])
    for (let y = ROW + 1; y < ROW + 3; y++) piece(x, y, 'straight', Dir.N, Dir.S);
  piece(20, ROW + 3, 'curve', Dir.N, Dir.E);
  piece(30, ROW + 3, 'curve', Dir.N, Dir.W);
  for (let x = 21; x < 30; x++) piece(x, ROW + 3, 'straight', Dir.E, Dir.W);
  const def = content.locomotives.find((d) => d.gauge === 'narrow' && d.type === 'diesel')!;
  const t = placed(w, 8, Dir.W, quarry(w, 36), def.id);
  return { w, t, c: clock(w) };
}

describe('a route around a failed piece', () => {
  for (const seed of SEEDS)
    it(`takes the other way when one exists, never touching the failed tile (seed ${seed})`, () => {
      const rng = new Rng(seed);
      const { w, t, c } = loopLine();
      // a plain tile of the short way or of the loop: the other stays open
      const x = rng.int(21, 29);
      const y = rng.chance(0.5) ? ROW : ROW + 3;
      fail(w, [x, y]);
      const ctx = `seed ${seed}, failed ${x},${y}`;
      const arrived = c.until(
        () => t.state === 'loading',
        180,
        () => expect(t.headTile, ctx).not.toEqual({ x, y }),
      );
      expect(arrived, ctx).toBe(true);
    });

  for (const seed of SEEDS)
    it(`with no other way it stops short of the failed piece and goes on after the repair (seed ${seed})`, () => {
      const rng = new Rng(seed);
      const { w, t, c } = loopLine();
      // a tile of single track between the train and the quarry
      const x = rng.pick([12, 14, 16, 18, 32, 34]);
      fail(w, [x, ROW]);
      const ctx = `seed ${seed}, failed ${x}`;
      c.until(
        () => t.state === 'noRoute',
        180,
        () => expect(t.headTile, ctx).not.toEqual({ x, y: ROW }),
      );
      expect(t.state, ctx).toBe('noRoute');
      expect(t.headTile!.x, ctx).toBeLessThan(x);
      expect(onFailed(w, t), ctx).toBe(false);
      w.track.get(x, ROW)!.wear.health = 1;
      w.track.version++;
      expect(
        c.until(() => t.state === 'loading', 180),
        ctx,
      ).toBe(true);
    });

  for (const seed of SEEDS)
    it(`findPath with the train's canUse avoids failed pieces, or finds none (seed ${seed})`, () => {
      const rng = new Rng(seed);
      const { w, t } = loopLine();
      const tiles: [number, number][] = [];
      for (let i = rng.int(0, 3); i > 0; i--) {
        const x = rng.int(21, 29);
        const y = rng.chance(0.5) ? ROW : ROW + 3;
        if (!tiles.some(([a, b]) => a === x && b === y)) tiles.push([x, y]);
      }
      if (tiles.length) fail(w, ...tiles);
      const bad = new Set(tiles.map(([x, y]) => w.track.key(x, y)));
      const bothWays = tiles.some(([, y]) => y === ROW) && tiles.some(([, y]) => y !== ROW);
      const path = findPath(
        w.track,
        t.headSeg!,
        (x, y) => x === 36 && y === ROW,
        100000,
        undefined,
        t.canUse,
      );
      const ctx = `seed ${seed}, failed ${JSON.stringify(tiles)}`;
      if (bothWays) expect(path, ctx).toBeNull();
      else {
        expect(path, ctx).not.toBeNull();
        for (const s of path!) expect(bad.has(w.track.key(s.x, s.y)), ctx).toBe(false);
      }
    });
});
