import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { Rng } from '../engine/rng';
import { findPath, type PathSegment } from './pathfinding';
import { TrackGraph, isSwitch, makePiece, pieceLinks, type TrackKind } from './track';

// Golden: the full route (every segment) and its length for a few hundred seeded searches on a
// seeded lattice of narrow track. Equal-cost routes abound on a lattice, so this pins tie-breaks
// as well as costs. A failure means findPath now returns different routes for the same input:
// that is a behaviour change, not a number to re-bless.

function lattice(seed: number, size: number, sp: number): TrackGraph {
  const rng = new Rng(seed);
  const g = new TrackGraph(size, size);
  const vert = pieceLinks('straight', 0)[0].includes(0) ? 0 : 1;
  const put = (x: number, y: number, k: TrackKind, r: number) =>
    g.set(x, y, makePiece(k, r, 'narrow'));
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const onX = x % sp === 0;
      const onY = y % sp === 0;
      if (!onX && !onY) continue;
      if (onX && onY) {
        const r = rng.next();
        if (r < 0.1) put(x, y, 'crossing', 0);
        else if (r < 0.25) put(x, y, 'switch', rng.int(0, 7));
        else put(x, y, 'switch3', rng.int(0, 7));
      } else put(x, y, 'straight', onX ? vert : 1 - vert);
    }
  return g;
}

describe('findPath golden routes', () => {
  it('returns the same routes and costs as when the golden was taken', () => {
    const size = 60;
    const g = lattice(7, size, 3);
    const tiles = [...g.tiles()];
    const rng = new Rng(99);
    const pick = () => tiles[rng.int(0, tiles.length - 1)];
    const h = createHash('sha1');
    let found = 0;
    let longest = 0;
    const CASES = 400;
    for (let i = 0; i < CASES; i++) {
      const a = pick();
      const b = pick();
      const mode = i % 5;
      const starts = [{ x: a.x, y: a.y, in: rng.int(0, 3) }];
      if (mode === 1) starts.push({ x: pick().x, y: pick().y, in: rng.int(0, 3) });
      const tx = b.x;
      const ty = b.y;
      const near = (x: number, y: number) =>
        Math.abs(x - tx) + Math.abs(y - ty) <= 2 && x % 3 === 0;
      const isTarget = mode === 2 ? near : (x: number, y: number) => x === tx && y === ty;
      const avoid = mode === 3 ? (x: number, y: number) => (x * 7 + y * 13) % 11 === 0 : undefined;
      const access =
        mode === 4
          ? (p: { kind: string }, e: number) => !(p.kind === 'switch3' && e === 0)
          : undefined;
      const toll =
        mode === 4 || mode === 0
          ? (p: Parameters<typeof isSwitch>[0], e: number) =>
              isSwitch(p) ? 1.5 : 1 + (e % 2) * 0.25
          : undefined;
      const maxCost = i % 7 === 0 ? 40 : 100000;
      const p: PathSegment[] | null = findPath(
        g,
        mode === 1 ? starts : starts[0],
        isTarget,
        maxCost,
        avoid,
        access as never,
        toll,
      );
      let cost = 0;
      if (p) {
        found++;
        longest = Math.max(longest, p.length);
        for (const s of p) cost += g.segLength(s.x, s.y, s.in, s.out);
      }
      h.update(JSON.stringify([p, Math.round(cost * 1e6)]));
    }
    expect(found).toBeGreaterThan(CASES / 8);
    expect(longest).toBeGreaterThan(30);
    expect(h.digest('hex')).toBe('15bbfd99aafdc93505674670e3e48e65df398e99');
  });
});
