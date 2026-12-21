import { describe, expect, it } from 'vitest';
import { generateMap } from '../world/mapgen';
import { isTree } from './assetScale';
import { Material } from './landscapeModel';
import { paintedWater, surfaceMaterial } from './terrainMaterials';
import { WET, treeStands } from './treeGround';

describe('treeStands', () => {
  const maps = [7412, 905].map((seed) => generateMap(seed, { w: 96, h: 96 }));

  it('is false over painted water and over bare rock, whatever the tile says', () => {
    for (const map of maps)
      for (let y = 0; y < map.h; y += 1)
        for (let x = 0; x < map.w; x += 1)
          for (const [dx, dy] of [
            [0.1, 0.2],
            [0.6, 0.7],
          ]) {
            const wet = paintedWater(map, x + dx, y + dy) >= WET,
              m = surfaceMaterial(map, x + dx, y + dy),
              bare = m === Material.Rock || m === Material.Water || m === Material.River;
            if (wet || bare) expect(treeStands(map, x + dx, y + dy), `${x},${y}`).toBe(false);
          }
  });

  it('keeps nearly every tree the map grew: the check only takes the odd one the shore reached', () => {
    for (const map of maps) {
      let trees = 0,
        held = 0;
      for (const [i, list] of map.props) {
        const x = i % map.w,
          y = Math.floor(i / map.w);
        for (const p of list) {
          if (!isTree(p.kind)) continue;
          trees++;
          if (treeStands(map, x + p.ox, y + p.oy)) held++;
        }
      }
      expect(trees).toBeGreaterThan(500);
      expect(held / trees).toBeGreaterThan(0.97);
    }
  });
});
