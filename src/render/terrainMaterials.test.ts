import { describe, expect, it } from 'vitest';
import type { Rng } from '../engine/rng';
import { SEEDS, forAll, shrinkArray } from '../testing/property';
import { emptyMap } from '../world/mapgen';
import { Terrain } from '../world/tiles';
import { Material } from './landscapeModel';
import {
  BLEND_SIZE,
  SLOTS,
  SLOT_TILE,
  SLOT_WEIGHT,
  COAST_WANDER,
  DRIFT,
  DRIFT_FROM,
  DRIFT_FULL,
  MAX_WANDER,
  REACH,
  borderDrift,
  borderWander,
  driftShare,
  openDrift,
  paintedWater,
  plainTile,
  surfaceBlend,
  surfaceColor,
  surfaceLocation,
  surfaceMaterial,
  underPaintedWater,
} from './terrainMaterials';

// The waterline bridges cut what stands in the water to (underPaintedWater) is the landscape
// painter's own: the water's share of the blend it paints (paintedWater, which the painter weighs
// its colours by). Points are read on a 1/32 tile grid round a river with a town tile on its bank.

const W = 16;
/** A river two tiles wide along y at x = 6 and 7, a lake, and a paved tile on the river's bank. */
function fixture() {
  const m = emptyMap(4242, W, W);
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++)
      if (x === 6 || x === 7 || (x >= 10 && x <= 12 && y >= 9 && y <= 12))
        m.terrain[y * W + x] = Terrain.Water;
  return m;
}
/** The paved tile: one on the river's bank that the painted water reaches into. */
const PAVED = (() => {
  const m = fixture();
  for (let y = 3; y < 13; y++)
    for (let v = -0.5; v < 0.5; v += 1 / 16) if (paintedWater(m, 7.55, y + v) > 0) return y * W + 8;
  throw Error('the water reaches into no tile of the bank');
})();
const paved = (tile: number) => tile === PAVED;
const tileOf = (x: number, y: number) => Math.round(y) * W + Math.round(x);
/** Every point of the grid over the river and the lake. */
function* grid() {
  for (let y = 1; y < 14; y += 1 / 32) for (let x = 4; x < 13.5; x += 1 / 32) yield [x, y];
}
const share = (m: ReturnType<typeof fixture>, x: number, y: number) =>
  paintedWater(m, x, y, paved(tileOf(x, y)));
const isWaterTile = (m: ReturnType<typeof fixture>, x: number, y: number) =>
  m.terrain[tileOf(x, y)] === Terrain.Water;

describe('the painted waterline', () => {
  const m = fixture();

  it('is water where the painter paints water alone', () => {
    for (const [x, y] of [
      [6, 5],
      [7, 5],
      [6.5, 2.25],
      [11, 10.5],
    ]) {
      expect(share(m, x, y), `${x},${y}`).toBeGreaterThan(1 - 1e-9);
      expect(underPaintedWater(m, x, y, paved), `${x},${y}`).toBe(true);
    }
  });

  it('is bank where the painter paints bank inside a water tile', () => {
    let found = 0;
    for (const [x, y] of grid())
      if (isWaterTile(m, x, y) && share(m, x, y) === 0) {
        found++;
        expect(underPaintedWater(m, x, y, paved), `${x},${y}`).toBe(false);
      }
    // the warped shore reaches into the water's own tiles
    expect(found).toBeGreaterThan(50);
  });

  it("is bank on the soft shore's half-water pixels, and where the pixel below blends into bank", () => {
    let half = 0,
      above = 0;
    for (const [x, y] of grid()) {
      const s = share(m, x, y);
      if (s > 0 && s < 1 - 1e-6) {
        half++;
        expect(underPaintedWater(m, x, y, paved), `${x},${y}`).toBe(false);
      } else if (s >= 1 - 1e-6 && share(m, x + 1 / 64, y + 1 / 64) < 1 - 1e-6) {
        above++;
        expect(underPaintedWater(m, x, y, paved), `${x},${y}`).toBe(false);
      }
    }
    expect(half).toBeGreaterThan(50);
    expect(above).toBeGreaterThan(5);
  });

  it('is water in the foam and glints the water is painted with', () => {
    // A surface sheet whose water is teal with white foam spots: a colour test would call the
    // foam bank and leave holes in the water. The waterline reads the material, not the colour.
    const size = 64,
      sheet = new Uint8ClampedArray(size * size * 10 * 4);
    for (let cell = 0; cell < 10; cell++)
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const k = ((cell * size + y) * size + x) * 4,
            foam = cell === Material.Water && x % 8 < 2 && y % 8 < 2;
          sheet.set(
            foam
              ? [240, 240, 230, 255]
              : cell === Material.Water
                ? [65, 111, 116, 255]
                : [110, 125, 69, 255],
            k,
          );
        }
    const out = [0, 0, 0];
    let foam = 0;
    for (const [x, y] of grid()) {
      if (share(m, x, y) < 1 - 1e-6 || share(m, x + 1 / 64, y + 1 / 64) < 1 - 1e-6) continue;
      surfaceColor(sheet, Material.Water, x + m.originX, y + m.originY, out);
      // what a colour test calls water: blue well above red
      if (out[2] > out[0] + 20) continue;
      foam++;
      expect(underPaintedWater(m, x, y, paved), `${x},${y}`).toBe(true);
    }
    expect(foam).toBeGreaterThan(20);
  });

  it('is water exactly where the painter paints water alone at the point and half a pixel below', () => {
    // The painter's blend at every point, with no shortcut: the rule may skip the blend where it
    // can read only one kind of tile, and must still agree everywhere.
    const all = (x: number, y: number) =>
        x >= -0.5 && y >= -0.5 && x < W - 0.5 && y < W - 0.5 && share(m, x, y) >= 1 - 1e-6,
      wrong: string[] = [];
    let water = 0;
    for (const [x, y] of grid()) {
      const want = all(x, y) && all(x + 1 / 64, y + 1 / 64);
      if (want) water++;
      if (underPaintedWater(m, x, y, paved) !== want) wrong.push(`${x},${y}`);
    }
    expect(wrong).toEqual([]);
    expect(water).toBeGreaterThan(1000);
  });

  it('has no water on a paved tile, nor off the map', () => {
    let reached = 0;
    const row = Math.floor(PAVED / W);
    for (let y = row - 0.5; y < row + 0.5; y += 1 / 64)
      for (let x = 7.5; x < 8.5; x += 1 / 64) {
        // the river's shore reaches into the town's tile, and is paved over there
        if (paintedWater(m, x, y) > 0) reached++;
        expect(paintedWater(m, x, y, true)).toBe(0);
        expect(underPaintedWater(m, x, y, paved)).toBe(false);
      }
    expect(reached).toBeGreaterThan(0);
    // the river runs off the map at y = -0.5 and y = 15.5
    for (const [x, y] of [
      [6, -0.6],
      [6.5, W - 0.5],
      [-0.6, 6],
    ])
      expect(underPaintedWater(m, x, y, paved)).toBe(false);
  });
});

// Properties of the waterline over seeded small maps (docs/process/verification.md): scattered
// water, lone water tiles three apart (the ground round them is not coastal, so the painter's warp
// reaches farthest there), and lakes with lone islets; towns paving tiles at random; the map's
// origin anywhere, since the warp follows world coordinates; points off the map too.

/** A small map, its water and paving by tile index, and the map points read on it. */
interface Shore {
  w: number;
  h: number;
  originX: number;
  originY: number;
  water: number[];
  paved: number[];
  points: [number, number][];
}
/** The land between the water: none of it is painted as water, whatever it is. */
const LAND = [Terrain.Grass, Terrain.Forest, Terrain.Sand, Terrain.Hill];
function shoreMap(c: Shore) {
  const m = emptyMap(1, c.w, c.h, Terrain.Grass, c.originX, c.originY);
  for (let i = 0; i < c.w * c.h; i++) m.terrain[i] = LAND[(i * 7) % LAND.length];
  for (const i of c.water) m.terrain[i] = Terrain.Water;
  return m;
}
function shore(rng: Rng, points = 300): Shore {
  const w = rng.int(2, 12),
    h = rng.int(2, 12),
    originX = rng.int(-4000, 4000),
    originY = rng.int(-4000, 4000),
    style = rng.int(0, 2),
    density = rng.range(0.1, 0.9),
    a = rng.int(0, 2),
    b = rng.int(0, 2),
    water: number[] = [],
    paved: number[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const lake =
        style === 0
          ? rng.chance(density)
          : style === 1
            ? x % 3 === a && y % 3 === b
            : rng.chance(0.9);
      if (lake) water.push(y * w + x);
      if (rng.chance(0.15)) paved.push(y * w + x);
    }
  return {
    w,
    h,
    originX,
    originY,
    water,
    paved,
    points: Array.from({ length: points }, () => [rng.range(-1, w + 0.5), rng.range(-1, h + 0.5)]),
  };
}
/** Fewer points first (down to the one that fails), then fewer water tiles, then less paving. */
function* shrinkShore(c: Shore): Iterable<Shore> {
  for (const points of shrinkArray(c.points)) yield { ...c, points };
  for (const water of shrinkArray(c.water)) yield { ...c, water };
  for (const paved of shrinkArray(c.paved)) yield { ...c, paved };
}
/** The water's share of the painter's blend at a point, read straight off surfaceBlend. */
function blendShare(m: ReturnType<typeof shoreMap>, x: number, y: number) {
  const blend = new Array<number>(BLEND_SIZE);
  surfaceBlend(m, x, y, blend);
  let share = 0;
  for (let k = 0; k < SLOTS; k++) if (blend[k] === Material.Water) share += blend[k + SLOT_WEIGHT];
  return share;
}
/**
 * The waterline with nothing skipped: on the map, on a tile no town paves, the blend water alone
 * (to its float error) at the point and half a world pixel lower on screen.
 */
function slowWaterline(m: ReturnType<typeof shoreMap>, paved: Set<number>, x: number, y: number) {
  const alone = (u: number, v: number) =>
    u >= -0.5 &&
    v >= -0.5 &&
    u < m.w - 0.5 &&
    v < m.h - 0.5 &&
    !paved.has(Math.round(v) * m.w + Math.round(u)) &&
    blendShare(m, u, v) >= 1 - 1e-6;
  return alone(x, y) && alone(x + 1 / 64, y + 1 / 64);
}
/** Every point of a case reads as the slow waterline does. */
function agrees(c: Shore) {
  const m = shoreMap(c),
    paved = new Set(c.paved);
  for (const [x, y] of c.points)
    expect(
      underPaintedWater(m, x, y, (k) => paved.has(k)),
      `at ${x},${y}`,
    ).toBe(slowWaterline(m, paved, x, y));
}

describe('the painted waterline, on any shore', () => {
  // slow because the painted waterline is read against the blend at every point of each seeded
  // shore: 0.33 s alone, so a limit of 30 s
  it('agrees with the blend read at every point, however the rule skips it', () => {
    forAll((rng) => shore(rng), agrees, { shrink: shrinkShore });
  }, 30_000);

  // 1500 points on each of 50 maps, read twice each: about a second alone
  it('agrees with the blend read as far from a lone water tile as its water is painted', () => {
    // Away from the coast the painter's warp and the borders' wander move a point up to 0.4 tile
    // and MAX_WANDER more, so the water of a lone tile is painted alone up to some 0.8 tile from
    // its centre, where the ground round it is not coastal, and not at all at its far side. Points
    // in the ring 0.5 to 1.4 tile out are where the rule's reach must hold.
    forAll(
      (rng) => {
        const w = rng.int(4, 12),
          h = rng.int(4, 12),
          a = rng.int(0, 2),
          b = rng.int(0, 2),
          c: Shore = {
            w,
            h,
            originX: rng.int(-4000, 4000),
            originY: rng.int(-4000, 4000),
            water: [],
            paved: [],
            points: [],
          };
        for (let y = b; y < h; y += 3) for (let x = a; x < w; x += 3) c.water.push(y * w + x);
        for (let n = 0; n < 1500; n++) {
          const k = rng.pick(c.water),
            out = rng.range(0.5, 1.4) * (rng.chance(0.5) ? 1 : -1),
            across = rng.range(-1.4, 1.4),
            [dx, dy] = rng.chance(0.5) ? [out, across] : [across, out];
          c.points.push([(k % w) + dx, Math.floor(k / w) + dy]);
        }
        return c;
      },
      agrees,
      { seeds: SEEDS.slice(0, 50), shrink: shrinkShore },
    );
  }, 20_000);

  // slow because 50 points of each seeded shore are read paved and unpaved: 0.41 s alone, so a
  // limit of 30 s
  it('is the water part of the very blend it leaves for the painter, and none where paved', () => {
    // The painter weighs its colours by the blend paintedWater leaves, so the share must be read
    // off that blend, paved or not.
    forAll(
      (rng) => shore(rng, 50),
      (c) => {
        const m = shoreMap(c);
        for (const [x, y] of c.points)
          for (const paved of [false, true]) {
            const left = new Array<number>(BLEND_SIZE).fill(NaN),
              own = new Array<number>(BLEND_SIZE),
              share = paintedWater(m, x, y, paved, left);
            surfaceBlend(m, x, y, own);
            expect(left, `blend at ${x},${y}`).toEqual(own);
            let water = 0;
            for (let k = 0; k < SLOTS; k++)
              if (left[k] === Material.Water) water += left[k + SLOT_WEIGHT];
            expect(share, `share at ${x},${y}, paved ${paved}`).toBe(paved ? 0 : water);
            expect(share).toBeGreaterThanOrEqual(0);
            expect(share).toBeLessThanOrEqual(1 + 1e-12);
          }
      },
      { shrink: shrinkShore },
    );
  }, 30_000);
});

describe('open water', () => {
  /** Ten cells of 64 texels, the water's left half dark and its right half light. */
  function halves() {
    const size = 64;
    const sheet = new Uint8ClampedArray(size * size * 10 * 4);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const k = ((5 * size + y) * size + x) * 4;
        sheet.fill(x < size / 2 ? 50 : 150, k, k + 3);
        sheet[k + 3] = 255;
      }
    return sheet;
  }

  it('keeps no broad light or shade of its picture, so its patches meet with no band', () => {
    const sheet = halves();
    const out = [0, 0, 0];
    let near = 0;
    let all = 0;
    for (let y = 0; y < 30; y += 0.37)
      for (let x = 0; x < 30; x += 0.41) {
        surfaceColor(sheet, Material.Water, x, y, out);
        all++;
        if (Math.abs(out[0] - 100) < 25) near++;
      }
    // (a step this hard leaves a margin either side of it; the painted water has no such step)
    expect(near / all).toBeGreaterThan(0.7);
  });
});

describe('the wander of the borders between materials', () => {
  const offset = (wx: number, wy: number) => {
    const out = [0, 0];
    borderWander(wx, wy, out);
    return out;
  };

  it('is a pure function of the world position, within bounds, and slow enough to bend, not fold', () => {
    let widest = 0;
    for (let n = 0; n < 4000; n++) {
      const wx = ((n * 7919) % 20000) / 3 - 3000,
        wy = ((n * 104729) % 20000) / 3 - 3000,
        [dx, dy] = offset(wx, wy);
      expect(offset(wx, wy)).toEqual([dx, dy]);
      expect(Math.abs(dx)).toBeLessThanOrEqual(MAX_WANDER);
      expect(Math.abs(dy)).toBeLessThanOrEqual(MAX_WANDER);
      widest = Math.max(widest, Math.abs(dx), Math.abs(dy));
      // a sixteenth of a tile moves it by a fraction of that, along either axis
      for (const [sx, sy] of [
        [1 / 16, 0],
        [0, 1 / 16],
      ]) {
        const [ex, ey] = offset(wx + sx, wy + sy);
        expect(Math.hypot(ex - dx, ey - dy) * 16, `at ${wx},${wy}`).toBeLessThan(1);
      }
    }
    // it does reach a good part of its bound
    expect(widest).toBeGreaterThan(MAX_WANDER * 0.6);
  });

  /** A map of plains and desert, split along x = 5.5 (between tiles 5 and 6), `h` tiles tall. */
  function split(w: number, h: number, originX = 0, originY = 0, from = 6) {
    const m = emptyMap(1, w, h, Terrain.Grass, originX, originY);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) m.biome[y * w + x] = x + originX >= from + 0 ? 2 : 0;
    return m;
  }

  it('reads the same in a chunk as in the whole map, whatever the chunk or its origin', () => {
    const W = 40,
      H = 40,
      big = emptyMap(7, W, H, Terrain.Grass, 1234, -987);
    // the chunk: tiles 8..32 on both axes, its own origin, the same world
    const x0 = 8,
      y0 = 8,
      n = 24;
    for (let i = 0; i < W * H; i++) {
      big.biome[i] = [0, 2, 3, 4, 8][(i * 31 + ((i / W) | 0) * 17) % 5 === 0 ? 1 : (i >> 3) % 4];
      // water only inside the chunk's tiles: how far open ground drifts (borderDrift) reads the
      // distance to water, and a chunk cannot see water outside itself
      const tx = i % W,
        ty = (i / W) | 0;
      if (i % 11 === 0 && tx >= x0 && tx < x0 + n && ty >= y0 && ty < y0 + n)
        big.terrain[i] = Terrain.Water;
    }
    const chunk = emptyMap(7, n, n, Terrain.Grass, big.originX + x0, big.originY + y0);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        chunk.terrain[y * n + x] = big.terrain[(y0 + y) * W + x0 + x];
        chunk.biome[y * n + x] = big.biome[(y0 + y) * W + x0 + x];
      }
    const a = new Array<number>(BLEND_SIZE),
      b = new Array<number>(BLEND_SIZE);
    let checked = 0;
    // far enough in that the ground a point reads (its warp, the wander and the drift, and the
    // blend's own tiles) lies inside the chunk
    const margin = Math.ceil(REACH + DRIFT) + 2;
    for (let y = margin; y < n - margin; y += 0.173)
      for (let x = margin; x < n - margin; x += 0.211) {
        surfaceBlend(chunk, x, y, a);
        surfaceBlend(big, x + x0, y + y0, b);
        // the same materials and weights (the tile indexes differ by the map they index)
        expect(a.slice(0, SLOTS), `materials at ${x},${y}`).toEqual(b.slice(0, SLOTS));
        for (let k = SLOT_WEIGHT; k < SLOT_TILE; k++)
          expect(a[k], `weight ${k} at ${x},${y}`).toBeCloseTo(b[k], 6);
        const [u, v] = surfaceLocation(chunk, x, y),
          [p, q] = surfaceLocation(big, x + x0, y + y0);
        expect(u + x0).toBeCloseTo(p, 9);
        expect(v + y0).toBeCloseTo(q, 9);
        checked++;
      }
    expect(checked).toBeGreaterThan(1000);
  });

  it('bends a straight border in a slow swell, none of it further than the wander allows', () => {
    const W = 12,
      H = 140,
      m = split(W, H);
    // where the plains end along each row: the share of the scan that is plains
    const border = (y: number) => {
      let plains = 0;
      for (let x = 3; x < 8; x += 1 / 64) if (surfaceMaterial(m, x, y) === Material.Grass) plains++;
      return 3 + plains / 64;
    };
    const rows = Array.from({ length: 120 }, (_, i) => border(10 + i)),
      near = Math.abs(rows[0] - 5.5);
    // wander, drift and warp together keep it within their reach of the straight line
    for (const x of rows) expect(Math.abs(x - 5.5)).toBeLessThan(0.4 + MAX_WANDER + DRIFT);
    expect(near).toBeLessThan(0.4 + MAX_WANDER + DRIFT);
    // the means over six rows (the fine warp averages out) swing by a good part of a tile
    const means = Array.from(
      { length: 20 },
      (_, i) => rows.slice(i * 6, i * 6 + 6).reduce((s, v) => s + v, 0) / 6,
    );
    expect(Math.max(...means) - Math.min(...means)).toBeGreaterThan(0.6);
  });

  it('drifts open ground in a swell too slow to fold it, within its bound', () => {
    let widest = 0;
    const out = [0, 0],
      at = [0, 0];
    for (let n = 0; n < 4000; n++) {
      const wx = ((n * 7919) % 20000) / 3 - 3000,
        wy = ((n * 104729) % 20000) / 3 - 3000;
      borderDrift(wx, wy, out);
      expect(Math.abs(out[0])).toBeLessThanOrEqual(DRIFT);
      expect(Math.abs(out[1])).toBeLessThanOrEqual(DRIFT);
      widest = Math.max(widest, Math.abs(out[0]), Math.abs(out[1]));
      // a tile along either axis moves it by well under a tile: a bend, never a fold
      for (const [sx, sy] of [
        [1, 0],
        [0, 1],
      ]) {
        borderDrift(wx + sx, wy + sy, at);
        expect(Math.hypot(at[0] - out[0], at[1] - out[1]), `at ${wx},${wy}`).toBeLessThan(0.6);
      }
    }
    expect(widest).toBeGreaterThan(DRIFT * 0.6);
  });

  it('has no drift at all beside water, ice or stone, and the smaller swell before the slow one', () => {
    const W = 40,
      m = emptyMap(5, W, 24, Terrain.Grass),
      out = [0, 0];
    for (let y = 0; y < 24; y++) m.terrain[y * W + 10] = Terrain.Rock;
    let near = 0;
    for (let y = 2; y < 22; y += 0.5) {
      openDrift(m, 11.4, y, out);
      expect(out).toEqual([0, 0]);
      // two and a half tiles off, the slow swell has not begun
      openDrift(m, 12.5, y, out);
      expect(driftShare(m, 12.5, y)).toBe(0);
      near = Math.max(near, Math.abs(out[0]));
    }
    expect(near).toBeGreaterThan(0.05);
  });

  it('keeps the drift off within DRIFT_FROM tiles of water, ice or stone, and brings it in slowly', () => {
    // a 90-tile strip of plains with a lake at its west end (tiles 0..3), a mountain at its east
    // end (tiles 86..89), and a glacier tile in the middle of the north row
    const Wd = 90,
      Hd = 40,
      m = emptyMap(5, Wd, Hd, Terrain.Grass, 300, 300);
    for (let y = 0; y < Hd; y++) {
      for (let x = 0; x < 4; x++) m.terrain[y * Wd + x] = Terrain.Water;
      for (let x = Wd - 4; x < Wd; x++) m.terrain[y * Wd + x] = Terrain.Mountain;
    }
    m.terrain[Wd / 2] = Terrain.Ice;
    // nothing round it, the open drift is whole
    expect(driftShare(emptyMap(5, Wd, Hd, Terrain.Grass), 40, 20)).toBe(1);
    const y = 20;
    let before = 0;
    for (let x = 3; x <= 45; x += 0.25) {
      const share = driftShare(m, x, y),
        range = x - 3;
      if (range <= DRIFT_FROM) expect(share, `${x} tiles in`).toBe(0);
      if (range >= DRIFT_FULL) expect(share, `${x} tiles in`).toBeCloseTo(1, 9);
      // it only comes in: no dip between the water and the open
      expect(share).toBeGreaterThanOrEqual(before - 1e-9);
      before = share;
      // a tile along it moves the share by well under half: the ramp is four tiles long
      expect(driftShare(m, x + 1, y) - share).toBeLessThan(0.4);
    }
    // stone and a glacier hold it off as water does
    expect(driftShare(m, Wd - 4.5 - 2, y)).toBe(0);
    expect(driftShare(m, Wd / 2 + 1, 1)).toBe(0);
  });

  it('leaves the ground beside a river its own, and wanders freely two tiles from it', () => {
    const W = 24,
      H = 12;
    const make = (flow: boolean) => {
      const m = emptyMap(3, W, H, Terrain.Grass, 500, 700);
      for (let y = 0; y < H; y++) m.terrain[y * W + 6] = Terrain.Water;
      if (flow) m.flowDir = new Uint8Array(W * H).map((_, i) => (i % W === 6 ? 1 : 0));
      return m;
    };
    const river = make(true),
      lake = make(false);
    const swell = [0, 0];
    for (let y = 2; y < H - 2; y++) {
      borderWander(500 + 6, 700 + y, swell);
      // on the river's own tile: the border keeps to the tile, where a lake's wanders
      const [rx] = surfaceLocation(river, 6, y),
        [lx] = surfaceLocation(lake, 6, y);
      expect(lx - rx, `row ${y}`).toBeCloseTo(COAST_WANDER * swell[0], 9);
      // two tiles off it, a river and a lake are one: it wanders there
      expect(surfaceLocation(river, 12, y)).toEqual(surfaceLocation(lake, 12, y));
    }
  });

  it('keeps the edge of stone on its tiles, where the steps of the mountain are', () => {
    const W = 24,
      H = 12;
    const make = (stone: Terrain | null) => {
      const m = emptyMap(3, W, H, Terrain.Grass, 500, 700);
      if (stone !== null) for (let y = 0; y < H; y++) m.terrain[y * W + 6] = stone;
      return m;
    };
    const open = make(null),
      swell = [0, 0];
    for (const stone of [Terrain.Rock, Terrain.Mountain]) {
      const m = make(stone);
      for (let y = 2; y < H - 2; y++) {
        borderWander(500 + 6, 700 + y, swell);
        const drift = [0, 0];
        openDrift(open, 6, y, drift);
        const [ox] = surfaceLocation(open, 6, y),
          [sx] = surfaceLocation(m, 6, y);
        expect(ox - sx, `row ${y}`).toBeCloseTo(swell[0] + drift[0], 9);
      }
    }
  });
});

describe('a tile of one ground all through', () => {
  it('is blended of nothing else at any point, and most of open country is such', () => {
    const m = emptyMap(4242, 40, 40, Terrain.Grass);
    // a lake, a wood and some hills: the borders of all three wander
    for (let y = 0; y < 40; y++)
      for (let x = 0; x < 40; x++)
        if (Math.hypot(x - 6, y - 8) < 4) m.terrain[y * 40 + x] = Terrain.Water;
        else if (Math.hypot(x - 30, y - 30) < 5) m.terrain[y * 40 + x] = Terrain.Forest;
        else if (x > 34 && y < 4) m.terrain[y * 40 + x] = Terrain.Rock;
    const blend = new Array<number>(BLEND_SIZE);
    let plain = 0;
    for (let y = 0; y < 40; y++)
      for (let x = 0; x < 40; x++) {
        const own = plainTile(m, x, y);
        if (own < 0) continue;
        plain++;
        for (let k = 0; k < 40; k++) {
          const px = x - 0.499 + ((k * 0.618) % 1) * 0.998,
            py = y - 0.499 + ((k + 0.5) / 40) * 0.998;
          expect(paintedWater(m, px, py, false, blend, 2)).toBe(0);
          for (let s = 0; s < SLOTS; s++) if (blend[SLOT_WEIGHT + s]) expect(blend[s]).toBe(own);
        }
      }
    expect(plain).toBeGreaterThan(400);
  });
});
