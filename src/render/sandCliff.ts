/**
 * The form of a step in the sand desert: a low wall of layered sandstone, worn and half buried. Its
 * line bulges and is notched, some stretches have come down, a cracked cap lies over a softer layer
 * and a broken base, sand and fallen blocks lean against its foot, and here and there a drift covers
 * the whole of it. terrainRelief.ts reads the height from here on the desert's tiles, so all that
 * stands on the ground agrees with what sandRock.ts paints.
 *
 * A tile's centre always lies at the tile's own level: the wall wanders at most `MOST` of a tile from
 * the middle between two centres. Everything is a function of the world's position and of the four
 * tiles round a point, so neighbouring cells meet exactly.
 */
import { hash2 } from '../engine/rng';

/** The sheet repeats after this many tiles; texels to a tile (powers of two), numbers a texel. */
const TILES = 16,
  FINE = 32,
  SIDE = TILES * FINE,
  MASK = SIDE - 1,
  PER = 5;
/** What a texel holds: tiles the wall stands out, its cracks, a block's own tone, loose stones, drifts. */
export const OUT = 0,
  CRACK = 1,
  TONE = 2,
  STONES = 3,
  DRIFT = 4;
export const MOST = 0.33;
/** Per layer of a level from below: its share of the height, and tiles it stands before the wall's line. */
export const LAYERS = [
  [0.4, 0.05],
  [0.26, 0.012],
  [0.34, 0],
] as const;
/** Tiles over which one layer climbs, and how far back the cap lies where it has broken off. */
const SLOPE = 0.05,
  BROKEN = 0.085;
/** How high sand leans against the foot, and world px a loose stone stands. */
const SKIRT = 0.4,
  LUMP = 6.2;

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t)),
  wrap = (v: number, n: number) => ((v % n) + n) % n;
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
const cell = { id: 0, dx: 0, dy: 0, edge: 0 };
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
        dx = a - i - p - 0.06 - 0.88 * hash2(id, 1, seed),
        dy = b - j - q - 0.06 - 0.88 * hash2(id, 2, seed),
        d = dx * dx + dy * dy;
      if (d < d1) {
        d2 = d1;
        d1 = d;
        cell.id = id;
        cell.dx = dx;
        cell.dy = dy;
      } else if (d < d2) d2 = d;
    }
  cell.edge = Math.sqrt(d2) - Math.sqrt(d1);
  return cell;
}

let sheet: Float32Array | null = null;
/** The sheet is drawn a tile at a time, when something first asks for that tile. */
const drawn = new Uint8Array(TILES * TILES);
function draw(at: Float32Array, tile: number) {
  const i0 = (tile % TILES) * FINE,
    j0 = Math.floor(tile / TILES) * FINE;
  drawn[tile] = 1;
  for (let j = j0; j < j0 + FINE; j++)
    for (let i = i0; i < i0 + FINE; i++) {
      const x = i / FINE,
        y = j / FINE,
        k = (j * SIDE + i) * PER,
        // bent, so that no block is straight-sided
        bx = 0.3 * swell(x, y, 21, 4401),
        by = 0.3 * swell(x, y, 21, 4403),
        big = find(x + bx, y + by, 17, 4405),
        turn = hash2(big.id, 5, 4407) * Math.PI * 2,
        own = hash2(big.id, 3, 4407) - 0.5,
        slant = big.dx * Math.cos(turn) + big.dy * Math.sin(turn),
        // one block in six has come down: the line is notched there
        fallen = hash2(big.id, 6, 4407) < 0.24 ? 1 : 0,
        joint = 1 - unit(big.edge / 0.09),
        tone = hash2(big.id, 7, 4407),
        less = find(x - by, y + bx, 43, 4409),
        thin = 1 - unit(less.edge / 0.1),
        few = hash2(less.id, 3, 4411),
        crack = Math.max(joint, 0.75 * thin * (few < 0.55 ? 1 : 0)),
        line = 0.62 * swell(x, y, 6, 4413) + 0.36 * swell(x, y, 13, 4415),
        r = find(x + 0.12 * bx, y + 0.12 * by, 47, 4417),
        stone = hash2(r.id, 4, 4419);
      at[k + OUT] = Math.max(
        -MOST,
        Math.min(MOST, line + 0.15 * own + 0.13 * slant - 0.2 * fallen - 0.05 * crack),
      );
      at[k + CRACK] = crack;
      at[k + TONE] = 0.7 * tone + 0.3 * few;
      at[k + STONES] =
        stone > 0.55 ? unit((r.edge - 0.06) / 0.2) * (0.35 + 1.45 * (stone - 0.55)) : 0;
      at[k + DRIFT] = 0.5 + 1.05 * swell(x, y, 8, 4421) + 0.5 * swell(x, y, 19, 4423);
    }
}
function need(at: Float32Array, i: number, j: number) {
  const tile = ((j / FINE) | 0) * TILES + ((i / FINE) | 0);
  if (!drawn[tile]) draw(at, tile);
}
/** Reads number `c` of the sheet at world point (wx, wy). */
export function sandSheet(wx: number, wy: number, c: number) {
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
/** How deep the wall lies under a drift at world point (wx, wy): 0 free, 1 buried. */
export const buried = (wx: number, wy: number) => unit((sandSheet(wx, wy, DRIFT) - 0.76) / 0.1);
/** How far a drift that does not bury the wall has climbed it: 0 to 1, long before it is `buried`. */
export const climbs = (wx: number, wy: number) => unit((sandSheet(wx, wy, DRIFT) - 0.37) / 0.36);

/**
 * The height, in world px, at (u, v) of the cell between the centres of four tiles of levels `a`
 * (top left), `b` (right), `c` (below) and `d`; (wx, wy) is the point in the world, `step` the world
 * px a level is high, and `soft` the height of the even bank there, which a drift has.
 */
export function sandHeight(
  a: number,
  b: number,
  c: number,
  d: number,
  u: number,
  v: number,
  wx: number,
  wy: number,
  step: number,
  soft: number,
) {
  const lo = Math.min(a, b, c, d),
    hi = Math.max(a, b, c, d);
  if (lo === hi) return lo * step;
  const drift = buried(wx, wy);
  if (drift >= 1) return soft;
  const p = (1 - u) * (1 - v),
    q = u * (1 - v),
    r = (1 - u) * v,
    s = u * v,
    out = sandSheet(wx, wy, OUT) - 0.5,
    tone = sandSheet(wx, wy, TONE),
    // the cap has broken off some blocks, and the base runs out further before others
    cap = tone > 0.68 ? -BROKEN * unit((tone - 0.68) / 0.03) : 0;
  const high = climbs(wx, wy);
  let sum = 0,
    fill = 0;
  for (let l = lo + 1; l <= hi; l++) {
    // the share of the cell's corners that stand this high: 0.5 is the middle between two centres
    const even = (a >= l ? p : 0) + (b >= l ? q : 0) + (c >= l ? r : 0) + (d >= l ? s : 0),
      share = even + out + 0.5 * SLOPE;
    // the drift's own long slope, which leaves only the upper part of the wall bare
    if (high > 0) fill += unit((even - 0.5 + 0.3 * high) / 0.8 + 0.5) * unit(even / 0.22) * high;
    for (let n = 0; n < 3; n++) {
      const t = (share + LAYERS[n][1] * (n ? 1 : 0.3 + 1.4 * tone) + (n === 2 ? cap : 0)) / SLOPE;
      sum += LAYERS[n][0] * (t >= 1 ? 1 : t > 0 ? t : 0);
    }
  }
  const wall = (lo + sum) * step,
    // what is missing to an even ramp: some at the foot of the wall, none at a centre
    short = (a * p + b * q + c * r + d * s) * step - wall;
  let z = wall;
  if (short > 0) {
    const up = high,
      from = (1.5 + 5 * tone) * (1 - up),
      lies = unit((short - from) / 2.5) * (1 - up);
    z += Math.min(
      short,
      Math.max(0, short - from) * (SKIRT + (1 - SKIRT) * up) +
        lies * LUMP * sandSheet(wx, wy, STONES),
    );
  }
  if (high > 0) z = Math.max(z, (lo + fill) * step);
  return drift > 0 ? z + (soft - z) * drift : z;
}
/**
 * How much of a step is sandstone where `share` of the land round the point is sand: all of it up to
 * the border's middle, so that a step along the green land has the wall's broken line and is not ruled.
 */
export const ofSand = (share: number) => (share >= 0.42 ? 1 : unit((share - 0.12) / 0.3));
/** The farthest a layer reaches from the line between two tiles. */
export const REACH = MOST + LAYERS[0][1] * 1.7 + SLOPE / 2;
