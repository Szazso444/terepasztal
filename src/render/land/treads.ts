/**
 * The form of stony hills: where the lines of their levels run, which of them are strong, which are rock,
 * and the broad light on their treads. What a step looks like is turfSlope.ts, the rock in it crags.ts.
 *
 * The sides of the tiles are a zigzag of short pieces that add up to no form, so the lines go by the smooth
 * hill that runs through the levels (`HillForm`): every level is one long line across the slope, within half
 * a tile of its step. The lines are not equal, or they would be a comb: every third or fourth is the brow of
 * a shoulder, strong and with a broad shade, and gives its strength over to the next one along the slope.
 */
import { surfaceNoise } from '../terrainMaterials';

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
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

/** How far (levels) the hill may lie off a tile's own level at the tile's middle: under a half, so the line of a level passes between the two tiles it parts. */
const OFF = 0.34;
/** How often the hill is drawn back to its tiles, and how many tiles about a chunk that needs. */
const PULLS = 8,
  ABOUT = PULLS + 5;

/** The hill that runs smoothly through the levels of a chunk's tiles. */
export class HillForm {
  /** at the point last read: its height in levels, and how much that climbs per tile along x and y */
  h = 0;
  gx = 0;
  gy = 0;
  /** how far (levels) a line may still be moved there before it leaves its step */
  room = 0;
  private plane = new Float32Array(0);
  private slack = new Float32Array(0);
  private off = new Float32Array(0);
  private x0 = 0;
  private y0 = 0;
  private cols = 0;
  private rows = 0;

  /** Lays out the hill of tiles (x, y, w, h) of a map `mw` by `mh` whose levels are `tiles`. */
  begin(tiles: Uint8Array, mw: number, mh: number, x: number, y: number, w: number, h: number) {
    this.x0 = x - ABOUT;
    this.y0 = y - ABOUT;
    const cols = (this.cols = w + 2 * ABOUT + 2),
      rows = (this.rows = h + 2 * ABOUT + 2);
    if (this.plane.length < cols * rows) {
      this.plane = new Float32Array(cols * rows);
      this.off = new Float32Array(cols * rows);
      this.slack = new Float32Array(cols * rows);
    }
    const { plane, off } = this,
      at = (i: number, j: number) =>
        tiles[
          Math.max(0, Math.min(mh - 1, this.y0 + j)) * mw +
            Math.max(0, Math.min(mw - 1, this.x0 + i))
        ];
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        let sum = 0;
        for (let b = -1; b <= 1; b++)
          for (let a = -1; a <= 1; a++)
            sum += at(i + a, j + b) * (2 - Math.abs(a)) * (2 - Math.abs(b));
        plane[j * cols + i] = sum / 16;
      }
    // each pull reaches one tile further, and the edge of the plane is that many off: all chunks agree
    for (let n = 0; n < PULLS; n++) {
      for (let j = 1; j < rows - 1; j++)
        for (let i = 1; i < cols - 1; i++) {
          const k = j * cols + i,
            here = this.mean(k),
            far = at(i, j) - here;
          off[k] = Math.sign(far) * Math.max(0, Math.abs(far) - OFF);
        }
      for (let j = 1; j < rows - 1; j++)
        for (let i = 1; i < cols - 1; i++) plane[j * cols + i] += 1.5 * off[j * cols + i];
    }
    for (let j = 1; j < rows - 1; j++)
      for (let i = 1; i < cols - 1; i++) {
        const k = j * cols + i;
        this.slack[k] = Math.max(0, 0.47 - Math.abs(at(i, j) - this.mean(k)));
      }
  }

  /** The height of the hill at the middle of the tile whose place in the plane is `k`. */
  private mean(k: number) {
    const { plane, cols } = this;
    return (
      (16 * plane[k] +
        4 * (plane[k - 1] + plane[k + 1] + plane[k - cols] + plane[k + cols]) +
        plane[k - cols - 1] +
        plane[k - cols + 1] +
        plane[k + cols - 1] +
        plane[k + cols + 1]) /
      36
    );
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
    const k = j * this.cols + i,
      { slack } = this;
    this.room =
      (slack[k] * (i + 1 - u) + slack[k + 1] * (u - i)) * (j + 1 - v) +
      (slack[k + this.cols] * (i + 1 - u) + slack[k + this.cols + 1] * (u - i)) * (v - j);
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
    return unit((Math.hypot(this.gx, this.gy) - 0.86) / 0.24);
  }
}

/**
 * Whether the steps about tile `i` of a land whose levels are `tiles` follow each other closely: two or more
 * within about four tiles down the slope. Such steps of a green hill go by its form (`onHill`, bank.ts), and
 * a step by itself by the land's own bank.
 */
export function closeSteps(tiles: Uint8Array, w: number, h: number, i: number) {
  const x = i % w,
    y = (i - x) / w,
    at = (a: number, b: number) =>
      tiles[Math.max(0, Math.min(h - 1, y + b)) * w + Math.max(0, Math.min(w - 1, x + a))];
  return Math.hypot(at(2, 0) - at(-2, 0), at(0, 2) - at(0, -2)) > 1.7;
}

/** Levels from brow to brow, and the light of the broad shoulders between them. */
const SHOULDER = 4,
  BROAD = 0.15;
/**
 * How far (levels) the line of a level wanders off the hill at the point `form` has read, (wx, wy) in the
 * world. On a steep slope the lines bunch: two come close and the next swings away, as far as the tiles allow.
 */
export function waveAt(form: HillForm, wx: number, wy: number) {
  const much = 0.05 + 0.32 * unit((Math.hypot(form.gx, form.gy) - 1.1) / 0.9),
    wave =
      // (a step by itself swings out more, so that no side of a hill is a ruled line)
      (surfaceNoise(wx * 0.7, wy * 0.7, 655) - 0.5) *
        (0.12 + 0.9 * (1 - unit((Math.hypot(form.gx, form.gy) - 0.9) / 0.3))) +
      much * Math.sin(6.2832 * (form.h / 3.3 + 2.4 * surfaceNoise(wx * 0.11, wy * 0.11, 703)));
  return Math.max(-form.room, Math.min(form.room, wave));
}
/** Where from brow (0) to brow (1) height `h` lies at a point: it drifts, so a brow moves on to the next line. */
const shoulderAt = (h: number, wx: number, wy: number) =>
  h / SHOULDER +
  2.2 * (surfaceNoise(wx * 0.1, wy * 0.1, 681) - 0.5) +
  0.5 * (surfaceNoise(wx * 0.31, wy * 0.31, 683) - 0.5);
/** How much the line of `level` is a brow at a world point, 0 to 1; it swells and dies away along the line. */
export function browAt(level: number, wx: number, wy: number) {
  const on = 0.5 + 0.5 * Math.cos(6.2832 * shoulderAt(level, wx, wy)),
    swell = unit(
      (surfaceNoise(wx * 0.24 + level * 5.3, wy * 0.24 - level * 3.7, 641) - 0.22) / 0.3,
    );
  return unit((on - 0.52) / 0.36) * (0.25 + 0.75 * swell);
}
/** How much the line of `level` is a face of rock at a world point, 0 to 1: long runs of the strong lines. */
export function rockAt(level: number, wx: number, wy: number) {
  const run = surfaceNoise(wx * 0.17 + level * 3.3, wy * 0.17 - level * 2.1, 701);
  return run < 0.42 ? 0 : unit((run - 0.42) / 0.07) * unit((browAt(level, wx, wy) - 0.1) / 0.18);
}
/** The broad light of the hill at the point `form` has read: a shoulder is light on its top and dark below its brow. */
export const shoulderLight = (form: HillForm, wx: number, wy: number) =>
  1 - BROAD * Math.sin(6.2832 * (shoulderAt(form.h - 0.5, wx, wy) + 0.02));
/** The ground of the treads, in large slow patches: 1 dry and pale, -1 fresh and dark. */
export const patchAt = (wx: number, wy: number) =>
  Math.max(-1, Math.min(1, (surfaceNoise(wx * 0.2 + 5, wy * 0.2 - 9, 685) - 0.5) * 5));
