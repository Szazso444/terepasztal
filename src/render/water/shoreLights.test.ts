import { describe, expect, it } from 'vitest';
import { Terrain } from '../../world/tiles';
import type { ShoreLight } from './parts';
import { lightWater, windowSpots } from './shoreLights';

describe('the windows whose light falls on water', () => {
  it('finds each group of lit windows once, at its middle, with its foot below it', () => {
    const w = 100,
      h = 50,
      lit = new Uint32Array(w),
      rows = new Float64Array(w),
      foot = new Uint32Array(w).fill(39);
    for (const [from, to, row] of [
      [10, 14, 20],
      [60, 62, 30],
    ])
      for (let x = from; x <= to; x++) {
        lit[x] = 2;
        rows[x] = 2 * row;
      }
    const spots = windowSpots(lit, rows, foot, w, h);
    expect(spots.map((s) => s.u)).toEqual([0.125, 0.615]);
    expect(spots.map((s) => s.v * h)).toEqual([20, 30]);
    for (const s of spots) expect(s.foot).toBeGreaterThan(s.v);
    expect(windowSpots(new Uint32Array(w), rows, foot, w, h)).toEqual([]);
  });

  it('makes one light of two windows close beside each other, two of two apart', () => {
    const terrain = new Uint8Array(400).fill(Terrain.Water),
      at = { left: -20, top: 280, width: 40, height: 40, ground: 0 },
      lights = (apart: number) => {
        const out: ShoreLight[] = [],
          spots = [0.5, 0.5 + apart / 40].map((u) => ({ u, v: 0.4, foot: 1 }));
        lightWater({ w: 20, h: 20, terrain }, () => 0, at, spots, out);
        return out.length;
      };
    expect(lights(4)).toBe(1);
    expect(lights(12)).toBe(2);
  });

  it('lights water before the building and none behind it or far from it', () => {
    const w = 20,
      h = 20,
      spots = [{ u: 0.5, v: 0.4, foot: 1 }],
      // a picture 40 px high whose foot stands at the middle of tile (10, 10)
      at = { left: -20, top: 280, width: 40, height: 40, ground: 0 },
      seen = (water: (x: number, y: number) => boolean) => {
        const terrain = new Uint8Array(w * h).fill(Terrain.Grass),
          out: ShoreLight[] = [];
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) if (water(x, y)) terrain[y * w + x] = Terrain.Water;
        lightWater({ w, h, terrain }, () => 0, at, spots, out);
        return out;
      };
    expect(seen((x, y) => x + y > 21)).toHaveLength(1);
    expect(seen((x, y) => x + y > 21)[0].up).toBeCloseTo(24);
    expect(seen((x, y) => x + y < 20)).toHaveLength(0);
    expect(seen((x, y) => x + y > 32)).toHaveLength(0);
  });
});
