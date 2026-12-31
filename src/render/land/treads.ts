/**
 * The ground of high stony country between its banks (bank.ts lights those, verdure.ts grows on them).
 * Its steps go up close behind each other, so each tells its level by one thing that runs along all of
 * it: the grass at its edge is lit and fades inward over a third of a tile, and right under the edge a
 * soft shade begins. How strong they are wanders and is not the same on two steps.
 *
 * Where level follows level within a tile or two, the sides of the tiles are a zigzag of short pieces
 * that add up to no form. There the light goes by the smooth hill that runs through them (`HillForm`):
 * every level is one long line across the slope, with one lit edge, one shade and a calm tread.
 */
import { surfaceNoise } from '../terrainMaterials';

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** The least and the most the edge of a step is lighter than its grass, and its face darker. */
const EDGE = [0.25, 0.4],
  FACE = [0.22, 0.32];
/** How far in from the edge the light goes, tiles, and where it is looked for. */
const INWARD = 0.36,
  AHEAD = [0.05, 0.13, 0.21, 0.29];
/**
 * How much a point of a tread lies at its edge toward the camera, 1 to 0 a third of a tile in: `height`
 * is the surface in levels, `here` of them at the point.
 */
export function edgeAt(
  height: (x: number, y: number) => number,
  x: number,
  y: number,
  here: number,
) {
  let most = 0;
  for (const d of AHEAD) {
    const drop = here - Math.min(height(x + d, y), height(x, y + d));
    most = Math.max(most, unit(drop / 0.3) * (1 - (d - AHEAD[0]) / INWARD));
  }
  return most;
}
/**
 * The light of a step at world point (wx, wy), what its grass is multiplied by: `up` of the way up the
 * face (`withinStep`) to level `top`, or at the `edge` of the tread there (`edgeAt`).
 */
export function stepLight(
  up: number,
  edge: number,
  top: number,
  wx: number,
  wy: number,
  /** levels it goes up: a tall face has room enough and is less dark */
  rise = 1,
) {
  const wander = unit(
      (surfaceNoise(wx * 0.55 + top * 5.3, wy * 0.55 - top * 3.7, 641) - 0.3) / 0.4,
    ),
    of = ([least, most]: readonly number[]) => least + (most - least) * wander;
  if (up <= 0) return 1 + of(EDGE) * edge;
  // the edge between them is a little ragged, as grass is
  const ragged = up + 0.16 * (surfaceNoise(wx * 7, wy * 7, 643) - 0.5),
    lit = unit((ragged - 0.68) / 0.16);
  return (
    1 +
    of(EDGE) * lit -
    of(FACE) * (rise > 1 ? 0.75 : 1) * (1 - lit) * (0.35 + 0.65 * unit(up / 0.4))
  );
}

/** The levels between the two treads last asked for (`withinStep`). */
export const between = { rise: 0 };
/**
 * How far up the face between two treads the surface at (x, y) is, `level` levels high: 0 on a tread,
 * near 1 at the lip. It goes by the levels of the four tiles about, so the same share runs along a step.
 */
export function withinStep(
  tiles: Uint8Array,
  w: number,
  h: number,
  x: number,
  y: number,
  level: number,
) {
  const i = Math.max(0, Math.min(w - 2, Math.floor(x))),
    j = Math.max(0, Math.min(h - 2, Math.floor(y))),
    k = j * w + i;
  let low = -1,
    high = 99;
  for (let q = 0; q < 4; q++) {
    const t = tiles[k + (q & 1) + (q & 2 ? w : 0)];
    if (t <= level + 0.02) low = Math.max(low, t);
    if (t >= level - 0.02) high = Math.min(high, t);
  }
  between.rise = high - low;
  return low < 0 || high > 98 || high <= low ? 0 : (level - low) / (high - low);
}

/** The weights of the four tiles about a point `t` between the middle two (a cubic B-spline), and their slopes. */
function spline(t: number, of: Float64Array, slope: Float64Array) {
  const s = 1 - t;
  of[0] = (s * s * s) / 6;
  of[1] = (3 * t * t * t - 6 * t * t + 4) / 6;
  of[2] = (3 * s * s * s - 6 * s * s + 4) / 6;
  of[3] = (t * t * t) / 6;
  slope[0] = (-s * s) / 2;
  slope[1] = (3 * t * t - 4 * t) / 2;
  slope[2] = (4 * s - 3 * s * s) / 2;
  slope[3] = (t * t) / 2;
}
const ofX = new Float64Array(4),
  ofY = new Float64Array(4),
  inX = new Float64Array(4),
  inY = new Float64Array(4);

/** The hill that runs smoothly through the levels of a chunk's tiles. */
export class HillForm {
  /** at the point last read: its height in levels, and how much that climbs per tile along x and y */
  h = 0;
  gx = 0;
  gy = 0;
  private plane = new Float32Array(0);
  private x0 = 0;
  private y0 = 0;
  private cols = 0;
  private rows = 0;

  /** Lays out the hill of tiles (x, y, w, h) of a map `mw` by `mh` whose levels are `tiles`. */
  begin(tiles: Uint8Array, mw: number, mh: number, x: number, y: number, w: number, h: number) {
    this.x0 = x - 6;
    this.y0 = y - 6;
    const cols = (this.cols = w + 14),
      rows = (this.rows = h + 14);
    if (this.plane.length < cols * rows) this.plane = new Float32Array(cols * rows);
    const at = (i: number, j: number) =>
      tiles[Math.max(0, Math.min(mh - 1, j)) * mw + Math.max(0, Math.min(mw - 1, i))];
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        let sum = 0;
        for (let b = -1; b <= 1; b++)
          for (let a = -1; a <= 1; a++)
            sum += at(this.x0 + i + a, this.y0 + j + b) * (2 - Math.abs(a)) * (2 - Math.abs(b));
        this.plane[j * cols + i] = sum / 16;
      }
  }

  /** Reads the hill at map point (x, y). */
  read(x: number, y: number) {
    const u = Math.max(1, Math.min(this.cols - 3.001, x - this.x0)),
      v = Math.max(1, Math.min(this.rows - 3.001, y - this.y0)),
      i = Math.floor(u),
      j = Math.floor(v);
    spline(u - i, ofX, inX);
    spline(v - j, ofY, inY);
    this.h = this.gx = this.gy = 0;
    for (let q = 0; q < 4; q++)
      for (let p = 0; p < 4; p++) {
        const t = this.plane[(j - 1 + q) * this.cols + i - 1 + p];
        this.h += t * ofX[p] * ofY[q];
        this.gx += t * inX[p] * ofY[q];
        this.gy += t * ofX[p] * inY[q];
      }
  }

  /**
   * Reads the hill where it is seen at a point of the picture: (bx, by) is the map point that would
   * lie there on level 0, `z` (world px) how high the ground seen there is, `step` a level's height.
   */
  seen(bx: number, by: number, z: number, step: number) {
    for (let n = 0; n < 3; n++) {
      this.read(bx + z / 32, by + z / 32);
      z -= (this.h * step - z) / Math.min(-0.3, ((this.gx + this.gy) * step) / 32 - 1);
    }
    this.read(bx + z / 32, by + z / 32);
  }

  /** How much level follows level here, 0 for a step by itself to 1. */
  get close() {
    return unit((Math.hypot(this.gx, this.gy) - 0.8) / 0.45);
  }
}

/** The light of a slope of many levels at a point: what its grass is multiplied by, and what lies bare. */
export interface SlopeLight {
  light: number;
  /** how much of the point is a bank's shade, 0 to 1 */
  shade: number;
}
const LIP = [0.24, 0.35],
  DEEP = [0.31, 0.41];
/**
 * The light of the hill at the point `form` has read, (wx, wy) in the world and (X, Y) world px in its
 * picture. The line of a level is where the hill passes the middle between two: above it the grass is
 * lit and fades inward, right below it the shade is deepest and fades out down to the tread.
 */
export function slopeLight(
  form: HillForm,
  wx: number,
  wy: number,
  X: number,
  Y: number,
  out: SlopeLight,
) {
  const steep = Math.hypot(form.gx, form.gy),
    // the edge is a little uneven, and tufts of lit grass hang down over it: never dark points up
    uneven = (surfaceNoise(X * 0.15, Y * 0.17, 653) - 0.5) * 0.07,
    hangs = Math.max(0, surfaceNoise(X * 0.8, Y * 0.34, 651) - 0.5) * 0.13,
    tufts =
      uneven + hangs * (0.4 + 1.2 * unit((surfaceNoise(X * 0.07, Y * 0.07, 669) - 0.35) / 0.3)),
    wave = (surfaceNoise(wx * 0.7, wy * 0.7, 655) - 0.5) * 0.24,
    h = form.h + wave + tufts * Math.min(2.4, steep),
    level = Math.floor(h),
    t = h - level,
    wander = unit((surfaceNoise(wx * 0.3 + level * 5.3, wy * 0.3 - level * 3.7, 641) - 0.3) / 0.4),
    // very steep, every second bank is the quieter one, so that the hill is few long forms
    quiet = level & 1 ? 1 - 0.33 * unit((steep - 1.3) / 0.7) : 1,
    // the side that falls away shows its edge alone
    front = unit(0.7 - ((form.gx + form.gy) / Math.max(0.01, steep)) * 0.9),
    of = ([least, most]: readonly number[]) => (least + (most - least) * wander) * quiet,
    lit = unit((t - 0.48) / 0.05) * (1 - unit((t - 0.58) / 0.34)) * (0.3 + 0.7 * front),
    shade = (1 - unit((t - 0.45) / 0.05)) * unit((t - 0.04) / 0.36) * front;
  out.shade = shade;
  out.light = 1 + of(LIP) * lit - of(DEEP) * shade;
}

/**
 * How much of a bank's face at world point (wx, wy) is bare earth, 0 to 1: short stretches of the step
 * up to `level`, `within` (0 to 1) the face.
 */
export function earthAt(level: number, within: number, wx: number, wy: number) {
  const along = surfaceNoise(wx * 0.62 + level * 7.3, wy * 0.62 - level * 4.1, 657);
  return along < 0.66
    ? 0
    : unit((along - 0.66) / 0.06) *
        unit((within - 0.3 + 0.5 * (surfaceNoise(wx * 6, wy * 6, 659) - 0.5)) / 0.3);
}
