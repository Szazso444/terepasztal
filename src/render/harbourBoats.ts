/**
 * The boats of a harbour (src/sim/harbour.ts): where they berth at its jetty and the round each
 * sails from there. A boat lies alongside with its bow to the quay; it backs out past the end of
 * the jetty, turns, goes round over open water and comes in again, and rests before the next round.
 * The boats of one harbour take turns: they need the same time for a round and its rest, and leave
 * so far apart that they never meet.
 *
 * Picture only. boatView.ts draws the boats, harbourView.ts the jetty.
 */
import { hash2 } from '../engine/rng';
import { DIR_DX, DIR_DY } from '../engine/iso';
import { seaward, type Harbour } from '../sim/harbour';
import { levelAt } from '../world/elevation';
import { Terrain, type GameMap } from '../world/tiles';
import { JETTY } from './water/boats';
import {
  BERTH,
  BOATS,
  PER_TILE,
  frameOf,
  holds,
  near,
  voyageAt,
  type SearchMemo,
  type Voyage,
} from './sailing';

/** A boat's place at the jetty, from the middle of the footprint: tiles out and to one side. */
interface Place {
  id: string;
  far: number;
  side: number;
  /** the bow points this way: inland, or along the quay */
  bow: 'in' | 'along';
  /** what its bow and its stern are tied to */
  ropes: readonly [Post, Post];
}
/** A pile or a bollard a rope is made fast to: its foot, and the knot's height in world pixels. */
export interface Post {
  far: number;
  side: number;
  up: number;
}
/** The jetty's end (tools/asset-pipeline/harbour/render.py) and a boat's lane beside the deck. */
export const JETTY_END = JETTY.end,
  LANE = 0.5;
/** The tall piles at both ends of the jetty, on one side of it. */
const piles = (side: number): [Post, Post] => [
  { far: JETTY.first, side: side * JETTY.side, up: 6.5 },
  { far: JETTY.first + JETTY.step * (JETTY.pairs - 1), side: side * JETTY.side, up: 6.5 },
];
/** The two that sail, one on each side of the jetty, and the dinghy that lies along the quay. */
export const BERTHS: readonly Place[] = [
  { id: 'fishing_blue', far: 1.74, side: LANE, bow: 'in', ropes: piles(1) },
  { id: 'fishing_brown', far: 1.74, side: -LANE, bow: 'in', ropes: piles(-1) },
  {
    id: 'dinghy',
    far: 1.02,
    side: 0.62,
    bow: 'along',
    ropes: [
      { far: 0.73, side: 0.3, up: 5 },
      { far: 0.73, side: 0.92, up: 5 },
    ],
  },
];
/**
 * Where a boat backing out begins to turn: well past the end of the jetty, or closer to it where the
 * water is tight; and the bend it backs through.
 */
const TURNS = [3, 2.6, 2.2],
  BEND = 0.55;
/** Rounds looked for, the widest first: how far out and how far to the side, in tiles. */
const ROUNDS = [
  [9, 7],
  [9, 4],
  [6.5, 5],
  [6.5, 3],
  [4.5, 3.5],
  [7, 1.8],
  [4.5, 2],
  [2.4, 4],
  [3, 2.4],
  [2.2, 1.6],
  [1.6, 1.3],
] as const;
/** The pace of a boat backing out or coming alongside, as a share of its own. */
const SLOW = 0.5;
/** Tiles over which it comes in slowly. */
const COMING_IN = 1.3;
/** Tiles from its berth over which a boat has the deck beside it. */
const ALONGSIDE = 0.5;
/** The least a boat rests at the jetty, in seconds. */
const REST = 14;

/** The parts of a harbour boat's round: backed, at full pace, coming in, and the rest before it. */
export interface Port {
  /** the heading at every point of the course, in radians from +x toward +y */
  angles: readonly number[];
  /** tiles it backs at the start, and comes in slowly at the end */
  astern: number;
  slow: number;
  /** seconds at the jetty */
  rest: number;
}

const middle = (h: Harbour) => ({ x: h.x + (h.w - 1) / 2, y: h.y + (h.h - 1) / 2 });

/** A point `far` tiles out and `side` tiles to the side of a harbour, in map tiles. */
export function at(h: Harbour, far: number, side: number): { x: number; y: number } {
  const out = seaward(h.rot),
    c = middle(h),
    dx = DIR_DX[out],
    dy = DIR_DY[out];
  // the side is a quarter clockwise from the way out
  return { x: c.x + dx * far - dy * side, y: c.y + dy * far + dx * side };
}

/** The boats of a harbour as they lie at its jetty. */
export function moored(
  h: Harbour,
): { id: string; x: number; y: number; angle: number; ropes: readonly [Post, Post] }[] {
  const out = seaward(h.rot),
    inland = Math.atan2(-DIR_DY[out], -DIR_DX[out]);
  return BERTHS.map((b) => ({
    id: b.id,
    ropes: b.ropes,
    ...at(h, b.far, b.side),
    angle: b.bow === 'in' ? inland : inland + Math.PI / 2,
  }));
}

interface Step {
  far: number;
  side: number;
}
/** The longest an arc is for its width: a longer one starts or ends with a straight. */
const SLIM = 1.7;
/** From `a`, setting off along `from`, round a quarter of an ellipse to `b`; without `a` itself. */
function quarter(a: Step, b: Step, from: 'far' | 'side'): Step[] {
  const far = b.far - a.far,
    side = b.side - a.side,
    f = Math.sign(far) * Math.min(Math.abs(far), SLIM * Math.abs(side)),
    s = Math.sign(side) * Math.min(Math.abs(side), SLIM * Math.abs(far)),
    // the straights go before the arc or after it, along the way it sets off or arrives
    p = from === 'far' ? { far: b.far - f, side: a.side } : { far: a.far, side: b.side - s },
    q = from === 'far' ? { far: b.far, side: a.side + s } : { far: a.far + f, side: b.side },
    n = Math.max(6, Math.ceil((Math.abs(f) + Math.abs(s)) * PER_TILE * 2)),
    arc = Array.from({ length: n }, (_, k) => {
      const t = ((k + 1) / n) * (Math.PI / 2),
        out = Math.sin(t),
        off = 1 - Math.cos(t);
      return from === 'far'
        ? { far: p.far + (q.far - p.far) * out, side: p.side + (q.side - p.side) * off }
        : { far: p.far + (q.far - p.far) * off, side: p.side + (q.side - p.side) * out };
    }),
    gap = (c: Step, d: Step) => Math.hypot(d.far - c.far, d.side - c.side) > 1e-3;
  return [...(gap(a, p) ? straight(a, p) : []), ...arc, ...(gap(q, b) ? straight(q, b) : [])];
}
function straight(a: Step, b: Step): Step[] {
  const n = Math.max(2, Math.ceil(Math.hypot(b.far - a.far, b.side - a.side) * PER_TILE * 2));
  return Array.from({ length: n }, (_, k) => ({
    far: a.far + ((b.far - a.far) * (k + 1)) / n,
    side: a.side + ((b.side - a.side) * (k + 1)) / n,
  }));
}

/** The round of the boat at `b` that backs to `turnAt`, `out` by `wide` tiles, turned toward `way` (1 or -1). */
function round(b: Place, turnAt: number, out: number, wide: number, way: number) {
  const berth = { far: b.far, side: b.side },
    turn = { far: turnAt, side: b.side },
    backed = { far: turnAt + BEND, side: b.side - way * BEND },
    first = { far: backed.far + out * 0.45, side: b.side + way * wide },
    top = { far: backed.far + out, side: b.side + way * wide * 0.5 },
    last = { far: backed.far + out * 0.4, side: b.side };
  return {
    astern: [berth, ...straight(berth, turn), ...quarter(turn, backed, 'far')],
    ahead: [
      backed,
      ...quarter(backed, first, 'side'),
      ...quarter(first, top, 'far'),
      ...quarter(top, last, 'side'),
      ...straight(last, berth),
    ],
  };
}

/** Points evenly apart along a line of steps, on the map, each with the heading there. */
function even(h: Harbour, line: readonly Step[], backward: boolean) {
  const pts = line.map((p) => at(h, p.far, p.side)),
    far = [0];
  for (let k = 1; k < pts.length; k++)
    far.push(far[k - 1] + Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y));
  const length = far[pts.length - 1],
    n = Math.max(4, Math.round(length * PER_TILE)),
    points: { x: number; y: number }[] = [],
    angles: number[] = [];
  for (let k = 0, i = 0; k < n; k++) {
    const d = (length * k) / n;
    while (far[i + 1] < d) i++;
    const f = (d - far[i]) / (far[i + 1] - far[i] || 1),
      p = pts[i],
      q = pts[i + 1];
    points.push({ x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f });
    // the way from the middle of the piece before to the middle of this one
    const b = pts[Math.max(0, i - 1)],
      e = pts[Math.min(pts.length - 1, i + 2)];
    angles.push(Math.atan2(e.y - b.y, e.x - b.x) + (backward ? Math.PI : 0));
  }
  return { points, angles, length };
}

/** Seconds a round takes at `speed`, without the rest. */
const underWay = (length: number, p: Pick<Port, 'astern' | 'slow'>, speed: number) =>
  (p.astern + p.slow) / (speed * SLOW) + (length - p.astern - p.slow) / speed;

/**
 * The rounds of a harbour's boats by their place in `BERTHS`, for those that find one: over water of
 * one level where `clear` says nothing stands, clear of `still` and of the water `taken` by others,
 * which it adds its own to. The jetty's tiles are theirs, whatever `clear` says of them. A `memo`
 * gives the rounds found before while every tile they asked about answers as it did.
 */
export function planHarbour(
  map: GameMap,
  h: Harbour,
  still: ReadonlySet<number>,
  taken: Set<number>,
  clear: (x: number, y: number) => boolean,
  memo?: SearchMemo<Map<number, Voyage>>,
): Map<number, Voyage> {
  const quay = at(h, 1, 0.5),
    level = levelAt(map, Math.round(quay.x), Math.round(quay.y)),
    own = new Set(h.water.map((t) => t.y * map.w + t.x)),
    open = (i: number) =>
      own.has(i) ||
      (map.terrain[i] === Terrain.Water &&
        levelAt(map, i % map.w, Math.floor(i / map.w)) === level &&
        !taken.has(i) &&
        !still.has(i) &&
        clear(i % map.w, Math.floor(i / map.w))),
    key = memo && `${h.x},${h.y},${h.w},${h.h},${h.rot},${[...own].join()},${frameOf(map)}`,
    known = memo?.get(key!);
  if (known && holds(known.asked, open)) {
    for (const i of known.swept) taken.add(i);
    return known.found;
  }
  const asked = new Map<number, boolean>(),
    free = (i: number) => {
      const ok = open(i);
      asked.set(i, ok);
      return ok;
    },
    found = new Map<number, Voyage>(),
    mine = new Set<number>();
  BERTHS.forEach((b, n) => {
    if (b.bow !== 'in') return;
    const { half } = BOATS[b.id],
      away = Math.sign(b.side);
    search: for (const turnAt of TURNS)
      for (const [out, wide] of ROUNDS)
        for (const way of [away, -away]) {
          const steps = round(b, turnAt, out, wide, way),
            back = even(h, steps.astern, true),
            on = even(h, steps.ahead, false),
            swept = new Set<number>();
          const passes = (p: { x: number; y: number }, r: number) => {
            const tiles = near(map, p.x, p.y, r);
            tiles?.forEach((i) => swept.add(i));
            return tiles !== null && tiles.every(free);
          };
          // alongside the jetty the hull keeps to its own lane; out on the water it keeps its berth
          const lane = (k: number, of: number, length: number, end: boolean) =>
            (end ? length * (1 - k / of) : (length * k) / of) < turnAt - b.far + 0.3;
          if (
            !back.points.every((p, k) =>
              passes(
                p,
                lane(k, back.points.length, back.length, false) ? half + 0.15 : half + BERTH,
              ),
            ) ||
            !on.points.every((p, k) =>
              passes(p, lane(k, on.points.length, on.length, true) ? half + 0.15 : half + BERTH),
            )
          )
            continue;
          for (const i of swept) mine.add(i);
          const length = back.length + on.length;
          found.set(n, {
            id: b.id,
            points: [...back.points, ...on.points],
            length,
            start: 0,
            port: {
              angles: [...back.angles, ...on.angles],
              astern: back.length,
              slow: COMING_IN,
              rest: REST,
            },
          });
          break search;
        }
  });
  for (const i of mine) taken.add(i);
  // the longest round and its rest set the time of all of them; `start` is a boat's turn, in seconds
  const cycle = Math.max(
      0,
      ...[...found.values()].map((v) => REST + underWay(v.length, v.port!, BOATS[v.id].speed)),
    ),
    first = hash2(h.x + map.originX, h.y + map.originY, map.seed + 2557);
  for (const v of found.values()) {
    v.port!.rest = cycle - underWay(v.length, v.port!, BOATS[v.id].speed);
    v.start = 0;
  }
  const [one, two] = found.values();
  if (one) one.start = cycle * first;
  if (one && two) two.start = one.start + cycle * apart(one, two, cycle);
  memo?.set(key!, { asked, swept: mine, found });
  return found;
}

/** Moments of a cycle two boats are compared at. */
const MOMENTS = 128;
/** The share of a cycle by which `b` runs before `a` so that they keep widest apart, near half. */
function apart(a: Voyage, b: Voyage, cycle: number): number {
  const track = (v: Voyage) =>
    Array.from({ length: MOMENTS }, (_, k) => {
      const { far } = outward({ ...v, start: 0 }, v.port!, (cycle * k) / MOMENTS);
      return { ...voyageAt(v, far), alongside: Math.min(far, v.length - far) < ALONGSIDE };
    });
  const as = track(a),
    bs = track(b);
  let best = 0.5,
    most = -Infinity;
  for (let shift = 0; shift < MOMENTS; shift++) {
    let least = Infinity;
    for (let k = 0; k < MOMENTS && least > most; k++) {
      const p = as[k],
        q = bs[(k + shift) % MOMENTS];
      // the deck is between two that lie alongside
      if (!p.alongside || !q.alongside) least = Math.min(least, Math.hypot(p.x - q.x, p.y - q.y));
    }
    const score = Math.min(least, 2) - Math.abs(shift / MOMENTS - 0.5) * 0.5;
    if (score > most) {
      most = score;
      best = shift / MOMENTS;
    }
  }
  return best;
}

/**
 * How far along its round a harbour boat is `seconds` after time 0, in tiles, and its pace: 0 at the
 * jetty, below 0 backing out, up to 1 on the water.
 */
export function outward(v: Voyage, port: Port, seconds: number): { far: number; pace: number } {
  const { speed } = BOATS[v.id],
    cycle = port.rest + underWay(v.length, port, speed);
  let t = (((v.start + seconds) % cycle) + cycle) % cycle;
  t -= port.rest;
  if (t <= 0) return { far: 0, pace: 0 };
  const back = port.astern / (speed * SLOW);
  if (t < back) {
    // it gathers way and loses it again before it turns
    const u = t / back;
    return { far: port.astern * u * u * (3 - 2 * u), pace: -SLOW * 6 * u * (1 - u) };
  }
  t -= back;
  const main = v.length - port.astern - port.slow;
  if (t < main / speed) {
    const far = t * speed;
    return { far: port.astern + far, pace: 1 };
  }
  t -= main / speed;
  // from its full pace to none as it comes alongside
  const u = Math.min(1, (t * speed * SLOW) / port.slow);
  return {
    far: Math.min(v.length - 1e-6, v.length - port.slow * (1 - u) ** 2),
    pace: 1 - u,
  };
}
