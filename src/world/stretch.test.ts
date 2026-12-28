import { describe, expect, it } from 'vitest';
import { Dir, DIRS, opposite } from '../engine/iso';
import { straightStretch } from '../testing/bores';
import { ABOVE, BELOW, isAbove, isBelow, isOff, levelOf, offsetOf, surfaceY } from './below';
import { rampLength } from './clearance';
import { findPath, walkBack } from './pathfinding';
import { TRACK_CLASSES, TrackGraph } from './track';

describe('the law of the ramps', () => {
  it('is two tiles more than the curve at the standard rise, and six for the tube', () => {
    expect(TRACK_CLASSES.map((c) => [c, rampLength(c)])).toEqual([
      ['narrow', 3],
      ['branch', 4],
      ['main', 5],
      ['trunk', 6],
      ['maglev', 7],
      ['hyperloop', 6],
    ]);
  });

  it('keeps the same sharpness at any other rise', () => {
    for (const cls of TRACK_CLASSES) {
      expect(rampLength(cls, 0)).toBe(0);
      expect(rampLength(cls, 16)).toBe(rampLength(cls) * 2);
      for (let rise = 1; rise <= 8; rise++)
        expect(rampLength(cls, rise)).toBe(Math.ceil(rampLength(cls) * Math.sqrt(rise / 4) - 1e-9));
    }
  });
});

describe('the levels', () => {
  it('tells a row of each from the others', () => {
    for (const level of [0, -1, 1, 2])
      for (const row of [0, 7, 1023]) {
        const y = row + offsetOf(level);
        expect([levelOf(y), surfaceY(y)]).toEqual([level, row]);
        expect([isBelow(y), isAbove(y), isOff(y)]).toEqual([level < 0, level > 0, level !== 0]);
      }
    expect([offsetOf(-1), offsetOf(1), offsetOf(2)]).toEqual([BELOW, ABOVE, 2 * ABOVE]);
  });
});

describe('a stretch of every line, both ways and on both tiers', () => {
  const ways = [{ way: 'under' }, { way: 'over' }, { way: 'over', tier: 2 }] as const;

  it('is one line from end to end, out of the sight of the ground between its ramps', () => {
    for (const cls of TRACK_CLASSES)
      for (const w of ways) {
        const g = new TrackGraph(40, 12),
          s = straightStretch(3, 5, Dir.E, { cls, ...w }),
          n = s.path.length,
          off = offsetOf(w.way === 'under' ? -1 : 'tier' in w ? 2 : 1),
          end = 3 + n - 1,
          high = 3 + s.ramp!;
        g.layBore(s);
        const why = `${cls} ${w.way} ${off}`;
        expect(g.get(high, 5), why).toBeUndefined();
        expect(g.get(high, 5 + off)?.bore, why).toBe(w.way);
        const path = findPath(g, { x: 3, y: 5, in: Dir.W }, (x, y) => x === end && y === 5)!;
        expect(
          path.map((p) => p.x),
          why,
        ).toEqual(Array.from({ length: n }, (_, i) => 3 + i));
        expect(
          path.filter((p) => p.y === 5 + off),
          why,
        ).toHaveLength(3);
        expect(
          walkBack(g, end, 5, Dir.W, n - 1).map((p) => p.y),
          why,
        ).toEqual(path.slice(0, -1).map((p) => p.y));
        for (const { x, y } of g.tiles())
          for (const d of DIRS) {
            if (!g.opensTo(x, y, d)) continue;
            const m = g.next(x, y, d);
            expect(g.next(m.x, m.y, opposite(d)), `${why} ${x},${y}`).toEqual({ x, y });
          }
        // a line on the ground passes it by
        for (let y = 2; y <= 8; y++) g.place(high + 1, y, 'straight', 0, 'branch');
        expect(g.connected(high + 1, 4, Dir.S), why).toBe(true);
        expect(g.connected(high + 1, 5 + off, Dir.W), why).toBe(true);
        expect(
          g.tuples().every((t) => t[0] === high + 1),
          why,
        ).toBe(true);
        g.liftBore(s);
        expect(g.pieces.size, why).toBe(7);
      }
  });
});
