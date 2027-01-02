import { DIRS, DIR_DX, DIR_DY, opposite, type Dir } from '../engine/iso';
import type { TrackGraph, TrackPiece } from '../world/track';
import { surfaceY } from '../world/below';
import type { PathSegment } from '../world/pathfinding';

export interface WaitingTrain {
  id: number;
  blockedBy: number | null;
  claimBlocker: number | null;
  claimLimit: number;
  blocked: boolean;
}

// scratch of `blockingGroups`, which runs every tick: kept and reset for each call instead of made
// anew. The graph is over positions in `trains`; a tick has few trains, so a lookup is a scan.
const nodes: number[] = [];
const nodeEdges: number[][] = [];
const nodeSeen: boolean[] = [];
const groupPending: number[] = [];

function positionOf(trains: readonly WaitingTrain[], id: number) {
  for (let n = 0; n < trains.length; n++) if (trains[n].id === id) return n;
  return -1;
}

/** The node of train position `at` in the wait-for graph, made on first use (in order of first use). */
function nodeOf(at: number) {
  let k = nodes.indexOf(at);
  if (k < 0) {
    k = nodes.length;
    nodes.push(at);
    (nodeEdges[k] ??= []).length = 0;
  }
  return k;
}

/** Connected wait-for groups, including queues feeding a cycle and parked blockers. */
export function blockingGroups<T extends WaitingTrain>(trains: T[]): T[][] {
  nodes.length = 0;
  for (let n = 0; n < trains.length; n++) {
    const t = trains[n];
    // Include approaching queues too: they may already occupy the first train's escape.
    const other = t.blockedBy ?? t.claimBlocker;
    if (other === null || other === t.id) continue;
    const at = positionOf(trains, other);
    if (at < 0) continue;
    const mine = nodeOf(n);
    const theirs = nodeOf(at);
    if (!nodeEdges[mine].includes(at)) nodeEdges[mine].push(at);
    if (!nodeEdges[theirs].includes(n)) nodeEdges[theirs].push(n);
  }
  const groups: T[][] = [];
  if (!nodes.length) return groups;
  const pending = groupPending;
  for (let k = 0; k < nodes.length; k++) nodeSeen[k] = false;
  for (let k = 0; k < nodes.length; k++) {
    if (nodeSeen[k]) continue;
    const group: T[] = [];
    pending.length = 0;
    pending.push(k);
    nodeSeen[k] = true;
    while (pending.length) {
      const next = pending.pop()!;
      group.push(trains[nodes[next]]);
      const list = nodeEdges[next];
      for (let m = 0; m < list.length; m++) {
        const nk = nodes.indexOf(list[m]);
        if (!nodeSeen[nk]) {
          nodeSeen[nk] = true;
          pending.push(nk);
        }
      }
    }
    groups.push(group);
  }
  return groups;
}

/** Members of directed wait-for cycles, excluding the queues that feed into them. */
export function blockingCycles(trains: WaitingTrain[]): Set<number> {
  const next = new Map(trains.map((t) => [t.id, t.blockedBy ?? t.claimBlocker]));
  const done = new Set<number>();
  const cycles = new Set<number>();
  for (const t of trains) {
    const path: number[] = [];
    const at = new Map<number, number>();
    let id: number | null | undefined = t.id;
    while (id !== null && id !== undefined && next.has(id) && !done.has(id)) {
      const seen = at.get(id);
      if (seen !== undefined) {
        for (const member of path.slice(seen)) cycles.add(member);
        break;
      }
      at.set(id, path.length);
      path.push(id);
      id = next.get(id);
    }
    for (const member of path) done.add(member);
  }
  return cycles;
}

/**
 * Search directed track states with a second state variable: clear rail behind the head.
 * The train stops at the final tile's centre, so only half that tile counts towards refuge
 * length. Switches, platforms and the waiting group's routes reset the clearance to zero.
 * No repeated tile is allowed: circling a short loop must not manufacture parking capacity.
 * A refuge `accept` turns down (one that would leave the train no way on) does not end the
 * search: it goes on to the next one. At most `cap` states are searched.
 */
export function findRefugePath(
  track: TrackGraph,
  start: { x: number; y: number; in: Dir },
  length: number,
  blocked: (x: number, y: number) => boolean,
  refuge: (x: number, y: number) => boolean,
  access: (piece: TrackPiece, entry: Dir) => boolean,
  accept?: (path: readonly PathSegment[]) => boolean,
  cap = 12000,
): PathSegment[] | null {
  type State = { x: number; y: number; in: Dir; clear: number; path: PathSegment[] };
  const queue: State[] = [{ ...start, clear: 0, path: [] }];
  const seen = new Set<string>();
  for (let i = 0; i < queue.length && i < cap; i++) {
    const s = queue[i];
    const exits = track.exits(s.x, s.y, s.in);
    for (const out of exits) {
      const seg = { x: s.x, y: s.y, in: s.in, out };
      const arc = track.segLength(s.x, s.y, s.in, out);
      const clear = refuge(s.x, s.y) ? s.clear : 0;
      const path = [...s.path, seg];
      if (refuge(s.x, s.y) && clear + arc / 2 >= length + 0.5) {
        track.resolveRoutes(path);
        if (!accept || accept(path)) return path;
      }
      const { x, y } = track.next(s.x, s.y, out);
      const entry = opposite(out);
      if (!track.opensTo(x, y, entry) || blocked(x, y)) continue;
      if (!access(track.get(x, y)!, entry)) continue;
      if (path.some((p) => p.x === x && p.y === y)) continue;
      // Round down: a bucket can lose parking room but never invent it.
      const nextClear = refuge(s.x, s.y) ? Math.floor((clear + arc) * 20) / 20 : 0;
      const key = `${x},${y},${entry},${nextClear}`;
      if (seen.has(key)) continue;
      seen.add(key);
      queue.push({ x, y, in: entry, clear: nextClear, path });
    }
  }
  return null;
}

/**
 * Where the second leg starts in a shunt's escape, reserved as one way with the first leg and
 * then the second: the first segment the one before it does not lead into.
 * The way's length when it never turns.
 */
export function turnIndex(path: readonly PathSegment[]) {
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    // through a mouth the line goes on a level lower or higher: only the column is compared
    if (
      b.x !== a.x + DIR_DX[a.out] ||
      surfaceY(b.y) !== surfaceY(a.y) + DIR_DY[a.out] ||
      b.in !== opposite(a.out)
    )
      return i;
  }
  return path.length;
}

/** Key of a directed track state (`statesReaching`): a train on (x, y) that came in through `entry`. */
export function stateKey(w: number, x: number, y: number, entry: Dir) {
  return (y * w + x) * 4 + entry;
}

/** `track.exits(x, y, entry).includes(out)` of the piece there, without the array. */
function leads(piece: TrackPiece, entry: Dir, out: Dir): boolean {
  for (let i = 0; i < piece.links.length; i++) {
    const a = piece.links[i][0];
    const b = piece.links[i][1];
    if (a === entry ? b === out : b === entry && a === out) return true;
  }
  return false;
}

/**
 * Every directed track state (`stateKey`) from which a train runs on to one of `targets` without
 * reversing, as `findPath` would find it with the consist's `access`, plus every state on a
 * target. One walk back from the targets answers the question for each refuge a search tries.
 */
export function statesReaching(
  track: TrackGraph,
  targets: Iterable<{ x: number; y: number }>,
  access: (piece: TrackPiece, entry: Dir) => boolean,
): Set<number> {
  const w = track.w;
  const states = new Set<number>();
  const queue: number[] = [];
  const add = (k: number) => {
    if (states.has(k)) return;
    states.add(k);
    queue.push(k);
  };
  for (const t of targets)
    if (track.get(t.x, t.y)) for (const d of DIRS) add(stateKey(w, t.x, t.y, d));
  for (let i = 0; i < queue.length; i++) {
    const k = queue[i];
    const entry = (k % 4) as Dir;
    const tile = (k - entry) / 4;
    const nx = tile % w;
    const ny = (tile - nx) / w;
    // the train came onto (nx, ny) through `entry`, from the neighbour on that side
    const { x, y } = track.next(nx, ny, entry);
    const out = opposite(entry);
    if (!track.connected(x, y, out) || !access(track.get(nx, ny)!, entry)) continue;
    const from = track.get(x, y)!;
    for (const d of DIRS) if (leads(from, d, out)) add(stateKey(w, x, y, d));
  }
  return states;
}

export interface RecoveryReservation {
  owner: number;
  group: number[];
  tiles: Set<number>;
  /** a shunt's second leg (`turnIndex`), kept whole until the train turns to run it */
  rest: Set<number>;
  started: number;
  progressed: number;
  progress: number;
  version: number;
}

/** Exclusive route leases: both the group and its escape corridor have one owner. */
export class RecoveryReservations {
  readonly active = new Map<number, RecoveryReservation>();

  hasGroup(group: number[]) {
    return [...this.active.values()].some((p) => p.group.some((id) => group.includes(id)));
  }

  ownerAt(key: number, self: number) {
    if (!this.active.size) return null;
    for (const p of this.active.values()) if (p.owner !== self && p.tiles.has(key)) return p.owner;
    return null;
  }

  reserve(
    owner: number,
    group: number[],
    tiles: Set<number>,
    now: number,
    version: number,
    rest = new Set<number>(),
  ) {
    if (this.hasGroup(group)) return false;
    for (const k of tiles) if (this.ownerAt(k, owner) !== null) return false;
    this.active.set(owner, {
      owner,
      group,
      tiles,
      rest,
      started: now,
      progressed: now,
      progress: 0,
      version,
    });
    return true;
  }
}
