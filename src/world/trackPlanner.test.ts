import { describe, it, expect } from 'vitest';
import { opposite, DIR_DX, DIR_DY, type Dir } from '../engine/iso';
import { Rng } from '../engine/rng';
import { SEEDS, forAll } from '../testing/property';
import { TrackGraph, TRACK_CLASSES, CLASS_N, footprintOf, type TrackClass } from './track';
import { planLine, type PlanTile, type PlannedPiece } from './trackPlanner';

const W = 64;

/** Tiles from a start along a list of (dx, dy, count) legs; the start is the first tile. */
function walk(x: number, y: number, legs: [number, number, number][]): PlanTile[] {
  const out = [{ x, y }];
  for (const [dx, dy, n] of legs)
    for (let i = 0; i < n; i++) {
      x += dx;
      y += dy;
      out.push({ x, y });
    }
  return out;
}

function pieces(path: PlanTile[], cls: TrackClass): PlannedPiece[] {
  const r = planLine(path, cls);
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  return r.pieces;
}

/**
 * Lay the plan into a graph and follow the rail from the first tile: it must be unbroken, stay one
 * line and end on the path's last tile, leaving it the way the path was heading.
 */
function chainHolds(path: PlanTile[], plan: PlannedPiece[], cls: TrackClass): boolean {
  const g = new TrackGraph(W, W);
  for (const p of plan) g.place(p.x, p.y, p.kind, p.rot, p.cls);
  const head = (a: PlanTile, b: PlanTile) =>
    [0, 1, 2, 3].find((d) => a.x + DIR_DX[d] === b.x && a.y + DIR_DY[d] === b.y)!;
  let x = path[0].x;
  let y = path[0].y;
  let entry = opposite((path.length > 1 ? head(path[0], path[1]) : 0) as Dir);
  for (let guard = 0; guard < 1000; guard++) {
    const p = g.get(x, y);
    if (!p || p.cls !== cls) return false;
    const outs = g.exits(x, y, entry);
    if (outs.length !== 1) return false;
    const out = outs[0];
    const nx = x + DIR_DX[out];
    const ny = y + DIR_DY[out];
    if (!g.get(nx, ny) || !g.connected(x, y, out)) {
      const end = path[path.length - 1];
      if (x !== end.x || y !== end.y) return false;
      return path.length < 2 || out === head(path[path.length - 2], end);
    }
    x = nx;
    y = ny;
    entry = opposite(out);
  }
  return false;
}

describe('planLine', () => {
  it('turns a straight run of L tiles into L straights', () => {
    for (const cls of TRACK_CLASSES)
      for (const L of [1, 2, 5, 9]) {
        const east = pieces(walk(3, 4, [[1, 0, L - 1]]), cls);
        expect(east).toHaveLength(L);
        expect(east.every((p) => p.kind === 'straight' && p.cls === cls)).toBe(true);
        if (L > 1) expect(east.every((p) => p.rot === 1)).toBe(true);
        const south = pieces(walk(3, 4, [[0, 1, L - 1]]), cls);
        expect(south.every((p) => p.kind === 'straight' && p.rot === 0)).toBe(true);
      }
  });

  it('makes a 90 degree turn one curve of the class footprint', () => {
    for (const cls of TRACK_CLASSES) {
      const n = CLASS_N[cls];
      if (cls === 'hyperloop') continue;
      // six tiles south, then six east, and the mirror images
      for (const [a, b] of [
        [
          [0, 1],
          [1, 0],
        ],
        [
          [0, 1],
          [-1, 0],
        ],
        [
          [0, -1],
          [1, 0],
        ],
        [
          [0, -1],
          [-1, 0],
        ],
        [
          [1, 0],
          [0, 1],
        ],
        [
          [-1, 0],
          [0, -1],
        ],
      ] as [number, number][][]) {
        const path = walk(20, 20, [
          [a[0], a[1], 6],
          [b[0], b[1], 6],
        ]);
        const plan = pieces(path, cls);
        const curves = plan.filter((p) => p.kind === 'curve');
        expect(curves).toHaveLength(1);
        expect(footprintOf(curves[0].x, curves[0].y, 'curve', curves[0].rot, cls)).toHaveLength(
          n * n,
        );
        // the curve takes n tiles of the path (n - 1 either side of the corner, plus the corner)
        // for n = 2, three tiles on the path and a reserved fourth
        const onPath = path.filter((t) =>
          footprintOf(curves[0].x, curves[0].y, 'curve', curves[0].rot, cls).some(
            (f) => f.x === t.x && f.y === t.y,
          ),
        );
        expect(onPath).toHaveLength(2 * n - 1);
        expect(plan.length).toBe(path.length - (2 * n - 1) + 1);
        expect(chainHolds(path, plan, cls)).toBe(true);
      }
    }
  });

  it('shares an exit between consecutive pieces on a long mixed path', () => {
    const path = walk(10, 10, [
      [1, 0, 5],
      [0, 1, 6],
      [-1, 0, 7],
      [0, 1, 5],
      [1, 0, 8],
    ]);
    for (const cls of TRACK_CLASSES) {
      if (cls === 'hyperloop' || CLASS_N[cls] > 3) continue;
      expect(chainHolds(path, pieces(path, cls), cls)).toBe(true);
    }
  });

  it('refuses a turn too tight for the class', () => {
    // a staircase turning every tile
    const stairs = walk(5, 5, [
      [1, 0, 1],
      [0, 1, 1],
      [1, 0, 1],
      [0, 1, 1],
    ]);
    const r = planLine(stairs, 'branch');
    expect(r).toMatchObject({ ok: false, reason: 'tooTight' });
    // a turn with one tile of run before it: enough for 2x2, too little for 3x3
    const shortRun = walk(5, 5, [
      [1, 0, 1],
      [0, 1, 4],
    ]);
    expect(planLine(shortRun, 'branch').ok).toBe(true);
    expect(planLine(shortRun, 'main')).toMatchObject({ ok: false, reason: 'tooTight' });
    // the same turns are fine for a 1x1 curve
    expect(planLine(stairs, 'narrow').ok).toBe(true);
    // a line without curves refuses any turn
    expect(planLine(stairs, 'hyperloop')).toMatchObject({ ok: false, reason: 'noCurves' });
  });

  it('refuses bad paths with a code', () => {
    expect(planLine([], 'branch')).toMatchObject({ ok: false, reason: 'empty' });
    expect(
      planLine(
        [
          { x: 0, y: 0 },
          { x: 2, y: 0 },
        ],
        'branch',
      ),
    ).toMatchObject({
      reason: 'notAdjacent',
    });
    expect(
      planLine(
        [
          { x: 0, y: 0 },
          { x: 1, y: 1 },
        ],
        'branch',
      ),
    ).toMatchObject({
      reason: 'notAdjacent',
    });
    expect(
      planLine(
        [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 0, y: 0 },
        ],
        'branch',
      ),
    ).toMatchObject({ reason: 'revisit' });
  });

  it('is deterministic', () => {
    const path = walk(8, 8, [
      [1, 0, 4],
      [0, 1, 4],
      [1, 0, 4],
    ]);
    for (const cls of TRACK_CLASSES) {
      const a = JSON.stringify(planLine(path, cls));
      expect(
        JSON.stringify(
          planLine(
            path.map((t) => ({ ...t })),
            cls,
          ),
        ),
      ).toBe(a);
    }
  });

  it('plans L-shaped and staircase paths into a connected chain or refuses, never a broken chain', () => {
    const gen = (rng: Rng) => {
      const cls = TRACK_CLASSES[rng.int(0, TRACK_CLASSES.length - 1)];
      const legs: [number, number, number][] = [];
      const staircase = rng.chance(0.5);
      let horizontal = rng.chance(0.5);
      const sx = rng.chance(0.5) ? 1 : -1;
      const sy = rng.chance(0.5) ? 1 : -1;
      const count = staircase ? rng.int(2, 6) : 2;
      for (let i = 0; i < count; i++) {
        const len = staircase ? rng.int(1, 4) : rng.int(1, 9);
        legs.push(horizontal ? [sx, 0, len] : [0, sy, len]);
        horizontal = !horizontal;
      }
      return { cls, path: walk(32, 32, legs) };
    };
    let planned = 0;
    let refused = 0;
    forAll(gen, ({ cls, path }) => {
      const r = planLine(path, cls);
      if (!r.ok) {
        refused++;
        expect(['tooTight', 'noCurves']).toContain(r.reason);
        return;
      }
      planned++;
      expect(chainHolds(path, r.pieces, cls)).toBe(true);
    });
    expect(planned).toBeGreaterThan(0);
    expect(refused).toBeGreaterThan(0);
    expect(SEEDS.length).toBe(planned + refused);
  });
});
