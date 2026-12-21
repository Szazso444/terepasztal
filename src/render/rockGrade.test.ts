import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { PNG } from 'pngjs';
import { FIRST_WILD, Material, WILD_CELLS } from './landscapeModel';
import {
  finishRock,
  gradeRockCell,
  gradeRockSheet,
  gradeWildRock,
  ROCK_RAMP,
  rampAt,
} from './rockGrade';

/** A cell of `size` x `size` texels of hard noise: black cracks, white glints and a blue cast. */
function photograph(size: number, seed = 7): Uint8ClampedArray {
  const cell = new Uint8ClampedArray(size * size * 4);
  let s = seed;
  const next = () => (
    (s = Math.imul(s ^ (s >>> 15), 2246822519) + 374761393),
    (s >>> 0) / 4294967296
  );
  for (let k = 0; k < size * size; k++) {
    const v = next() < 0.08 ? 0 : next() < 0.1 ? 255 : 90 + next() * 90;
    cell.set([v * 0.9, v * 0.97, Math.min(255, v * 1.15), 255], k * 4);
  }
  return cell;
}

const luma = (r: number, g: number, b: number) => 0.3 * r + 0.59 * g + 0.11 * b;

describe('the rock ramp', () => {
  it('climbs in light from dark slate to oat, and never reaches black or white', () => {
    const rgb = [0, 0, 0];
    let last = -1;
    for (let t = 0; t <= 1.0001; t += 0.05) {
      rampAt(t, rgb);
      const y = luma(rgb[0], rgb[1], rgb[2]);
      expect(y).toBeGreaterThan(last);
      last = y;
      expect(Math.min(...rgb)).toBeGreaterThan(50);
      expect(Math.max(...rgb)).toBeLessThan(215);
    }
    // the dark end leans violet, the light end warm
    const [dark, light] = [ROCK_RAMP[0][1], ROCK_RAMP[ROCK_RAMP.length - 1][1]];
    expect(dark[2]).toBeGreaterThan(dark[0]);
    expect(light[0]).toBeGreaterThan(light[2]);
  });
});

describe('a graded rock cell', () => {
  it('has no black texel and no white glint, however hard the picture was', () => {
    const size = 64,
      cell = photograph(size);
    gradeRockCell(cell, 0, size);
    let min = 255,
      max = 0;
    for (let k = 0; k < size * size; k++)
      for (let c = 0; c < 3; c++) {
        min = Math.min(min, cell[k * 4 + c]);
        max = Math.max(max, cell[k * 4 + c]);
      }
    expect(min).toBeGreaterThan(50);
    expect(max).toBeLessThan(215);
  });

  it('stretches the light a cell has over the whole ramp, a dark cell or a pale one', () => {
    const size = 32,
      graded = (lo: number, hi: number) => {
        const cell = new Uint8ClampedArray(size * size * 4);
        for (let k = 0; k < size * size; k++) {
          const v = lo + ((hi - lo) * ((k * 7919) % 101)) / 100;
          cell.set([v, v, v, 255], k * 4);
        }
        gradeRockCell(cell, 0, size);
        const ys: number[] = [];
        for (let k = 0; k < size * size; k++)
          ys.push(luma(cell[k * 4], cell[k * 4 + 1], cell[k * 4 + 2]));
        return [Math.min(...ys), Math.max(...ys)];
      };
    const ends = [ROCK_RAMP[0][1], ROCK_RAMP[ROCK_RAMP.length - 1][1]].map(([r, g, b]) =>
      luma(r, g, b),
    );
    for (const [lo, hi] of [
      [40, 80],
      [150, 190],
    ]) {
      const [min, max] = graded(lo, hi);
      expect(min).toBeLessThan(ends[0] + 12);
      expect(max).toBeGreaterThan(ends[1] - 12);
    }
  });

  it('keeps the order of the light: a lighter texel is never graded darker', () => {
    const size = 32,
      cell = new Uint8ClampedArray(size * size * 4),
      before: number[] = [];
    for (let k = 0; k < size * size; k++) {
      const v = 30 + (k % 200);
      cell.set([v, v * 0.97, v * 1.05, 255], k * 4);
      before.push(luma(v, v * 0.97, v * 1.05));
    }
    gradeRockCell(cell, 0, size);
    const pairs = Array.from({ length: size * size }, (_, k) => k).sort(
      (a, b) => before[a] - before[b],
    );
    for (let n = 1; n < pairs.length; n++) {
      const a = pairs[n - 1],
        b = pairs[n];
      expect(luma(cell[b * 4], cell[b * 4 + 1], cell[b * 4 + 2])).toBeGreaterThanOrEqual(
        luma(cell[a * 4], cell[a * 4 + 1], cell[a * 4 + 2]) - 0.5,
      );
    }
  });

  it('turns the same picture into the same cell, and touches no other cell of the sheet', () => {
    const size = 32,
      sheet = new Uint8ClampedArray(size * size * 4 * 2);
    sheet.set(photograph(size, 3), 0);
    sheet.set(photograph(size, 5), size * size * 4);
    const copy = Uint8ClampedArray.from(sheet);
    gradeRockCell(sheet, 1, size);
    gradeRockCell(copy, 1, size);
    expect(Array.from(sheet)).toEqual(Array.from(copy));
    expect(Array.from(sheet.slice(0, size * size * 4))).toEqual(Array.from(photograph(size, 3)));
  });

  it('keeps a lichen patch green over the grey', () => {
    const size = 32,
      cell = new Uint8ClampedArray(size * size * 4);
    for (let k = 0; k < size * size; k++) cell.set([110, 150, 90, 255], k * 4);
    gradeRockCell(cell, 0, size);
    expect(cell[1]).toBeGreaterThan(cell[0]);
    expect(cell[1]).toBeGreaterThan(cell[2]);
  });

  it('grades the rock and the mountain cells of a surface sheet, and no other', () => {
    const size = 16,
      cells = 10,
      sheet = new Uint8ClampedArray(size * size * 4 * cells);
    for (let c = 0; c < cells; c++) sheet.set(photograph(size, c + 1), c * size * size * 4);
    const before = Uint8ClampedArray.from(sheet);
    gradeRockSheet(sheet);
    const same = (c: number) =>
      Array.from(sheet.slice(c * size * size * 4, (c + 1) * size * size * 4)).every(
        (v, i) => v === before[c * size * size * 4 + i],
      );
    for (let c = 0; c < cells; c++)
      expect(same(c), `cell ${c}`).toBe(c !== Material.Rock && c !== Material.Mountain);
  });
});

describe('the rock under a light', () => {
  const rock = () => [120, 118, 112];
  const lit = (light: number) => {
    const c = rock().map((v) => v * light);
    finishRock(c, light, 1);
    return c;
  };

  it('leans warm where it is lit and cool where it is shaded', () => {
    const sun = lit(1.3),
      shade = lit(0.7),
      flat = lit(1);
    expect(sun[0] / sun[2]).toBeGreaterThan(flat[0] / flat[2]);
    expect(shade[0] / shade[2]).toBeLessThan(flat[0] / flat[2]);
  });

  it('rolls the brightest light off under white instead of clipping it', () => {
    let last = 0;
    for (let v = 100; v <= 600; v += 25) {
      const c = [v, v * 0.97, v * 0.9];
      finishRock(c, 1.3, 1);
      const y = luma(c[0], c[1], c[2]);
      expect(y).toBeGreaterThanOrEqual(last);
      expect(y).toBeLessThan(233);
      last = y;
    }
  });

  it('leaves a point that is not rock alone', () => {
    const c = [10, 200, 30];
    finishRock(c, 1.3, 0);
    expect(c).toEqual([10, 200, 30]);
  });
});

describe('the rock the game ships', () => {
  const sheet = (name: string) =>
    new Uint8ClampedArray(PNG.sync.read(readFileSync(`public/assets/${name}.png`)).data);
  /** The least and greatest colour channel over a cell of `size` x `size` texels. */
  const range = (data: Uint8ClampedArray, cell: number, size: number) => {
    let min = 255,
      max = 0;
    for (let k = cell * size * size * 4; k < (cell + 1) * size * size * 4; k++)
      if (k % 4 < 3) {
        min = Math.min(min, data[k]);
        max = Math.max(max, data[k]);
      }
    return { min, max };
  };

  it('has no black texel and no glint at the cursor white once graded: rock, mountain, high rock', () => {
    const main = sheet('terrain-surfaces'),
      wild = sheet('wild-surfaces');
    gradeRockSheet(main);
    gradeWildRock(wild, WILD_CELLS);
    const cells = [
      { name: 'rock', ...range(main, Material.Rock, 512) },
      { name: 'mountain', ...range(main, Material.Mountain, 512) },
      { name: 'high rock', ...range(wild, Material.HighRock - FIRST_WILD, 512) },
    ];
    for (const c of cells) {
      expect(c.min, `${c.name} darkest channel`).toBeGreaterThan(40);
      expect(c.max, `${c.name} lightest channel`).toBeLessThan(215);
    }
  });
});
