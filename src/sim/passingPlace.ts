// Where two trains on one line can pass each other, from the track alone. Trains never reverse
// partway and a dead-end siding takes a train only to leave it the way it came, so two trains
// meeting head-on get by only where the track forks and joins again: a passing loop, a second
// track, any ring in the track graph. A line that is a tree (a chain, a dead end, sidings hanging
// off it) has no such place, and the trains that meet on it jam for good
// (`docs/traffic-current.md`, §8). `Fleet.jamGroups` tells the player of a jam that has happened;
// this answers beforehand.

import type { TrackGraph } from '../world/track';
import { DIRS, DIR_DX, DIR_DY, opposite } from '../engine/iso';

/** A tile of track, as a train's head or a depot's gate stands on it. */
export interface TilePoint {
  x: number;
  y: number;
}

/**
 * The track as a graph: a node per tile edge (`tile * 4 + dir`, a "port"), an edge per link inside
 * a tile and per join between two tiles. Clear members of a curve or switch block carry no rail.
 */
function portGraph(track: TrackGraph): { adj: Map<number, [number, number][]>; edges: number } {
  const adj = new Map<number, [number, number][]>();
  let edges = 0;
  const link = (a: number, b: number) => {
    const id = edges++;
    for (const [p, q] of [
      [a, b],
      [b, a],
    ] as const) {
      let l = adj.get(p);
      if (!l) adj.set(p, (l = []));
      l.push([q, id]);
    }
  };
  for (const [k, piece] of track.pieces) {
    const x = k % track.w;
    const y = Math.floor(k / track.w);
    if (!track.railOn(x, y)) continue;
    for (const [a, b] of piece.links) link(k * 4 + a, k * 4 + b);
    for (const d of DIRS) {
      if (!track.connected(x, y, d)) continue;
      const nk = (y + DIR_DY[d]) * track.w + (x + DIR_DX[d]);
      // each join once, from its lower port
      if (k * 4 + d < nk * 4 + opposite(d)) link(k * 4 + d, nk * 4 + opposite(d));
    }
  }
  return { adj, edges };
}

/**
 * The bridges of the graph (edges no ring runs through), by an iterative depth-first search that
 * tells edges apart by id, so two edges between the same ports make a ring.
 */
function bridges(adj: Map<number, [number, number][]>, edges: number): Set<number> {
  const disc = new Map<number, number>();
  const low = new Map<number, number>();
  const out = new Set<number>();
  let time = 0;
  void edges;
  for (const root of adj.keys()) {
    if (disc.has(root)) continue;
    disc.set(root, ++time);
    low.set(root, time);
    const stack: { v: number; via: number; i: number }[] = [{ v: root, via: -1, i: 0 }];
    while (stack.length) {
      const f = stack[stack.length - 1];
      const nb = adj.get(f.v)!;
      if (f.i < nb.length) {
        const [w, id] = nb[f.i++];
        if (id === f.via) continue;
        if (disc.has(w)) low.set(f.v, Math.min(low.get(f.v)!, disc.get(w)!));
        else {
          disc.set(w, ++time);
          low.set(w, time);
          stack.push({ v: w, via: id, i: 0 });
        }
      } else {
        stack.pop();
        const parent = stack[stack.length - 1];
        if (!parent) continue;
        low.set(parent.v, Math.min(low.get(parent.v)!, low.get(f.v)!));
        if (low.get(f.v)! > disc.get(parent.v)!) out.add(f.via);
      }
    }
  }
  return out;
}

/**
 * Whether a train that sets off from `gate` would share a line with no passing place with a train
 * already out on the track: every way from the gate to that train's head runs over bridges only,
 * through no ring, so the two meet head-on with nowhere to pass. Returns the indexes into `heads`
 * of the trains that would, in order; empty when each of them can be passed, stands on track the
 * gate does not reach, or stands off the track (a train in a depot's shed, say, has no head tile).
 *
 * `heads` are the tiles the other trains' heads stand on (`Train.headTile`). A pure read of the
 * track graph: nothing is changed and no train is asked.
 */
export function trainsWithoutPassingPlace(
  track: TrackGraph,
  gate: TilePoint,
  heads: readonly (TilePoint | null)[],
): number[] {
  const { adj, edges } = portGraph(track);
  const bridge = bridges(adj, edges);
  // the rings: the ports joined by non-bridge edges form one component each
  const comp = new Map<number, number>();
  const size: number[] = [];
  for (const root of adj.keys()) {
    if (comp.has(root)) continue;
    const c = size.length;
    size.push(0);
    comp.set(root, c);
    const stack = [root];
    while (stack.length) {
      const v = stack.pop()!;
      size[c]++;
      for (const [w, id] of adj.get(v)!)
        if (!bridge.has(id) && !comp.has(w)) {
          comp.set(w, c);
          stack.push(w);
        }
    }
  }
  // the graph of components, joined by the bridges (a forest)
  const tree = new Map<number, number[]>();
  for (const [v, nb] of adj)
    for (const [w, id] of nb)
      if (bridge.has(id)) {
        const a = comp.get(v)!;
        const b = comp.get(w)!;
        let l = tree.get(a);
        if (!l) tree.set(a, (l = []));
        l.push(b);
      }
  const portsOf = (t: TilePoint) =>
    DIRS.map((d) => (t.y * track.w + t.x) * 4 + d).filter((p) => adj.has(p));
  const starts = new Set(portsOf(gate).map((p) => comp.get(p)!));
  const out: number[] = [];
  heads.forEach((head, index) => {
    if (!head || !starts.size) return;
    const goals = new Set(portsOf(head).map((p) => comp.get(p)!));
    // breadth-first over the components from the gate's: the nearest goal and its way
    const from = new Map<number, number>();
    const queue: number[] = [];
    for (const s of starts) {
      from.set(s, -1);
      queue.push(s);
    }
    let found = -1;
    for (let qi = 0; qi < queue.length && found < 0; qi++) {
      const c = queue[qi];
      if (goals.has(c)) found = c;
      for (const n of tree.get(c) ?? [])
        if (!from.has(n)) {
          from.set(n, c);
          queue.push(n);
        }
    }
    if (found < 0) return;
    // a ring on the way (or under either end) is a place to pass
    for (let c = found; c !== -1; c = from.get(c)!) if (size[c] > 1) return;
    out.push(index);
  });
  return out;
}
