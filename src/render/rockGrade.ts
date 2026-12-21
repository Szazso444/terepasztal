import { FIRST_WILD, Material } from './landscapeModel';

/**
 * The rock's picture, graded once into the game's palette when the painter loads its sheets. The
 * painted rock (assets/source/terrain-production/rock-painted.png) is soft, flat-lit slabs of one
 * cool stone; here its light is read from each cell's own spread of luma (its 5th and 95th
 * percentile become the ends of the ramp) and recoloured: the lit facets in the oat and limestone of
 * the art direction, the shaded ones a slate violet, the cracks never black. Lichen keeps to the
 * moss green. A pure function of the sheet, so every worker grades alike.
 */

/** RGB stops of the rock's light ramp, dark to light (docs/art-direction: slate, limestone, oat). */
export const ROCK_RAMP: readonly (readonly [number, readonly [number, number, number]])[] = [
  [0, [68, 68, 82]],
  [0.3, [104, 101, 108]],
  [0.55, [140, 132, 120]],
  [0.8, [174, 162, 138]],
  [1, [200, 186, 156]],
];
/** The lichen's colour at mid light: the palette's moss seed, a little greyed. */
const MOSS = [112, 124, 72];
/** The share of a cell's texels that lie below the ramp's start and above its end. */
const TAIL = 0.05;
/** The least spread of luma a cell is stretched from, so a flat picture is not blown up to noise. */
const LEAST_SPREAD = 0.08;

const luma = (r: number, g: number, b: number) => (0.3 * r + 0.59 * g + 0.11 * b) / 255;

/** The ramp's colour at light `t` (0..1). */
export function rampAt(t: number, out: number[]) {
  t = t <= 0 ? 0 : t >= 1 ? 1 : t;
  let i = 1;
  while (i < ROCK_RAMP.length - 1 && ROCK_RAMP[i][0] < t) i++;
  const [t0, a] = ROCK_RAMP[i - 1],
    [t1, b] = ROCK_RAMP[i],
    k = (t - t0) / (t1 - t0);
  for (let c = 0; c < 3; c++) out[c] = a[c] + (b[c] - a[c]) * k;
}

/** Grades the square cell `cell` of a sheet whose cells are `size` texels square, in place. */
export function gradeRockCell(sheet: Uint8ClampedArray, cell: number, size: number) {
  const at = cell * size * size * 4,
    n = size * size;
  // the cell's own spread of light, from a sparse and so cheap look at it
  const spread: number[] = [];
  for (let k = 0; k < n; k += 7)
    spread.push(luma(sheet[at + k * 4], sheet[at + k * 4 + 1], sheet[at + k * 4 + 2]));
  spread.sort((p, q) => p - q);
  const low = spread[Math.floor(spread.length * TAIL)],
    high = Math.max(spread[Math.floor(spread.length * (1 - TAIL))], low + LEAST_SPREAD);
  const ramp = [0, 0, 0];
  for (let k = 0; k < n; k++) {
    const i = at + k * 4,
      r = sheet[i],
      g = sheet[i + 1],
      b = sheet[i + 2],
      y = (luma(r, g, b) - low) / (high - low);
    rampAt(y, ramp);
    // lichen: green over the mean of red and blue
    const moss = Math.max(0, Math.min(1, (g - (r + b) / 2 - 10) / 30));
    for (let c = 0; c < 3; c++) {
      const m = MOSS[c] * (0.55 + 0.9 * y);
      sheet[i + c] = ramp[c] + (m - ramp[c]) * moss * 0.8;
    }
  }
}

/** Grades the rock and mountain cells of the surface sheet. */
export function gradeRockSheet(sheet: Uint8ClampedArray) {
  const size = Math.round(Math.sqrt(sheet.length / 40));
  gradeRockCell(sheet, Material.Rock, size);
  gradeRockCell(sheet, Material.Mountain, size);
}

/** Grades the mountain rock's cell of the wild sheet. */
export function gradeWildRock(wild: Uint8ClampedArray, cells: number) {
  const size = Math.round(Math.sqrt(wild.length / (4 * cells)));
  gradeRockCell(wild, Material.HighRock - FIRST_WILD, size);
}

/** Luma (0..255) from which lit rock is rolled off, and the most it ever reaches: the cursor white's. */
const KNEE = 186;
const CAP = 232;
const clamp01 = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t);

/**
 * The finish of rock under a light: `light` is all that has multiplied its colour (the slope's shade
 * and the height light), `weight` how much of the point is rock. Lit stone leans warm and shaded
 * stone cool violet-grey, as the trees and grass of the art direction do, and the brightest of it
 * is rolled off under the cursor white, not clipped flat.
 */
export function finishRock(color: number[], light: number, weight: number) {
  if (weight <= 0) return;
  const lit = clamp01((light - 1) / 0.35),
    dark = clamp01((1 - light) / 0.3);
  const tone = [
    1 + 0.04 * lit - 0.04 * dark,
    1 - 0.005 * lit - 0.02 * dark,
    1 - 0.05 * lit + 0.06 * dark,
  ];
  for (let c = 0; c < 3; c++) color[c] *= 1 + (tone[c] - 1) * weight;
  const y = 0.3 * color[0] + 0.59 * color[1] + 0.11 * color[2];
  if (y > KNEE) {
    const rolled = KNEE + (CAP - KNEE) * (1 - Math.exp(-(y - KNEE) / (CAP - KNEE)));
    const k = 1 + (rolled / y - 1) * weight;
    for (let c = 0; c < 3; c++) color[c] *= k;
  }
}
