import { describe, expect, it } from 'vitest';
import { emptyMap } from '../../world/mapgen';
import { Biome, Terrain, type GameMap } from '../../world/tiles';
import { Material } from '../landscapeModel';
import { SEASONS, type Season } from '../../sim/weather';
import { FORMS, frayOf, LandPainter, swells, type Spot } from './ground';
import { LANDS } from './index';
import { stampsOf } from './strokes';

/** A flat land, grass to the left and desert to the right of a border along the world's x = 24. */
function world(originX = 0, originY = 0): GameMap {
  const map = emptyMap(5, 48, 40, Terrain.Grass, originX, originY);
  for (let y = 0; y < map.h; y++)
    for (let x = 24 - originX; x < map.w; x++) {
      const i = y * map.w + x;
      map.biome[i] = Biome.Desert;
      map.terrain[i] = Terrain.Sand;
    }
  return map;
}
/** A sheet of ten plain cells, each of one colour. */
const CELL = 16,
  sheet = new Uint8ClampedArray(CELL * CELL * 10 * 4);
for (let m = 0; m < 10; m++)
  for (let k = 0; k < CELL * CELL; k++)
    sheet.set([20 * m, 200 - 15 * m, 90, 255], (m * CELL * CELL + k) * 4);

/** Lays out a chunk and gives its strokes and colours at world pixels. */
function lay(
  map: GameMap,
  x: number,
  y: number,
  w = 8,
  h = 8,
  season: Season = 'summer',
  trees: LandPainter['trees'] = [],
) {
  const land = new LandPainter(map, undefined, LANDS, season),
    left = (x - y - h) * 32 - 4,
    top = (x + y - 1) * 16 - 5,
    width = (w + h) * 32 + 8,
    height = (w + h) * 16 + 12;
  land.trees = trees;
  land.begin({ x, y, w, h }, { left, top, width, height, scale: 1 }, null, () => true);
  return {
    land,
    at(px: number, py: number) {
      const tx = (px + 0.5) / 64 + (py + 0.5) / 32,
        ty = (py + 0.5) / 32 - (px + 0.5) / 64,
        wx = tx + map.originX,
        wy = ty + map.originY,
        color = [0, 0, 0];
      land.at(wx, wy);
      land.colour(sheet, wx < 24 ? Material.Grass : Material.Desert, wx, wy, color);
      const blade = land.strokes((py - top) * width + px - left, color, 1);
      return [...color, blade];
    },
  };
}

describe('the ground of the open land', () => {
  it('has a form between -1 and 1 that uses its range, at three sizes, the same each time', () => {
    let low = 1,
      high = -1;
    for (let k = 0; k < 4000; k++) {
      const x = (k % 80) * 3.1 - 90,
        y = Math.floor(k / 80) * 3.7 - 60,
        s = swells(x, y);
      expect(Math.abs(s.form)).toBeLessThanOrEqual(1);
      expect(swells(x, y)).toEqual(s);
      low = Math.min(low, s.form);
      high = Math.max(high, s.form);
    }
    expect(low).toBeLessThan(-0.6);
    expect(high).toBeGreaterThan(0.6);
    expect(FORMS.reduce((sum, f) => sum + f.share, 0)).toBeCloseTo(1);
  });

  it('gives every biome two to ten grounds in every season, each with rules and strokes that exist', () => {
    const spot: Spot = {
      ...{
        seed: 5,
        wx: 3,
        wy: 4,
        form: 0,
        big: 0,
        mid: 0,
        small: 0,
        calm: 1,
        trod: 0,
        nest: 0,
        crown: 0,
        shed: 0,
        fallen: -1,
        drift: 0,
        high: 0,
      },
      ...{ sand: 0, wood: 0, cold: 0, marsh: 0, stone: 0, water: 0, grass: 1, mesa: 0, glade: 0 },
    };
    for (const [material, book] of LANDS)
      for (const season of SEASONS) {
        const { layers } = book(season);
        expect(layers.length, `${material}`).toBeGreaterThanOrEqual(2);
        expect(layers.length, `${material}`).toBeLessThanOrEqual(10);
        layers.forEach((layer, q) => {
          if (q) expect(Number.isFinite(layer.lies?.(spot)), `${material} ${q}`).toBe(true);
          for (const uses of [layer.body ?? [], layer.finds ?? []]) {
            let sum = 0;
            for (const use of uses) {
              expect(stampsOf(use.shape, 1, 1).length).toBeGreaterThan(0);
              sum += typeof use.share === 'number' ? use.share : use.share(spot);
            }
            // a gathered stroke is thicker in its stretch: leave room for the others
            expect(sum, `${material} ${q}`).toBeLessThanOrEqual(1.1);
          }
        });
      }
  });

  it('keeps the moss of the cold country out of a meadow that has none near', () => {
    const { layers } = LANDS.get(Material.Grass)!('summer'),
      at = (cold: number, wx: number, wy: number): Spot =>
        ({
          ...{ seed: 5, wx, wy, form: 0, big: 0, mid: 0, small: 0, calm: 1, slope: 0 },
          ...{ sand: 0, wood: 0, cold, marsh: 0, stone: 0, water: 0, grass: 1 - cold, mesa: 0 },
          ...({ glade: 0, trod: 0, nest: 0 } as Partial<Spot>),
        }) as Spot;
    const warm = layers.map(() => false),
      cold = layers.map(() => false);
    for (let k = 0; k < 900; k++)
      layers.forEach((l, q) => {
        if ((l.lies?.(at(0, k % 30, k / 30)) ?? 0) > 0) warm[q] = true;
        if ((l.lies?.(at(0.5, k % 30, k / 30)) ?? 0) > 0) cold[q] = true;
      });
    // two grounds are of the border alone
    expect(cold.filter((c, q) => c && !warm[q])).toHaveLength(2);
  });

  it('paints two chunks alike where they meet, strokes too', () => {
    const map = world(-9, 9),
      a = lay(map, 16, 16),
      b = lay(map, 24, 16);
    // along the line x = 23.5 of the map, between the two
    let strokes = 0;
    for (let y = 16.5; y < 22.5; y += 0.09) {
      const px = Math.floor((23.5 - y) * 32),
        py = Math.floor((23.5 + y) * 16),
        here = a.at(px, py),
        there = b.at(px, py);
      here.forEach((v, c) => expect(v).toBeCloseTo(there[c], 3));
      if (here[3] > 0) strokes++;
    }
    expect(strokes).toBeGreaterThan(5);
  });

  it('lays the autumn leaves of a tree in its colour, and over the border of its chunk alike', () => {
    const map = emptyMap(5, 40, 40, Terrain.Grass);
    map.biome.fill(Biome.Forest);
    const tree = { x: 14.2, y: 12, r: 1.6, hue: 2, carpet: false },
      side = (x: number, trees: LandPainter['trees']) => lay(map, x, 8, 8, 8, 'autumn', trees),
      a = side(8, [tree]),
      b = side(16, [tree]),
      bare = side(8, []);
    let changed = 0;
    for (let y = 9.5; y < 14.5; y += 0.09) {
      const px = Math.floor((15.5 - y) * 32),
        py = Math.floor((15.5 + y) * 16),
        here = a.at(px, py);
      here.forEach((v, c) => expect(v).toBeCloseTo(b.at(px, py)[c], 3));
      if (Math.abs(here[0] - bare.at(px, py)[0]) > 4) changed++;
    }
    expect(changed).toBeGreaterThan(5);
    // rust, not the gold of another
    const gold = side(8, [{ ...tree, hue: 0 }]),
      green = (of: typeof a) => {
        let sum = 0;
        for (let k = 0; k < 40; k++) {
          const x = 14 + (k % 8) * 0.06,
            y = 11.9 + (k >> 3) * 0.07;
          sum += of.at(Math.floor((x - y) * 32), Math.floor((x + y) * 16))[1];
        }
        return sum;
      };
    expect(green(a)).toBeLessThan(green(gold));
  });

  it('paints a place in the world the same whatever the map starts at', () => {
    const a = lay(world(0, 0), 8, 8),
      b = lay(world(-8, -8), 16, 16);
    for (let k = 0; k < 200; k++) {
      const x = 9 + ((k * 7) % 60) / 10,
        y = 9 + ((k * 13) % 60) / 10,
        one = a.at(Math.floor((x - y) * 32), Math.floor((x + y) * 16)),
        // the second map starts 8 tiles further left and up: 256 pixels down its own picture
        two = b.at(Math.floor((x - y) * 32), Math.floor((x + y) * 16) + 256);
      one.forEach((v, c) => expect(v).toBeCloseTo(two[c], 3));
    }
  });

  it('knits two countries together: the border wanders over more than a tile and no further than three', () => {
    const map = world(),
      { land, at } = lay(map, 20, 8, 8, 24);
    const where: number[] = [];
    for (let y = 10; y < 30; y += 0.5) {
      let last = 0;
      for (let x = 20.5; x < 27.4; x += 0.1) {
        at(Math.floor((x - y) * 32), Math.floor((x + y) * 16));
        if (land.sandy < 0.5) last = x;
      }
      where.push(last);
    }
    expect(Math.max(...where) - Math.min(...where)).toBeGreaterThan(1);
    for (const x of where) expect(Math.abs(x - 23.5)).toBeLessThan(6.6);
  });
});

describe('how an edge breaks up', () => {
  it('has soft rims where it lies in flat streaks', () => {
    // the share of texels that jump from one shape to the next, down the sheet
    const jumps = (edge: 'drifts' | 'grit') => {
      const sheet = frayOf(edge);
      let n = 0;
      for (let k = 512; k < sheet.length; k++) if (Math.abs(sheet[k] - sheet[k - 512]) > 0.5) n++;
      return n / sheet.length;
    };
    for (const v of frayOf('drifts')) expect(v >= 0 && v <= 1).toBe(true);
    expect(jumps('drifts')).toBeLessThan(jumps('grit') * 0.6);
  });
});
