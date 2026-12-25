import { describe, expect, it } from 'vitest';
import { emptyMap } from '../world/mapgen';
import { Biome, Terrain } from '../world/tiles';
import { FACE_REACH, crag, greyHeight } from './greyCliff';
import { greyFace, greyShare, readFace } from './greyRock';
import { DEFAULT_RELIEF, buildRelief, reliefHeight } from './terrainRelief';

const step = DEFAULT_RELIEF.step;
/** A long mountain step two levels high: up along x, or up along y when `turned`. */
function ridge(turned = false) {
  const map = emptyMap(5, 64, 64);
  map.generatedLevel = new Uint8Array(64 * 64);
  for (let y = 4; y < 60; y++)
    for (let x = 4; x < 60; x++) {
      const k = y * 64 + x;
      map.terrain[k] = Terrain.Mountain;
      map.biome[k] = Biome.Mountain;
      map.generatedLevel[k] = (turned ? y : x) >= 32 ? 3 : 1;
    }
  return { map, relief: buildRelief(map, new Set()) };
}

describe('a face of grey rock', () => {
  it('stays inside the width of a bank', () => expect(FACE_REACH).toBeLessThanOrEqual(0.34));

  it('stays between the lowest and the highest tile, and meets the next cell', () => {
    for (let n = 0; n < 2000; n++) {
      const l = [n % 7, (n * 3) % 5, (n * 5) % 4, (n * 7) % 7] as const,
        z = greyHeight(...l, (n % 13) / 13, (n % 17) / 17, n * 0.137, n * 0.071, step);
      expect(z).toBeGreaterThanOrEqual(Math.min(...l) * step - 1e-6);
      expect(z).toBeLessThanOrEqual(Math.max(...l) * step + 1e-6);
      const v = (n % 23) / 23,
        wx = 40 + (n % 9),
        left = greyHeight(n % 5, 3, (n * 3) % 7, 0, 1, v, wx, 12 + v, step),
        right = greyHeight(3, (n * 5) % 6, 0, n % 4, 0, v, wx, 12 + v, step);
      expect(left).toBeCloseTo(right, 3);
    }
  });

  it('runs for a while and sinks into the bank again; none where the land is not stony', () => {
    let faces = 0,
      banks = 0;
    for (let n = 0; n < 600; n++) {
      const g = crag(n * 0.11, n * 0.043, 0.64);
      if (g > 0.95) faces++;
      if (g < 0.05) banks++;
      expect(crag(n * 0.11, 7.3, 0)).toBe(0);
    }
    expect(faces).toBeGreaterThan(120);
    expect(banks).toBeGreaterThan(60);
  });

  it('is rock over most of its height and darker on the side away from the light', () => {
    const lumas = [false, true].map((turned) => {
      const { map, relief } = ridge(turned),
        height = (x: number, y: number) => reliefHeight(map, relief, x, y),
        out = greyFace();
      let luma = 0,
        rock = 0,
        looked = 0;
      for (let a = 8; a < 56; a += 0.05) {
        // where the surface crosses the middle of the step
        for (let t = 31.2; t < 31.9; t += 0.02) {
          const [x, y] = turned ? [a, t] : [t, a];
          if (Math.abs(height(x, y) - 2 * step) > 2) continue;
          out.share = greyShare(map, relief, x, y);
          if (out.share < 0.95) break;
          looked++;
          readFace(map, relief, height, x, y, height(x, y), [0, 0, 0], out);
          if (out.cover < 0.5) break;
          rock++;
          luma += 0.3 * out.color[0] + 0.59 * out.color[1] + 0.11 * out.color[2];
          break;
        }
      }
      expect(looked).toBeGreaterThan(200);
      expect(rock / looked).toBeGreaterThan(0.8);
      return luma / rock;
    });
    // up along x looks to the light, up along y away from it
    expect(lumas[1]).toBeLessThan(lumas[0] * 0.8);
  });
});
