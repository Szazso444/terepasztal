import { describe, expect, it } from 'vitest';
import table from '../../../public/assets/land_desert.json';
import { tileLevels } from '../../world/elevation';
import { generateMap } from '../../world/mapgen';
import { Biome, Terrain, climateAtIndex } from '../../world/tiles';
import { LAID, LAID_MARK, laidEntry, strewnOn } from './laid';
import { POOL_SIZE, ShadePainter } from './shade';

const map = generateMap(31337, { w: 160, h: 160 }),
  levels = tileLevels(map);

describe('what is laid into the ground of the desert', () => {
  it('has a picture for each of its names', () => {
    for (const id of LAID) expect(table.frames, id).toHaveProperty([`land_desert/${id}`]);
  });

  it('lies on the dry land of the desert alone, on the level of its tile', () => {
    let any = 0;
    for (let y = 0; y < map.h; y++)
      for (let x = 0; x < map.w; x++) {
        const list = strewnOn(map, levels, x, y, 10),
          k = y * map.w + x;
        if (!list.length) continue;
        any++;
        expect(climateAtIndex(map, k)).toBe(Biome.Desert);
        expect(map.terrain[k]).not.toBe(Terrain.Water);
        const edge = [1, -1, map.w, -map.w].some((d) => levels[k + d] !== levels[k]);
        for (const s of list) {
          const u = s.x / 32,
            v = (s.y + levels[k] * 10) / 16,
            off = Math.max(Math.abs((u + v) / 2 - x), Math.abs((v - u) / 2 - y));
          // on a tile with a bank it keeps to the middle, which is level
          expect(off).toBeLessThan(edge ? 0.36 : 0.75);
        }
      }
    expect(any).toBeGreaterThan(50);
  });

  it('is no pool of shade', () => {
    const entry = laidEntry(20, 20, 1, 1, 'heap_0', 0xffffff),
      shade = new ShadePainter();
    expect(entry).toHaveLength(POOL_SIZE);
    expect(entry[POOL_SIZE - 1]).toBe(LAID_MARK);
    shade.begin(entry, { left: 0, top: 0, width: 40, height: 40, scale: 1 });
    expect(shade.any).toBe(false);
  });
});
