import { describe, expect, it } from 'vitest';
import {
  CANYON_APART,
  CANYON_RADIUS,
  SMALL_RADIUS,
  buildCanyon,
  canyonSites,
  type Canyon,
  type CanyonGround,
} from './canyon';
import { generateMap } from './mapgen';
import { Biome, Terrain, type GameMap } from './tiles';

const R = CANYON_RADIUS;
const WALLS = [3, 3] as const;
const IDS = Array.from({ length: 40 }, (_, k) => 1 + k * 977);
const open: CanyonGround = { free: () => true, water: () => false };
/** A river two tiles wide that winds through the middle. */
const river = (wx: number, wy: number) => Math.abs(wy - Math.round(4 * Math.sin(wx / 7))) <= 0;
const riverGround: CanyonGround = {
  free: () => true,
  water: (x, y) => river(x, y) || river(x, y - 1),
};
const build = (id: number, g: CanyonGround = open) =>
  buildCanyon({ x: 0, y: 0, id, r: R }, WALLS, g);

/** The tiles of `c` reached from its border over tiles that are `is`. */
function flood(c: Canyon, is: (n: number) => boolean) {
  const { size } = c;
  const seen = new Uint8Array(size * size);
  const queue: number[] = [];
  const go = (n: number) => {
    if (!seen[n] && is(n)) {
      seen[n] = 1;
      queue.push(n);
    }
  };
  for (let i = 0; i < size; i++)
    for (const n of [i, size * (size - 1) + i, i * size, i * size + size - 1]) go(n);
  for (let head = 0; head < queue.length; head++) {
    const k = queue[head];
    const x = k % size;
    if (x > 0) go(k - 1);
    if (x < size - 1) go(k + 1);
    if (k >= size) go(k - size);
    if (k + size < size * size) go(k + size);
  }
  return seen;
}

describe('a canyon system', () => {
  it('stands in two steps of three levels, at most six', () => {
    for (const id of IDS) {
      const c = build(id);
      const counts = [0, 0, 0, 0, 0, 0, 0];
      for (const v of c.levels) counts[v]++;
      expect(counts[1] + counts[2] + counts[4] + counts[5], `id ${id}`).toBe(0);
      expect(counts[3], `id ${id}`).toBeGreaterThan(30);
      expect(counts[6], `id ${id} top`).toBeGreaterThan(30);
      for (let i = 0; i < c.levels.length; i++) {
        if ((i + 1) % c.size)
          expect(Math.abs(c.levels[i] - c.levels[i + 1])).toBeLessThanOrEqual(3);
        if (i + c.size < c.levels.length)
          expect(Math.abs(c.levels[i] - c.levels[i + c.size])).toBeLessThanOrEqual(3);
      }
    }
  });

  it('is country more often than gorge', () => {
    const kinds = IDS.map((id) => build(id).kind);
    const country = kinds.filter((k) => k === 'country').length;
    const gorge = kinds.filter((k) => k === 'gorge').length;
    expect(country + gorge).toBe(IDS.length);
    expect(gorge).toBeGreaterThan(3);
    expect(country).toBeGreaterThan(gorge);
  });

  it('has a broad floor from one side through to the other', () => {
    for (const id of IDS) {
      const c = build(id);
      const mid = (c.size - 1) / 2;
      // the middles of the floor's rounds: five across in a gorge, three in country
      const wide = (n: number) => {
        const x = n % c.size;
        const y = (n - x) / c.size;
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++) {
            // past a butte of canyon country a narrower way is left
            if (dx * dx + dy * dy > (c.kind === 'gorge' ? 6 : 2)) continue;
            const a = x + dx;
            const b = y + dy;
            if (a >= 0 && b >= 0 && a < c.size && b < c.size && c.levels[b * c.size + a])
              return false;
          }
        return true;
      };
      const inner = (n: number) =>
        Math.hypot((n % c.size) - mid, Math.floor(n / c.size) - mid) < R * 0.6;
      // inside the middle of the disk, one piece of wide floor runs out on two far sides
      const seen = new Uint8Array(c.levels.length);
      let through = false;
      for (let i = 0; i < seen.length && !through; i++) {
        if (seen[i] || !inner(i) || !wide(i)) continue;
        const queue = [i];
        seen[i] = 1;
        for (let head = 0; head < queue.length; head++)
          // to the eight tiles round it: a slanting floor steps from corner to corner
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const n = queue[head] + dy * c.size + dx;
              if (!seen[n] && inner(n) && wide(n)) {
                seen[n] = 1;
                queue.push(n);
              }
            }
        const xs = queue.map((n) => n % c.size);
        const ys = queue.map((n) => Math.floor(n / c.size));
        through =
          Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) > R;
      }
      expect(through, `id ${id} ${c.kind}`).toBe(true);
    }
  });

  it('shuts no floor in, whatever the ground takes out of it', () => {
    for (const id of IDS) {
      // ground with holes, and pools that lie inside the high ground
      const g: CanyonGround = {
        free: (x, y) => (x * 7 + y * 13 + id) % 97 !== 0,
        water: (x, y) => Math.hypot(x - 9, y - 9) < 2 || Math.hypot(x + 11, y + 6) < 2,
      };
      const c = build(id, g);
      const seen = flood(c, (n) => !c.levels[n]);
      let shut = 0;
      for (let i = 0; i < seen.length; i++) if (!c.levels[i] && !seen[i]) shut++;
      expect(shut, `id ${id}`).toBe(0);
    }
  });

  it('follows a river with two dry tiles and high ground on both sides of it', () => {
    for (const id of IDS.slice(0, 12)) {
      const c = build(id, riverGround);
      expect(c.kind).toBe('river');
      let north = 0;
      let south = 0;
      for (let j = 0; j < c.size; j++)
        for (let i = 0; i < c.size; i++) {
          if (!c.levels[j * c.size + i]) continue;
          const wx = c.x + i;
          const wy = c.y + j;
          for (let dy = -2; dy <= 2; dy++)
            for (let dx = -2; dx <= 2; dx++)
              expect(riverGround.water(wx + dx, wy + dy)).toBe(false);
          if (wy < -6) north++;
          if (wy > 6) south++;
        }
      expect(north, `id ${id}`).toBeGreaterThan(100);
      expect(south, `id ${id}`).toBeGreaterThan(100);
    }
  });
});

describe('a small river canyon', () => {
  it('is a river canyon with high ground on both banks', () => {
    for (const id of IDS.slice(0, 12)) {
      const c = buildCanyon({ x: 0, y: 0, id, r: SMALL_RADIUS }, WALLS, riverGround);
      expect(c.kind).toBe('river');
      expect(c.size).toBe(2 * SMALL_RADIUS + 3);
      let north = 0;
      let south = 0;
      for (let k = 0; k < c.levels.length; k++) {
        if (!c.levels[k]) continue;
        const wy = c.y + Math.floor(k / c.size);
        if (wy < -5) north++;
        if (wy > 5) south++;
      }
      expect(north, `id ${id}`).toBeGreaterThan(25);
      expect(south, `id ${id}`).toBeGreaterThan(25);
    }
  });

  it('lies only where a river runs, clear of the big systems', () => {
    const wet = (_: number, y: number) => ((y % 90) + 90) % 90 < 2;
    const narrow = (x: number, y: number) => (Math.sin(x / 23) + Math.cos(y / 19) > 0.4 ? 1 : 0);
    const sites = canyonSites(-500, -500, 500, 500, 5, narrow, wet);
    const small = sites.filter((s) => s.r === SMALL_RADIUS);
    expect(small.length).toBeGreaterThan(5);
    for (const a of small) {
      expect(Math.abs(((((a.y + 45) % 90) + 90) % 90) - 46)).toBeLessThanOrEqual(10);
      for (const b of sites)
        if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r + 2);
    }
    expect(canyonSites(-200, -200, 200, 200, 5, narrow).every((s) => s.r === R)).toBe(true);
  });
});

describe('where the canyon systems lie', () => {
  const room = (x: number, y: number) => (Math.sin(x / 40) + Math.cos(y / 33) > -0.3 ? 1 : 0);

  it('reads the same from any window', () => {
    const whole = canyonSites(-400, -400, 400, 400, 5, room);
    const part = canyonSites(-60, 10, 170, 200, 5, room);
    expect(whole.length).toBeGreaterThan(20);
    expect(part.length).toBeGreaterThan(0);
    expect(part).toEqual(whole.filter((s) => s.x >= -60 && s.x <= 170 && s.y >= 10 && s.y <= 200));
  });

  it('keeps two systems apart, and off ground with no room', () => {
    const sites = canyonSites(-400, -400, 400, 400, 5, room);
    for (const a of sites) {
      expect(room(a.x, a.y)).toBe(1);
      for (const b of sites)
        if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(CANYON_APART);
    }
    expect(canyonSites(-200, -200, 200, 200, 5, () => 0)).toEqual([]);
  });
});

/** Seeds whose 224 x 224 world has a canyon system: dry ones and river ones. */
const SEEDS = [777, 24, 46, 9, 19];
const SIZE = { w: 224, h: 224, originX: -64, originY: -64 };

describe('the canyons of a generated world', () => {
  const made = new Map<number, [GameMap, GameMap]>();
  const world = (seed: number) => {
    let m = made.get(seed);
    if (!m)
      made.set(seed, (m = [generateMap(seed, SIZE, undefined, null), generateMap(seed, SIZE)]));
    return m;
  };

  it('change nothing off the mesa', () => {
    for (const seed of SEEDS) {
      const [before, after] = world(seed);
      let moved = 0;
      for (let i = 0; i < after.w * after.h; i++) {
        if (after.climate![i] === Biome.Mesa) continue;
        for (const k of ['terrain', 'biome', 'climate', 'generatedLevel'] as const)
          if (before[k]![i] !== after[k]![i]) moved++;
      }
      expect(moved, `seed ${seed}`).toBe(0);
    }
  }, 60_000);

  it('shut no floor of the mesa in', () => {
    for (const seed of SEEDS) {
      const [before, after] = world(seed);
      const { w, h } = after;
      // whether the mesa raised tile n
      const wall = (n: number) =>
        after.climate![n] === Biome.Mesa && after.generatedLevel![n] > before.generatedLevel![n];
      const seen = new Uint8Array(w * h);
      const queue: number[] = [];
      for (let i = 0; i < w * h; i++) {
        const x = i % w;
        const edge = x === 0 || x === w - 1 || i < w || i >= w * (h - 1);
        if (!wall(i) && (edge || after.climate![i] !== Biome.Mesa)) {
          seen[i] = 1;
          queue.push(i);
        }
      }
      for (let head = 0; head < queue.length; head++) {
        const k = queue[head];
        for (const n of [k % w ? k - 1 : -1, (k + 1) % w ? k + 1 : -1, k - w, k + w])
          if (n >= 0 && n < w * h && !seen[n] && !wall(n)) {
            seen[n] = 1;
            queue.push(n);
          }
      }
      let shut = 0;
      for (let i = 0; i < w * h; i++)
        if (!seen[i] && !wall(i) && after.terrain[i] !== Terrain.Water) shut++;
      expect(shut, `seed ${seed}`).toBe(0);
    }
  }, 60_000);

  it('are the same on a grown map', () => {
    for (const seed of [24, 46]) {
      const [, small] = world(seed);
      const big = generateMap(seed, { w: 288, h: 288, originX: -96, originY: -96 });
      let moved = 0;
      for (let y = 0; y < small.h; y++)
        for (let x = 0; x < small.w; x++) {
          const i = y * small.w + x;
          const j = (y + 32) * big.w + x + 32;
          for (const k of ['terrain', 'biome', 'climate', 'generatedLevel'] as const)
            if (small[k]![i] !== big[k]![j]) moved++;
        }
      expect(moved, `seed ${seed}`).toBe(0);
    }
  }, 60_000);
});
