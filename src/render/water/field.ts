import { Terrain } from '../../world/tiles';
import type { LandscapeMap } from '../landscapeModel';
import { channelsOf, isRiver, riverAt, type RiverPoint } from '../waterPaint';
import { SHORE_RES, isLand, isStill, shoreOf, type Shore } from './shore';

/**
 * What the water's drawing knows of the map (waterMesh.ts), worked out once from the terrain and again
 * when it changes: per point, how far the painted shore line is, how deep the water, what the shore
 * is made of, whether it is a river's, a lake's or the sea's. Pure functions of the map; three
 * pictures of bytes that the GPU reads with linear filtering.
 *
 * near and lie have FIELD_RES texels a tile, way WAY_RES. A texel (i, j) lies at map point
 * ((i + 0.5) / res - 0.5, (j + 0.5) / res - 0.5); the first pixel row is the map's north edge.
 *
 * near: r the signed distance to the shore line within NEAR tiles (0.5 on it, more in the water),
 *       g the distance within FAR tiles on the water, 0 on land,
 *       b the depth, 0 at the shore to 1 where the shelf has ended,
 *       a the share of a river in the water here.
 * lie:  r the share of sand in the shore nearest to here,
 *       g the share of rock (the rest is green),
 *       b 1 for a lake, 0 for the sea,
 *       a how open the point lies to the camera: under 0.5 a nearer bank hides it.
 * way:  r, g the way to the nearest shore, a unit vector in tiles (0.5 is 0), shorter where shores
 *       on both sides pull,
 *       b how far a swell has fallen behind in the shallows, as a share of LAG_MAX tiles,
 *       a the shelf's width here, as a share of SHELF_MAX tiles.
 */
export const FIELD_RES = SHORE_RES;
export const WAY_RES = 2;
/** The reach of the signed distance, in tiles to either side. */
export const NEAR = 1.5;
/** The reach of the distance out on the water, in tiles. */
export const FAR = 8;
/** The most a swell falls behind, in tiles (`shallowLag`, waterMotion.ts). */
export const LAG_MAX = 4;
/** The widest shelf, in tiles. */
export const SHELF_MAX = 8;
/** Tiles of shelf off a green shore, off sand and off rock, before the noise. */
const SHELF_GREEN = 2.9,
  SHELF_SAND = 4.6,
  SHELF_ROCK = 1.7;
/** The deepest a lake gets: its bottom never sinks quite out of sight. */
const LAKE_DEPTH = 0.82;

export interface WaterField {
  w: number;
  h: number;
  near: Uint8Array;
  lie: Uint8Array;
  way: Uint8Array;
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const clamp = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t);

function hash(x: number, y: number, seed: number) {
  let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ seed;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}
function noise(x: number, y: number, seed: number) {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    u = smooth(x - ix),
    v = smooth(y - iy),
    a = hash(ix, iy, seed),
    b = hash(ix + 1, iy, seed),
    c = hash(ix, iy + 1, seed),
    d = hash(ix + 1, iy + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/**
 * The painted water's side of every point of the grid, tiles: the still water's line, and a river's
 * channel where it is wider. `sea` tells of water the terrain does not have, the coast along the
 * map's edge (edge.ts): how far out in it a point lies.
 */
export function waterSide(
  map: LandscapeMap,
  shore: Shore = shoreOf(map),
  sea?: (x: number, y: number) => number,
): Float32Array {
  const R = FIELD_RES,
    W = map.w * R,
    H = map.h * R,
    side = new Float32Array(W * H).fill(-1),
    channels = map.flowDir ? channelsOf(map, 1) : null,
    river: RiverPoint = { water: 0, still: 0, bank: 0, line: 0 };
  for (let ty = 0; ty < map.h; ty++)
    for (let tx = 0; tx < map.w; tx++) {
      const tile = ty * map.w + tx,
        flows = channels !== null && isRiver(map, tile);
      for (let j = 0; j < R; j++)
        for (let i = 0; i < R; i++) {
          const x = tx - 0.5 + (i + 0.5) / R,
            y = ty - 0.5 + (j + 0.5) / R;
          let s = shore.line(x, y);
          if (flows) {
            riverAt(channels, map, tile, x, y, river);
            s = Math.max(s, river.line!);
          }
          if (sea) s = Math.max(s, sea(x, y));
          side[(ty * R + j) * W + tx * R + i] = s;
        }
    }
  return side;
}

/** The point of the shore line nearest to every point of the grid, in texels; NaN where none is near. */
export interface Nearest {
  x: Float32Array;
  y: Float32Array;
  /** its distance, texels; Infinity where none is near */
  d: Float32Array;
}
/**
 * The nearest crossing of `side` through 0, for every texel within `reach` texels of one: the
 * crossings between neighbouring texels, handed on from texel to texel in two sweeps.
 */
export function nearestShore(side: Float32Array, W: number, H: number, reach: number): Nearest {
  const nx = new Float32Array(W * H).fill(NaN),
    ny = new Float32Array(W * H).fill(NaN),
    d = new Float32Array(W * H).fill(Infinity);
  // squared until the end
  const far = reach * reach;
  const offer = (k: number, x: number, y: number, px: number, py: number) => {
    const e = (px - x) * (px - x) + (py - y) * (py - y);
    if (e < d[k]) {
      d[k] = e;
      nx[k] = px;
      ny[k] = py;
    }
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const k = y * W + x,
        s = side[k];
      if (x + 1 < W && s > 0 !== side[k + 1] > 0) {
        const at = x + s / (s - side[k + 1]);
        offer(k, x, y, at, y);
        offer(k + 1, x + 1, y, at, y);
      }
      if (y + 1 < H && s > 0 !== side[k + W] > 0) {
        const at = y + s / (s - side[k + W]);
        offer(k, x, y, x, at);
        offer(k + W, x, y + 1, x, at);
      }
    }
  const take = (k: number, x: number, y: number, from: number) => {
    if (d[from] < far) offer(k, x, y, nx[from], ny[from]);
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const k = y * W + x;
      if (x) take(k, x, y, k - 1);
      if (y) {
        take(k, x, y, k - W);
        if (x) take(k, x, y, k - W - 1);
        if (x + 1 < W) take(k, x, y, k - W + 1);
      }
    }
    for (let x = W - 2; x >= 0; x--) take(y * W + x, x, y, y * W + x + 1);
  }
  for (let y = H - 1; y >= 0; y--) {
    for (let x = W - 1; x >= 0; x--) {
      const k = y * W + x;
      if (x + 1 < W) take(k, x, y, k + 1);
      if (y + 1 < H) {
        take(k, x, y, k + W);
        if (x + 1 < W) take(k, x, y, k + W + 1);
        if (x) take(k, x, y, k + W - 1);
      }
    }
    for (let x = 1; x < W; x++) take(y * W + x, x, y, y * W + x - 1);
  }
  for (let k = 0; k < d.length; k++) d[k] = Math.sqrt(d[k]);
  return { x: nx, y: ny, d };
}

/** Three box blurs of `r` cells each way over a W x H plane of `n` channels: near a Gaussian. */
function soften(a: Float32Array, W: number, H: number, n: number, r: number) {
  let from: Float32Array = a,
    to: Float32Array = new Float32Array(a.length);
  const run = (count: number, step: number, at: number, lines: number, line: number) => {
    for (let l = 0; l < lines; l++)
      for (let c = 0; c < n; c++) {
        const o = at + l * line + c,
          read = (k: number) => from[o + Math.max(0, Math.min(count - 1, k)) * step];
        let sum = 0;
        for (let k = -r; k <= r; k++) sum += read(k);
        for (let k = 0; k < count; k++) {
          to[o + k * step] = sum / (2 * r + 1);
          sum += read(k + r + 1) - read(k - r);
        }
      }
    [from, to] = [to, from];
  };
  for (let pass = 0; pass < 3; pass++) {
    run(W, n, 0, H, W * n);
    run(H, W * n, 0, W, n);
  }
  return from;
}

/** The share of rock in the land right beside map point (x, y). */
function rockAt(map: LandscapeMap, x: number, y: number) {
  let rock = 0,
    land = 0;
  const cx = Math.round(x),
    cy = Math.round(y);
  for (let v = Math.max(0, cy - 1); v <= Math.min(map.h - 1, cy + 1); v++)
    for (let u = Math.max(0, cx - 1); u <= Math.min(map.w - 1, cx + 1); u++) {
      const t = map.terrain[v * map.w + u];
      if (t === Terrain.Water) continue;
      const near = Math.max(0, 1.5 - Math.hypot(u - x, v - y));
      land += near;
      if (t === Terrain.Rock || t === Terrain.Mountain || t === Terrain.Ice || t === Terrain.Hill)
        rock += near * (t === Terrain.Hill ? 0.5 : 1);
    }
  return land > 0 ? rock / land : 0;
}

/** What the field needs of the world past the map itself. */
export interface FieldHost {
  /** World pixels the bank nearer to the camera rises over the sight of (x, y); negative: in sight. */
  over(x: number, y: number): number;
  /** Whether ground close by, on the camera's side of tile (x, y), stands higher than it. */
  screened(x: number, y: number): boolean;
  /** Tiles a swell has fallen behind on tile `i` (`WaterMotion`'s own table). */
  lag(i: number): number;
}
const BARE: FieldHost = { over: () => -4, screened: () => false, lag: () => 0 };
/** World pixels of `over` from the middle of the byte to its end. */
const OVER_PX = 8;
/** Points a tile the camera's sight is worked out at, where something stands before it. */
const SIGHT = 4;

/** The field of `map`; null where it has no water at all. `sea`: see `waterSide`. */
export function buildField(
  map: LandscapeMap,
  host: FieldHost = BARE,
  sea?: (x: number, y: number) => number,
): WaterField | null {
  if (!map.terrain.includes(Terrain.Water)) return null;
  const R = FIELD_RES,
    { w, h } = map,
    W = w * R,
    H = h * R,
    shore = shoreOf(map),
    side = waterSide(map, shore, sea),
    line = nearestShore(side, W, H, FAR * R),
    near = new Uint8Array(W * H * 4),
    lie = new Uint8Array(W * H * 4);

  // the slow planes: what the shore is, the way to it and the shelf, at WAY_RES a tile
  const cw = w * WAY_RES,
    ch = h * WAY_RES,
    step = R / WAY_RES,
    /** sand, rock, lake, way x, way y, the shelf's width, the distance, land */
    N = 8;
  let slow: Float32Array = new Float32Array(cw * ch * N);
  for (let j = 0; j < ch; j++)
    for (let i = 0; i < cw; i++) {
      const gx = i * step + step / 2 - 0.5,
        gy = j * step + step / 2 - 0.5,
        k = Math.floor(gy) * W + Math.floor(gx),
        x = (gx + 0.5) / R - 0.5,
        y = (gy + 0.5) / R - 0.5,
        o = (j * cw + i) * N;
      let sand = 0,
        rock = 0,
        lake = 0;
      if (line.d[k] < Infinity) {
        const sx = (line.x[k] + 0.5) / R - 0.5,
          sy = (line.y[k] + 0.5) / R - 0.5;
        sand = shore.beach(sx, sy);
        rock = (1 - sand) * rockAt(map, sx, sy);
        const water = shore.nearest(sx, sy, isStill);
        lake = water >= 0 ? (shore.body[water] === 1 ? 1 : 0) : 1;
        const dx = sx - x,
          dy = sy - y,
          l = Math.hypot(dx, dy) || 1,
          to = side[k] > 0 ? 1 : -1;
        slow[o + 3] = (dx / l) * to;
        slow[o + 4] = (dy / l) * to;
      } else if (side[k] > 0) lake = shore.body[Math.round(y) * w + Math.round(x)] === 1 ? 1 : 0;
      const wx = x + map.originX,
        wy = y + map.originY;
      slow[o + 6] = side[k] > 0 ? Math.min(FAR, line.d[k] / R) : 0;
      slow[o + 7] = side[k] > 0 ? 0 : 1;
      slow[o] = sand;
      slow[o + 1] = rock;
      slow[o + 2] = lake;
      // wide here and narrow there, over some ten tiles and some four
      slow[o + 5] =
        (SHELF_GREEN * (1 - sand - rock) + SHELF_SAND * sand + SHELF_ROCK * rock) *
        (0.42 +
          1.05 * noise(wx * 0.09, wy * 0.09, 2311) +
          0.35 * noise(wx * 0.27, wy * 0.27, 2333));
    }
  slow = soften(slow, cw, ch, N, 2);
  const read = (c: number, x: number, y: number) => {
    const gx = Math.max(0, Math.min(cw - 1.001, (x + 0.5) * WAY_RES - 0.5)),
      gy = Math.max(0, Math.min(ch - 1.001, (y + 0.5) * WAY_RES - 0.5)),
      ix = Math.floor(gx),
      iy = Math.floor(gy),
      u = gx - ix,
      v = gy - iy,
      k = (iy * cw + ix) * N + c;
    return (
      (slow[k] * (1 - u) + slow[k + N] * u) * (1 - v) +
      (slow[k + cw * N] * (1 - u) + slow[k + cw * N + N] * u) * v
    );
  };

  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const k = j * W + i,
        o = k * 4,
        water = side[k] > 0,
        d = Math.min(line.d[k] / R, FAR);
      near[o] = Math.round(clamp(0.5 + ((water ? d : -d) / NEAR) * 0.5) * 255);
      if (water || d < NEAR) {
        const x = (i + 0.5) / R - 0.5,
          y = (j + 0.5) / R - 0.5;
        lie[o] = Math.round(clamp(read(0, x, y)) * 255);
        lie[o + 1] = Math.round(clamp(read(1, x, y)) * 255);
        lie[o + 2] = Math.round(clamp(read(2, x, y)) * 255);
        near[o + 3] = Math.round(riverShare(map, shore, x, y) * 255);
        if (water) {
          const wx = x + map.originX,
            wy = y + map.originY,
            // out from the shore the distance is a soft one: no ridge shows midway between two
            out = d + (read(6, x, y) - d) * smooth((d - 0.5) / 1.5),
            // the shelf's edge wanders on its own, in bays and in fingers: it is no echo of the shore
            bend =
              (1.7 * (noise(wx * 0.13 + wy * 0.05, wy * 0.13 - wx * 0.05, 2341) - 0.5) +
                0.9 * (noise(wx * 0.31 - wy * 0.17, wy * 0.31 + wx * 0.17, 2347) - 0.5)) *
              Math.min(d * 0.75, 3) *
              // in the open sea there is no shelf to bend
              (1 - smooth((out - 5.2) / 2.3)),
            // bars and troughs that follow the coast for a while and break off
            trough =
              0.38 *
              Math.sin(out * 2.1 + 7 * noise(wx * 0.11, wy * 0.11, 2351)) *
              smooth((out - 1) / 1.5) *
              smooth((noise(wx * 0.17, wy * 0.17, 2353) - 0.35) / 0.3) *
              (1 - smooth((out - 5.2) / 2.3)),
            t = Math.max(
              clamp(Math.max(0, out + bend + trough) / (1.55 * Math.max(0.8, read(5, x, y)))),
              // however wide the shelf, it has ended where the distance does
              smooth((out - 5.2) / 2.3),
            );
          near[o + 1] = Math.round((d / FAR) * 255);
          near[o + 2] = Math.round(
            (1 - (1 - t) ** 1.7) *
              shallows(d, read(7, x, y), read(0, x, y), read(1, x, y), wx, wy) *
              (1 - (1 - LAKE_DEPTH) * clamp(read(2, x, y))) *
              255,
          );
        }
      } else if (!water) near[o] = 0;
      lie[o + 3] = 255;
    }

  const way = new Uint8Array(cw * ch * 4);
  for (let j = 0; j < ch; j++)
    for (let i = 0; i < cw; i++) {
      const k = j * cw + i,
        x = (i + 0.5) / WAY_RES - 0.5,
        y = (j + 0.5) / WAY_RES - 0.5;
      way[k * 4] = Math.round(clamp(0.5 + slow[k * N + 3] / 2) * 255);
      way[k * 4 + 1] = Math.round(clamp(0.5 + slow[k * N + 4] / 2) * 255);
      way[k * 4 + 2] = Math.round(clamp(lagAt(map, host, x, y) / LAG_MAX) * 255);
      way[k * 4 + 3] = Math.round(clamp(slow[k * N + 5] / SHELF_MAX) * 255);
    }
  const made = { w, h, near, lie, way };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if (host.screened(x, y)) sightOf(made, host, x, y);
  return made;
}

/**
 * The first stretch of water off a shore, all but clear: the share of its depth the shelf has there,
 * 0 at the shore to 1 where that stretch ends. It is wide in a bay, where more `land` lies round the
 * point than round one `d` tiles off a straight shore, narrow off a point of land and off rock, and
 * wanders on its own besides.
 */
function shallows(d: number, land: number, sand: number, rock: number, wx: number, wy: number) {
  const straight = 1 / (1 + Math.exp(1.42 * d)),
    own =
      0.12 +
      1.25 * noise(wx * 0.16 + 3.1, wy * 0.16, 2357) ** 1.4 +
      0.95 * noise(wx * 0.55, wy * 0.55, 2359) ** 1.6,
    width = (0.5 + 0.52 * sand - 0.2 * rock) * own * Math.exp(5 * (Math.min(1, land) - straight));
  return 1 - Math.exp(-((d / Math.max(0.14, Math.min(2.2, width))) ** 1.35));
}

/** The share of a river at a point; a map or a corner of it without still water has only rivers. */
function riverShare(map: LandscapeMap, shore: Shore, x: number, y: number) {
  if (!map.flowDir) return 0;
  const share = shore.river(x, y);
  if (share > 0) return share;
  if (shore.nearest(x, y, isStill) >= 0) return 0;
  return shore.nearest(x, y, (kind) => !isLand(kind)) >= 0 ? 1 : 0;
}

/** The swell's lag at a point, between the middles of the tiles, as the swells' own mesh had it. */
function lagAt(map: LandscapeMap, host: FieldHost, x: number, y: number) {
  const cx = Math.max(0, Math.min(map.w - 1.001, x)),
    cy = Math.max(0, Math.min(map.h - 1.001, y)),
    ix = Math.floor(cx),
    iy = Math.floor(cy),
    u = cx - ix,
    v = cy - iy,
    k = iy * map.w + ix;
  return (
    (host.lag(k) * (1 - u) + host.lag(k + 1) * u) * (1 - v) +
    (host.lag(k + map.w) * (1 - u) + host.lag(k + map.w + 1) * u) * v
  );
}

/** Works out again what the camera sees of tile (x, y): the ground before it moved, or was built. */
export function sightOf(field: WaterField, host: FieldHost, x: number, y: number) {
  const R = FIELD_RES,
    W = field.w * R,
    S = SIGHT,
    at: number[] = [];
  const seen = host.screened(x, y);
  if (seen)
    for (let j = 0; j <= S; j++)
      for (let i = 0; i <= S; i++) at.push(host.over(x - 0.5 + i / S, y - 0.5 + j / S));
  for (let j = 0; j < R; j++)
    for (let i = 0; i < R; i++) {
      const o = ((y * R + j) * W + x * R + i) * 4 + 3;
      if (!seen) {
        field.lie[o] = 255;
        continue;
      }
      const gx = ((i + 0.5) / R) * S,
        gy = ((j + 0.5) / R) * S,
        ix = Math.min(S - 1, Math.floor(gx)),
        iy = Math.min(S - 1, Math.floor(gy)),
        u = gx - ix,
        v = gy - iy,
        k = iy * (S + 1) + ix,
        px =
          (at[k] * (1 - u) + at[k + 1] * u) * (1 - v) +
          (at[k + S + 1] * (1 - u) + at[k + S + 2] * u) * v;
      field.lie[o] = Math.round(clamp(0.5 - px / OVER_PX / 2) * 255);
    }
}
