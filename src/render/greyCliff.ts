/**
 * The form of the grey rock and of the turf banks beside it. terrainRelief.ts reads the height from
 * here, so all that stands on the ground and all that asks where the ground is agrees with what is
 * painted (greyRock.ts).
 *
 * Grey rock breaks in a few large slanting planes, none like the next, that change every two levels
 * up; there are no columns and no bands in it. A face runs for some tiles, sinks into the bank and
 * comes up again (`crag`). All of it, and the wander of a turf bank, stays inside the width a bank
 * has: nothing here reaches further than 0.34 of a tile from the line between two tiles.
 *
 * Everything is a function of the world's position and of the four tiles round a point, so
 * neighbouring cells meet exactly.
 */
import { hash2 } from '../engine/rng';

/** The sheet repeats after this many tiles; texels to a tile (powers of two), numbers a texel. */
const TILES = 16,
  FINE = 32,
  SIDE = TILES * FINE,
  MASK = SIDE - 1,
  PER = 6;
/** What a texel holds. */
export const LOW = 0,
  HIGH = 1,
  CRACK = 2,
  TONE = 3,
  RUN = 4,
  STRAY = 5;
/** Planes and the smaller breaks on them, to a side of the sheet. */
const PLANES = 12,
  BREAKS = 31;
/** Tiles a plane and a break stand out or back at the most, a crack cuts in, and all of it together. */
const PLANE = 0.115,
  BREAK = 0.035,
  CUT = 0.05;
export const REACH = 0.17;
/** Tiles across the slope of one level of face; how far each level stands out, over again after four. */
const SLOPE = 0.24,
  LAYERS = [0.045, 0.02, -0.02, -0.045] as const;
/** The bank of turf: its width against the plain one's, and tiles its line strays. */
const NARROWER = 0.62,
  STRAYS = 0.125;

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const wrap = (v: number, n: number) => ((v % n) + n) % n;
function swell(x: number, y: number, n: number, seed: number) {
  const a = (x / TILES) * n,
    b = (y / TILES) * n,
    i = Math.floor(a),
    j = Math.floor(b),
    u = unit(a - i),
    v = unit(b - j),
    at = (p: number, q: number) => hash2(wrap(i + p, n), wrap(j + q, n), seed);
  return (
    (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v - 0.5
  );
}

/** The cell of a scatter of `n` x `n` points a point lies in: which, from where, how near its edge. */
const cell = { id: 0, dx: 0, dy: 0, edge: 0, next: 0 };
function find(x: number, y: number, n: number, seed: number) {
  const a = (x / TILES) * n,
    b = (y / TILES) * n,
    i = Math.floor(a),
    j = Math.floor(b);
  let d1 = 99,
    d2 = 99;
  for (let q = -1; q <= 1; q++)
    for (let p = -1; p <= 1; p++) {
      const id = wrap(j + q, n) * n + wrap(i + p, n),
        dx = a - i - p - 0.1 - 0.8 * hash2(id, 1, seed),
        dy = b - j - q - 0.1 - 0.8 * hash2(id, 2, seed),
        d = dx * dx + dy * dy;
      if (d < d1) {
        d2 = d1;
        cell.next = cell.id;
        d1 = d;
        cell.id = id;
        cell.dx = dx;
        cell.dy = dy;
      } else if (d < d2) {
        d2 = d;
        cell.next = id;
      }
    }
  cell.edge = Math.sqrt(d2) - Math.sqrt(d1);
  return cell;
}
/** How far a slanting plane of a scatter stands out at a point, -1 to 1. */
function plane(c: typeof cell, seed: number, tilt: number) {
  const turn = hash2(c.id, 5, seed) * Math.PI * 2;
  return (
    (hash2(c.id, 3, seed) - 0.5) * 1.1 + tilt * (c.dx * Math.cos(turn) + c.dy * Math.sin(turn))
  );
}
const within = (v: number, most: number) => Math.max(-most, Math.min(most, v));

let sheet: Float32Array | null = null;
/** The sheet is drawn a tile at a time, when something first asks for that tile. */
const drawn = new Uint8Array(TILES * TILES);
function draw(out: Float32Array, tile: number) {
  const i0 = (tile % TILES) * FINE,
    j0 = Math.floor(tile / TILES) * FINE;
  drawn[tile] = 1;
  for (let j = j0; j < j0 + FINE; j++)
    for (let i = i0; i < i0 + FINE; i++) {
      const x = i / FINE,
        y = j / FINE,
        k = (j * SIDE + i) * PER,
        big = find(x, y, PLANES, 4201),
        lower = plane(big, 4203, 1.1),
        // the same mass goes on above, but its face there slants another way
        upper = 0.45 * lower + 0.75 * plane(big, 4205, 1.3),
        tone = hash2(big.id, 7, 4207),
        // few of the joints between two planes are open, and those are deep
        open = hash2(Math.min(big.id, big.next), Math.max(big.id, big.next), 4209) < 0.34 ? 1 : 0,
        // the others show as a thin edge
        crack = open ? 1 - unit(big.edge / 0.1) : 0.3 * (1 - unit(big.edge / 0.07));
      const few = find(x, y, BREAKS, 4211),
        chip = plane(few, 4213, 0.9),
        other = plane(few, 4215, 0.9),
        grain = hash2(few.id, 7, 4217);
      out[k + LOW] = within(PLANE * lower + BREAK * chip - CUT * crack, REACH);
      out[k + HIGH] = within(PLANE * upper + BREAK * other - CUT * crack, REACH);
      out[k + CRACK] = crack;
      out[k + TONE] = 0.68 * tone + 0.32 * grain;
      out[k + RUN] = 0.5 + 1.4 * (0.7 * swell(x, y, 5, 4221) + 0.45 * swell(x, y, 11, 4223));
      out[k + STRAY] = within(2.6 * (0.6 * swell(x, y, 9, 4225) + 0.45 * swell(x, y, 23, 4227)), 1);
    }
}
function need(at: Float32Array, i: number, j: number) {
  const tile = ((j / FINE) | 0) * TILES + ((i / FINE) | 0);
  if (!drawn[tile]) draw(at, tile);
}
/** Reads number `c` of the sheet at world point (wx, wy). */
export function greySheet(wx: number, wy: number, c: number) {
  const at = (sheet ??= new Float32Array(SIDE * SIDE * PER)),
    x = wx * FINE,
    y = wy * FINE,
    i = Math.floor(x),
    j = Math.floor(y),
    u = x - i,
    v = y - j,
    i0 = i & MASK,
    j0 = j & MASK,
    i1 = (i + 1) & MASK,
    j1 = (j + 1) & MASK;
  need(at, i0, j0);
  if (i1 % FINE === 0 || j1 % FINE === 0) {
    need(at, i1, j0);
    need(at, i0, j1);
    need(at, i1, j1);
  }
  const a = (j0 * SIDE + i0) * PER + c,
    p = (j1 * SIDE + i0) * PER + c,
    right = (i1 - i0) * PER;
  return (
    (at[a] * (1 - u) + at[a + right] * u) * (1 - v) + (at[p] * (1 - u) + at[p + right] * u) * v
  );
}

/** How much of world point (wx, wy) is a face of rock, 0 to 1, where the tiles round it are `stony`. */
export function crag(wx: number, wy: number, stony: number) {
  return stony <= 0 ? 0 : unit((stony + greySheet(wx, wy, RUN) - 1.05) / 0.16);
}

/** Tiles by which the line of a turf bank is moved at (wx, wy); `second` for the other axis. */
export const stray = (wx: number, wy: number, second = false) =>
  STRAYS * (second ? greySheet(wy + 5.3, wx - 9.1, STRAY) : greySheet(wx, wy, STRAY));
/** The width of a turf bank, against the style's. */
export const TURF_BANK = NARROWER;

/**
 * The height, in world px, of a face of rock at (u, v) of the cell between the centres of four tiles
 * of levels `a` (top left), `b` (right), `c` (below) and `d`; (wx, wy) is the point in the world and
 * `step` the world px a level is high.
 */
export function greyHeight(
  a: number,
  b: number,
  c: number,
  d: number,
  u: number,
  v: number,
  wx: number,
  wy: number,
  step: number,
) {
  const lo = Math.min(a, b, c, d),
    hi = Math.max(a, b, c, d);
  if (lo === hi) return lo * step;
  const p = (1 - u) * (1 - v),
    q = u * (1 - v),
    r = (1 - u) * v,
    s = u * v,
    low = greySheet(wx, wy, LOW) - 0.5,
    high = greySheet(wx, wy, HIGH) - 0.5;
  let sum = 0;
  // levels are whole but beside a glacier, whose banks stand a little over theirs
  for (let l = Math.floor(lo) + 1; l < hi + 1; l++) {
    const share =
        within1(a - l + 1) * p +
        within1(b - l + 1) * q +
        within1(c - l + 1) * r +
        within1(d - l + 1) * s,
      t = (share + ((l - 1) & 2 ? high : low) + LAYERS[(l - 1) & 3]) / SLOPE + 0.5;
    if (t >= 1) sum += 1;
    else if (t > 0) sum += t;
  }
  return Math.min(hi, Math.floor(lo) + sum) * step;
}
const within1 = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t);

/** The farthest a face reaches from the line between two tiles. */
export const FACE_REACH = REACH + Math.max(...LAYERS) + SLOPE / 2;
