import { describe, expect, it } from 'vitest';
import { DIR_DX, DIR_DY, type Dir } from '../../engine/iso';
import { emptyMap, generateMap } from '../../world/mapgen';
import { Biome, Terrain, type GameMap } from '../../world/tiles';
import { paintedWater, surfaceMaterial } from '../terrainMaterials';
import { Material } from '../landscapeModel';
import { channelPoint, inflow } from '../waterMotion';
import { isRiver } from '../waterPaint';
import { editedShore, shoreOf } from './shore';

const water = (m: GameMap, list: [number, number][]) => {
  for (const [x, y] of list) m.terrain[y * m.w + x] = Terrain.Water;
  return m;
};
/** Land everywhere but where `wet` says. */
function mapOf(w: number, h: number, wet: (x: number, y: number) => boolean, ox = 0, oy = 0) {
  const m = emptyMap(3, w, h, Terrain.Sand, ox, oy);
  m.biome.fill(Biome.Beach);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if (wet(x, y)) m.terrain[y * w + x] = Terrain.Water;
  return m;
}
/** The points of a tile's middle that must be what the tile is. */
const MIDDLE_POINTS = [
  [0, 0],
  [0.12, 0],
  [-0.12, 0],
  [0, 0.12],
  [0, -0.12],
] as const;

describe('the shore line of still water', () => {
  // slow because every tile of three generated maps is read at five points: about 2 s alone
  it('leaves the middle of every tile what the tile is, on generated maps', () => {
    for (const seed of [7412, 905, 4242]) {
      const m = generateMap(seed, { w: 96, h: 96 }),
        wrong: string[] = [];
      let still = 0,
        land = 0;
      for (let y = 1; y < m.h - 1; y++)
        for (let x = 1; x < m.w - 1; x++) {
          const i = y * m.w + x;
          if (isRiver(m, i)) continue;
          const wet = m.terrain[i] === Terrain.Water;
          if (wet) still++;
          else land++;
          for (const [a, b] of MIDDLE_POINTS)
            if (paintedWater(m, x + a, y + b) !== (wet ? 1 : 0)) wrong.push(`${x + a},${y + b}`);
        }
      expect(wrong, `seed ${seed}`).toEqual([]);
      expect(Math.min(still, land)).toBeGreaterThan(300);
    }
  }, 60_000);

  it('keeps a bar and a channel one tile wide whole, wherever in the world they lie', () => {
    for (const [ox, oy] of [
      [0, 0],
      [331, -78],
      [-1204, 960],
      [77, 4021],
    ]) {
      const bar = mapOf(24, 16, (_, y) => y !== 8, ox, oy),
        channel = mapOf(24, 16, (_, y) => y === 8, ox, oy);
      for (let x = 2; x <= 21; x += 1 / 16) {
        expect(paintedWater(bar, x, 8), `bar ${x}`).toBe(0);
        expect(paintedWater(channel, x, 8), `channel ${x}`).toBe(1);
      }
    }
  });

  it('makes one strip of land tiles that meet at their corners, with no pinch between them', () => {
    let narrowest = 9;
    for (const [ox, oy] of [
      [0, 0],
      [513, 88],
      [-90, 1777],
    ]) {
      const m = mapOf(24, 24, (x, y) => x !== y, ox, oy);
      for (let t = 4; t <= 19; t += 1 / 16) {
        let wide = 0;
        for (let s = -1; s <= 1; s += 1 / 64)
          if (paintedWater(m, t + s, t - s) < 0.5) wide += Math.SQRT2 / 64;
        narrowest = Math.min(narrowest, wide);
      }
    }
    expect(narrowest).toBeGreaterThan(0.3);
  });

  it('runs on from tile to tile without a step', () => {
    const m = generateMap(4242, { w: 64, h: 64 }),
      shore = shoreOf(m);
    let steepest = 0;
    for (let y = 1; y < 62; y += 0.31)
      for (let x = 1; x < 62; x += 0.27)
        steepest = Math.max(
          steepest,
          Math.abs(shore.line(x + 0.01, y) - shore.line(x, y)) / 0.01,
          Math.abs(shore.line(x, y + 0.01) - shore.line(x, y)) / 0.01,
        );
    // the line's plane rises about a tile a tile at a shore, and three times that at a lone tile
    expect(steepest).toBeLessThan(6);
  });

  it('reads the same in a part of the map as in the whole of it', () => {
    const wet = (x: number, y: number) => Math.sin(x * 0.7) + Math.cos(y * 0.5 + x * 0.2) > 0.2,
      whole = mapOf(48, 48, wet, 100, 200),
      part = mapOf(24, 24, (x, y) => wet(x + 13, y + 9), 113, 209);
    for (let y = 5; y < 18; y += 0.23)
      for (let x = 5; x < 18; x += 0.19)
        expect(shoreOf(part).line(x, y)).toBeCloseTo(shoreOf(whole).line(x + 13, y + 9), 5);
  });

  // slow because the course of every river of two generated maps is followed: about 1 s alone
  it('lets every river out into it: no bank lies across a mouth or the river behind it', () => {
    const p = [0, 0];
    let mouths = 0;
    for (const seed of [4242, 777]) {
      const m = generateMap(seed, { w: 96, h: 96 }),
        dry: string[] = [];
      for (let y = 1; y < m.h - 1; y++)
        for (let x = 1; x < m.w - 1; x++) {
          const i = y * m.w + x,
            from = isRiver(m, i) ? inflow(m, x, y) : -1;
          if (from < 0) continue;
          const to = m.flowDir![i] - 1;
          for (let u = 0; u <= 1.001; u += 1 / 16) {
            channelPoint(from, to, u, p);
            if (paintedWater(m, x + p[0], y + p[1]) < 0.99) dry.push(`${x + p[0]},${y + p[1]}`);
          }
          const next = (y + DIR_DY[to as Dir]) * m.w + x + DIR_DX[to as Dir];
          if (m.terrain[next] !== Terrain.Water || isRiver(m, next)) continue;
          mouths++;
          // and on to the middle of the still water's tile
          for (let u = 0; u <= 1; u += 1 / 16) {
            const wx = x + DIR_DX[to as Dir] * (0.5 + u / 2),
              wy = y + DIR_DY[to as Dir] * (0.5 + u / 2);
            if (paintedWater(m, wx, wy) < 0.99) dry.push(`${wx},${wy}`);
          }
        }
      expect(dry, `seed ${seed}`).toEqual([]);
    }
    expect(mouths).toBeGreaterThan(10);
  }, 60_000);

  it('keeps off land that stands higher, whose bank lies on the edge of the water', () => {
    const m = emptyMap(3, 16, 16, Terrain.Grass);
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) m.terrain[y * 16 + x] = x < 8 ? Terrain.Water : Terrain.Mountain;
    for (let y = 2; y < 14; y += 0.1) {
      expect(shoreOf(m).line(7.3, y)).toBeLessThan(0);
      expect(shoreOf(m).line(6.9, y)).toBeGreaterThan(0);
    }
  });

  it('is worked out again after an edit that moves it, and kept after any other', () => {
    const m = water(emptyMap(3, 24, 24, Terrain.Grass), [
      [8, 8],
      [9, 8],
    ]);
    expect(paintedWater(m, 12, 8)).toBe(0);
    const kept = shoreOf(m);
    expect(editedShore(m, 20, 20)).toBe(false);
    expect(shoreOf(m)).toBe(kept);
    m.terrain[8 * 24 + 12] = Terrain.Water;
    expect(editedShore(m, 12, 8)).toBe(true);
    expect(paintedWater(m, 12, 8)).toBe(1);
  });
});

describe('the beach', () => {
  it('leaves the middle of a sand tile sand and of the ground behind it that ground', () => {
    const m = generateMap(4242, { w: 96, h: 96 }),
      { sand } = shoreOf(m),
      wrong: string[] = [];
    let seen = 0;
    for (let y = 2; y < 94; y++)
      for (let x = 2; x < 94; x++) {
        if (!sand[y * 96 + x]) continue;
        seen++;
        const material = surfaceMaterial(m, x, y);
        if (material !== Material.Beach && material !== Material.Sand) wrong.push(`${x},${y}`);
      }
    expect(wrong).toEqual([]);
    expect(seen).toBeGreaterThan(50);
  });

  it('is there only where the shore has sand', () => {
    const m = emptyMap(3, 24, 24, Terrain.Grass);
    for (let y = 0; y < 24; y++) for (let x = 0; x < 10; x++) m.terrain[y * 24 + x] = Terrain.Water;
    for (let y = 3; y < 20; y += 0.2)
      for (let x = 8; x < 14; x += 0.2) expect(shoreOf(m).beach(x, y)).toBe(0);
  });
});
