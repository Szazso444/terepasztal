import { describe, expect, it } from 'vitest';
import { emptyMap } from '../world/mapgen';
import { Biome, Terrain, type GameMap } from '../world/tiles';
import { buried, REACH, sandHeight } from './sandCliff';
import { sandShare } from './sandRock';
import { DEFAULT_RELIEF, buildRelief, reliefHeight, updateRelief } from './terrainRelief';

/** A flat land with a table two levels high in it. */
function table(climate: Biome): GameMap {
  const map = emptyMap(5, 24, 24, Terrain.Sand, 3, -7);
  map.biome.fill(climate);
  map.climate = new Uint8Array(24 * 24).fill(climate);
  map.generatedLevel = new Uint8Array(24 * 24);
  for (let y = 6; y < 17; y++)
    for (let x = 6; x < 17; x++)
      map.generatedLevel[y * 24 + x] = Math.min(x - 6, y - 6, 16 - x, 16 - y) > 2 ? 2 : 1;
  return map;
}
const { step } = DEFAULT_RELIEF,
  corners = (n: number) => [n % 3, (n * 5) % 4, (n * 7) % 3, (n * 11) % 4] as const;

describe('the sandstone steps of the desert', () => {
  it('leaves every tile at its own level round its centre', () => {
    const map = table(Biome.Desert),
      relief = buildRelief(map, new Set());
    for (let y = 1; y < 23; y++)
      for (let x = 1; x < 23; x++)
        for (const [dx, dy] of [
          [0, 0],
          [0.04, 0.02],
          [-0.03, 0.04],
        ])
          expect(
            Math.abs(reliefHeight(map, relief, x + dx, y + dy) - relief.tiles![y * 24 + x] * step),
          ).toBeLessThan(0.12 * step);
    expect(REACH).toBeLessThan(0.5);
  });

  it('stays between the lowest and the highest tile round a point', () => {
    for (let n = 0; n < 4000; n++) {
      const l = corners(n),
        u = (n % 13) / 13,
        v = (n % 17) / 17,
        soft = ((l[0] * (1 - u) + l[1] * u) * (1 - v) + (l[2] * (1 - u) + l[3] * u) * v) * step,
        z = sandHeight(...l, u, v, n * 0.137, n * 0.071, step, soft);
      expect(z).toBeGreaterThanOrEqual(Math.min(...l) * step - 1e-6);
      expect(z).toBeLessThanOrEqual(Math.max(...l) * step + 1e-6);
    }
  });

  it('meets along the line between two cells, whatever lies beyond', () => {
    for (let n = 0; n < 600; n++) {
      const v = (n % 23) / 23,
        wx = 40 + (n % 9),
        wy = 12 + v,
        soft = (2 * (1 - v) + 0 * v) * step,
        left = sandHeight(n % 4, 2, (n * 3) % 4, 0, 1, v, wx, wy, step, soft),
        right = sandHeight(2, (n * 5) % 4, 0, n % 3, 0, v, wx, wy, step, soft);
      expect(left).toBeCloseTo(right, 6);
    }
  });

  it('leaves the wall free on most of the land and buries it here and there', () => {
    let deep = 0;
    const n = 6000;
    for (let k = 0; k < n; k++)
      if (buried((k % 80) * 0.21, Math.floor(k / 80) * 0.23) > 0.5) deep++;
    expect(deep / n).toBeGreaterThan(0.03);
    expect(deep / n).toBeLessThan(0.35);
  });

  it('touches no step of another land', () => {
    for (const climate of [Biome.Plains, Biome.Taiga, Biome.Mesa]) {
      const map = table(climate),
        relief = buildRelief(map, new Set());
      expect(relief.sandy).toBeUndefined();
      expect(sandShare(relief, 24, 24, 6, 10)).toBe(0);
    }
  });

  it('is brought up to date with an edit as a rebuild would', () => {
    const map = table(Biome.Desert),
      relief = buildRelief(map, new Set());
    map.terrain[10 * 24 + 3] = Terrain.Water;
    expect(updateRelief(map, relief, DEFAULT_RELIEF, new Set([10 * 24 + 3]))).toBe(true);
    expect(relief.sandy).toEqual(buildRelief(map, new Set()).sandy);
  });
});
