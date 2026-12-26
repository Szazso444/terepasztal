import { describe, expect, it } from 'vitest';
import { emptyMap, generateMap } from '../world/mapgen';
import { mesaSeed, washAt } from '../world/mesa';
import { Biome, Terrain, type GameMap } from '../world/tiles';
import { CLIFF_FORMS, INWARD, MOST, cliffHeight } from './mesaCliff';
import { MesaRock, redShare } from './mesaRock';
import { MesaWash } from './mesaWash';
import { DEFAULT_RELIEF, buildRelief, reliefHeight, surfaceAlongRay } from './terrainRelief';

/** Red country with a table mountain of two terraces, three levels each. */
function table(climate: Biome = Biome.Mesa, originX = 0): GameMap {
  const map = emptyMap(777, 24, 24, Terrain.Sand, originX, 0),
    levels = new Uint8Array(24 * 24);
  map.biome.fill(climate);
  map.climate = new Uint8Array(24 * 24).fill(climate);
  for (let y = 5; y < 17; y++)
    for (let x = 5; x < 17; x++) {
      const deep = Math.min(x - 5, y - 5, 16 - x, 16 - y);
      levels[y * 24 + x] = deep >= 3 ? 6 : 3;
      map.terrain[y * 24 + x] = Terrain.Rock;
    }
  map.generatedLevel = levels;
  return map;
}
const step = DEFAULT_RELIEF.step;

describe("the form of the mesa's cliffs", () => {
  it('leaves every tile at its own level round its centre', () => {
    const map = table(),
      relief = buildRelief(map, new Set());
    expect(relief.mesa).toBeDefined();
    for (let y = 1; y < 23; y++)
      for (let x = 1; x < 23; x++)
        expect(reliefHeight(map, relief, x, y)).toBeCloseTo(relief.tiles![y * 24 + x] * step, 4);
  });

  it('never puts the wall over a centre in any of the looks', () => {
    for (const f of Object.values(CLIFF_FORMS)) {
      expect(MOST + Math.max(...f.layers) + f.slope / 2).toBeLessThan(0.5);
      expect(INWARD - Math.min(...f.layers) + f.slope / 2).toBeLessThan(0.5);
    }
  });

  it('runs a tall rim in bays and noses, and level ground half way to every side', () => {
    const map = table(),
      relief = buildRelief(map, new Set()),
      out: number[] = [];
    // along the straight foot below row 16: how far beyond the tiles' border the rock reaches
    for (let x = 8; x < 14; x += 0.05) {
      let y = 16;
      while (reliefHeight(map, relief, x, y) > 1.5 * step) y += 0.01;
      out.push(y - 16.5);
    }
    expect(Math.max(...out) - Math.min(...out)).toBeGreaterThan(0.3);
    // broad waves: from one twentieth of a tile to the next it hardly moves
    for (let n = 1; n < out.length; n++) expect(Math.abs(out[n] - out[n - 1])).toBeLessThan(0.2);
    for (let y = 1; y < 23; y++)
      for (let x = 1; x < 23; x++)
        for (const [dx, dy] of [
          [0.05, 0],
          [-0.05, 0],
          [0, 0.05],
          [0, -0.05],
        ])
          // the sand at a wall's foot may rise a hair; no wall comes near
          expect(
            Math.abs(reliefHeight(map, relief, x + dx, y + dy) - relief.tiles![y * 24 + x] * step),
          ).toBeLessThan(1);
  });

  it('ends once on the way out: no hole behind a rim and no stump before it', () => {
    const map = table(),
      relief = buildRelief(map, new Set());
    // straight out over the front, clear of the two sides
    for (let x = 9.5; x < 12.5; x += 0.04) {
      let last = Infinity;
      for (let y = 11; y < 18; y += 0.02) {
        const z = reliefHeight(map, relief, x, y);
        // the sand at a foot is no stump
        expect(z, `${x}, ${y}`).toBeLessThan(last + 1.5);
        last = Math.min(last, z);
      }
    }
  });

  it('stays between the lowest and the highest tile round a point', () => {
    for (let n = 0; n < 3000; n++) {
      const l = [n % 7, (n * 3) % 5, (n * 5) % 4, (n * 7) % 7] as const,
        z = cliffHeight(...l, (n % 13) / 13, (n % 17) / 17, n * 0.137, n * 0.071, step);
      expect(z).toBeGreaterThanOrEqual(Math.min(...l) * step - 1e-6);
      expect(z).toBeLessThanOrEqual(Math.max(...l) * step + 1e-6);
    }
  });

  it('meets along the line between two cells, whatever lies beyond', () => {
    for (let n = 0; n < 500; n++) {
      const v = (n % 23) / 23,
        wx = 40 + (n % 9),
        wy = 12 + v,
        // the shared side has levels 3 and 0; the cells differ on their far sides
        left = cliffHeight(n % 5, 3, (n * 3) % 7, 0, 1, v, wx, wy, step),
        right = cliffHeight(3, (n * 5) % 6, 0, n % 4, 0, v, wx, wy, step);
      expect(left).toBeCloseTo(right, 6);
    }
  });

  it('is the same rock wherever the map begins', () => {
    const near = table(),
      far = table(Biome.Mesa, 4);
    // the same world tiles have to hold the same levels
    far.generatedLevel = near.generatedLevel!.map((_, i) => {
      const x = (i % 24) + 4;
      return x < 24 ? near.generatedLevel![i + 4] : 0;
    });
    const a = buildRelief(near, new Set()),
      b = buildRelief(far, new Set());
    for (let n = 0; n < 400; n++) {
      const x = 7 + (n % 20) * 0.21,
        y = 4 + Math.floor(n / 20) * 0.33;
      expect(reliefHeight(near, a, x, y)).toBeCloseTo(reliefHeight(far, b, x - 4, y), 4);
    }
  });

  it('touches no step of another land', () => {
    const map = table(Biome.Desert),
      relief = buildRelief(map, new Set());
    expect(relief.mesa).toBeUndefined();
    const rock = new MesaRock(map, relief);
    rock.begin(0, 0, 8, 8, 100);
    expect(rock.steps).toBe(false);
    expect(redShare(relief, 24, 24, 5.5, 8.5)).toBe(0);
  });

  it('is seen where the ray of the camera meets it', () => {
    const map = table(),
      relief = buildRelief(map, new Set()),
      rock = new MesaRock(map, relief);
    rock.begin(8, 8, 8, 8, 100);
    expect(rock.steps).toBe(true);
    let far = 0;
    for (let n = 0; n < 900; n++) {
      const x = 7 + (n % 30) * 0.29,
        y = 7 + Math.floor(n / 30) * 0.31;
      if (Math.abs(rock.seen(x, y) - surfaceAlongRay(map, relief, x, y, 12)) > 2) far++;
    }
    // the coarse search of the two may pass a thin splinter, nowhere else do they part
    expect(far).toBeLessThan(45);
  });
});

describe('the dry washes', () => {
  const map = generateMap(777, { w: 160, h: 160 } as Parameters<typeof generateMap>[1]),
    seed = mesaSeed(map.seed);
  it('are painted along the tiles the world runs them through, and nowhere else', () => {
    const levels = buildRelief(map, new Set()).tiles!,
      wash = new MesaWash(map, levels);
    let seen = 0;
    for (let cy = 0; cy < 80; cy += 8)
      for (let cx = 0; cx < 32; cx += 8) {
        wash.begin(cx, cy, 8, 8);
        for (let y = cy; y < cy + 8; y++)
          for (let x = cx; x < cx + 8; x++) {
            const color = [10, 20, 30];
            if (wash.any) wash.paint(x, y, color, 1);
            if (color[0] === 10) continue;
            seen++;
            let near = false;
            for (let dy = -2; dy <= 2; dy++)
              for (let dx = -2; dx <= 2; dx++)
                near ||= washAt(x + dx + map.originX, y + dy + map.originY, seed);
            expect(near).toBe(true);
          }
      }
    expect(seen).toBeGreaterThan(10);
  });
  it('come into no land without a mesa', () => {
    const plain = emptyMap(777, 64, 64, Terrain.Sand),
      wash = new MesaWash(plain, undefined);
    for (let y = 0; y < 64; y += 8) {
      wash.begin(8, y, 8, 8);
      expect(wash.any).toBe(false);
    }
  });
});
