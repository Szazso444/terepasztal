import { describe, it, expect } from 'vitest';
import { Dir, DIR_DX, DIR_DY, opposite, rotateDir } from '../engine/iso';
import { findPath } from './pathfinding';
import {
  CLASS_N,
  SWITCH3_ITEMS,
  TrackGraph,
  footprintOf,
  isSwitch,
  isUnitKind,
  makePiece,
  pieceLinks,
  rotationCount,
  type TrackClass,
} from './track';
import { unitDef } from './trackGeom';

// The three-way switch: straight on (route 0), a turn east (route 1) and a turn west (route 2) at
// rotation 0, on a 2n-1 by n block (a single tile for narrow gauge).

const CLASSES = SWITCH3_ITEMS.map((i) => i.cls);
const ROTS = [0, 1, 2, 3];
const AX = 8;
const AY = 8;

/** The edge a rotation enters through, and the three it can leave by. */
const entryOf = (rot: number) => rotateDir(Dir.N, rot);
const exitsOf = (rot: number): Dir[] => [
  rotateDir(Dir.S, rot),
  rotateDir(Dir.E, rot),
  rotateDir(Dir.W, rot),
];

/** The tile beyond each route's last member, and the edge it is left by. */
function laneExit(cls: TrackClass, rot: number, route: number) {
  const def = unitDef('switch3', CLASS_N[cls], rot);
  const seq = def.routes[route].members;
  const last = def.members[seq[seq.length - 1]];
  const out = last.links.find((l) => l.route === route)!.out;
  return { x: AX + last.dx + DIR_DX[out], y: AY + last.dy + DIR_DY[out], out };
}

/** The switch with a straight of its own line laid beyond each of its three exits. */
function layout(cls: TrackClass, rot: number) {
  const g = new TrackGraph(20, 20);
  g.place(AX, AY, 'switch3', rot, cls);
  const beyond = [0, 1, 2].map((r) => {
    const e = laneExit(cls, rot, r);
    g.place(e.x, e.y, 'straight', e.out % 2, cls);
    return e;
  });
  // and one before the entry
  const def = unitDef('switch3', CLASS_N[cls], rot);
  const first = def.members[def.routes[0].members[0]];
  const inEdge = entryOf(rot);
  const before = { x: AX + first.dx + DIR_DX[inEdge], y: AY + first.dy + DIR_DY[inEdge] };
  g.place(before.x, before.y, 'straight', inEdge % 2, cls);
  return { g, beyond, before, inEdge, first };
}

describe('three-way switch', () => {
  it('is offered for every line with curves, four rotations, links straight and both turns', () => {
    expect(CLASSES.length).toBeGreaterThan(0);
    expect(rotationCount('switch3')).toBe(4);
    for (const rot of ROTS) {
      const links = pieceLinks('switch3', rot);
      expect(links.length).toBe(3);
      expect(links.every(([a]) => a === entryOf(rot))).toBe(true);
      expect(links.map(([, b]) => b).sort()).toEqual([...exitsOf(rot)].sort());
    }
  });

  for (const cls of CLASSES) {
    const n = CLASS_N[cls];
    describe(cls, () => {
      it('spans one tile for narrow gauge and 2n-1 by n otherwise, turned with the rotation', () => {
        for (const rot of ROTS) {
          const fp = footprintOf(AX, AY, 'switch3', rot, cls);
          expect(isUnitKind('switch3', cls)).toBe(n > 1);
          if (n === 1) {
            expect(fp).toEqual([{ x: AX, y: AY }]);
            continue;
          }
          const sideways = rot % 2 === 1;
          const w = sideways ? n : 2 * n - 1;
          const h = sideways ? 2 * n - 1 : n;
          expect(fp.length).toBe(w * h);
          const def = unitDef('switch3', n, rot);
          expect([def.w, def.h]).toEqual([w, h]);
          expect(Math.max(...fp.map((t) => t.x)) - Math.min(...fp.map((t) => t.x))).toBe(w - 1);
          expect(Math.max(...fp.map((t) => t.y)) - Math.min(...fp.map((t) => t.y))).toBe(h - 1);
          expect(fp.map((t) => t.y * 100 + t.x)).toEqual(
            def.members.map((m) => (AY + m.dy) * 100 + AX + m.dx),
          );
        }
      });

      it('leaves the two corners on the entry side empty, in every rotation', () => {
        if (n === 1) return;
        for (const rot of ROTS) {
          const def = unitDef('switch3', n, rot);
          const e = entryOf(rot);
          const side = (m: { dx: number; dy: number }) =>
            e === Dir.N
              ? m.dy === 0
              : e === Dir.S
                ? m.dy === def.h - 1
                : e === Dir.E
                  ? m.dx === def.w - 1
                  : m.dx === 0;
          const corner = (m: { dx: number; dy: number }) =>
            (m.dx === 0 || m.dx === def.w - 1) && (m.dy === 0 || m.dy === def.h - 1);
          const emptyCorners = def.members.filter((m) => corner(m) && !m.links.length);
          expect(emptyCorners.length).toBe(2);
          expect(emptyCorners.every(side)).toBe(true);
          // every other corner carries rail: the turns end in the far corners
          expect(def.members.filter((m) => corner(m) && m.links.length).length).toBe(2);
        }
      });

      it('has a straight and two diverging routes, and exits where its links say', () => {
        for (const rot of ROTS) {
          const def = unitDef('switch3', n, rot);
          expect(def.routes.map((r) => r.diverging)).toEqual([false, true, true]);
          const outs = [0, 1, 2].map((r) => laneExit(cls, rot, r).out);
          expect(outs).toEqual(exitsOf(rot));
          // the two turns mirror each other and are as long as one another
          expect(def.routes[1].length).toBeCloseTo(def.routes[2].length, 9);
          expect(def.routes[0].length).toBeCloseTo(n === 1 ? 1 : n, 6);
        }
      });

      it('lists every exit from the throat and joins the track beyond each', () => {
        for (const rot of ROTS) {
          const { g, beyond, inEdge, first } = layout(cls, rot);
          expect([...g.exits(AX + first.dx, AY + first.dy, inEdge)].sort()).toEqual(
            n === 1 ? [...exitsOf(rot)].sort() : [exitsOf(rot)[0]],
          );
          for (const e of beyond)
            expect(g.connected(e.x - DIR_DX[e.out], e.y - DIR_DY[e.out], e.out)).toBe(true);
          expect(isSwitch(makePiece('switch3', rot, cls))).toBe(true);
        }
      });

      it('has a path through each route, ending on the track beyond it', () => {
        for (const rot of ROTS) {
          const { g, beyond, inEdge, first } = layout(cls, rot);
          beyond.forEach((e, route) => {
            const start = { x: AX + first.dx, y: AY + first.dy, in: inEdge };
            const path = findPath(g, start, (x, y) => x === e.x && y === e.y);
            expect(path, `${cls} rot ${rot} route ${route}`).not.toBeNull();
            const last = path![path!.length - 1];
            expect(last.x === e.x && last.y === e.y && last.in === opposite(e.out)).toBe(true);
            g.resolveRoutes(path!);
            if (n > 1) {
              const routes = path!.filter((s) => g.get(s.x, s.y)?.unit).map((s) => s.route);
              expect(new Set(routes)).toEqual(new Set([route]));
            }
            // a turn leaves through a curve link inside the block, which is what pathfinding charges
            const inside = path!.filter((s) => g.get(s.x, s.y)?.kind === 'switch3');
            const turns = inside.some((s) => (s.in + 2) % 4 !== s.out);
            expect(turns).toBe(route !== 0);
          });
        }
      });
    });
  }
});
