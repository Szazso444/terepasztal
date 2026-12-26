import { describe, expect, it } from 'vitest';
import { BAND, run } from './mesa-walls.mjs';

describe("the red country's cliffs", () => {
  it('ships the atlas its sheet gives', () => {
    expect(run({ check: true }).same).toBe(true);
  });
  it('lays the pale band of every piece of wall at one height under a level rim', () => {
    for (const { key, png, ay } of run({ check: true }).items) {
      if (/boulder|stone_/.test(key)) continue;
      // the packer leaves a clear row above it
      expect(ay, key).toBeLessThanOrEqual(1);
      // how pale each row is; the palest of those about the middle is the band
      const pale = (y) => {
        let sum = 0,
          of = 0;
        for (let x = 0; x < png.width; x++) {
          const k = (y * png.width + x) * 4;
          if (png.data[k + 3] < 200) continue;
          sum += png.data[k + 1] + png.data[k + 2];
          of++;
        }
        return of ? sum / of : 0;
      };
      const near = Math.max(...[-4, 0, 4].map((d) => pale(ay + BAND + d)));
      expect(near, key).toBeGreaterThan(pale(ay + BAND - 14));
      expect(near, key).toBeGreaterThan(pale(ay + BAND + 14));
    }
  });
  it('gives every buttress a rim to stand by', () => {
    for (const { key, png, ax, ay } of run({ check: true }).items) {
      expect(ax, key).toBeGreaterThan(0);
      expect(ax, key).toBeLessThan(png.width);
      expect(ay, key).toBeLessThan(png.height);
    }
  });
});
