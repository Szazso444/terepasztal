import { hash2 } from '../engine/rng';
import { fbm, valueNoise } from './noise';

/**
 * The canyons of the mesa. A broad mesa region that has one is a plateau over nearly all of it,
 * standing in two steps back from the region's edge, and the canyon is cut into it:
 *
 * - canyon country: a broad winding floor with side gorges and a butte or two where it widens;
 * - a dry gorge: one narrower floor;
 * - a river canyon: where a river runs through the plateau with high ground on both banks.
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

export type CanyonKind = 'country' | 'gorge' | 'river';

/** A region's canyon, as planes over a rectangle of world tiles. */
export interface CanyonPlan {
  kind: CanyonKind;
  /** a world tile on the floor, about the middle of the canyon */
  at: readonly [number, number];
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
const LEAST = 60;
const ACROSS = 40;
/** The share of those regions that try for one. */
const SHARE = 1;
/** How far the plan's rectangle reaches past the region's points. */
const AROUND = 16;
/** The fewest tiles of plateau a canyon is cut into. */
const PLATEAU = 250;
/** How far past a floor's edge a wall may begin and still be the canyon's. */
const REACH = 2.5;
/** A plateau of this many tiles has room for a dry cut beside a river. */
const BROAD = 1100;
/** The tiles of length with walls on both sides a canyon needs, and how deep a wall is. */
export const BOTH_BANKS = 14;
export const WALL_DEPTH = 4;
/** The dry tiles kept beside water, along either axis. */
export const BANK = 2;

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
    for (let x = 0; x < w; x++) plane[y * w + x] = g.hot(x0 + x, y0 + y) ? 1 : 0;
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

/** A point of a floor's course, the way it runs there and how far the floor reaches from it. */
interface Point {
  x: number;
  y: number;
  dx: number;
  dy: number;
  half: number;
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

/** Whether a wall WALL_DEPTH deep stands across the floor from `p`, to the side `side`. */
function walled(s: Sheet, p: Point, side: number) {
  const nx = -p.dy * side;
  const ny = p.dx * side;
  const at = (d: number) => {
    const i = Math.round(p.x + nx * d) - s.x;
    const j = Math.round(p.y + ny * d) - s.y;
    return i >= 0 && j >= 0 && i < s.w && j < s.h && high(s, j * s.w + i);
  };
  // the wall starts near where the floor ends, not across a plain
  let run = 0;
  for (let d = 0; d <= p.half + REACH + WALL_DEPTH; d++) {
    run = at(d) ? run + 1 : 0;
    if (run === WALL_DEPTH) return true;
    if (!run && d > p.half + REACH) break;
  }
  return false;
}

const bothBanks = (s: Sheet, p: Point) => walled(s, p, 1) && walled(s, p, -1);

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
  // the plain at the foot of the plateau, BANK tiles from water, and clear of hills and washes
  const fringe = grown(outside, w, h, 2);
  const banks = grown(water, w, h, BANK);
  const ground = new Uint8Array(w * h);
  let tiles = 0;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const n = j * w + i;
      const wx = x + i;
      const wy = y + j;
      // (of a massif only the heart counts against the plan: its rim is mostly flat)
      if (fringe[n] || banks[n] || !near[n] || g.massif(wx, wy)) continue;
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
  const roll = (k: number) => hash2(id, k, 4111);

  // a river through the plateau with walls on both its banks makes the canyon
  const banked = riverBanks(s, water, region);
  const river = banked && banked.length >= BOTH_BANKS ? banked : null;
  // canyon country is the base form: a broad plateau takes a dry cut beside its river as often as
  // not, a narrow one is the river's
  let found: [CanyonKind, readonly [number, number]] | null = null;
  if (!river || (tiles >= BROAD && roll(6) < 0.6)) {
    const tries: CanyonKind[] = roll(0) < 0.3 ? ['gorge'] : ['country', 'gorge'];
    for (const t of tries) {
      s.cut.fill(0);
      s.butte.fill(0);
      const good = dryCourse(s, t, id)?.filter((p) => bothBanks(s, p)) ?? [];
      // the course's points are half a tile apart
      if (good.length / 2 < BOTH_BANKS) continue;
      // and does not take the walls of the river's canyon
      if (river && (riverBanks(s, water, region)?.length ?? 0) < BOTH_BANKS) continue;
      const middle = good[Math.floor(good.length / 2)];
      found = [t, [Math.round(middle.x), Math.round(middle.y)]];
      break;
    }
  }
  if (!found && river) {
    s.cut.fill(0);
    s.butte.fill(0);
    found = ['river', river.at];
  }
  if (!found) return null;
  const [kind, at] = found;
  noPockets(s, water, outside);
  return { kind, at, id, ...s };
}

/** The length of river with walls on both banks, in tiles, and a tile of it. */
function riverBanks(s: Sheet, water: Uint8Array, region: Uint8Array) {
  const { w, h } = s;
  const good: [number, number][] = [];
  for (let j = 5; j < h - 5; j++)
    for (let i = 5; i < w - 5; i++) {
      const n = j * w + i;
      if (!water[n] || !region[n]) continue;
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
      const p = { x: s.x + i, y: s.y + j, dx: Math.cos(turn), dy: Math.sin(turn), half: 4 };
      if (bothBanks(s, p)) good.push([p.x, p.y]);
    }
  if (!good.length) return null;
  // a river is about two tiles wide
  return { length: good.length / 2, at: good[Math.floor(good.length / 2)] };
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
 * Cuts a winding floor through the plateau where it has the most ground on both sides, from the
 * plain on one side to the plain on the other, with the side gorges and buttes of canyon country.
 * Returns the main floor's course, or null where no way has walls for long enough.
 */
function dryCourse(s: Sheet, kind: CanyonKind, id: number): Point[] | null {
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
  const about = kind === 'gorge' ? 3.2 : 3.8;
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
  const plateau = (u: number, t: number) => {
    const [px, py] = at(u, t);
    const i = Math.round(px) - s.x;
    const j = Math.round(py) - s.y;
    return i >= 0 && j >= 0 && i < w && j < h && ground[j * w + i] === 1;
  };

  const half = (u: number) => {
    const t = valueNoise(u / 7, 0.5, id + 2);
    return kind === 'gorge' ? 2.7 + 0.8 * t : 3.5 + 1.2 * t;
  };
  const point = (u: number, r = half(u)): Point => {
    const [px, py] = at(u, across(u));
    const [qx, qy] = at(u + 1, across(u + 1));
    const len = Math.hypot(qx - px, qy - py);
    const dx = (qx - px) / len;
    const dy = (qy - py) / len;
    // a wall on the camera's side hides floor: a tile more where the floor runs across the screen
    return { x: px, y: py, dx, dy, half: r + 0.5 * Math.abs(dx - dy) * Math.SQRT1_2 };
  };
  const course: Point[] = [];
  for (let u = low - 8; u <= up + 8; u += 0.5) {
    const p = point(u);
    disc(s, s.cut, p.x, p.y, p.half);
    if (u >= low && u <= up) course.push(p);
  }
  if (kind !== 'country') return course;

  /** Keeps what `draw` cuts only if the floor still has its walls for long enough. */
  const keep = (draw: () => void) => {
    const cut = s.cut.slice();
    const butte = s.butte.slice();
    draw();
    // the course's points are half a tile apart
    if (course.filter((p) => bothBanks(s, p)).length >= 2 * BOTH_BANKS) return true;
    s.cut.set(cut);
    s.butte.set(butte);
    return false;
  };
  // buttes stand where the floor can widen round them: a pass 5 or more on either side
  const most = 1 + Math.floor(roll(4) * 3);
  const buttes: number[] = [];
  for (let k = 0; k < 16 && buttes.length < most; k++) {
    const u = low + (up - low) * (0.1 + 0.8 * roll(10 + k));
    const r = 1.6 + 0.7 * roll(40 + k);
    if (buttes.some((b) => Math.abs(b - u) < 16)) continue;
    const wide = keep(() => {
      for (let t = -10; t <= 10; t += 0.5) {
        const p = point(u + t, (r + 5) * Math.exp(-((t / 7) ** 4)));
        disc(s, s.cut, p.x, p.y, p.half);
      }
      const p = point(u);
      disc(s, s.butte, p.x, p.y, r);
    });
    if (wide) buttes.push(u);
  }
  // side gorges from either side in turn, where there is plateau for them to reach into
  let side = roll(5) < 0.5 ? -1 : 1;
  let last = low - 100;
  for (let k = 0; k < 24; k++) {
    const u = low + (up - low) * roll(60 + k);
    const length = 5 + 7 * roll(90 + k);
    const mid = across(u);
    const start = half(u);
    if (Math.abs(u - last) < 12 || !plateau(u, mid + side * (start + length + 2))) continue;
    const lean = 0.8 * (roll(120 + k) - 0.5);
    const wide = 2.1 + 0.4 * roll(150 + k);
    const made = keep(() => {
      for (let t = 0; t <= start + length; t += 0.5) {
        const bend = 3.5 * (valueNoise(t / 5, k + 0.5, id + 3) - 0.5);
        const [px, py] = at(u + lean * t + bend, mid + side * t);
        disc(s, s.cut, px, py, wide);
      }
    });
    if (!made) continue;
    last = u;
    side = -side;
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
/** How far canyonLevels reads `free` and `water` round the window it answers for. */
export const CANYON_READ = RIM + 1 + BANK + 1;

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
  const m = RIM + 1;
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
      if (!ground || (cut && !on) || !g.free(wx, wy)) continue;
      // a river canyon's banks are 2 dry tiles or 3, the breadth changing along it
      const bank =
        ground.kind === 'river' && valueNoise(wx / 6, wy / 6, ground.id + 5) > 0.5
          ? BANK + 1
          : BANK;
      let dry = true;
      for (let b = -bank; dry && b <= bank; b++)
        for (let a = -bank; dry && a <= bank; a++) if (water(wx + a, wy + b)) dry = false;
      if (!dry) continue;
      const n = j * bw + i;
      up[n] = 1;
      owner[n] = ground.id;
      if (on) butte[n] = 1;
    }
  const low = thick(up, bw, bh);
  const tall = new Uint8Array(bw * bh);
  for (let j = RIM; j < bh - RIM; j++)
    for (let i = RIM; i < bw - RIM; i++) {
      const n = j * bw + i;
      if (!low[n]) continue;
      // 0 where the terrace is missing, else 1 to 3 tiles of it
      const t = fbm((x0 - m + i) / 10, (y0 - m + j) / 10, owner[n] + 7, 2);
      const terrace = butte[n] ? 1 : t < 0.37 ? 0 : t < 0.5 ? 1 : t < 0.63 ? 2 : 3;
      const need = 1 + terrace;
      const k = Math.floor(need);
      let deep = true;
      for (let b = -k; deep && b <= k; b++)
        for (let a = -k; deep && a <= k; a++)
          if (a * a + b * b <= need * need && !low[n + b * bw + a]) deep = false;
      if (deep) tall[n] = 1;
    }
  const top = thick(tall, bw, bh);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const n = (y + m) * bw + x + m;
      if (low[n]) out[y * w + x] = top[n] ? walls[0] + walls[1] : walls[0];
    }
  return out;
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
