import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { biomes, even, rimOf, run, withShade } from './land-sprites.mjs';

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
    // what is drawn at its painted size goes on a page of its own, laid out in whole fours of texels
    writeFileSync(
      join(source, 'land-test', 'pieces.json'),
      JSON.stringify({
        sheets: [
          { file: 'a1.png', cells: 2, pieces: [pieces[0]] },
          { file: 'a1.png', exact: true, cells: 2, pieces: [null, pieces[1]] },
        ],
      }),
    );
    run('test', { source, assets });
    const page = (name) => JSON.parse(readFileSync(join(assets, `${name}.json`), 'utf8'));
    expect(page('land_test')).toMatchObject({ pages: 2 });
    expect(Object.keys(page('land_test').frames)).toEqual(['land_test/skull']);
    const own = page('land_test-2');
    expect(own.exact).toBe(true);
    for (const f of Object.values(own.frames))
      for (const k of ['x', 'y', 'w', 'h', 'ax', 'ay']) expect(f[k] % 4, k).toBe(0);
    expect(run('test', { source, assets, check: true }).same).toBe(true);
    rmSync(dir, { recursive: true });
  });
});

describe('the shade of a beast', () => {
  /** A body 40 wide and 20 high on two legs 10 high, and a crumb beside it. */
  function beast() {
    const png = new PNG({ width: 90, height: 60 });
    png.data.fill(0);
    const box = (x0, y0, w, h) => {
      for (let y = y0; y < y0 + h; y++)
        for (let x = x0; x < x0 + w; x++) png.data.set([200, 120, 60, 255], (y * 90 + x) * 4);
    };
    box(20, 15, 40, 20);
    box(22, 35, 4, 10);
    box(54, 35, 4, 10);
    box(4, 44, 2, 2);
    return png;
  }
  const at = (png, x, y) => png.data[(y * png.width + x) * 4 + 3];

  it('falls to the right of it, darkest at its hooves, and leaves the beast as it is', () => {
    const bare = beast(),
      out = withShade(bare);
    for (let y = 0; y < 60; y++)
      for (let x = 10; x < 90; x++) if (at(bare, x, y)) expect(at(out, x, y)).toBe(255);
    const row = 44;
    expect(at(out, 30, row)).toBeGreaterThan(at(out, 66, row));
    expect(at(out, 66, row)).toBeGreaterThan(10);
    expect(at(out, 12, row)).toBeLessThan(10);
    // nothing in the air over it, and the crumb is gone
    for (let x = 0; x < out.width; x++) expect(at(out, x, 8)).toBe(0);
    expect(at(out, 4, 44)).toBe(0);
  });
});

describe('a tree of a stand', () => {
  const png = new PNG({ width: 61, height: 80 });
  png.data.fill(0);
  // a crown on a stem
  for (let y = 4; y < 80; y++)
    for (let x = 0; x < 61; x++)
      if (Math.abs(x - 30) <= (y < 50 ? 24 : 3)) png.data.set([60, 90, 40, 255], (y * 61 + x) * 4);
  const f = { key: 't', png, ax: 30.5, ay: 79 };

  it('shades what is behind its crown, and no ground beside its trunk', () => {
    const rim = rimOf({ ...f, ax: 31 }),
      // texel (x, y) of the picture, on the shade at half its size
      alpha = (x, y) =>
        rim.png.data[
          ((Math.floor((y - f.ay) / 2) + rim.ay) * rim.png.width +
            Math.floor((x - 31) / 2) +
            rim.ax) *
            4 +
            3
        ];
    expect(alpha(3, 20)).toBeGreaterThan(60);
    expect(alpha(3, 20)).toBeGreaterThan(alpha(-3, 20));
    expect(alpha(30, 1)).toBeGreaterThan(20);
    expect(alpha(25, 74)).toBe(0);
    // laid by cells of whole world px from the foot
    for (const v of [rim.ax, rim.ay, rim.png.width, rim.png.height]) expect(v % 16).toBe(0);
    expect(rim.cells.length).toBeGreaterThan(8);
  });

  it('has its foot and its size on whole pairs of texels', () => {
    const out = even(f);
    for (const v of [out.ax, out.ay, out.png.width, out.png.height]) expect(v % 2).toBe(0);
    // and is the same picture, moved with its foot
    const at = (p, x, y) => [...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 4)];
    expect(at(out.png, 30 + out.ax - 31, 20 + out.ay - 79)).toEqual(at(png, 30, 20));
  });
});
