import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { emptyMap } from '../../world/mapgen';
import { Biome, Terrain, type GameMap } from '../../world/tiles';
import { buildRelief } from '../terrainRelief';
import { Outcrops, rockiness, type StoneSheet } from './outcrop';

/** A stony plateau `rise` levels up in the middle of level ground. */
function plateau(rise: number, biome: Biome = Biome.Mountain, seed = 5): GameMap {
  const map = emptyMap(seed, 40, 40);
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
  stones.sheet = SHEET;
  stones.begin(map, relief, { x, y, w: 8, h: 8 }, { left, top, width, height, scale: 1 }, free);
  const at = (X: number, Y: number) => {
    const p = (Y - top) * width + X - left;
    if (!stones.rock(p)) return `${stones.turf(p)} ${stones.green(p)}`;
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
      out.push(rockiness(map, levels[y * 40 + x], { x, y, axis }));
  return out;
};

/** The painted stones as they ship. */
const table = JSON.parse(readFileSync('public/assets/land_stone.json', 'utf8')) as {
    resolution: number;
    frames: StoneSheet['frames'];
  },
  picture = PNG.sync.read(readFileSync('public/assets/land_stone.png')),
  SHEET: StoneSheet = {
    data: new Uint8ClampedArray(picture.data),
    width: picture.width,
    resolution: table.resolution,
    frames: Object.fromEntries(
      Object.entries(table.frames).map(([k, f]) => [k.split('/').pop()!, f]),
    ),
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
    // rock comes in runs, so one plateau has few of them: the share is that of a dozen worlds
    const share = (rise: number, biome?: Biome) => {
      const list = Array.from({ length: 12 }, (_, seed) =>
        steps(plateau(rise, biome, seed)),
      ).flat();
      return list.filter((v) => v > 0).length / list.length;
    };
    const tall = share(3),
      low = share(1),
      green = share(1, Biome.Plains);
    expect(tall).toBeGreaterThan(0.6);
    expect(low).toBeLessThan(tall);
    expect(green).toBeLessThan(0.2);
  });

  it('never stand in the red country, where the desert ends, or where something is built', () => {
    for (const biome of [Biome.Mesa, Biome.Desert]) {
      const map = plateau(3, biome);
      map.climate = Uint8Array.from(map.biome);
      expect(Math.max(...steps(map))).toBeLessThanOrEqual(-0.5);
    }
    expect(paint(plateau(3), 24, 16).rock).toBeGreaterThan(500);
    expect(paint(plateau(3), 24, 16, () => false).rock).toBe(0);
  });

  it('come out of the sand of a desert in a few places', () => {
    const list = Array.from({ length: 12 }, (_, seed) => {
      const map = plateau(1, Biome.Desert, seed);
      map.climate = new Uint8Array(40 * 40).fill(Biome.Desert);
      map.terrain.fill(Terrain.Sand);
      return steps(map);
    }).flat();
    const share = list.filter((v) => v > 0).length / list.length;
    expect(share).toBeGreaterThan(0.02);
    expect(share).toBeLessThan(0.35);
  });

  it('leave the ice alone, and are bare where it has cut into them', () => {
    const map = plateau(2);
    for (let n = 9; n < 31; n++) map.terrain[n * 40 + 29] = Terrain.Ice;
    expect(rockiness(map, 2, { x: 28, y: 20, axis: 0 })).toBeGreaterThan(0);
    expect(rockiness(map, 2, { x: 29, y: 29, axis: 1 })).toBeLessThan(0);
  });

  it('hide no ledge: the ground of every tile beside a step stays in sight', () => {
    // a hill of eight terraces, each a tile or two wide and one, two or three levels high
    for (const rise of [1, 2, 3])
      for (const deep of [1, 2])
        for (let seed = 0; seed < 4; seed++) {
          const map = plateau(0, Biome.Mountain, seed);
          for (let y = 0; y < 40; y++)
            for (let x = 0; x < 40; x++) {
              const ring = Math.max(0, Math.min(6, Math.ceil((34 - Math.max(x, y)) / deep)));
              map.generatedLevel![y * 40 + x] = Math.min(18, ring * rise);
              map.terrain[y * 40 + x] = Terrain.Mountain;
              map.biome[y * 40 + x] = Biome.Mountain;
            }
          const relief = buildRelief(map, new Set()),
            { at, left, top, width, height } = paint(map, 24, 24),
            step = relief.style.step;
          let tiles = 0;
          for (let y = 24; y < 32; y++)
            for (let x = 24; x < 32; x++) {
              const z = relief.tiles![y * 40 + x] * step;
              let seen = 0,
                all = 0;
              // the tile's own level ground: the half of it about its middle
              for (let v = -0.3; v <= 0.3; v += 0.06)
                for (let u = -0.3; u <= 0.3; u += 0.06) {
                  const X = Math.round((x + u - y - v) * 32),
                    Y = Math.round((x + u + y + v) * 16 - z);
                  if (X < left || Y < top || X >= left + width || Y >= top + height) continue;
                  all++;
                  if (!at(X, Y).includes(',')) seen++;
                }
              if (all < 60) continue;
              tiles++;
              expect(
                seen / all,
                `rise ${rise} deep ${deep} seed ${seed} tile ${x},${y}`,
              ).toBeGreaterThan(0.33);
            }
          expect(tiles).toBeGreaterThan(30);
        }
  });

  it('are none without the painted sheet', () => {
    const map = plateau(3),
      stones = new Outcrops();
    stones.begin(
      map,
      buildRelief(map, new Set()),
      { x: 24, y: 24, w: 8, h: 8 },
      { left: -200, top: 600, width: 400, height: 400, scale: 1 },
      () => true,
    );
    expect(stones.any).toBe(false);
  });
});
