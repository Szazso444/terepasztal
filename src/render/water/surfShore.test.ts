import { describe, expect, it } from 'vitest';
import { emptyMap } from '../../world/mapgen';
import { Terrain, type GameMap } from '../../world/tiles';
import { shoreExposure } from './surfShore';

/** Land of `kind` where `land` says so, in a sea of 32 x 32 tiles. */
function sea(land: (x: number, y: number) => boolean, kind = Terrain.Sand): GameMap {
  const m = emptyMap(1, 32, 32);
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 32; x++) m.terrain[y * 32 + x] = land(x, y) ? kind : Terrain.Water;
  return m;
}
/** How open tile (x, y) lies to a wind that blows along (dx, dy), as the shader reads it. */
function against(m: GameMap, x: number, y: number, dx: number, dy: number) {
  const p = shoreExposure(m),
    o = (y * m.w + x) * 4,
    v = (c: number) => (p[o + c] / 255) * 2 - 1;
  return p[o] / 255 - (v(1) * dx + v(2) * dy);
}

describe('how open a shore lies to the waves', () => {
  it('is most where the wind blows at it over open water, and least in the lee', () => {
    const m = sea((x) => x > 16);
    for (const x of [16, 17]) {
      const at = against(m, x, 16, 1, 0),
        along = against(m, x, 16, 0, 1),
        off = against(m, x, 16, -1, 0);
      expect(at).toBeGreaterThan(0.9);
      expect(along).toBeLessThan(at);
      expect(off).toBeLessThan(0.1);
      expect(off).toBeLessThan(along);
    }
  });

  it('is far less in a narrow sound, whichever way the wind blows across it', () => {
    const m = sea((x) => x > 16 || x < 14),
      open = against(
        sea((x) => x > 16),
        16,
        16,
        1,
        0,
      );
    for (const way of [1, -1]) expect(against(m, 16, 16, way, 0)).toBeLessThan(open * 0.6);
  });

  it('tells sand to run up from other ground', () => {
    const inside = (16 * 32 + 20) * 4 + 3;
    expect(shoreExposure(sea((x) => x > 16))[inside]).toBeGreaterThan(200);
    expect(shoreExposure(sea((x) => x > 16, Terrain.Rock))[inside]).toBe(0);
  });
});
