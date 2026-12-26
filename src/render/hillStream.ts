import { DIR_DX, DIR_DY, type Dir } from '../engine/iso';
import { Terrain } from '../world/tiles';
import { Headwater, MELT_BIT, headwaterOf } from '../world/waterfalls';
import { landscapeNoise, type LandscapeMap } from './landscapeModel';

/**
 * A stream in high ground: one ribbon of water of nearly one width from its source to the low
 * country. Its place in every tile it runs through is told along its course, `s` from the edge it
 * comes in by to the edge it leaves by and `q` across it, round the bends too, so what lies on the
 * water and what moves on it (waterMotion.ts) runs on from tile to tile and turns where it turns.
 *
 * At a step it bends over a dark stone lip, runs down in a shallow notch of wet rock and lands in a
 * patch of foam. Nothing of it is wider than its own water: all is measured from the waterline
 * (`riverAt`), so no pool and no fall stands out on the grass.
 */

/** What every river tile holds of its course: made once a map with its channels (waterPaint.ts). */
export interface Course {
  /** the way the water travels as it comes in, a Dir; -1 at a source */
  from: Int8Array;
  /** how much it is a hill's stream and no river of the lowland, 0 to 1 */
  high: Float32Array;
  /** half its water's width, tiles, before its edge wanders */
  half: Float32Array;
  /** how milky it still is from the glacier it comes out of, 0 to 1 */
  milk: Float32Array;
}

/** Half a lowland river's water, and half a hill stream's, tiles. */
export const LOW_HALF = 0.33,
  HILL_HALF = 0.205;
/** How milky the melt is on its first tiles. */
const MILK = [1, 0.62, 0.3, 0.1];

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** The way each river tile of `map` is entered: by the fullest of what runs into it, the melt first. */
export function courseOf(map: LandscapeMap): Course {
  const { w, h, terrain, flowDir, waterSurface, feature } = map,
    n = w * h,
    flow = map.flow,
    from = new Int8Array(n).fill(-1),
    high = new Float32Array(n),
    half = new Float32Array(n).fill(LOW_HALF),
    milk = new Float32Array(n);
  if (!flowDir) return { from, high, half, milk };
  const river = (i: number) => terrain[i] === Terrain.Water && flowDir[i] > 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!river(i)) continue;
      let best = -1,
        most = -1;
      for (let d = 0; d < 4; d++) {
        const nx = x - DIR_DX[d as Dir],
          ny = y - DIR_DY[d as Dir];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const k = ny * w + nx;
        if (!river(k) || flowDir[k] !== d + 1) continue;
        const much = flow?.[k] ?? (feature?.[k] ?? 0) & MELT_BIT;
        if (much > most) {
          best = d;
          most = much;
        }
      }
      // out of the ice it comes the way the ice lies
      if (best < 0 && headwaterOf(feature?.[i] ?? 0) === Headwater.Melt)
        for (let d = 0; d < 4; d++) {
          const nx = x - DIR_DX[d as Dir],
            ny = y - DIR_DY[d as Dir];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h || d === (flowDir[i] + 1) % 4) continue;
          if (terrain[ny * w + nx] === Terrain.Ice) best = d;
        }
      from[i] = best;
      // the melt runs down the hill narrow and widens over its last steps; other water is the
      // lowland's until it stands high
      const level = waterSurface?.[i] ?? 0,
        melt = !!((feature?.[i] ?? 0) & MELT_BIT),
        up = melt ? (level - 0.4) / 2.6 : (level - 2) / 2;
      high[i] = smooth(Math.min(1, up));
      half[i] = LOW_HALF + (HILL_HALF - LOW_HALF) * high[i];
    }
  // the milk of the ice goes with the water, less and less of it
  for (let i = 0; i < n; i++) {
    if (!river(i) || headwaterOf(feature?.[i] ?? 0) !== Headwater.Melt) continue;
    for (let k = 0, at = i; k < MILK.length && river(at); k++) {
      milk[at] = Math.max(milk[at], MILK[k]);
      const d = (flowDir[at] - 1) as Dir,
        x = (at % w) + DIR_DX[d],
        y = Math.floor(at / w) + DIR_DY[d];
      if (x < 0 || y < 0 || x >= w || y >= h) break;
      at = y * w + x;
    }
  }
  return { from, high, half, milk };
}

/**
 * What `plane` holds at (a, b) from the middle of river tile `i`: its tile's, and toward each side its
 * channel leaves by halfway to the next tile's, so two tiles agree along the edge they share.
 */
export function along(
  plane: Float32Array,
  map: LandscapeMap,
  legs: number,
  i: number,
  a: number,
  b: number,
) {
  const own = plane[i];
  let v = own;
  for (let d = 0; d < 4; d++) {
    if (!(legs & (1 << d))) continue;
    const far = 2 * (DIR_DX[d as Dir] * a + DIR_DY[d as Dir] * b);
    if (far <= 0) continue;
    const n = i + DIR_DX[d as Dir] + DIR_DY[d as Dir] * map.w;
    // ice and still water have no course: the stream's own goes on to them
    if (map.terrain[n] !== Terrain.Water || !map.flowDir?.[n]) continue;
    v += ((plane[n] - own) / 2) * far * far;
  }
  return v;
}

/** A point of a stream's course through a tile. */
export interface CoursePoint {
  /** 0 at the edge it comes in by, 1 at the edge it leaves by */
  s: number;
  /** tiles off its middle, to its right positive */
  q: number;
}

/** Where (a, b) from a tile's middle lies on a course that comes in `from` and goes out `to`. */
export function courseAt(from: number, to: number, a: number, b: number, out: CoursePoint) {
  const tx = DIR_DX[to as Dir],
    ty = DIR_DY[to as Dir];
  if (from < 0 || from === to || (from + to) % 2 === 0) {
    out.s = a * tx + b * ty + 0.5;
    out.q = b * tx - a * ty;
    return;
  }
  const fx = DIR_DX[from as Dir],
    fy = DIR_DY[from as Dir],
    // the bend goes round the corner its two sides share
    vx = a - (tx - fx) / 2,
    vy = b - (ty - fy) / 2,
    into = -(vx * tx + vy * ty),
    out1 = vx * fx + vy * fy;
  out.s = Math.atan2(Math.max(0, out1), Math.max(1e-6, into)) / (Math.PI / 2);
  out.q = (tx * fy - ty * fx) * (Math.hypot(vx, vy) - 0.5);
}

/** The other way round: the point from a tile's middle at `s` along and `q` across the course. */
export function coursePoint(from: number, to: number, s: number, q: number, out: number[]) {
  const tx = DIR_DX[to as Dir],
    ty = DIR_DY[to as Dir];
  if (from < 0 || from === to || (from + to) % 2 === 0) {
    out[0] = tx * (s - 0.5) - ty * q;
    out[1] = ty * (s - 0.5) + tx * q;
    return;
  }
  const fx = DIR_DX[from as Dir],
    fy = DIR_DY[from as Dir],
    turn = (s * Math.PI) / 2,
    r = 0.5 + (tx * fy - ty * fx) * q,
    into = Math.cos(turn) * r,
    out1 = Math.sin(turn) * r;
  out[0] = (tx - fx) / 2 - into * tx + out1 * fx;
  out[1] = (ty - fy) / 2 - into * ty + out1 * fy;
}

/**
 * How far down its course a point is, for what is drawn along the water: a number of its place in the
 * world alone, the same on both sides of an edge the water crosses, and never at a stand in a bend.
 */
const RUN_X = 1,
  RUN_Y = 0.57;
export function runAt(from: number, to: number, wx: number, wy: number, s: number) {
  const f = from < 0 ? to : from,
    a = (wx - DIR_DX[f as Dir] / 2) * RUN_X + (wy - DIR_DY[f as Dir] / 2) * RUN_Y,
    b = (wx + DIR_DX[to as Dir] / 2) * RUN_X + (wy + DIR_DY[to as Dir] / 2) * RUN_Y;
  return a + (b - a) * s;
}

/** A colour with how much it covers. */
export interface Lay {
  r: number;
  g: number;
  b: number;
  a: number;
  /** how much the ground under it darkens */
  dark: number;
}
export function over(o: Lay, r: number, g: number, b: number, a: number) {
  if (a <= 0) return;
  const na = o.a + a * (1 - o.a);
  o.r = (o.r * o.a * (1 - a) + r * a) / na;
  o.g = (o.g * o.a * (1 - a) + g * a) / na;
  o.b = (o.b * o.a * (1 - a) + b * a) / na;
  o.a = na;
}
const n2 = (x: number, y: number) => landscapeNoise(x, y, 1187);
type RGB = readonly [number, number, number];
const lay = (o: Lay, c: RGB, a: number, k = 1) => over(o, c[0] * k, c[1] * k, c[2] * k, a);

/** The foam, the stone of a lip under thin water, a shoal, and the milk of a glacier. */
const FOAM: RGB = [221, 230, 227],
  LIP: RGB = [40, 66, 72],
  SHOAL: RGB = [122, 166, 156],
  MILKY: RGB = [150, 200, 202];
/** How the picture of running water lies on the stream: its share of the picture across, and along. */
const ACROSS = 0.8,
  DOWN = 0.62;

/** A step of the stream as the painter needs it (`Fall` of waterPaint.ts). */
export interface Step {
  mx: number;
  my: number;
  dx: number;
  dy: number;
  near: boolean;
  zHi: number;
  zLo: number;
}
/** Half the length of a bank's slope, tiles (the relief's `bank`). */
const SLOPE = 0.34;

const at: CoursePoint = { s: 0, q: 0 };
const rock = [0, 0, 0],
  white = [0, 0, 0];

/** What the painter tells of a point of a stream's tile. */
export interface StreamSite {
  map: LandscapeMap;
  course: Course;
  legs: number;
  tile: number;
  /** map tiles */
  x: number;
  y: number;
  /** how much of it is water, and tiles from the waterline: positive in the water */
  water: number;
  line: number;
  steps: readonly Step[] | undefined;
  /** the picture of small stones and of the ice's rubble at the point */
  stone(out: number[]): void;
  gravel(out: number[]): void;
  /** the picture of falling water, which wraps at 1 both ways */
  fall(u: number, v: number, out: number[]): void;
}

/** What lies over the painted water and its banks at a point of a stream's tile. */
export function streamAt(p: StreamSite, o: Lay) {
  const { map, course, tile, x, y, line } = p;
  if (line < -0.34) return;
  const tx = tile % map.w,
    ty = (tile - tx) / map.w,
    a = x - tx,
    b = y - ty,
    to = map.flowDir![tile] - 1,
    high = along(course.high, map, p.legs, tile, a, b),
    milk = along(course.milk, map, p.legs, tile, a, b),
    from = course.from[tile];
  courseAt(from, to, a, b, at);
  const q = at.q,
    run = runAt(from, to, tx + map.originX, ty + map.originY, at.s),
    inside = p.water;
  // how steep the water runs here, where its lip is and where it lands
  let slope = 0,
    lip = 0,
    foam = 0,
    tall = 0;
  for (const f of p.steps ?? []) {
    const rx = x - f.mx,
      ry = y - f.my,
      far = Math.abs(ry * f.dx - rx * f.dy);
    // (a tile lists the steps of the tiles beside it too)
    if (far > 0.5) continue;
    const t = (rx * f.dx + ry * f.dy) / (2 * SLOPE) + 0.5,
      // neither lip nor foot is ruled across the stream
      ragged = (n2(q * 9 + f.mx * 3, f.my * 5) - 0.5) * 0.2;
    if (t < -0.5 || t > 2) continue;
    const drop = (f.zHi - f.zLo) / 11;
    slope = Math.max(
      slope,
      smooth((t - 0.02 + ragged) / 0.2) * (1 - smooth((t - 0.92 - ragged) / 0.18)),
    );
    lip = Math.max(
      lip,
      smooth((t + 0.16 + ragged) / 0.14) * (1 - smooth((t - 0.1 + ragged) / 0.12)),
    );
    foam = Math.max(
      foam,
      smooth((t - 0.8 - ragged) / 0.16) * (1 - smooth((t - 1.12 - 0.5 * ragged) / 0.42)),
    );
    tall = Math.max(tall, Math.min(1, drop / 2));
  }

  // the banks: wet rock in the notch of a step, stones and grit along a level reach
  if (inside < 1) {
    const dry = -line,
      ground = 1 - inside,
      lump = n2(x * 13 + 5, y * 13 + 2),
      notch = Math.max(slope, 0.8 * lip) * (0.45 + 0.55 * high),
      wide = 0.02 + 0.13 * n2(run * 4 + 3, q > 0 ? 7 : 2) + 0.03 * tall,
      k = notch * (1 - smooth((dry - wide - 0.06 * (lump - 0.5)) / 0.035));
    // grey gravel round the mouth of the glacier
    const grit = milk * (1 - smooth((dry - 0.1 - 0.16 * n2(x * 5, y * 5 + 9)) / 0.08));
    if (grit > 0.01) {
      p.gravel(rock);
      over(o, rock[0], rock[1], rock[2], grit * ground * 0.9);
    }
    if (k > 0.01) {
      p.stone(rock);
      const wet = 0.62 + 0.3 * smooth(dry / 0.12) + 0.2 * (lump - 0.5);
      over(o, rock[0] * wet, rock[1] * wet, rock[2] * wet * 1.02, k * ground);
    }
    // the shade between the bank and the water, deepest in the notch
    o.dark = Math.max(
      o.dark,
      ground * (1 - smooth(dry / (0.035 + 0.03 * notch))) * high * (0.3 + 0.25 * notch),
    );
  }
  if (inside <= 0) return;

  if (milk > 0.01) lay(o, MILKY, milk * 0.72 * inside);
  // a pale shallow rim, deeper down the middle
  if (high > 0) {
    const rim = (1 - smooth((line - 0.01) / 0.06)) * smooth((n2(run * 6, q * 4) - 0.25) / 0.3);
    lay(o, SHOAL, rim * 0.5 * high * (1 - slope) * inside);
  }
  const runs = Math.max(slope, lip, foam, 0.55 * high);
  if (runs <= 0) return;
  // the painted water, three looks side by side as it is finer than the ground
  let r = 0,
    g = 0,
    b1 = 0;
  const u = q * ACROSS + 0.31 * (n2(run * 0.8, 3.3) - 0.5) + 0.37,
    v = run * DOWN;
  for (let k = -1; k <= 1; k++) {
    p.fall(u + k * 0.006, v + k * 0.004, white);
    r += white[0] / 3;
    g += white[1] / 3;
    b1 += white[2] / 3;
  }
  // how white the picture is there: red tells it, as its water has little
  const w = smooth((r - 84) / 120),
    clot = 0.55 * n2(x * 10 + 7, y * 10 + 3) + 0.45 * n2(x * 23 + 2, y * 23 + 11),
    body = Math.max(slope, 0.6 * lip);
  over(o, r * 0.9, g * 0.93, b1 * 0.94, body * 0.78 * (1 - 0.35 * w) * inside);
  // threads of it on a level reach
  lay(o, FOAM, (1 - body) * high * smooth((w - 0.35) / 0.5) * 0.36 * smooth(line / 0.1) * inside);
  // dark stone shows through where it goes over, between tongues of white
  if (lip > 0) {
    lay(o, LIP, lip * (1 - w) * 0.6 * inside);
    lay(o, FOAM, lip * smooth((w + 0.5 * clot - 0.42) / 0.3) * 0.7 * inside);
  }
  if (foam > 0)
    lay(
      o,
      FOAM,
      smooth((foam * 0.62 + 0.42 * w + 0.8 * (clot - 0.5) - 0.42) / 0.22) * 0.9 * inside,
    );
}
