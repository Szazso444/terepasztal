import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { bent, eased, rooted, sunk, biomes, run } from './land-sprites.mjs';

describe("a biome's own atlas", () => {
  it('is what its painted sheets give', () => {
    for (const biome of biomes()) expect(run(biome, { check: true }).same, biome).toBe(true);
  }, 120_000);

  it('is cut from a folder that says what is on its sheets, and is the same built again', () => {
    const dir = mkdtempSync(join(tmpdir(), 'land-')),
      source = join(dir, 'source'),
      assets = join(dir, 'assets');
    mkdirSync(join(source, 'land-test'), { recursive: true });
    mkdirSync(assets);
    // two cells a side on the magenta backdrop, a brown block in each of the first two
    const sheet = new PNG({ width: 256, height: 256 });
    for (let y = 0; y < 256; y++)
      for (let x = 0; x < 256; x++) {
        const on = y > 30 && y < 100 && x % 128 > 30 && x % 128 < 100;
        sheet.data.set(on ? [120, 80, 50, 255] : [255, 0, 255, 255], (y * 256 + x) * 4);
      }
    writeFileSync(join(source, 'land-test', 'a1.png'), PNG.sync.write(sheet));
    const pieces = [
      ['skull', 8, 0.2, 'small'],
      ['tower', 12, 0.1, 'tall'],
    ];
    writeFileSync(
      join(source, 'land-test', 'pieces.json'),
      JSON.stringify({ sheets: [{ file: 'a1.png', cells: 2, pieces }] }),
    );
    expect(biomes(source)).toEqual(['test']);
    run('test', { source, assets });
    const { frames, resolution } = JSON.parse(readFileSync(join(assets, 'land_test.json'), 'utf8'));
    expect(Object.keys(frames).sort()).toEqual([
      'land_test/skull',
      'land_test/tower',
      'land_test/tower_shade',
    ]);
    expect(frames['land_test/tower'].w).toBeGreaterThanOrEqual(12 * resolution);
    expect(run('test', { source, assets, check: true }).same).toBe(true);
    rmSync(dir, { recursive: true });
  });
});

describe('the eased contour', () => {
  /** A pale square of 30 texels with an ink line of two round it, and an ink spot in its middle. */
  const rock = () => {
    const png = new PNG({ width: 40, height: 40 });
    png.data.fill(0);
    for (let y = 5; y < 35; y++)
      for (let x = 5; x < 35; x++) {
        const rim = Math.min(x - 5, y - 5, 34 - x, 34 - y) < 2,
          spot = Math.abs(x - 20) < 2 && Math.abs(y - 20) < 2;
        png.data.set([...Array(3).fill(rim || spot ? 30 : 180), 255], (y * 40 + x) * 4);
      }
    return { png };
  };
  const at = (f, x, y) => f.png.data[(y * 40 + x) * 4];

  it('lightens the line round a piece and leaves its cracks and its shape alone', () => {
    const f = eased(rock(), 0.75);
    expect(at(f, 5, 20)).toBeGreaterThan(80);
    expect(at(f, 5, 20)).toBeLessThan(170);
    expect(at(f, 20, 20)).toBe(30);
    expect(at(f, 12, 12)).toBe(180);
    for (let i = 3; i < f.png.data.length; i += 4) expect(f.png.data[i]).toBe(rock().png.data[i]);
  });
});

describe('a stone half under the turf', () => {
  it('loses its foot along a ragged line and keeps the rest, in its own tone', () => {
    const png = new PNG({ width: 60, height: 40 });
    png.data.fill(0);
    for (let y = 4; y < 36; y++)
      for (let x = 6; x < 54; x++) png.data.set([200, 200, 200, 255], (y * 60 + x) * 4);
    const f = sunk({ key: 'a', png, ax: 30, ay: 30 }, 'b', 0.8, [0.9, 0.9, 0.8]),
      foot = (x) => {
        let y = 39;
        while (y >= 0 && !f.png.data[(y * 60 + x) * 4 + 3]) y--;
        return y;
      },
      feet = Array.from({ length: 44 }, (_, i) => foot(8 + i));
    expect(f.key).toBe('b');
    expect(Math.max(...feet)).toBeLessThanOrEqual(28);
    expect(new Set(feet).size).toBeGreaterThan(5);
    expect([...f.png.data.subarray((6 * 60 + 30) * 4, (6 * 60 + 30) * 4 + 4)]).toEqual([
      180, 180, 160, 255,
    ]);
    expect(png.data[(35 * 60 + 30) * 4 + 3]).toBe(255);
  });
});

describe('a crag in the turf', () => {
  it('stands in blades along its foot and is whole above them', () => {
    const png = new PNG({ width: 60, height: 60 });
    png.data.fill(0);
    for (let y = 4; y < 56; y++)
      for (let x = 6; x < 54; x++) png.data.set([200, 200, 200, 255], (y * 60 + x) * 4);
    const f = rooted({ key: 'a', png, ax: 30, ay: 50 }, 11),
      feet = Array.from({ length: 48 }, (_, i) => {
        let y = 59;
        while (y >= 0 && !f.png.data[(y * 60 + 6 + i) * 4 + 3]) y--;
        return y;
      });
    expect(Math.min(...feet)).toBeGreaterThanOrEqual(55 - 12);
    expect(Math.max(...feet)).toBeGreaterThanOrEqual(54);
    expect(new Set(feet).size).toBeGreaterThan(5);
    for (let y = 4; y < 43; y++) expect(f.png.data[(y * 60 + 30) * 4 + 3]).toBe(255);
  });
});

describe('another rock made of one', () => {
  it('leans and is of another size, on the same foot', () => {
    const png = new PNG({ width: 20, height: 40 });
    png.data.fill(0);
    for (let y = 0; y < 36; y++)
      for (let x = 5; x < 15; x++) png.data.set([90, 120, 150, 255], (y * 20 + x) * 4);
    const f = bent({ key: 'a', png, ax: 10, ay: 36 }, 'b', { lean: 0.5, wide: 2, high: 0.5 }),
      row = (y) =>
        Array.from({ length: f.png.width }, (_, x) => x).filter(
          (x) => f.png.data[(y * f.png.width + x) * 4 + 3] > 128,
        ),
      middle = (y) => row(y).reduce((a, b) => a + b, 0) / row(y).length;
    expect(f.key).toBe('b');
    expect(f.ay).toBe(18);
    expect(row(17).length).toBeGreaterThanOrEqual(19);
    expect(Math.abs(middle(17) - f.ax)).toBeLessThan(1.5);
    expect(middle(1) - middle(17)).toBeCloseTo(8, 0);
    const k = (10 * f.png.width + Math.round(middle(10))) * 4;
    expect([...f.png.data.subarray(k, k + 4)]).toEqual([90, 120, 150, 255]);
  });
});
