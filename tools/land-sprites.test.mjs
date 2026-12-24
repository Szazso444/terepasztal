import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { biomes, run } from './land-sprites.mjs';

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
