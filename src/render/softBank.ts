/**
 * The line of a turf bank. A bank follows the sides of tiles, so a slope across the grid was a
 * zigzag of right angles. Here each level's edge is drawn through the middle of its zigzag: every
 * level is a mask over the tiles, smoothed over the tiles about, and its edge is where that passes a
 * half. It wanders a little on top. The middle of a tile always lies at the tile's own level, and
 * nothing leaves the width a bank has, 0.34 of a tile either side of the line between two tiles.
 *
 * It is a function of the levels and the world's position alone, so neighbouring cells meet.
 */
import { surfaceNoise } from './terrainMaterials';

/** How far from a tile's middle (tiles, along the nearer axis) is all its own, and where none is. */
const OWN = 0.16,
  SHARED = 0.4;
/** Half the span of the smoothed mask over which the ground climbs. */
const SPAN = 0.21,
  STEEP = 0.155;
/** How far the edge wanders, in the mask's own measure. */
const WANDER = 0.42;

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** The weights of the four tiles about a point `t` between the middle two (a cubic B-spline). */
function weights(t: number, out: Float64Array) {
  const s = 1 - t;
  out[0] = (s * s * s) / 6;
  out[1] = (3 * t * t * t - 6 * t * t + 4) / 6;
  out[2] = (3 * s * s * s - 6 * s * s + 4) / 6;
  out[3] = (t * t * t) / 6;
}
const across = new Float64Array(4),
  along = new Float64Array(4),
  /** the sixteen tiles about the cell, and the weight of each */
  about = new Uint8Array(16),
  share = new Float64Array(16);

/**
 * The height, in levels, at (u, v) of the cell between the centres of tiles (i, j) and (i + 1,
 * j + 1); `lo` and `hi` are the least and the most of its four levels, (wx, wy) the point in the world.
 */
export function softHeight(
  tiles: Uint8Array,
  w: number,
  h: number,
  i: number,
  j: number,
  u: number,
  v: number,
  lo: number,
  hi: number,
  wx: number,
  wy: number,
) {
  const // the tile the point is on, and how much of the point is its own
    own = tiles[(v < 0.5 ? j : j + 1) * w + (u < 0.5 ? i : i + 1)],
    far = Math.max(u < 0.5 ? u : 1 - u, v < 0.5 ? v : 1 - v);
  if (far <= OWN) return own;
  const shared = unit((far - OWN) / (SHARED - OWN)),
    stray =
      WANDER *
      (0.65 * surfaceNoise(wx * 0.9, wy * 0.9, 5401) +
        0.35 * surfaceNoise(wx * 2.7, wy * 2.7, 5403) -
        0.5);
  // here it is a gentle slope, there a slump with a steep face
  const span =
    STEEP + (SPAN - STEEP) * unit((surfaceNoise(wx * 0.55 + 9, wy * 0.55 - 4, 5405) - 0.3) / 0.4);
  weights(u, across);
  weights(v, along);
  for (let q = 0; q < 4; q++) {
    const y = Math.max(0, Math.min(h - 1, j - 1 + q)) * w;
    for (let p = 0; p < 4; p++) {
      about[q * 4 + p] = tiles[y + Math.max(0, Math.min(w - 1, i - 1 + p))];
      share[q * 4 + p] = across[p] * along[q];
    }
  }
  let sum = lo;
  for (let l = lo + 1; l <= hi; l++) {
    let mask = 0;
    for (let q = 0; q < 16; q++) if (about[q] >= l) mask += share[q];
    const mine = own >= l ? 1 : 0;
    sum += unit((mine + (mask + stray - mine) * shared - 0.5) / (2 * span) + 0.5);
  }
  return sum;
}
