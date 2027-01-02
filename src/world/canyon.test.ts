import { describe, expect, it } from 'vitest';
import {
  BANK,
  BANK_NEAR,
  BOTH_BANKS,
  FLOOR_MOST,
  GAP,
  canyonLevels,
  canyonPlans,
  riverFloor,
  type CanyonPlan,
  type CanyonTiles,
  type CanyonWorld,
} from './canyon';
import { buildMap, type MapGenerator } from './chunks';
import { tileLevels } from './elevation';
import { generateMap, generateMapPlanes } from './mapgen';
import { MESA_SWITCHES, mesaRegion, type MesaSwitches } from './mesa';
import { Biome, Terrain, type GameMap } from './tiles';

/** A mesa 120 x 70 tiles round (0, 0), and a river along it where `river` says so. */
const land = (river: boolean): CanyonWorld => ({
  hot: (x, y) => (x / 60) ** 2 + (y / 35) ** 2 < 1,
  mesa: () => true,
  keepOut: () => false,
  massif: () => false,
  wash: () => false,
  wet: (x, y) => river && (y === bed(x) || y === bed(x) + 1),
  region: (w, h, ok) => mesaRegion(w, h, { x0: 0, y0: 0, x1: w, y1: h }, ok),
});
const bed = (x: number) => Math.round(5 * Math.sin(x / 11));

/** The plans of a few such worlds, the seeds that give one. */
function plans(river: boolean) {
  const out: CanyonPlan[] = [];
  for (let seed = 1; seed <= 12; seed++)
    out.push(...canyonPlans(-80, -50, 80, 50, seed, `${river} ${seed}`, land(river)));
  return out;
}

const tiles = (river: boolean): CanyonTiles => ({
  free: (x, y) => (x / 57) ** 2 + (y / 32) ** 2 < 1,
  water: land(river).wet,
});

describe('a planned canyon', () => {
  it('follows a river with walls on both banks for long enough', () => {
    const made = plans(true);
    expect(made.length).toBeGreaterThan(3);
    for (const p of made) {
      expect(['river', 'country']).toContain(p.kind);
      const lv = canyonLevels(p.x, p.y, p.w, p.h, [p], [3, 3], tiles(true));
      const water = new Uint8Array(p.w * p.h);
      for (let k = 0; k < water.length; k++)
        if (land(true).wet(p.x + (k % p.w), p.y + Math.floor(k / p.w))) water[k] = 1;
      const floor = riverFloor({ x: p.x, y: p.y, w: p.w, h: p.h, up: (k) => lv[k] > 0 }, water);
      expect(floor?.length ?? 0, `id ${p.id}`).toBeGreaterThanOrEqual(BOTH_BANKS);
    }
  });

  it('is a dry gorge where there is no river', () => {
    const made = plans(false);
    expect(made.length).toBeGreaterThan(0);
    for (const p of made) expect(p.kind).toBe('gorge');
  });

  it('keeps two dry tiles beside water, three towards the camera, and steps of three', () => {
    for (const p of plans(true)) {
      const lv = canyonLevels(p.x, p.y, p.w, p.h, [p], [3, 3], tiles(true));
      const wet = land(true).wet;
      let near = 0;
      let steep = 0;
      let top = 0;
      for (let k = 0; k < lv.length; k++) {
        if ((k + 1) % p.w && Math.abs(lv[k] - lv[k + 1]) > 3) steep++;
        if (k + p.w < lv.length && Math.abs(lv[k] - lv[k + p.w]) > 3) steep++;
        if (!lv[k]) continue;
        if (lv[k] === 6) top++;
        const x = p.x + (k % p.w);
        const y = p.y + Math.floor(k / p.w);
        for (let b = y - BANK_NEAR; b <= y + BANK; b++)
          for (let a = x - BANK_NEAR; a <= x + BANK; a++) if (wet(a, b)) near++;
      }
      expect([near, steep], `id ${p.id}`).toEqual([0, 0]);
      expect(top, `id ${p.id}`).toBeGreaterThan(100);
    }
  });

  it('reads the same from any window', () => {
    const [p] = plans(true);
    const whole = canyonLevels(p.x, p.y, p.w, p.h, [p], [3, 3], tiles(true));
    const part = canyonLevels(p.x + 31, p.y + 17, 40, 33, [p], [3, 3], tiles(true));
    for (let y = 0; y < 33; y++)
      for (let x = 0; x < 40; x++) expect(part[y * 40 + x]).toBe(whole[(y + 17) * p.w + x + 31]);
  });

  it('is planned the same from any window on its region', () => {
    const one = canyonPlans(-80, -50, 80, 50, 1, 'whole', land(true));
    const two = canyonPlans(20, 0, 30, 8, 1, 'part', land(true));
    expect(two).toEqual(one);
  });
});

/** Seeds whose 224 x 224 world has a canyon: every kind. */
const SEEDS = [9, 14, 18, 19, 21, 24, 28, 29, 44, 52, 55, 185, 243, 604];
const SIZE = { w: 224, h: 224, originX: -64, originY: -64 };

/** The author's two switches, each alone, both and neither. */
const NONE: MesaSwitches = { tiers: false, hills: false };
const TIERS: MesaSwitches = { tiers: true, hills: false };
const HILLS: MesaSwitches = { tiers: false, hills: true };
const BOTH: MesaSwitches = { tiers: true, hills: true };
const SWITCHED = [
  ['neither switch', NONE],
  ['tiers', TIERS],
  ['hills', HILLS],
  ['tiers and hills', BOTH],
] as const;

/** What a mountain's rock reads as among the walls. */
const ROCK = 255;
/** How far from a mountain's rock a hill or a wall still bends to it. */
const BY_ROCK = 7;
/**
 * With the hills switched on, which settle round the rock themselves: 4 tiles, so less is skipped
 * than without them. It counts a mountain's rock outside the mesa too, since a hill rises to meet
 * high ground on either side of the mesa's edge: without that, seed 24 has one such place, a gap
 * of floor two tiles wide where a hill meets the ground at the edge.
 */
const BY_ROCK_HILLS = 4;

/** The canyon walls of a world: the tiles the mesa raised on a canyon's plateau. */
function plateau(seed: number, on: MesaSwitches) {
  const { map: m, canyons } = generateMapPlanes(seed, SIZE, undefined, 'middle', true, on);
  // the ground before the mesa: its own hills are not the canyon's walls
  const before = generateMap(seed, SIZE, undefined, null);
  const { w, h } = m;
  const level = new Uint8Array(w * h);
  const own = new Uint8Array(w * h);
  for (const p of canyons)
    for (let j = 0; j < p.h; j++)
      for (let i = 0; i < p.w; i++) {
        const x = p.x + i - m.originX;
        const y = p.y + j - m.originY;
        if (p.ground[j * p.w + i] && x >= 0 && y >= 0 && x < w && y < h) own[y * w + x] = 1;
      }
  for (let i = 0; i < w * h; i++) {
    const v = m.generatedLevel![i];
    // walls and the hills folded into them alike: only the water's banks keep the ground's own
    if (!own[i] || m.climate![i] !== Biome.Mesa) continue;
    // a mountain's rock keeps its shape: it bounds floor, but its steps are its own
    if (m.biome[i] !== Biome.Mesa) {
      if (v) level[i] = ROCK;
      continue;
    }
    // with the hills switched on a hill is a table like any other, lowered or not
    if ((v !== 3 && v !== 6) || (!on.hills && v <= before.generatedLevel![i])) continue;
    const x = i % w;
    const y = (i - x) / w;
    let bank = false;
    for (let b = Math.max(0, y - 2); b <= Math.min(h - 1, y + 2); b++)
      for (let a = Math.max(0, x - 2); a <= Math.min(w - 1, x + 2); a++)
        bank ||= m.terrain[b * w + a] === Terrain.Water;
    if (!bank) level[i] = v;
  }
  // by a mountain's rock the ground has to meet it, and steps there are as the two leave them
  const byRock = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (m.biome[i] !== Biome.Mountain || (!on.hills && m.climate![i] !== Biome.Mesa)) continue;
    const x = i % w;
    const y = (i - x) / w;
    const r = on.hills ? BY_ROCK_HILLS : BY_ROCK;
    for (let b = Math.max(0, y - r); b <= Math.min(h - 1, y + r); b++)
      byRock.fill(1, b * w + Math.max(0, x - r), b * w + Math.min(w, x + r + 1));
  }
  return { m, canyons, level, own, byRock };
}

describe.each(SWITCHED)('the levels of a canyon stay apart in the picture, %s', (_, on) => {
  // every seed as the game is, a few with a switch on
  const seeds = on === NONE ? SEEDS : [9, 14, 24, 52, 185, 604];
  const made = seeds.map((seed) => [seed, () => plateau(seed, on)] as const);
  const known = new Map<number, ReturnType<typeof plateau>>();
  const each = (f: (seed: number, p: ReturnType<typeof plateau>) => void) => {
    for (const [seed, make] of made) {
      let p = known.get(seed);
      if (!p) known.set(seed, (p = make()));
      f(seed, p);
    }
  };

  it('has no step one tile wide between two walls', () => {
    each((seed, { m, level, byRock }) => {
      const { w, h } = m;
      let thin = 0;
      for (let y = 1; y < h - 1; y++)
        for (let x = 1; x < w - 1; x++) {
          const n = y * w + x;
          if (level[n] !== 3 || byRock[n]) continue;
          for (const d of [1, -1, w, -w]) if (level[n + d] === 6 && !level[n - d]) thin++;
        }
      expect(thin, `seed ${seed}`).toBe(0);
    });
  }, 90_000);

  it('leaves three tiles of floor or more between two walls, along a row, column or screen', () => {
    each((seed, { m, level, byRock }) => {
      const { w, h } = m;
      let narrow = 0;
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
        [1, 1],
      ])
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            if (!level[y * w + x] || byRock[y * w + x]) continue;
            for (let d = 1; d <= GAP; d++) {
              const a = x + dx * d;
              const b = y + dy * d;
              if (a >= w || b >= h) break;
              if (!level[b * w + a]) continue;
              if (d > 1 && level[y * w + x] !== ROCK && level[b * w + a] !== ROCK) narrow++;
              break;
            }
          }
      expect(narrow, `seed ${seed}`).toBe(0);
    });
  }, 90_000);

  it('has a level floor away from the water', () => {
    each((seed, { m, level }) => {
      const { w, h } = m;
      const before = generateMap(seed, SIZE, undefined, null);
      // the floor between walls: dry, not the ground's own hills, a wall within 3 tiles
      const near = (n: number, r: number, is: (k: number) => boolean) => {
        const x = n % w;
        const y = (n - x) / w;
        for (let b = Math.max(0, y - r); b <= Math.min(h - 1, y + r); b++)
          for (let a = Math.max(0, x - r); a <= Math.min(w - 1, x + r); a++)
            if (is(b * w + a)) return true;
        return false;
      };
      let raised = 0;
      let floor = 0;
      for (let i = 0; i < w * h; i++) {
        if (level[i] || m.climate![i] !== Biome.Mesa || !near(i, 3, (k) => level[k] > 0)) continue;
        if (near(i, 2, (k) => m.terrain[k] === Terrain.Water)) continue;
        if (before.generatedLevel![i] > 0 && m.generatedLevel![i] > 0) continue;
        floor++;
        if (m.generatedLevel![i]) raised++;
      }
      expect(floor, `seed ${seed}`).toBeGreaterThan(30);
      expect(raised, `seed ${seed}`).toBe(0);
    });
  }, 90_000);

  it('opens at both ends of the walled floor', () => {
    each((seed, { m, canyons, level }) => {
      const { w, h } = m;
      for (const p of canyons) {
        const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h;
        const ends = p.ends.map(([x, y]) => [x - m.originX, y - m.originY]);
        if (!ends.every(([x, y]) => inside(x, y))) continue;
        // the walled floor barred across its middle, from wall to wall
        const [[x0, y0], [x1, y1]] = ends;
        const mx = (x0 + x1) / 2;
        const my = (y0 + y1) / 2;
        const len = Math.hypot(x1 - x0, y1 - y0);
        const bar = new Set<number>();
        for (const side of [1, -1])
          for (let t = 0; t <= FLOOR_MOST; t += 0.5) {
            const a = Math.round(mx - ((y1 - y0) / len) * side * t);
            const b = Math.round(my + ((x1 - x0) / len) * side * t);
            if (!inside(a, b) || level[b * w + a]) break;
            for (const n of [b * w + a, b * w + a + 1]) bar.add(n);
          }
        // each end has its own way out to open ground
        for (const k of [0, 1]) {
          const [x, y] = ends[k];
          const open = (a: number, b: number) =>
            a === 0 ||
            b === 0 ||
            a === w - 1 ||
            b === h - 1 ||
            m.climate![b * w + a] !== Biome.Mesa ||
            Math.hypot(a - mx, b - my) > len / 2 + FLOOR_MOST;
          const queue = [y * w + x];
          const seen = new Set(queue);
          let out = false;
          for (let head = 0; head < queue.length && !out; head++) {
            const a = queue[head] % w;
            const b = (queue[head] - a) / w;
            out = open(a, b);
            for (const [i, j] of [
              [a - 1, b],
              [a + 1, b],
              [a, b - 1],
              [a, b + 1],
            ]) {
              const n = j * w + i;
              if (inside(i, j) && !seen.has(n) && !bar.has(n) && !level[n]) {
                seen.add(n);
                queue.push(n);
              }
            }
          }
          expect(out, `seed ${seed} end ${p.ends[k]}`).toBe(true);
        }
      }
    });
  }, 90_000);
});

describe('the canyons of a generated world', () => {
  const made = new Map<number, [GameMap, GameMap]>();
  const world = (seed: number) => {
    let m = made.get(seed);
    if (!m)
      made.set(seed, (m = [generateMap(seed, SIZE, undefined, null), generateMap(seed, SIZE)]));
    return m;
  };

  it('stand on every one of these seeds', () => {
    for (const seed of SEEDS)
      expect(generateMapPlanes(seed, SIZE).canyons.length, `seed ${seed}`).toBeGreaterThan(0);
  }, 90_000);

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
  }, 90_000);

  it('keep two dry tiles beside water and every step at four levels or fewer', () => {
    for (const seed of SEEDS) {
      const [before, after] = world(seed);
      const { w, h } = after;
      const lv = tileLevels(after);
      let steep = 0;
      let wet = 0;
      for (let i = 0; i < w * h; i++) {
        if ((i + 1) % w && Math.abs(lv[i] - lv[i + 1]) > 4) steep++;
        if (i + w < w * h && Math.abs(lv[i] - lv[i + w]) > 4) steep++;
        if (after.climate![i] !== Biome.Mesa) continue;
        if (after.generatedLevel![i] <= before.generatedLevel![i]) continue;
        const x = i % w;
        const y = (i - x) / w;
        for (let b = Math.max(0, y - 2); b <= Math.min(h - 1, y + 2); b++)
          for (let a = Math.max(0, x - 2); a <= Math.min(w - 1, x + 2); a++)
            if (after.terrain[b * w + a] === Terrain.Water) wet++;
      }
      expect([steep, wet], `seed ${seed}`).toEqual([0, 0]);
    }
  }, 90_000);

  it('shut no floor of the mesa in', () => {
    for (const seed of SEEDS) {
      const [before, after] = world(seed);
      const { w, h } = after;
      // whether the mesa raised tile n
      const wall = (n: number) =>
        after.climate![n] === Biome.Mesa &&
        !before.generatedLevel![n] &&
        after.generatedLevel![n] > 0;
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
        // floor: dry, and at level 0
        if (!seen[i] && !after.generatedLevel![i] && after.terrain[i] !== Terrain.Water) shut++;
      expect(shut, `seed ${seed}`).toBe(0);
    }
  }, 90_000);

  it('are the same on a grown map', () => {
    for (const seed of [185, 29]) {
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
  }, 90_000);

  it.each([
    ['with no canyons', false],
    ['with canyons and neither switch', true],
  ])(
    'meet the chunks stored before them, %s, without a step over the limit',
    (_, cut) => {
      /** The generator as it was; the chunks made now have both switches on. */
      const old: MapGenerator = (seed, params) =>
        generateMapPlanes(seed, params, undefined, 'middle', cut, NONE).map;
      expect(MESA_SWITCHES).toEqual(BOTH);
      for (const seed of [185, 29, 24]) {
        const frame = { w: 160, h: 160, originX: -32, originY: -32 };
        const first = buildMap(seed, frame, {}, old);
        // an older save loads as it was: nothing made anew, no tile moved
        const loaded = buildMap(seed, frame, first.chunks);
        expect([loaded.added, loaded.unreadable]).toEqual([[], []]);
        for (const k of ['terrain', 'biome', 'climate', 'generatedLevel'] as const)
          expect(loaded.map[k], `seed ${seed} ${k}`).toEqual(first.map[k]);
        const grown = buildMap(seed, SIZE, first.chunks);
        for (const [key, text] of Object.entries(first.chunks))
          expect(grown.chunks[key]).toBe(text);
        const { w, h, generatedLevel } = grown.map;
        let steep = 0;
        for (let i = 0; i < w * h; i++) {
          if ((i + 1) % w && Math.abs(generatedLevel![i] - generatedLevel![i + 1]) > 4) steep++;
          if (i + w < w * h && Math.abs(generatedLevel![i] - generatedLevel![i + w]) > 4) steep++;
        }
        expect(steep, `seed ${seed}`).toBe(0);
      }
    },
    90_000,
  );

  it('keep their walled stretch on the finished map', () => {
    // a map wide enough that its edge cuts none of these
    const wide = { w: 288, h: 288, originX: -96, originY: -96 };
    for (const seed of [9, 18, 21, 24, 28, 52, 55]) {
      const { map: m, canyons } = generateMapPlanes(seed, wide);
      for (const p of canyons) {
        if (p.kind === 'gorge') continue;
        const inside = p.ends.every(([x, y]) => Math.max(Math.abs(x - 48), Math.abs(y - 48)) < 129);
        if (!inside) continue;
        const water = new Uint8Array(p.w * p.h);
        const up = new Uint8Array(p.w * p.h);
        for (let k = 0; k < water.length; k++) {
          const x = p.x + (k % p.w) - m.originX;
          const y = p.y + Math.floor(k / p.w) - m.originY;
          if (x < 0 || y < 0 || x >= m.w || y >= m.h) continue;
          const i = y * m.w + x;
          if (m.terrain[i] === Terrain.Water) water[k] = 1;
          if (m.climate![i] === Biome.Mesa && m.generatedLevel![i] >= 3) up[k] = 1;
        }
        const floor = riverFloor({ x: p.x, y: p.y, w: p.w, h: p.h, up: (k) => !!up[k] }, water);
        expect(floor, `seed ${seed} canyon at ${p.at}`).not.toBeNull();
      }
    }
  }, 120_000);

  it('mix dry gorges in with the river canyons', () => {
    const maps = { gorge: 0, other: 0 };
    for (let seed = 1; seed <= 60; seed++) {
      const { canyons } = generateMapPlanes(seed, SIZE);
      for (const {
        kind,
        at: [x, y],
      } of canyons)
        if (x >= -64 && y >= -64 && x < 160 && y < 160)
          maps[kind === 'gorge' ? 'gorge' : 'other']++;
    }
    expect(maps.gorge).toBeGreaterThanOrEqual(4);
    expect(maps.gorge).toBeLessThanOrEqual(7);
    expect(maps.gorge + maps.other).toBeLessThanOrEqual(22);
  }, 180_000);

  it('are on some maps and some broad mesas, not all', () => {
    let maps = 0;
    for (let seed = 1; seed <= 24; seed++) {
      const { canyons } = generateMapPlanes(seed, SIZE);
      const inside = canyons.some(({ at: [x, y] }) => x >= -64 && y >= -64 && x < 160 && y < 160);
      if (inside) maps++;
    }
    expect(maps).toBeGreaterThan(1);
    expect(maps).toBeLessThan(16);
  }, 120_000);
});

describe.each([
  ['alone', HILLS],
  ['with tiers', BOTH],
] as const)('the hills of the massifs inside a mesa, %s', (_, on) => {
  it('stand in steps of three with treads of two tiles, and move nothing outside the mesa', () => {
    for (const seed of [9, 14, 19, 24, 44, 202]) {
      const before = generateMap(seed, SIZE, undefined, null);
      const after = generateMap(seed, SIZE, undefined, 'middle', on);
      const { w, h } = after;
      const lv = after.generatedLevel!;
      // a hill the ground had, on mesa ground that water and mountain do not hold
      const hill = (i: number) => {
        if (after.climate![i] !== Biome.Mesa || after.biome[i] !== Biome.Mesa) return false;
        if (!before.generatedLevel![i] || after.terrain[i] === Terrain.Mountain) return false;
        const x = i % w;
        const y = (i - x) / w;
        for (let b = Math.max(0, y - 2); b <= Math.min(h - 1, y + 2); b++)
          for (let a = Math.max(0, x - 2); a <= Math.min(w - 1, x + 2); a++)
            if (after.terrain[b * w + a] === Terrain.Water) return false;
        return true;
      };
      let hills = 0;
      let odd = 0;
      let thin = 0;
      let moved = 0;
      let steep = 0;
      for (let i = 0; i < w * h; i++) {
        if (after.climate![i] !== Biome.Mesa && lv[i] !== before.generatedLevel![i]) moved++;
        if ((i + 1) % w && Math.abs(lv[i] - lv[i + 1]) > 4) steep++;
        if (i + w < w * h && Math.abs(lv[i] - lv[i + w]) > 4) steep++;
        if (!hill(i)) continue;
        hills++;
        if (lv[i] % 3) odd++;
        for (const d of [1, -1, w, -w])
          if (hill(i + d) && hill(i - d) && lv[i + d] === lv[i] + 3 && lv[i - d] === lv[i] - 3)
            thin++;
      }
      expect([moved, steep], `seed ${seed}`).toEqual([0, 0]);
      expect(hills, `seed ${seed}`).toBeGreaterThan(200);
      // what cannot have both a step of 3 and the ground beside it keeps its level
      expect(odd / hills, `seed ${seed} odd`).toBeLessThan(0.08);
      expect(thin / hills, `seed ${seed} thin`).toBeLessThan(0.02);
    }
  }, 180_000);
});

describe.each(SWITCHED)('a grown map, %s', (_, on) => {
  it('has the tiles the smaller one had', () => {
    const big = { w: 288, h: 288, originX: -96, originY: -96 };
    for (const seed of [9, 24, 44]) {
      const small = generateMap(seed, SIZE, undefined, 'middle', on);
      const grown = generateMap(seed, big, undefined, 'middle', on);
      let moved = 0;
      for (let y = 0; y < small.h; y++)
        for (let x = 0; x < small.w; x++) {
          const i = y * small.w + x;
          const j = (y + 32) * grown.w + x + 32;
          for (const k of ['terrain', 'biome', 'climate', 'generatedLevel'] as const)
            if (small[k]![i] !== grown[k]![j]) moved++;
        }
      expect(moved, `seed ${seed}`).toBe(0);
    }
  }, 180_000);
});
