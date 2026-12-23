import { describe, expect, it } from 'vitest';
import { emptyMap } from '../../world/mapgen';
import { Terrain, type GameMap } from '../../world/tiles';
import { buildField } from './field';
import { SOFT_LAND, SOFT_SPAN, SURF_RES, shoreExposure } from './surfShore';

/** Land of `kind` where `land` says so, in a sea of 32 x 32 tiles. */
function sea(land: (x: number, y: number) => boolean, kind = Terrain.Sand): GameMap {
  const m = emptyMap(1, 32, 32);
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 32; x++) m.terrain[y * 32 + x] = land(x, y) ? kind : Terrain.Water;
  return m;
}
const picture = (m: GameMap) => shoreExposure(m, buildField(m)!);
/** Where tile (x, y) has its texel in it. */
const texel = (m: GameMap, x: number, y: number) =>
  ((y * SURF_RES + 1) * m.w * SURF_RES + x * SURF_RES + 1) * 4;
/** How open tile (x, y) lies to a wind that blows along (dx, dy), as the shader reads it. */
function against(m: GameMap, x: number, y: number, dx: number, dy: number) {
  const p = picture(m),
    o = texel(m, x, y),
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

  it('is handed on to the water where the waves are first seen', () => {
    const m = sea((x) => x > 16);
    expect(against(m, 12, 16, 1, 0)).toBeGreaterThan(0.8);
  });

  it('knows the way to the shore, and rounds it off midway between two', () => {
    const away = (m: GameMap, x: number, y: number) =>
      (picture(m)[texel(m, x, y) + 3] / 255) * SOFT_SPAN - SOFT_LAND;
    const m = sea((x) => x > 16);
    expect(away(m, 13, 16)).toBeGreaterThan(2.5);
    expect(away(m, 13, 16)).toBeLessThan(4.5);
    expect(away(m, 18, 16)).toBeLessThan(-0.5);
    // no ridge in the middle of a sound: the step from tile to tile turns gently
    const sound = sea((x) => x > 20 || x < 12),
      at = [14, 15, 16, 17, 18].map((x) => away(sound, x, 16));
    for (let k = 1; k + 1 < at.length; k++)
      expect(Math.abs(at[k + 1] - 2 * at[k] + at[k - 1])).toBeLessThan(1.4);
  });
});
