import { describe, expect, it } from 'vitest';
import { chunkHolds, MAX_NAMED, MIN_SHARE } from './chunkHolds';
import { Biome, Terrain } from '../world/tiles';

/** A map of `w` x `h` tiles whose terrain and biome come from two functions. */
const mapOf = (
  w: number,
  h: number,
  at: (x: number, y: number) => [Terrain, Biome],
): Parameters<typeof chunkHolds>[0] => {
  const terrain = new Uint8Array(w * h);
  const biome = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) [terrain[y * w + x], biome[y * w + x]] = at(x, y);
  return { w, h, terrain, biome } as never;
};

describe('chunkHolds', () => {
  const rect = { x: 0, y: 0, w: 10, h: 10 };
  it('counts water apart, and shares the dry land among its biomes', () => {
    // the left 3 columns water, the rest: 4 columns of plains, 3 of forest
    const m = mapOf(10, 10, (x) =>
      x < 3
        ? [Terrain.Water, Biome.Lake]
        : x < 7
          ? [Terrain.Grass, Biome.Plains]
          : [Terrain.Forest, Biome.Forest],
    );
    const h = chunkHolds(m, rect);
    expect(h.water).toBe(30);
    expect(h.land.map((l) => l.biome)).toEqual([Biome.Plains, Biome.Forest]);
    expect(h.land.map((l) => l.share)).toEqual([57, 43]);
  });
  it('leaves out a biome under the minimum share and names at most the largest few', () => {
    const m = mapOf(10, 10, (x, y) =>
      y === 0 && x === 0 ? [Terrain.Sand, Biome.Beach] : [Terrain.Grass, Biome.Plains],
    );
    const h = chunkHolds(m, rect);
    expect(1 / 100).toBeLessThan(MIN_SHARE / 100);
    expect(h.land.map((l) => l.biome)).toEqual([Biome.Plains]);
    const four = mapOf(10, 10, (x) => [
      Terrain.Grass,
      [Biome.Plains, Biome.Forest, Biome.Desert, Biome.Taiga][x % 4],
    ]);
    expect(chunkHolds(four, rect).land.length).toBeLessThanOrEqual(MAX_NAMED);
  });
  it('is all water, with no land to name, for open sea', () => {
    const m = mapOf(10, 10, () => [Terrain.Water, Biome.Ocean]);
    expect(chunkHolds(m, rect)).toEqual({ water: 100, land: [] });
  });
  it('reads only the rectangle, and stays inside the map', () => {
    const m = mapOf(10, 10, (x) =>
      x < 5 ? [Terrain.Water, Biome.Ocean] : [Terrain.Grass, Biome.Plains],
    );
    expect(chunkHolds(m, { x: 5, y: 0, w: 20, h: 20 }).water).toBe(0);
  });
});
