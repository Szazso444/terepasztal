import { DIR_DX, DIR_DY, type Dir } from '../engine/iso';
import { hash2 } from '../engine/rng';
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
  /** how much of a bank of earth it has: `high`, and less and less over the tiles below the hill */
  earth: Float32Array;
}

/** Half a lowland river's water, and half a hill stream's, tiles. */
export const LOW_HALF = 0.33,
  HILL_HALF = 0.225;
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
    milk = new Float32Array(n),
    earth = new Float32Array(n);
  if (!flowDir) return { from, high, half, milk, earth };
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
  // the cut bank of the hill thins out over the first tiles of the low country
  earth.set(high);
  for (let i = 0; i < n; i++) {
    if (!river(i) || high[i] <= 0) continue;
    let left = high[i];
    for (let at = i; left > 0 && river(at); left -= 0.3) {
      earth[at] = Math.max(earth[at], left);
      const d = (flowDir[at] - 1) as Dir,
        x = (at % w) + DIR_DX[d],
        y = Math.floor(at / w) + DIR_DY[d];
      if (x < 0 || y < 0 || x >= w || y >= h || !((feature?.[i] ?? 0) & MELT_BIT)) break;
      at = y * w + x;
    }
  }
  return { from, high, half, milk, earth };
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
  AIRY: RGB = [104, 168, 180],
  LIP: RGB = [26, 60, 70],
  SHADE: RGB = [16, 44, 54],
  SHOAL: RGB = [122, 166, 156],
  GATE: RGB = [16, 62, 76],
  EARTH: RGB = [92, 74, 50],
  MILKY: RGB = [150, 200, 202],
  // winter: snow, the edge of ice, and the water between
  SNOW: RGB = [214, 224, 233],
  ICE: RGB = [122, 170, 200],
  COLD: RGB = [18, 66, 92];
/** How the picture of running water lies on the stream: its share of the picture across, and along. */
const ACROSS = 0.8,
  DOWN = 0.62;

/** Where a point lies in a field of blocks fitted side by side: out of `blockAt`. */
export interface Block {
  /** how far the joint to the next block is, in blocks: 0 in it */
  joint: number;
  /** the point from the block's middle, in blocks: to the left and up are positive */
  dx: number;
  dy: number;
  /** a number of the block's own, 0 to 1 */
  own: number;
}
const block: Block = { joint: 0, dx: 0, dy: 0, own: 0 };
/** The block at (sx, sy) on the screen, world px, so that no slope draws one out; `wide` by `tall` px. */
export function blockAt(sx: number, sy: number, wide: number, tall: number, out: Block) {
  // no two alike in size: the field they are cut from is drawn together here and apart there
  const u = sx / wide + 1.5 * n2(sx / wide / 2.7, sy / wide / 2.7),
    v = sy / tall + 1.3 * n2(sx / wide / 2.3 + 40, sy / wide / 2.3),
    cu = Math.floor(u),
    cv = Math.floor(v);
  let near = 9,
    next = 9;
  for (let j = cv - 1; j <= cv + 1; j++)
    for (let i = cu - 1; i <= cu + 1; i++) {
      const roll = hash2(i, j, 1301),
        a = i + 0.18 + 0.64 * roll - u,
        b = j + 0.18 + 0.64 * ((roll * 37.7) % 1) - v,
        // straight sides: blocks, not pebbles
        d = Math.max(Math.abs(a), Math.abs(b)) * 0.6 + (Math.abs(a) + Math.abs(b)) * 0.4;
      if (d < near) {
        next = near;
        near = d;
        out.dx = a;
        out.dy = b;
        out.own = (roll * 91.3) % 1;
      } else if (d < next) next = d;
    }
  out.joint = next - near;
}
/**
 * Broken rock as the crags' pictures have it: blocks of one tone each with a lit top, a shaded right
 * side and a dark joint round them, `size` px large. Of a share `bare` only the earth between them is left.
 */
export function cobble(sx: number, sy: number, size: number, out: number[], bare = 0.52) {
  blockAt(sx, sy, size, size * 0.8, block);
  const { dx, dy, own } = block,
    // single stones lie in the earth, no two touching
    joint = own < bare ? 0 : smooth((block.joint - 0.16 + 0.1 * (0.52 - bare)) / 0.09),
    // (a lit top over two sides, the right one in shade: blocks, not paving)
    face = dy > 0.04 + 0.25 * Math.abs(dx) ? 1.17 : dx < 0.02 ? 0.66 : 0.86,
    tone = (0.84 + 0.24 * own) * face,
    dirt = 0.8 + 0.5 * n2(sx * 0.7, sy * 0.9);
  out[0] = 74 * dirt + (178 * tone - 74 * dirt) * joint;
  out[1] = 64 * dirt + (168 * tone - 64 * dirt) * joint;
  out[2] = 46 * dirt + ((149 + 8 * own) * tone - 46 * dirt) * joint;
}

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
/** Where on the slope, 0 at its top and 1 at its foot, the water goes over and where it lands. */
const OVER = 0.3,
  LANDS = 0.8;
/** The same from the middle of the step, tiles: from where to where water that moves falls. */
export const FALL_FACE = [(OVER - 0.5) * 2 * SLOPE, (LANDS - 0.5) * 2 * SLOPE] as const;
/** How far from the way of the bed toward straight down on the screen it falls, 0 to 1. */
const PLUMB = 0.7;
/**
 * How far across its bed water has gone `along` tiles past the middle of a step that faces the view:
 * from the lip it falls straight down on the screen while its bed runs on aslant, and below it runs
 * back to its place. For what is painted and what moves alike.
 */
export function plumb(along: number, dx: number, dy: number) {
  const past = along - (OVER - 0.5) * 2 * SLOPE;
  if (past <= 0) return 0;
  const face = (LANDS - OVER) * 2 * SLOPE,
    way = (PLUMB * (dx - dy)) / (dx + dy);
  return way * (past < face ? past : face * (1 - smooth((past - face) / 0.45)));
}

/** How much wider a hill's stream is `go` tiles past the middle of a step: drawn in at the lip, a pool below. */
export function swell(go: number) {
  const bump = (u: number) => (u <= -1 || u >= 1 ? 0 : (1 - u * u) ** 2);
  return 0.038 * bump((go - 0.52) / 0.44) - 0.026 * bump((go + 0.14) / 0.2);
}

const at: CoursePoint = { s: 0, q: 0 },
  spot = [0, 0];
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
  /** how much snow and frost lie there, 0 to 1: none in the desert */
  winter: number;
  /** how much of that ground winter's snow covers just there */
  snow: number;
  /** tiles from the waterline at a point this far off, on the map */
  lineAt(dx: number, dy: number): number;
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
    earth = along(course.earth, map, p.legs, tile, a, b),
    from = course.from[tile];
  courseAt(from, to, a, b, at);
  const q = at.q,
    run = runAt(from, to, tx + map.originX, ty + map.originY, at.s),
    inside = p.water;
  // how much of a fall's face is here, where its lip is and where it lands
  let slope = 0,
    lip = 0,
    foam = 0,
    tall = 0,
    crest = 0,
    // where on the lip the water at the point went over, and how far down the face it is
    from0 = q,
    down = 0;
  for (const f of p.steps ?? []) {
    const rx = x - f.mx,
      ry = y - f.my,
      across = ry * f.dx - rx * f.dy;
    // (a tile lists the steps of the tiles beside it too)
    if (Math.abs(across) > 0.5) continue;
    const go = rx * f.dx + ry * f.dy,
      // neither lip nor foot is ruled across the stream
      // (and the lip is rounded: in the middle the water goes over further out)
      ragged = (n2(q * 9 + f.mx * 3, f.my * 5) - 0.5) * 0.2 + 1.6 * q * q - 0.04,
      t = go / (2 * SLOPE) + 0.5 + ragged;
    if (t < -0.5 || t > 2) continue;
    const face = smooth((t - OVER) / 0.06) * (1 - smooth((t - LANDS) / 0.1));
    if (face > slope) {
      slope = face;
      down = (t - OVER) / (LANDS - OVER);
      if (f.near) from0 = across - plumb(go, f.dx, f.dy);
    }
    lip = Math.max(lip, smooth((t - OVER + 0.2) / 0.16) * (1 - smooth((t - OVER - 0.02) / 0.05)));
    foam = Math.max(
      foam,
      smooth((t - LANDS + 0.1) / 0.12) * (1 - smooth((t - LANDS - 0.1) / 0.36)),
    );
    // over a step that falls away from the view the drop is not seen, but its white edge is
    if (!f.near)
      crest = Math.max(
        crest,
        smooth((t - 0.02) / 0.1) *
          (1 - smooth((t - OVER - 0.08) / 0.1)) *
          smooth((n2(q * 17 + 3, go * 9) - 0.3) / 0.2),
      );
    tall = Math.max(tall, Math.min(1, (f.zHi - f.zLo) / 22));
  }

  // the banks: wet rock in the notch of a step, stones and grit along a level reach
  if (inside < 1) {
    const dry = -line,
      ground = 1 - inside,
      lump = n2(x * 13 + 5, y * 13 + 2),
      notch = Math.max(slope, 0.8 * lip) * (0.45 + 0.55 * high),
      // the shoulders of a step are rock, broad at the top of the hill and narrow at its foot
      wide = (0.03 + 0.13 * n2(run * 4 + 3, q > 0 ? 7 : 2)) * (0.35 + 0.65 * high),
      k = notch * (1 - smooth((dry - wide - 0.08 * (lump - 0.5)) / 0.03)),
      // along a level reach bare earth with stones in it, unbroken, here narrow and there broad
      worn =
        smooth(earth / 0.25) *
        (1 - notch) *
        (1 -
          smooth(
            (dry - (0.02 + 0.06 * n2(run * 5 + 11, q > 0 ? 4 : 9)) * (0.3 + 0.7 * earth)) / 0.02,
          ));
    // grey gravel round the mouth of the glacier
    const grit =
      smooth((milk - 0.6) / 0.2) * (1 - smooth((dry - 0.04 - 0.12 * n2(x * 5, y * 5 + 9)) / 0.03));
    if (grit > 0.01) {
      p.gravel(rock);
      over(o, rock[0], rock[1], rock[2], grit * ground);
    }
    if (k > 0.01) {
      p.gravel(rock);
      const wet = 0.62 + 0.34 * smooth(dry / 0.09) + 0.2 * (lump - 0.5);
      over(o, rock[0] * wet, rock[1] * wet, rock[2] * wet, k * ground);
    }
    if (worn > 0.01) {
      p.stone(rock);
      over(o, rock[0] * 0.78, rock[1] * 0.74, rock[2] * 0.68, worn * ground);
    }
    // snow lies on the stones down to the water, in places, and along the top of the bank even where
    // the ground beside it is bare
    if (p.winter > 0 && Math.max(k, grit, worn) > 0.01) {
      const lies = smooth((n2(x * 6 + 1, y * 6 + 8) + 0.2 * lump - 0.46) / 0.1) * p.snow,
        top =
          smooth((dry - 0.035) / 0.02) *
          smooth((n2(x * 4 + 7, y * 4 + 3) - 0.42) / 0.08) *
          p.winter;
      lay(o, SNOW, Math.max(lies, top) * Math.max(k, grit, worn) * ground * 0.95);
    }
    // the shade between the bank and the water, deepest in the notch
    o.dark = Math.max(
      o.dark,
      ground *
        (1 - smooth(dry / (0.035 + 0.03 * notch))) *
        high *
        (0.3 + 0.25 * notch) *
        (1 - 0.92 * p.snow),
    );
  }
  if (inside <= 0) return;

  // the melt is dark under the ice, and milky for the first falls it goes over
  if (milk > 0.01) {
    const gate = smooth((milk - 0.8) / 0.2) * (1 - smooth((at.s - 0.42) / 0.5));
    lay(o, MILKY, Math.min(0.56, milk * 0.85) * (1 - gate) * inside);
    lay(o, GATE, gate * 0.72 * inside);
  }
  if (milk > 0.8) threads(p, o, at.s, q, milk);
  // a pale shallow rim, deeper down the middle
  if (high > 0) {
    const rim = (1 - smooth((line - 0.01) / 0.06)) * smooth((n2(run * 6, q * 4) - 0.25) / 0.3);
    lay(o, SHOAL, rim * 0.5 * high * (1 - slope) * inside);
  }
  if (milk > 0.5) blocks(p, o, from, to, a, b, tx + map.originX, ty + map.originY);
  if (p.winter > 0) lay(o, COLD, 0.4 * Math.max(high, milk) * p.winter * inside);
  if (Math.max(slope, lip, foam, high) <= 0) {
    if (earth > 0) channel(p, o, earth, milk, slope, lip, run);
    return;
  }
  // the painted water, three looks side by side as it is finer than the ground
  let r = 0,
    g = 0,
    b1 = 0;
  const u = from0 * ACROSS + 0.31 * (n2(run * 0.8, 3.3) - 0.5) + 0.37,
    v = run * DOWN;
  for (let k = -1; k <= 1; k++) {
    p.fall(u + k * 0.006, v + k * 0.004, white);
    r += white[0] / 3;
    g += white[1] / 3;
    b1 += white[2] / 3;
  }
  // how white the picture is there: red tells it, as its water has little
  const w = smooth((r - 84) / 120),
    mid = smooth(line / 0.1);
  // threads of it on a level reach
  lay(o, FOAM, (1 - slope) * high * smooth((w - 0.35) / 0.5) * (0.3 + 0.3 * milk) * mid * inside);
  if (lip > 0) {
    // it runs smooth and dark over the stone, a bright line where it bends
    lay(o, LIP, lip * (0.5 + 0.3 * (1 - w)) * inside);
  }
  if (slope > 0) {
    // the face: deep shade behind the water under the lip, tongues of it falling clear
    over(o, r * 0.6, g * 0.78, b1 * 0.84, slope * 0.8 * inside);
    const thread = 0.76 * n2(from0 * 27 + 3, run * 1.6) + 0.24 * n2(from0 * 58 + 9, run * 2.6 + 5),
      behind = (1 - smooth((down - 0.05) / 0.6)) * smooth((0.62 - thread) / 0.2);
    lay(o, SHADE, slope * (0.3 + 0.5 * behind) * (1 - 0.6 * smooth((down - 0.3) / 0.6)) * inside);
    const falls = smooth((thread + 0.22 * w + 0.1 * down - 0.52) / 0.3);
    lay(o, FOAM, slope * falls * 0.3 * inside);
    lay(
      o,
      FOAM,
      slope *
        (1 - smooth(Math.abs(down - 0.1) / 0.12)) *
        smooth((n2(q * 23 + 5, run) - 0.5) / 0.2) *
        0.45 *
        inside,
    );
  }
  if (foam > 0) {
    // broken water where it lands: a pale bed, clots of three sizes on it, thinning down the stream
    const clot =
        0.42 * n2(x * 9 + 7, y * 9 + 3) +
        0.34 * n2(x * 21 + 2, y * 21 + 11) +
        0.24 * n2(x * 47 + 5, y * 47 + 1),
      much = clot + 0.3 * (foam - 0.62) + 0.1 * (w - 0.5);
    lay(o, AIRY, foam * (0.25 + 0.3 * smooth((much - 0.3) / 0.3)) * inside);
    lay(o, FOAM, smooth((much - 0.44) / 0.2) * (0.2 + 0.55 * foam) * inside);
  }
  if (crest > 0) lay(o, FOAM, crest * 0.85 * inside);
  // (before the gate of the glacier there is no bank, only the ice)
  if (earth > 0) {
    const gate = smooth((milk - 0.8) / 0.15) * (1 - smooth((at.s - 0.2) / 0.2));
    channel(p, o, earth * (1 - gate), milk, slope, lip, run);
  }
  // (no shelf grows before the glacier, where the melt comes out)
  if (p.winter > 0) frostAt(p, o, high * (1 - smooth((milk - 0.5) / 0.3)), slope, down, q, run);
}

/**
 * How the melt leaves the ice: into one pool, in the shade of the front at first, where three threads of
 * current draw together to the one stream.
 */
function threads(p: StreamSite, o: Lay, s: number, q: number, milk: number) {
  const near = smooth((milk - 0.8) / 0.2) * p.water;
  lay(o, SHADE, near * (1 - smooth((s - 0.1) / 0.22)) * 0.75);
  const apart = 1 - smooth((s - 0.12) / 0.62);
  for (let k = -1; k <= 1; k++) {
    const way = k * (0.03 + 0.07 * apart) + 0.07 * (n2(s * 5 + k * 5, p.tile * 0.37) - 0.5),
      thread = 1 - smooth((Math.abs(q - way) - 0.003) / 0.01);
    lay(o, FOAM, near * thread * (0.3 + 0.35 * n2(s * 13, k * 3.7)) * smooth((s - 0.06) / 0.1));
  }
}

/** A few blocks that have come off the glacier, aground in the melt: white on top, blue below. */
function blocks(
  p: StreamSite,
  o: Lay,
  from: number,
  to: number,
  a: number,
  b: number,
  wx: number,
  wy: number,
) {
  for (let n = 0; n < 4; n++) {
    const roll = (k: number) => hash2(wx * 7 + n * 3 + k, wy * 7 - k * 5, 1213);
    if (roll(0) < 0.15) continue;
    // toward the banks, where they run aground
    coursePoint(
      from,
      to,
      0.38 + 0.44 * roll(1),
      (roll(2) < 0.5 ? -1 : 1) * (0.05 + 0.07 * roll(3)),
      spot,
    );
    const u = a - spot[0],
      v = b - spot[1],
      px = (u - v) * 32,
      py = (u + v) * 16,
      size = 1.5 + 1.7 * roll(4),
      high = 0.9 + 0.9 * roll(5);
    if (Math.abs(px) > 6 || Math.abs(py) > 6) continue;
    // five cuts at angles of their own: how far a point lies out of the block's top
    const out = (y: number) => {
        let d = -9;
        for (let c = 0; c < 5; c++) {
          const way = ((c + 0.8 * roll(10 + c)) / 5) * Math.PI * 2;
          d = Math.max(
            d,
            px * Math.cos(way) + y * 1.9 * Math.sin(way) - size * (0.55 + 0.65 * roll(20 + c)),
          );
        }
        return d;
      },
      top = 1 - smooth((out(py + high) + 0.1) / 0.5),
      whole = Math.max(top, 1 - smooth((Math.min(out(py), out(py + high / 2)) + 0.1) / 0.5)),
      wet = 1 - smooth((out(py - 0.9) + 0.1) / 0.9);
    lay(o, SHADE, wet * 0.45 * p.water);
    // a thin line of light where the water laps at it
    lay(o, FOAM, (1 - smooth(Math.abs(out(py - 0.25) - 0.35) / 0.3)) * 0.6 * p.water);
    lay(o, ICE, whole * p.water, px > 0 ? 0.74 : 0.92);
    lay(o, SNOW, top * p.water * 0.9, 0.96);
  }
}

/** World px the two looks across the bank are apart, and the same in tiles along both axes. */
const LOOK = 3.2,
  LOOK_TILES = LOOK / 32;
/**
 * The bed a hill's stream has cut: the water lies lower than the turf. At the far bank the cut shows, a
 * face of dark earth and stone with turf hanging over it and its shade on the water; at the near bank
 * the ground stands before the water, an uneven lip of grass and gravel. Both are measured up and down
 * the screen, as the eye sees them.
 */
function channel(
  p: StreamSite,
  o: Lay,
  high: number,
  milk: number,
  slope: number,
  lip: number,
  run: number,
) {
  const { x, y, line, water } = p,
    calm = high * (1 - 0.75 * Math.max(slope, 0.5 * lip)),
    sx = (x - y) * 32 + p.map.originX * 32 - p.map.originY * 32,
    up = p.lineAt(-LOOK_TILES, -LOOK_TILES);
  if (up < line) {
    const away = (line / (line - up)) * LOOK,
      tallness = (2.1 + 1.9 * n2(run * 4.3, 3.1)) * calm,
      face = 1 - smooth((away - tallness) / 0.7);
    // its shade first, on the water before it
    lay(o, SHADE, (1 - smooth((away - tallness) / 3.2)) * 0.62 * calm * water);
    if (face > 0) {
      const deep = away / Math.max(0.5, tallness),
        stony = smooth((n2(sx * 0.16, away * 0.5 + 3) - 0.46) / 0.1);
      const l = (1.05 - 0.55 * deep) * (0.8 + 0.4 * n2(sx * 0.8, away * 0.9));
      lay(o, EARTH, face * water, l);
      if (stony > 0) {
        p.stone(rock);
        over(o, rock[0] * l * 0.9, rock[1] * l * 0.9, rock[2] * l * 0.9, stony * face * water);
      }
    }
    // turf hangs over it, blade by blade
    const hangs = 3.4 * n2(sx * 0.62, 4) * smooth((n2(sx * 0.09 + 8, y * 2) - 0.3) / 0.2) * calm,
      blade = smooth((hangs - away) / 0.5) * (1 - smooth((milk - 0.6) / 0.2));
    turf(o, p, blade * water, 0.72 + 0.5 * n2(sx * 1.3 + 5, away * 0.8));
  }
  const below = p.lineAt(LOOK_TILES, LOOK_TILES);
  if (below < line) {
    const away = (line / (line - below)) * LOOK,
      patch = n2(sx * 0.07 + 3, y * 1.7),
      stands = (0.4 + 3.6 * n2(sx * 0.55 + 9, 7) * smooth((patch - 0.28) / 0.25)) * calm,
      over1 = smooth((stands - away) / 0.5);
    if (over1 > 0) {
      const bare = Math.max(
        smooth((n2(sx * 0.11 + 1, y * 2 + 6) - 0.56) / 0.06),
        milk > 0.6 ? 1 : 0,
      );
      turf(o, p, over1 * (1 - bare) * water, 0.9 + 0.55 * n2(sx * 1.1 + 2, away * 0.7));
      if (bare > 0) {
        p.stone(rock);
        over(o, rock[0] * 0.95, rock[1] * 0.95, rock[2] * 0.95, over1 * bare * water);
      }
    }
  }
}
/** Grass over the water's edge: green, straw in winter, white where the snow lies. */
function turf(o: Lay, p: StreamSite, a: number, l: number) {
  if (a <= 0) return;
  if (p.winter > 0) over(o, 118 * l, 112 * l, 62 * l, a);
  else over(o, 104 * l, 110 * l, 48 * l, a);
  if (p.snow > 0) lay(o, SNOW, a * p.snow, Math.min(1, 0.8 + 0.2 * l));
}

/**
 * Winter on a hill's stream: ice grows out from the banks where snow lies on them, in broken pieces,
 * broad where the water is quiet and none for a stretch, and less of it with every step down to the
 * country where the water stays open. At the sides of a fall it hangs down as icicles, each apart from
 * the next, and the fall between is dark.
 */
function frostAt(
  p: StreamSite,
  o: Lay,
  high: number,
  slope: number,
  down: number,
  q: number,
  run: number,
) {
  const { x, y, line, water } = p,
    side = q > 0 ? 7 : 2,
    cold = p.winter * high;
  if (slope > 0) {
    lay(o, SHADE, 0.34 * slope * cold * water);
    const at1 = (x - y) * 32 * 0.62,
      col = Math.floor(at1),
      here = n2(col * 5.3, side * 3.1),
      long = 0.3 + 0.7 * n2(col * 7.7, side + 3),
      // it tapers to its tip
      thick = 0.46 * (1 - down / long),
      off = Math.abs(at1 - col - 0.5),
      reach = 0.05 + 0.06 * n2(col * 3.3, side),
      k =
        smooth((here - 0.34) / 0.05) *
        smooth((thick - off) / 0.12) *
        (1 - smooth((line - reach) / 0.012)) *
        smooth((down + 0.05) / 0.05);
    if (k > 0) {
      lay(o, SNOW, k * slope * cold * water * 0.95);
      lay(o, ICE, k * slope * cold * water * smooth((at1 - col - 0.5) / 0.3) * 0.8);
    }
  }
  const where = n2(run * 1.1 + side, 5.7),
    grows = 0.55 * n2(run * 3.3, side) + 0.45 * n2(x * 9 + 3, y * 9 + side),
    // plates with angles, not a hem: the edge goes by facets
    facet = n2(Math.floor(x * 13 + 2 * n2(x * 5, y * 5)) * 3.1, Math.floor(y * 13) * 2.7),
    shelf = 0.27 * smooth((where - 0.3) / 0.3) * smooth((grows - 0.26) / 0.3) * (0.5 + 0.6 * facet),
    lies = smooth((p.snow - 0.35) / 0.3) * cold * (1 - slope) * water;
  // where no snow lies a thin edge of ice still grows along the quiet reaches, in pieces
  const thin =
    cold *
    (1 - slope) *
    water *
    smooth((n2(run * 2.1 + 4, side * 1.7) - 0.4) / 0.08) *
    (1 - smooth((line - 0.012 - 0.03 * grows * facet) / 0.006));
  lay(o, SNOW, thin * 0.8);
  lay(o, ICE, thin * smooth((line - 0.016 * grows) / 0.008) * 0.6);
  if (lies <= 0 || shelf < 0.012) return;
  const k = 1 - smooth((line - shelf) / 0.008),
    edge = smooth((line - shelf + 0.026) / 0.01);
  lay(o, SHADE, (1 - smooth((line - shelf) / 0.04)) * 0.35 * lies);
  lay(o, SNOW, k * lies * 0.94);
  lay(o, ICE, k * edge * lies * 0.85);
}
