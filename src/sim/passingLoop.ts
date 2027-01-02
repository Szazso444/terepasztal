/**
 * A passing loop laid in one step: two switches on a straight stretch of a line and a siding beside
 * it. A Narrow Gauge switch is one tile and the siding meets it by a curve; a Branch Line switch is a
 * 2 × 2 block whose lane runs on beside the line. On an electrified line the siding is wired like
 * the line. `planPassingLoop` finds where a loop fits, and what it costs; `layPassingLoop` lays it
 * through the builder's own `placeLine`, so it is judged, paid and undone like a dragged run. The
 * wider lines are not planned.
 */
import type { Cost } from '../data/content';
import {
  CLASS_N,
  footprintOf,
  pieceLinks,
  rotationCount,
  type TrackClass,
  type TrackKind,
} from '../world/track';
import { unitDef } from '../world/trackGeom';
import { DIRS, DIR_DX, DIR_DY, Dir, opposite } from '../engine/iso';
import type { Builder, LinePiece } from './build';
import type { Fleet } from './fleet';
import { ringsFrom } from './passingPlace';

/** What a plan reads of a game. */
export interface LoopBuildDeps {
  builder: Pick<
    Builder,
    | 'track'
    | 'stations'
    | 'platformTiles'
    | 'checkLine'
    | 'placeLine'
    | 'catenary'
    | 'buildingAt'
    | 'decorAt'
  >;
  fleet: Pick<Fleet, 'trains' | 'reachableTiles' | 'occupied'>;
}

export type LoopReason =
  /** there is no line to lay it on */
  | 'noLine'
  /** the line is of a class a loop is not planned for */
  | 'wideTrack'
  /** no stretch of plain straight is long enough for the trains */
  | 'noStraight'
  /** there are stretches, but neither side of any is free */
  | 'noRoom';

export interface LoopPlan {
  pieces: LinePiece[];
  cost: Cost;
  /** the switch nearer the depot */
  at: { x: number; y: number };
  /** tiles of siding between the switches' curves */
  room: number;
}

/** The fewest straights of a siding, between its two curves. */
export const LOOP_MIN_ROOM = 5;

/** Straights a siding needs for trains up to `length` tiles long. */
export function loopRoom(length: number): number {
  return Math.max(LOOP_MIN_ROOM, Math.ceil(length) + 1);
}

interface Tile {
  x: number;
  y: number;
}

const WANTED: readonly TrackClass[] = ['narrow', 'branch'];
/** Tiles of run the switches take beyond the siding's straights, by block size. */
const ENDS: Record<number, number> = { 1: 2, 2: 4 };

function rotFor(kind: TrackKind, links: [Dir, Dir][]): number {
  for (let rot = 0; rot < rotationCount(kind); rot++) {
    const has = pieceLinks(kind, rot);
    if (links.every(([a, b]) => has.some((l) => l.includes(a) && l.includes(b)))) return rot;
  }
  return -1;
}

/**
 * The turn of a two-lane switch whose line runs along `axis` (East or South) with its lane to
 * `side`, its points at the low end of the axis or at the high one.
 */
function wideRot(axis: Dir, side: Dir, low: boolean): number {
  const along = axis === Dir.E ? 'x' : 'y';
  const across = axis === Dir.E ? 'y' : 'x';
  // the line's lane in the block: the one away from the side the siding is on
  const lane = DIR_DX[side] + DIR_DY[side] > 0 ? 0 : 1;
  const near = (v: number, to: number) => Math.abs(v - to) < 0.05;
  for (let rot = 0; rot < rotationCount('switch'); rot++) {
    const [main, out] = unitDef('switch', 2, rot, 'parallel').routes;
    if (!main.pts.every((p) => near(p[across], lane))) continue;
    // the points are where the two routes part
    const ends = (pts: typeof main.pts) => [pts[0], pts[pts.length - 1]];
    const toe = ends(out.pts).find((p) => near(p[across], lane));
    const far = ends(out.pts).find((p) => near(p[across], 1 - lane));
    if (toe && far && toe[along] < far[along] === low) return rot;
  }
  return -1;
}

/**
 * The pieces of a loop beside `run`, a straight stretch in the order it is travelled from the
 * depot, or null when a turn is missing.
 */
function loopPieces(run: Tile[], fwd: Dir, side: Dir, cls: TrackClass): LinePiece[] | null {
  const item = (kind: TrackKind) => ({ kind, cls, cls2: cls });
  const back = opposite(fwd);
  const beside = (t: Tile) => ({ x: t.x + DIR_DX[side], y: t.y + DIR_DY[side] });
  const piece = (t: Tile, kind: TrackKind, rot: number, replaces?: boolean): LinePiece => ({
    kind: 'track',
    x: t.x,
    y: t.y,
    item: item(kind),
    rot,
    ...(replaces ? { replaces } : {}),
  });
  const n = run.length;
  const out: LinePiece[] = [];
  if (CLASS_N[cls] === 1) {
    const straight = (t: Tile) => piece(t, 'straight', rotFor('straight', [[back, fwd]]));
    out.push(
      piece(
        run[0],
        'switch',
        rotFor('switch', [
          [back, fwd],
          [back, side],
        ]),
        true,
      ),
      piece(
        run[n - 1],
        'switch',
        rotFor('switch', [
          [fwd, back],
          [fwd, side],
        ]),
        true,
      ),
      ...run.map((t, i) =>
        i === 0
          ? piece(beside(t), 'curve', rotFor('curve', [[opposite(side), fwd]]))
          : i === n - 1
            ? piece(beside(t), 'curve', rotFor('curve', [[back, opposite(side)]]))
            : straight(beside(t)),
      ),
    );
  } else {
    // the run in the direction of the map's axis: each block's anchor is its lowest tile
    const up = fwd === Dir.E || fwd === Dir.S;
    const axis = up ? fwd : back;
    const row = up ? run : [...run].reverse();
    const corner = (t: Tile) => ({
      x: t.x + Math.min(0, DIR_DX[side]),
      y: t.y + Math.min(0, DIR_DY[side]),
    });
    out.push(
      piece(corner(row[0]), 'switch', wideRot(axis, side, true), true),
      piece(corner(row[n - 2]), 'switch', wideRot(axis, side, false), true),
      ...row
        .slice(2, n - 2)
        .map((t) => piece(beside(t), 'straight', rotFor('straight', [[back, fwd]]))),
    );
  }
  return out.every((p) => p.kind === 'track' && p.rot >= 0) ? out : null;
}

/**
 * Wire a loop's new tiles: each takes the kind of the line's tile beside it, so the siding is wired
 * where the line is. The line's own tiles keep theirs (`LinePiece.replaces`).
 */
function withSupply(
  builder: LoopBuildDeps['builder'],
  pieces: LinePiece[],
  run: Tile[],
  side: Dir,
): LinePiece[] {
  const main = new Set(run.map((t) => `${t.x},${t.y}`));
  return pieces.map((p) => {
    if (p.kind !== 'track') return p;
    const wires = footprintOf(p.x, p.y, p.item.kind, p.rot, p.item.cls).flatMap((t) => {
      if (main.has(`${t.x},${t.y}`)) return [];
      const supply = builder.catenary?.supplyAt(t.x - DIR_DX[side], t.y - DIR_DY[side]);
      return supply ? [{ ...t, supply }] : [];
    });
    return wires.length ? { ...p, wires } : p;
  });
}

/** Steps from the gate along the rails to each tile of the line, by tile key. */
function distances(deps: LoopBuildDeps, gate: Tile): Map<number, number> {
  const track = deps.builder.track;
  const start = gate.y * track.w + gate.x;
  const out = new Map([[start, 0]]);
  const queue = [start];
  for (let i = 0; i < queue.length; i++) {
    const k = queue[i];
    const x = k % track.w;
    const y = Math.floor(k / track.w);
    for (const d of DIRS) {
      if (!track.connected(x, y, d)) continue;
      const to = track.next(x, y, d),
        n = track.key(to.x, to.y);
      if (out.has(n)) continue;
      out.set(n, out.get(k)! + 1);
      queue.push(n);
    }
  }
  return out;
}

/**
 * Where a loop with `room` straights of siding goes on the line that leaves `gate`: every run of
 * plain straights is tried, on both sides, the one farthest from the line's ends and its other
 * loops first. A run never takes in a platform, the gate or a tile a train stands on.
 */
export function planPassingLoop(
  deps: LoopBuildDeps,
  line: { gate: Tile } | null | undefined,
  room = LOOP_MIN_ROOM,
): LoopPlan | { reason: LoopReason } {
  const { builder, fleet } = deps;
  const track = builder.track;
  if (!line) return { reason: 'noLine' };
  const dist = distances(deps, line.gate);
  // a stretch that is a loop's already is no place for another
  const ringed = ringsFrom(track, line.gate).tiles;
  const platforms = new Set(
    builder.stations.flatMap((s) => builder.platformTiles(s).map((t) => t.y * track.w + t.x)),
  );
  let cls: TrackClass | null = null;
  /** the plain straight on a tile running along `axis`, of the line's class */
  const plain = (x: number, y: number, axis: Dir) => {
    const k = y * track.w + x;
    const p = track.get(x, y);
    return (
      !!p &&
      p.kind === 'straight' &&
      WANTED.includes(p.cls) &&
      (p.cls2 ?? p.cls) === p.cls &&
      (!cls || p.cls === cls) &&
      p.links.some((l) => l.includes(axis) && l.includes(opposite(axis))) &&
      dist.has(k) &&
      dist.get(k)! > 0 &&
      !platforms.has(k) &&
      !ringed.has(k) &&
      !builder.decorAt(x, y) &&
      !builder.buildingAt(x, y) &&
      !fleet.occupied(x, y, -1)
    );
  };
  if (![...dist.keys()].some((k) => WANTED.includes(track.pieces.get(k)?.cls as TrackClass)))
    return { reason: 'wideTrack' };

  const length = Math.max(...dist.values());
  const windows: { run: Tile[]; fwd: Dir; off: number }[] = [];
  for (const [k, d0] of dist) {
    const x = k % track.w;
    const y = Math.floor(k / track.w);
    for (const axis of [Dir.E, Dir.S]) {
      cls = null;
      if (!plain(x, y, axis)) continue;
      cls = track.get(x, y)!.cls;
      const n = room + ENDS[CLASS_N[cls]];
      const run: Tile[] = [{ x, y }];
      while (run.length < n) {
        const t = run[run.length - 1];
        const next = { x: t.x + DIR_DX[axis], y: t.y + DIR_DY[axis] };
        if (!plain(next.x, next.y, axis)) break;
        run.push(next);
      }
      if (run.length < n) continue;
      const last = run[n - 1];
      const d1 = dist.get(last.y * track.w + last.x)!;
      // the switch nearer the depot first
      const fwd = d1 >= d0 ? axis : opposite(axis);
      if (d1 < d0) run.reverse();
      // as far as it can be from the line's ends and from the loops there are
      const mid = (d0 + d1) / 2;
      const off = Math.min(
        mid,
        length - mid,
        ...[...ringed].map((r) => Math.abs(dist.get(r)! - mid)),
      );
      windows.push({ run, fwd, off });
    }
  }
  cls = null;
  if (!windows.length) return { reason: 'noStraight' };
  windows.sort((a, b) => b.off - a.off);

  for (const { run, fwd } of windows) {
    const lineCls = track.get(run[0].x, run[0].y)!.cls;
    for (const side of DIRS) {
      if (side === fwd || side === opposite(fwd)) continue;
      if (run.some((t) => track.has(t.x + DIR_DX[side], t.y + DIR_DY[side]))) continue;
      const bare = loopPieces(run, fwd, side, lineCls);
      if (!bare) continue;
      const pieces = withSupply(builder, bare, run, side);
      const check = builder.checkLine(pieces);
      // a refused piece is ground that will not do; an unpaid total is still a place
      if (check.at !== undefined) continue;
      return { pieces, cost: check.cost, at: run[0], room };
    }
  }
  return { reason: 'noRoom' };
}

/**
 * The loop for trains up to `longest` tiles on the line: a roomy siding, and where no stretch of a
 * line without one takes it, the longest siding that does and that the trains still fit.
 */
export function fittingLoop(
  deps: LoopBuildDeps,
  line: { gate: Tile } | null | undefined,
  longest: number,
): LoopPlan | { reason: LoopReason } {
  let plan = planPassingLoop(deps, line, loopRoom(longest));
  // only a line with no loop yet takes a tight one: a further loop is worth waiting for room for
  if (line && ringsFrom(deps.builder.track, line.gate).count > 0) return plan;
  for (let room = loopRoom(longest) - 1; 'reason' in plan && room >= Math.ceil(longest); room--)
    plan = planPassingLoop(deps, line, room);
  return plan;
}

/** Lay a planned loop and pay for it; false, changing nothing, when it cannot be paid. */
export function layPassingLoop(deps: LoopBuildDeps, plan: LoopPlan): boolean {
  return deps.builder.placeLine(plan.pieces);
}
