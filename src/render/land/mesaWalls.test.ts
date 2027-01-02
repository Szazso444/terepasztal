import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import table from '../../../public/assets/land_mesawall.json';
import { emptyMap, generateMap } from '../../world/mapgen';
import { Biome, Terrain, type GameMap } from '../../world/tiles';
import { buttressAt } from '../mesaCliff';
import { buildRelief, reliefHeight } from '../terrainRelief';
import { BUTTRESSES, LEAST, MesaWalls, SPREAD, type PieceSheet } from './mesaWalls';

const picture = PNG.sync.read(readFileSync('public/assets/land_mesawall.png')),
  sheet: PieceSheet = {
    data: new Uint8ClampedArray(picture.data),
    width: picture.width,
    resolution: table.resolution,
    frames: Object.fromEntries(
      Object.entries(table.frames).map(([k, f]) => [k.split('/').pop()!, f]),
    ),
  };

/** A table three levels high on red (or other) ground, from tile (6, 6) to (15, 15). */
function land(climate: Biome = Biome.Mesa, rise = 3, originX = 0): GameMap {
  const map = emptyMap(777, 32, 32, Terrain.Sand, originX, 0),
    levels = new Uint8Array(32 * 32);
  map.biome.fill(climate);
  map.climate = new Uint8Array(32 * 32).fill(climate);
  for (let y = 6; y < 16; y++)
    for (let x = 6 - originX; x < 16 - originX; x++) {
      levels[y * 32 + x] = rise;
      map.terrain[y * 32 + x] = Terrain.Rock;
    }
  map.generatedLevel = levels;
  return map;
}
/** Columns looked at beyond either side of a picture. */
const PAD = 20;
const AREA = { x: 8, y: 8, w: 8, h: 8 };
/** Lays the walls of a chunk and gives what covers each world px, by its place in the world. */
function lay(
  map: GameMap,
  free: (tile: number) => boolean = () => true,
  area = AREA,
  mines: MesaWalls['mines'] = [],
) {
  const walls = new MesaWalls(),
    left = (area.x - area.y - area.h) * 32 - 4,
    top = (area.x + area.y - 1) * 16 - 70,
    width = (area.w + area.h) * 32 + 8,
    height = (area.w + area.h) * 16 + 90;
  walls.sheet = sheet;
  walls.mines = mines;
  walls.begin(map, buildRelief(map, new Set()), area, { left, top, width, height, scale: 1 }, free);
  const at = (X: number, Y: number) => {
    const color = [0, 0, 0],
      i = X - left,
      j = Y - top;
    if (!walls.any || i < 0 || j < 0 || i >= width || j >= height) return color;
    walls.over(j * width + i, (Y + 10) / 16, 12, color, 1);
    return color;
  };
  let sum = 0;
  for (let Y = top; Y < top + height; Y++)
    for (let X = left; X < left + width; X++) if (at(X, Y)[0]) sum++;
  return { walls, at, sum, left, top, width, height };
}

describe('the painted cliffs of the red country', () => {
  it('has a picture for every buttress it may set', () => {
    for (const list of Object.values(BUTTRESSES))
      for (const id of list) expect(sheet.frames[id], id).toBeDefined();
  });

  it('stand along a tall step, the same each time', () => {
    const a = lay(land()),
      b = lay(land());
    expect(a.sum).toBeGreaterThan(2000);
    for (let Y = a.top; Y < a.top + a.height; Y += 3)
      for (let X = a.left; X < a.left + a.width; X += 3) expect(a.at(X, Y)).toEqual(b.at(X, Y));
  });

  it('join over the border of two chunks', () => {
    const map = land(),
      left = lay(map, undefined, { x: 8, y: 8, w: 8, h: 8 }),
      right = lay(map, undefined, { x: 0, y: 8, w: 8, h: 8 });
    // the foot of the wall below row 15, on both sides of column 8
    let seen = 0,
      worst = 0;
    for (let Y = 330; Y < 380; Y++)
      for (let X = -290; X < -230; X++) {
        const a = left.at(X, Y),
          b = right.at(X, Y);
        if (!a[0] || !b[0]) continue;
        seen++;
        worst = Math.max(worst, ...a.map((v, c) => Math.abs(v - b[c])));
      }
    // one step of the eight bits a colour is kept in, and no more
    expect(worst).toBeLessThanOrEqual(1);
    expect(seen).toBeGreaterThan(50);
  });

  it('stand in no other land, and none where the ground is level', () => {
    expect(lay(land(Biome.Desert)).walls.any).toBe(false);
    expect(lay(land(Biome.Mesa, 0)).walls.any).toBe(false);
  });

  it('keep off what is built on either side of the step', () => {
    expect(lay(land(), () => false).walls.any).toBe(false);
    // a line through the step at column 11: none has its rim there
    const whole = lay(land()),
      cut = lay(land(), (k) => k % 32 !== 11);
    expect(cut.sum).toBeLessThan(whole.sum);
  });

  it('close under an edge that runs on unbroken, with no hole in the wall below it', () => {
    const map = land(),
      { walls, left, top, width } = lay(map),
      rims = walls.rims(map, buildRelief(map, new Set()), AREA, () => true),
      // the wall alone: a crack drawn in the top is none
      { px } = walls as unknown as { px: Uint8Array };
    let columns = 0;
    // the front below the corner of tile (15, 15), across several pillars either way
    for (let X = -90; X <= 90; X++) {
      // the straight border of the tiles there; the rim wanders less than half a tile about it
      const border = 31 * 16 - Math.abs(X) / 2 - 30 - top;
      // up the wall from well below its rim to where it ends: a hole would end it early
      let end = Math.round(border + 8);
      while (end > border - 40 && px[(end * width + X - left) * 4 + 3] > 0) end--;
      expect(end, `column ${X}`).toBeLessThan(border + 8);
      // and there the rim runs: nothing is left open between the top and its wall
      let least = Infinity;
      for (const { points } of rims)
        for (let n = 0; n + 1 < points.length; n++) {
          const [a, b] = [points[n], points[n + 1]],
            [from, to] = [(a.x - a.y) * 32, (b.x - b.y) * 32];
          if (from > X + 1 || to < X) continue;
          const [low, high] = [a, b]
            .map((p) => (p.x + p.y) * 16 - p.top - top)
            .sort((p, q) => p - q);
          least = Math.min(least, Math.max(low - end, end - high, 0));
        }
      expect(least, `column ${X}`).toBeLessThan(4);
      columns++;
    }
    expect(columns).toBe(181);
  });

  it('run on behind the opening of a mine, whose foot is clear of what fell', () => {
    const whole = lay(land());
    let cleared = 0;
    for (let x = 9; x < 14; x++) {
      const cut = lay(land(), undefined, undefined, [{ x, y: 16, turned: false }]),
        // half way down the wall over the middle of tile (x, 16)
        X = (x - 15.5) * 32,
        Y = (x + 15.5) * 16 - 14;
      expect(cut.at(X, Y)[0]).toBeGreaterThan(0);
      for (let v = whole.top; v < whole.top + whole.height; v++)
        for (let u = whole.left; u < whole.left + whole.width; u++) {
          if (`${cut.at(u, v)}` === `${whole.at(u, v)}`) continue;
          cleared++;
          // a block that lay before the opening: nothing further along changes, nor the rim
          expect(Math.abs(u - X)).toBeLessThan(60);
          expect(v).toBeGreaterThan(Y - 30);
        }
    }
    expect(cleared).toBeGreaterThan(20);
  });

  it('give a single low step a ledge toward the eye, and only the crust of its top behind', () => {
    const { walls, left, top, width, height } = lay(land(Biome.Mesa, 1), undefined, {
        ...{ x: 4, y: 4, w: 14, h: 14 },
      }),
      // how much of the picture's column over tile (x, y) something of the wall covers
      column = (x: number, y: number) => {
        let sum = 0;
        const X = Math.round((x - y) * 32) - left,
          mid = Math.round((x + y) * 16 - 10) - top;
        for (let j = Math.max(0, mid - 14); j < Math.min(height, mid + 14); j++) {
          const color = [0, 0, 0];
          walls.over(j * width + X, 0, 5, color, 1);
          if (color[0] > 40) sum++;
        }
        return sum;
      };
    let front = 0,
      back = 0;
    for (let t = 8; t < 14; t += 0.25) {
      front += column(t, 15.5) + column(15.5, t);
      back += column(t, 5.5) + column(5.5, t);
    }
    expect(front).toBeGreaterThan(20);
    // a thin one, but there: which side is the higher must show from behind too
    expect(back).toBeGreaterThan(5);
    expect(back).toBeLessThan(front);
  });

  it('turn closed at every corner of three real maps', { timeout: 120_000 }, () => {
    let seen = 0,
      parts = 0;
    for (const seed of [777, 181, 387]) {
      const map = generateMap(seed, { w: 160, h: 160 } as Parameters<typeof generateMap>[1]),
        relief = buildRelief(map, new Set());
      if (!relief.mesa || !relief.tiles) continue;
      let tables = 0;
      for (let y = 8; y < 144 && tables < 6; y += 8)
        for (let x = 8; x < 144 && tables < 6; x += 8) {
          // chunks with a tall wall in the red country
          let tall = 0;
          for (let b = y; b < y + 8; b++)
            for (let a = x; a < x + 8; a++) {
              const k = b * 160 + a;
              if (relief.mesa[k] && relief.tiles[k] - relief.tiles[k + 161] > 1) tall++;
            }
          if (tall < 4) continue;
          tables++;
          const area = { x, y, w: 8, h: 8 },
            left = (x - y - 8) * 32,
            top = (x + y) * 16 - 90,
            width = 16 * 32,
            height = 16 * 16 + 100,
            walls = new MesaWalls();
          walls.sheet = sheet;
          walls.begin(map, relief, area, { left, top, width, height, scale: 1 }, () => true);
          const { px, rim, foot } = walls as unknown as Record<string, Float32Array>,
            // per level and column of the picture: the highest point of any rim there
            high = new Map<number, Float32Array>();
          for (const { points } of walls.rims(map, relief, area, () => true)) {
            parts++;
            const line =
              high.get(Math.round(points[0].hi)) ??
              new Float32Array(width + 2 * PAD).fill(Infinity);
            high.set(Math.round(points[0].hi), line);
            for (let n = 0; n + 1 < points.length; n++)
              for (let t = 0; t <= 1; t += 0.1) {
                const px = points[n].x + (points[n + 1].x - points[n].x) * t,
                  py = points[n].y + (points[n + 1].y - points[n].y) * t,
                  c = Math.floor((px - py) * 32 - left) + PAD;
                for (const q of [c - 1, c, c + 1])
                  if (q >= 0 && q < line.length)
                    line[q] = Math.min(line[q], (px + py) * 16 - points[n].top);
              }
          }
          // where a rim ends against a higher wall its plain rock goes on a little inside that, out of sight
          const all = walls.rims(map, relief, area, () => true),
            inside = all.flatMap(({ points, joined }) =>
              [joined[0] ? points[0] : null, joined[1] ? points[points.length - 1] : null]
                .filter((p) => p !== null)
                .filter((p) =>
                  all.some(
                    (b) =>
                      b.points[0].hi > p.hi &&
                      b.points.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 0.5),
                  ),
                ),
            );
          for (let o = 0; o < width * height; o++) {
            if (px[o * 4 + 3] < 128 || rim[o] === foot[o]) continue;
            if (
              inside.some(
                (p) =>
                  Math.round(p.hi) === Math.round(rim[o]) &&
                  Math.abs((p.x - p.y) * 32 - left - (o % width)) < 21 &&
                  (p.x + p.y) * 16 - p.top - 12 < top + o / width,
              )
            )
              continue;
            seen++;
            const c = o % width,
              Y = top + Math.floor(o / width) + 0.5,
              rims = high.get(Math.round(rim[o])),
              near = (n: number) => rims?.[n + PAD] ?? Infinity;
            // under a rim, or past the end of one where its foot spreads: that not in its upper third
            const third = (rim[o] - foot[o]) / 3;
            let held = false;
            for (let q = -SPREAD - 1; q <= SPREAD + 1 && !held; q++)
              held = Y > near(c + q) + (Math.abs(q) > 1 ? third : 0) - 2.2;
            if (!held) expect.fail(`${seed}: wall over the rim at ${x},${y} column ${c}`);
          }
        }
    }
    expect(parts).toBeGreaterThan(100);
    expect(seen).toBeGreaterThan(5000);
  });

  it('part no rim into pieces shorter than half a tile', () => {
    const map = land(),
      walls = new MesaWalls();
    walls.sheet = sheet;
    const rims = walls.rims(map, buildRelief(map, new Set()), AREA, () => true);
    expect(rims.length).toBeGreaterThan(8);
    for (const { long } of rims) expect(long).toBeGreaterThanOrEqual(LEAST);
  });

  it('notch the rim where one buttress ends and the next begins', () => {
    const map = land(),
      relief = buildRelief(map, new Set()),
      out: { id: number; edge: number; y: number }[] = [];
    // along the two straight fronts, under row 15 and beside column 15
    for (const turned of [false, true])
      for (let x = 8; x < 14; x += 0.02) {
        let y = 15;
        while ((turned ? reliefHeight(map, relief, y, x) : reliefHeight(map, relief, x, y)) > 15)
          y += 0.005;
        const { id, edge } = turned ? buttressAt(15.5, x) : buttressAt(x, 15.5);
        out.push({ id: id + (turned ? 1e6 : 0), edge, y });
      }
    expect(new Set(out.map((o) => o.id)).size).toBeGreaterThan(4);
    // each end of a buttress against the ground of the wall a little to either side of it
    let clefts = 0,
      back = 0;
    for (let n = 8; n < out.length - 8; n++) {
      if (out[n].id === out[n - 1].id || out[n].id > 1e6 !== out[n - 1].id > 1e6) continue;
      clefts++;
      if (out[n].y < (out[n - 8].y + out[n + 8].y) / 2 - 0.004) back++;
    }
    expect(clefts).toBeGreaterThan(4);
    expect(back / clefts).toBeGreaterThan(0.7);
  });

  it('hide no ground that lies nearer and higher', () => {
    const { walls, width, top, left } = lay(land());
    const p = (360 - top) * width + (0 - left);
    const color = [1, 2, 3];
    walls.over(p, 90, 29.4, color, 1);
    expect(color).toEqual([1, 2, 3]);
  });
});
