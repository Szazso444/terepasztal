/**
 * How the desert lies: where the wind has heaped up dunes, where the ground between them is bare
 * stone or dried clay, where a wadi winds through and where an oasis is. A function of the world's
 * position, asked by the ground (desert.ts), by what stands on it (places/desert.ts) and by the
 * sand that blows (dunePlumes.ts).
 */
import { hash2 } from '../../engine/rng';
import { surfaceNoise } from '../terrainMaterials';

const step = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export interface DesertSpot {
  /** how high the dunes stand, 0 (none) to 1, on ground with nothing beside it that stops them */
  dunes: number;
  /** dried clay: above 0 */
  pan: number;
  /** bare stony ground: above 0 */
  stony: number;
  /** tiles from the middle of the nearest wadi's bed, below 0 on its one side; far off: 9 */
  wadi: number;
  /** how wide its bed is there, 0 (it has run out) to 1 */
  bed: number;
  /** how much the wadi's bank on this side looks toward the viewer, -1 to 1 */
  faces: number;
  /** tiles from the middle of an oasis; far off: 9 */
  oasis: number;
}

/** Tiles across the country a wadi winds through, and across the fields of dunes. */
const WADI = 19,
  FIELD = 9;
/** Half the width of a wadi's bed, tiles. */
export const BED = 0.42;
/** One oasis to a square of this many tiles, where the land allows it. */
const OASES = 17;

/** The middle of the oasis of square (i, j), a whole tile. */
function oasisOf(i: number, j: number): [number, number] {
  return [
    Math.floor((i + 0.2 + 0.6 * hash2(i, j, 4111)) * OASES),
    Math.floor((j + 0.2 + 0.6 * hash2(i, j, 4112)) * OASES),
  ];
}
/** Whether an oasis has its middle on the tile of the world (wx, wy). */
export function oasisAt(wx: number, wy: number) {
  const [x, y] = oasisOf(Math.floor(wx / OASES), Math.floor(wy / OASES));
  return x === wx && y === wy;
}
/** Tiles from (wx, wy) to the nearest oasis' middle, 9 when further. */
function toOasis(wx: number, wy: number) {
  let best = 9;
  const i = Math.floor(wx / OASES),
    j = Math.floor(wy / OASES);
  for (let dj = -1; dj <= 1; dj++)
    for (let di = -1; di <= 1; di++) {
      const [x, y] = oasisOf(i + di, j + dj);
      best = Math.min(best, Math.hypot(wx - x, wy - y));
    }
  // its green has no round edge
  return best > 5
    ? best
    : best +
        (surfaceNoise(wx / 1.3 + 2.2, wy / 1.3 - 7.7, 4113) - 0.5) * 1.5 * Math.min(1, best / 0.8);
}

const country = (wx: number, wy: number) =>
  surfaceNoise(wx / WADI + 5.3, wy / WADI - 2.9, 4121) +
  (surfaceNoise(wx / 4.3, wy / 4.3, 4123) - 0.5) * 0.16 +
  (surfaceNoise(wx / 1.7, wy / 1.7, 4125) - 0.5) * 0.035;

/** How the desert lies at world point (wx, wy). */
export function desertAt(wx: number, wy: number, out: DesertSpot): DesertSpot {
  const here = country(wx, wy) - 0.5,
    gx = (country(wx + 0.4, wy) - 0.5 - here) / 0.4,
    gy = (country(wx, wy + 0.4) - 0.5 - here) / 0.4,
    g = Math.hypot(gx, gy);
  // where the country is all level no bed can be told, and here and there it runs out in the sand
  out.bed =
    step((g - 0.011) / 0.012) * step((surfaceNoise(wx / 7, wy / 7 + 4.4, 4127) - 0.33) / 0.12);
  const wadi = Math.max(-9, Math.min(9, here / Math.max(0.016, g))),
    off = Math.abs(wadi),
    oasis = toOasis(wx, wy),
    field =
      surfaceNoise(wx / FIELD + 1.7, wy / FIELD + 8.1, 4131) * 0.75 +
      surfaceNoise(wx / 3.4, wy / 3.4, 4133) * 0.25,
    clear = (1 - out.bed * (1 - step((off - 0.9) / 1.3))) * step((oasis - 2) / 1.6);
  out.wadi = wadi;
  out.faces = g > 1e-6 ? -(gx + gy) / g / Math.SQRT2 : 0;
  out.oasis = oasis;
  out.dunes = step((field - 0.37) / 0.12) * clear;
  out.stony = (0.42 - field) * 7;
  out.pan = Math.min(
    (0.4 - field) * 9,
    (surfaceNoise(wx / 6 - 4.1, wy / 6 + 3.3, 4135) - 0.4) * 8,
    (off - 0.9) * 1.2,
    (oasis - 2.4) * 1.2,
  );
  return out;
}
export const newSpot = (): DesertSpot => ({
  dunes: 0,
  pan: 0,
  stony: 0,
  wadi: 9,
  bed: 0,
  faces: 0,
  oasis: 9,
});
