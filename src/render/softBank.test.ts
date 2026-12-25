import { describe, expect, it } from 'vitest';
import { emptyMap } from '../world/mapgen';
import { DEFAULT_RELIEF, buildRelief, reliefHeight } from './terrainRelief';

const step = DEFAULT_RELIEF.step;
/** Ground whose upper half lies one level up, its edge a stair across the grid. */
function stair() {
  const map = emptyMap(9, 40, 40);
  map.generatedLevel = new Uint8Array(1600);
  for (let y = 2; y < 38; y++)
    for (let x = 2; x < 38; x++) map.generatedLevel[y * 40 + x] = x + y < 40 ? 1 : 0;
  return map;
}

describe('the soft edge of a level', () => {
  const map = stair(),
    soft = buildRelief(map, new Set()),
    plain = buildRelief(map, new Set(), { ...DEFAULT_RELIEF, crags: false });
  /** How far the edge swings either side of the straight line through its zigzag, in tiles. */
  const swing = (relief: typeof soft) => {
    const offs: number[] = [];
    for (let a = -10; a < 10; a += 0.05) {
      let d = -1.2;
      while (d < 1.2 && reliefHeight(map, relief, 20 + a + d, 20 - a + d) > step / 2) d += 0.01;
      offs.push(d);
    }
    const mean = offs.reduce((s, v) => s + v, 0) / offs.length;
    return Math.sqrt(offs.reduce((s, v) => s + (v - mean) ** 2, 0) / offs.length);
  };

  it('runs through the middle of a zigzag instead of along it', () => {
    expect(swing(soft)).toBeLessThan(swing(plain) * 0.75);
  });

  it('keeps every tile at its level about its middle, and has no jump anywhere', () => {
    for (let y = 1; y < 39; y++)
      for (let x = 1; x < 39; x++) {
        const own = soft.tiles![y * 40 + x] * step;
        for (const [dx, dy] of [
          [0, 0],
          [0.15, -0.15],
          [-0.15, 0.1],
        ])
          expect(reliefHeight(map, soft, x + dx, y + dy)).toBeCloseTo(own, 4);
      }
    for (let y = 8; y < 32; y += 0.23)
      for (let x = 8; x < 32; x += 0.0137)
        expect(
          Math.abs(reliefHeight(map, soft, x + 0.001, y) - reliefHeight(map, soft, x, y)),
        ).toBeLessThan(step * 0.02);
  });

  it('leaves the plain banks as they were without `crags`', () => {
    expect(plain.soft).toBeUndefined();
    // straight along the side of a tile
    for (const t of [-0.1, 0, 0.1])
      expect(reliefHeight(map, plain, 20.5, 19 + t)).toBeCloseTo(step / 2, 4);
  });
});
