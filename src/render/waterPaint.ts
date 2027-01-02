import { hash2 } from '../engine/rng';
import { tileLevels } from '../world/elevation';
import { Terrain } from '../world/tiles';
import { Headwater, fallDrop, fallEdge, headwaterOf } from '../world/waterfalls';
import {
  LOW_HALF,
  along,
  courseAt,
  courseOf,
  over,
  swell,
  type Course,
  type CoursePoint,
  type Lay,
} from './hillStream';
import {
  Material,
  groundMaterial,
  landscapeNoise,
  materialAt,
  type LandscapeMap,
} from './landscapeModel';

/**
 * How rivers, falls and glaciers are painted: the approved art demo (v9.2, the v7 look) on the
 * game's tiles (#365). The painter draws a tile's material over the whole tile; a river or a
 * glacier is narrower than its tile, so this module says, for a point, how much of it is channel,
 * what the ground beside the channel is, and what a fall or an ice front lays over it.
 *
 * A channel runs through a tile along its legs, the sides water or ice leaves it by: two opposite
 * legs are a straight, two neighbouring ones an arc round the corner they share, one a dead end,
 * and three or four a junction. It meets the same channel at the middle of each edge, so tiles
 * join with no seam. Its edge wanders on world noise, never along a tile.
 */

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Tile offsets of the four sides, in Dir order (N, E, S, W), and each side's bit. */
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

/** A waterfall as the painter needs it. */
export interface Fall {
  /** the tile between whose middles it falls: the shared edge's middle, in map tiles */
  mx: number;
  my: number;
  /** the way it falls, a unit along one axis */
  dx: number;
  dy: number;
  /** whether its slope faces the view (over an E or S edge) */
  near: boolean;
  /** the wild sheet's fall picture for its side */
  sheet: number;
  /** heights of its brink and its foot, in world px */
  zHi: number;
  zLo: number;
  /** where along the sheet it reads, so two falls never match */
  uo: number;
  /** how long its slope is, in tiles */
  w: number;
}

/** The end of a glacier: the ice tile, and the way its melt leaves it. */
export interface IceFront {
  mx: number;
  my: number;
  dx: number;
  dy: number;
  near: boolean;
  sheet: number;
  zHi: number;
  zLo: number;
  /** whether it is the glacier's end, with its cave and its melt; else a step in the ice */
  end: boolean;
}

/** What the painter needs of a map's water, worked out once a map. */
export interface Channels {
  /** bits by side: the sides a channel leaves its tile by; 0 on any other tile */
  legs: Uint8Array;
  /** bits by side: the sides that are still water */
  still: Uint8Array;
  /** bits by side: the sides toward land at another level */
  rim: Uint8Array;
  /** 1 on land beside ice */
  iced: Uint8Array;
  /** bits by corner (0 -x-y, 1 +x-y, 2 +x+y, 3 -x+y): corners whose four tiles are all water */
  fill: Uint8Array;
  /** the falls that reach each tile */
  falls: Map<number, Fall[]>;
  /** the ice fronts that reach each tile */
  fronts: Map<number, IceFront[]>;
  /** which way each river tile's water runs through it, how wide and how milky (hillStream.ts) */
  course: Course;
  /** how many tiles of ice lie between each ice tile and its melt; 0 at the end, and off the ice */
  toMelt: Uint8Array;
  /** And how many that is from the very top of its glacier. */
  toTop: Uint8Array;
  any: boolean;
}
export type { Lay };

const cache = new WeakMap<Uint8Array, Channels>();

/** Whether tile `i` is a river's: water with a way to go. An old chunk's water has none. */
export function isRiver(map: LandscapeMap, i: number): boolean {
  return map.terrain[i] === Terrain.Water && !!map.flowDir?.[i];
}

/**
 * The channels of `map`. `levels` is `relief.tiles` where the caller has it; `step` the world px
 * of a level. Kept with the terrain plane: a load or a growth of the map makes a new one, and
 * nothing a player does changes a river.
 */
export function channelsOf(map: LandscapeMap, step: number, relief?: ArrayLike<number>): Channels {
  const known = cache.get(map.terrain);
  if (known) return known;
  const levels = relief ?? tileLevels(map);
  const { w, h, terrain } = map;
  const legs = new Uint8Array(w * h);
  const still = new Uint8Array(w * h);
  const rim = new Uint8Array(w * h);
  const iced = new Uint8Array(w * h);
  const fill = new Uint8Array(w * h);
  const falls = new Map<number, Fall[]>();
  const fronts = new Map<number, IceFront[]>();
  let any = false;
  const add = <T>(on: Map<number, T[]>, i: number, v: T) => {
    const list = on.get(i);
    if (list) list.push(v);
    else on.set(i, [v]);
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const ice = terrain[i] === Terrain.Ice;
      if (!ice && !isRiver(map, i)) continue;
      any = true;
      if (!ice)
        for (let c = 0; c < 4; c++) {
          const sx = c === 1 || c === 2 ? 1 : -1,
            sy = c >= 2 ? 1 : -1,
            ax = x + sx,
            ay = y + sy;
          if (ax < 0 || ay < 0 || ax >= w || ay >= h) continue;
          if (
            terrain[y * w + ax] === Terrain.Water &&
            terrain[ay * w + x] === Terrain.Water &&
            terrain[ay * w + ax] === Terrain.Water
          )
            fill[i] |= 1 << c;
        }
      const head = headwaterOf(map.feature?.[i] ?? 0) === Headwater.Melt;
      for (let d = 0; d < 4; d++) {
        const nx = x + DX[d];
        const ny = y + DY[d];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        const t = terrain[n];
        const melt = headwaterOf(map.feature?.[n] ?? 0) === Headwater.Melt;
        if (ice) {
          if (t === Terrain.Ice || melt) legs[i] |= 1 << d;
          else iced[n] = 1;
        } else if (t === Terrain.Water) {
          legs[i] |= 1 << d;
          if (!isRiver(map, n)) still[i] |= 1 << d;
        } else if (t === Terrain.Ice && head) legs[i] |= 1 << d;
        else if (levels[n] !== levels[i]) rim[i] |= 1 << d;
      }
      const f = map.feature?.[i] ?? 0;
      const drop = fallDrop(f);
      if (drop) {
        const edge = fallEdge(f);
        const nx = x + DX[edge];
        const ny = y + DY[edge];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        const fall: Fall = {
          mx: x + DX[edge] / 2,
          my: y + DY[edge] / 2,
          dx: DX[edge],
          dy: DY[edge],
          near: edge === 1 || edge === 2,
          sheet: edge === 2 ? Material.FallLit : Material.FallShade,
          zHi: levels[i] * step,
          zLo: levels[n] * step,
          uo: (x * 37 + y * 19) % 64,
          w: 0.5,
        };
        for (const t of [i, n]) {
          add(falls, t, fall);
          for (const s of [-1, 1]) {
            const ax = (t % w) - s * fall.dy;
            const ay = Math.floor(t / w) + s * fall.dx;
            if (ax >= 0 && ay >= 0 && ax < w && ay < h) add(falls, ay * w + ax, fall);
          }
        }
      }
    }
  // an ice front stands on the edge between the last ice and its melt
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (terrain[i] !== Terrain.Ice) continue;
      for (let d = 0; d < 4; d++) {
        const nx = x + DX[d];
        const ny = y + DY[d];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        const end = headwaterOf(map.feature?.[n] ?? 0) === Headwater.Melt;
        if (!end && !(terrain[n] === Terrain.Ice && levels[n] < levels[i])) continue;
        const front: IceFront = {
          mx: x + DX[d] / 2,
          my: y + DY[d] / 2,
          dx: DX[d],
          dy: DY[d],
          near: d === 1 || d === 2,
          sheet: d === 2 ? Material.CliffLit : Material.CliffShade,
          zHi: levels[i] * step,
          zLo: levels[n] * step,
          end,
        };
        add(fronts, i, front);
        add(fronts, n, front);
      }
    }
  const toMelt = new Uint8Array(w * h),
    toTop = new Uint8Array(w * h);
  for (const [i, list] of fronts) {
    if (terrain[i] !== Terrain.Ice || !list.some((f) => f.end)) continue;
    // up the glacier from its end
    const way: number[] = [];
    for (let at = i, was = -1, n = 0; at >= 0 && n < 30; n++) {
      toMelt[at] = n;
      way.push(at);
      let up = -1;
      for (let d = 0; d < 4; d++) {
        const k = at + DX[d] + DY[d] * w;
        if (legs[at] & (1 << d) && k !== was && terrain[k] === Terrain.Ice) up = k;
      }
      was = at;
      at = up;
    }
    way.forEach((at, n) => (toTop[at] = way.length - 1 - n));
  }
  const course = courseOf(map),
    made = { legs, still, rim, iced, fill, falls, fronts, course, toMelt, toTop, any };
  cache.set(map.terrain, made);
  return made;
}

/** How far (a, b), from a tile's middle, lies from the channel along `legs`. */
function channelDistance(legs: number, a: number, b: number): number {
  const n = legs & 1 ? -b : -9; // along the leg north, b < 0
  const e = legs & 2 ? a : -9;
  const s = legs & 4 ? b : -9;
  const o = legs & 8 ? -a : -9;
  const count = (legs & 1) + ((legs >> 1) & 1) + ((legs >> 2) & 1) + ((legs >> 3) & 1);
  if (count === 2) {
    if (legs === 5) return Math.abs(a);
    if (legs === 10) return Math.abs(b);
    // an arc about the corner the two legs share
    const cx = legs & 2 ? 0.5 : -0.5;
    const cy = legs & 4 ? 0.5 : -0.5;
    return Math.abs(Math.hypot(a - cx, b - cy) - 0.5);
  }
  if (!count) return Math.hypot(a, b);
  let d = 9;
  if (n > -9) d = Math.min(d, n > 0 ? Math.abs(a) : Math.hypot(a, b));
  if (e > -9) d = Math.min(d, e > 0 ? Math.abs(b) : Math.hypot(a, b));
  if (s > -9) d = Math.min(d, s > 0 ? Math.abs(a) : Math.hypot(a, b));
  if (o > -9) d = Math.min(d, o > 0 ? Math.abs(b) : Math.hypot(a, b));
  return d;
}

/**
 * Half the river's water at world point (wx, wy): it wanders, so no two banks run parallel, and
 * swells and narrows over a couple of tiles (pools and runs), so the river is no ribbon of one
 * width. Never past 0.49, so the water stays on its own tile: `riverAt` is read per tile. A hill's
 * stream (`high`) is `half` as wide either way and keeps nearly one width.
 */
function waterline(wx: number, wy: number, seed: number, half: number, high: number) {
  return (
    half +
    (1 - 0.8 * high) *
      ((landscapeNoise(wx * 0.55 + 61, wy * 0.55 + 13, seed) - 0.5) * 0.18 +
        (landscapeNoise(wx * 3.1 + 19, wy * 3.1 + 41, seed) - 0.5) * 0.1 +
        (landscapeNoise(wx * 9.3 + 7, wy * 9.3 + 23, seed) - 0.5) * 0.04)
  );
}

/**
 * How far past the limit a side toward land at another level sets, on tile `i` at (a, b): the water
 * keeps off that edge, so the bank lies between it and the slope. Next to a tile along the channel
 * without such a side the limit fades out, so the water never steps at a tile edge.
 */
function rimCap(
  c: Channels,
  map: LandscapeMap,
  i: number,
  a: number,
  b: number,
  wx: number,
  wy: number,
  half: number,
  high: number,
) {
  const bits = c.rim[i];
  if (!bits) return -9;
  // (a hill's stream is narrow enough to keep off by itself)
  const rough = 0.27 + 0.08 * landscapeNoise(wx * 5.1 + 3, wy * 5.1 + 7, map.seed),
    margin = rough + (0.47 - half - rough) * high;
  let out = -9;
  for (let d = 0; d < 4; d++) {
    if (!(bits & (1 << d))) continue;
    const toward = DX[d] * a + DY[d] * b;
    const along = DX[d] ? b : a;
    // the neighbour the point faces along the channel
    const step = along > 0 ? 1 : -1;
    const n = DX[d] ? i + step * map.w : i + step;
    const fade =
      n >= 0 && n < c.rim.length && c.rim[n] & (1 << d) ? 0 : smooth((Math.abs(along) - 0.2) / 0.3);
    out = Math.max(out, margin - 0.5 * fade - (0.5 - toward));
  }
  return out;
}

/** How much wider the hill's stream of tile `i` is at (x, y) for the steps above and below it (swell). */
function pools(c: Channels, i: number, x: number, y: number) {
  let more = 0;
  for (const f of c.falls.get(i) ?? []) {
    const rx = x - f.mx,
      ry = y - f.my;
    if (Math.abs(ry * f.dx - rx * f.dy) < 0.5) more += swell(rx * f.dx + ry * f.dy);
  }
  // a pool stands before the gate of a glacier
  for (const f of c.fronts.get(i) ?? [])
    if (f.end) {
      const go = ((x - f.mx) * f.dx + (y - f.my) * f.dy - 0.3) / 0.3;
      if (Math.abs(go) < 1) more += 0.075 * (1 - go * go) ** 2;
    }
  return more;
}

/** What a point of a river tile is: out of `riverAt`. */
export interface RiverPoint {
  /** how much is the river's water, 0 to 1 */
  water: number;
  /** how much of that water has turned to the still water it runs into, 0 to 1 */
  still: number;
  /** how much of the rest is the damp bank, 0 to 1 */
  bank: number;
  /** tiles from its waterline: positive in the river's water, negative on the bank */
  line?: number;
}
/** The share of the river's water at (x, y) of river tile `i`. */
export function riverAt(
  c: Channels,
  map: LandscapeMap,
  i: number,
  x: number,
  y: number,
  out: RiverPoint,
) {
  const tx = i % map.w;
  const ty = (i - tx) / map.w;
  const a = x - tx;
  const b = y - ty;
  const wx = x + map.originX;
  const wy = y + map.originY;
  const ac = channelDistance(c.legs[i], a, b);
  const { course } = c,
    legs = c.legs[i],
    // most rivers are the lowland's from end to end
    high = along(course.high, map, legs, i, a, b),
    half = high > 0 ? along(course.half, map, legs, i, a, b) + high * pools(c, i, x, y) : LOW_HALF;
  let d = ac - waterline(wx, wy, map.seed, half, high);
  // where four water tiles meet, the corner is water too: the arcs of the four leave a diamond of
  // bank there otherwise
  const corners = c.fill[i];
  if (corners)
    for (let k = 0; k < 4; k++)
      if (corners & (1 << k))
        d = Math.min(
          d,
          Math.hypot(a - (k === 1 || k === 2 ? 0.5 : -0.5), b - (k >= 2 ? 0.5 : -0.5)) - 0.45,
        );
  const cap = rimCap(c, map, i, a, b, wx, wy, half, high);
  if (cap > d) d = cap;
  // out of a glacier it comes by the mouth in the ice, not from under its edge
  if (course.milk[i] === 1)
    for (let s = 0; s < 4; s++)
      if (legs & (1 << s) && map.terrain[i + DX[s] + DY[s] * map.w] === Terrain.Ice)
        d = Math.max(d, 0.02 - (0.5 - (DX[s] * a + DY[s] * b)));
  const water = 1 - smooth((d + 0.03) / 0.06);
  let still = 0;
  const open = c.still[i];
  if (open)
    for (let s = 0; s < 4; s++) {
      if (!(open & (1 << s))) continue;
      // the still water's own line opens the mouth (water/shore.ts)
      const e = 0.5 - (DX[s] * a + DY[s] * b);
      still = Math.max(still, smooth((0.55 - e) / 0.55) * 0.9);
    }
  const n = landscapeNoise(wx * 4.1 + 3, wy * 4.1 + 77, map.seed);
  out.water = water;
  out.line = -d;
  out.still = still;
  // (a hill's stream has a bank of its own, hillStream.ts)
  out.bank =
    (1 - high) * (1 - smooth((d - 0.01 - 0.11 * n) / 0.09)) * (1 - smooth((ac - 0.46) / 0.05));
}

const point: RiverPoint = { water: 0, still: 0, bank: 0, line: 0 };
/** How much of (x, y) on river tile `i` is water. The painter and bridges read the same line. */
export function riverWater(c: Channels, map: LandscapeMap, i: number, x: number, y: number) {
  riverAt(c, map, i, x, y, point);
  return point.water;
}

/**
 * The land beside a river at (x, y) of tile `i`: the material of the neighbour the point faces
 * across the nearer edge, else across the other, else the corner's, else the climate's ground.
 */
export function bankMaterial(map: LandscapeMap, i: number, x: number, y: number): number {
  const { w, h, terrain } = map;
  const tx = i % w;
  const ty = (i - tx) / w;
  const fx = x - tx;
  const fy = y - ty;
  const sx = fx > 0 ? 1 : -1;
  const sy = fy > 0 ? 1 : -1;
  const land = (nx: number, ny: number) =>
    nx >= 0 && ny >= 0 && nx < w && ny < h && terrain[ny * w + nx] !== Terrain.Water;
  const pick = (nx: number, ny: number) => materialAt(map, nx, ny);
  // the line where one bank's ground gives way to the other's is ragged, not the tile's diagonal
  const wx = x + map.originX,
    wy = y + map.originY,
    ragged =
      (landscapeNoise(wx * 2.6, wy * 2.6, 811) - 0.5) * 0.5 +
      (landscapeNoise(wx * 9, wy * 9, 813) - 0.5) * 0.16;
  const xFirst = Math.abs(fx) >= Math.abs(fy) + ragged;
  if (xFirst ? land(tx + sx, ty) : land(tx, ty + sy))
    return xFirst ? pick(tx + sx, ty) : pick(tx, ty + sy);
  if (xFirst ? land(tx, ty + sy) : land(tx + sx, ty))
    return xFirst ? pick(tx, ty + sy) : pick(tx + sx, ty);
  if (land(tx + sx, ty + sy)) return pick(tx + sx, ty + sy);
  return groundMaterial(map.climate?.[i] ?? map.biome[i]);
}

/** Half the glacier's width, tiles, at its end and the most it has at its head. */
const SNOUT = 0.29,
  HEAD = 0.45;
/** Half the ice's width `n` tiles up from its end. */
const iceHalf = (n: number) => HEAD - (HEAD - SNOUT) * Math.exp(-0.5 * n);
/** Where a point of an ice tile lies on its glacier: out of `tongueAt`. */
const tongue = { up: 0, q: 0, side: 0 };
/** How far up from its end, whole tiles, and how far off its middle the point of ice tile `i` is. */
function tongueAt(c: Channels, map: LandscapeMap, i: number, x: number, y: number) {
  const a = x - (i % map.w),
    b = y - Math.floor(i / map.w),
    legs = c.legs[i],
    own = c.toMelt[i];
  let to = -1,
    from = -1;
  for (let d = 0; d < 4; d++) {
    if (!(legs & (1 << d))) continue;
    const k = i + DX[d] + DY[d] * map.w;
    // the melt, or the ice nearer to it, is the way it goes
    if (map.terrain[k] !== Terrain.Ice || c.toMelt[k] < own) to = d;
    else from = (d + 2) % 4;
  }
  if (to < 0) {
    tongue.up = own;
    tongue.q = Math.hypot(a, b);
    tongue.side = a > b ? 1 : 0;
    return;
  }
  courseAt(from, to, a, b, onTongue);
  tongue.up = own + 0.5 - onTongue.s;
  tongue.side = onTongue.q > 0 ? 1 : 0;
  // the head is round
  tongue.q = from < 0 && onTongue.s < 0.5 ? Math.hypot(a, b) : Math.abs(onTongue.q);
  // and its end cuts a bend short, or the outside of that stands out like a heel
  if (own === 0 && from >= 0 && (from + to) % 2) {
    const far = Math.hypot(a + (DX[from] - DX[to]) / 2, b + (DY[from] - DY[to]) / 2);
    if (far > 0.5) tongue.q *= 1 + 0.34 * Math.sin(Math.PI * Math.min(1, onTongue.s));
  }
}
const onTongue: CoursePoint = { s: 0, q: 0 };
/**
 * How far (x, y) is out of the ice of Ice tile `i`, tiles: negative on it. One tongue, broad and round
 * at its head and narrower down to a round snout, its outline calm.
 */
function iceLine(c: Channels, map: LandscapeMap, i: number, x: number, y: number) {
  const wx = x + map.originX,
    wy = y + map.originY;
  tongueAt(c, map, i, x, y);
  let off = tongue.q,
    past = -9;
  const n = tongue.up;
  for (const f of c.fronts.get(i) ?? []) {
    if (!f.end) continue;
    const e = (x - f.mx) * f.dx + (y - f.my) * f.dy,
      across = (x - f.mx) * f.dy - (y - f.my) * f.dx;
    // past the edge of its tile it goes straight on
    if (e > 0) off = Math.abs(across);
    past = Math.max(past, e - 0.085 + 0.9 * across * across);
  }
  const wander =
    (landscapeNoise(wx * 2.3 + 11, wy * 2.3 + 2, map.seed) - 0.5) * 0.07 +
    (landscapeNoise(wx * 5.1 + 5, wy * 5.1 + 31, map.seed) - 0.5) * 0.025;
  // rock bites into its sides in bays, no two alike and never two across from each other
  const bay =
    0.11 *
    smooth((n2(n * 2.1 + tongue.side * 1.1 + 3, tongue.side * 9) - 0.5) / 0.14) *
    smooth((n + 0.3) / 0.25);
  return Math.max(off - iceHalf(Math.max(-0.5, n)) - wander + bay, past);
}
/** How wide the snowfield lies to each side, `up` tiles up from the end of its glacier. */
const snowHalf = (up: number) => -0.3 + 0.78 * smooth((up - 0.35) / 0.8) + 0.24 * smooth(up - 1);
/**
 * How far (x, y) is off the snowfield at the head of a glacier, tiles: negative on it. It is broader
 * than the ice, lies over the ground either side and behind, and comes to an end half way down.
 */
function snowLine(c: Channels, map: LandscapeMap, i: number, x: number, y: number) {
  const tx = i % map.w,
    ty = (i - tx) / map.w;
  let d = 9;
  for (let ky = Math.max(0, ty - 1); ky <= Math.min(map.h - 1, ty + 1); ky++)
    for (let kx = Math.max(0, tx - 1); kx <= Math.min(map.w - 1, tx + 1); kx++) {
      const k = ky * map.w + kx;
      if (map.terrain[k] !== Terrain.Ice) continue;
      const own = c.toMelt[k],
        // a short glacier has its head at its top too
        more = Math.max(0, 2 - own - c.toTop[k]);
      let fed = false,
        bx = 0,
        by = 0;
      for (let s = 0; s < 4; s++) {
        if (!(c.legs[k] & (1 << s))) continue;
        const n = k + DX[s] + DY[s] * map.w;
        if (map.terrain[n] === Terrain.Ice && c.toMelt[n] > own) {
          fed = true;
          continue;
        }
        bx = DX[s];
        by = DY[s];
        if (own === 0) continue;
        // from its middle half way to the next, narrowing
        const t = Math.max(0, Math.min(1, (x - kx) * bx + (y - ky) * by));
        d = Math.min(d, Math.hypot(x - kx - t * bx, y - ky - t * by) - snowHalf(own + more - t));
      }
      // at its very top it is round, and a glacier of one tile has its snow at the back
      if (!fed)
        d = Math.min(
          d,
          own > 0
            ? Math.hypot(x - kx, y - ky) - snowHalf(own + more)
            : Math.hypot(x - kx + 0.3 * bx, y - ky + 0.3 * by) - 0.46,
        );
    }
  if (d > 0.3) return d;
  const wx = x + map.originX,
    wy = y + map.originY;
  return (
    d + 0.34 * (n2(wx * 2.7 + 5, wy * 2.7 + 1) - 0.5) + 0.12 * (n2(wx * 8 + 2, wy * 8 + 6) - 0.5)
  );
}
/**
 * How much of (x, y) of Ice tile `i` is ice, the rest the foot of the moraine banks either side: the
 * ice channel, flat ice between banks of rubble.
 */
export function iceAt(c: Channels, map: LandscapeMap, i: number, x: number, y: number) {
  return 1 - smooth((iceLine(c, map, i, x, y) + 0.008) / 0.016);
}

const stones = [0, 0, 0];
/** Ice in its three tones, the snow on it in two, and the dirt it carries. */
const ICE_TONES = [
    [150, 170, 184],
    [171, 190, 202],
    [193, 207, 215],
  ],
  SNOW_TONES = [
    [198, 209, 219],
    [225, 230, 232],
  ],
  DIRT = [112, 108, 101];
/**
 * The glacier over tile `i`, ice or beside it. Its head is a snowfield, broad and soft at the edge,
 * that lies over the ground between the rocks; out of it comes a tongue of old ice, grey-blue in broad
 * strokes along its flow, with two stripes of dirt running down it and rubble on it that thickens to
 * the front. Short cracks go in from its sides. Where it bends over a level it breaks in two steps, and
 * it ends in a low broken wall with a flat dark arch at the waterline, half behind a fallen block.
 */
export function iceSideAt(
  c: Channels,
  map: LandscapeMap,
  i: number,
  x: number,
  y: number,
  z: number,
  /** how much of the ground's own painting of ice is there */
  under: number,
  winter: number,
  gravel: (out: number[]) => void,
  o: Lay,
) {
  let d = 9,
    of = i;
  if (map.terrain[i] === Terrain.Ice) d = iceLine(c, map, i, x, y);
  else
    for (let s = 0; s < 4; s++) {
      const n = i + DX[s] + DY[s] * map.w;
      if (map.terrain[n] !== Terrain.Ice || Math.abs((n % map.w) - (i % map.w)) > 1) continue;
      const e = iceLine(c, map, n, x, y);
      if (e < d) {
        d = e;
        of = n;
      }
    }
  const wet = map.terrain[i] === Terrain.Water,
    off = wet ? 9 : snowLine(c, map, i, x, y);
  if (d > 0.34 && off > 0.05 && under <= 0) return;
  const wx = x + map.originX,
    wy = y + map.originY,
    sx = (wx - wy) * 32,
    sy = (wx + wy) * 16 - z,
    on = 1 - smooth((d + 0.01) / 0.02),
    snow = 1 - smooth((off + 0.015) / 0.03);
  // the rim of rubble, unbroken, and the shade the ice throws on it
  if (wet) over(o, 12, 44, 56, (1 - smooth(d / 0.07)) * 0.6);
  else if (on < 1) {
    const out = 1 - smooth((d - 0.1 - 0.07 * n2(wx * 7 + 3, wy * 7 + 5)) / 0.025),
      lies = Math.max(out, under);
    if (lies > 0) {
      gravel(stones);
      const k = 0.4 + 0.6 * smooth(d / 0.045);
      over(o, stones[0] * k, stones[1] * k, stones[2] * k, lies);
      if (winter > 0)
        over(
          o,
          222,
          231,
          239,
          lies *
            winter *
            smooth((d - 0.05) / 0.02) *
            smooth((n2(wx * 4 + 7, wy * 4 + 3) - 0.42) / 0.08),
        );
    }
  }
  // the snowfield: flat snow, its hollows in a cooler tone, thin and grey at the very edge
  const tone = 0.68 * n2(sx * 0.075 + 3, sy * 0.15 + 1) + 0.32 * n2(sx * 0.3 + 7, sy * 0.55 + 2),
    drift = 0.55 * smooth((tone - 0.4) / 0.03) + 0.45 * smooth((tone - 0.52) / 0.03),
    thin = smooth((off + 0.07) / 0.03) * 0.5;
  let sr = SNOW_TONES[0][0] + 27 * drift,
    sg = SNOW_TONES[0][1] + 21 * drift,
    sb = SNOW_TONES[0][2] + 13 * drift;
  sr -= 18 * thin;
  sg -= 12 * thin;
  sb -= 5 * thin;
  if (on <= 0) {
    if (snow > 0) over(o, sr, sg, sb, snow);
    return;
  }
  tongueAt(c, map, of, x, y);
  const { up, q, side } = tongue,
    tq = side ? q : -q,
    half = iceHalf(Math.max(0, up)),
    bend = 0.1 * (n2(up * 1.7, 4.4) - 0.5),
    // strokes along the flow, a broad set and a fine one over it
    broad = n2((tq + bend) * 11 + 4, up * 1.5 + 2),
    fine = n2((tq + bend) * 27 + 9, up * 3.4 + 7),
    at3 = broad * 0.7 + fine * 0.3,
    t = at3 > 0.56 ? 2 : at3 > 0.44 ? 1 : 0;
  let [r, g, b] = ICE_TONES[t];
  // the side turned from the light is one tone down, with a hard ragged edge
  if (iceLine(c, map, of, x + 0.07, y - 0.07) + 0.06 * (fine - 0.5) > 0) {
    r -= 22;
    g -= 19;
    b -= 15;
  }
  // two stripes of dirt carried down with it, broken here and there
  for (let k = 0; k < 2; k++) {
    const line = (k ? 0.36 : -0.3) * half + bend + 0.03 * (n2(up * 5 + k * 7, 1.3) - 0.5),
      wide = 0.008 + 0.02 * n2(up * 6, k * 5 + 2) + 0.012 * smooth((0.6 - up) / 0.8),
      a =
        (1 - smooth((Math.abs(tq - line) - wide) / 0.01)) *
        smooth((n2(up * 7, k * 3 + 8) - 0.3) / 0.1);
    r += (DIRT[0] - r) * a * 0.75;
    g += (DIRT[1] - g) * a * 0.75;
    b += (DIRT[2] - b) * a * 0.75;
  }
  // rubble on it: along its sides, and more and more to the front
  const load =
    smooth(
      (n2(wx * 9 + 1, wy * 9 + 4) -
        0.72 +
        0.24 * smooth((0.7 - up) / 1.1) +
        0.2 * smooth((d + 0.08) / 0.07)) /
        0.05,
    ) *
    (1 - 0.6 * smooth(up - 1));
  if (load > 0) {
    gravel(stones);
    r += (stones[0] * 0.9 - r) * load * 0.9;
    g += (stones[1] * 0.9 - g) * load * 0.9;
    b += (stones[2] * 0.92 - b) * load * 0.9;
  }
  // winter snow over all of it that lies level
  const fresh = winter * 0.94 * smooth((n2(sx * 0.11 + 9, sy * 0.19) - 0.26) / 0.06),
    cover = Math.max(snow, fresh);
  r += (sr - r) * cover;
  g += (sg - g) * cover;
  b += (sb - b) * cover;
  // a few short cracks, in from one side or the other and bowed down the flow
  const cell = (up + 0.5 * q) * 2.1 + 0.2,
    nth = Math.floor(cell),
    roll = (k: number) => hash2(nth * 7 + k, (map.seed & 255) + nth, 1201);
  if (up > -0.2 && snow < 0.5 && (roll(1) > 0.5 ? 1 : 0) === side && roll(2) > 0.25) {
    const reach = half * (0.3 + 0.35 * roll(3)),
      into = half - q,
      open = Math.max(0, 1 - into / reach),
      gone = Math.abs(cell - nth - 0.5 - 0.12 * (n2(q * 14, nth) - 0.5)) / 2.1,
      crack = into < reach ? 1 - smooth((gone - 0.004 - 0.016 * open) / 0.008) : 0;
    r += (70 - r) * crack * 0.85;
    g += (100 - g) * crack * 0.85;
    b += (124 - b) * crack * 0.85;
  }
  // the steps it breaks in where it goes over a level, and the wall it ends in
  for (const f of c.fronts.get(of) ?? []) {
    if (!f.near || z > f.zHi - 0.15 || z < f.zLo - 0.3) continue;
    const e = (x - f.mx) * f.dx + (y - f.my) * f.dy;
    if (Math.abs(e) > 0.14) continue;
    const al = (x - f.mx) * f.dy - (y - f.my) * f.dx,
      face = f.zHi - f.zLo,
      hF = z - f.zLo;
    if (f.end) {
      // two or three faces of their own height, a dark joint between them
      const a = al + 0.02 * (n2(hF * 0.3, 5.5) - 0.5),
        m = a < -0.07 ? 0 : a < 0.12 ? 1 : 2,
        top = face * (m === 0 ? 0.94 : m === 1 ? 0.76 : 0.6) + 1.6 * (n2(al * 16, m * 3.3) - 0.5),
        joint = Math.min(Math.abs(a + 0.07), Math.abs(a - 0.12));
      if (hF > top) continue;
      const k = (m === 1 ? 0.9 : m === 2 ? 0.8 : 1) * (n2(al * 22, hF * 0.12 + 3) > 0.5 ? 1 : 0.92);
      r = 158 * k;
      g = 178 * k;
      b = 192 * k;
      if (hF > top - 1.1) {
        r = 208;
        g = 218;
        b = 224;
      } else if (joint < 0.012) {
        r = 84;
        g = 108;
        b = 126;
      }
      // the arch the melt comes out from under: flat, wide, and no rounder than broken ice is
      const u = (al + 0.01) / 0.2,
        H = face * 0.4 * (1 - u ** 4) * (0.75 + 0.5 * n2(al * 20 + 3, 2.2));
      if (Math.abs(u) < 1 && hF < H) {
        const roof = hF > H - 1 ? 1 : 0;
        r = 22 + 40 * roof;
        g = 42 + 46 * roof;
        b = 54 + 50 * roof;
      }
      // a block has come down before it, and rubble lies at the foot of the wall
      const lump = Math.min(3.4 - 9 * (al - 0.06), 4.6 - 60 * Math.abs(al - 0.1));
      if (hF < lump) {
        const lit = hF > lump - 1.2 || al < 0.085;
        r = lit ? 196 : 138;
        g = lit ? 208 : 158;
        b = lit ? 216 : 173;
      } else if (Math.abs(al) > 0.14 && hF < 1 + 3 * n2(al * 26, 6.6)) {
        gravel(stones);
        r = stones[0] * 0.8;
        g = stones[1] * 0.8;
        b = stones[2] * 0.8;
      }
      continue;
    }
    // up in the snowfield it shows only in the middle, its sides snowed over
    if (snow > 0.5 && q > half * (0.35 + 0.6 * n2(al * 8 + 2, hF * 0.3))) continue;
    // how far down the face it breaks again: a big step and a lesser one, never two alike, their
    // edges sagging in the middle and broken off in blunt pieces
    const sunk = (f.zHi - z) / face - 0.9 * al * al,
      bite = Math.floor(al * 9 + 3 * n2(al * 4 + f.mx, 9.4)),
      cut = 0.56 + 0.16 * (hash2(bite, f.mx + f.my, 1213) - 0.5) + 0.3 * al,
      n = sunk > cut ? 1 : 0,
      in1 = (sunk - n * cut) * face,
      tall = (n ? 1 - cut : Math.min(1, cut)) * face,
      // snow on the edge of the step, thick here and gone there
      edge = 2.6 * smooth((n2(al * 7 + n * 4.1, f.mx + 1.7) - 0.3) / 0.4),
      fold = n2(al * 15 + n * 5.3, hF * 0.09 + 7.7),
      k =
        (fold > 0.56 ? 1.06 : fold > 0.44 ? 0.95 : 0.84) - (al * (f.dx ? 1 : -1) > 0.24 ? 0.08 : 0);
    if (in1 < edge) {
      r = 218;
      g = 225;
      b = 229;
    } else if (in1 > tall - 1 && snow < 0.5) {
      r = 104;
      g = 128;
      b = 146;
    } else {
      r = 158 * k;
      g = 179 * k;
      b = 194 * k;
    }
    if (snow > 0.5) {
      r += (sr - r) * 0.55;
      g += (sg - g) * 0.55;
      b += (sb - b) * 0.55;
    }
  }
  // a thin dark line under its edge, where snow does not cover it
  const line = (1 - smooth((-d - 0.008) / 0.012)) * (1 - cover) * 0.55;
  r += (72 - r) * line;
  g += (88 - g) * line;
  b += (100 - b) * line;
  over(o, r, g, b, on);
  // the snowfield runs out over its edge
  if (on < 1 && snow > 0) over(o, sr, sg, sb, snow);
}

/** Old snow on the ice, and the deep blue of a crevasse, before the height light. */
const FIRN = [190, 200, 206];
const CREVASSE = [84, 128, 156];
/**
 * What lies on the ice at world point (wx, wy), over its colour `ice`: drifts of old snow, and a few
 * bent crevasses where the wind has swept it bare. Without them a small glacier is a sheet of blue.
 */
export function glaze(wx: number, wy: number, seed: number, ice: number[]) {
  const drift =
      0.62 * landscapeNoise(wx * 1.7 + 3, wy * 1.7 + 47, seed) +
      0.38 * landscapeNoise(wx * 6.3 + 29, wy * 6.3 + 5, seed),
    snow = 0.86 * smooth((drift - 0.34) / 0.14),
    bend = landscapeNoise(wx * 2.3 + 13, wy * 2.3 + 71, seed),
    turn = wx * 2.7 - wy * 1.6 + 2.2 * bend,
    gap = Math.abs(turn - Math.floor(turn) - 0.5),
    crack =
      (1 - smooth((gap - 0.02) / 0.05)) *
      smooth((0.6 - drift) / 0.12) *
      smooth((landscapeNoise(wx * 3.1, wy * 3.1 + 9, seed) - 0.5) / 0.1) *
      0.6;
  for (let c = 0; c < 3; c++) {
    ice[c] += (FIRN[c] - ice[c]) * snow;
    ice[c] += (CREVASSE[c] - ice[c]) * crack;
  }
}

/** How much moraine lies at (x, y) of land tile `i` beside ice: the bank, thinning out away from it. */
export function moraineAt(map: LandscapeMap, i: number, x: number, y: number) {
  const { w, h, terrain } = map;
  const tx = i % w;
  const ty = (i - tx) / w;
  let d = 9;
  for (let s = 0; s < 4; s++) {
    const nx = tx + DX[s];
    const ny = ty + DY[s];
    if (nx < 0 || ny < 0 || nx >= w || ny >= h || terrain[ny * w + nx] !== Terrain.Ice) continue;
    d = Math.min(d, 0.5 - (DX[s] * (x - tx) + DY[s] * (y - ty)));
  }
  const n = landscapeNoise((x + map.originX) * 4.3, (y + map.originY) * 4.3, map.seed + 9);
  return 1 - smooth((d - 0.6 - 0.4 * n) / 0.2);
}

const n2 = (x: number, y: number) => landscapeNoise(x, y, 1187);
