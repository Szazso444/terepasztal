/**
 * Route finder: the cheapest line of edge-neighbour tiles from one tile to another that
 * `planLine` can turn into straights and the line's curves (the author, 2026-12-08: a route with
 * two clicks, and a bridge by itself where it meets water). Pure: the ground is asked through a
 * callback and nothing is read from or written to a TrackGraph.
 *
 * The search is A* over (tile, heading, straight run since the last turn, land run since the last
 * water). The two runs carry `planLine`'s rules for a line whose curve is a block of n x n tiles:
 * a turn needs n - 1 tiles of straight before and after it, two turns' blocks never share a tile,
 * and a curve lies on land only, so a bridge is straight and a turn keeps n - 1 tiles from the
 * water on both sides. A step costs 1 on land and `WATER_COST` on water (a platform is dear, so
 * the route goes round a pond and over a river), a turn `TURN_COST` more, so of two routes of one
 * length the one with fewer curves wins.
 */
import { DIR_DX, DIR_DY } from '../engine/iso';
import type { PlanTile } from './trackPlanner';

/** What a tile is to a route heading along `axis`: plain ground, water to bridge, or no way. */
export type RouteGround = 'land' | 'water' | 'tunnel' | null;

export const WATER_COST = 10;
/** A tile dug through a hill: dearer than a bridge tile is not, cheaper than a long way round. */
export const TUNNEL_COST = 8;
export const TURN_COST = 4;
/** How far past the box around the two ends the search may wander, in tiles. */
export const ROUTE_MARGIN = 16;
/** States the search opens before it gives up. */
export const ROUTE_MAX_NODES = 60000;

export interface RouteWorld {
  /** the map's size: the search never leaves it */
  w: number;
  h: number;
  /** the size of the line's curve block (`CLASS_N`) */
  n: number;
  /** false for a line with no curves (`LINES[cls].curves`): its route is one straight */
  curves?: boolean;
  /** axis 0 runs north to south, 1 east to west (a straight's rotation) */
  ground(x: number, y: number, axis: 0 | 1): RouteGround;
  /** tiles a curve may not turn on, on top of the rules above */
  noTurn?(x: number, y: number): boolean;
  /** headings the route may set off along from its first tile (a line's open end); all when absent */
  leave?(d: number): boolean;
  /** headings the route may reach its last tile along; all when absent */
  arrive?(d: number): boolean;
}

/** A min-heap of states by their estimated total. */
class Heap {
  private readonly at: number[] = [];
  private readonly f: number[] = [];
  get size() {
    return this.at.length;
  }
  push(state: number, f: number) {
    let i = this.at.length;
    this.at.push(state);
    this.f.push(f);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.f[p] <= f) break;
      this.at[i] = this.at[p];
      this.f[i] = this.f[p];
      i = p;
    }
    this.at[i] = state;
    this.f[i] = f;
  }
  pop(): number {
    const top = this.at[0];
    const state = this.at.pop()!,
      f = this.f.pop()!;
    const len = this.at.length;
    if (len > 0) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= len) break;
        if (c + 1 < len && this.f[c + 1] < this.f[c]) c++;
        if (this.f[c] >= f) break;
        this.at[i] = this.at[c];
        this.f[i] = this.f[c];
        i = c;
      }
      this.at[i] = state;
      this.f[i] = f;
    }
    return top;
  }
}

/**
 * The tiles of the cheapest route from `a` to `b`, both ends included, or null when there is none
 * within reach. `a` and `b` are asked for as ground like any other tile. The same tile twice is the
 * one tile.
 */
export function findRoute(a: PlanTile, b: PlanTile, world: RouteWorld): PlanTile[] | null {
  if (a.x === b.x && a.y === b.y) return [{ x: a.x, y: a.y }];
  const x0 = Math.max(0, Math.min(a.x, b.x) - ROUTE_MARGIN),
    y0 = Math.max(0, Math.min(a.y, b.y) - ROUTE_MARGIN),
    x1 = Math.min(world.w - 1, Math.max(a.x, b.x) + ROUTE_MARGIN),
    y1 = Math.min(world.h - 1, Math.max(a.y, b.y) + ROUTE_MARGIN);
  const bw = x1 - x0 + 1,
    bh = y1 - y0 + 1;
  if (bw <= 0 || bh <= 0) return null;
  const n = Math.max(1, world.n),
    turns = world.curves !== false,
    side = Math.max(0, n - 1),
    // a turn asks for this much straight behind it: its own run-in and the last turn's run-out
    need = 2 * side + 1,
    R = need + 1,
    S = n + 1,
    per = 4 * R * S;
  // sparse: a search opens a few thousand states of a box that may hold tens of millions, and it
  // runs on each tile the cursor crosses, so nothing is allocated per state of the box
  const cost = new Map<number, number>();
  const from = new Map<number, number>();
  const closed = new Set<number>();
  const groundAt = new Map<number, RouteGround>();
  const ground = (x: number, y: number, axis: 0 | 1) => {
    const k = ((y - y0) * bw + (x - x0)) * 2 + axis;
    let g = groundAt.get(k);
    if (g === undefined) {
      g = world.ground(x, y, axis);
      groundAt.set(k, g);
    }
    return g;
  };
  // a plain flood over the tiles first: an end walled off from the start (a ring of rock, land
  // not owned) is answered at once instead of by opening every state the search may
  if (!reachable(a, b, x0, y0, bw, bh, ground)) return null;
  const enc = (x: number, y: number, d: number, run: number, land: number) =>
    (((y - y0) * bw + (x - x0)) * 4 + d) * R * S + run * S + land;
  const est = (x: number, y: number) => Math.abs(x - b.x) + Math.abs(y - b.y);
  const heap = new Heap();
  const open = (
    x: number,
    y: number,
    d: number,
    run: number,
    land: number,
    g: number,
    prev: number,
  ) => {
    const s = enc(x, y, d, run, land);
    if (g >= (cost.get(s) ?? Infinity)) return;
    cost.set(s, g);
    from.set(s, prev);
    heap.push(s, g + est(x, y));
  };
  const step = (
    x: number,
    y: number,
    d: number,
    run: number,
    land: number,
    g: number,
    s: number,
  ) => {
    const nx = x + DIR_DX[d],
      ny = y + DIR_DY[d];
    if (nx < x0 || ny < y0 || nx > x1 || ny > y1) return;
    const axis = DIR_DX[d] !== 0 ? 1 : 0;
    const to = ground(nx, ny, axis);
    if (!to) return;
    const from = land > 0 ? 'land' : ground(x, y, axis);
    // a curve's run-out lies on open land: no water and no tunnel until it is past
    if (to !== 'land' && run < side) return;
    // a bridge does not run into a hill, nor a tunnel out onto water: land lies between them
    if (to !== 'land' && from !== 'land' && from !== to) return;
    open(
      nx,
      ny,
      d,
      Math.min(R - 1, run + 1),
      to === 'land' ? Math.min(S - 1, land + 1) : 0,
      g + (to === 'water' ? WATER_COST : to === 'tunnel' ? TUNNEL_COST : 1),
      s,
    );
  };
  // the start has no heading yet: it sets off each way, with the run a line's first tile has
  for (let d = 0; d < 4; d++) {
    if (world.leave && !world.leave(d)) continue;
    if (ground(a.x, a.y, DIR_DX[d] !== 0 ? 1 : 0) !== 'land') continue;
    step(a.x, a.y, d, need - side - 1, S - 1, 0, -1);
  }
  let opened = 0;
  while (heap.size > 0) {
    const s = heap.pop();
    // a state pushed again at a lower cost leaves its older entry behind: expand it once
    if (closed.has(s)) continue;
    closed.add(s);
    if (++opened > ROUTE_MAX_NODES) return null;
    const land = s % S,
      run = Math.floor(s / S) % R,
      d = Math.floor(s / (R * S)) % 4,
      tile = Math.floor(s / per),
      x = x0 + (tile % bw),
      y = y0 + Math.floor(tile / bw);
    const g = cost.get(s)!;
    if (x === b.x && y === b.y) {
      // the last curve's run-out ends before the route does, and the route ends on land
      if (run < side || land === 0 || (world.arrive && !world.arrive(d))) continue;
      const path: PlanTile[] = [];
      for (let at = s; at >= 0; at = from.get(at) ?? -1) {
        const t = Math.floor(at / per);
        path.push({ x: x0 + (t % bw), y: y0 + Math.floor(t / bw) });
      }
      path.push({ x: a.x, y: a.y });
      return path.reverse();
    }
    step(x, y, d, run, land, g, s);
    if (!turns || run < need || land < S - 1 || world.noTurn?.(x, y)) continue;
    for (const t of [(d + 1) % 4, (d + 3) % 4]) step(x, y, t, 0, land, g + TURN_COST, s);
  }
  return null;
}

/**
 * Whether `b` can be reached from `a` inside the box through tiles that are ground along the axis
 * of the step, with no heading, run or curve rule: true for every route `findRoute` can find.
 */
function reachable(
  a: PlanTile,
  b: PlanTile,
  x0: number,
  y0: number,
  bw: number,
  bh: number,
  ground: (x: number, y: number, axis: 0 | 1) => RouteGround,
): boolean {
  const seen = new Uint8Array(bw * bh);
  const queue = [(a.y - y0) * bw + (a.x - x0)];
  seen[queue[0]] = 1;
  for (let q = 0; q < queue.length; q++) {
    const t = queue[q],
      x = x0 + (t % bw),
      y = y0 + Math.floor(t / bw);
    if (x === b.x && y === b.y) return true;
    for (let d = 0; d < 4; d++) {
      const nx = x + DIR_DX[d],
        ny = y + DIR_DY[d];
      if (nx < x0 || ny < y0 || nx >= x0 + bw || ny >= y0 + bh) continue;
      const i = (ny - y0) * bw + (nx - x0);
      if (seen[i] || !ground(nx, ny, DIR_DX[d] !== 0 ? 1 : 0)) continue;
      seen[i] = 1;
      queue.push(i);
    }
  }
  return false;
}
