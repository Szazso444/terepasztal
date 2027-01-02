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
  const made = { legs, still, rim, iced, fill, falls, fronts, course: courseOf(map), any };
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
        d = Math.max(d, 0.07 - (0.5 - (DX[s] * a + DY[s] * b)));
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
  out.bank = (1 - smooth((d - 0.01 - 0.11 * n) / 0.09)) * (1 - smooth((ac - 0.46) / 0.05));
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

/** How far (x, y) is out of the ice of Ice tile `i`, tiles: negative on it. */
function iceLine(c: Channels, map: LandscapeMap, i: number, x: number, y: number) {
  const tx = i % map.w;
  const ty = (i - tx) / map.w;
  const wx = x + map.originX;
  const wy = y + map.originY;
  // full width: the banks of rubble lie on the tiles beside it, the edge between wandering
  const wander =
    (landscapeNoise(wx * 3.7 + 11, wy * 3.7 + 2, map.seed) - 0.5) * 0.12 +
    (landscapeNoise(wx * 8.9 + 5, wy * 8.9 + 31, map.seed) - 0.5) * 0.07 +
    (landscapeNoise(wx * 19 + 3, wy * 19 + 17, map.seed) - 0.5) * 0.045;
  let line = 0.4 + wander,
    past = -9;
  for (const f of c.fronts.get(i) ?? []) {
    if (!f.end) continue;
    const e = (x - f.mx) * f.dx + (y - f.my) * f.dy;
    // toward its end the ice draws in to the rounded snout its front shows (snout)
    line -= 0.07 * smooth((e + 0.35) / 0.35);
    // where no front shows, from behind or over level ground, the tongue itself is rounded: the
    // ice stopped along the tile's edge there, a flat blue diamond
    if (f.near && f.zHi > f.zLo) continue;
    const across = (x - f.mx) * f.dy - (y - f.my) * f.dx;
    past = Math.max(past, e + 0.12 + 1.5 * across * across - 1.3 * wander);
  }
  return Math.max(channelDistance(c.legs[i], x - tx, y - ty) - line, past);
}
/**
 * How much of (x, y) of Ice tile `i` is ice, the rest the foot of the moraine banks either side: the
 * ice channel, flat ice between banks of rubble.
 */
export function iceAt(c: Channels, map: LandscapeMap, i: number, x: number, y: number) {
  return 1 - smooth((iceLine(c, map, i, x, y) + 0.008) / 0.016);
}

const iced: CoursePoint = { s: 0, q: 0 };
const stones = [0, 0, 0];
/**
 * The side of the ice and what lies along it, over tile `i`, ice or beside it: the ice is thick, blue
 * down its side and lit along its top edge, a rim of rubble lies against it, and crevasses run
 * across it, bent as it bends. On a `steep` wall (0 to 1) hardly any rubble holds.
 */
export function iceSideAt(
  c: Channels,
  map: LandscapeMap,
  i: number,
  x: number,
  y: number,
  steep: number,
  winter: number,
  gravel: (out: number[]) => void,
  o: Lay,
) {
  const own = map.terrain[i] === Terrain.Ice;
  let d = 9,
    of = i;
  if (own) d = iceLine(c, map, i, x, y);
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
  if (d > 0.34) return;
  const wx = x + map.originX,
    wy = y + map.originY,
    lump = n2(wx * 6.1 + 3, wy * 6.1 + 5);
  // the ground it has melted off: wet dark earth, with rubble thick in places and thin in others
  if (d > -0.03) {
    const reach = (0.05 + 0.17 * lump) * (1 - 0.8 * steep),
      out = 1 - smooth((d - reach) / 0.03),
      heap = n2(wx * 12 + 8, wy * 12 + 1),
      under = smooth((d + 0.03) / 0.02);
    if (out > 0) {
      // turf comes up to the ice between the heaps
      const bare = smooth((n2(wx * 8 + 31, wy * 8 + 3) - 0.34) / 0.06);
      over(o, 74, 66, 50, under * out * 0.85 * bare);
      const lies = under * out * smooth((heap - 0.42 + 0.25 * lump) / 0.05);
      if (lies > 0) {
        gravel(stones);
        const k = 0.66 + 0.36 * smooth(d / 0.09);
        over(o, stones[0] * k, stones[1] * k, stones[2] * k, lies);
      }
    }
  }
  if (d >= 0.02 || !own) return;
  const tx = i % map.w,
    ty = (i - tx) / map.w,
    on = 1 - smooth((d + 0.008) / 0.016),
    deepIn = -d,
    // its near sides show how thick it is, the far ones only their edge
    faces = smooth((iceLine(c, map, of, x + 0.05, y + 0.05) - d) / 0.05),
    deep = 0.03 + 0.085 * faces + 0.03 * (lump - 0.5),
    side = 1 - smooth((deepIn - deep) / 0.008),
    crest = smooth((deepIn - deep) / 0.008) * (1 - smooth((deepIn - deep - 0.016) / 0.012));
  // old ice: greyer than new snow, and in shade on the side away from the light
  over(o, 158, 180, 190, 0.2 * on);
  over(o, 108, 144, 170, 0.42 * faces * (1 - smooth((deepIn - 0.1) / 0.2)) * on);
  if (winter > 0) {
    // between the snows the ice is blue glass: deep, with a few bright bands of sky across it
    const band = smooth((n2((wx - wy) * 2.2 + 3, (wx + wy) * 0.7) - 0.58) / 0.12);
    over(o, 128, 180, 222, 0.5 * winter * on);
    over(o, 226, 240, 250, 0.4 * band * winter * on);
  }
  // its side: blue where it is cut fresh, dark and wet at the foot, a lit edge along the top
  const foot = 1 - smooth(deepIn / (deep + 0.005)),
    cut = 0.86 + 0.28 * n2((wx - wy) * 21, 3.7);
  over(
    o,
    (128 - 62 * foot) * cut,
    (164 - 74 * foot) * cut,
    (188 - 82 * foot) * cut,
    side * on * (0.35 + 0.6 * faces),
  );
  over(o, 228, 236, 240, crest * faces * on * 0.9);
  // and an edge as clean as a rock's
  over(o, 44, 62, 76, (1 - smooth((deepIn - 0.012) / 0.01)) * on * (0.3 + 0.5 * faces));
  // toward its rim it is thin and dirty: grit melted out of it, in patches, with stones on it
  const thin = 1 - smooth((deepIn - 0.05 - 0.15 * lump) / 0.1),
    grit = n2(wx * 15 + 2, wy * 15 + 13);
  over(o, 134, 128, 110, thin * (0.14 + 0.5 * smooth((grit - 0.46) / 0.06)) * on);
  // plates of older and newer ice, each with its own edge
  const drift = 0.6 * n2(wx * 3.1 + 5, wy * 3.1 + 2) + 0.4 * n2(wx * 8.3 + 1, wy * 8.3 + 9),
    rise = smooth((drift - 0.5) / 0.025);
  over(o, 224, 234, 240, rise * 0.34 * on * (1 - side));
  over(o, 104, 140, 166, (rise - smooth((drift - 0.522) / 0.025)) * 0.5 * on * (1 - side));
  if (thin > 0 && grit > 0.6) {
    gravel(stones);
    over(
      o,
      stones[0] * 0.85,
      stones[1] * 0.85,
      stones[2] * 0.85,
      thin * smooth((grit - 0.6) / 0.05) * on,
    );
  }
  const legs = c.legs[i];
  let from = -1,
    to = -1;
  for (let s = 0; s < 4; s++)
    if (legs & (1 << s)) {
      if (from < 0) from = (s + 2) % 4;
      else to = s;
    }
  if (from < 0) return;
  courseAt(from, to < 0 ? from : to, x - tx, y - ty, iced);
  // a line or two of debris it carries down with it
  const band = 0.13 * (n2((wx + wy) * 0.6, 7.1) - 0.5) + 0.12,
    carried =
      (1 - smooth(Math.abs(iced.q - band) / 0.045)) * smooth((n2(wx * 9 + 4, wy * 9) - 0.4) / 0.2);
  over(o, 128, 122, 108, carried * on * 0.5);
  const wxTile = tx + map.originX,
    wyTile = ty + map.originY,
    bow = iced.s * 3.1 + 1.5 * iced.q * iced.q + 0.5 * (n2(wx * 5 + 7, wy * 5) - 0.5) + 0.2,
    nth = Math.floor(bow),
    off = bow - nth - 0.5,
    // it opens at one side of the ice and closes on the way over
    side0 = hash2(nth + 3 * wxTile, wyTile, 1201) < 0.5 ? -1 : 1,
    way = (0.4 + side0 * iced.q) / (0.45 + 0.35 * hash2(nth, wxTile + wyTile, 1203));
  // none at a step, whose own edge and foot break the ice there
  for (const f of c.fronts.get(i) ?? [])
    if (Math.abs((x - f.mx) * f.dx + (y - f.my) * f.dy) < 0.34) return;
  // here and there one, not a row of them
  if (way >= 1 || hash2(nth + 5 * wxTile, wyTile, 1193) < 0.55) return;
  const open = 0.075 * (1 - Math.max(0, way)) ** 0.8,
    crack = 1 - smooth((Math.abs(off) - open * 0.55) / 0.016),
    lit = 1 - smooth(Math.abs(off - open * 0.55 - 0.035) / 0.028);
  over(o, 236, 243, 247, lit * on * 0.8 * smooth((1 - way) / 0.3));
  over(o, 52, 92, 126, crack * on * 0.9 * smooth((1 - way) / 0.2));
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

/** Where the cave of an ice front opens along its edge, and how far either way, in tiles. */
const CAVE_C = 0;
const CAVE_HW = 0.23;

/** How high the end of the ice stands `al` tiles off its middle, 0 to 1: a rounded snout, uneven. */
function snout(al: number) {
  const a = Math.abs(al + 0.05 * (n2(al * 5 + 2, 3.7) - 0.5)) / 0.46;
  // whole over the middle: the ice behind runs on over it with no gap
  return Math.min(1, 1.25 * Math.max(0, 1 - a ** 4) * (0.97 + 0.16 * (n2(al * 7 + 4, 8.8) - 0.5)));
}

/**
 * What ice front `f` lays over map point (x, y) of surface height `z`: on the bank between the last
 * ice and its melt, the ice cliff with a broken lip and a dark blue mouth the stream runs out of,
 * with rubble at its shoulders. A front that faces away shows none of it. A step in the ice is as wide
 * as the ice (`ice`, the share of it at the point), and its edge is one clean step, so a player sees
 * which ice is the higher.
 */
export function frontAt(
  f: IceFront,
  x: number,
  y: number,
  z: number,
  ice: number,
  gravel: (out: number[]) => void,
  o: Lay,
) {
  const e = (x - f.mx) * f.dx + (y - f.my) * f.dy;
  const al = (x - f.mx) * f.dy - (y - f.my) * f.dx;
  if (e < -0.3 || Math.abs(al) > 0.6) return;
  if (!f.near && !f.end && e > 0) {
    // a plate that lies behind a higher one is as white as its edge where it comes out from under it
    const white = 1 - smooth((e - 0.38 - 0.2 * (n2(al * 6 + 1, 8.3) - 0.5)) / 0.4);
    over(o, 210, 225, 237, 0.8 * white * ice);
  }
  if (e > 0.3) return;
  const face = f.zHi - f.zLo;
  const hF = z - f.zLo;
  const depth = f.zHi - z;
  if (f.near && hF > 0.2 && depth > -0.2) {
    // the end's shoulders are broken off, over the rubble
    const half =
      (f.end ? 0.29 : 0.42) +
      0.07 * (1 - hF / face) +
      (f.end ? 0.2 : 0.16) * (n2(depth * 0.3 + al * 3, 17.3) - 0.5);
    // the glacier's end is a snout, rounded off at its sides
    const top = f.end ? face * (snout(al) + 0.02) : face;
    // its snowy edge fades back into the ice behind it, with no line between the two
    const back = smooth((e + 0.29 + 0.16 * (n2(al * 6 + 3, 5.7) - 0.5) - 0.03) / 0.2);
    const own = f.end
      ? smooth((half - Math.abs(al)) / 0.04) *
        smooth((top - hF) / 0.9 + 0.5) *
        // rubble lies over the foot of its shoulders, uneven
        smooth((hF - 3.4 * smooth((Math.abs(al) - 0.17) / 0.1) * n2(al * 17 + 3, 9.1)) / 0.9 + 0.4)
      : // the plate below runs up to the curtain's foot in drifts, not along a line
        ice * smooth((hF - 2.6 * n2(al * 8 + 5, f.mx + f.my) + 0.2) / 1.6);
    const iw = back * own;
    if (f.end && own < 1) {
      // the rubble the ice has pushed up at its shoulders
      const a = smooth((0.56 - Math.abs(al)) / 0.1) * smooth(hF / 1.5);
      if (a > 0) {
        gravel(stones);
        over(o, stones[0] * 0.9, stones[1] * 0.9, stones[2] * 0.9, a * back * (1 - own));
      }
    }
    if (iw > 0) {
      // clear ice, not masonry: folds side by side, each leaning and lit its own way, with a clean
      // crack between two, a hard lit edge on the side to the light and a shaded one away from it
      const lean =
          al * 5.5 +
          2.6 * n2(al * 3.3 + 5, depth * 0.05 + 3.3) +
          0.5 * n2(al * 6, depth * 0.3) +
          0.05 * depth,
        fold = Math.floor(lean),
        across = lean - fold,
        wide = 0.1 + 0.08 * n2(fold * 5.1, depth * 0.2 + 8),
        // it breaks across here and there, and the piece below stands a little otherwise
        part = Math.floor(depth * 0.16 + 3 * n2(fold * 3.3, 4.1)),
        tone =
          0.84 +
          0.07 * Math.floor(3 * n2(fold * 3.7 + 2, 6.4) + 0.5) +
          0.06 * Math.floor(3 * n2(fold * 7.1 + 3, part * 5.3)) -
          (across > 0.68 ? 0.1 : 0) -
          0.12 * (1 - hF / face);
      let r = 176 * tone,
        g = 207 * tone,
        b = 230 * tone;
      const ridge =
        (0.25 + 0.75 * n2(fold * 9.1, part * 2.3)) *
        smooth((across - wide) / 0.06) *
        (1 - smooth((across - wide - 0.14) / 0.05));
      r += (234 - r) * ridge * 0.85;
      g += (243 - g) * ridge * 0.85;
      b += (248 - b) * ridge * 0.85;
      const split =
        (0.35 + 0.65 * n2(fold * 4.7, part * 3.9)) * (1 - smooth((across - wide + 0.04) / 0.05));
      r += (70 - r) * split * 0.85;
      g += (106 - g) * split * 0.85;
      b += (138 - b) * split * 0.85;
      const block = Math.floor(al * 15 + 0.6 * n2(al * 3 + 1, 5.1));
      const jag = 0.3 + 1.8 * n2(block * 7.3, 2.1);
      // the top of the snout is snow: it runs on into the ice behind it
      const lip = f.end ? (top - hF) * 0.4 : depth;
      if (lip < jag) {
        const lit = 0.94 + 0.1 * n2(block * 3.1, 9.2);
        r = 214 * lit;
        g = 227 * lit;
        b = 238 * lit;
      }
      const dirt = f.end ? 1 - smooth((hF - 0.6 - 1.2 * n2(al * 11 + 3, 2.2)) / 0.8) : 0;
      r += (118 - r) * dirt * 0.6;
      g += (112 - g) * dirt * 0.6;
      b += (100 - b) * dirt * 0.6;
      // its right side is turned from the light, and grit runs down along both its edges
      const turned = 1 - 0.2 * smooth((al - 0.05) / 0.35),
        edge =
          smooth((Math.abs(al) - 0.27) / 0.1) * smooth((n2(al * 24 + 3, hF * 0.12) - 0.4) / 0.2);
      r = r * turned + (126 - r * turned) * edge * 0.6;
      g = g * turned + (120 - g * turned) * edge * 0.6;
      b = b * (0.4 + 0.6 * turned) + (104 - b) * edge * 0.6;
      const cx = (al - CAVE_C) / CAVE_HW;
      if (f.end && Math.abs(cx) < 1) {
        // the gate the melt runs out of: a low broken arch in the ice, dark inside, its roof
        // thick enough to see the blue underside of, with a lit lip round it
        const lean = cx + 0.12 * (1 - cx * cx),
          H =
            face *
            0.56 *
            Math.sqrt(1 - lean * lean) *
            (0.86 + 0.24 * n2(al * 10 + 2, 4.4) + 0.16 * n2(al * 27 + 5, 1.7)),
          hollow = smooth((H - hF) / 0.4 + 0.5),
          roof = 1 - smooth((H - hF - 0.5 - 1.1 * n2(al * 21 + 7, 2.6)) / 0.6),
          lipOf = (1 - smooth((hF - H) / 1.1)) * (1 - hollow) * n2(al * 17 + 1, 6.2) * 1.3;
        r += (232 - r) * lipOf * 0.85;
        g += (240 - g) * lipOf * 0.85;
        b += (245 - b) * lipOf * 0.85;
        // darkest at the back; the water on its floor takes a little light
        const floor = 1 - smooth((hF - 0.5) / 0.8);
        r += (12 + 52 * roof + 22 * floor - r) * hollow;
        g += (36 + 78 * roof + 56 * floor - g) * hollow;
        b += (52 + 94 * roof + 60 * floor - b) * hollow;
      }
      over(o, r, g, b, iw);
    }
  }
}
