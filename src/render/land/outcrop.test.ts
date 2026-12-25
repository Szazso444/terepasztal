import { describe, expect, it } from 'vitest';
import { emptyMap } from '../../world/mapgen';
import { Biome, Terrain, type GameMap } from '../../world/tiles';
import { buildRelief, reliefHeight } from '../terrainRelief';
import { Outcrops, rockiness } from './outcrop';

/** A stony plateau `rise` levels up in the middle of level ground. */
function plateau(rise: number, biome: Biome = Biome.Mountain): GameMap {
  const map = emptyMap(5, 40, 40);
  map.generatedLevel = new Uint8Array(40 * 40);
  for (let y = 10; y < 30; y++)
    for (let x = 10; x < 30; x++) {
      const k = y * 40 + x;
      map.generatedLevel[k] = rise;
      map.biome[k] = biome;
      if (biome === Biome.Mountain) map.terrain[k] = Terrain.Mountain;
    }
  return map;
}
/** The stones of map rectangle (x, y, 8, 8), by the pixel of the world's picture. */
function paint(map: GameMap, x: number, y: number, free = (_: number) => true) {
  const relief = buildRelief(map, new Set()),
    stones = new Outcrops(),
    left = (x - y - 8) * 32 - 4,
    top = (x + y - 1) * 16 - 100,
    width = 16 * 32 + 8,
    height = 16 * 16 + 112,
    out = [0, 0, 0];
  stones.begin(
    map,
    relief,
    { x, y, w: 8, h: 8 },
    { left, top, width, height, scale: 1 },
    (a, b) => reliefHeight(map, relief, a, b),
    free,
  );
  const at = (X: number, Y: number) => {
    const p = (Y - top) * width + X - left;
    if (!stones.rock(p)) return `${stones.light(p)}`;
    stones.colour(p, out);
    return out.join();
  };
  let rock = 0;
  for (let p = 0; p < width * height; p++) if (stones.rock(p)) rock++;
  return { at, rock, left, top, width, height };
}
const steps = (map: GameMap) => {
  const levels = buildRelief(map, new Set()).tiles!,
    out: number[] = [];
  for (let n = 10; n < 30; n++)
    for (const [x, y, axis] of [
      [29, n, 0],
      [n, 29, 1],
    ] as const)
      out.push(rockiness(map, levels, { x, y, axis, lo: 0, hi: 0 }));
  return out;
};

describe('the stones of a step', () => {
  it('are the same in two chunks where their pictures overlap', () => {
    const map = plateau(3),
      a = paint(map, 24, 16),
      b = paint(map, 24, 24);
    let seen = 0;
    // the pixels of tiles well inside both margins
    for (let Y = b.top + 60; Y < a.top + a.height - 60; Y++)
      for (
        let X = Math.max(a.left, b.left) + 40;
        X < Math.min(a.left + a.width, b.left + b.width) - 40;
        X++
      ) {
        const x = X / 64 + Y / 32,
          y = Y / 32 - X / 64;
        if (x < 26 || x > 31 || y < 22.5 || y > 24.5) continue;
        expect(b.at(X, Y)).toBe(a.at(X, Y));
        if (a.at(X, Y).includes(',')) seen++;
      }
    expect(seen).toBeGreaterThan(100);
  });

  it('stand on most tall steps of a mountain, on few low ones, and seldom on a green hill', () => {
    const share = (map: GameMap) => {
      const list = steps(map);
      return list.filter((v) => v > 0).length / list.length;
    };
    const tall = share(plateau(3)),
      low = share(plateau(1)),
      green = share(plateau(1, Biome.Plains));
    expect(tall).toBeGreaterThan(0.6);
    expect(low).toBeLessThan(tall);
    expect(green).toBeLessThan(0.2);
  });

  it('never stand in the red country, in the desert, or where something is built', () => {
    for (const biome of [Biome.Mesa, Biome.Desert]) {
      const map = plateau(3, biome);
      map.climate = Uint8Array.from(map.biome);
      expect(Math.max(...steps(map))).toBeLessThanOrEqual(-0.5);
    }
    expect(paint(plateau(3), 24, 16).rock).toBeGreaterThan(500);
    expect(paint(plateau(3), 24, 16, () => false).rock).toBe(0);
  });

  it('have a light top, a face in half light and a dark one', () => {
    const { at, left, top, width, height } = paint(plateau(3), 24, 24),
      lumas: number[] = [];
    for (let Y = top; Y < top + height; Y++)
      for (let X = left; X < left + width; X++) {
        const c = at(X, Y).split(',').map(Number);
        if (c.length === 3) lumas.push(0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]);
      }
    const share = (a: number, b: number) =>
      lumas.filter((l) => l >= a && l < b).length / lumas.length;
    expect(share(170, 256)).toBeGreaterThan(0.08);
    expect(share(115, 170)).toBeGreaterThan(0.2);
    expect(share(0, 115)).toBeGreaterThan(0.15);
  });
});
