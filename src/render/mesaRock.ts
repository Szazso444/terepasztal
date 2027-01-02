/**
 * The colour and the light of the red country's rock (its form is mesaCliff.ts): level bands of
 * rust, orange, cream and brown that keep one height all round a form, clefts, the skirt of
 * fallen stone, the pale flat tops, and the drawn edge of every rim. The painter asks for it on
 * raised ground of the mesa only; no other land's rock is touched.
 */
import { bareTo, type RimField } from './land/mesaField';
import { surfaceNoise } from './terrainMaterials';
import { plateAt, FORM, insideOf, skirtFrom } from './mesaCliff';
import { hash2 } from '../engine/rng';
import {
  reliefHeight,
  TILE_SIDE_PX,
  bendsOf,
  wornShare,
  type TerrainRelief,
} from './terrainRelief';
import { Terrain } from '../world/tiles';
import type { LandscapeMap } from './landscapeModel';

type RGB = readonly [number, number, number];
const SIDE: RGB = [172, 92, 62],
  /** a hard pan's clay, and the face of a low ledge of the plain */
  PAN: RGB = [214, 146, 104],
  EARTH: RGB = [226, 160, 112],
  STRAW: RGB = [196, 164, 112],
  FAN: RGB = [218, 158, 116],
  FACE: RGB = [142, 70, 46],
  DARK: RGB = [142, 62, 42],
  RUST: RGB = [172, 80, 50],
  RED: RGB = [190, 94, 58],
  ORANGE: RGB = [210, 118, 72],
  CREAM: RGB = [230, 180, 134],
  AMBER: RGB = [222, 152, 104];
/** The rock's own colour from the ground up: world px, and the colour there; over again above `ROUND`. */
const BODY: readonly (readonly [number, RGB])[] = [
    [0, DARK],
    [6, RUST],
    [15, RED],
    [23, ORANGE],
    [30, RED],
    [36, RUST],
    [45, RED],
    [53, ORANGE],
    [59, RUST],
  ],
  ROUND = 59;
/** The pale layers in it: how high the middle lies and half how thick each is, world px. */
const PALE: readonly (readonly [number, number, RGB])[] = [
  [14, 3.1, CREAM],
  [42.5, 3.4, CREAM],
  [51.5, 1.3, AMBER],
];
/** Joints between two beds: dark lines, broken off here and there, world px. */
const JOINTS = [8, 21.5, 35.5, 48];
/** The light of the sand a top's stone is measured against. */
const SAND_LUMA = 146;
/** What lies loose at the foot, the flat top, and the drawn line. */
const DUST: RGB = [208, 126, 82],
  TOP: RGB = [238, 166, 113],
  PLATE: RGB = [248, 186, 132],
  BLOWN: RGB = [212, 130, 84],
  LIP: RGB = [250, 198, 148],
  SCREE: RGB = [186, 102, 66],
  INK: RGB = [74, 32, 26];
/** How a top's tone changes out toward its rim, per channel. */
const RIMWARD: RGB = [0.03, 0.06, 0.07];
/** What the strokes of the open floor add to its colour and take from it. */
const FLOOR_HIGH: RGB = [0.06, 0.08, 0.08],
  FLOOR_LOW: RGB = [0.07, 0.1, 0.11];
/** Toward the sun: from the left, a little behind the viewer's shoulder, and high. */
const SUN = (() => {
  const v = [-0.42, 0.5, 0.76],
    l = Math.hypot(...v);
  return v.map((n) => n / l);
})();
/** The light on ground, by how far it faces the sun; that on level ground, and how warm it is. */
const levelLight = (sun: number) => 0.44 + 0.76 * Math.max(0, sun),
  warmth = (shade: number) => Math.max(-1, Math.min(1, (shade - 0.95) / 0.35)),
  LEVEL = levelLight(SUN[2]),
  WARM_LEVEL = warmth(LEVEL);
/** How the light warms and the shade cools a colour, per channel. */
const LIT: RGB = [1.04, 1.0, 0.93],
  SHADED: RGB = [1.02, 0.86, 0.82];

/**
 * How each level's ground is tinted, from the floor up: deep red and dark below, bleached by the sun
 * above. It goes by the level in the world alone.
 */
const LEVELS: readonly (readonly [number, RGB])[] = [
  [0, [0.95, 0.9, 0.87]],
  [1, [0.88, 0.82, 0.78]],
  [3, [0.96, 0.93, 0.91]],
  [6, [1.05, 1.06, 1.09]],
  [9, [1.11, 1.19, 1.29]],
  [12, [1.13, 1.22, 1.34]],
];
export function toned(color: number[], level: number, share: number) {
  let n = 1;
  while (n < LEVELS.length - 1 && LEVELS[n][0] < level) n++;
  const [from, low] = LEVELS[n - 1],
    [to, high] = LEVELS[n],
    f = Math.max(0, Math.min(1, (level - from) / (to - from)));
  for (let c = 0; c < 3; c++) color[c] *= 1 + (low[c] * (1 - f) + high[c] * f - 1) * share;
}

/** Up to this height ground is the open floor, world px. */
export const FLOOR_TOP = 1.5;

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** How much of map point (x, y) is the red country's: 1 between its tiles, falling to 0 beside them. */
export function redShare(relief: TerrainRelief, w: number, h: number, x: number, y: number) {
  const { mesa, tiles } = relief,
    i = Math.floor(x),
    j = Math.floor(y);
  if (!mesa || !tiles || i < 0 || j < 0 || i + 1 >= w || j + 1 >= h) return 0;
  const k = j * w + i,
    a = mesa[k],
    b = mesa[k + 1],
    c = mesa[k + w],
    d = mesa[k + w + 1];
  if (a === b && b === c && c === d) return a;
  const u = x - i,
    v = y - j;
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

/** Heights a tile along either axis that a chunk with cliffs is read from, sharp and plain. */
const FINE = [28, 16] as const;
/** Tiles between two fans of gravel. */
const FANS = 13;
/** World px between two points of the surface from which it is a wall and no slope. */
const LEAP = 5;
/** Finer points along a wall to each of the surface's. */
const SUB = 5;
/** Points along the side of a block that a line of sight passes in one leap. */
const BLOCK = 4;
/**
 * The way the shadow falls on the map (right and a little down the picture), world px it sinks on a tile of
 * its way, how far it is followed, tiles, and points a tile it is worked out at.
 */
const SHADOW = [0.985, -0.17] as const,
  FALL = 40,
  LONGEST = 1.9,
  SHADE = 9;
/** Points a tile of the slow noises. */
const COARSE = 8;

const hollowOf = (slow: number) => unit((slow - 0.05) / 0.12);
/** How deep in a shallow hollow of a table's top world point (wx, wy) lies, 0 to 1: sand gathers there. */
export const hollowAt = (wx: number, wy: number) => hollowOf(slowSand(wx, wy) - 0.44);
const slowSand = (x: number, y: number) =>
  surfaceNoise(x * 0.55 + 5.1, y * 0.55 - 2.7, 4111) * 0.6 +
  surfaceNoise(x * 1.7, y * 1.7, 4113) * 0.28;
/** Plane `p` of `Bends` at map point (x, y). */
function landAt(p: Float32Array, w: number, h: number, x: number, y: number) {
  const i = Math.max(0, Math.min(w - 2, Math.floor(x))),
    j = Math.max(0, Math.min(h - 2, Math.floor(y))),
    k = j * w + i,
    u = x - i,
    v = y - j;
  return (p[k] * (1 - u) + p[k + 1] * u) * (1 - v) + (p[k + w] * (1 - u) + p[k + w + 1] * u) * v;
}
/**
 * Low dry grass: clumps of blades that fan out from their foot, with bare ground between them, fewer and
 * smaller where `share` is small.
 */
function grass(wx: number, wy: number, color: number[], share: number) {
  // across and down the picture, in clumps' places of about 11 by 7 px
  const X = (wx - wy) * 2.9,
    Y = (wx + wy) * 2.3,
    i = Math.floor(X),
    row = Math.floor(Y);
  // the nearest clump in front covers those behind it
  for (let j = row + 1; j >= row; j--)
    for (let p = i - 1; p <= i + 1; p++) {
      const own = hash2(p, j, 4221);
      if (own > share) continue;
      const size = (0.45 + 0.75 * hash2(p, j, 4223)) * (0.6 + 0.4 * Math.min(1, share * 1.5)),
        dx = X - p - 0.2 - 0.6 * hash2(p, j, 4225),
        up = (j + 0.15 + 0.7 * hash2(p, j, 4227) - Y) / (1.1 * size);
      if (up < -0.12 || up > 1) continue;
      const fan = dx / (size * (0.28 + 0.62 * Math.max(0, up)));
      if (Math.abs(fan) > 1) continue;
      const q = fan * 4.5,
        blade = Math.floor(q),
        high = (0.45 + 0.55 * hash2(blade, p * 31 + j, 4229)) * (1 - 0.35 * Math.abs(fan)),
        thin = Math.abs(q - blade - 0.5) * 2;
      if (up > high) continue;
      if (up < 0) {
        // its shade on the ground
        for (let c = 0; c < 3; c++) color[c] *= 0.88;
        return;
      }
      const light =
          0.72 + 0.42 * (up / high) - 0.16 * thin + 0.12 * (hash2(blade, p + j * 7, 4231) - 0.5),
        k = 0.82 * (1 - 0.6 * thin * up);
      for (let c = 0; c < 3; c++) color[c] += (STRAW[c] * light - color[c]) * k;
      return;
    }
}
/** Broken stone of two sizes, thick where `share` is 1 and lost one by one toward 0; each has its light. */
function chips(wx: number, wy: number, color: number[], share: number) {
  for (const [fine, seed, most] of CHIPS) {
    const x = wx * fine,
      y = wy * fine,
      i = Math.floor(x),
      j = Math.floor(y),
      own = hash2(i, j, seed);
    if (own > most * share) continue;
    const a = x - i - 0.34 - 0.32 * hash2(i, j, seed + 1),
      b = y - j - 0.34 - 0.32 * hash2(i, j, seed + 2),
      // across and down the picture, a little broken in outline
      X = a - b,
      Y = (a + b) * 1.15,
      r = (0.24 + 0.2 * hash2(i, j, seed + 3)) * (0.5 + 0.5 * Math.min(1, share * 1.6)),
      d = (Math.abs(X) * 0.5 + Math.max(Math.abs(X), Math.abs(Y)) * 0.75) / (r * 1.3);
    if (d > 1.25) continue;
    if (d > 1) {
      // its shade on the ground below it
      if (Y > 0) for (let c = 0; c < 3; c++) color[c] *= 0.86;
      continue;
    }
    // a lit top, a darker side toward the eye
    const tone = own * 40,
      up = Y < r * 0.25;
    for (let c = 0; c < 3; c++) color[c] *= up ? 1.1 + 0.1 * (tone % 1) : 0.74 - 0.05 * c;
  }
}
const CHIPS = [
  [5, 4191, 0.42],
  [10, 4195, 0.5],
] as const;
/** A trace of gravel: small stones strewn unevenly, each lit above and dark below. */
function gravel(wx: number, wy: number, color: number[], share: number) {
  const x = wx * 8,
    y = wy * 8,
    i = Math.floor(x),
    j = Math.floor(y);
  if (hash2(i, j, 4145) > 0.2 * share) return;
  const a = x - i - 0.3 - 0.4 * hash2(i, j, 4147),
    b = y - j - 0.3 - 0.4 * hash2(i, j, 4149),
    r = 0.12 + 0.14 * hash2(i, j, 4151),
    d = Math.hypot(a, b) / r;
  if (d > 1) return;
  // down the picture is where both grow
  const k = 1 + 0.16 * unit((1 - d) / 0.3) * (a + b < 0 ? 1.2 : -1.7);
  for (let c = 0; c < 3; c++) color[c] *= k;
}

export class MesaRock {
  /** how far each point lies from the rims about it, filled by the walls (land/mesaWalls.ts) */
  field: RimField | null = null;
  /** whether the chunk has steps of the mesa: then its ground is read from `z` */
  steps = false;
  /**
   * The surface over the chunk and what may stand before it, `this.fine` points a tile, worked out where
   * it is first asked for (below 0: not yet): a cliff is searched many times over for each pixel.
   */
  private heights = new Float32Array(0);
  /** the same `SUB` times finer, asked for along the walls alone */
  private sharp = new Float32Array(0);
  /**
   * Slow noises over the chunk, `COARSE` points a tile, worked out where first asked for: how much
   * sand lies on a top, where the floor is cracked, and how the plain steps down.
   */
  private readonly slow: Float32Array[] = [
    new Float32Array(0),
    new Float32Array(0),
    new Float32Array(0),
    new Float32Array(0),
  ];
  private side = 0;
  /** how high the walls' shadow reaches over each point of a grid of the chunk, -1 where not yet asked */
  private shades = new Float32Array(0);
  private shadeSide = 0;
  /** heights a tile, and world px a step of the search along the camera's ray takes */
  private fine: number = FINE[0];
  private stride = 0.8;
  private hx = 0;
  private hy = 0;
  private cols = 0;
  private rows = 0;
  private ceiling = 0;
  /** per pixel of the chunk: how far down the picture's depth it lies (0: not the mesa's), and its wall */
  private depth = new Float32Array(0);
  private walls = new Float32Array(0);
  private any = false;
  constructor(
    private readonly map: LandscapeMap,
    private readonly relief: TerrainRelief,
  ) {}

  /** Makes ready for the chunk (x, y, w, h), whose picture has `size` pixels. */
  begin(x: number, y: number, w: number, h: number, size: number, scale = 2) {
    this.steps = false;
    this.fine = FINE[scale > 1 ? 0 : 1];
    this.stride = scale > 1 ? 0.8 : 1.25;
    const { mesa, tiles } = this.relief,
      { w: mw, h: mh } = this.map;
    if (!mesa || !tiles) return;
    this.hx = x - 2;
    this.hy = y - 2;
    this.side = (Math.max(w, h) + 4) * COARSE + 1;
    for (let n = 0; n < this.slow.length; n++) {
      if (this.slow[n].length < this.side ** 2) this.slow[n] = new Float32Array(this.side ** 2);
      this.slow[n].fill(-1);
    }
    // a point is seen past ground up to the tallest rock's height nearer the camera
    const far = Math.ceil(this.relief.top / 32) + 1;
    let top = 0;
    for (let j = Math.max(0, y - 2); j < Math.min(mh, y + h + far); j++)
      for (let i = Math.max(0, x - 2); i < Math.min(mw, x + w + far); i++) {
        const t = tiles[j * mw + i];
        top = Math.max(top, t);
        if (t && mesa[j * mw + i]) this.steps = true;
      }
    if (!this.steps) return;
    this.shadeSide = (Math.max(w, h) + 4) * SHADE + 1;
    if (this.shades.length < this.shadeSide ** 2)
      this.shades = new Float32Array(this.shadeSide ** 2);
    this.shades.fill(-1);
    this.ceiling = Math.min(this.relief.top, (top + 1) * this.relief.style.step);
    const reach = Math.ceil(this.ceiling / 32);
    this.cols = (w + reach + 4) * this.fine;
    this.rows = (h + reach + 4) * this.fine;
    if (this.heights.length < this.cols * this.rows) {
      this.heights = new Float32Array(this.cols * this.rows);
      this.sharp = new Float32Array(this.cols * this.rows * SUB * SUB);
    }
    this.heights.fill(-1, 0, this.cols * this.rows);
    this.sharp.fill(-1, 0, this.cols * this.rows * SUB * SUB);
    this.across = Math.ceil(this.cols / BLOCK);
    const blocks = this.across * Math.ceil(this.rows / BLOCK);
    if (this.tops.length < blocks) {
      this.tops = new Float32Array(blocks);
      this.floors = new Float32Array(blocks);
    }
    this.tops.fill(-1, 0, blocks);
    if (this.depth.length < size) {
      this.depth = new Float32Array(size);
      this.walls = new Float32Array(size);
    } else {
      this.depth.fill(0, 0, size);
      this.walls.fill(0, 0, size);
    }
    this.any = false;
  }

  /** The highest and the lowest point of a block of the surface, worked out where it is first asked for. */
  private tops = new Float32Array(0);
  private floors = new Float32Array(0);
  private across = 0;
  private survey(k: number, i: number, j: number) {
    let most = 0,
      least = Infinity;
    for (let b = 0; b <= BLOCK; b++)
      for (let a = 0; a <= BLOCK; a++) {
        const z = this.node(i * BLOCK + a, j * BLOCK + b);
        if (z > most) most = z;
        if (z < least) least = z;
      }
    this.floors[k] = least;
    return (this.tops[k] = most);
  }
  private node(i: number, j: number) {
    const k = j * this.cols + i,
      z = this.heights[k];
    if (z >= 0) return z;
    return (this.heights[k] = reliefHeight(
      this.map,
      this.relief,
      this.hx + i / this.fine,
      this.hy + j / this.fine,
    ));
  }
  /** Slow noise `n` (0: sand on the tops, 1: cracks) at world point (wx, wy). */
  private slowly(n: number, wx: number, wy: number) {
    const a = (wx - this.map.originX - this.hx) * COARSE,
      b = (wy - this.map.originY - this.hy) * COARSE,
      i = Math.max(0, Math.min(this.side - 2, Math.floor(a))),
      j = Math.max(0, Math.min(this.side - 2, Math.floor(b))),
      u = a - i,
      v = b - j;
    return (
      (this.slowNode(n, i, j) * (1 - u) + this.slowNode(n, i + 1, j) * u) * (1 - v) +
      (this.slowNode(n, i, j + 1) * (1 - u) + this.slowNode(n, i + 1, j + 1) * u) * v
    );
  }
  private slowNode(n: number, i: number, j: number) {
    const k = j * this.side + i,
      known = this.slow[n][k];
    if (known >= 0) return known;
    const x = this.hx + this.map.originX + i / COARSE,
      y = this.hy + this.map.originY + j / COARSE;
    return (this.slow[n][k] =
      n > 2
        ? surfaceNoise(x * 0.15 + 9, y * 0.15, 4209) * 0.85 +
          0.15 * surfaceNoise(x * 0.8, y * 0.8, 4211)
        : n > 1
          ? surfaceNoise(x * 0.17 + 3.3, y * 0.17 - 8.1, 4131) * 0.86 +
            surfaceNoise(x * 1.1, y * 1.1, 4133) * 0.14
          : n
            ? surfaceNoise(x * 0.45, y * 0.45, 4121)
            : slowSand(x, y));
  }
  /** The surface at map point (x, y), in world px. */
  height(x: number, y: number) {
    const a = (x - this.hx) * this.fine,
      b = (y - this.hy) * this.fine,
      i = Math.floor(a),
      j = Math.floor(b);
    if (i < 0 || j < 0 || i + 1 >= this.cols || j + 1 >= this.rows)
      return reliefHeight(this.map, this.relief, x, y);
    const u = a - i,
      v = b - j;
    const A = this.node(i, j),
      B = this.node(i + 1, j),
      C = this.node(i, j + 1),
      D = this.node(i + 1, j + 1);
    // a wall is a leap between two points: where it lies is read on a grid finer than a pixel, for its rim
    // is drawn there; many lines of sight ask for the same points
    if (Math.max(A, B, C, D) - Math.min(A, B, C, D) > LEAP) {
      const m = Math.round(a * SUB),
        n = Math.round(b * SUB),
        k = n * this.cols * SUB + m,
        z = this.sharp[k];
      if (z >= 0) return z;
      return (this.sharp[k] = reliefHeight(
        this.map,
        this.relief,
        this.hx + m / (SUB * this.fine),
        this.hy + n / (SUB * this.fine),
      ));
    }
    return (A * (1 - u) + B * u) * (1 - v) + (C * (1 - u) + D * u) * v;
  }
  /** How high the surface is that the camera sees over ground point (bx, by) (`surfaceAlongRay`). */
  seen(bx: number, by: number) {
    const { map, relief } = this,
      { tiles, style } = relief,
      { w, h } = map;
    const { lift, rails, peaks } = relief,
      laid = rails?.size ? rails : null;
    let z = this.ceiling;
    while (z > 0) {
      const x = bx + z / 32,
        y = by + z / 32,
        i = Math.floor(x),
        j = Math.floor(y);
      const k = j * w + i;
      // the four tiles about say it all, but where a rail lies or ice lifts the ground
      if (
        !peaks?.size &&
        i >= 0 &&
        j >= 0 &&
        i + 1 < w &&
        j + 1 < h &&
        !(lift && (lift[k] || lift[k + 1] || lift[k + w] || lift[k + w + 1])) &&
        !(laid && (laid.has(k) || laid.has(k + 1) || laid.has(k + w) || laid.has(k + w + 1)))
      ) {
        const a = tiles![k],
          b = tiles![k + 1],
          c = tiles![k + w],
          d = tiles![k + w + 1],
          cap = Math.max(a, b, c, d) * style.step,
          // the ray leaves the cell this far down
          out = z - 32 * Math.min(x - i, y - j) - 0.01;
        if (a === b && b === c && c === d) {
          // level ground: met at its height, or not in this cell
          if (cap > out) return Math.min(cap, z);
          z = out;
          continue;
        }
        if (cap + 0.01 < z) {
          z = Math.max(cap, out);
          continue;
        }
      }
      const p = (x - this.hx) * this.fine,
        q = (y - this.hy) * this.fine,
        col = Math.floor(p),
        row = Math.floor(q);
      if (col < 0 || row < 0 || col >= this.cols - BLOCK || row >= this.rows - BLOCK) {
        if (this.height(x, y) > z) break;
        z -= this.stride;
        continue;
      }
      const m = Math.floor(col / BLOCK),
        n = Math.floor(row / BLOCK),
        at = n * this.across + m,
        top = this.tops[at] >= 0 ? this.tops[at] : this.survey(at, m, n),
        // the line of sight leaves the block this far down
        past = z - (32 * Math.min((m + 1) * BLOCK - p, (n + 1) * BLOCK - q)) / this.fine - 0.01;
      if (top === this.floors[at]) {
        if (top > past) return Math.min(top, z);
        z = past;
        continue;
      }
      if (top + 0.01 < z) {
        z = Math.max(top, past);
        continue;
      }
      // the points about tell whether the wall is near enough to be looked at closely
      if (
        this.node(col, row) > z - 3 ||
        this.node(col + 1, row + 1) > z - 3 ||
        this.node(col + 1, row) > z - 3 ||
        this.node(col, row + 1) > z - 3
      )
        if (this.height(x, y) > z) break;
      z -= this.stride;
    }
    if (z <= 0) return 0;
    let lo = z,
      hi = z + this.stride;
    for (let n = 0; n < 4; n++) {
      const m = (lo + hi) / 2;
      if (this.height(bx + m / 32, by + m / 32) > m) lo = m;
      else hi = m;
    }
    return (lo + hi) / 2;
  }

  /**
   * Turns `color`, the ground at map point (x, y) of height `z`, into the rock there and returns
   * the light it stands in. `p` is its pixel in the chunk, `red` how much of the ground is red sand.
   */
  paint(p: number, x: number, y: number, z: number, color: number[], red: number) {
    this.any = true;
    this.depth[p] = x + y + 8;
    const { map, relief } = this,
      { style } = relief,
      wx = x + map.originX,
      wy = y + map.originY,
      high = unit((z - 4) / 5);
    if (this.level(x, y)) {
      this.walls[p] = 0;
      this.pale(x, y, z, color, red * high);
      toned(color, z / style.step, high * red);
      const shade = LEVEL * this.beside(x, y, z, color, red);
      for (let c = 0; c < 3; c++) color[c] *= 1 + (LIT[c] - 1) * WARM_LEVEL;
      return shade;
    }
    const t = relief.tiles!,
      i = Math.floor(x),
      j = Math.floor(y),
      u = x - i,
      v = y - j,
      q = j * map.w + i,
      a = t[q],
      b = t[q + 1],
      c0 = t[q + map.w],
      d0 = t[q + map.w + 1],
      d = 0.022,
      gx = (this.height(x + d, y) - this.height(x - d, y)) / (2 * d),
      gy = (this.height(x, y + d) - this.height(x, y - d)) / (2 * d),
      // a point between two levels lies on a wall, though its own rim may fall between two readings
      under = Math.min(a, b, c0, d0) * style.step,
      upon = Math.max(a, b, c0, d0) * style.step,
      about =
        upon - under > 1.5 * style.step && z > under + 0.3 * (upon - under) && z < upon - 1
          ? [
              this.height(x + 0.07, y),
              this.height(x - 0.07, y),
              this.height(x, y + 0.07),
              this.height(x, y - 0.07),
            ]
          : null,
      // rock over it on one side and a fall on the other: no tread of a step between
      sheer = !!about && Math.max(...about) - z > 2 && z - Math.min(...about) > 2,
      steep = sheer
        ? Math.max(
            Math.hypot(gx, gy),
            Math.hypot(about![0] - about![1], about![2] - about![3]) / 0.14,
            2.5 * TILE_SIDE_PX,
          )
        : Math.hypot(gx, gy),
      l = Math.hypot(steep, TILE_SIDE_PX),
      sun = (-gx * SUN[0] - gy * SUN[1] + TILE_SIDE_PX * SUN[2]) / l,
      // the way the whole wall looks, whatever its buttresses do: from the tiles alone
      rx = (b - a) * (1 - v) + (d0 - c0) * v,
      ry = (c0 - a) * (1 - u) + (d0 - b) * u,
      broadSide = (ry - rx) / Math.max(0.2, Math.hypot(rx, ry)),
      ownSide = (gy - gx) / Math.max(1, steep),
      // the level it stands on: in a cell of three levels the one between has a wall over it and an edge
      on = (n: number) => (n * style.step <= z + 0.5 ? n : 0),
      low = Math.max(Math.min(a, b, c0, d0), on(a), on(b), on(c0), on(d0)),
      most = Math.max(a, b, c0, d0),
      over = (n: number) => Math.max(n, low),
      ramp =
        ((over(a) * (1 - u) + over(b) * u) * (1 - v) + (over(c0) * (1 - u) + over(d0) * u) * v) *
        style.step,
      foot = ramp - z,
      bends = bendsOf(relief, map.w, map.h),
      worn = wornShare(relief, q, map.w, u, v, wx, wy),
      tall = bends.tall(q, u, v),
      sharp = Math.max(tall, (1 - worn) ** 2),
      // before the foot of the lowest wall it is ground, however steep a stone on it is
      far = insideOf(
        // (the whole of the wall over it, by its rim's level)
        Math.min(...[a, b, c0, d0].filter((n) => n > low), low + 1e3),
        a,
        b,
        c0,
        d0,
        u,
        v,
        wx,
        wy,
        worn,
        bends,
        q,
      ),
      ground =
        low < most &&
        !sheer &&
        far + FORM.layers[0] * (1 - sharp) <
          (-FORM.slope / 2 - 0.02 * (1 - worn)) * (1 - sharp) - 0.2 * FORM.slope * sharp,
      m = relief.mesa!,
      // between two lands a bank is earth more than rock, and never dark
      mixed = !(m[q] && m[q + 1] && m[q + map.w] && m[q + map.w + 1]),
      // the last of a flat top is no rock face, though the fall is measured across its edge
      flat = low > Math.min(a, b, c0, d0) && z - low * style.step < 0.6,
      wall =
        ground || flat
          ? 0
          : unit((steep / TILE_SIDE_PX - 0.7) / 0.6) *
            // (but a sheer face is rock there too: no grass is drawn out down it)
            (mixed ? 0.25 + 0.75 * unit((steep / TILE_SIDE_PX - 1.4) / 1.2) : 1) *
            // a low step worn down is a bank of earth, dark by its slope alone
            (1 - 0.85 * Math.min(1, 2 * worn) * (1 - tall));
    this.walls[p] = wall;
    let shade = flat ? LEVEL : levelLight(sun);
    // neither its debris nor its shade lies behind a wall that falls away from the eye
    const before = wall < 1 ? (this.field?.before(low, x, y) ?? 1) : 1;
    if (ground) {
      const lies = unit((foot - 0.8 - 0.7 * skirtFrom(wx, wy)) / 14) * before;
      this.pale(x, y, z, color, red * high * (1 - lies));
      for (let c = 0; c < 3; c++) color[c] += (DUST[c] - color[c]) * lies * 0.5;
      shade = LEVEL;
    } else if (wall < 1) {
      this.pale(x, y, z, color, red * high);
      shade *= 1 - 0.1 * unit(foot / 8) * before;
    }
    if (wall < 1) {
      // the floor under a wall rises a little: it is the floor still (`floor` tones what lies lower)
      if (z >= FLOOR_TOP) toned(color, 0, (1 - high) * red);
      toned(color, (ground || flat ? low * style.step : z) / style.step, high * red);
      shade *= this.beside(x, y, ground || flat ? low * style.step : z, color, red);
    }
    if (wall > 0) {
      const tone = surfaceNoise(wx * 1.4, wy * 1.4, 4141);
      this.strata(z, wx, wy, tone);
      const side = 0.55 * broadSide + 0.45 * ownSide,
        // bare rock beside the painted: a tone darker than its ground, and no black gap
        face = (sheer ? 0.66 : 0.88) - 0.24 * Math.max(0, side) - 0.06 * Math.min(0, side);
      // (a gap between the painted rock: a flank in the shade, in the same beds)
      for (let c = 0; c < 3; c++) bed[c] += (SIDE[c] - bed[c]) * (sheer ? 0.25 : 0.6);
      for (let c = 0; c < 3; c++) color[c] += (bed[c] - color[c]) * wall;
      shade += (face - shade) * wall;
    }
    // where the shades of two walls meet it is deep, never black
    if (mixed) shade = Math.max(shade, 0.84);
    else if (shade < 0.74) shade = 0.52 + 0.22 * Math.exp((shade - 0.74) / 0.22);
    const warm = warmth(shade);
    for (let c = 0; c < 3; c++)
      color[c] *= warm > 0 ? 1 + (LIT[c] - 1) * warm : 1 - (SHADED[c] - 1) * warm;
    return shade;
  }

  /**
   * What the rims about ground (x, y) of height `z` do to it: gives the shade of the walls that fall away
   * from the eye over the ground behind them, wide and soft along their outline, and lights the worn edge
   * of its own top in `color`.
   */
  private beside(x: number, y: number, z: number, color: number[], red: number) {
    const { field } = this;
    if (!field || !field.most) return 1;
    const own = Math.round(z / this.relief.style.step);
    // where ground and wall meet, a narrow dark
    // but in the one shadow the wall throws
    const thrown = this.cast(x, y, z);
    let shade = (1 - 0.4 * (1 - thrown) * this.meets(own, x, y)) * (1 - 0.4 * thrown);
    for (let n = own + 1; n <= field.most; n++) {
      const d = -field.at(n, x, y);
      if (d <= -0.2 || d > 2.1) continue;
      // before a wall that looks at the eye its debris slopes out into the plain, here far, there not at all
      const front = unit((field.face - 0.05) / 0.4) * red * field.strong;
      if (front > 0) {
        const wx = x + this.map.originX,
          wy = y + this.map.originY,
          runs = surfaceNoise(wx * 0.8 + 3, wy * 0.8, 4189),
          lies = (1 - unit((d - 0.04) / (0.16 + 1.1 * unit((runs - 0.3) / 0.5)))) * front;
        if (lies > 0) {
          for (let c = 0; c < 3; c++) color[c] += (SCREE[c] - color[c]) * 0.6 * lies;
          chips(wx, wy, color, lies);
        }
      }
    }
    if (own > 0) this.growth(own, x, y, color, red);
    if (own > 0) {
      const d = field.at(own, x, y);
      if (d > -0.3 && d < 1) {
        const away = unit((0.22 - field.face) / 0.4) * field.strong,
          wx = x + this.map.originX,
          wy = y + this.map.originY,
          patchy = surfaceNoise(wx * 1.3, wy * 1.3, 4187),
          worn = (1 - unit(d / (0.25 + 0.6 * patchy))) * (0.25 + 0.75 * unit((patchy - 0.3) / 0.3)),
          // bedrock comes through: here it breaks off against the sand, there it runs out under it
          past = bareTo(wx, wy) - d,
          runs = surfaceNoise(wx * 1.9 + 3, wy * 1.9, 4199),
          strewn =
            unit((0.95 - d) / 0.5) *
            unit((surfaceNoise(wx * 0.9, wy * 0.9 + 5, 4217) - 0.5) / 0.14),
          bare =
            unit(past / (0.03 + 0.3 * unit((runs - 0.42) / 0.2))) *
            (0.35 + 0.65 * away) *
            field.strong,
          grain =
            surfaceNoise(wx * 5, wy * 9, 4201) + 0.6 * surfaceNoise(wx * 17, wy * 17, 4203) - 0.8;
        for (let c = 0; c < 3; c++) {
          color[c] += (LIP[c] - color[c]) * 0.36 * worn * red * field.strong;
          color[c] += (LIP[c] * (1 + 0.16 * grain) - color[c]) * 0.55 * bare * red;
        }
        if (strewn > 0) chips(wx, wy, color, 0.28 * strewn * red * field.strong);
        // where it breaks off its side lies in a thin shade
        if (past < 0 && past > -0.05 && runs < 0.44) shade *= 1 - 0.1 * away * (1 + past / 0.05);
      }
    }
    return 1 + (shade - 1) * red;
  }

  /**
   * What lives on a top or a step: dry grass in loose groups along its rim and at the foot of the next
   * wall, and a soft paler tone out toward the edge. Its middle stays open.
   */
  private growth(own: number, x: number, y: number, color: number[], red: number) {
    const field = this.field!,
      rim = field.at(own, x, y),
      wx = x + this.map.originX,
      wy = y + this.map.originY;
    let near = rim > 0.08 ? 1 - unit((rim - 0.3) / 0.6) : 0;
    const edge = 1 - unit((rim - 0.2) / 1.5);
    if (edge > 0)
      for (let c = 0; c < 3; c++) color[c] *= 1 + RIMWARD[c] * edge * red * field.strong;
    for (let n = own + 1; n <= field.most; n++) {
      const d = -field.at(n, x, y);
      if (d > 0.12 && d < 1.2 && field.face > -0.1)
        near = Math.max(near, 1 - unit((d - 0.4) / 0.7));
    }
    if (near <= 0) return;
    const group = unit((surfaceNoise(wx * 0.62 + 21, wy * 0.62, 4241) - 0.5) / 0.13);
    if (group > 0) grass(wx, wy, color, 0.75 * near * group * red);
  }

  /** How close ground (x, y) of level `own` lies to the foot of a wall over it, 1 at the foot. */
  private meets(own: number, x: number, y: number) {
    const { field } = this;
    let most = 0;
    for (let n = own + 1; n <= field!.most; n++) {
      const d = -field!.at(n, x, y);
      if (d <= -0.2 || d > 1.5) continue;
      // behind a wall that falls away from the eye the first of the ground is hidden: it begins past that
      const hidden = Math.min(0.9, 0.27 * (n - own)) * unit((-0.1 - field!.face) / 0.45);
      most = Math.max(
        most,
        field!.strong * (1 - unit((d - hidden - 0.02) / (0.2 + 0.16 * hidden))),
      );
    }
    return most;
  }

  /**
   * How much of the walls' shadow lies on the ground (x, y) of height `z`. It falls to the right and a
   * little down the picture, as long as the wall is high, and keeps the wall's own notches.
   */
  cast(x: number, y: number, z: number) {
    const side = this.shadeSide,
      a = (x - this.hx) * SHADE,
      b = (y - this.hy) * SHADE,
      i = Math.floor(a),
      j = Math.floor(b);
    if (i < 0 || j < 0 || i + 1 >= side || j + 1 >= side) return 0;
    const u = a - i,
      v = b - j,
      o = (this.cover(i, j) * (1 - u) + this.cover(i + 1, j) * u) * (1 - v),
      over = o + (this.cover(i, j + 1) * (1 - u) + this.cover(i + 1, j + 1) * u) * v - z;
    return unit((over - 1) / 4.5);
  }
  /** How high the shadow of what stands toward the sun reaches over point (i, j) of the shade's grid. */
  private cover(i: number, j: number) {
    const k = j * this.shadeSide + i;
    if (this.shades[k] >= 0) return this.shades[k];
    const x = this.hx + i / SHADE,
      y = this.hy + j / SHADE;
    let most = 0;
    // nothing further off can reach higher than the highest rock about does there
    for (let t = 0.06; this.ceiling - t * FALL > most && t < LONGEST; t += 0.08)
      most = Math.max(most, this.height(x - SHADOW[0] * t, y - SHADOW[1] * t) - t * FALL);
    return (this.shades[k] = most);
  }

  /** The colour of the rock at height `z` in a buttress of tone `tone`, in `bed`. */
  private strata(z: number, wx: number, wy: number, tone: number) {
    const fine = surfaceNoise(wx * 23, wy * 23, 4101) - 0.5,
      along = surfaceNoise(wx * 1.5, wy * 1.5, 4103),
      // every buttress has moved a little against the next
      at = z + (tone - 0.5) * 4.4 + (along - 0.5) * 2 + fine * 0.8,
      h = at - Math.floor(at / ROUND) * ROUND;
    let k = 1;
    while (k < BODY.length - 1 && BODY[k][0] < h) k++;
    const [from, low] = BODY[k - 1],
      [to, up] = BODY[k],
      f = unit((h - from) / (to - from)),
      m = 1 + (tone - 0.5) * 0.18 + fine * 0.12;
    for (let c = 0; c < 3; c++) bed[c] = (low[c] + (up[c] - low[c]) * f) * m;
    for (let n = 0; n < PALE.length; n++) {
      const [middle, half, colour] = PALE[n],
        own = (tone * (7.31 + n * 3.7)) % 1;
      if (own < 0.2) continue;
      // thick in one place, pinched out in another
      const thick = half * (0.55 + 0.75 * own) * (0.35 + 1.35 * along + fine * 0.25),
        inside = unit((thick - Math.abs(h - middle)) / 0.9 + 0.5);
      if (inside > 0)
        for (let c = 0; c < 3; c++)
          bed[c] += (colour[c] * (1 + fine * 0.14) - bed[c]) * inside * (0.6 + 0.4 * own);
    }
    for (const joint of JOINTS)
      if (Math.abs(h - joint) < 0.8) {
        const there = 0.3 * unit((surfaceNoise(wx * 2.6, wy * 2.6, joint) - 0.45) / 0.15);
        for (let c = 0; c < 3; c++) bed[c] *= 1 - there;
      }
  }

  /**
   * The flat top of a form, as much as `share` says: pale stone, sand blown thin over it in soft
   * patches, and a net of cracks here and there.
   */
  private pale(x: number, y: number, z: number, color: number[], share: number) {
    if (share <= 0) return;
    const { map, relief } = this,
      { w, h } = map,
      wx = x + map.originX,
      wy = y + map.originY,
      // the sand's own light and dark show by half; a stone and its shade keep theirs
      l = (0.3 * color[0] + 0.59 * color[1] + 0.11 * color[2]) / SAND_LUMA - 1,
      keep = unit((Math.abs(l) - 0.44) / 0.1),
      // (kept small: a patch of bright sand must not pass for a higher level)
      lit = 1 + Math.max(-0.1, Math.min(0.1, l + 0.03)) * 0.35,
      // how far in from the rim, and how near the foot of the next wall, from the land some tiles round
      bends = bendsOf(relief, w, h),
      level = Math.max(1, Math.round(z / relief.style.step)),
      i = Math.max(0, Math.min(w - 2, Math.floor(x))),
      j = Math.max(0, Math.min(h - 2, Math.floor(y))),
      k = j * w + i,
      u = x - i,
      v = y - j,
      at = (p: Float32Array) =>
        (p[k] * (1 - u) + p[k + 1] * u) * (1 - v) + (p[k + w] * (1 - u) + p[k + w + 1] * u) * v,
      slow = this.slowly(0, wx, wy) - 0.44,
      deep = at(bends.of(level)) + slow * 0.16,
      // the wind sweeps the rim bare to a slab with a broken edge, and lays its sand against the wall behind
      // plate by plate: one is swept bare or it is not, half of them by the rim and few in the middle
      near = plateAt(
        wx + 0.16 * (surfaceNoise(wx * 4.1, wy * 4.1, 4177) - 0.5),
        wy + 0.16 * (surfaceNoise(wx * 4.1 + 9, wy * 4.1, 4179) - 0.5),
      ),
      swept = (px: number, py: number, id: number) =>
        hash2(id, 1, 4153) <
        0.6 -
          0.54 *
            unit((landAt(bends.of(level), w, h, px - map.originX, py - map.originY) - 0.52) / 0.36),
      here = swept(near.x, near.y, near.id),
      there = swept(near.nextX, near.nextY, near.next),
      // to the sun it runs out under the sand, on the other side it breaks off
      toRight =
        ((near.x - near.nextX - near.y + near.nextY) * (here ? -1 : 1)) /
        (Math.abs(near.x - near.nextX) + Math.abs(near.y - near.nextY) || 1),
      half = 0.5 + 0.5 * Math.min(1, near.edge / (toRight > 0.1 ? 0.018 : 0.13)),
      bare =
        (here ? (there ? 1 : half) : there ? 1 - half : 0) * (0.6 + 0.4 * hash2(near.id, 4, 4181)),
      blown =
        unit((at(bends.of(level + 1)) + slow * 0.2 - 0.06) / 0.2) *
        (0.3 + 0.7 * bends.tall(k, u, v)),
      hollow = hollowOf(slow) * (1 - bare) * (1 - blown);
    for (let c = 0; c < 3; c++)
      color[c] +=
        ((TOP[c] +
          (PLATE[c] - TOP[c]) * (0.8 * bare * (1 - blown) + 0.1) +
          (BLOWN[c] - TOP[c]) * (1.15 * blown + 0.5 * hollow)) *
          lit -
          color[c]) *
        0.9 *
        share *
        (1 - keep * (1 - 0.6 * bare));
    const [dim, clear] = this.strokes(wx, wy);
    for (let c = 0; c < 3; c++)
      color[c] *= 1 + 0.7 * share * (1 - bare) * (FLOOR_HIGH[c] * clear - FLOOR_LOW[c] * dim);
    // where it breaks off it drops by a finger: a lit brink, and its shade on the sand
    if (here !== there && near.edge < 0.06 && blown < 0.9) {
      const runs =
          share *
          (1 - blown) *
          unit((toRight - 0.05) / 0.5) *
          (0.3 + 0.7 * hash2(near.id + near.next, 2, 4155)),
        crest = here ? 1 - unit((near.edge - 0.012) / 0.014) : 0,
        shadow = here ? 0 : 1 - unit((near.edge - 0.01) / 0.036);
      for (let c = 0; c < 3; c++) {
        color[c] *= 1 - 0.26 * shadow * runs;
        color[c] += (LIP[c] - color[c]) * 0.3 * crest * runs;
      }
    } else if (here && there && near.edge < 0.02 && hash2(near.id + near.next, 3, 4157) < 0.3) {
      // a joint between two of them shows here and there
      const k = 0.14 * (1 - unit((near.edge - 0.004) / 0.014)) * share * (1 - blown);
      for (let c = 0; c < 3; c++) color[c] *= 1 - k;
    }
    this.sill(wx, wy, color, 0.8 * share * (1 - blown) * unit((deep - 0.6) / 0.1));
    // what fell from the wall behind lies strewn before its skirt
    if (blown > 0.2) {
      gravel(
        wx + 5,
        wy,
        color,
        0.9 *
          share *
          unit((blown - 0.2) / 0.5) *
          unit((surfaceNoise(wx * 0.8, wy * 0.8, 4183) - 0.42) / 0.14),
      );
    }
    if (hollow > 0.25) chips(wx, wy, color, 0.3 * share * unit((hollow - 0.25) / 0.5));
  }
  /**
   * The broad strokes flat ground is painted in, long across the picture and crisp at their edges: how
   * much of a darker one lies at world point (wx, wy), and of a lighter.
   */
  private strokes(wx: number, wy: number) {
    const X = wx - wy,
      Y = wx + wy,
      slow = this.slowly(0, wx, wy) - 0.44,
      a = surfaceNoise(X * 0.9 + Y * 0.16, Y * 1.7 - X * 0.2, 4117) - 0.5,
      b = surfaceNoise(X * 2.1 - Y * 0.1, Y * 4.6, 4119) - 0.5,
      n = slow * 1.7 + a * 0.5 + b * 0.16;
    pair[0] = unit((n - 0.1) / 0.035) * 0.75 + unit((n - 0.27) / 0.035) * 0.25;
    pair[1] = unit((-n - 0.13) / 0.035);
    return pair;
  }

  /** A fan of gravel that a cloudburst has washed out over the plain: narrow where it begins, with rills. */
  private fan(wx: number, wy: number, color: number[], share: number) {
    const i = Math.floor(wx / FANS),
      j = Math.floor(wy / FANS);
    if (hash2(i, j, 4163) > 0.6) return;
    const x = wx - (i + 0.35 + 0.3 * hash2(i, j, 4165)) * FANS,
      y = wy - (j + 0.35 + 0.3 * hash2(i, j, 4167)) * FANS,
      turn = hash2(i, j, 4169) * Math.PI * 2,
      along = x * Math.cos(turn) + y * Math.sin(turn),
      long = 3 + 1.6 * hash2(i, j, 4171);
    if (along < 0 || along > long * 1.15) return;
    const across = y * Math.cos(turn) - x * Math.sin(turn),
      t = along / long,
      ragged = surfaceNoise(wx * 2.1, wy * 2.1, 4173) - 0.5,
      half = 0.1 + 1.25 * t ** 1.3,
      off = Math.abs(across) / half + ragged * 0.7,
      // its edge breaks up into tongues, and it is lost at either end
      tongue = surfaceNoise((across / half) * 1.4 + 3, along * 1.3, 4207) - 0.5,
      lies =
        unit((1 - off + tongue * 0.9) / 0.7) *
        unit((1 - t + ragged * 0.5 + tongue * 0.4) / 0.35) *
        unit((t - 0.06 + ragged * 0.1) / 0.3) *
        share;
    if (lies <= 0) return;
    // the rills spread with it: pale sand between bars of stones
    const rill = surfaceNoise((across / half) * 3.2 + 7, along * 0.7, 4175),
      sand = unit((rill - 0.46) / 0.12);
    for (let c = 0; c < 3; c++)
      color[c] += (FAN[c] * (0.93 + 0.12 * sand) - color[c]) * 0.55 * lies;
    if (sand < 0.6) {
      gravel(wx, wy, color, 2.6 * lies);
      gravel(wx * 1.7 + 3, wy * 1.7, color, 2 * lies);
    }
  }

  /** The cracks of the open floor at map point (x, y), more in a hollow (`form` below 0). */
  floor(x: number, y: number, color: number[], share: number, form: number) {
    const { mesa } = this.relief,
      i = Math.round(y) * this.map.w + Math.round(x);
    if (!mesa || !mesa[i] || share <= 0) return;
    const wx = x + this.map.originX,
      wy = y + this.map.originY,
      a = share * redShare(this.relief, this.map.w, this.map.h, x, y),
      [low, high] = this.strokes(wx, wy);
    toned(color, 0, a);
    for (let c = 0; c < 3; c++)
      color[c] *= 1 + 0.75 * a * (FLOOR_HIGH[c] * high - FLOOR_LOW[c] * low);
    gravel(wx, wy, color, a * unit((surfaceNoise(wx * 0.37, wy * 0.37, 4197) - 0.5) / 0.12));
    // broad stretches of pale earth, and dry grass where the ground is damp: by the water and in hollows
    const earth = this.slowly(3, wx, wy);
    const pale = unit((earth + 0.05 * (high - low) - 0.5) / 0.09) * a;
    for (let c = 0; c < 3; c++) color[c] += (EARTH[c] - color[c]) * 0.34 * pale;
    const grown =
      (0.9 * this.damp(x, y) + 0.5 * unit((-form - 0.3) / 0.5)) *
      unit((0.56 - earth) / 0.12) *
      // in drifts that thin out, with bare bank between them
      unit((this.slowly(1, wx, wy) - 0.42) / 0.2);
    if (grown > 0.05) grass(wx, wy, color, grown * a);
    // the cracks keep to hard pans: a skin of clay in the hollows, a little paler and smooth
    const pan =
      unit((this.slowly(1, wx, wy) - 0.77 - 0.2 * Math.max(-0.5, form) + 0.05 * low) / 0.09) *
      a *
      (1 - 0.6 * high);
    if (pan > 0) {
      for (let c = 0; c < 3; c++) color[c] += (PAN[c] - color[c]) * 0.5 * pan;
      this.crackle(wx, wy, color, pan, 0.66);
    }
    this.fan(wx, wy, color, a);
    this.sill(wx, wy, color, a);
  }
  /** Here and there open ground steps down by a hand's breadth of rock. */
  private sill(wx: number, wy: number, color: number[], a: number) {
    if (a <= 0) return;
    const n = this.slowly(2, wx, wy) - 0.52;
    if (n > -0.03 && n < 0.012) {
      let runs = unit((surfaceNoise(wx * 0.33 - 5, wy * 0.33, 4135) - 0.5) / 0.08) * a;
      if (runs <= 0) return;
      const falls = this.slowly(2, wx + 0.12, wy + 0.12) - 0.52 - n,
        // px down the picture from the edge, by how fast the ground falls that way
        down = -n / Math.max(0.0016, Math.abs(falls) / 7.7);
      // only where it falls toward the eye
      runs *= unit((-falls - 0.012) / 0.014);
      if (runs > 0) {
        const face = down > 0 ? 1 - unit((down - 2.6 * runs) / 0.9) : 0,
          top = down <= 0 ? 1 - unit((-down - 0.8) / 0.8) : 0,
          shade = down > 0 ? 1 - unit((down - 3) / 5) : 0;
        for (let c = 0; c < 3; c++) {
          color[c] *= 1 - 0.16 * shade * runs;
          color[c] += (FACE[c] - color[c]) * 0.8 * face * runs;
          color[c] += (LIP[c] - color[c]) * 0.6 * top * runs;
        }
      }
    }
  }

  /** A net of thin dark cracks in one skin, where a slow noise lies above `from`, fading out round it. */
  private crackle(wx: number, wy: number, color: number[], share: number, from: number) {
    if (share <= 0) return;
    const n = this.slowly(1, wx, wy),
      much = unit((n - from) / 0.2) * share;
    if (much <= 0) return;
    // the sides of dried plates, each line a hair that broadens and thins on its way and is lost at the rim
    const near = plateAt(
        wx * 0.85 + 0.1 * (surfaceNoise(wx * 3.7, wy * 3.7, 4159) - 0.5) + 31,
        wy * 0.85 + 0.1 * (surfaceNoise(wx * 3.7, wy * 3.7 + 7, 4161) - 0.5),
      ),
      e = near.edge,
      broad = 0.014 * unit((surfaceNoise(wx * 0.9, wy * 0.9 + 4, 4163) - 0.36) / 0.2),
      // the edge of a plate that looks to the sun is lit, the one across the gap lies in its own shade
      sunny = near.x - near.nextX + 0.4 * (near.y - near.nextY) > 0 ? 1 : 0,
      there = much * unit(broad / 0.006),
      k =
        1 -
        0.3 * (1 - unit((e - broad * (0.3 + 0.5 * (1 - sunny))) / (broad + 0.005))) * there +
        0.13 * sunny * there * unit((e - broad) / 0.008) * (1 - unit((e - broad - 0.012) / 0.03));
    for (let c = 0; c < 3; c++) color[c] *= k;
  }
  /** How near water map point (x, y) lies, 1 on its bank to 0 three tiles off. */
  private damp(x: number, y: number) {
    const { w, h, terrain } = this.map,
      i = Math.floor(x),
      j = Math.floor(y),
      u = x - i,
      v = y - j,
      at = (p: number, q: number) => {
        if (p < 0 || q < 0 || p >= w || q >= h) return 0;
        const k = q * w + p,
          known = this.damps.get(k);
        if (known !== undefined) return known;
        let near = 0;
        for (let b = -2; b <= 2; b++)
          for (let a = -2; a <= 2; a++)
            if (
              p + a >= 0 &&
              q + b >= 0 &&
              p + a < w &&
              q + b < h &&
              terrain[k + b * w + a] === Terrain.Water
            )
              near = Math.max(near, 1 - Math.hypot(a, b) / 3);
        this.damps.set(k, near);
        return near;
      };
    return (
      (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) +
      (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v
    );
  }
  private readonly damps = new Map<number, number>();

  /** How much of a rock face the last point painted at pixel `p` is. */
  faceAt(p: number) {
    return this.walls[p];
  }
  /** Whether all the ground between the four tiles round map point (x, y) is level. */
  private level(x: number, y: number) {
    const { tiles, rails, lift } = this.relief,
      w = this.map.w,
      k = Math.floor(y) * w + Math.floor(x),
      t = tiles!;
    if (rails?.size || lift) return false;
    return t[k] === t[k + 1] && t[k] === t[k + w] && t[k] === t[k + w + 1];
  }
  /** Draws the rims and the outline of the rock over the chunk's finished pixels. */
  outline(
    pixels: Uint8ClampedArray,
    width: number,
    height: number,
    scale: number,
    /** whether something painted stands before pixel `p` */
    covered: (p: number) => boolean,
  ) {
    if (!this.any) return;
    const rims: number[] = [];
    const { depth, walls } = this,
      lay = (p: number, tone: RGB, a: number) => {
        for (let c = 0; c < 3; c++) pixels[p * 4 + c] += (tone[c] - pixels[p * 4 + c]) * a;
      },
      thick = scale > 1 ? 2 : 1;
    for (let y = thick; y < height; y++)
      for (let x = 1; x < width - 1; x++) {
        const p = y * width + x,
          here = depth[p];
        if (!here || covered(p)) continue;
        // something far behind shows just above this pixel, or beside it
        let edge = 0;
        let far = true;
        const jump = (at: number, a: number) => {
          const over = depth[at];
          // the line is as strong as the fall behind it is deep
          // a face behind a face of the same wall is parted by light alone
          if (over && here - over > (walls[at] > 0.5 ? 0.9 : 0.28) && far)
            edge = Math.max(edge, a * Math.min(1, 0.4 + 0.4 * (here - over)));
        };
        // where the eye just grazes a slope single points jump: they are no edge
        const beyond = y > 2 ? depth[p - 3 * width] : 0;
        far = !beyond || here - beyond > 0.28;
        for (let n = 1; n <= thick; n++) jump(p - n * width, n === 1 ? 0.85 : 0.5);
        for (const n of [-1, 1]) {
          const next = x > 2 && x < width - 3 ? depth[p + 3 * n] : 0;
          far = !next || here - next > 0.28;
          jump(p + n, 0.7);
        }
        if (edge) {
          lay(p, INK, edge * (scale > 1 ? 1 : 0.75) * 0.1);
          rims.push(p);
        }
        // the thin line where a top breaks off into its wall
        else if (
          y + 2 < height &&
          walls[p] < 0.5 &&
          walls[p - width] < 0.5 &&
          walls[p + width] >= 0.5
        )
          if (walls[p + 2 * width] >= 0.5) lay(p, INK, 0.3);
      }
    // the line and what it parts run into each other by half a pixel, or they show as teeth
    const mixed = new Float32Array(rims.length * 9);
    for (let pass = 0; pass < 2; pass++)
      for (let n = 0; n < rims.length * 3; n++) {
        const k = (rims[Math.floor(n / 3)] + ((n % 3) - 1) * width) * 4;
        if (k < width * 4 || k + width * 4 >= pixels.length || !pixels[k + 3]) continue;
        for (let c = 0; c < 3; c++) {
          if (pass) {
            pixels[k + c] = mixed[n * 3 + c];
            continue;
          }
          let sum = 0,
            of = 0;
          for (let q = 0; q < 4; q++) {
            const at = k + (q < 2 ? (q ? 4 : -4) : q > 2 ? width * 4 : -width * 4);
            if (!pixels[at + 3]) continue;
            sum += pixels[at + c];
            of++;
          }
          mixed[n * 3 + c] = of ? (pixels[k + c] + sum / of) / 2 : pixels[k + c];
        }
      }
  }
}
const bed = [0, 0, 0],
  pair: [number, number] = [0, 0];
