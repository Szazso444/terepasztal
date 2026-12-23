import { describe, expect, it } from 'vitest';
import { CALM_TILES, calmReach, COAST_WOBBLE, seaCovers, tileUnderSea } from './edgeCoast';

describe('tileUnderSea', () => {
  const sizes = [64, 96, 128];

  it('takes every tile the sea covers in its middle or at a corner, and nothing from the inland', () => {
    for (const n of sizes)
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const under = tileUnderSea(x, y, n, n);
          if (seaCovers(x + 0.5, y + 0.5, n, n, 0)) expect(under, `${x},${y} of ${n}`).toBe(true);
          if (Math.min(x, y, n - 1 - x, n - 1 - y) >= COAST_WOBBLE + 1)
            expect(under, `${x},${y} of ${n}`).toBe(false);
        }
  });

  it('holds the outer corner tiles of every map size', () => {
    for (const n of sizes) {
      for (const [x, y] of [
        [0, 0],
        [n - 1, 0],
        [0, n - 1],
        [n - 1, n - 1],
      ])
        expect(tileUnderSea(x, y, n, n), `corner ${x},${y} of ${n}`).toBe(true);
    }
  });

  it('is a small share of the map: the land stays what it was, but for the rim', () => {
    for (const n of sizes) {
      let count = 0;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (tileUnderSea(x, y, n, n)) count++;
      expect(count / (n * n)).toBeLessThan(0.1);
      expect(count).toBeGreaterThan(4 * 4);
    }
  });
});

describe('calmReach', () => {
  const along = Array.from({ length: 40 * 8 }, (_, n) => n / 8);

  it('runs its whole way in over open water, and nowhere where land meets the edge', () => {
    for (const t of along) {
      expect(calmReach(t, 40, () => true)).toBe(CALM_TILES);
      expect(calmReach(t, 40, (a) => a < 0)).toBe(0);
    }
  });

  it('never lies on land', () => {
    // an uneven coast: each column of tiles has its first land at a depth of its own
    const land = [9, 7, 3, 1, 0, 2, 5, 9, 9, 4, 9, 0, 9, 9, 6, 1],
      at = (a: number) => land[a % land.length];
    for (const t of along) {
      const r = calmReach(t, 40, (a, d) => d < at(a));
      expect(r, `${t}`).toBeLessThanOrEqual(at(Math.floor(t)));
      expect(r).toBeGreaterThanOrEqual(0);
    }
  });
});
