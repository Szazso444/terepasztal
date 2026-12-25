import { describe, expect, it } from 'vitest';
import { generateMap } from '../world/mapgen';
import { Biome, Terrain, climateAtIndex } from '../world/tiles';
import { clearing, puffAt, shaftLight } from './forestLife';

describe('the light in the woods', () => {
  it('is gone at night, faint at noon and strongest while the sun is low', () => {
    for (const h of [0, 2, 4, 21.5, 23]) expect(shaftLight(h), `${h}`).toBe(0);
    expect(shaftLight(12)).toBeGreaterThan(0);
    expect(shaftLight(18.4)).toBeGreaterThan(shaftLight(12) * 3);
    expect(shaftLight(6.6)).toBeGreaterThan(shaftLight(12) * 3);
    for (let h = 0; h < 24; h += 0.05) {
      expect(shaftLight(h)).toBeLessThanOrEqual(1);
      expect(Math.abs(shaftLight(h + 0.05) - shaftLight(h))).toBeLessThan(0.21);
    }
  });

  it('falls on open ground of a forest country with wood toward the sun', () => {
    const map = generateMap(4242, { w: 96, h: 96 });
    let n = 0;
    for (let y = 0; y < map.h; y++)
      for (let x = 0; x < map.w; x++) {
        if (!clearing(map, x, y)) continue;
        n++;
        const i = y * map.w + x;
        expect(map.terrain[i]).toBe(Terrain.Grass);
        expect(climateAtIndex(map, i)).toBe(Biome.Forest);
        expect([-1, -2, map.w - 2].some((d) => map.terrain[i + d] === Terrain.Forest)).toBe(true);
      }
    expect(n).toBeGreaterThan(5);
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
