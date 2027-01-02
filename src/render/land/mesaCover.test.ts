import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import table from '../../../public/assets/land_mesawall.json';
import { emptyMap } from '../../world/mapgen';
import { Biome, Terrain, type GameMap } from '../../world/tiles';
import { MesaRock } from '../mesaRock';
import { buildRelief } from '../terrainRelief';
import { MesaWalls } from './mesaWalls';

// No steep face may show the bare ground painter: painted rock hangs before every one, whatever way it
// looks and however it turns.

const picture = PNG.sync.read(readFileSync('public/assets/land_mesawall.png')),
  SIZE = 48,
  CHUNK = 8;

/** A table of three steps with a bay and a nose on every side: all four ways, and corners of both kinds. */
function stepped(originX: number, steps: readonly number[]): GameMap {
  const map = emptyMap(777, SIZE, SIZE, Terrain.Sand, originX, 0),
    levels = new Uint8Array(SIZE * SIZE);
  map.biome.fill(Biome.Mesa);
  map.climate = new Uint8Array(SIZE * SIZE).fill(Biome.Mesa);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const a = Math.abs(x - 23.5),
        b = Math.abs(y - 23.5),
        // a cross with broad arms, and a bay cut into two of its ends
        bay = (b < 1.6 && x > 23) || (a < 1.6 && y > 23) ? 2 : 0,
        d = Math.max(Math.max(a, b) + bay, Math.min(a, b) + 4);
      let level = 0;
      steps.forEach((s, n) => {
        if (d < 12.5 - n * 3) level += s;
      });
      levels[y * SIZE + x] = level;
      if (level) map.terrain[y * SIZE + x] = Terrain.Rock;
    }
  map.generatedLevel = levels;
  return map;
}

/** Every patch of steep face without painted rock before it: how many pixels, and where its first one is. */
function bare(map: GameMap, scale: number) {
  const relief = buildRelief(map, new Set()),
    { tiles, style } = relief,
    step = style.step,
    patches: { size: number; x: number; y: number; z: number }[] = [];
  let faces = 0;
  const walls = new MesaWalls();
  walls.sheet = {
    data: new Uint8ClampedArray(picture.data),
    width: picture.width,
    resolution: table.resolution,
    frames: Object.fromEntries(
      Object.entries(table.frames).map(([k, f]) => [k.split('/').pop()!, f]),
    ),
  };
  const rock = new MesaRock(map, relief);
  for (let y = CHUNK; y < SIZE - CHUNK; y += CHUNK)
    for (let x = CHUNK; x < SIZE - CHUNK; x += CHUNK) {
      const left = (x - y - CHUNK) * 32 - 4,
        top = (x + y - 1) * 16 - 70,
        width = (CHUNK * 64 + 8) * scale,
        height = (CHUNK * 32 + 90) * scale;
      rock.begin(x, y, CHUNK, CHUNK, width * height, scale);
      if (!rock.steps) continue;
      rock.field = walls.rimField;
      walls.begin(
        map,
        relief,
        { x, y, w: CHUNK, h: CHUNK },
        { left, top, width, height, scale },
        () => true,
      );
      const open = new Uint8Array(width * height);
      for (let py = 0; py < height; py++)
        for (let px = 0; px < width; px++) {
          const sx = left + (px + 0.5) / scale,
            sy = top + (py + 0.5) / scale,
            z = rock.seen(sx / 64 + sy / 32, sy / 32 - sx / 64),
            tx = sx / 64 + (sy + z) / 32,
            ty = (sy + z) / 32 - sx / 64;
          if (tx < x - 0.5 || ty < y - 0.5 || tx >= x + CHUNK - 0.5 || ty >= y + CHUNK - 0.5)
            continue;
          const k = Math.floor(ty) * SIZE + Math.floor(tx),
            four = [tiles![k], tiles![k + 1], tiles![k + SIZE], tiles![k + SIZE + 1]].map(
              (l) => l * step,
            ),
            low = Math.max(...four.filter((l) => l <= z + 0.5), 0),
            high = Math.min(...four.filter((l) => l > z + 0.5));
          // well between two levels: over the debris at its foot, under its rim
          if (!(high - low > 1.5 * step) || z < low + 0.35 * (high - low) || z > high - 1.5)
            continue;
          faces++;
          const color = [0, 0, 0],
            cover = walls.any ? walls.over(py * width + px, tx + ty, z, color, 1) : 0;
          if (cover < 0.6) open[py * width + px] = 1;
        }
      // what hangs together
      for (let o = 0; o < open.length; o++) {
        if (!open[o]) continue;
        const list = [o];
        open[o] = 2;
        for (let n = 0; n < list.length; n++)
          for (const d of [-1, 1, -width, width, -width - 1, -width + 1, width - 1, width + 1])
            if (open[list[n] + d] === 1) {
              open[list[n] + d] = 2;
              list.push(list[n] + d);
            }
        patches.push({
          size: list.length / scale ** 2,
          x: left + (o % width) / scale,
          y: top + Math.floor(o / width) / scale,
          z: 0,
        });
      }
    }
  return { faces: faces / scale ** 2, patches: patches.sort((a, b) => b.size - a.size) };
}

describe('the steep faces of a stepped table', () => {
  for (const steps of [
    [2, 2, 2],
    [3, 3],
  ])
    it(
      `have painted rock before them all round, in steps of ${steps.join(', ')}`,
      { timeout: 120_000 },
      () => {
        for (const originX of [0, 5, 11]) {
          const { faces, patches } = bare(stepped(originX, steps), 1),
            gone = patches.reduce((n, p) => n + p.size, 0);
          expect(faces).toBeGreaterThan(3000);
          // a seam of a pixel or two is none
          expect(
            patches[0]?.size ?? 0,
            `${originX}: ${JSON.stringify(patches.slice(0, 4))}`,
          ).toBeLessThan(10);
          expect(gone / faces, `${originX}`).toBeLessThan(0.004);
        }
      },
    );
});
