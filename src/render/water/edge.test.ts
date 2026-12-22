import { describe, expect, it } from 'vitest';
import { emptyMap } from '../../world/mapgen';
import { Biome, Terrain } from '../../world/tiles';
import { COAST_TILES } from '../edgeCoast';
import { EDGE_SEA, coastSide, rimmed, withoutRim } from './edge';
import { FAR, FIELD_RES, buildField } from './field';

const W = 30,
  H = 24;
/** A map of grass alone: all the water about it is the sea past its edge. */
const land = () => {
  const m = emptyMap(5, W, H, Terrain.Grass, 12, -7);
  m.biome.fill(Biome.Plains);
  return m;
};
const fieldOf = (m: ReturnType<typeof land>) =>
  buildField(rimmed(m), undefined, (x, y) => coastSide(x - EDGE_SEA, y - EDGE_SEA, m.w, m.h))!;

describe('the sea round the map', () => {
  it('puts sea round the map and leaves the map itself where it was', () => {
    const m = land();
    m.terrain[3 * W + 5] = Terrain.Rock;
    const r = rimmed(m);
    expect([r.w, r.h]).toEqual([W + 2 * EDGE_SEA, H + 2 * EDGE_SEA]);
    // the same place in the world, so the noise read there is the same
    expect([r.originX + EDGE_SEA, r.originY + EDGE_SEA]).toEqual([m.originX, m.originY]);
    for (let y = 0; y < r.h; y++)
      for (let x = 0; x < r.w; x++) {
        const u = x - EDGE_SEA,
          v = y - EDGE_SEA,
          inside = u >= 0 && v >= 0 && u < W && v < H;
        expect(r.terrain[y * r.w + x]).toBe(inside ? m.terrain[v * W + u] : Terrain.Water);
      }
    expect(m.terrain.length).toBe(W * H);
  });

  it('has the coast in from the outline everywhere, and never past the tiles it may take', () => {
    for (let t = 0; t <= W; t += 0.13) {
      // on the outline itself there is water already
      expect(coastSide(t - 0.5, -0.5, W, H)).toBeGreaterThan(0.3);
      expect(coastSide(t - 0.5, H - 0.5, W, H)).toBeGreaterThan(0.3);
    }
    for (let y = COAST_TILES; y < H - COAST_TILES; y++)
      for (let x = COAST_TILES; x < W - COAST_TILES; x++)
        expect(coastSide(x, y, W, H)).toBeLessThan(0);
  });

  it('gives a map with no water a shore along its edge that deepens outward', () => {
    const f = fieldOf(land()),
      R = FIELD_RES,
      depth = (x: number, y: number) =>
        f.near[
          (Math.floor((y + EDGE_SEA + 0.5) * R) * f.w * R + Math.floor((x + EDGE_SEA + 0.5) * R)) *
            4 +
            2
        ];
    expect(depth(15, 12)).toBe(0);
    for (const [x, y, dx, dy] of [
      [15, 0, 0, -1],
      [15, H - 1, 0, 1],
      [0, 12, -1, 0],
      [W - 1, 12, 1, 0],
    ]) {
      expect(depth(x + dx * 2, y + dy * 2), `${x},${y}`).toBeGreaterThan(depth(x, y));
      expect(depth(x + dx * 6, y + dy * 6), `${x},${y}`).toBeGreaterThan(
        depth(x + dx * 2, y + dy * 2),
      );
    }
  });

  it("hands the parts the map's own field, texel for texel", () => {
    const f = fieldOf(land()),
      cut = withoutRim(f),
      R = FIELD_RES;
    expect([cut.w, cut.h, cut.near.length]).toEqual([W, H, W * H * R * R * 4]);
    for (const [x, y] of [
      [0, 0],
      [W * R - 1, H * R - 1],
      [37, 101],
    ])
      for (const plane of ['near', 'lie'] as const) {
        const at = (y * W * R + x) * 4,
          from = ((y + EDGE_SEA * R) * f.w * R + x + EDGE_SEA * R) * 4;
        expect([...cut[plane].subarray(at, at + 4)]).toEqual([
          ...f[plane].subarray(from, from + 4),
        ]);
      }
    expect(FAR).toBeGreaterThan(EDGE_SEA);
  });
});
