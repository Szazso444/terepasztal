import { describe, expect, it } from 'vitest';
import { emptyMap, generateMap } from '../world/mapgen';
import { Terrain, terrainAt } from '../world/tiles';
import {
  HARVEST_FULL,
  HARVEST_RADIUS,
  STATION_DEFS,
  harvestBreakdown,
  stationDef,
} from './stations';

// Quarries and mines count mountain tiles (#377): Terrain.Mountain marks the raised heart of a
// rock field, so the match is on terrain and a tile counts once whatever its biome.

const SIZE = 24;
const X = 10;
const Y = 10;
const ROCK_IDS = STATION_DEFS.filter((d) => d.terrain === 'rock').map((d) => d.id);
const OTHER_IDS = STATION_DEFS.filter((d) => d.terrain && d.terrain !== 'rock').map((d) => d.id);

function grass() {
  return emptyMap(7, SIZE, SIZE, Terrain.Grass);
}

/** The sum as it was before #377: rock and hill only, in harvestBreakdown's own order. */
function oldRockSum(map: ReturnType<typeof grass>, x: number, y: number): number {
  let sum = 0;
  for (let dy = -HARVEST_RADIUS; dy <= HARVEST_RADIUS; dy++)
    for (let dx = -HARVEST_RADIUS; dx <= HARVEST_RADIUS; dx++) {
      if (!dx && !dy) continue;
      const tx = x + dx;
      const ty = y + dy;
      if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) continue;
      const t = terrainAt(map, tx, ty);
      if (t === Terrain.Rock || t === Terrain.Hill)
        sum += 1 / (1 + Math.max(Math.abs(dx), Math.abs(dy)));
    }
  return sum;
}

describe('quarries and mines count mountain tiles', () => {
  it('names the quarry and, in the full chain, both mines', () => {
    expect(ROCK_IDS).toContain('quarry');
    expect(ROCK_IDS.length).toBeGreaterThanOrEqual(3);
  });

  it.each(ROCK_IDS)('%s counts a mountain tile at distance 1 in ring 1', (id) => {
    const map = grass();
    const before = harvestBreakdown(map, X, Y, id, 1, 'spring')!;
    map.terrain[Y * SIZE + X + 1] = Terrain.Mountain;
    const after = harvestBreakdown(map, X, Y, id, 1, 'spring')!;
    expect(after.rings[0].n).toBe(before.rings[0].n + 1);
    expect(after.sum - before.sum).toBeCloseTo(1 / 2, 12);
    expect(after.raw - before.raw).toBeCloseTo(1 / 2 / HARVEST_FULL, 12);
    expect(after.cells.count).toBe(1);
  });

  it.each(ROCK_IDS)('%s counts glacier ice for nothing', (id) => {
    const map = grass();
    map.terrain[Y * SIZE + X + 1] = Terrain.Ice;
    expect(harvestBreakdown(map, X, Y, id, 1, 'spring')!.sum).toBe(0);
  });

  it.each(OTHER_IDS)('%s is unchanged by mountains in range', (id) => {
    const map = grass();
    // the same row as rock first, which none of them counts, then as mountain
    for (let dx = -HARVEST_RADIUS; dx <= HARVEST_RADIUS; dx++)
      map.terrain[(Y - 2) * SIZE + X + dx] = Terrain.Rock;
    const before = harvestBreakdown(map, X, Y, id, 1, 'spring')!;
    for (let dx = -HARVEST_RADIUS; dx <= HARVEST_RADIUS; dx++)
      map.terrain[(Y - 2) * SIZE + X + dx] = Terrain.Mountain;
    const after = harvestBreakdown(map, X, Y, id, 1, 'spring')!;
    expect(after.sum).toBe(before.sum);
    expect(after.factor).toBe(before.factor);
  });

  it('adds exactly the mountain weights on seeded maps, and is bit-equal with none in range', () => {
    let withMountain = 0;
    let without = 0;
    for (const seed of [1, 7, 42]) {
      const map = generateMap(seed);
      for (let y = 0; y < map.h; y += 2)
        for (let x = 0; x < map.w; x += 2) {
          const b = harvestBreakdown(map, x, y, 'quarry', 1, 'spring')!;
          let mountains = 0;
          for (let i = 0; i < b.cells.count; i++)
            if (terrainAt(map, b.cells.x[i], b.cells.y[i]) === Terrain.Mountain)
              mountains += b.cells.weight[i];
          const old = oldRockSum(map, x, y);
          if (mountains === 0) {
            without++;
            expect(b.sum).toBe(old);
          } else {
            withMountain++;
            expect(b.sum).toBeCloseTo(old + mountains, 9);
          }
        }
    }
    expect(withMountain).toBeGreaterThan(0);
    expect(without).toBeGreaterThan(0);
  });

  it('keeps the station table as the tests assume', () => {
    expect(stationDef('quarry').terrain).toBe('rock');
  });
});
