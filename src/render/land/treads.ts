/**
 * The ground of high stony country between its banks (bank.ts lights those, verdure.ts grows on them).
 * Its steps go up close behind each other, so each tells its level by one thing that runs along all of
 * it: the grass at its edge is lit and fades inward over a third of a tile, and right under the edge a
 * soft shade begins. How strong they are wanders and is not the same on two steps.
 *
 * Where level follows level within a tile or two, the sides of the tiles are a zigzag of short pieces
 * that add up to no form. There the light goes by the smooth hill that runs through them (`HillForm`):
 * every level is one long line across the slope, with one lit edge and a calm tread. The lines are not
 * equal, or they would be a comb: every third or fourth is the brow of a shoulder, strong and with a broad
 * shade, and gives its strength over to the next one along the slope; the others show little but their edge.
 */
import { hash2 } from '../../engine/rng';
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
/** Whether the tread at map point (x, y) is a spur a tile wide, `here` levels high: 1, or 0. */
export const spurAt = (
  height: (x: number, y: number) => number,
  x: number,
  y: number,
  here: number,
) =>
  Math.max(
    unit((here - Math.max(height(x - 0.95, y), height(x + 0.95, y))) / 0.6),
    unit((here - Math.max(height(x, y - 0.95), height(x, y + 0.95))) / 0.6),
  );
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

/** The light of a slope of many levels at a point: what its grass is multiplied by, and what lies bare. */
export interface SlopeLight {
  light: number;
  /** how much of the point is a bank's shade, 0 to 1 */
  shade: number;
  /** how much of it is bare earth, 0 to 1 */
  bare: number;
  /** the ground of the tread, in large slow patches: 1 dry and pale, -1 fresh and dark */
  patch: number;
  /** in winter: how much of the face the snow leaves bare, how thick it lies on the edge, how blue it is */
  open: number;
  rim: number;
  blue: number;
}
/** What the edge of a quiet line and of a brow add, and what the shade under them takes. */
const LIP = [0.36, 0.42],
  DEEP = [0.34, 0.48],
  /** levels from brow to brow, and the light of the broad shoulders between them */
  SHOULDER = 4,
  BROAD = 0.15;
/**
 * How far (levels) the line of a level wanders off the hill at the point `form` has read, (wx, wy) in the
 * world. On a steep slope the lines bunch: two come close and the next swings away, as far as the tiles allow.
 */
export function waveAt(form: HillForm, wx: number, wy: number) {
  const much = 0.05 + 0.32 * unit((Math.hypot(form.gx, form.gy) - 1.1) / 0.9),
    wave =
      (surfaceNoise(wx * 0.7, wy * 0.7, 655) - 0.5) * 0.12 +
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
/** World px the blades of turf that hang over an edge reach down at `X` along it: most little, a few far, in tufts. */
function hangAt(X: number, level: number) {
  const along = X + level * 53,
    tuft = unit((surfaceNoise(along * 0.045, level * 1.7, 669) - 0.36) / 0.28);
  let most = 0;
  for (let n = Math.floor(along / 2.1) - 1, k = 0; k < 3; k++, n++) {
    const own = 0.4 + 0.9 * hash2(n, level, 705) + 5 * tuft * hash2(n, level, 707) ** 4,
      far = Math.abs(along - (n + 0.2 + 0.6 * hash2(n, level, 709)) * 2.1) / (1.1 + 0.12 * own);
    if (far < 1) most = Math.max(most, own * (1 - far));
  }
  return most;
}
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
  /** how much of the grass over the edge is seen: little of it under snow */
  blades = 1,
  /** how much snow lies on the tread there, 0 to 1 */
  snow = 0,
) {
  const steep = Math.hypot(form.gx, form.gy),
    // the edge is a little uneven, and single blades of lit grass hang over it
    uneven = (surfaceNoise(X * 0.15, Y * 0.17, 653) - 0.5) * 0.07 * Math.min(2.4, steep),
    bed = form.h + waveAt(form, wx, wy) + uneven,
    falls = Math.max(0.01, -(form.gx + form.gy)),
    level = Math.floor(bed),
    h = bed - level < 0.5 ? bed + (blades * hangAt(X, level) * falls) / (32 + 9.8 * falls) : bed,
    t = h - level,
    brow = browAt(level, wx, wy),
    // the side that falls away shows its edge alone
    front = unit(0.7 - ((form.gx + form.gy) / Math.max(0.01, steep)) * 0.9),
    of = ([quiet, strong]: readonly number[]) => quiet + (strong - quiet) * brow,
    lit =
      unit((t - 0.48) / 0.03) *
      (1 - unit((bed - level - 0.58) / (0.13 + 0.27 * brow))) *
      (0.48 + 0.52 * front),
    under = 1 - unit((t - 0.465) / 0.03),
    // a quiet line has a hairline of shade, a brow a broad one that runs out over the tread
    shade = under * unit((t - 0.33 + 0.37 * brow) / (0.13 + 0.25 * brow)) * front,
    // a shoulder is light on its top and dark below its brow
    broad = Math.sin(6.2832 * (shoulderAt(h - 0.5, wx, wy) + 0.02));
  out.shade = shade * (0.35 + 0.65 * brow);
  out.patch = Math.max(-1, Math.min(1, (surfaceNoise(wx * 0.2 + 5, wy * 0.2 - 9, 685) - 0.5) * 5));
  // the face has a grain of its own: roots and dry stalks that hang down it, hollows between them
  const grain =
      0.22 * (surfaceNoise(X * 0.75, Y * 0.3, 711) - 0.5) +
      0.3 * (surfaceNoise(X * 0.33, Y * 0.5, 713) - 0.5),
    rock = t < 0.5 ? rockAt(level, wx, wy) : 0;
  out.bare =
    t < 0.47
      ? front *
        Math.max(
          brow > 0.25 ? earthAt(level, t / 0.45, wx, wy) : 0,
          0.8 *
            rock *
            unit((t - 0.02) / 0.2) *
            unit((surfaceNoise(wx * 2.3, wy * 2.3, 715) - 0.42) / 0.12),
        )
      : 0;
  out.light =
    (1 + of(LIP) * lit - of(DEEP) * shade * (1 - 0.45 * rock) + grain * shade) *
    (1 - BROAD * broad * front);
  // the snow of the tread hangs over the edge in lobes, now far and now little; under it the face is
  // steep and bare, most on a brow, and at its foot a thin drift runs out
  const lobes =
      0.1 * unit((surfaceNoise(wx * 2.6, wy * 2.6, 687) - 0.4) / 0.3) +
      0.05 * (surfaceNoise(X * 0.3, Y * 0.3, 689) - 0.5),
    below = 1 - unit((t - 0.47 + lobes) / 0.035),
    foot = unit((t - 0.34 + 0.3 * brow + 0.08 * (surfaceNoise(wx * 5, wy * 5, 691) - 0.5)) / 0.06),
    holds = surfaceNoise(wx * 3.1 + level, wy * 3.1, 693);
  out.open = below * foot * front * (0.55 + 0.4 * brow) * (1 - 0.55 * unit((holds - 0.62) / 0.1));
  // the drift along the edge: wide on a brow, on a quiet line short and broken, the more the less snow lies
  // about, so that between two of them the grass edge alone tells the level. It ends sharp: thin snow is
  // no glass
  const lies = surfaceNoise(wx * 0.75 + level * 5.1, wy * 0.75 - level * 3.3, 717),
    size = surfaceNoise(wx * 0.4 - level * 2.7, wy * 0.4 + level * 4.3, 719),
    gap = 0.6 - 0.3 * brow - 0.3 * snow - 0.06 * front,
    wide =
      (0.07 + 0.2 * brow + 0.34 * unit((size - 0.42) / 0.3)) *
      unit((lies - gap) / 0.14) *
      (0.8 + 0.5 * (surfaceNoise(wx * 4.3, wy * 4.3, 721) - 0.5));
  // on a flank that falls away the lines run close and straight: nothing but short drifts here and there
  const flank = 1 - unit((front - 0.25) / 0.35),
    short =
      flank > 0
        ? unit((surfaceNoise(wx * 1.9 + level * 3.7, wy * 1.9 - level * 2.9, 723) - 0.57) / 0.14) *
          (0.16 + 0.3 * surfaceNoise(wx * 3.1, wy * 3.1, 721))
        : 0,
    deep = wide * (1 - flank) + short * flank;
  out.rim = deep < 0.025 ? 0 : (1 - below) * unit((0.5 + deep - t) / 0.05 + 0.5);
  out.blue = Math.max(
    below * unit((t - 0.02 + 0.1 * brow) / 0.3) * front * (0.75 + 0.25 * brow),
    0.22 * unit(broad) * front,
  );
}

/** How much a lone step's face is bare in winter, 0 to 1: in stretches, `up` of the way up it. */
export function openAt(up: number, top: number, wx: number, wy: number) {
  const along = unit((surfaceNoise(wx * 0.6 + top * 3.1, wy * 0.6 - top * 5.7, 695) - 0.34) / 0.2),
    lobes = 0.3 * surfaceNoise(wx * 3.4, wy * 3.4, 687);
  return along * unit((up - 0.12) / 0.14) * (1 - unit((up - 0.72 + lobes) / 0.1));
}

/** Tiles from a step that falls away from the camera to where its light is looked for. */
const BEHIND = [0.06, 0.18, 0.3, 0.42, 0.54];
/**
 * The light of a step that falls away from the camera, whose face is not seen: at map point (x, y), `here`
 * levels high, the grass along its edge is lit, here a hand wide and there half a tile, and the ground
 * behind it lies in shade as unevenly. So the straight edge of a row of tiles becomes a line that wanders.
 */
export function farLight(
  height: (x: number, y: number) => number,
  x: number,
  y: number,
  here: number,
  wx: number,
  wy: number,
) {
  const wide = 0.1 + 0.5 * unit((surfaceNoise(wx * 0.9, wy * 0.9, 697) - 0.3) / 0.4),
    back = 0.34 + 0.34 * unit((surfaceNoise(wx * 0.8 + 9, wy * 0.8, 699) - 0.3) / 0.4);
  let lit = 0,
    dark = 0,
    fall = 0;
  for (const d of BEHIND) {
    const drop = here - Math.min(height(x - d, y), height(x, y - d)),
      rise = Math.max(height(x + d, y), height(x, y + d)) - here;
    lit = Math.max(lit, unit(drop / 0.5) * (1 - unit((d - 0.3 * wide) / (0.7 * wide))));
    fall = Math.max(fall, rise);
    dark = Math.max(dark, unit(rise / 0.5) * (1 - unit((d - 0.5 * back) / (0.5 * back))));
  }
  // many steps one behind the other would add up to a hole
  return 1 + 0.2 * lit - (0.2 * dark * (1 - lit)) / Math.max(1, fall);
}

/**
 * How much of a bank's face at world point (wx, wy) is bare earth, 0 to 1: short hollows where the turf
 * of the step to `level` has slipped. They begin right under its lip, `within` 1, and hang down the
 * face to its foot, 0, now a little and now nearly all the way.
 */
export function earthAt(level: number, within: number, wx: number, wy: number) {
  const along = surfaceNoise(wx * 2.1 + level * 7.3, wy * 2.1 - level * 4.1, 657);
  if (along < 0.64) return 0;
  const deep = 0.85 * unit((along - 0.64) / 0.2) + 0.9 * (surfaceNoise(wx * 4, wy * 4, 659) - 0.5);
  return unit((within - 1 + deep) / 0.16);
}
