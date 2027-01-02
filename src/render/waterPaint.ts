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
  const toMelt = new Uint8Array(w * h);
  for (const [i, list] of fronts) {
    if (terrain[i] !== Terrain.Ice || !list.some((f) => f.end)) continue;
    // up the glacier from its end
    for (let at = i, was = -1, n = 0; at >= 0 && n < 30; n++) {
      toMelt[at] = n;
      let up = -1;
      for (let d = 0; d < 4; d++) {
        const k = at + DX[d] + DY[d] * w;
        if (legs[at] & (1 << d) && k !== was && terrain[k] === Terrain.Ice) up = k;
      }
      was = at;
      at = up;
    }
  }
  const course = courseOf(map),
    made = { legs, still, rim, iced, fill, falls, fronts, course, toMelt, any };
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
const SNOUT = 0.3,
  HEAD = 0.43;
/** Half the ice's width `n` tiles up from its end. */
const iceHalf = (n: number) => HEAD - (HEAD - SNOUT) * Math.exp(-0.5 * n);
/** Where a point of an ice tile lies on its glacier: out of `tongueAt`. */
const tongue = { up: 0, q: 0 };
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
    return;
  }
  courseAt(from, to, a, b, onTongue);
  tongue.up = own + 0.5 - onTongue.s;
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
  return Math.max(off - iceHalf(Math.max(-0.5, n)) - wander, past);
}
/**
 * How much of (x, y) of Ice tile `i` is ice, the rest the foot of the moraine banks either side: the
 * ice channel, flat ice between banks of rubble.
 */
export function iceAt(c: Channels, map: LandscapeMap, i: number, x: number, y: number) {
  return 1 - smooth((iceLine(c, map, i, x, y) + 0.008) / 0.016);
}

const stones = [0, 0, 0];
/**
 * The glacier over tile `i`, ice or beside it: a tongue of old ice in its bed. White under snow at the
 * head and along its crown, pale blue below, in the light on its upper left and in shade on its right;
 * where it bends over a level it breaks in two or three steps, and a few curved cracks go across it,
 * deep blue inside. A thin shade lies along its foot, and outside that a rim of rubble all the way
 * round. In the low front, over the middle of the stream, is the dark gate the melt comes out of.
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
  if (d > 0.34 && under <= 0) return;
  const wx = x + map.originX,
    wy = y + map.originY,
    sx = (wx - wy) * 32,
    sy = (wx + wy) * 16 - z,
    on = 1 - smooth((d + 0.01) / 0.02),
    wet = map.terrain[i] === Terrain.Water;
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
  if (on <= 0) return;
  const tx = of % map.w,
    ty = (of - tx) / map.w;
  tongueAt(c, map, of, x, y);
  const { up, q } = tongue;
  const deep = -d,
    right = iceLine(c, map, of, x + 0.13, y - 0.13),
    left = iceLine(c, map, of, x - 0.1, y + 0.1),
    // the side turned from the light, and a narrow one turned to it
    shade = smooth((right + 0.03) / 0.05),
    light = smooth((left + 0.02) / 0.04) * (1 - shade),
    ragged = n2(sx * 0.1 + 3, sy * 0.13),
    // snow lies on the head and comes down the middle in a tongue of its own
    snow = smooth((up * 0.34 - 0.06 - 0.9 * q + 0.5 * (ragged - 0.5) + 0.22) / 0.05);
  // it is streaked the way it moves, faintly
  const streak = 0.97 + 0.06 * smooth((n2(q * 19 + 4, up * 0.9) - 0.42) / 0.16);
  let r = 176 + 48 * snow,
    g = 207 + 27 * snow,
    b = 226 + 14 * snow;
  r += 16 * light;
  g += 10 * light;
  b += 6 * light;
  r *= (1 - 0.24 * shade) * streak;
  g *= (1 - 0.16 * shade) * streak;
  b *= (1 - 0.09 * shade) * streak;
  let gate = 0;
  // the steps it breaks in where it goes over a level, and the gate at its end
  for (const f of c.fronts.get(of) ?? []) {
    if (!f.near || z > f.zHi - 0.15 || z < f.zLo - 0.3) continue;
    const e = (x - f.mx) * f.dx + (y - f.my) * f.dy;
    if (Math.abs(e) > 0.14) continue;
    const al = (x - f.mx) * f.dy - (y - f.my) * f.dx,
      face = f.zHi - f.zLo,
      // how far down the face it breaks again: a big step and a lesser one, never two alike, their
      // edges sagging in the middle and broken off in blunt pieces
      sunk = (f.zHi - z) / face - 0.9 * al * al,
      bite = Math.floor(al * 9 + 3 * n2(al * 4 + f.mx, 9.4)),
      cut = f.end ? 9 : 0.56 + 0.14 * (hash2(bite, tx + ty, 1213) - 0.5) + 0.3 * al,
      n = sunk > cut ? 1 : 0,
      in1 = (sunk - n * cut) * face,
      tall = (n ? 1 - cut : Math.min(1, cut)) * face,
      // the lit edge is thick here and nearly gone there
      edge = 0.5 + 1.7 * smooth((n2(al * 7 + n * 4.1, f.mx + 1.7) - 0.3) / 0.4),
      // upright folds on the face, broad ones
      fold = n2(al * 8 + n * 5.3, 7.7) > 0.52 ? 1 : 0.9;
    r = (142 - 26 * shade) * fold;
    g = (182 - 20 * shade) * fold;
    b = (210 - 14 * shade) * fold;
    if (in1 < (f.end ? 0.6 * edge : edge)) {
      // the lit edge of the step
      r = 232 - 30 * shade;
      g = 241 - 20 * shade;
      b = 246 - 12 * shade;
    } else if (!f.end && in1 > tall - 1) {
      r = 98;
      g = 144;
      b = 178;
    }
    if (f.end) {
      // one low arch, as wide as half the stream, right over its middle
      const u = al / 0.19,
        H =
          face * 0.66 * Math.max(0, 1 - Math.abs(u) ** 2.6) * (0.86 + 0.28 * n2(al * 14 + 3, 2.2)),
        hF = z - f.zLo,
        hollow = smooth((H - hF) / 0.5 + 0.5),
        roof = 1 - smooth((H - hF - 1.2) / 0.7);
      gate = hollow;
      r += (14 + 44 * roof - r) * hollow;
      g += (40 + 66 * roof - g) * hollow;
      b += (58 + 84 * roof - b) * hollow;
    }
  }
  // a few cracks across it, bowed down the flow, widest in the middle and closed before the sides
  const t = up + 0.9 * q * q + 0.05 * (n2(q * 6 + 2, up * 2) - 0.5),
    at = t * 2.6 + 0.35,
    nth = Math.floor(at),
    half = iceHalf(Math.max(0, up)),
    reach = half * (0.66 + 0.26 * hash2(nth + tx * 3, ty, 1193)),
    open = Math.max(0, 1 - q / reach) ** 0.6;
  if (hash2(nth + tx * 5, ty, 1201) > 0.34 && open > 0 && up > 0) {
    const off = (at - nth - 0.5) / 2.6,
      wide = 0.004 + 0.014 * open,
      crack = 1 - smooth((Math.abs(off) - wide) / 0.01),
      lip = (1 - smooth(Math.abs(off - wide - 0.018) / 0.014)) * open;
    r += (236 - r) * lip * 0.8;
    g += (243 - g) * lip * 0.8;
    b += (247 - b) * lip * 0.8;
    r += (46 - r) * crack * 0.92;
    g += (98 - g) * crack * 0.92;
    b += (140 - b) * crack * 0.92;
  }
  if (winter > 0) {
    // fresh snow on all that lies level, and the ice bluer where it is bare
    const fresh = smooth((n2(sx * 0.14 + 9, sy * 0.17) - 0.3) / 0.06) * 0.8 * winter * (1 - gate);
    r -= 14 * winter * (1 - snow);
    r += (222 - r) * fresh;
    g += (231 - g) * fresh;
    b += (239 - b) * fresh;
  }
  // its outline is as clean as a rock's
  const line = 1 - smooth((deep - 0.012) / 0.012);
  r += (62 - r) * line * 0.75;
  g += (96 - g) * line * 0.75;
  b += (122 - b) * line * 0.75;
  over(o, r, g, b, on);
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
