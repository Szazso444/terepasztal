import { tileLevels } from '../world/elevation';
import { Terrain } from '../world/tiles';
import { Headwater, fallDrop, fallEdge, headwaterOf } from '../world/waterfalls';
import {
  LOW_HALF,
  blockAt,
  along,
  courseOf,
  over,
  swell,
  type Block,
  type Course,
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

const stones = [0, 0, 0];
/** How far (x, y) is out of the ice of tile `of`, its end broken off over the melt. */
function iceEdge(c: Channels, map: LandscapeMap, of: number, x: number, y: number) {
  let d = iceLine(c, map, of, x, y);
  for (const f of c.fronts.get(of) ?? [])
    if (f.end) d = Math.max(d, (x - f.mx) * f.dx + (y - f.my) * f.dy - 0.1);
  return d;
}
const serac: Block = { joint: 0, dx: 0, dy: 0, own: 0 };
/**
 * World px the three sizes of ice are wide and tall on the screen: the great towers that lead, a third
 * of the glacier's width each, the middle ones some of them have come apart into, and the crumbs at its
 * sides and its foot.
 */
const SERACS = [
  [13, 21],
  [7.5, 11],
  [5.2, 5.4],
] as const;
/**
 * The ice over tile `i`, ice or beside it: old ice broken into blocks as the crags are, each with a lit
 * top, a blue side and a shaded one and a deep joint round it. A block lies in the glacier or not as
 * its middle does, so the ice ends in corners and not along a line; what it has melted off is wet
 * earth and rubble, up to which the turf comes. On a `steep` face (0 to 1) the sides of the blocks are
 * seen, on a level one their tops, under snow that hides most of the joints.
 */
export function iceSideAt(
  c: Channels,
  map: LandscapeMap,
  i: number,
  x: number,
  y: number,
  z: number,
  steep: number,
  /** how much of the smooth ice of the ground's own painting is there */
  under: number,
  winter: number,
  gravel: (out: number[]) => void,
  o: Lay,
) {
  const own = map.terrain[i] === Terrain.Ice;
  let d = 9,
    of = i;
  if (own) d = iceEdge(c, map, i, x, y);
  else
    for (let s = 0; s < 4; s++) {
      const n = i + DX[s] + DY[s] * map.w;
      if (map.terrain[n] !== Terrain.Ice || Math.abs((n % map.w) - (i % map.w)) > 1) continue;
      const e = iceEdge(c, map, n, x, y);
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
    lump = n2(wx * 6.1 + 3, wy * 6.1 + 5);
  /** The block of size `n` at the point, and how far out of the ice its middle lies. */
  const take = (n: number) => {
    const [wide, tall] = SERACS[n];
    // the fields of the sizes have nothing to do with each other
    blockAt(sx + n * 91, sy + n * 57, wide, tall, serac);
    const px = serac.dx * wide,
      py = serac.dy * tall;
    return iceEdge(c, map, of, x + px / 64 + py / 32, y + py / 32 - px / 64);
  };
  // ice hangs down the glacier's own steps and not down the walls of its bed
  let fall = false;
  for (const f of c.fronts.get(of) ?? [])
    fall ||= Math.abs((x - f.mx) * f.dx + (y - f.my) * f.dy) < 0.36;
  if (!fall && steep > 0.5) d = Math.max(d, 0.06);
  let size = 0,
    mid = take(0);
  if (mid > -0.06 || d > -0.05) mid = take((size = 2));
  else if (serac.own < 0.4) mid = take((size = 1));
  if ((mid > -0.015 && d > -0.04) || d > 0.05) {
    const reach = (0.05 + 0.13 * lump) * (1 - 0.8 * steep),
      out = 1 - smooth((d - reach) / 0.03);
    if (map.terrain[i] === Terrain.Water || (out <= 0 && under <= 0)) return;
    // turf comes up to the ice between the heaps
    const bare = own ? 1 : smooth((n2(wx * 8 + 31, wy * 8 + 3) - 0.34) / 0.06);
    gravel(stones);
    // nothing of the smooth ice under all this is left to see
    over(o, stones[0], stones[1], stones[2], Math.max(out * bare, under));
    return;
  }
  const { dx, dy } = serac,
    rim = size === 2 ? 1 : 0,
    // the calm plates above and between the falls lie under snow
    calm = (1 - rim) * (1 - smooth((steep - 0.12) / 0.2)),
    brow = calm > 0.5 ? -9 : 0.3 - 0.2 * rim + 0.3 * dx + 0.14 * Math.abs(dx),
    // the whole has one light side, to the upper left, and one in shade: ice that has none to its right
    away = smooth((iceEdge(c, map, of, x + 12 / 64, y - 12 / 64) + 0.12) / 0.16),
    tone = (0.98 + 0.05 * (n2(sx * 0.04, sy * 0.05) - 0.5)) * (1 - 0.15 * away);
  let r = 222,
    g = 232,
    b = 239;
  if (calm > 0.5) {
    // broad soft drifts, and here and there the blue of the ice
    const drift = smooth((n2(sx * 0.12 + 5, sy * 0.2) - 0.46) / 0.1);
    r -= 14 * drift;
    g -= 8 * drift;
    b -= 3 * drift;
  } else if (dy <= brow) {
    const shaded = dx < -0.05 - 0.12 * dy;
    r = shaded ? 98 : 166;
    g = shaded ? 139 : 198;
    b = shaded ? 170 : 218;
    // long cracks run down it with the fall
    if (!rim) {
      const line = Math.abs(n2(sx * 0.3 + 0.9 * n2(sy * 0.09, 4), sy * 0.035 + 7) - 0.5);
      if (line < 0.035) {
        r -= 34;
        g -= 28;
        b -= 20;
      } else if (line < 0.075) {
        r += 20;
        g += 15;
        b += 10;
      }
    }
  } else if (dy - brow < (rim ? 0.1 : 0.045)) {
    r = 241;
    g = 246;
    b = 249;
  }
  r *= tone;
  g *= tone;
  b *= tone;
  // grit melts out of it toward its sides
  const dirty =
    smooth((d + 0.22) / 0.2) * smooth((n2(sx * 0.55 + 7, sy * 0.8) - 0.52) / 0.08) * 0.55;
  r += (150 - r) * dirty;
  g += (142 - g) * dirty;
  b += (124 - b) * dirty;
  if (winter > 0) {
    // between the snows it is bluer than they are
    r -= 26 * winter;
    g -= 8 * winter;
  }
  // most joints are only a bluer line; a cleft or two between the towers is deep
  const cleft = size === 0 && calm < 0.5 && (serac.own * 13.1) % 1 > 0.6 ? 1 : 0,
    joint =
      (1 - smooth((serac.joint - 0.02 - 0.05 * cleft) / (size === 2 ? 0.1 : 0.06))) *
      (calm > 0.5 ? 0 : 1);
  r += ((cleft ? 30 : rim ? 104 : 72) - r) * joint * 0.9;
  g += ((cleft ? 66 : rim ? 142 : 114) - g) * joint * 0.9;
  b += ((cleft ? 94 : rim ? 170 : 148) - b) * joint * 0.9;
  over(o, r, g, b, 1);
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
