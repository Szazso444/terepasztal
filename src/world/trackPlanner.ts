/**
 * Track planner: the ordered tiles a drag passes through become a line of anchor pieces, straights
 * and the chosen line's curves. Pure; it neither reads nor writes a TrackGraph.
 *
 * How path tiles map onto a curve. A curve of a line with n > 1 is a unit anchored at the top-left
 * tile of an n x n block (`unitDef`). Rotation 0 enters the block's top-left tile from the north
 * heading south and leaves its bottom-right tile heading east, so the L that the drag makes (n - 1
 * tiles down the left column, the corner, n - 1 tiles along the bottom row) lies on the block's
 * edge, while the arc itself cuts through the tiles inside it (for n = 2 the fourth tile carries no
 * rail but is reserved). A turn at path tile c therefore takes the n - 1 tiles before it, itself and
 * the n - 1 after it (2n - 1 path tiles); the anchor is the first of those minus the offset of the
 * route's entry member. A curve of n = 1 is the corner tile alone. Rotation 0 is a left turn
 * (heading in, then in - 1); rotations 1-3 are that turned a quarter each. A right turn is the same
 * curve driven the other way, so for travel heading `in` then `out`: a left turn uses
 * rot = in + 2, a right turn uses rot = out and walks the route backwards. Every other tile is a
 * straight: rot 0 for a north-south run, rot 1 for east-west. A turn without n - 1 tiles of straight
 * run on either side, or blocks that overlap each other or a path tile, are refused as too tight.
 * Curves carry no `form`; it only applies to switches.
 */
import { Dir, DIR_DX, DIR_DY } from '../engine/iso';
import { CLASS_N, LINES, footprintOf, type TrackClass, type TrackKind } from './track';
import { unitDef } from './trackGeom';

export interface PlanTile {
  x: number;
  y: number;
}

/** One anchor piece in the shape `TrackGraph.place(x, y, kind, rot, cls)` takes. */
export interface PlannedPiece {
  x: number;
  y: number;
  kind: Extract<TrackKind, 'straight' | 'curve'>;
  rot: number;
  cls: TrackClass;
}

/**
 * Why a path cannot be planned:
 * - `empty` no tiles;
 * - `notAdjacent` two consecutive tiles are not edge neighbours (or not whole tiles);
 * - `revisit` the path passes a tile twice, a U-turn included;
 * - `noCurves` the line has no curves (Hyperloop) and the path turns;
 * - `tooTight` a turn lacks the run its curve needs, or curve blocks collide.
 */
export type PlanRefusal = 'empty' | 'notAdjacent' | 'revisit' | 'noCurves' | 'tooTight';

export type LinePlan =
  | { ok: true; pieces: PlannedPiece[] }
  | { ok: false; reason: PlanRefusal; /** index in the path where it went wrong */ at: number };

const key = (x: number, y: number) => `${x},${y}`;

/** Heading of the step from a to b, or -1 when they are not edge neighbours. */
function heading(a: PlanTile, b: PlanTile): number {
  for (let d = 0; d < 4; d++) if (a.x + DIR_DX[d] === b.x && a.y + DIR_DY[d] === b.y) return d;
  return -1;
}

export function planLine(path: readonly PlanTile[], cls: TrackClass): LinePlan {
  const fail = (reason: PlanRefusal, at: number): LinePlan => ({ ok: false, reason, at });
  if (path.length === 0) return fail('empty', 0);
  const seen = new Set<string>();
  for (let i = 0; i < path.length; i++) {
    const t = path[i];
    if (!Number.isInteger(t.x) || !Number.isInteger(t.y)) return fail('notAdjacent', i);
    if (i > 0 && heading(path[i - 1], t) < 0) return fail('notAdjacent', i);
    const k = key(t.x, t.y);
    if (seen.has(k)) return fail('revisit', i);
    seen.add(k);
  }
  // heads[i] is the heading of the step from tile i to tile i + 1
  const heads: number[] = [];
  for (let i = 0; i + 1 < path.length; i++) heads.push(heading(path[i], path[i + 1]));

  const n = CLASS_N[cls];
  const pieces: PlannedPiece[] = [];
  /** Per path tile: the piece covering it, or -1 while still open. */
  const cover = new Array<number>(path.length).fill(-1);
  const tilesOf: PlanTile[][] = [];
  const add = (p: PlannedPiece, fp: PlanTile[]) => {
    pieces.push(p);
    tilesOf.push(fp);
  };

  for (let c = 1; c + 1 < path.length; c++) {
    const hin = heads[c - 1];
    const hout = heads[c];
    if (hin === hout) continue;
    if (!LINES[cls].curves) return fail('noCurves', c);
    const left = (hin + 3) % 4 === hout;
    const rot = left ? (hin + 2) % 4 : hout;
    const def = unitDef('curve', n, rot);
    const seq = left ? def.routes[0].members : [...def.routes[0].members].reverse();
    // the block's corner is the path's corner: n - 1 tiles run in, n - 1 run out
    const i0 = c - (n - 1);
    const i1 = c + (n - 1);
    if (i0 < 0 || i1 >= path.length) return fail('tooTight', c);
    const first = def.members[seq[0]];
    const last = def.members[seq[seq.length - 1]];
    const ax = path[i0].x - first.dx;
    const ay = path[i0].y - first.dy;
    if (path[i1].x !== ax + last.dx || path[i1].y !== ay + last.dy) return fail('tooTight', c);
    // the run into and out of the corner must be straight, or the block would not fit the path
    for (let i = i0; i < i1; i++) if (heads[i] !== (i < c ? hin : hout)) return fail('tooTight', c);
    if (cover.slice(i0, i1 + 1).some((v) => v >= 0)) return fail('tooTight', c);
    cover.fill(pieces.length, i0, i1 + 1);
    add({ x: ax, y: ay, kind: 'curve', rot, cls }, footprintOf(ax, ay, 'curve', rot, cls));
  }

  for (let i = 0; i < path.length; i++) {
    if (cover[i] >= 0) continue;
    // the heading of a lone tile is its step in, or its step out at the start
    const h = i < heads.length ? heads[i] : i > 0 ? heads[i - 1] : Dir.N;
    add({ x: path[i].x, y: path[i].y, kind: 'straight', rot: h % 2, cls }, [path[i]]);
    cover[i] = pieces.length - 1;
  }

  // blocks (the reserved tile of a curve included) may not overlap one another
  const owner = new Map<string, number>();
  for (let p = 0; p < tilesOf.length; p++)
    for (const t of tilesOf[p]) {
      const k = key(t.x, t.y);
      if (owner.has(k) && owner.get(k) !== p) return fail('tooTight', cover.indexOf(p));
      owner.set(k, p);
    }

  // keep the pieces in path order
  const order = pieces.map((_, p) => p).sort((a, b) => cover.indexOf(a) - cover.indexOf(b));
  return { ok: true, pieces: order.map((p) => pieces[p]) };
}
