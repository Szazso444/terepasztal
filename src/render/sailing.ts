/**
 * The boats that sail: which of the boats of waterLife.ts leave their place, and the round each of
 * them goes, slowly and back to where it began. A course is a closed bend of open water; every tile
 * the hull comes near is still water at one level with nothing on it, so no boat ever crosses land,
 * a river's mouth, a fall, a bridge, a line or another boat's course.
 *
 * Picture only, decided from the world seed and position. riverBankView.ts draws them with the
 * frames of the `boats` atlas group (tools/boat-sprites.mjs).
 */
import { hash2 } from '../engine/rng';
import { levelAt } from '../world/elevation';
import { Terrain, type GameMap } from '../world/tiles';
import type { Port } from './harbourBoats';
import { isRiver } from './waterPaint';

/** Headings a boat is drawn at; heading 0 sails along +x, the next ones turn toward +y. */
export const BOAT_HEADINGS = 24;

export interface BoatKind {
  /** tiles a second */
  speed: number;
  /** share of its kind that sails; the others lie at anchor */
  share: number;
  /** half its length in tiles */
  half: number;
  /** half its width at the waterline, in tiles */
  beam: number;
  /** height of its lantern over the water in world pixels; none shows no light */
  lamp?: number;
}

export const BOATS: Readonly<Record<string, BoatKind>> = {
  fishing_brown: { speed: 0.2, share: 0.65, half: 0.39, beam: 0.11, lamp: 21 },
  fishing_blue: { speed: 0.2, share: 0.65, half: 0.39, beam: 0.11, lamp: 21 },
  dinghy: { speed: 0.27, share: 0.85, half: 0.31, beam: 0.095 },
  tug: { speed: 0.3, share: 0.85, half: 0.5, beam: 0.15, lamp: 16 },
  barge: { speed: 0.14, share: 0.8, half: 0.66, beam: 0.15, lamp: 9 },
};

/** Water kept clear between a hull and whatever is not open water: the painted shore wanders. */
export const BERTH = 0.4;
/** The longest and the shortest round looked for, as the long half axis in tiles. */
const SIZES = [10, 7.5, 5.5, 4, 2.8];
/** Bearings tried for each size, and points checked along a tile of the course. */
const BEARINGS = 8;
export const PER_TILE = 4;

export interface Vessel {
  id: string;
  /** where it lies, in map tiles */
  x: number;
  y: number;
}

export interface Voyage {
  id: string;
  /** points of the closed course, evenly apart */
  points: readonly { x: number; y: number }[];
  length: number;
  /** how far along it is at time 0, in tiles; a harbour's boat: in seconds */
  start: number;
  /** a round from a harbour's jetty, with a rest there (harbourBoats.ts) */
  port?: Port;
}

/** A closed bend through `v`: an ellipse with a swell in its sides, `a` by `b` tiles. */
function course(v: Vessel, a: number, b: number, bearing: number, swell: number, way: number) {
  const c = Math.cos(bearing),
    s = Math.sin(bearing),
    raw: { x: number; y: number }[] = [],
    steps = Math.ceil(a * 6 * PER_TILE);
  for (let k = 0; k < steps; k++) {
    const t = (way * 2 * Math.PI * k) / steps,
      along = a * (1 - Math.cos(t)),
      side = b * Math.sin(t) * (1 + swell * Math.cos(t));
    raw.push({ x: v.x + along * c - side * s, y: v.y + along * s + side * c });
  }
  // evenly apart, so a boat keeps its speed round the ends
  const far = [0];
  for (let k = 1; k <= raw.length; k++) {
    const p = raw[k - 1],
      q = raw[k % raw.length];
    far.push(far[k - 1] + Math.hypot(q.x - p.x, q.y - p.y));
  }
  const length = far[raw.length],
    n = Math.max(8, Math.round(length * PER_TILE)),
    points: { x: number; y: number }[] = [];
  for (let k = 0, at = 0; k < n; k++) {
    const d = (length * k) / n;
    while (far[at + 1] < d) at++;
    const p = raw[at],
      q = raw[(at + 1) % raw.length],
      f = (d - far[at]) / (far[at + 1] - far[at] || 1);
    points.push({ x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f });
  }
  return { points, length };
}

const ROUND = Array.from({ length: 8 }, (_, k) => [
  Math.cos((k * Math.PI) / 4),
  Math.sin((k * Math.PI) / 4),
]);
/** The tiles within `r` of a point, by their index; null past the map's edge. */
export function near(map: GameMap, x: number, y: number, r: number): number[] | null {
  const out: number[] = [];
  for (const [dx, dy] of [[0, 0], ...ROUND]) {
    const tx = Math.round(x + dx * r),
      ty = Math.round(y + dy * r);
    if (tx < 1 || ty < 1 || tx >= map.w - 1 || ty >= map.h - 1) return null;
    out.push(ty * map.w + tx);
  }
  return out;
}

/**
 * One search for a course, kept: every tile it asked about with the answer, the water it took and
 * what it found. A search is decided by those answers, so while they all still hold it need not be
 * run again.
 */
export interface Searched<T> {
  asked: ReadonlyMap<number, boolean>;
  swept: Iterable<number>;
  found: T;
}
export type SearchMemo<T> = Map<string, Searched<T>>;

/** Whether every tile a search asked about still answers as it did. */
export function holds(asked: ReadonlyMap<number, boolean>, free: (i: number) => boolean) {
  for (const [i, ok] of asked) if (free(i) !== ok) return false;
  return true;
}

/** What of the map a course depends on besides the tiles it asks about. */
export const frameOf = (map: GameMap) =>
  `${map.seed},${map.originX},${map.originY},${map.w},${map.h}`;

/**
 * The courses of the vessels that sail, by their place in `vessels`. `clear(x, y)` says that a tile
 * is in sight with nothing built on it, and `still` are the tiles of what stands or lies in the
 * water. The vessels choose in an order of their own (by the seed), and none takes water that an
 * earlier one sails, or that is `taken` already (by a harbour's boats). With a `memo` kept from one
 * plan to the next, only the vessels whose tiles answer differently are searched again; the result
 * is the same.
 */
export function planVoyages(
  map: GameMap,
  vessels: readonly Vessel[],
  still: ReadonlySet<number>,
  clear: (x: number, y: number) => boolean,
  taken = new Set<number>(),
  memo?: SearchMemo<Voyage | null>,
): Map<number, Voyage> {
  const roll = (v: Vessel, k: number) =>
    hash2(
      Math.round((v.x + map.originX) * 32) + k,
      Math.round((v.y + map.originY) * 32) - k,
      map.seed + 2503 + k,
    );
  const homes = new Set(vessels.map((v) => Math.round(v.y) * map.w + Math.round(v.x)));
  const out = new Map<number, Voyage>();
  const order = vessels
    .map((v, n) => ({ v, n, r: roll(v, 0) }))
    .filter(({ v }) => BOATS[v.id] && roll(v, 1) < BOATS[v.id].share)
    .sort((a, b) => a.r - b.r);
  const frame = memo && frameOf(map);
  for (const { v, n } of order) {
    const kind = BOATS[v.id],
      home = Math.round(v.y) * map.w + Math.round(v.x),
      level = levelAt(map, home % map.w, Math.floor(home / map.w)),
      open = new Map<number, boolean>();
    const free = (i: number) => {
      let ok = open.get(i);
      if (ok === undefined) {
        const x = i % map.w,
          y = Math.floor(i / map.w);
        ok =
          map.terrain[i] === Terrain.Water &&
          !isRiver(map, i) &&
          levelAt(map, x, y) === level &&
          !taken.has(i) &&
          !still.has(i) &&
          (i === home || !homes.has(i)) &&
          clear(x, y);
        open.set(i, ok);
      }
      return ok;
    };
    const key = `${v.id},${v.x},${v.y},${frame}`,
      known = memo?.get(key);
    if (known && holds(known.asked, free)) {
      for (const i of known.swept) taken.add(i);
      if (known.found) out.set(n, known.found);
      continue;
    }
    // the record is of this search alone
    open.clear();
    let voyage: Voyage | null = null,
      took: Set<number> | null = null;
    const first = roll(v, 2) * 2 * Math.PI,
      swell = (roll(v, 3) - 0.5) * 0.5,
      slim = 0.34 + roll(v, 4) * 0.3,
      way = roll(v, 5) < 0.5 ? -1 : 1;
    search: for (const a of SIZES)
      for (let k = 0; k < BEARINGS; k++) {
        const { points, length } = course(
          v,
          a,
          Math.max(a * slim, 1.3),
          first + (k * 2 * Math.PI) / BEARINGS,
          swell,
          way,
        );
        const swept = new Set<number>();
        if (
          !points.every((p) => {
            const tiles = near(map, p.x, p.y, kind.half + BERTH);
            tiles?.forEach((i) => swept.add(i));
            return tiles !== null && tiles.every(free);
          })
        )
          continue;
        for (const i of swept) taken.add(i);
        voyage = { id: v.id, points, length, start: roll(v, 6) * length };
        took = swept;
        out.set(n, voyage);
        break search;
      }
    memo?.set(key, { asked: new Map(open), swept: took ?? [], found: voyage });
  }
  return out;
}

/** Where a voyage is `far` tiles from its start, and the way it goes (radians from +x toward +y). */
export function voyageAt(v: Voyage, far: number): { x: number; y: number; angle: number } {
  const n = v.points.length,
    at = ((((far / v.length) % 1) + 1) % 1) * n,
    k = Math.floor(at) % n,
    f = at - Math.floor(at),
    p = v.points[k],
    q = v.points[(k + 1) % n];
  if (v.port) {
    // its bow does not follow the course where it backs, so every point knows its heading
    const a = v.port.angles[k],
      turn = v.port.angles[(k + 1) % n] - a;
    return {
      x: p.x + (q.x - p.x) * f,
      y: p.y + (q.y - p.y) * f,
      angle: a + Math.atan2(Math.sin(turn), Math.cos(turn)) * f,
    };
  }
  // the way over a tile's length, so a heading does not flicker on the bends of the course
  const b = v.points[(k + n - 2) % n],
    e = v.points[(k + 3) % n];
  return {
    x: p.x + (q.x - p.x) * f,
    y: p.y + (q.y - p.y) * f,
    angle: Math.atan2(e.y - b.y, e.x - b.x),
  };
}

/** The drawn heading nearest to `angle`. */
export const headingOf = (angle: number) =>
  ((Math.round((angle / (2 * Math.PI)) * BOAT_HEADINGS) % BOAT_HEADINGS) + BOAT_HEADINGS) %
  BOAT_HEADINGS;
