import { hash2 } from '../engine/rng';
import { fbm, valueNoise } from './noise';

/**
 * The canyons of the mesa. A broad mesa region that has one is a plateau over nearly all of it,
 * standing in two steps back from the region's edge, and the canyon is in it:
 *
 * - a river canyon, the main kind: the floor is a river and its dry banks, high ground on both
 *   sides; a broad plateau also gets side gorges opening into it, and a butte where two cuts meet;
 * - a dry gorge, where there is no such river: a narrow winding floor cut through the plateau.
 *
 * Every river through a plateau keeps its banks dry and open, whatever the kind. A region whose cut
 * would not have high ground on both sides for a long enough way keeps its table mountains.
 *
 * What a region gets is planned from noise that any world tile answers, over the whole region at
 * once, so it is the same from any window; the tiles of a window then stand by the plan and by
 * their own surroundings.
 */

/** What the plan asks of the world; every answer depends on the world tile alone. */
export interface CanyonWorld {
  /** the desert climate by its noise, before smoothing */
  hot(wx: number, wy: number): boolean;
  /** whether the mesa's noise takes the tile */
  mesa(wx: number, wy: number): boolean;
  /** whether no mesa comes onto the tile (the start and the chunks round it) */
  keepOut(wx: number, wy: number): boolean;
  massif(wx: number, wy: number): boolean;
  wash(wx: number, wy: number): boolean;
  /** water of the world's river plan */
  wet(wx: number, wy: number): boolean;
  /** the mesa region over a `w` x `h` plane (mesaRegion) */
  region(w: number, h: number, eligible: (x: number, y: number) => boolean): Uint8Array;
}

/** Canyon country is a river's canyon on a plateau broad enough for side gorges. */
export type CanyonKind = 'country' | 'gorge' | 'river';

/** A region's canyon, as planes over a rectangle of world tiles. */
export interface CanyonPlan {
  kind: CanyonKind;
  /** a world tile on the floor, about the middle of the canyon */
  at: readonly [number, number];
  /** the two world tiles the walled main floor runs between */
  ends: readonly [readonly [number, number], readonly [number, number]];
  /** what the plan's noise is drawn from */
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** 1 where the plateau may stand */
  ground: Uint8Array;
  /** 1 where the floor is cut into it */
  cut: Uint8Array;
  /** 1 on the buttes, which stand on the cut floor */
  butte: Uint8Array;
}

/** The regions are found on a grid of this many tiles. */
const COARSE = 4;
/** The most points of that grid a region has; a larger one has no canyon. */
const MOST = 5000;
/** The fewest points, and the fewest tiles across, of a region that may have a canyon. */
const LEAST = 40;
const ACROSS = 32;
/** The share of those regions that try for one. */
const SHARE = 1;
/** How far the plan's rectangle reaches past the region's points. */
const AROUND = 12;
/** The fewest tiles of plateau a canyon is cut into. */
const PLATEAU = 180;
/** The tiles of length, in one piece, a canyon's main floor has walls on both sides for. */
export const BOTH_BANKS = 10;
/** How deep high ground is to count as a wall. */
export const WALL_DEPTH = 3;
/** The widest floor between two walls that is a canyon's, the river in it included. */
export const FLOOR_MOST = 18;
/** The fewest tiles of floor between two walls, along a row, a column or down the screen. */
export const GAP = 3;
/** How wide a dry gorge's floor is, wall to wall. */
const GORGE = [5, 9] as const;
/** A plateau this wide, floor and walls, gets side gorges beside its river. */
const BROAD = 25;
/** Good water tiles this near each other are one stretch of river. */
const PIECE = 4;
/** A river this near the rim, or nearer, only touches its region. */
const RIM_RIVER = 5;
/** The courses tried for a gorge. */
const GORGE_TRIES = 2;
/** The dry tiles kept beside water, along either axis. */
export const BANK = 2;
/** And towards the camera, where high ground hides what lies behind it. */
export const BANK_NEAR = 3;

/**
 * The plans of the worlds met, by the region's grid points: a plan is costly and a map that grows
 * asks for it again.
 */
const worlds = new Map<string, Map<number, CanyonPlan | null>>();
const WORLDS = 4;

/**
 * The plans of every region with a point on the grid inside world tiles `x0`..`x1`, `y0`..`y1`.
 * `key` names the world: its seed and whatever else the answers of `g` hang on.
 */
export function canyonPlans(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  seed: number,
  key: string,
  g: CanyonWorld,
): CanyonPlan[] {
  let known = worlds.get(key);
  if (!known) {
    worlds.set(key, (known = new Map()));
    if (worlds.size > WORLDS) worlds.delete(worlds.keys().next().value!);
  }
  const out = new Set<CanyonPlan>();
  for (let j = Math.floor(y0 / COARSE); j * COARSE <= y1; j++)
    for (let i = Math.floor(x0 / COARSE); i * COARSE <= x1; i++) {
      let plan = known.get(pointKey(i, j));
      if (plan === undefined) plan = planRegion(i, j, seed, g, known);
      if (plan) out.add(plan);
    }
  return [...out];
}

const pointKey = (i: number, j: number) => j * 1048576 + i;

/** The region round grid point (`i`, `j`), planned, and noted in `known` for all its points. */
function planRegion(
  i: number,
  j: number,
  seed: number,
  g: CanyonWorld,
  known: Map<number, CanyonPlan | null>,
) {
  const is = (a: number, b: number) => {
    const x = a * COARSE;
    const y = b * COARSE;
    return g.hot(x, y) && g.mesa(x, y) && !g.keepOut(x, y);
  };
  if (!is(i, j)) {
    known.set(pointKey(i, j), null);
    return null;
  }
  const points: [number, number][] = [[i, j]];
  const seen = new Set([pointKey(i, j)]);
  for (let head = 0; head < points.length && points.length <= MOST; head++) {
    const [a, b] = points[head];
    for (const [c, d] of [
      [a - 1, b],
      [a + 1, b],
      [a, b - 1],
      [a, b + 1],
    ])
      if (!seen.has(pointKey(c, d)) && is(c, d)) {
        seen.add(pointKey(c, d));
        points.push([c, d]);
      }
  }
  let plan: CanyonPlan | null = null;
  if (points.length >= LEAST && points.length <= MOST) {
    let [left, top, right, bottom] = [i, j, i, j];
    let first = points[0];
    for (const p of points) {
      const [a, b] = p;
      [left, top] = [Math.min(left, a), Math.min(top, b)];
      [right, bottom] = [Math.max(right, a), Math.max(bottom, b)];
      if (b < first[1] || (b === first[1] && a < first[0])) first = p;
    }
    const roll = hash2(first[0], first[1], seed + 41);
    if (roll < SHARE && Math.max(right - left, bottom - top) * COARSE >= ACROSS)
      plan = planCanyon(
        points,
        { x: left * COARSE, y: top * COARSE },
        { x: right * COARSE, y: bottom * COARSE },
        1 + Math.floor(hash2(first[0], first[1], seed + 42) * 1e6),
        g,
      );
  }
  for (const [a, b] of points) known.set(pointKey(a, b), plan);
  return plan;
}

/** The desert climate, smoothed about as generation smooths it: two passes of a 5 x 5 majority. */
function smoothed(x0: number, y0: number, w: number, h: number, g: CanyonWorld) {
  let plane = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      // the noise is broad: one tile of four answers for all of them
      const i = y * w + x;
      if ((x0 + x) & 1 && x > 0) plane[i] = plane[i - 1];
      else if ((y0 + y) & 1 && y > 0) plane[i] = plane[i - w];
      else plane[i] = g.hot((x0 + x) & ~1, (y0 + y) & ~1) ? 1 : 0;
    }
  for (let pass = 0; pass < 2; pass++) {
    const next = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let n = 0;
        let all = 0;
        for (let b = Math.max(0, y - 2); b <= Math.min(h - 1, y + 2); b++)
          for (let a = Math.max(0, x - 2); a <= Math.min(w - 1, x + 2); a++, all++)
            n += plane[b * w + a];
        next[y * w + x] = 2 * n > all ? 1 : 0;
      }
    plane = next;
  }
  return plane;
}

/**
 * Whether the plateau may not stand on a tile for water beside it: BANK tiles along either axis,
 * BANK_NEAR where the tile would stand between the water and the camera (towards +x, +y).
 */
function banked(tx: number, ty: number, wet: (x: number, y: number) => boolean) {
  for (let y = ty - BANK_NEAR; y <= ty + BANK; y++)
    for (let x = tx - BANK_NEAR; x <= tx + BANK; x++) if (wet(x, y)) return true;
  return false;
}

/** A plane's tiles within `r` of a marked one, along either axis. */
function grown(mask: Uint8Array, w: number, h: number, r: number) {
  let plane = mask;
  for (let pass = 0; pass < r; pass++) {
    const next = plane.slice();
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (plane[i]) continue;
        const up = y > 0 ? -w : 0;
        const down = y < h - 1 ? w : 0;
        const back = x > 0 ? -1 : 0;
        const on = x < w - 1 ? 1 : 0;
        if (
          plane[i + up] |
          plane[i + down] |
          plane[i + back] |
          plane[i + on] |
          plane[i + up + back] |
          plane[i + up + on] |
          plane[i + down + back] |
          plane[i + down + on]
        )
          next[i] = 1;
      }
    plane = next;
  }
  return plane;
}

/** A point of a floor's course and the way it runs there. */
interface Point {
  x: number;
  y: number;
  dx: number;
  dy: number;
}

/** The planes a plan is made on. */
type Sheet = Pick<CanyonPlan, 'x' | 'y' | 'w' | 'h' | 'ground' | 'cut' | 'butte'>;

const high = (s: Sheet, i: number) => s.ground[i] === 1 && (!s.cut[i] || s.butte[i] === 1);

/** Marks the tiles of `plane` within `r` of world point (`px`, `py`). */
function disc(s: Sheet, plane: Uint8Array, px: number, py: number, r: number) {
  const k = Math.ceil(r);
  for (let y = Math.round(py) - k; y <= Math.round(py) + k; y++)
    for (let x = Math.round(px) - k; x <= Math.round(px) + k; x++) {
      const i = x - s.x;
      const j = y - s.y;
      if (i >= 0 && j >= 0 && i < s.w && j < s.h && Math.hypot(x - px, y - py) <= r)
        plane[j * s.w + i] = 1;
    }
}

/** A rectangle of world tiles that says where high ground stands. */
export interface Walls {
  x: number;
  y: number;
  w: number;
  h: number;
  /** whether tile `i` (`y * w + x` of the rectangle) is high ground */
  up(i: number): boolean;
}

const walls = (s: Sheet): Walls => ({ x: s.x, y: s.y, w: s.w, h: s.h, up: (i) => high(s, i) });

/** How far to the side of `p` a wall WALL_DEPTH deep begins, FLOOR_MOST at most; -1 for none. */
function wallAt(s: Walls, p: Point, side: number) {
  const nx = -p.dy * side;
  const ny = p.dx * side;
  let run = 0;
  for (let d = 0; d < FLOOR_MOST + WALL_DEPTH; d++) {
    const i = Math.round(p.x + nx * d) - s.x;
    const j = Math.round(p.y + ny * d) - s.y;
    const up = i >= 0 && j >= 0 && i < s.w && j < s.h && s.up(j * s.w + i);
    run = up ? run + 1 : 0;
    if (run === WALL_DEPTH) return d - WALL_DEPTH + 1;
  }
  return -1;
}

/** The floor across at `p`, wall to wall, where there are walls on both sides; else 0. */
function across(s: Walls, p: Point) {
  const a = wallAt(s, p, 1);
  const b = wallAt(s, p, -1);
  return a > 0 && b > 0 ? a + b - 1 : 0;
}

function planCanyon(
  points: readonly (readonly [number, number])[],
  from: { x: number; y: number },
  to: { x: number; y: number },
  id: number,
  g: CanyonWorld,
): CanyonPlan | null {
  const x = from.x - AROUND;
  const y = from.y - AROUND;
  const w = to.x - from.x + 2 * AROUND + 1;
  const h = to.y - from.y + 2 * AROUND + 1;
  const hot = smoothed(x, y, w, h, g);
  const region = g.region(
    w,
    h,
    (a, b) => hot[b * w + a] === 1 && g.mesa(x + a, y + b) && !g.keepOut(x + a, y + b),
  );
  // only round the region's own points, so no plan takes a neighbour's ground
  const mine = new Uint8Array(w * h);
  for (const [a, b] of points) mine[(b * COARSE - y) * w + a * COARSE - x] = 1;
  const near = grown(mine, w, h, COARSE + 2);
  const water = new Uint8Array(w * h);
  const outside = new Uint8Array(w * h);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const n = j * w + i;
      if (g.wet(x + i, y + j)) water[n] = 1;
      if (!region[n]) outside[n] = 1;
    }
  // a tile of plain at the foot of the region's edge, the banks, and clear of hills and washes
  const fringe = grown(outside, w, h, 1);
  const wet = (a: number, b: number) =>
    a >= 0 && b >= 0 && a < w && b < h && water[b * w + a] === 1;
  const ground = new Uint8Array(w * h);
  let tiles = 0;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const n = j * w + i;
      const wx = x + i;
      const wy = y + j;
      // (of a massif only the heart counts against the plan: its rim is mostly flat)
      if (fringe[n] || !near[n] || banked(i, j, wet) || g.massif(wx, wy)) continue;
      if (g.wash(wx, wy) || g.wash(wx, wy - 1) || g.wash(wx, wy + 1)) continue;
      ground[n] = 1;
      tiles++;
    }
  if (tiles < PLATEAU) return null;
  const s: Sheet = {
    x,
    y,
    w,
    h,
    ground,
    cut: new Uint8Array(w * h),
    butte: new Uint8Array(w * h),
  };

  // a river through the plateau with walls on both its banks makes the canyon; a gorge is cut
  // where there is none
  // the plateau as it will stand, before the banks are asked
  noPockets(s, water, outside);
  // (only the region's own water)
  const own = water.map((v, i) => v & region[i]);
  const river = riverFloor(walls(s), own);
  // a gorge where there is no river, or where the river only runs along the region's rim
  let gorge: ReturnType<typeof gorgeCut> = null;
  if (!river || rimward(river, s, outside) <= RIM_RIVER)
    for (let k = 0; !gorge && k < GORGE_TRIES; k++)
      gorge = gorgeCut(s, water, outside, id + 7919 * k);
  if (gorge) return { ...gorge, kind: 'gorge', id };
  if (!river) return null;
  const kind: CanyonKind = sideGorges(s, water, own, outside, river, id) ? 'country' : 'river';
  return { kind, at: river.at, ends: farthest(river.points), id, ...s };
}

/** How far from the region's rim a river's walled floor lies, by its middle point. */
function rimward(river: River, s: Sheet, outside: Uint8Array) {
  const far = river.points.map((p) => {
    const i = p.x - s.x;
    const j = p.y - s.y;
    for (let r = 1; r <= RIM_RIVER + 1; r++)
      for (let b = Math.max(0, j - r); b <= Math.min(s.h - 1, j + r); b++)
        for (let a = Math.max(0, i - r); a <= Math.min(s.w - 1, i + r); a++)
          if (outside[b * s.w + a]) return r;
    return RIM_RIVER + 2;
  });
  far.sort((a, b) => a - b);
  return far[far.length >> 1];
}

/**
 * The dry gorge of the plateau `s`, cut into planes of its own, or null where no stretch of
 * BOTH_BANKS tiles is narrow, dry and walled.
 */
function gorgeCut(s: Sheet, water: Uint8Array, outside: Uint8Array, id: number) {
  const own: Sheet = { ...s, ground: s.ground.slice(), cut: s.cut.slice(), butte: s.butte.slice() };
  const course = dryCourse(own, id);
  if (!course) return null;
  noPockets(own, water, outside);
  const floor = longest(course.map((p) => gorgeWide(own, water, p)));
  // the course's points are half a tile apart
  if (floor.length < 2 * BOTH_BANKS) return null;
  const middle = course[floor.from + (floor.length >> 1)];
  const at = [Math.round(middle.x), Math.round(middle.y)] as const;
  const ends = farthest(course.slice(floor.from, floor.from + floor.length));
  return { ...own, at, ends };
}

/** The two tiles of `points` about the farthest apart. */
function farthest(points: readonly Point[]): CanyonPlan['ends'] {
  const from = (a: Point) =>
    points.reduce((best, p) =>
      Math.hypot(p.x - a.x, p.y - a.y) > Math.hypot(best.x - a.x, best.y - a.y) ? p : best,
    );
  const a = from(points[0]);
  const b = from(a);
  return [
    [Math.round(a.x), Math.round(a.y)],
    [Math.round(b.x), Math.round(b.y)],
  ];
}

/** Whether the floor at `p` is a dry gorge's: walls on both sides, narrow, and no water in it. */
function gorgeWide(sheet: Sheet, water: Uint8Array, p: Point) {
  const s = walls(sheet);
  const a = wallAt(s, p, 1);
  const b = wallAt(s, p, -1);
  if (a <= 0 || b <= 0 || a + b - 1 < GORGE[0] || a + b - 1 > GORGE[1]) return false;
  for (let d = -(b - 1); d < a; d++) {
    const i = Math.round(p.x - p.dy * d) - s.x;
    const j = Math.round(p.y + p.dx * d) - s.y;
    if (water[j * s.w + i]) return false;
  }
  return true;
}

/** The longest run of true in `is`. */
function longest(is: readonly boolean[]) {
  let from = 0;
  let length = 0;
  for (let i = 0, start = 0; i <= is.length; i++) {
    if (is[i]) continue;
    if (i - start > length) [from, length] = [start, i - start];
    start = i + 1;
  }
  return { from, length };
}

/** A river's floor between walls: its points, its length and a tile of its middle. */
export interface River {
  points: Point[];
  length: number;
  at: readonly [number, number];
}

/**
 * The longest stretch of river with walls on both banks and a floor FLOOR_MOST across at most, or
 * null where none is BOTH_BANKS tiles long. Good water tiles PIECE or fewer apart are one stretch.
 */
export function riverFloor(s: Walls, water: Uint8Array): River | null {
  const { w, h } = s;
  const good = new Map<number, Point>();
  for (let j = 5; j < h - 5; j++)
    for (let i = 5; i < w - 5; i++) {
      const n = j * w + i;
      if (!water[n]) continue;
      // the way the water round the tile spreads
      let xx = 0;
      let yy = 0;
      let xy = 0;
      let count = 0;
      for (let b = -5; b <= 5; b++)
        for (let a = -5; a <= 5; a++) {
          if (!water[n + b * w + a]) continue;
          xx += a * a;
          yy += b * b;
          xy += a * b;
          count++;
        }
      // a lake is no river
      if (count > 45) continue;
      const turn = 0.5 * Math.atan2(2 * xy, xx - yy);
      // the normal of so crooked a line is rough: a little to either side of it will do
      for (const lean of [0, 0.5, -0.5]) {
        const p = { x: s.x + i, y: s.y + j, dx: Math.cos(turn + lean), dy: Math.sin(turn + lean) };
        const wide = across(s, p);
        if (!wide || wide > FLOOR_MOST) continue;
        good.set(n, p);
        break;
      }
    }
  let best: Point[] = [];
  let length = 0;
  const seen = new Set<number>();
  for (const start of good.keys()) {
    if (seen.has(start)) continue;
    const piece = [start];
    seen.add(start);
    for (let head = 0; head < piece.length; head++)
      for (let b = -PIECE; b <= PIECE; b++)
        for (let a = -PIECE; a <= PIECE; a++) {
          const n = piece[head] + b * w + a;
          if (good.has(n) && !seen.has(n)) {
            seen.add(n);
            piece.push(n);
          }
        }
    const points = piece.map((n) => good.get(n)!);
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const span = Math.hypot(
      Math.max(...xs) - Math.min(...xs) + 1,
      Math.max(...ys) - Math.min(...ys) + 1,
    );
    if (span > length) [best, length] = [points, span];
  }
  if (length < BOTH_BANKS) return null;
  const middle = best[best.length >> 1];
  return { points: best, length, at: [middle.x, middle.y] };
}

/**
 * The side gorges of a broad plateau beside its river, 4 to 5 tiles wide and 5 to 14 long, one to
 * three of them, and a butte where the first meets the floor. A cut stays only if the river keeps
 * its walls. Says whether any was cut.
 */
function sideGorges(
  s: Sheet,
  water: Uint8Array,
  own: Uint8Array,
  outside: Uint8Array,
  river: River,
  id: number,
): boolean {
  const roll = (k: number) => hash2(id, k, 4113);
  /** The plateau from `from` tiles to the side of `p` on, without a break. */
  const depth = (p: Point, side: number, from: number) => {
    let d = 0;
    for (; d < 40; d++) {
      const i = Math.round(p.x - p.dy * side * (from + d)) - s.x;
      const j = Math.round(p.y + p.dx * side * (from + d)) - s.y;
      if (!(i >= 0 && j >= 0 && i < s.w && j < s.h && high(s, j * s.w + i))) break;
    }
    return d;
  };
  const keep = (draw: () => void) => {
    const cut = s.cut.slice();
    const butte = s.butte.slice();
    const ground = s.ground.slice();
    draw();
    noPockets(s, water, outside);
    if (riverFloor(walls(s), own)) return true;
    s.ground.set(ground);
    s.cut.set(cut);
    s.butte.set(butte);
    return false;
  };
  const many = 1 + Math.floor(roll(0) * 3);
  const mouths: Point[] = [];
  let side = roll(1) < 0.5 ? -1 : 1;
  let butte = false;
  for (let k = 0; k < 40 && mouths.length < many; k++) {
    const p = river.points[Math.floor(roll(10 + k) * river.points.length)];
    if (mouths.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 11)) continue;
    const a = wallAt(walls(s), p, side);
    const b = wallAt(walls(s), p, -side);
    if (a <= 0 || b <= 0) continue;
    const deep = depth(p, side, a);
    if (a + b - 1 + deep + depth(p, -side, b) < BROAD || deep < 9) continue;
    const length = Math.min(5 + 9 * roll(60 + k), deep - 4);
    const wide = 2 + 0.5 * roll(110 + k);
    const lean = 0.7 * (roll(160 + k) - 0.5);
    const at = (t: number, along: number) => [
      p.x - p.dy * side * t + p.dx * along,
      p.y + p.dx * side * t + p.dy * along,
    ];
    const made = keep(() => {
      for (let t = 0; t <= a + length; t += 0.5) {
        const bend = lean * t + 3.5 * (valueNoise(t / 5, k + 0.5, id + 3) - 0.5);
        const [px, py] = at(t, bend);
        disc(s, s.cut, px, py, wide);
      }
    });
    if (!made) continue;
    mouths.push(p);
    const r = 1.6 + 0.6 * roll(210 + k);
    if (!butte && deep >= 2 * r + 11)
      butte = keep(() => {
        const [px, py] = at(a + r + 2, 0);
        disc(s, s.cut, px, py, r + 5);
        disc(s, s.butte, px, py, r);
      });
    side = -side;
  }
  return mouths.length > 0;
}

/** A way for a floor through the plateau: `v` across at each tile `u` along from `u0`. */
interface Way {
  ax: number;
  ay: number;
  u0: number;
  v: number[];
  /** the tiles of length with plateau enough on both sides */
  good: number;
}

/** How far to each side of a floor's edge the plateau counts for its way. */
const SHOULDER = 7;

/**
 * The way along the direction `turn` that keeps the most plateau on its poorer side, found over its
 * whole length at once: it shifts across by a tile a tile at most, and not without reason.
 */
function wayAlong(s: Sheet, turn: number, half: number, mx: number, my: number): Way | null {
  const { w, h, ground } = s;
  const ax = Math.cos(turn);
  const ay = Math.sin(turn);
  const span = Math.ceil(Math.hypot(w, h));
  const tile = (u: number, v: number) => {
    const i = Math.round(mx + u * ax - v * ay);
    const j = Math.round(my + u * ay + v * ax);
    return i >= 0 && j >= 0 && i < w && j < h ? ground[j * w + i] : 0;
  };
  // the stretch of u with plateau in it
  let low = span;
  let up = -span;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++)
      if (ground[j * w + i]) {
        const u = Math.round((i - mx) * ax + (j - my) * ay);
        low = Math.min(low, u);
        up = Math.max(up, u);
      }
  const wide = 2 * span + 1;
  const length = up - low + 1;
  if (length < BOTH_BANKS) return null;
  const from = new Int16Array(length * wide);
  const fair = new Uint8Array(length * wide);
  let best = new Float64Array(wide);
  const edge = Math.ceil(half);
  for (let k = 0; k < length; k++) {
    const u = low + k;
    const column = new Uint8Array(wide);
    for (let c = 0; c < wide; c++) column[c] = tile(u, c - span);
    /** The wall beyond a floor's edge at `c`, to the side `dir`: its depth, SHOULDER at most. */
    const wall = (c: number, dir: number) => {
      let d = 1;
      while (d <= 3 && !column[c + dir * d]) d++;
      let deep = 0;
      while (deep < SHOULDER && column[c + dir * (d + deep)]) deep++;
      return deep;
    };
    const next = new Float64Array(wide);
    for (let c = 0; c < wide; c++) {
      const poorer = Math.min(wall(c - edge, -1), wall(c + edge, 1));
      fair[k * wide + c] = poorer >= WALL_DEPTH ? 1 : 0;
      let most = best[c];
      let step = 0;
      if (c > 0 && best[c - 1] - 0.3 > most) [most, step] = [best[c - 1] - 0.3, -1];
      if (c < wide - 1 && best[c + 1] - 0.3 > most) [most, step] = [best[c + 1] - 0.3, 1];
      from[k * wide + c] = step;
      next[c] = most + poorer;
    }
    best = next;
  }
  let c = 0;
  for (let k = 1; k < wide; k++) if (best[k] > best[c]) c = k;
  const v: number[] = new Array(length);
  let good = 0;
  for (let k = length - 1; k >= 0; k--) {
    v[k] = c - span;
    good += fair[k * wide + c];
    c += from[k * wide + c];
  }
  // the ends past the last wall run straight on: no hunting about in the plain
  return { ax, ay, u0: low, v, good };
}

/**
 * Cuts a narrow winding floor through the plateau where it has the most ground on both sides, from
 * the plain on one side to the plain on the other. Returns its course, or null where no way has
 * walls for long enough.
 */
function dryCourse(s: Sheet, id: number): Point[] | null {
  const { w, h, ground } = s;
  const roll = (k: number) => hash2(id, k, 4112);
  let n = 0;
  let mx = 0;
  let my = 0;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++)
      if (ground[j * w + i]) {
        n++;
        mx += i;
        my += j;
      }
  mx /= n;
  my /= n;
  const about = 3.2;
  let way: Way | null = null;
  for (let k = 0; k < 8; k++) {
    const next = wayAlong(s, ((k + roll(1)) / 8) * Math.PI, about, mx, my);
    if (next && (!way || next.good > way.good)) way = next;
  }
  // the floor as it is cut is asked again: the count here is a first sieve
  if (!way || way.good < BOTH_BANKS - 2) return null;
  const { ax, ay, u0, v } = way;
  const low = u0;
  const up = u0 + v.length - 1;
  const phase = roll(2) * 6.28;
  const wave = 0.16 + 0.08 * roll(3);
  /** The way across at `u`: the found one smoothed, with a small wander of its own. */
  const across = (u: number) => {
    let sum = 0;
    for (let d = -3; d <= 3; d++)
      sum += v[Math.max(0, Math.min(v.length - 1, Math.round(u - u0) + d))];
    return (
      sum / 7 + 0.7 * Math.sin(u * wave + phase) + 1.6 * (valueNoise(u / 8, 0.5, id + 1) - 0.5)
    );
  };
  const at = (u: number, t: number) => [s.x + mx + u * ax - t * ay, s.y + my + u * ay + t * ax];
  const course: Point[] = [];
  for (let u = low - 8; u <= up + 8; u += 0.5) {
    const [px, py] = at(u, across(u));
    const [qx, qy] = at(u + 1, across(u + 1));
    const len = Math.hypot(qx - px, qy - py);
    const dx = (qx - px) / len;
    const dy = (qy - py) / len;
    // a wall on the camera's side hides floor: a tile more where the floor runs across the screen
    const half =
      2.7 + 0.6 * valueNoise(u / 7, 0.5, id + 2) + 0.5 * Math.abs(dx - dy) * Math.SQRT1_2;
    disc(s, s.cut, px, py, half);
    if (u >= low && u <= up) course.push({ x: px, y: py, dx, dy });
  }
  return course;
}

/** Plateau pieces of fewer tiles than this are cut away. */
const CRUMB = 40;
/** A dry pocket of floor of no more tiles than this is filled; a larger one gets a way out. */
const POCKET = 90;

/**
 * Cuts away the plateau's crumbs, and leaves no floor shut in: a small dry pocket becomes plateau,
 * any other gets a way 5 tiles wide to the floor outside.
 */
function noPockets(s: Sheet, water: Uint8Array, outside: Uint8Array) {
  const { w, h } = s;
  const size = w * h;
  const sides = (k: number, f: (n: number) => void) => {
    const x = k % w;
    if (x > 0) f(k - 1);
    if (x < w - 1) f(k + 1);
    if (k >= w) f(k - w);
    if (k + w < size) f(k + w);
  };
  /** The piece of tiles that are `is` round the tiles of `start`, marked in `seen`. */
  const piece = (start: number[], is: (n: number) => boolean, seen: Uint8Array) => {
    const out = [...start];
    for (const n of start) seen[n] = 1;
    for (let head = 0; head < out.length; head++)
      sides(out[head], (n) => {
        if (!seen[n] && is(n)) {
          seen[n] = 1;
          out.push(n);
        }
      });
    return out;
  };
  const seen = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    if (seen[i] || !high(s, i)) continue;
    const tiles = piece([i], (n) => high(s, n), seen);
    if (tiles.length < CRUMB) for (const n of tiles) s.ground[n] = 0;
  }
  // the gaps are widened here too, so the walls are asked about as they will stand
  const stand = new Uint8Array(size);
  for (let i = 0; i < size; i++) if (high(s, i)) stand[i] = 1;
  const wide = widened(stand, w, h);
  for (let i = 0; i < size; i++) if (stand[i] && !wide[i]) s.ground[i] = 0;
  const open = new Uint8Array(size);
  const edge: number[] = [];
  for (let i = 0; i < size; i++) if (outside[i] && !high(s, i)) edge.push(i);
  piece(edge, (n) => !high(s, n), open);
  for (let i = 0; i < size; i++) {
    if (open[i] || high(s, i)) continue;
    const pocket = piece([i], (n) => !high(s, n) && !open[n], new Uint8Array(size));
    if (pocket.length <= POCKET && pocket.every((n) => !water[n] && s.ground[n])) {
      for (const n of pocket) {
        s.cut[n] = 0;
        open[n] = 1;
      }
      continue;
    }
    // the shortest way from the pocket to the floor already open
    const back = new Int32Array(size).fill(-1);
    const queue = [...pocket];
    for (const n of pocket) back[n] = n;
    let end = -1;
    for (let head = 0; head < queue.length && end < 0; head++) {
      const k = queue[head];
      sides(k, (n) => {
        if (back[n] >= 0) return;
        back[n] = k;
        queue.push(n);
        if (open[n] && !high(s, n)) end = n;
      });
    }
    for (let k = end; k >= 0 && back[k] !== k; k = back[k]) {
      const px = s.x + (k % w);
      const py = s.y + Math.floor(k / w);
      disc(s, s.cut, px, py, 2.6);
      s.butte[k] = 0;
    }
    piece(pocket, (n) => !high(s, n) && !open[n], open);
  }
}

/** What the tiles of a window ask of their surroundings. */
export interface CanyonTiles {
  /** whether the plateau may rise on the tile: mesa, back from the edge, no hill, no wash */
  free(wx: number, wy: number): boolean;
  water(wx: number, wy: number): boolean;
}

/** How far round a tile its level reads the floor. */
const RIM = 5;
/** And how much further the widening of gaps and of steps may carry. */
const SETTLE = 4;
/** How far canyonLevels reads `free` and `water` round the window it answers for. */
export const CANYON_READ = RIM + SETTLE + BANK_NEAR + 1;

/**
 * The plateaus' levels on the world tiles of the `w` x `h` window from (`x0`, `y0`): 0 where the
 * floor is. `walls` are the levels of the two steps, the lower first.
 */
export function canyonLevels(
  x0: number,
  y0: number,
  w: number,
  h: number,
  plans: readonly CanyonPlan[],
  walls: readonly [number, number],
  g: CanyonTiles,
): Uint8Array {
  const out = new Uint8Array(w * h);
  // the plateau on the window and RIM + 1 tiles round it
  const m = RIM + SETTLE;
  const near = plans.filter(
    (p) => p.x < x0 + w + m && p.y < y0 + h + m && p.x + p.w > x0 - m && p.y + p.h > y0 - m,
  );
  if (!near.length) return out;
  const bw = w + 2 * m;
  const bh = h + 2 * m;
  const up = new Uint8Array(bw * bh);
  const butte = new Uint8Array(bw * bh);
  // the plan whose noise a tile's terrace is drawn from
  const owner = new Int32Array(bw * bh);
  const wet = new Map<number, boolean>();
  const water = (wx: number, wy: number) => {
    const k = wy * 65536 + wx;
    let v = wet.get(k);
    if (v === undefined) wet.set(k, (v = g.water(wx, wy)));
    return v;
  };
  for (let j = 0; j < bh; j++)
    for (let i = 0; i < bw; i++) {
      const wx = x0 - m + i;
      const wy = y0 - m + j;
      let ground: CanyonPlan | null = null;
      let cut = false;
      let on = false;
      for (const p of near) {
        const a = wx - p.x;
        const b = wy - p.y;
        if (a < 0 || b < 0 || a >= p.w || b >= p.h) continue;
        const n = b * p.w + a;
        // the one with the lowest id, whatever the order the plans come in
        if (p.ground[n] && (!ground || p.id < ground.id)) ground = p;
        if (p.cut[n]) cut = true;
        if (p.butte[n]) on = true;
      }
      const n = j * bw + i;
      if (!ground || (cut && !on) || banked(wx, wy, water) || !g.free(wx, wy)) continue;
      up[n] = 1;
      owner[n] = ground.id;
      if (on) butte[n] = 1;
    }
  const low = widened(up, bw, bh);
  const tall = new Uint8Array(bw * bh);
  for (let j = RIM; j < bh - RIM; j++)
    for (let i = RIM; i < bw - RIM; i++) {
      const n = j * bw + i;
      if (!low[n]) continue;
      // 1 to 3 tiles of terrace: the step between two walls is 2 tiles wide or more
      const t = fbm((x0 - m + i) / 10, (y0 - m + j) / 10, owner[n] + 7, 2);
      const terrace = butte[n] || t < 0.5 ? 1 : t < 0.63 ? 2 : 3;
      const need = 1 + terrace;
      let deep = true;
      for (let b = -need; deep && b <= need; b++)
        for (let a = -need; deep && a <= need; a++)
          if (a * a + b * b <= need * need && !low[n + b * bw + a]) deep = false;
      if (deep) tall[n] = 1;
    }
  const top = stepped(low, thick(tall, bw, bh), bw, bh);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const n = (y + m) * bw + x + m;
      if (low[n]) out[y * w + x] = top[n] ? walls[0] + walls[1] : walls[0];
    }
  return out;
}

/** How far round its window hillLevels reads. */
const HILL_READ = 10;

/**
 * The levels of the mesa's own hills on the world tiles of the window, in tables' steps: `hill` is
 * 0 off a hill, 1 where the foot of a table may rise, 2 where its upper step may too. As the
 * canyons' walls, and giving way to them (`wall`), but every rule is applied once, not until nothing changes: a hill may run on
 * for ever, and a tile's level must not hang on how much of it the window holds.
 */
export function hillLevels(
  x0: number,
  y0: number,
  w: number,
  h: number,
  walls: readonly [number, number],
  hill: (wx: number, wy: number) => 0 | 1 | 2,
  wall: (wx: number, wy: number) => boolean,
): Uint8Array {
  const m = HILL_READ;
  const bw = w + 2 * m;
  const bh = h + 2 * m;
  const of = new Uint8Array(bw * bh);
  for (let j = 0; j < bh; j++)
    for (let i = 0; i < bw; i++) of[j * bw + i] = hill(x0 - m + i, y0 - m + j);
  const mask = thick(
    of.map((v) => (v ? 1 : 0)),
    bw,
    bh,
  );
  // a hill gives way where floor under GAP wide would lie between it and a canyon's wall
  const walls2 = new Uint8Array(bw * bh);
  for (let j = 0; j < bh; j++)
    for (let i = 0; i < bw; i++) walls2[j * bw + i] = wall(x0 - m + i, y0 - m + j) ? 1 : 0;
  const single = apart(mask, bw, bh);
  for (const s of [1, -1, bw, -bw, bw + 1, -bw - 1])
    for (let n = 0; n < mask.length; n++) {
      if (!single[n] || walls2[n] || walls2[n + s]) continue;
      for (let d = 2; d <= GAP; d++)
        if (walls2[n + d * s]) {
          single[n] = 0;
          break;
        }
    }
  const low = thick(single, bw, bh);
  const tall = new Uint8Array(bw * bh);
  for (let j = 2; j < bh - 2; j++)
    for (let i = 2; i < bw - 2; i++) {
      const n = j * bw + i;
      if (!low[n] || of[n] !== 2) continue;
      // one tile of terrace, as a butte has
      let deep = true;
      for (let b = -2; deep && b <= 2; b++)
        for (let a = -2; deep && a <= 2; a++)
          if (a * a + b * b <= 4 && !low[n + b * bw + a]) deep = false;
      if (deep) tall[n] = 1;
    }
  const top = thick(tall, bw, bh);
  const cut = thick(treads(low, top, bw, bh), bw, bh);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const n = (y + m) * bw + x + m;
      if (low[n]) out[y * w + x] = cut[n] ? walls[0] + walls[1] : walls[0];
    }
  return out;
}

/** Whether a canyon's floor or its river's bank lies on the tile: no hill rises there. */
export function onFloor(
  plans: readonly CanyonPlan[],
  wx: number,
  wy: number,
  water: (x: number, y: number) => boolean,
) {
  let ground = false;
  let cut = false;
  let on = false;
  for (const p of plans) {
    const a = wx - p.x;
    const b = wy - p.y;
    if (a < 0 || b < 0 || a >= p.w || b >= p.h) continue;
    const n = b * p.w + a;
    if (p.ground[n]) ground = true;
    if (p.cut[n]) cut = true;
    if (p.butte[n]) on = true;
  }
  return ground && ((cut && !on) || banked(wx, wy, water));
}

/**
 * The high ground of `mask`, nothing of it one tile thin, and no gap of floor narrower than GAP
 * between two walls of it, along a row, a column or down the screen: such walls would run into one
 * another in the picture, and the near one would hide the floor. A narrower gap is widened at the
 * side nearer the camera.
 */
function widened(mask: Uint8Array, w: number, h: number) {
  let out = thick(mask, w, h);
  for (;;) {
    const next = apart(out, w, h);
    if (next.every((v, i) => v === out[i])) return out;
    out = thick(next, w, h);
  }
}

/** `mask` with the far wall of every gap of floor narrower than GAP taken away. */
function apart(mask: Uint8Array, w: number, h: number) {
  const next = mask.slice();
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
    [1, 1],
  ])
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (!mask[y * w + x]) continue;
        for (let d = 1; d <= GAP; d++) {
          const a = x + dx * d;
          const b = y + dy * d;
          if (a >= w || b >= h) break;
          if (!mask[b * w + a]) continue;
          // a wall again, and floor between: the far end of the gap gives way
          if (d > 1) next[b * w + a] = 0;
          break;
        }
      }
  return next;
}

/**
 * The upper step of the walls, `top`, cut back where the step below it would be one tile wide: a
 * tile of the lower step with the floor on one side of it and the upper on the other.
 */
function stepped(low: Uint8Array, top: Uint8Array, w: number, h: number) {
  let out = top;
  for (;;) {
    const next = treads(low, out, w, h);
    if (next.every((v, i) => v === out[i])) return out;
    out = thick(next, w, h);
  }
}

/** `top` with the upper tile taken away wherever the step below it is one tile wide. */
function treads(low: Uint8Array, top: Uint8Array, w: number, h: number) {
  const next = top.slice();
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const n = y * w + x;
      if (!low[n] || top[n]) continue;
      for (const d of [1, -1, w, -w]) if (top[n + d] && !low[n - d]) next[n + d] = 0;
    }
  return next;
}

/** The tiles of `mask` that lie in a 2 x 2 block of it: nothing one tile thin. */
function thick(mask: Uint8Array, w: number, h: number) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h - 1; y++)
    for (let x = 0; x < w - 1; x++) {
      const i = y * w + x;
      if (mask[i] & mask[i + 1] & mask[i + w] & mask[i + w + 1])
        out[i] = out[i + 1] = out[i + w] = out[i + w + 1] = 1;
    }
  return out;
}

/** Whether a plan's plateau comes within `r` tiles of world tile (`wx`, `wy`). */
export function onCanyon(p: CanyonPlan, wx: number, wy: number, r: number) {
  for (let b = -r; b <= r; b += r || 1)
    for (let a = -r; a <= r; a += r || 1) {
      const i = wx + a - p.x;
      const j = wy + b - p.y;
      if (i >= 0 && j >= 0 && i < p.w && j < p.h && p.ground[j * p.w + i]) return true;
    }
  return false;
}
