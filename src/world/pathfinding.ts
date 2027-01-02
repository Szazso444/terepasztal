import { Dir, opposite } from '../engine/iso';
import { ABOVE, BELOW, surfaceY } from './below';
import { isSwitch, type TrackGraph, type TrackPiece } from './track';
import { isCurveLink } from './trackGeom';

export interface PathSegment {
  x: number;
  y: number;
  in: Dir;
  out: Dir;
  /** which route of a multi-tile piece this crossing follows (set by TrackGraph.resolveRoutes) */
  route?: number;
}

/** The row offsets of the levels, in the order a search lays them out. */
const BANDS = [0, BELOW, ABOVE, 2 * ABOVE];

/** Where a search starts: inside a tile, having entered it through `in`. */
export interface PathStart {
  x: number;
  y: number;
  in: Dir;
}

/**
 * Dijkstra over (tile, entryEdge) states. A state means "inside tile, having entered through
 * that edge". Trains cannot reverse mid-tile, so this naturally handles switches and curves.
 * A step leaves a tile only where `TrackGraph.connected` joins it to the next, so a path never
 * crosses from one network to another. `access` bars pieces; `tollOf` multiplies the cost of
 * running through a piece entered through `entry`.
 * Given several starts it searches from all of them at once, for the target nearest to any.
 * Returns the segment list starting at the start tile, or null.
 */
export function findPath(
  track: TrackGraph,
  start: PathStart | readonly PathStart[],
  isTarget: (x: number, y: number) => boolean,
  maxCost = 100000,
  avoid?: (x: number, y: number) => boolean,
  access?: (piece: TrackPiece, entry: Dir) => boolean,
  tollOf?: (piece: TrackPiece, entry: Dir) => number,
): PathSegment[] | null {
  const w = track.w,
    h = track.h;
  // the arrays are dense: the rows of the level below follow the map's own, then the two tiers
  const bands = track.tiered ? BANDS.length : 2;
  const states = w * h * bands * 4;
  const stateOf = (x: number, y: number, dir: Dir) => {
    const band = BANDS.indexOf(y - surfaceY(y));
    return ((band * h + surfaceY(y)) * w + x) * 4 + dir;
  };
  const tileOf = (k: number) => {
    const tile = k >> 2,
      row = Math.floor(tile / w);
    return { x: tile - row * w, y: (row % h) + BANDS[Math.floor(row / h)] };
  };
  const sc = acquireScratch(states);
  const { stamp, dist, prev, gen } = sc;
  // dist of a state is only valid when its stamp is this search's generation
  const heap = sc.heap;
  heap.clear();
  const starts = new Set<number>();
  for (const s of 'x' in start ? [start] : start) {
    const sk = stateOf(s.x, s.y, s.in);
    starts.add(sk);
    stamp[sk] = gen;
    dist[sk] = 0;
    heap.push(0, sk);
  }
  let found = -1;
  try {
    while (heap.size) {
      const d = heap.topP();
      const k = heap.pop();
      if (d > (stamp[k] === gen ? dist[k] : Infinity)) continue;
      const dir = (k & 3) as Dir;
      const { x, y } = tileOf(k);
      // target test: the tile itself is a target (train stops at its centre); but not the start tile unless moved
      if (isTarget(x, y) && !starts.has(k)) {
        found = k;
        break;
      }
      if (d > maxCost) break;
      const piece = track.get(x, y);
      if (!piece) continue;
      for (const out of track.exits(x, y, dir)) {
        const { x: nx, y: ny } = track.next(x, y, out);
        const nin = opposite(out);
        // the neighbour must open back and its class must join ours (no gauge or class break)
        if (!track.connected(x, y, out)) continue;
        if (avoid && avoid(nx, ny)) continue;
        if (access && !access(track.get(nx, ny)!, nin)) continue;
        let cost = track.segLength(x, y, dir, out);
        if (tollOf) cost *= tollOf(piece, dir);
        if (isSwitch(piece) && isCurveLink(dir, out)) cost += 0.2;
        const nk = stateOf(nx, ny, nin);
        const nd = d + cost;
        if (nd < (stamp[nk] === gen ? dist[nk] : Infinity)) {
          stamp[nk] = gen;
          dist[nk] = nd;
          prev[nk] = k;
          heap.push(nd, nk);
        }
      }
    }
  } finally {
    sc.busy = false;
  }
  if (found < 0) return null;
  // reconstruct states
  const chain: number[] = [];
  let cur = found;
  for (;;) {
    chain.push(cur);
    if (starts.has(cur)) break;
    cur = prev[cur];
  }
  chain.reverse();
  const segs: PathSegment[] = [];
  for (let i = 0; i < chain.length; i++) {
    const k = chain[i];
    const dir = (k % 4) as Dir;
    const { x, y } = tileOf(k);
    let out: Dir;
    if (i + 1 < chain.length) {
      const nk = chain[i + 1];
      const nin = (nk % 4) as Dir;
      out = opposite(nin);
    } else {
      // final tile: continue straight through if possible, else pick any exit
      const exits = track.exits(x, y, dir);
      out = exits.find((e) => e === opposite(dir)) ?? exits[0] ?? opposite(dir);
    }
    segs.push({ x, y, in: dir, out });
  }
  return segs;
}

/**
 * Walk backwards from a tile/heading to collect the tiles behind a spawn point. The walk stops
 * where the track ends or at a joint `TrackGraph.connected` refuses (a break between networks).
 */
export function walkBack(
  track: TrackGraph,
  x: number,
  y: number,
  entry: Dir,
  tiles: number,
): PathSegment[] {
  const out: PathSegment[] = [];
  let cx = x;
  let cy = y;
  let cin = entry;
  for (let i = 0; i < tiles; i++) {
    // go through the edge we entered from to the previous tile
    const { x: px, y: py } = track.next(cx, cy, cin);
    const pOut = opposite(cin);
    if (!track.connected(cx, cy, cin)) break;
    const exits = track.exits(px, py, pOut);
    if (!exits.length) break;
    const pIn = exits.find((e) => e === opposite(pOut)) ?? exits[0];
    out.unshift({ x: px, y: py, in: pIn, out: pOut });
    cx = px;
    cy = py;
    cin = pIn;
  }
  return out;
}

/** Search arrays kept between calls, so a search pays only for the states it touches. */
interface Scratch {
  stamp: Uint32Array;
  dist: Float64Array;
  prev: Int32Array;
  gen: number;
  heap: MinHeap;
  busy: boolean;
}
let scratch: Scratch | null = null;

function acquireScratch(states: number): Scratch {
  // a callback that searches again, or a throw mid-search, must not share the arrays
  if (!scratch || scratch.busy || scratch.stamp.length < states) {
    const fresh: Scratch = {
      stamp: new Uint32Array(states),
      dist: new Float64Array(states),
      prev: new Int32Array(states),
      gen: 0,
      heap: new MinHeap(),
      busy: false,
    };
    if (!scratch || !scratch.busy) scratch = fresh;
    fresh.gen = 1;
    fresh.busy = true;
    return fresh;
  }
  scratch.gen++;
  if (scratch.gen === 0xffffffff) {
    scratch.stamp.fill(0);
    scratch.gen = 1;
  }
  scratch.busy = true;
  return scratch;
}

/** Binary min-heap on parallel arrays; sift order is what breaks ties between equal costs. */
class MinHeap {
  private p: number[] = [];
  private v: number[] = [];
  get size() {
    return this.p.length;
  }
  clear() {
    this.p.length = 0;
    this.v.length = 0;
  }
  topP() {
    return this.p[0];
  }
  push(pr: number, val: number) {
    const p = this.p;
    const v = this.v;
    let i = p.length;
    p.push(pr);
    v.push(val);
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (p[j] <= pr) break;
      p[i] = p[j];
      v[i] = v[j];
      i = j;
    }
    p[i] = pr;
    v[i] = val;
  }
  /** Removes the top and returns its value (read the priority with `topP` first). */
  pop(): number {
    const p = this.p;
    const v = this.v;
    const top = v[0];
    const lp = p.pop()!;
    const lv = v.pop()!;
    const n = p.length;
    if (n) {
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        // same choice as swapping the last item down: it sits at i until a child is smaller
        let m = i;
        let mp = lp;
        if (l < n && p[l] < mp) {
          m = l;
          mp = p[l];
        }
        if (r < n && p[r] < mp) m = r;
        if (m === i) break;
        p[i] = p[m];
        v[i] = v[m];
        i = m;
      }
      p[i] = lp;
      v[i] = lv;
    }
    return top;
  }
}
