import { describe, expect, it } from 'vitest';
import { Dir, DIR_DX, DIR_DY, DIRS, opposite } from '../engine/iso';
import { straightStretch } from '../testing/bores';
import { ABOVE, BELOW, isAbove, isBelow, isOff, levelOf, offsetOf, surfaceY } from './below';
import { RAMP_BEYOND_CURVE, rampLength } from './clearance';
import { findPath, walkBack } from './pathfinding';
import { emptyMap } from './mapgen';
import { bridgeLevel } from './railProfile';
import { Terrain } from './tiles';
import { CLASS_N, TRACK_CLASSES, TrackGraph } from './track';

describe('the law of the ramps', () => {
  it('is RAMP_BEYOND_CURVE tiles more than the curve at the standard rise, six for the tube', () => {
    for (const cls of TRACK_CLASSES)
      expect(rampLength(cls), cls).toBe(cls === 'hyperloop' ? 6 : CLASS_N[cls] + RAMP_BEYOND_CURVE);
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

describe('the bed of a bridge', () => {
  it('runs from the feet to the deck down each ramp, and lies on the deck between', () => {
    const map = emptyMap(1, 64, 64, Terrain.Grass);
    for (const cls of TRACK_CLASSES)
      for (const d of DIRS) {
        const b = straightStretch(30, 30, d, { cls }),
          n = b.path.length;
        const at = (i: number) => bridgeLevel(map, b, 30 + DIR_DX[d] * i, 30 + DIR_DY[d] * i);
        // the outer edges of the two end tiles are the feet
        expect(at(-0.5)).toBeCloseTo(0);
        expect(at(n - 0.5)).toBeCloseTo(0);
        expect(at((n - 1) / 2)).toBeCloseTo(4);
        for (let i = 0; i < n / 2 - 1; i += 0.5) {
          expect(at(i)).toBeGreaterThanOrEqual(at(i - 0.5));
          expect(at(n - 1 - i)).toBeCloseTo(at(i));
        }
      }
  });
});
