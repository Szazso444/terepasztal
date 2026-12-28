import { Container, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { AtlasRegistry } from '../engine/atlas';
import { ELEV_PX, TILE_H, TILE_W } from '../engine/iso';
import { hash2 } from '../engine/rng';
import { Terrain } from '../world/tiles';
import { MAX_GROUPS, MAX_WILD, Wildlife, type WildWorld } from './wildlife';
import { beatFrame, birdLength, placeKind } from './birdFlocks';
import {
  HOME_CELL,
  MAX_V,
  MIN_V,
  apart,
  changeLeader,
  courseOf,
  headingOf,
  homeOf,
  membersOf,
  nextMood,
  passageOf,
  vPlaces,
  walkable,
  type Facts,
  type Land,
} from './wildlifeRules';
import sheets from '../../assets/source/land-plains/pieces.json';
import { GLIDE_FRAME } from '../art/wildlife';

/** A map of woods, meadows, water and rock in patches, `shift` tiles of new land on its near sides. */
function land(seed: number, size = 90, shift = 0): Land {
  const w = size + shift,
    terrain = new Uint8Array(w * w),
    biome = new Uint8Array(w * w);
  for (let y = 0; y < w; y++)
    for (let x = 0; x < w; x++) {
      const wx = x - shift,
        wy = y - shift,
        r = hash2(Math.floor(wx / 6), Math.floor(wy / 6), seed);
      terrain[y * w + x] =
        r < 0.3
          ? Terrain.Forest
          : r < 0.4
            ? Terrain.Water
            : r < 0.46
              ? Terrain.Rock
              : Terrain.Grass;
      if (r >= 0.3 && r < 0.4) biome[y * w + x] = 6;
    }
  return { w, h: w, seed, originX: -shift, originY: -shift, terrain, biome };
}

const atlas = {
  has: () => true,
  get: () => ({ texture: Texture.EMPTY, anchorX: 0.5, anchorY: 1, w: 20, h: 20 }),
} as unknown as AtlasRegistry;

/** The view of the whole map's middle. */
const viewOf = (size: number) => ({
  x: -600,
  y: (size / 2) * TILE_H - 400,
  w: 1200,
  h: 800,
});

function wild(
  m: Land,
  taken: Set<number>,
  elevation = (_x: number, _y: number) => 0,
  trunk?: (x: number, y: number) => boolean,
) {
  return new Wildlife(atlas, new Container(), m, {
    trunk,
    clear: (x, y) => x >= 0 && y >= 0 && x < m.w && y < m.h && !taken.has(y * m.w + x),
    town: () => false,
    elevation,
  });
}

const calm: WildWorld = {
  wind: { dir: { x: 1, y: 0 }, strength: 0.3 },
  night: 0,
  farness: 0,
  trains: () => [],
};

describe('where wild animals live', () => {
  it('is the same in the same world, and land bought moves no home', () => {
    const a = land(5),
      b = land(5, 90, 30);
    let found = 0;
    for (let cy = 1; cy < 4; cy++)
      for (let cx = 1; cx < 4; cx++) {
        expect(homeOf(a, cx, cy)).toEqual(homeOf(land(5), cx, cy));
        const before = homeOf(a, cx, cy);
        if (!before) continue;
        found++;
        expect(homeOf(b, cx, cy)).toEqual(before);
        expect(Math.floor(before.x / HOME_CELL)).toBe(cx);
      }
    expect(found).toBeGreaterThan(0);
  });

  it('never puts an animal on track, a building or ground it cannot stand on, and keeps them few', () => {
    let seen = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const m = land(seed),
        taken = new Set<number>();
      for (let i = 0; i < m.w; i++) {
        taken.add(40 * m.w + i);
        taken.add(i * m.w + 47);
      }
      const w = wild(m, taken),
        view = viewOf(m.w);
      for (let f = 0; f < 600; f++) {
        w.update(0.1, view, calm, 0.1);
        for (const g of w.groups.values()) {
          if (g.mood !== 'graze') continue;
          for (const a of g.animals) {
            if (a.air > 0 || a.hop >= 0) continue;
            const x = Math.round(a.x),
              y = Math.round(a.y);
            expect(taken.has(y * m.w + x), `${seed} ${a.who}`).toBe(false);
            expect(walkable(m, g.home.kind, x, y), `${seed} ${a.who}`).toBe(true);
          }
        }
      }
      expect(w.groups.size).toBeLessThanOrEqual(MAX_GROUPS);
      expect(w.count).toBeLessThanOrEqual(MAX_WILD);
      seen += w.count;
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('never lets an animal stop at a trunk, though the trees are drawn after it has come', () => {
    let looked = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const m = land(seed);
      let grown = false;
      const trunk = (x: number, y: number) =>
          grown && Math.hypot(x - Math.round(x / 3) * 3, y - Math.round(y / 3) * 3) < 0.5,
        w = wild(m, new Set(), undefined, trunk);
      for (let f = 0; f < 500; f++) {
        if (f === 8) grown = true;
        w.update(0.1, viewOf(m.w), calm, 0.1);
        if (f < 14) continue;
        for (const g of w.groups.values())
          for (const a of g.animals) {
            if (g.mood !== 'graze' || g.home.kind === 'ducks' || a.hop >= 0) continue;
            if (a.x !== a.tx || a.y !== a.ty) continue;
            expect(trunk(a.x, a.y), `${seed} ${a.who}`).toBe(false);
            looked++;
          }
      }
    }
    expect(looked).toBeGreaterThan(100);
  });

  it('never puts an animal on a bank so steep that it shows as rock face', () => {
    // terraces four tiles deep, two levels of bank between them: grass by the map, a wall to look at
    const height = (x: number) => {
        const t = ((x % 6) + 6) % 6;
        return -ELEV_PX * 2 * (Math.floor(x / 6) * 2 + Math.max(0, t - 4));
      },
      steep = (x: number) =>
        Math.max(Math.abs(height(x + 1) - height(x)), Math.abs(height(x - 1) - height(x)));
    let looked = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const m = land(seed),
        w = wild(m, new Set(), height);
      for (let f = 0; f < 400; f++) {
        w.update(0.1, viewOf(m.w), calm, 0.1);
        for (const g of w.groups.values())
          for (const a of g.animals) {
            if (g.mood !== 'graze' || g.home.kind === 'ducks' || a.air > 0) continue;
            looked++;
            // where it stops; on its way from one terrace to the next it may cross
            expect(steep(a.hx), `${seed} ${a.who} at ${a.hx}`).toBeLessThan(ELEV_PX * 1.5);
          }
      }
    }
    expect(looked).toBeGreaterThan(1000);
  });

  it('never stops two animals of a group on the same spot', () => {
    let pairs = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const m = land(seed),
        w = wild(m, new Set()),
        view = viewOf(m.w),
        was = new Map<object, string>();
      for (let f = 0; f < 4000; f++) {
        // a train comes by now and then, so they also stop in cover and on the way home
        const g0 = [...w.groups.values()][0],
          x = g0 ? g0.home.x - 2 : 0,
          y = g0 ? g0.home.y : 0,
          train = { x: ((x - y) * TILE_W) / 2, y: ((x + y) * TILE_H) / 2 },
          near = g0 !== undefined && f % 1500 > 1400;
        w.update(0.05, view, near ? { ...calm, trains: () => [train] } : calm, 0.05);
        for (const g of w.groups.values()) {
          const stopped = g.animals.filter((a) => {
            const at = `${a.x},${a.y}`,
              same = was.get(a) === at;
            was.set(a, at);
            return same && a.s.visible && !a.air;
          });
          stopped.forEach((a, i) => {
            for (const b of stopped.slice(i + 1)) {
              pairs++;
              expect(apart(a.who, a.x, a.y, b.who, b.x, b.y), `seed ${seed} step ${f}`).toBe(true);
            }
          });
        }
      }
    }
    expect(pairs).toBeGreaterThan(1000);
  }, 120_000);

  it('gives a herd more than one of each it should, the same every time', () => {
    for (let seed = 0; seed < 50; seed++) {
      const herd = membersOf('deer', seed);
      expect(herd).toEqual(membersOf('deer', seed));
      expect(herd.filter((m) => m === 'hind').length).toBeGreaterThanOrEqual(2);
      expect(herd.filter((m) => m === 'stag').length).toBeLessThanOrEqual(1);
    }
  });
});

describe('fright', () => {
  const f: Facts = { time: 0, threatened: false, arrived: false, calm: 100, patience: 30 };

  it('goes from food to a raised head, a run, cover and back', () => {
    expect(nextMood('graze', f)).toBe('graze');
    expect(nextMood('graze', { ...f, threatened: true })).toBe('alert');
    expect(nextMood('alert', { ...f, time: 1, threatened: true })).toBe('flee');
    expect(nextMood('flee', f)).toBe('flee');
    expect(nextMood('flee', { ...f, arrived: true })).toBe('hidden');
    expect(nextMood('hidden', { ...f, calm: 10 })).toBe('hidden');
    expect(nextMood('hidden', { ...f, calm: 31 })).toBe('return');
    expect(nextMood('return', { ...f, threatened: true })).toBe('flee');
    expect(nextMood('return', { ...f, arrived: true })).toBe('graze');
  });

  it('sends a group off when a train comes, and lets it back once the line is quiet', () => {
    let tried = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const m = land(seed),
        w = wild(m, new Set()),
        view = viewOf(m.w);
      w.update(0.1, view, calm, 0.1);
      const g = [...w.groups.values()].find((q) => q.animals.length);
      if (!g) continue;
      tried++;
      const x = g.home.x - 2,
        y = g.home.y,
        train = { x: ((x - y) * TILE_W) / 2, y: ((x + y) * TILE_H) / 2 };
      for (let i = 0; i < 120; i++) w.update(0.1, view, { ...calm, trains: () => [train] }, 0.1);
      expect(g.mood).toBe('hidden');
      expect(g.animals.every((a) => !a.s.visible)).toBe(true);
      for (let i = 0; i < 900; i++) w.update(0.1, view, calm, 0.1);
      expect(['return', 'graze', 'alert']).toContain(g.mood);
    }
    expect(tried).toBeGreaterThan(3);
  });

  it('flees while the game is paused, and is off with building life', () => {
    const m = land(2),
      taken = new Set<number>(),
      w = wild(m, taken),
      view = viewOf(m.w);
    w.update(0, view, calm, 0.1);
    const g = [...w.groups.values()][0];
    // something built beside the home, with the clock stopped
    taken.add((g.home.y - m.originY) * m.w + (g.home.x + 3 - m.originX));
    for (let i = 0; i < 40; i++) w.update(0, view, calm, 0.1);
    expect(['flee', 'hidden']).toContain(g.mood);
    w.enabled = false;
    w.update(0.1, view, calm, 0.1);
    expect(w.count).toBe(0);
    expect(w.birds.count).toBe(0);
  });

  it('shows nothing in the far view', () => {
    const m = land(3),
      w = wild(m, new Set());
    w.update(0.1, viewOf(m.w), { ...calm, farness: 0.6 }, 0.1);
    expect(w.count + w.birds.count).toBe(0);
  });
});

describe('a V', () => {
  it('has one leader and two arms, one of which may be longer', () => {
    for (let n = MIN_V; n <= MAX_V; n++)
      for (let left = 0; left < n; left++) {
        const p = vPlaces(n, left);
        expect(p).toHaveLength(n);
        expect(p.filter((q) => q.side === 0)).toHaveLength(1);
        expect(p.filter((q) => q.side < 0)).toHaveLength(left);
        expect(new Set(p.map((q) => `${q.back},${q.side}`)).size).toBe(n);
      }
  });

  it('keeps every bird when the leader falls back', () => {
    const order = [0, 1, 2, 3, 4, 5, 6];
    changeLeader(order, 3, true);
    expect(order).toEqual([1, 2, 3, 0, 4, 5, 6]);
    changeLeader(order, 3, false);
    expect(order).toEqual([4, 2, 3, 0, 5, 6, 1]);
    for (let left = 0; left < 7; left++) {
      changeLeader(order, left, true);
      changeLeader(order, left, false);
    }
    expect([...order].sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('is of five to seven with unlike arms, a heron flies alone or as two, small birds in a cloud', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 400; seed++) {
      const { species, way, left, places } = passageOf((i) => hash2(seed, i, 77)),
        n = places.length;
      seen.add(species);
      if (species === 'heron') expect(n).toBeLessThanOrEqual(2);
      if (species === 'duck') expect(way).toBe('cloud');
      if (way === 'v') {
        expect(['goose', 'crane']).toContain(species);
        expect(n).toBeGreaterThanOrEqual(5);
        expect(n).toBeLessThanOrEqual(7);
        expect(left).toBeGreaterThan(0);
        expect(left).not.toBe(n - 1 - left);
        // not beads on a string: along one arm a step is longer than the others
        const arm = places.filter((p) => p.side < 0 === left > n - 1 - left && p.side !== 0),
          steps = arm.map((p, i) => p.back - (arm[i - 1]?.back ?? 0));
        if (arm.length > 2) expect(Math.max(...steps) - Math.min(...steps)).toBeGreaterThan(0.5);
      } else
        places.forEach((p, i) => {
          for (const q of places.slice(i + 1))
            expect(Math.hypot(p.back - q.back, p.side - q.side)).toBeGreaterThan(0.8);
        });
    }
    expect(seen.size).toBe(4);
  });

  it('is of birds at most half as long as a horse', () => {
    // its width in assets/source/land-plains/pieces.json
    const horse = sheets.sheets
      .flatMap((s) => s.pieces as unknown[][])
      .find((p) => p?.[0] === 'horse_graze')![1] as number;
    for (const s of ['goose', 'duck', 'crane', 'heron', 'stork', 'crow', 'buzzard'] as const) {
      expect(birdLength(s), s).toBeGreaterThan(4);
      expect(birdLength(s), s).toBeLessThanOrEqual(horse / 2);
    }
  });

  it('leans its course with the wind', () => {
    const out = { x: 0, y: 0 },
      still = { ...courseOf(0, { dir: { x: 0, y: 1 }, strength: 0 }, out) },
      blown = { ...courseOf(0, { dir: { x: 0, y: 1 }, strength: 1 }, out) };
    expect(still.y).toBe(0);
    expect(blown.y).toBeGreaterThan(0.2);
    expect(Math.hypot(blown.x, blown.y)).toBeCloseTo(1);
  });

  it('turns each way of flying into a drawn heading', () => {
    expect(headingOf(0, -1)).toEqual({ h: 0, mirror: false });
    expect(headingOf(1, 0)).toEqual({ h: 4, mirror: false });
    expect(headingOf(-1, 0)).toEqual({ h: 4, mirror: true });
    expect(headingOf(0, 1)).toEqual({ h: 8, mirror: false });
  });

  it('beats through every frame and glides part of the time', () => {
    const seen = new Set<number>();
    for (let p = 0; p < 18; p += 0.05) seen.add(beatFrame(p, 0.3));
    expect([...seen].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, GLIDE_FRAME]);
  });

  it('gives each kind of country its own birds', () => {
    expect(placeKind(Terrain.Water, 5, false, 0.1)).toBe('gulls');
    expect(placeKind(Terrain.Forest, 1, false, 0.1)).toBe('crows');
    expect(placeKind(Terrain.Grass, 0, true, 0.1)).toBe('swallows');
    expect(placeKind(Terrain.Grass, 0, false, 0.3)).toBe('storks');
    expect(placeKind(-1, 0, false, 0.1)).toBeNull();
  });
});
