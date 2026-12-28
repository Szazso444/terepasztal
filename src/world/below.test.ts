import { describe, expect, it } from 'vitest';
import { Dir, DIRS, opposite } from '../engine/iso';
import { layStraightBore } from '../testing/bores';
import { BELOW } from './below';
import { findPath, walkBack } from './pathfinding';
import { railProfile } from './railProfile';
import { TrackGraph } from './track';

/** A tube along row 5: surface line, a bore from x 3 to 17, surface line. */
function world() {
  const g = new TrackGraph(24, 12);
  for (const x of [1, 2, 18, 19]) g.place(x, 5, 'straight', 1, 'hyperloop');
  const bore = layStraightBore(g, 3, 5, Dir.E, 15);
  return { g, bore };
}

describe('the level below', () => {
  it('is out of the sight of the surface', () => {
    const { g } = world();
    for (let x = 9; x <= 11; x++) {
      expect(g.get(x, 5)).toBeUndefined();
      expect(g.has(x, 5)).toBe(false);
      expect(g.get(x, 5 + BELOW)?.bore).toBe('under');
    }
  });

  it('is entered and left through the mouths, the same way both ways', () => {
    const { g } = world();
    expect(g.next(8, 5, Dir.E)).toEqual({ x: 9, y: 5 + BELOW });
    expect(g.next(9, 5 + BELOW, Dir.W)).toEqual({ x: 8, y: 5 });
    expect(g.next(11, 5 + BELOW, Dir.E)).toEqual({ x: 12, y: 5 });
    expect(g.next(12, 5, Dir.W)).toEqual({ x: 11, y: 5 + BELOW });
    for (const { x, y, piece } of g.tiles())
      for (const d of DIRS) {
        if (!g.opensTo(x, y, d)) continue;
        const n = g.next(x, y, d);
        expect(g.next(n.x, n.y, opposite(d)), `${x},${y} ${d} ${piece.kind}`).toEqual({ x, y });
      }
  });

  it('carries one unbroken line', () => {
    const { g } = world();
    const path = findPath(g, { x: 1, y: 5, in: Dir.W }, (x, y) => x === 19 && y === 5)!;
    expect(path.map((s) => s.x)).toEqual(Array.from({ length: 19 }, (_, i) => i + 1));
    expect(path.filter((s) => s.y !== 5).map((s) => s.x)).toEqual([9, 10, 11]);
    expect(walkBack(g, 13, 5, Dir.W, 6).map((s) => [s.x, s.y])).toEqual([
      [7, 5],
      [8, 5],
      [9, 5 + BELOW],
      [10, 5 + BELOW],
      [11, 5 + BELOW],
      [12, 5],
    ]);
    expect(g.reach([g.key(1, 5)]).size).toBe(19);
  });

  it('lets a line on the surface pass over, joined to nothing below', () => {
    const { g } = world();
    for (let y = 2; y <= 8; y++) g.place(10, y, 'straight', 0, 'branch');
    // and one that runs on along the axis above the tunnel, its end facing a mouth
    for (let x = 9; x <= 11; x++) if (x !== 10) g.place(x, 5, 'straight', 1, 'hyperloop');
    expect(g.connected(9, 5, Dir.W)).toBe(false);
    expect(g.connected(11, 5, Dir.E)).toBe(false);
    expect(g.connected(8, 5, Dir.E)).toBe(true);
    expect(g.connected(10, 4, Dir.S)).toBe(true);
    expect(g.connected(10, 5 + BELOW, Dir.W)).toBe(true);
  });

  it('leaves the plain track list without the bore, and lifts it whole', () => {
    const { g, bore } = world();
    expect(g.tuples().map((t) => t[0])).toEqual([1, 2, 18, 19]);
    g.liftBore(bore);
    expect([...g.pieces.keys()]).toHaveLength(4);
  });
});

describe('the line profile', () => {
  it('gives the line below no bed, and asks no ground of it', () => {
    const { g } = world();
    const asked: number[] = [];
    const map = { w: 24, h: 12, terrain: new Uint8Array(24 * 12) };
    const beds = railProfile(map, g, (_x, y) => (asked.push(y), false));
    expect([...beds.keys()].every((k) => k < 24 * 12)).toBe(true);
    expect(asked.every((y) => y < 12)).toBe(true);
    expect(beds.has(g.key(8, 5))).toBe(true);
  });
});
