import { describe, expect, it } from 'vitest';
import {
  bloomAt,
  boundsOf,
  edgeOf,
  hoovesAt,
  laneAt,
  parcelAt,
  parcelsIn,
  pastureOf,
  pathAt,
  rangesIn,
  tallAt,
  tileKey,
} from './meadows';
import { swells } from './ground';
import { herdOf } from './meadowLife';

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
        let ways = 0;
        const all = [...boundsOf(seed, p).values()].flat(),
          hedges = all.filter((b) => b.id.startsWith('hedge'));
        for (const [key, things] of boundsOf(seed, p))
          for (const b of things) {
            expect(tileKey(Math.round(b.x), Math.round(b.y))).toBe(key);
            expect(edgeOf(p, b.x, b.y)).toBeGreaterThanOrEqual(0);
            // no hedge on a trodden path, but round beasts, who are kept in: there the path has a gate
            if (b.id.startsWith('hedge') && p.use !== 'pasture')
              expect(pathAt(seed, b.x, b.y)).toBeGreaterThan(0.4);
            if (!/^gate_[xy]|stile/.test(b.id)) continue;
            ways++;
            // the hedge comes up to its posts from both sides, or it is no gate
            expect(b.tied).toMatch(/^hedge/);
            for (const [x, y] of b.row!)
              expect(Math.min(...hedges.map((h) => Math.hypot(h.x - x, h.y - y)))).toBeLessThan(
                0.13,
              );
          }
        if (p.use === 'pasture') expect(ways).toBeGreaterThan(0);
      }
  });

  it('lets a hedge wander, swell and thin, inside its field, and flower in lengths', () => {
    for (const seed of SEEDS) {
      const ids = new Set<string>(),
        sizes: number[] = [],
        strays: number[] = [];
      for (const p of list(seed))
        for (const b of [...boundsOf(seed, p).values()].flat()) {
          if (!b.id.startsWith('hedge')) continue;
          ids.add(b.id);
          sizes.push(b.scale!);
          strays.push(edgeOf(p, b.x, b.y));
        }
      expect(ids.size).toBe(4);
      expect(Math.min(...sizes)).toBeLessThan(0.65);
      expect(Math.max(...sizes)).toBeGreaterThan(1.35);
      expect(Math.min(...strays)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...strays)).toBeGreaterThan(0.6);
    }
  });

  it('lays a lane between two fields side by side, never through one', () => {
    let on = 0;
    for (const seed of SEEDS)
      for (let y = -90; y < 90; y += 0.23)
        for (let x = -90; x < 90; x += 0.23) {
          if (laneAt(seed, x, y) <= 0) continue;
          on++;
          const p = parcelAt(seed, x, y);
          if (p) expect(edgeOf(p, x, y)).toBeLessThan(0.3);
          expect(tallAt(seed, x, y, swells(x, y).form)).toBeLessThan(0);
        }
    expect(on).toBeGreaterThan(50);
  });

  it('ends a flower meadow in tongues before the next square, not on its line', () => {
    let on = 0,
      n = 0;
    for (const seed of SEEDS)
      for (let k = -30; k < 30; k++)
        for (let t = 0; t < 60; t += 0.37)
          for (const [x, y] of [
            [k * 13 + 0.01, t],
            [t, k * 13 + 0.01],
          ]) {
            if (parcelAt(seed, x, y, 0.3)) continue;
            n++;
            if (bloomAt(seed, x, y).deep > 0.1) on++;
          }
    expect(on / n).toBeLessThan(0.02);
  });

  it('lets a small herd graze in the open, off fields, flowers and paths', () => {
    let herds = 0;
    for (const seed of SEEDS)
      for (const p of rangesIn(seed, -200, -200, 200, 200)) {
        const x = (p.x0 + p.x1 - 1) / 2,
          y = (p.y0 + p.y1 - 1) / 2,
          { count } = herdOf(p)!;
        herds++;
        expect(count).toBeGreaterThanOrEqual(4);
        expect(count).toBeLessThanOrEqual(7);
        expect(parcelAt(seed, x, y, 2)).toBeNull();
        expect(bloomAt(seed, x, y).deep).toBeLessThan(0);
      }
    expect(herds).toBeGreaterThan(30);
  });

  it('gives a pasture its trough, its tree and the way to them from the gate, all inside', () => {
    for (const seed of SEEDS)
      for (const p of list(seed)) {
        const used = pastureOf(seed, p);
        expect(!!used).toBe(p.use === 'pasture');
        if (!used) continue;
        const { gate, trough, tree, herd } = used;
        for (const [x, y] of [trough, tree, herd]) expect(edgeOf(p, x, y)).toBeGreaterThan(0.8);
        for (const [x, y] of [gate, trough, tree])
          expect(hoovesAt(seed, x, y).bare).toBeGreaterThan(0);
        expect(hoovesAt(seed, ...herd).cropped).toBeGreaterThan(0);
        // (a herd in the open may have a way of its own there)
        if (![...rangesIn(seed, p.x0 - 3, p.y0, p.x0 - 3, p.y0)].length)
          expect(hoovesAt(seed, p.x0 - 3, p.y0).bare).toBeLessThan(0);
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
          if (p?.use === 'hay') expect(bloom).toBe(false);
          // in a pasture only what the beasts leave at a hedge's foot
          if (p?.use === 'pasture' && bloom) expect(edgeOf(p, x, y)).toBeLessThan(2.1);
        }
      expect(flowers / n).toBeGreaterThan(0.02);
      expect(flowers / n).toBeLessThan(0.2);
      expect(tall / n).toBeGreaterThan(0.02);
      expect(tall / n).toBeLessThan(0.25);
      expect(paths / n).toBeLessThan(0.03);
    }
  });
});
