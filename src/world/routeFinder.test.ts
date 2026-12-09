import { describe, expect, it } from 'vitest';
import { findRoute, type RouteGround, type RouteWorld } from './routeFinder';
import { planLine } from './trackPlanner';
import type { TrackClass } from './track';
import { CLASS_N } from './track';

/** A map drawn in rows: `.` land, `~` water, `#` no way. */
function world(rows: string[], n = 1, curves = true): RouteWorld {
  return {
    w: rows[0].length,
    h: rows.length,
    n,
    curves,
    ground: (x, y): RouteGround => {
      const c = rows[y][x];
      return c === '.' ? 'land' : c === '~' ? 'water' : null;
    },
  };
}
const turnsOf = (p: { x: number; y: number }[]) => {
  let t = 0;
  for (let i = 1; i + 1 < p.length; i++)
    if (p[i].x - p[i - 1].x !== p[i + 1].x - p[i].x || p[i].y - p[i - 1].y !== p[i + 1].y - p[i].y)
      t++;
  return t;
};
const open = (w: number, h: number) => Array.from({ length: h }, () => '.'.repeat(w));

describe('a route with two clicks', () => {
  it('is the one tile when both clicks are on it', () => {
    expect(findRoute({ x: 2, y: 2 }, { x: 2, y: 2 }, world(open(5, 5)))).toEqual([{ x: 2, y: 2 }]);
  });
  it('runs straight where it can, both ends included', () => {
    const p = findRoute({ x: 1, y: 2 }, { x: 6, y: 2 }, world(open(8, 5)))!;
    expect(p).toHaveLength(6);
    expect(turnsOf(p)).toBe(0);
    expect(p[0]).toEqual({ x: 1, y: 2 });
    expect(p[5]).toEqual({ x: 6, y: 2 });
  });
  it('takes one curve to a tile off its axis, not a staircase', () => {
    const p = findRoute({ x: 1, y: 1 }, { x: 7, y: 6 }, world(open(10, 10)))!;
    expect(p).toHaveLength(12);
    expect(turnsOf(p)).toBe(1);
  });
  it('goes round what stands in its way', () => {
    const rows = ['.........', '....#....', '....#....', '....#....', '.........'];
    const p = findRoute({ x: 1, y: 2 }, { x: 7, y: 2 }, world(rows))!;
    expect(p.every((t) => rows[t.y][t.x] === '.')).toBe(true);
    expect(p[p.length - 1]).toEqual({ x: 7, y: 2 });
  });
  it('bridges a river it cannot go round, straight across', () => {
    const rows = ['....~~....', '....~~....', '....~~....', '....~~....'];
    const p = findRoute({ x: 1, y: 1 }, { x: 8, y: 2 }, world(rows))!;
    const wet = p.filter((t) => rows[t.y][t.x] === '~');
    expect(wet).toHaveLength(2);
    expect(wet[0].y).toBe(wet[1].y);
  });
  it('goes round a pond when that is cheaper than a bridge', () => {
    const rows = ['..........', '....~~....', '....~~....', '..........'];
    const p = findRoute({ x: 1, y: 1 }, { x: 8, y: 1 }, world(rows))!;
    expect(p.some((t) => rows[t.y][t.x] === '~')).toBe(false);
  });
  it('does not end on water, nor start on it', () => {
    const rows = ['...~~...'];
    expect(findRoute({ x: 0, y: 0 }, { x: 3, y: 0 }, world(rows))).toBeNull();
    expect(findRoute({ x: 3, y: 0 }, { x: 7, y: 0 }, world(rows))).toBeNull();
  });
  it('finds none where the goal is walled off', () => {
    const rows = ['.....', '.###.', '.#.#.', '.###.', '.....'];
    expect(findRoute({ x: 0, y: 0 }, { x: 2, y: 2 }, world(rows))).toBeNull();
  });
  it('a line with no curves reaches only along its axis', () => {
    expect(findRoute({ x: 1, y: 1 }, { x: 6, y: 1 }, world(open(8, 8), 1, false))).toHaveLength(6);
    expect(findRoute({ x: 1, y: 1 }, { x: 6, y: 4 }, world(open(8, 8), 1, false))).toBeNull();
  });
  it.each(['narrow', 'branch', 'main', 'trunk'] as TrackClass[])(
    'every route of a %s line is one the planner lays',
    (cls) => {
      const n = CLASS_N[cls];
      const rows = open(40, 40).map((r, y) =>
        y > 4 && y < 30 ? r.slice(0, 18) + (y % 7 === 0 ? '..' : '~~') + r.slice(20) : r,
      );
      rows[20] = rows[20].slice(0, 6) + '######' + rows[20].slice(12);
      const w = world(rows, n);
      for (const [a, b] of [
        [
          { x: 2, y: 2 },
          { x: 35, y: 33 },
        ],
        [
          { x: 3, y: 25 },
          { x: 30, y: 10 },
        ],
        [
          { x: 30, y: 36 },
          { x: 4, y: 8 },
        ],
        [
          { x: 10, y: 10 },
          { x: 10 + n, y: 10 + n },
        ],
      ]) {
        const p = findRoute(a, b, w);
        expect(p, `${cls} ${a.x},${a.y} to ${b.x},${b.y}`).not.toBeNull();
        const plan = planLine(p!, cls);
        expect(plan.ok, `${cls} ${JSON.stringify(plan)}`).toBe(true);
        if (!plan.ok) continue;
        // no curve on water
        for (const piece of plan.pieces)
          if (piece.kind === 'curve') expect(rows[piece.y][piece.x]).toBe('.');
      }
    },
  );
});

describe('an end the start cannot reach', () => {
  it('is answered without asking the ground beyond the start side of the wall', () => {
    // a ring of rock round the end on a big open map: the tile flood stops at the ring, so the
    // search never opens the states of the whole box
    const size = 256;
    let asked = 0;
    const w: RouteWorld = {
      w: size,
      h: size,
      n: 2,
      ground: (x, y): RouteGround => {
        asked++;
        return Math.max(Math.abs(x - 200), Math.abs(y - 200)) === 5 ? null : 'land';
      },
    };
    expect(findRoute({ x: 10, y: 10 }, { x: 200, y: 200 }, w)).toBeNull();
    // the box holds about 50,000 tiles, asked along two axes at most
    expect(asked).toBeLessThan(2 * size * size);
  });
});
