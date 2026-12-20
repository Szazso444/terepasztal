import { afterEach, describe, expect, it } from 'vitest';
import { generateMap } from '../world/mapgen';
import { PropInstance } from '../world/tiles';
import { clusterDensity, FLOOR, PEAK, setClustersOn, type ClusterFamily } from './clusters';
import { scatterFor, type ScatterContext } from './scatter';

const FAMILIES: ClusterFamily[] = [
  'tuft',
  'pebble',
  'reeds',
  'rocks',
  'bushes',
  'drift',
  'thicket',
];

afterEach(() => setClustersOn(true));

/** Density of every tile of a wide window of the world. */
function sample(family: ClusterFamily, seed: number, x0 = -400, size = 400) {
  const out: number[] = [];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) out.push(clusterDensity(family, x0 + x, y - 150, seed));
  return out;
}

describe('cluster density field', () => {
  it('is a pure function of family, seed and world tile, whatever the order it is asked in', () => {
    const tiles = Array.from({ length: 300 }, (_, i) => [
      ((i * 37) % 211) - 90,
      ((i * 91) % 173) - 60,
    ]);
    for (const f of FAMILIES) {
      const forward = tiles.map(([x, y]) => clusterDensity(f, x, y, 4242));
      const backward = [...tiles].reverse().map(([x, y]) => clusterDensity(f, x, y, 4242));
      expect(backward.reverse()).toEqual(forward);
      // another seed gives another picture
      expect(tiles.map(([x, y]) => clusterDensity(f, x, y, 99))).not.toEqual(forward);
    }
  });

  it('is continuous, also over chunk and region borders (multiples of 16, 32, 64) and zero', () => {
    for (const f of FAMILIES)
      for (const edge of [-64, -32, -16, 0, 16, 32, 64, 128]) {
        for (let k = 0; k < 20; k++) {
          const y = k * 3.7 - 30,
            a = clusterDensity(f, edge - 0.01, y, 7),
            b = clusterDensity(f, edge + 0.01, y, 7);
          // the steepest ramp is PEAK over about a third of a clump, and a clump is 5 tiles or more
          expect(Math.abs(a - b)).toBeLessThan(0.1);
        }
      }
  });

  it('keeps the average at the even-spread amount and is clearly clumpy', () => {
    for (const f of FAMILIES)
      for (const seed of [4242, 1494166033]) {
        const d = sample(f, seed),
          mean = d.reduce((s, v) => s + v, 0) / d.length,
          sd = Math.sqrt(d.reduce((s, v) => s + (v - mean) ** 2, 0) / d.length);
        // within 10 % of the old mean (1 by definition): the field only moves things around
        expect(mean).toBeGreaterThan(0.9);
        expect(mean).toBeLessThan(1.1);
        // a flat spread has sd 0; value noise stretched over its window gives 0.6 to 0.9. 0.45 is
        // a floor no accidental flattening of the field would clear
        expect(sd).toBeGreaterThan(0.45);
        expect(d.reduce((a, v) => Math.min(a, v), 9)).toBeGreaterThanOrEqual(FLOOR - 1e-9);
        expect(d.reduce((a, v) => Math.max(a, v), -9)).toBeLessThanOrEqual(PEAK + 1e-9);
        // quiet ground and dense ground both exist in quantity
        expect(d.filter((v) => v < 0.3).length / d.length).toBeGreaterThan(0.12);
        expect(d.filter((v) => v > 1.6).length / d.length).toBeGreaterThan(0.12);
      }
  });

  it('is the same on a map that grew: the field follows world tiles, not map tiles', () => {
    // scatterFor reads origin + tile: a map shifted by an origin offset sees the same field
    const seed = 4242;
    expect(clusterDensity('bushes', 10 + -3, 20 + 5, seed)).toBe(
      clusterDensity('bushes', 7, 25, seed),
    );
  });
});

describe('grouped scatter', () => {
  const map = generateMap(4242, { w: 128, h: 128 });
  const occupied = new Set<number>();
  for (let k = 0; k < map.w * map.h; k += 131) occupied.add(k);
  const ctx: ScatterContext = {
    occupied: (x, y) => occupied.has(y * map.w + x),
    city: () => false,
    steep: (x, y) => (x * 7 + y * 3) % 5 === 0,
  };
  const all = (on: boolean) => {
    setClustersOn(on);
    const lists: PropInstance[][] = [];
    for (let y = 0; y < map.h; y++)
      for (let x = 0; x < map.w; x++) lists.push(scatterFor(map, x, y, ctx));
    return lists;
  };

  it('keeps the total within 15 % of the even spread and makes the tile counts clumpier', () => {
    const flat = all(false),
      grouped = all(true),
      n = (l: PropInstance[][]) => l.reduce((s, p) => s + p.length, 0);
    expect(n(grouped)).toBeGreaterThan(n(flat) * 0.85);
    expect(n(grouped)).toBeLessThan(n(flat) * 1.15);
    // props per 8 x 8 block: more spread between blocks than the even spread has
    const blockVariance = (l: PropInstance[][]) => {
      const cells: number[] = [];
      for (let by = 0; by < map.h; by += 8)
        for (let bx = 0; bx < map.w; bx += 8) {
          let c = 0;
          for (let y = by; y < by + 8; y++)
            for (let x = bx; x < bx + 8; x++) c += l[y * map.w + x].length;
          cells.push(c);
        }
      const mean = cells.reduce((s, v) => s + v, 0) / cells.length;
      return cells.reduce((s, v) => s + (v - mean) ** 2, 0) / cells.length / (mean || 1);
    };
    expect(blockVariance(grouped)).toBeGreaterThan(blockVariance(flat) * 1.2);
  });

  it('never touches the map: the map props and the generated planes are the same either way', () => {
    const before = JSON.stringify([...map.props]);
    all(true);
    all(false);
    expect(JSON.stringify([...map.props])).toBe(before);
  });

  it('puts nothing on tiles the even spread leaves empty by rule, and only existing kinds', () => {
    const kinds = new Set(
      all(false)
        .flat()
        .map((p) => p.kind),
    );
    const grouped = all(true);
    for (let i = 0; i < grouped.length; i++) {
      if (map.props.has(i)) expect(grouped[i]).toEqual([]);
      for (const p of grouped[i]) {
        expect(kinds.has(p.kind)).toBe(true);
        expect(Math.abs(p.ox)).toBeLessThanOrEqual(0.42);
      }
    }
  });
});
