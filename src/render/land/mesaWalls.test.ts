import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import table from '../../../public/assets/land_mesawall.json';
import { emptyMap } from '../../world/mapgen';
import { Biome, Terrain, type GameMap } from '../../world/tiles';
import { buildRelief } from '../terrainRelief';
import { BUTTRESSES, MesaWalls, type PieceSheet } from './mesaWalls';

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
const AREA = { x: 8, y: 8, w: 8, h: 8 };
/** Lays the walls of a chunk and gives what covers each world px, by its place in the world. */
function lay(map: GameMap, free: (tile: number) => boolean = () => true, area = AREA) {
  const walls = new MesaWalls(),
    left = (area.x - area.y - area.h) * 32 - 4,
    top = (area.x + area.y - 1) * 16 - 70,
    width = (area.w + area.h) * 32 + 8,
    height = (area.w + area.h) * 16 + 90;
  walls.sheet = sheet;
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
    for (const byMass of Object.values(BUTTRESSES))
      for (const list of byMass) for (const id of list) expect(sheet.frames[id], id).toBeDefined();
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

  it('close every pillar under one ledge that runs on unbroken', () => {
    const map = land(),
      { walls, left, top, width } = lay(map),
      ground = (p: number, z: number) => {
        const color = [0, 0, 0];
        walls.over(p, 0, z, color, 1);
        return color[0];
      };
    let columns = 0;
    // the front below the corner of tile (15, 15), across several pillars either way
    for (let X = -90; X <= 90; X++) {
      // the straight border of the tiles there; the rim wanders less than half a tile about it
      const border = 31 * 16 - Math.abs(X) / 2 - 30 - top;
      let rows = 0,
        first = -1;
      for (let j = Math.round(border - 18); j < border + 14; j++)
        // at the rim's own height nothing but the ledge covers the ground of the top
        if (ground(j * width + X - left, 30) > 0) {
          if (first < 0) first = j;
          rows++;
        }
      expect(rows, `column ${X}`).toBeGreaterThanOrEqual(3);
      columns++;
      // and the wall hangs from it without a gap
      for (let j = first + 4; j < first + 24; j++)
        expect(ground(j * width + X - left, 12), `column ${X}, ${j - first} below`).toBeGreaterThan(
          0,
        );
    }
    expect(columns).toBe(181);
  });

  it('hide no ground that lies nearer and higher', () => {
    const { walls, width, top, left } = lay(land());
    const p = (360 - top) * width + (0 - left);
    const color = [1, 2, 3];
    walls.over(p, 90, 29.4, color, 1);
    expect(color).toEqual([1, 2, 3]);
  });
});
