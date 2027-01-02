import { hash2 } from '../engine/rng';
import { Biome, Terrain } from '../world/tiles';
import {
  FIRST_WILD,
  Material,
  WILD_CELLS,
  groundMaterial,
  materialAt,
  type LandscapeMap,
} from './landscapeModel';
import { channelsOf, isRiver, riverWater } from './waterPaint';
import { isLand, isStill, shoreOf } from './water/shore';

/** Each sheet's wild sheet of the same scale (`shareWildSheet`); none until it has loaded. */
const wildSheets = new WeakMap<Uint8ClampedArray, Uint8ClampedArray>();
/** The wild sheet to read wherever the painter reads `sheet`. */
export function shareWildSheet(sheet: Uint8ClampedArray, wild: Uint8ClampedArray) {
  wildSheets.set(sheet, wild);
}
/** Whether the wild sheet reached the painter. */
export const hasWildSheet = (sheet: Uint8ClampedArray) => wildSheets.has(sheet);
/** What a material of the wild sheet stands in for while that sheet is missing. */
const WILD_FALLBACK = [
  Material.Water,
  Material.Sand,
  Material.Sand,
  Material.Water,
  Material.Water,
  Material.Rock,
  Material.Mountain,
  Material.Rock,
  Material.Rock,
  Material.Rock,
  Material.Rock,
  Material.Rock,
];
/**
 * A texel of a picture of the wild sheet (a fall's sheet, an ice cliff), where it repeats: `u` and
 * `v` wrap at 1. Grey where the sheet is missing.
 */
export function wildTexel(
  samples: Uint8ClampedArray,
  material: number,
  u: number,
  v: number,
  out: number[],
) {
  const sheet = wildSheets.get(samples);
  if (!sheet) {
    out[0] = out[1] = out[2] = 170;
    return;
  }
  const size = Math.round(Math.sqrt(sheet.length / (4 * WILD_CELLS)));
  out[0] = out[1] = out[2] = 0;
  addTexel(
    sheet,
    size,
    material - FIRST_WILD,
    (u - Math.floor(u)) * size,
    (v - Math.floor(v)) * size,
    1,
    out,
  );
}

/** Slow world-space variation, so light/balanced/rich areas never form tile-sized squares. */
export function grassDetail(x: number, y: number) {
  const n = surfaceNoise(x * 0.24, y * 0.24, 911);
  return 0.48 + 0.3 * smooth((n - 0.2) / 0.3) + 0.22 * smooth((n - 0.55) / 0.25);
}
const smooth = (x: number) => {
  x = Math.max(0, Math.min(1, x));
  return x * x * (3 - 2 * x);
};
/**
 * The lattice squares last read, by seed: a painter goes from one pixel to the next, and most of its
 * noise is so slow that many pixels in a row lie in one square. Four numbers of a square each: its
 * corners' draws a, b - a, c - a and a - b - c + d, and beside them which square it is.
 */
const SQUARES = 512,
  squareOf = new Float64Array(SQUARES * 3).fill(NaN),
  drawn = new Float64Array(SQUARES * 4);
/** Smooth value noise, 0 to 1. */
export function surfaceNoise(x: number, y: number, seed: number) {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    k = (Math.imul(seed, 0x9e3779b1) >>> 23) * 3,
    j = (k / 3) * 4;
  if (squareOf[k] !== ix || squareOf[k + 1] !== iy || squareOf[k + 2] !== seed) {
    const a = hash2(ix, iy, seed),
      b = hash2(ix + 1, iy, seed),
      c = hash2(ix, iy + 1, seed),
      d = hash2(ix + 1, iy + 1, seed);
    squareOf[k] = ix;
    squareOf[k + 1] = iy;
    squareOf[k + 2] = seed;
    drawn[j] = a;
    drawn[j + 1] = b - a;
    drawn[j + 2] = c - a;
    drawn[j + 3] = a - b - c + d;
  }
  const s = x - ix,
    t = y - iy,
    u = s * s * (3 - 2 * s),
    v = t * t * (3 - 2 * t);
  return drawn[j] + drawn[j + 1] * u + drawn[j + 2] * v + drawn[j + 3] * u * v;
}
/**
 * How far, at most, the borders between materials wander off the tiles' own edges, in tiles along
 * either axis, in three swells: a long one over some eleven tiles that bends a long border, one
 * over four that makes it meander, and a fine one over a tile and a quarter that roughens it. Draw
 * time only: the terrain and biome planes are untouched. The steepest each can make the offset
 * (3 times its size times its frequency) adds up to under 1 per tile, so a border bends and never
 * folds back on itself.
 */
export const WANDER_LARGE = 0.55;
export const WANDER_MID = 0.4;
export const WANDER_SMALL = 0.15;
export const MAX_WANDER = WANDER_LARGE + WANDER_MID + WANDER_SMALL;
/** The share of the wander a coast (land against water) takes: the shore stays near its tiles. */
export const COAST_WANDER = 0.65;
/** The wander's noise lattice is turned this far off the tile axes, so its swells are not square. */
const TURN = [Math.cos(0.52), Math.sin(0.52)] as const;
/**
 * The offset of the borders at world point (wx, wy), tiles, in `out`: smooth value noise of the
 * world position alone, so every chunk, whatever its origin, reads the same offset. At most
 * MAX_WANDER on either axis (the painter's fine warp, far faster, is what crinkles a border).
 */
export function borderWander(wx: number, wy: number, out: number[]) {
  const a = wx * TURN[0] + wy * TURN[1],
    b = wy * TURN[0] - wx * TURN[1];
  out[0] =
    WANDER_LARGE * (surfaceNoise(a * 0.09, b * 0.09, 1301) * 2 - 1) +
    WANDER_MID * (surfaceNoise(a * 0.25, b * 0.25, 1311) * 2 - 1) +
    WANDER_SMALL * (surfaceNoise(a * 0.8, b * 0.8, 1303) * 2 - 1);
  out[1] =
    WANDER_LARGE * (surfaceNoise(a * 0.09 + 37.3, b * 0.09 - 11.9, 1307) * 2 - 1) +
    WANDER_MID * (surfaceNoise(a * 0.25 - 23.1, b * 0.25 + 8.7, 1313) * 2 - 1) +
    WANDER_SMALL * (surfaceNoise(a * 0.8 - 5.1, b * 0.8 + 19.7, 1309) * 2 - 1);
}

/**
 * Per tile, how freely a border may wander there: 0 on a river's or a glacier's tile, where the
 * channel is cut to the tile's own geometry, and on stone, whose edge has to stand where the steps of
 * the mountain are; rising to 1 two tiles from one. It is kept with the terrain plane, which the
 * painter gets anew with every change of the map. Null: none of these on the map, wander everywhere.
 */
const calms = new WeakMap<Uint8Array, Float32Array | null>();
const STILL: ReadonlySet<number> = new Set([Terrain.Ice, Terrain.Rock, Terrain.Mountain]);
function calmOf(map: LandscapeMap): Float32Array | null {
  const known = calms.get(map.terrain);
  if (known !== undefined) return known;
  const { w, h, terrain } = map;
  const source = (i: number) => STILL.has(terrain[i]) || isRiver(map, i);
  let calm: Float32Array | null = null;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!source(y * w + x)) continue;
      calm ??= new Float32Array(w * h).fill(1);
      // the tiles within two of it: 0 on it, up to 1 at two tiles
      for (let v = Math.max(0, y - 2); v <= Math.min(h - 1, y + 2); v++)
        for (let u = Math.max(0, x - 2); u <= Math.min(w - 1, x + 2); u++) {
          const near = smooth((Math.hypot(u - x, v - y) - 0.5) / 1.5);
          if (near < calm[v * w + u]) calm[v * w + u] = near;
        }
    }
  calms.set(terrain, calm);
  return calm;
}
/** The calm at map point (x, y): the tile calms interpolated between the tiles' centres. */
function calmAt(calm: Float32Array, map: LandscapeMap, x: number, y: number) {
  const fx = Math.max(0, Math.min(map.w - 1, x)),
    fy = Math.max(0, Math.min(map.h - 1, y)),
    ix = Math.min(map.w - 2, Math.floor(fx)),
    iy = Math.min(map.h - 2, Math.floor(fy));
  if (ix < 0 || iy < 0) return calm[Math.round(fy) * map.w + Math.round(fx)];
  const u = fx - ix,
    v = fy - iy,
    k = iy * map.w + ix;
  return (
    (calm[k] * (1 - u) + calm[k + 1] * u) * (1 - v) +
    (calm[k + map.w] * (1 - u) + calm[k + map.w + 1] * u) * v
  );
}

/**
 * How much of a coast map point (x, y) is, 0 on land two tiles from water to 1 at the water's own
 * edge and in it: the water of the four tiles round the point, interpolated between their centres
 * and doubled, so it climbs over the half tile of land beside the shore and is whole from there.
 * Continuous, so the borders' wander eases toward the coast's instead of jumping where the point
 * crosses into its reach.
 */
function shoreShare(map: LandscapeMap, x: number, y: number) {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    u = x - ix,
    v = y - iy,
    w = (tx: number, ty: number) => (materialAt(map, tx, ty) === Material.Water ? 1 : 0),
    g =
      (w(ix, iy) * (1 - u) + w(ix + 1, iy) * u) * (1 - v) +
      (w(ix, iy + 1) * (1 - u) + w(ix + 1, iy + 1) * u) * v;
  return smooth(g * 2);
}

/**
 * How far a border between two kinds of ground drifts in the open, in tiles along either axis, in
 * two swells: a very slow one, some twenty-five tiles across, so that a long straight border of the
 * generated map (a biome's edge runs dead straight over forty tiles) bends in broad bays and
 * headlands, and one of some nine tiles that sets smaller ones into them, where `borderWander` only
 * roughens it. Draw time only, like the wander. The steepest of each is 3 times its size times its
 * frequency, 0.6 of a tile per tile together, so a border bends and never folds.
 */
const DRIFTS = [
  { size: 2.4, frequency: 0.04, seed: 1321 },
  { size: 1, frequency: 0.108, seed: 1361 },
] as const;
/** How far both together move a point at most, tiles along either axis. */
export const DRIFT = DRIFTS.reduce((sum, d) => sum + d.size, 0);
/**
 * Tiles from water, ice or stone (a rock or mountain tile, whose relief the material has to follow)
 * where the drift starts, and where it is whole. Within the first it is nothing, so everything the
 * painter, the bridges and the shore read round the water, and the stone's own edge, is as it was
 * (REACH); between the two it eases in over a stretch long enough not to fold the ground (on the
 * generated maps, 96 tiles across and a quarter water, the open ground beyond DRIFT_FULL is rare, so
 * it is the ramp that carries most of the drift).
 */
export const DRIFT_FROM = 2.5;
export const DRIFT_FULL = 6.5;
/**
 * The same for the smaller swell, which can come in faster: between a lake and a few stones the slow
 * one never got going, and the borders there stood as straight as they were made.
 */
const NEAR_FROM = 1.5;
const NEAR_FULL = 4;
/**
 * Of each swell, the corner values of the lattice cell the last `borderDrift` read (both axes, four
 * corners each): the painter walks pixel after pixel, thousands to a cell, so the hashes are made
 * once per cell and not once per point. The value is the same either way.
 */
const driftCells = DRIFTS.map(() => ({ x: NaN, y: NaN, corners: new Float64Array(8) }));
/**
 * The offset of the open ground's borders at world point (wx, wy), tiles, in `out`, with as much of
 * the slow swell and of the smaller one as `slow` and `small` say.
 */
export function borderDrift(wx: number, wy: number, out: number[], slow = 1, small = 1) {
  out[0] = out[1] = 0;
  for (let n = 0; n < DRIFTS.length; n++) {
    const share = n ? small : slow;
    if (share <= 0) continue;
    const { size, frequency, seed } = DRIFTS[n],
      cell = driftCells[n],
      corners = cell.corners,
      a = (wx * TURN[0] + wy * TURN[1]) * frequency,
      b = (wy * TURN[0] - wx * TURN[1]) * frequency,
      ix = Math.floor(a),
      iy = Math.floor(b);
    if (ix !== cell.x || iy !== cell.y) {
      for (let axis = 0; axis < 2; axis++) {
        const own = seed + axis * 6;
        corners[axis * 4] = hash2(ix, iy, own);
        corners[axis * 4 + 1] = hash2(ix + 1, iy, own);
        corners[axis * 4 + 2] = hash2(ix, iy + 1, own);
        corners[axis * 4 + 3] = hash2(ix + 1, iy + 1, own);
      }
      cell.x = ix;
      cell.y = iy;
    }
    const u = smooth(a - ix),
      v = smooth(b - iy);
    for (let axis = 0; axis < 2; axis++) {
      const k = axis * 4,
        c0 = corners[k],
        c1 = corners[k + 1],
        c2 = corners[k + 2],
        c3 = corners[k + 3];
      out[axis] +=
        share * size * ((c0 + (c1 - c0) * u + (c2 - c0) * v + (c0 - c1 - c2 + c3) * u * v) * 2 - 1);
    }
  }
}

/**
 * Per tile, the distance in tiles from the nearest water, ice or stone tile, up to DRIFT_FULL + 2
 * (so that the values the drift reads between two tiles are true up to DRIFT_FULL). The
 * terrain plane does not change once a map is made, so it is kept with it.
 */
const openRanges = new WeakMap<Uint8Array, Float32Array>();
function openRangeOf(map: LandscapeMap): Float32Array {
  const known = openRanges.get(map.terrain);
  if (known) return known;
  const { w, h, terrain } = map,
    range = new Float32Array(w * h).fill(DRIFT_FULL + 2),
    D = Math.SQRT2;
  for (let i = 0; i < w * h; i++) {
    const t = terrain[i];
    if (t === Terrain.Water || t === Terrain.Ice || t === Terrain.Rock || t === Terrain.Mountain)
      range[i] = 0;
  }
  // a two-pass chamfer distance: down and right, then up and left
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let d = range[i];
      if (x > 0) d = Math.min(d, range[i - 1] + 1);
      if (y > 0) {
        d = Math.min(d, range[i - w] + 1);
        if (x > 0) d = Math.min(d, range[i - w - 1] + D);
        if (x < w - 1) d = Math.min(d, range[i - w + 1] + D);
      }
      range[i] = d;
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let d = range[i];
      if (x < w - 1) d = Math.min(d, range[i + 1] + 1);
      if (y < h - 1) {
        d = Math.min(d, range[i + w] + 1);
        if (x < w - 1) d = Math.min(d, range[i + w + 1] + D);
        if (x > 0) d = Math.min(d, range[i + w - 1] + D);
      }
      range[i] = d;
    }
  openRanges.set(terrain, range);
  return range;
}
/** The last map `openRange` read and its ranges, so the lookup is not paid for at every pixel. */
let lastTerrain: Uint8Array | null = null,
  lastRange: Float32Array | null = null;
/** How far map point (x, y) is from water, ice or stone, in tiles, up to DRIFT_FULL. */
function openRange(map: LandscapeMap, x: number, y: number) {
  let range: Float32Array;
  if (map.terrain === lastTerrain && lastRange) range = lastRange;
  else {
    range = openRangeOf(map);
    lastTerrain = map.terrain;
    lastRange = range;
  }
  const fx = Math.max(0, Math.min(map.w - 1, x)),
    fy = Math.max(0, Math.min(map.h - 1, y)),
    ix = Math.min(map.w - 2, Math.floor(fx)),
    iy = Math.min(map.h - 2, Math.floor(fy));
  if (ix < 0 || iy < 0) return range[Math.round(fy) * map.w + Math.round(fx)];
  const u = fx - ix,
    v = fy - iy,
    k = iy * map.w + ix;
  return (
    (range[k] * (1 - u) + range[k + 1] * u) * (1 - v) +
    (range[k + map.w] * (1 - u) + range[k + map.w + 1] * u) * v
  );
}
const slowShare = (d: number) => smooth((d - DRIFT_FROM) / (DRIFT_FULL - DRIFT_FROM)),
  smallShare = (d: number) => smooth((d - NEAR_FROM) / (NEAR_FULL - NEAR_FROM));
/** How much of the slow drift map point (x, y) takes: 0 within DRIFT_FROM tiles of water, ice or stone, 1 from DRIFT_FULL. */
export function driftShare(map: LandscapeMap, x: number, y: number) {
  return slowShare(openRange(map, x, y));
}
/** The drift of the open ground's borders at map point (x, y), tiles, in `out`: none near water, ice or stone. */
export function openDrift(map: LandscapeMap, x: number, y: number, out: number[]) {
  driftAt(map, openRange(map, x, y), x, y, out);
}
function driftAt(map: LandscapeMap, d: number, x: number, y: number, out: number[]) {
  if (d > NEAR_FROM)
    borderDrift(x + map.originX, y + map.originY, out, slowShare(d), smallShare(d));
  else out[0] = out[1] = 0;
}

const swell = [0, 0],
  drift = [0, 0];
/** From this range on (openRange) none of the four tiles round a point can be water. */
const NO_WATER = 2.5;
export function surfaceLocation(
  map: LandscapeMap,
  x: number,
  y: number,
): readonly [number, number] {
  // the ground's painter and the blend ask for one point one after the other
  if (x !== placed.x || y !== placed.y || map !== placed.map) {
    placed.at = locate(map, x, y);
    placed.map = map;
    placed.x = x;
    placed.y = y;
  }
  return placed.at;
}
const placed = {
  map: null as LandscapeMap | null,
  x: NaN,
  y: NaN,
  at: [0, 0] as readonly [number, number],
};
function locate(map: LandscapeMap, x: number, y: number): readonly [number, number] {
  const wx = x + map.originX,
    wy = y + map.originY,
    range = openRange(map, x, y),
    dry = range > NO_WATER;
  const coastal =
    !dry &&
    (materialAt(map, x, y) === 5 ||
      materialAt(map, x + 0.4, y) === 5 ||
      materialAt(map, x - 0.4, y) === 5 ||
      materialAt(map, x, y + 0.4) === 5 ||
      materialAt(map, x, y - 0.4) === 5);
  const width = coastal ? 0.22 : 0.29;
  const q = (surfaceNoise(wx * 10, wy * 10, 65) - 0.5) * (coastal ? 0.11 : 0.22);
  // the borders' slow wander, less beside water and none beside a river, a glacier or stone
  borderWander(wx, wy, swell);
  const calm = calmOf(map),
    free =
      (dry ? 1 : 1 - (1 - COAST_WANDER) * shoreShare(map, x, y)) *
      (calm ? calmAt(calm, map, x, y) : 1);
  // and, away from water and stone, the wide drift that bends a long straight border
  driftAt(map, range, x, y, drift);
  return [
    x + (surfaceNoise(wx * 3.1, wy * 3.1, 5) - 0.5) * width * 2 + q + swell[0] * free + drift[0],
    y +
      (surfaceNoise(wx * 3.1, wy * 3.1, 11) - 0.5) * width * 2 +
      q * 0.7 +
      swell[1] * free +
      drift[1],
  ];
}

/** Where between two tile centres (tile units from the first) the blend's seam starts, and how wide it is. */
export const SEAM = 0.47,
  SEAM_WIDTH = 0.06;
/**
 * The blend of a point holds SLOTS materials: those of the four tiles round it, then the still
 * water, then the beach. The list has the materials first, then their weights (from SLOT_WEIGHT)
 * and the tiles they are of (from SLOT_TILE).
 */
export const SLOTS = 6,
  SLOT_WEIGHT = SLOTS,
  SLOT_TILE = SLOTS * 2,
  BLEND_SIZE = SLOTS * 3;
export const WATER_SLOT = 4;
const BEACH_SLOT = 5;
/** Per map, whether marsh lies within two tiles of a tile: 0 not yet asked, 1 no, 2 yes. */
const bogs = new WeakMap<object, Uint8Array>();
/** Whether tile `i` lies in the marsh or by it, so that its ground runs down to the sand there. */
function boggy(map: LandscapeMap, i: number) {
  let list = bogs.get(map.terrain);
  if (!list) bogs.set(map.terrain, (list = new Uint8Array(map.w * map.h)));
  if (!list[i]) {
    const x = i % map.w,
      y = Math.floor(i / map.w);
    list[i] = 1;
    for (let b = Math.max(0, y - 2); b <= Math.min(map.h - 1, y + 2); b++)
      for (let a = Math.max(0, x - 2); a <= Math.min(map.w - 1, x + 2); a++)
        if (
          map.terrain[b * map.w + a] !== Terrain.Water &&
          (map.climate?.[b * map.w + a] ?? map.biome[b * map.w + a]) === Biome.Swamp
        )
          list[i] = 2;
  }
  return list[i] === 2;
}

/**
 * What is painted at map point (x, y), in `out`: the materials of the four tiles the borders'
 * wander leads to, feathered over a 0.06-tile strip that follows their irregular interlock; over
 * them the beach and the still water, each to the smooth line of its own (water/shore.ts). A tile
 * of still water or of the beach has no say as a tile: past its line the ground nearest to the
 * point goes on. `sink` moves the still water's line that many tiles out from the shore, so what
 * the bottom is painted with shows under the water's drawing.
 */
export function surfaceBlend(
  map: LandscapeMap,
  x: number,
  y: number,
  out: number[],
  sink = 0,
  location?: readonly number[],
) {
  const shore = shoreOf(map);
  // beside a river's mouth the water keeps its line: the river's own picture runs into it there
  const out0 = sink && shore.any ? sink * (1 - smooth(shore.river(x, y) * 3)) : 0,
    still = shore.share(x, y, out0);
  out[WATER_SLOT] = out[BEACH_SLOT] = Material.Water;
  out[SLOT_WEIGHT + WATER_SLOT] = still;
  out[SLOT_WEIGHT + BEACH_SLOT] = 0;
  const water = still > 0 ? shore.nearest(x, y, isStill) : -1;
  out[SLOT_TILE + WATER_SLOT] = out[SLOT_TILE + BEACH_SLOT] = Math.max(0, water);
  if (still >= 1) {
    for (let m = 0; m < 4; m++) {
      out[m] = Material.Water;
      out[SLOT_WEIGHT + m] = 0;
      out[SLOT_TILE + m] = Math.max(0, water);
    }
    return;
  }
  const [u, v] = location ?? surfaceLocation(map, x, y),
    ix = Math.floor(u),
    iy = Math.floor(v);
  const fx = smooth((u - ix - SEAM) / SEAM_WIDTH),
    fy = smooth((v - iy - SEAM) / SEAM_WIDTH);
  out[0] = materialAt(map, ix, iy);
  out[1] = materialAt(map, ix + 1, iy);
  out[2] = materialAt(map, ix, iy + 1);
  out[3] = materialAt(map, ix + 1, iy + 1);
  out[SLOT_WEIGHT] = (1 - fx) * (1 - fy);
  out[SLOT_WEIGHT + 1] = fx * (1 - fy);
  out[SLOT_WEIGHT + 2] = (1 - fx) * fy;
  out[SLOT_WEIGHT + 3] = fx * fy;
  // the tiles the four materials are of, off the map its edge tile as materialAt reads
  const at = (tx: number, ty: number) =>
    Math.max(0, Math.min(map.h - 1, ty)) * map.w + Math.max(0, Math.min(map.w - 1, tx));
  out[SLOT_TILE] = at(ix, iy);
  out[SLOT_TILE + 1] = at(ix + 1, iy);
  out[SLOT_TILE + 2] = at(ix, iy + 1);
  out[SLOT_TILE + 3] = at(ix + 1, iy + 1);
  if (!shore.any) return;

  // the beach's inland border is ragged as the ground's own borders are
  const wx = x + map.originX,
    wy = y + map.originY,
    fray =
      (surfaceNoise(wx * 2.7, wy * 2.7, 1401) - 0.5) * 0.3 +
      (surfaceNoise(wx * 9, wy * 9, 1409) - 0.5) * 0.16;
  let beach = shore.beach(x, y, fray),
    rivers = 0;
  const { kind, sand } = shore,
    own = at(Math.round(x), Math.round(y)),
    // the ground that goes on where a tile gives way is read near the point, its border ragged
    nx = x + (u - x) * 0.35,
    ny = y + (v - y) * 0.35;
  for (let m = 0; m < 4; m++) {
    const w = out[SLOT_WEIGHT + m];
    if (!w) continue;
    const tile = out[SLOT_TILE + m];
    if (isRiver(map, tile)) {
      rivers += w;
      continue;
    }
    const lies = isStill(kind[tile]);
    if (lies && isRiver(map, own)) {
      // the warp reads past a river's mouth: the river goes on up to the still water's line
      out[SLOT_TILE + m] = own;
      rivers += w;
      continue;
    }
    if (!lies && !(sand[tile] && beach < 1)) continue;
    let ground = shore.nearest(nx, ny, (k, i) => isLand(k) && !sand[i]);
    if (ground < 0) {
      // sand alone is near: the beach has all of it
      if (sand[tile] || shore.nearest(nx, ny, isLand) >= 0) beach = 1;
      ground = tile;
    }
    out[SLOT_TILE + m] = ground;
    out[m] = isLand(kind[ground])
      ? materialAt(map, ground % map.w, Math.floor(ground / map.w))
      : groundMaterial(map.climate?.[ground] ?? map.biome[ground]);
  }
  // moss and tussocks end on sand in a broken line, not in a haze
  if (beach > 0 && beach < 1 && boggy(map, own)) {
    const wx = (x + map.originX) / 0.16,
      wy = (y + map.originY) / 0.16;
    beach = Math.max(
      0,
      Math.min(
        1,
        (beach -
          0.5 +
          (surfaceNoise(wx, wy, 2957) * 0.55 +
            surfaceNoise(wx * 2.7, wy * 2.7, 2963) * 0.45 -
            0.5) *
            1.15) *
          8 +
          0.5,
      ),
    );
  }
  const land = 1 - still;
  if (beach > 0) {
    const tile = shore.nearest(x, y, (k, i) => sand[i] > 0);
    if (tile < 0) beach = 0;
    else {
      out[BEACH_SLOT] = sand[tile] === 2 ? Material.Beach : Material.Sand;
      out[SLOT_TILE + BEACH_SLOT] = tile;
      out[SLOT_WEIGHT + BEACH_SLOT] = land * beach * (1 - rivers);
    }
  }
  for (let m = 0; m < 4; m++) {
    if (!out[SLOT_WEIGHT + m]) continue;
    out[SLOT_WEIGHT + m] *= isRiver(map, out[SLOT_TILE + m]) ? land : land * (1 - beach);
  }
}
/** The material that has the most of map point (x, y); a river's tile is water, bank and all. */
export function surfaceMaterial(
  map: LandscapeMap,
  x: number,
  y: number,
  /** what `surfaceLocation` says of the point, where it is known */
  location?: readonly number[],
) {
  surfaceBlend(map, x, y, blendAt, 0, location);
  let best = 0;
  for (let m = 1; m < SLOTS; m++)
    if (blendAt[SLOT_WEIGHT + m] > blendAt[SLOT_WEIGHT + best]) best = m;
  return blendAt[best];
}

const blendAt: number[] = new Array(BLEND_SIZE).fill(0);
/**
 * The landscape painter's water at map point (x, y): the share of the water material in the blend
 * it paints there (`surfaceBlend`, left in `blend`), from 0 (none) to 1 (water alone). The edge
 * of the water is where this falls from 1, inside a tile wherever the blend puts it. A paved tile
 * (a town's, `paved`) has none: the painter paves it over its water, and where the paving wears
 * out at its edge it shows the tile's own land (townPaving.ts). The painter
 * (landscape.worker.ts) weighs its colours by this, and bridges cut what stands in the water to it
 * (`underPaintedWater`), so the two can never disagree.
 */
export function paintedWater(
  map: LandscapeMap,
  x: number,
  y: number,
  paved = false,
  blend: number[] = blendAt,
  sink = 0,
): number {
  surfaceBlend(map, x, y, blend, sink);
  if (paved) return 0;
  let water = 0;
  if (!map.flowDir) {
    for (let m = 0; m < SLOTS; m++)
      if (blend[m] === Material.Water) water += blend[SLOT_WEIGHT + m];
    return water;
  }
  // a river is narrower than its tile
  const channels = channelsOf(map, 1);
  for (let m = 0; m < SLOTS; m++) {
    if (blend[m] !== Material.Water || !blend[SLOT_WEIGHT + m]) continue;
    const tile = blend[SLOT_TILE + m];
    water +=
      blend[SLOT_WEIGHT + m] * (isRiver(map, tile) ? riverWater(channels, map, tile, x, y) : 1);
  }
  return water;
}

/** The share of water at or above which a point is water alone (blend weights sum inexactly). */
const ALL_WATER = 1 - 1e-6;
/**
 * Farther than `surfaceLocation` moves a point (tile units, along either axis): the land's warp of
 * 0.29 and its tufts of 0.11 at most (the coast's warp is 0.22 and its tufts 0.055), and the borders' wander on top.
 */
export const REACH = 0.4 + MAX_WANDER;
/** Map offset along both axes of the point half a world pixel lower on screen. */
const HALF_PIXEL_DOWN = 1 / 64;
/**
 * Does the landscape paint map point (x, y) as water, for what stands in it (bridge supports)? Only
 * where it paints water alone (`paintedWater`): the soft shore, where the blend mixes water with
 * the bank, counts as bank, and so does a point whose picture blends into bank just below it (the
 * point half a world pixel lower on screen must be water too). The glints and foam in the water are
 * the water's own picture, not another material, so they count as water. Off the map nothing is
 * painted. `paved` tells a town's tiles by index (`y * w + x`), as the painter is told them.
 */
export function underPaintedWater(
  map: LandscapeMap,
  x: number,
  y: number,
  paved: (tile: number) => boolean = () => false,
): boolean {
  const water = (u: number, v: number) => {
    if (u < -0.5 || v < -0.5 || u >= map.w - 0.5 || v >= map.h - 0.5) return false;
    if (paved(Math.round(v) * map.w + Math.round(u))) return false;
    return shoreOf(map).share(u, v) >= 1 || paintedWater(map, u, v) >= ALL_WATER;
  };
  return water(x, y) && water(x + HALF_PIXEL_DOWN, y + HALF_PIXEL_DOWN);
}

/** Centre window of each illustrated tile, as packed by tools/terrain-surfaces.mjs. */
const SURFACE_WINDOW = [0.25, 0.3, 0.75, 0.7] as const;
/**
 * Source travel per tile. The illustrated tiles are pixel art drawn at about four source pixels
 * per art pixel; 0.4 shows one art pixel per world pixel, the density of the placed sprites.
 */
const SURFACE_RATE = 0.4;
/** Seam width in patch cells. Patch interiors show one unblended source sample. */
const PATCH_SEAM = 0.16;
const CANDIDATES = 6;
/** Busyness of each surface around a source point: 3×3 average of block contrast, 16×16 blocks. */
const BLOCKS = 16;
const busyness = new WeakMap<Uint8ClampedArray, Float32Array>();
function busynessMap(samples: Uint8ClampedArray, size: number) {
  let map = busyness.get(samples);
  if (map) return map;
  const block = size / BLOCKS,
    count = block * block,
    raw = new Float32Array(10 * BLOCKS * BLOCKS);
  map = new Float32Array(raw.length);
  for (let m = 0; m < 10; m++)
    for (let by = 0; by < BLOCKS; by++)
      for (let bx = 0; bx < BLOCKS; bx++) {
        let sum = 0,
          squares = 0;
        for (let y = 0; y < block; y++)
          for (let x = 0; x < block; x++) {
            const k = ((m * size + by * block + y) * size + bx * block + x) * 4,
              l = 0.3 * samples[k] + 0.59 * samples[k + 1] + 0.11 * samples[k + 2];
            sum += l;
            squares += l * l;
          }
        raw[(m * BLOCKS + by) * BLOCKS + bx] = squares / count - (sum / count) ** 2;
      }
  for (let m = 0; m < 10; m++)
    for (let by = 0; by < BLOCKS; by++)
      for (let bx = 0; bx < BLOCKS; bx++) {
        let total = 0;
        for (let y = Math.max(0, by - 1); y <= Math.min(BLOCKS - 1, by + 1); y++)
          for (let x = Math.max(0, bx - 1); x <= Math.min(BLOCKS - 1, bx + 1); x++)
            total += raw[(m * BLOCKS + y) * BLOCKS + x];
        map[(m * BLOCKS + by) * BLOCKS + bx] = total;
      }
  busyness.set(samples, map);
  return map;
}
/** A reduced copy of the sheet picks exactly the same patches as the sheet it came from. */
export function shareSurfaceDetail(sheet: Uint8ClampedArray, copy: Uint8ClampedArray) {
  busyness.set(copy, busynessMap(sheet, Math.round(Math.sqrt(sheet.length / 40))));
}
/** Source position (in cell texels) for texture coordinates a, b. */
function sourcePoint(material: number, a: number, b: number, size: number, out: number[]) {
  if (material === 7 || material === 9 || material >= FIRST_WILD) {
    // Screen-aligned like the illustrated tiles, so the painted boulder faces keep their upper-left
    // light instead of being turned 45° and flattened into paving. About 6 source pixels per pixel.
    out[0] = (0.5 + (a - b) * 0.7) * size;
    out[1] = (0.5 + (a + b - 1) * 0.35) * size;
    return;
  }
  const [x0, y0, x1, y1] = SURFACE_WINDOW;
  out[0] = ((0.5 + (a - b) * 0.19 - x0) / (x1 - x0)) * size;
  out[1] = (((material === 5 ? 0.5 : 0.49) + (a + b - 1) * 0.145 - y0) / (y1 - y0)) * size;
}
const point = [0, 0],
  scores = new Float64Array(CANDIDATES),
  sorted = new Float64Array(CANDIDATES);
// Patch choices are pure functions of material and patch; neighbouring pixels share them.
const CACHE = 4096,
  cacheKeys = new Int32Array(CACHE * 3).fill(-1 << 30),
  cacheValues = new Float64Array(CACHE * 2);
let cacheMap: Float32Array | null = null;
/**
 * Picks where patch (cx, cy) reads the source. Of six seeded choices, light areas take the calmest
 * and rich areas the busiest, so detail varies by selection while the texture keeps its contrast.
 */
function patchOffset(
  samples: Uint8ClampedArray,
  size: number,
  material: number,
  cx: number,
  cy: number,
  grid: number,
  out: number[],
) {
  const seed = (material + 1) * 29;
  if (material >= 5 && material !== 6) {
    // Water, rock and road take a plain seeded offset; rock's wider source mapping allows less.
    const spread = material === 7 || material === 9 || material >= FIRST_WILD ? 0.2 : 0.3;
    out[0] = (hash2(cx, cy, seed + 81) - 0.5) * spread;
    out[1] = (hash2(cx, cy, seed + 177) - 0.5) * spread;
    return;
  }
  const map = busynessMap(samples, size);
  if (map !== cacheMap) {
    cacheKeys.fill(-1 << 30);
    cacheMap = map;
  }
  const slot =
    (Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663) ^ (material * 83492791)) & (CACHE - 1);
  if (
    cacheKeys[slot * 3] === cx &&
    cacheKeys[slot * 3 + 1] === cy &&
    cacheKeys[slot * 3 + 2] === material
  ) {
    out[0] = cacheValues[slot * 2];
    out[1] = cacheValues[slot * 2 + 1];
    return;
  }
  const target = (grassDetail(cx / grid, cy / grid) - 0.48) / 0.52;
  for (let k = 0; k < CANDIDATES; k++) {
    const oa = (hash2(cx, cy, seed + 81 + k * 7) - 0.5) * 0.3,
      ob = (hash2(cx, cy, seed + 177 + k * 7) - 0.5) * 0.3;
    sourcePoint(material, 0.5 + oa, 0.5 + ob, BLOCKS, point);
    const bx = Math.max(0, Math.min(BLOCKS - 1, Math.floor(point[0]))),
      by = Math.max(0, Math.min(BLOCKS - 1, Math.floor(point[1])));
    scores[k] = sorted[k] = map[(material * BLOCKS + by) * BLOCKS + bx];
  }
  // The busyness rank this area wants among the candidates, then the candidate holding it.
  sorted.sort();
  const wanted = sorted[Math.round(Math.max(0, Math.min(1, target)) * (CANDIDATES - 1))];
  let best = 0;
  while (scores[best] !== wanted) best++;
  out[0] = cacheValues[slot * 2] = (hash2(cx, cy, seed + 81 + best * 7) - 0.5) * 0.3;
  out[1] = cacheValues[slot * 2 + 1] = (hash2(cx, cy, seed + 177 + best * 7) - 0.5) * 0.3;
  cacheKeys[slot * 3] = cx;
  cacheKeys[slot * 3 + 1] = cy;
  cacheKeys[slot * 3 + 2] = material;
}
/** Bilinear source texel, weighted into out. */
function addTexel(
  samples: Uint8ClampedArray,
  size: number,
  material: number,
  x: number,
  y: number,
  weight: number,
  out: number[],
) {
  x = Math.max(0, Math.min(size - 1.001, x - 0.5));
  y = Math.max(0, Math.min(size - 1.001, y - 0.5));
  const ix = Math.floor(x),
    iy = Math.floor(y),
    u = x - ix,
    v = y - iy,
    k = ((material * size + iy) * size + ix) * 4,
    row = size * 4;
  for (let c = 0; c < 3; c++)
    out[c] +=
      weight *
      ((samples[k + c] * (1 - u) + samples[k + 4 + c] * u) * (1 - v) +
        (samples[k + row + c] * (1 - u) + samples[k + row + 4 + c] * u) * v);
}
const offset = [0, 0];
/**
 * Illustrated source sampled in irregular world-space patches. Each patch reads one offset of the
 * source at full contrast; only a narrow warped seam blends neighbouring patches. `samples` holds
 * the ten square surface cells at any power-of-two size, so a reduced copy serves coarse chunks.
 */
/**
 * Water's broad light and shade, cell by cell: a box blur of the cell about a sixteenth of its side
 * wide, and the cell's mean, both of its painted texels alone (weighed by their alpha). A patch of water reads its picture less this blur, plus the mean, so
 * each patch keeps the picture's fine ripples but not the brightness of the stretch it happens to
 * read; the open sea then shows no tile-wide bands where the patches meet.
 */
const broadLight = new WeakMap<
  Uint8ClampedArray,
  Map<number, { blur: Uint8ClampedArray; mean: number[] }>
>();
function broadOf(sheet: Uint8ClampedArray, cell: number, size: number) {
  let cells = broadLight.get(sheet);
  if (!cells) broadLight.set(sheet, (cells = new Map()));
  let known = cells.get(cell);
  if (known) return known;
  const r = Math.max(2, Math.round(size / 16));
  const at = cell * size * size * 4;
  // three colour channels weighed by alpha, and the alpha itself
  const pass = (src: Float32Array, along: boolean) => {
    const out = new Float32Array(size * size * 4);
    for (let line = 0; line < size; line++)
      for (let c = 0; c < 4; c++) {
        let sum = 0;
        const read = (k: number) => {
          const p = Math.min(size - 1, Math.max(0, k));
          return src[(along ? line * size + p : p * size + line) * 4 + c];
        };
        for (let k = -r; k <= r; k++) sum += read(k);
        for (let k = 0; k < size; k++) {
          out[(along ? line * size + k : k * size + line) * 4 + c] = sum / (2 * r + 1);
          sum += read(k + r + 1) - read(k - r);
        }
      }
    return out;
  };
  const plain = new Float32Array(size * size * 4);
  const mean = [0, 0, 0];
  let weight = 0;
  for (let k = 0; k < size * size; k++) {
    const a = sheet[at + k * 4 + 3] / 255;
    for (let c = 0; c < 3; c++) {
      plain[k * 4 + c] = sheet[at + k * 4 + c] * a;
      mean[c] += sheet[at + k * 4 + c] * a;
    }
    plain[k * 4 + 3] = a;
    weight += a;
  }
  for (let c = 0; c < 3; c++) mean[c] /= weight || 1;
  const smooth2 = pass(pass(plain, true), false);
  const blur = new Uint8ClampedArray(size * size * 4);
  for (let k = 0; k < size * size; k++) {
    const a = smooth2[k * 4 + 3];
    for (let c = 0; c < 3; c++) blur[k * 4 + c] = a > 0 ? smooth2[k * 4 + c] / a : mean[c];
    blur[k * 4 + 3] = 255;
  }
  known = { blur, mean };
  cells.set(cell, known);
  return known;
}
const broad = [0, 0, 0];

/** The painted picture of `material` at world point (x, y), in `out`. */
export function sampleSurface(
  samples: Uint8ClampedArray,
  material: number,
  x: number,
  y: number,
  out: number[],
) {
  if (material === Material.Mesa) material = Material.Desert;
  const wild = material >= FIRST_WILD;
  if (wild && !wildSheets.has(samples)) {
    sampleSurface(samples, WILD_FALLBACK[material - FIRST_WILD], x, y, out);
    return;
  }
  const sheet = wild ? wildSheets.get(samples)! : samples;
  const size = Math.round(Math.sqrt(sheet.length / (4 * (wild ? WILD_CELLS : 10))));
  const rock = wild || material === 7 || material === 9;
  const grid = rock ? 0.9 : 0.72,
    rate = rock ? 0.23 : SURFACE_RATE;
  const sx = x * grid + (surfaceNoise(x * 1.3, y * 1.3, 41) - 0.5) * 0.3,
    sy = y * grid + (surfaceNoise(x * 1.3, y * 1.3, 43) - 0.5) * 0.3,
    ix = Math.floor(sx),
    iy = Math.floor(sy),
    u = smooth((sx - ix - 0.5) / PATCH_SEAM + 0.5),
    v = smooth((sy - iy - 0.5) / PATCH_SEAM + 0.5);
  const cell = wild ? material - FIRST_WILD : material;
  const even = material === Material.Water || material === Material.River;
  const light = even ? broadOf(sheet, cell, size) : null;
  out[0] = out[1] = out[2] = 0;
  broad[0] = broad[1] = broad[2] = 0;
  for (let dy = 0; dy < 2; dy++)
    for (let dx = 0; dx < 2; dx++) {
      const w = (dx ? u : 1 - u) * (dy ? v : 1 - v);
      if (!w) continue;
      patchOffset(samples, size, material, ix + dx, iy + dy, grid, offset);
      const a = 0.5 + (x - (ix + dx) / grid) * rate + offset[0],
        b = 0.5 + (y - (iy + dy) / grid) * rate + offset[1];
      sourcePoint(material, a, b, size, point);
      addTexel(sheet, size, cell, point[0], point[1], w, out);
      if (light) addTexel(light.blur, size, 0, point[0], point[1], w, broad);
    }
  if (light) for (let c = 0; c < 3; c++) out[c] += light.mean[c] - broad[c];
}

/** Grass remains the dominant surface, with coherent exposed stone islands and narrow edges. */
export function rockExposure(x: number, y: number) {
  const n = surfaceNoise(x * 0.85, y * 0.85, 607) + (surfaceNoise(x * 4, y * 4, 613) - 0.5) * 0.06;
  return smooth((n - 0.64) / 0.06);
}
/**
 * `exposure` overrides where rock shows (0..1), e.g. by slope; without it rock and mountain use
 * their world-space stone islands and every other material shows as itself.
 */
export function surfaceColor(
  samples: Uint8ClampedArray,
  material: number,
  x: number,
  y: number,
  out: number[],
  exposure?: number,
  /** Ground between stones on rock and mountain tiles (grass unless the biome says otherwise). */
  rockGround = 0,
) {
  const rocky = material === 7 || material === 9 || material === Material.HighRock;
  if (exposure === undefined) {
    if (!rocky) {
      sampleSurface(samples, material, x, y, out);
      return;
    }
    exposure = rockExposure(x, y);
  }
  // Rock and mountain ground is grass between stones; exposed faces elsewhere are plain rock.
  const ground = rocky ? rockGround : material;
  if (exposure === 0) {
    sampleSurface(samples, ground, x, y, out);
    return;
  }
  sampleSurface(samples, rocky ? material : 7, x, y, out);
  const r = out[0],
    g = out[1],
    b = out[2];
  sampleSurface(samples, ground, x, y, out);
  out[0] += (r - out[0]) * exposure;
  out[1] += (g - out[1]) * exposure;
  out[2] += (b - out[2]) * exposure;
}

/** Tiles round a point that hold no still water and no beach where the blend may leave them out. */
const DRY = 2;
/**
 * The one material that tile (x, y) and all its picture reads is of, or -1 where two may meet in it:
 * over such a tile `surfaceBlend` gives that material whole at every point, so the painter need not
 * ask. Most open country is such ground.
 */
export function plainTile(map: LandscapeMap, x: number, y: number) {
  const { w, h } = map,
    shore = shoreOf(map);
  for (let ty = Math.max(0, y - DRY); ty <= Math.min(h - 1, y + DRY); ty++)
    for (let tx = Math.max(0, x - DRY); tx <= Math.min(w - 1, x + DRY); tx++) {
      const i = ty * w + tx;
      if (shore.sand[i] || (map.terrain[i] === Terrain.Water && !isRiver(map, i))) return -1;
    }
  // where the borders' wander leads the points of the tile: measured at 25 of them, and as far again
  // as it can go between two (an eighth of a tile, at under two tiles a tile) and in its fine warp
  let u0 = Infinity,
    v0 = Infinity,
    u1 = -Infinity,
    v1 = -Infinity;
  for (let j = 0; j <= 4; j++)
    for (let i = 0; i <= 4; i++) {
      const [u, v] = surfaceLocation(map, x - 0.5 + i / 4, y - 0.5 + j / 4);
      u0 = Math.min(u0, u);
      v0 = Math.min(v0, v);
      u1 = Math.max(u1, u);
      v1 = Math.max(v1, v);
    }
  const slack = 0.5,
    own = materialAt(map, Math.floor(u0 - slack), Math.floor(v0 - slack));
  if (own === Material.Water) return -1;
  for (let ty = Math.floor(v0 - slack); ty <= Math.floor(v1 + slack) + 1; ty++)
    for (let tx = Math.floor(u0 - slack); tx <= Math.floor(u1 + slack) + 1; tx++)
      if (materialAt(map, tx, ty) !== own) return -1;
  return own;
}
