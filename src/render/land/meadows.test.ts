import { describe, expect, it } from 'vitest';
import { bloomAt, boundsOf, edgeOf, parcelAt, parcelsIn, pathAt, tallAt, tileKey } from './meadows';
import { swells } from './ground';

const SEEDS = [4242, 7, 31337];
const list = (seed: number) => [...parcelsIn(seed, -200, -200, 200, 200)];

describe('the plan of the grassland', () => {
  it('lays its parcels apart from each other, some of every use', () => {
    for (const seed of SEEDS) {
      const all = list(seed);
      expect(new Set(all.map((p) => p.use)).size).toBe(3);
      all.forEach((p, n) => {
        expect(parcelAt(seed, p.x0, p.y0)).toBe(p);
        expect(parcelAt(seed, p.x1 - 1, p.y1 - 1)).toBe(p);
        for (const q of all.slice(n + 1)) {
          const gapX = Math.max(p.x0 - q.x1, q.x0 - p.x1),
            gapY = Math.max(p.y0 - q.y1, q.y0 - p.y1);
          expect(Math.max(gapX, gapY)).toBeGreaterThanOrEqual(2);
        }
      });
    }
  });

  it('is another in another world, and the same whichever world was asked before', () => {
    const key = (seed: number) => list(seed).map((p) => `${p.x0},${p.y0}`);
    const first = key(1);
    expect(key(2)).not.toEqual(first);
    expect(key(1)).toEqual(first);
  });

  it('bounds a parcel on its own tiles and leaves a way in', () => {
    for (const seed of SEEDS)
      for (const p of list(seed)) {
        let hedges = 0;
        for (const [key, things] of boundsOf(seed, p))
          for (const b of things) {
            expect(tileKey(Math.round(b.x), Math.round(b.y))).toBe(key);
            expect(edgeOf(p, b.x, b.y)).toBeGreaterThanOrEqual(0);
            // no hedge on a trodden path
            expect(pathAt(seed, b.x, b.y)).toBeGreaterThan(0.5);
            if (b.id.startsWith('hedge')) hedges++;
          }
        // the whole way round would take this many
        expect(hedges).toBeLessThan((2 * (p.x1 - p.x0 + p.y1 - p.y0)) / 0.82);
      }
  });

  it('keeps flowers and tall grass to a small share of the land, gathered, and off mown ground', () => {
    for (const seed of SEEDS) {
      let flowers = 0,
        tall = 0,
        paths = 0,
        n = 0;
      for (let y = -60; y < 60; y += 0.7)
        for (let x = -60; x < 60; x += 0.7) {
          const p = parcelAt(seed, x, y),
            bloom = bloomAt(seed, x, y).deep > 0.1,
            high = tallAt(seed, x, y, swells(x, y).form) > 0.1;
          n++;
          if (bloom) flowers++;
          if (high) tall++;
          if (pathAt(seed, x, y) < 0.17) paths++;
          if (p) expect(high).toBe(false);
          if (p && p.use !== 'flowers') expect(bloom).toBe(false);
        }
      expect(flowers / n).toBeGreaterThan(0.02);
      expect(flowers / n).toBeLessThan(0.2);
      expect(tall / n).toBeGreaterThan(0.02);
      expect(tall / n).toBeLessThan(0.25);
      expect(paths / n).toBeLessThan(0.03);
    }
  });
});
