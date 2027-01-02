import { describe, expect, it } from 'vitest';
import { emptyMap, generateMap } from '../../world/mapgen';
import { Biome, Terrain, type GameMap } from '../../world/tiles';
import { buildRelief, reliefHeight } from '../terrainRelief';

/** A canyon whose walls run in short stairs, with a corner on every other tile. */
function stairs(): GameMap {
  const size = 64,
    map = emptyMap(777, size, size, Terrain.Sand, 0, 0),
    levels = new Uint8Array(size * size).map((_, k) => {
      const x = k % size,
        y = Math.floor(k / size);
      return Math.abs((x + y) / 2 - 31 - 3 * Math.sin((x - y) * 0.2)) < 5 ? 0 : 6;
    });
  map.biome.fill(Biome.Mesa);
  map.climate = new Uint8Array(size * size).fill(Biome.Mesa);
  levels.forEach((l, k) => l && (map.terrain[k] = Terrain.Rock));
  map.generatedLevel = levels;
  return map;
}

describe('the middle of a tile of the red country', () => {
  it('keeps its level, however far the rim wanders', () => {
    const maps = [777, 181, 387].map((seed) =>
      generateMap(seed, { w: 160, h: 160 } as Parameters<typeof generateMap>[1]),
    );
    for (const map of [...maps, stairs()]) {
      const relief = buildRelief(map, new Set());
      let all = 0;
      const gone: string[] = [];
      for (let y = 2; y < map.h - 2; y++)
        for (let x = 2; x < map.w - 2; x++) {
          const k = y * map.w + x;
          if (!relief.mesa?.[k] || !relief.tiles![k]) continue;
          all++;
          const level = relief.tiles![k] * relief.style.step;
          if (Math.abs(reliefHeight(map, relief, x, y) - level) > 1) gone.push(`${x},${y}`);
        }
      expect(all).toBeGreaterThan(20);
      expect(gone, `${gone.length} of ${all}`).toEqual([]);
    }
  });
});
