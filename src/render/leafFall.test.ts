import { describe, expect, it } from 'vitest';
import type { WindState } from '../sim/wind';
import { LeafFall, drift, shed, type Flake } from './leafFall';

const EAST = { x: 1, y: 0 };
const wind = (strength: number): WindState => ({
  level: 'windy',
  strength,
  gust: strength,
  fromRad: 0,
  dir: EAST,
  tile: { x: 0.7, y: -0.7 },
});
const leaf = (own = 0.5): Flake => ({ kind: 'leaf', x: 0, y: 0, z: 60, age: 0, lain: -1, own });
/** A leaf's way to the ground at wind strength `s`. */
function fall(s: number, own = 0.5) {
  const p = leaf(own);
  let t = 0;
  while (p.z > 0 && t < 120) {
    drift(p, 1 / 60, s, 0.5, EAST);
    t += 1 / 60;
  }
  return { p, t };
}

describe('what the wind takes off a tree', () => {
  it('goes by the season', () => {
    expect(shed('props/oak_1', 'autumn', 0.5)?.kind).toBe('leaf');
    // bracken turns with the trees and dies where it stands
    expect(shed('land_forest/bracken', 'autumn', 0.5)).toBeNull();
    expect(shed('land_forest/oak_k', 'autumn', 0.5)?.colours).toHaveLength(2);
    expect(shed('props/apple_1', 'spring', 0.5)?.kind).toBe('petal');
    expect(shed('props/oak_1', 'spring', 0.5)).toBeNull();
    expect(shed('props/spruce_1', 'winter', 0.7)?.kind).toBe('powder');
    expect(shed('props/spruce_1', 'autumn', 0.7)).toBeNull();
    expect(shed('banks/poppies', 'autumn', 1)).toBeNull();
  });

  it('is more in a harder wind, and in a calm only autumn’s leaves', () => {
    const of = (season: 'spring' | 'summer' | 'autumn' | 'winter', s: number) =>
      shed('props/apple_1', season, s)?.rate ?? 0;
    for (const season of ['spring', 'summer', 'autumn', 'winter'] as const)
      expect(of(season, 1), season).toBeGreaterThan(of(season, 0.4));
    expect([of('spring', 0), of('summer', 0), of('winter', 0)]).toEqual([0, 0, 0]);
    expect(of('autumn', 0)).toBeGreaterThan(0);
  });
});

describe('a leaf', () => {
  it('comes down, further away in a harder wind', () => {
    const ways = [0, 0.35, 0.7, 1].map((s) => fall(s));
    for (const { p, t } of ways) {
      expect(p.z).toBe(0);
      expect(t).toBeLessThan(20);
    }
    for (let i = 1; i < ways.length; i++) expect(ways[i].p.x).toBeGreaterThan(ways[i - 1].p.x + 20);
  });

  it('lies a while, and is gone', () => {
    const { p } = fall(0.3);
    let lay = 0;
    while (drift(p, 0.1, 0.3, 0.5, EAST)) lay += 0.1;
    expect(lay).toBeGreaterThan(1);
    expect(lay).toBeLessThan(7);
  });
});

describe('the fall', () => {
  const trees = (count: number) => ({
    count,
    pick: () => ({ key: 'props/oak_1', x: 100, y: 100, height: 60 }),
  });

  it('keeps to a number the screen can carry, however many trees there are', () => {
    const fallen = new LeafFall();
    for (let i = 0; i < 1200; i++) fallen.update(1 / 60, wind(1), 'autumn', trees(5000));
    expect(fallen.count).toBeGreaterThan(100);
    expect(fallen.count).toBeLessThanOrEqual(420);
    // and uses its sprites again
    expect(fallen.root.children.length).toBeLessThanOrEqual(420);
  });

  it('stands still while the game is paused, and brings nothing where nothing is shed', () => {
    const fallen = new LeafFall();
    for (let i = 0; i < 300; i++) fallen.update(0, wind(1), 'autumn', trees(400));
    expect(fallen.count).toBe(0);
    for (let i = 0; i < 300; i++) fallen.update(1 / 60, wind(0), 'summer', trees(400));
    expect(fallen.count).toBe(0);
  });
});
