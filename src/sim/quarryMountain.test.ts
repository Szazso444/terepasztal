import { describe, expect, it } from 'vitest';
import { emptyMap, generateMap } from '../world/mapgen';
import { Terrain, terrainAt } from '../world/tiles';
import {
  HARVEST_RADIUS,
  STATION_DEFS,
  harvestBreakdown,
  stationDef,
  territoryCap,
  fullFactor,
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

/** Tiles of one of `kinds` in the square round (x, y), its middle left out, counted apart from the code. */
function around(map: ReturnType<typeof grass>, x: number, y: number, kinds: Terrain[]): number {
  let n = 0;
  for (let ty = Math.max(0, y - HARVEST_RADIUS); ty < map.h && ty <= y + HARVEST_RADIUS; ty++)
    for (let tx = Math.max(0, x - HARVEST_RADIUS); tx < map.w && tx <= x + HARVEST_RADIUS; tx++)
      if ((tx !== x || ty !== y) && kinds.includes(terrainAt(map, tx, ty))) n++;
  return n;
}

describe('quarries and mines count mountain tiles', () => {
  it('names the quarry and, in the full chain, both mines', () => {
    expect(ROCK_IDS).toContain('quarry');
    expect(ROCK_IDS.length).toBeGreaterThanOrEqual(3);
  });

  it.each(ROCK_IDS)('%s claims a mountain tile beside it as one tile of its ground', (id) => {
    const map = grass();
    const before = harvestBreakdown(map, X, Y, id, 1, 'spring')!;
    expect(before.tiles).toBe(0);
    map.terrain[Y * SIZE + X + 1] = Terrain.Mountain;
    const after = harvestBreakdown(map, X, Y, id, 1, 'spring')!;
    expect(after.tiles).toBe(1);
    expect([after.cells.count, after.cells.x[0], after.cells.y[0]]).toEqual([1, X + 1, Y]);
    expect(after.factor).toBeCloseTo(fullFactor(id) / territoryCap(id), 12);
  });

  it.each(ROCK_IDS)('%s counts glacier ice for nothing', (id) => {
    const map = grass();
    map.terrain[Y * SIZE + X + 1] = Terrain.Ice;
    expect(harvestBreakdown(map, X, Y, id, 1, 'spring')!.tiles).toBe(0);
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
    expect(after.tiles).toBe(before.tiles);
    expect(after.factor).toBe(before.factor);
  });

  // three generated maps, every second tile of each: about two seconds alone
  it('counts mountain with rock and hill on seeded maps, up to a full territory', () => {
    let withMountain = 0;
    let without = 0;
    const wrong: string[] = [];
    const cap = territoryCap('quarry');
    for (const seed of [1, 7, 42]) {
      const map = generateMap(seed);
      for (let y = 0; y < map.h; y += 2)
        for (let x = 0; x < map.w; x += 2) {
          const b = harvestBreakdown(map, x, y, 'quarry', 1, 'spring')!;
          const mountains = around(map, x, y, [Terrain.Mountain]);
          const rock = around(map, x, y, [Terrain.Rock, Terrain.Hill]);
          if (mountains === 0) without++;
          else withMountain++;
          if (b.tiles !== Math.min(cap, rock + mountains)) wrong.push(`seed ${seed} at ${x},${y}`);
        }
    }
    expect(wrong).toEqual([]);
    expect(withMountain).toBeGreaterThan(0);
    expect(without).toBeGreaterThan(0);
  }, 30_000);

  it('keeps the station table as the tests assume', () => {
    expect(stationDef('quarry').terrain).toBe('rock');
  });
});
