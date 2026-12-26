import { describe, expect, it } from 'vitest';
import { generateMap } from '../world/mapgen';
import { Biome, Terrain, climateAtIndex } from '../world/tiles';
import { isTree } from './assetScale';
import { crowded, woodlandAt } from './land/woods';
import { clearing, puffAt, shaftLight } from './forestLife';

describe('the light in the woods', () => {
  it('is there while the sun is low, and neither at night nor at noon', () => {
    for (const h of [0, 2, 4, 11, 12, 14, 21.5, 23]) expect(shaftLight(h), `${h}`).toBe(0);
    expect(shaftLight(18.4)).toBeGreaterThan(0.9);
    expect(shaftLight(6.6)).toBeGreaterThan(0.7);
    for (let h = 0; h < 24; h += 0.05) {
      expect(shaftLight(h)).toBeLessThanOrEqual(1);
      expect(Math.abs(shaftLight(h + 0.05) - shaftLight(h))).toBeLessThan(0.21);
    }
  });

  it('falls through the gaps of a wood, and on open ground with wood toward the sun', () => {
    const map = generateMap(4242, { w: 96, h: 96 });
    let n = 0,
      gaps = 0;
    for (let y = 0; y < map.h; y++)
      for (let x = 0; x < map.w; x++) {
        if (!clearing(map, x, y)) continue;
        n++;
        const i = y * map.w + x;
        expect(climateAtIndex(map, i)).toBe(Biome.Forest);
        if (map.terrain[i] === Terrain.Forest) {
          gaps++;
          // no tree of the map's is drawn there
          for (const p of map.props.get(i) ?? [])
            if (woodlandAt(map, x, y, p) && isTree(p.kind))
              expect(crowded(map, x, y, p) || p.kind === 'palm' || p.kind === 'spruce').toBe(true);
          continue;
        }
        expect(map.terrain[i]).toBe(Terrain.Grass);
        expect([-1, -2, map.w - 2].some((d) => map.terrain[i + d] === Terrain.Forest)).toBe(true);
      }
    expect(n).toBeGreaterThan(5);
    expect(gaps).toBeGreaterThan(2);
  });
});

describe('the smoke of a kiln', () => {
  it('climbs, spreads and is thin at both ends of its life', () => {
    for (let k = 0; k < 9; k++)
      for (let t = 0; t < 20; t += 0.1) {
        const p = puffAt(k, t, 0.4, 0.5);
        expect(p.alpha).toBeGreaterThanOrEqual(0);
        expect(p.alpha).toBeLessThan(0.51);
        // a puff that begins again is not seen to jump
        if (Math.abs(puffAt(k, t + 0.1, 0.4, 0.5).up - p.up) > 5)
          expect(p.alpha).toBeLessThan(0.05);
      }
  });
});
