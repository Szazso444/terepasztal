/**
 * The colour and the light of the red country's rock (its form is mesaCliff.ts): level bands of
 * rust, orange, cream and brown that keep one height all round a form, clefts, the skirt of
 * fallen stone, the pale flat tops, and the drawn edge of every rim. The painter asks for it on
 * raised ground of the mesa only; no other land's rock is touched.
 */
import { surfaceNoise } from './terrainMaterials';
import {
  ASIDE,
  CLIFF,
  FORM,
  MESA_LOOK,
  cliffSheet,
  crackAt,
  insideOf,
  skirtFrom,
} from './mesaCliff';
import {
  reliefHeight,
  TILE_SIDE_PX,
  bendsOf,
  wornShare,
  type TerrainRelief,
} from './terrainRelief';
import type { LandscapeMap } from './landscapeModel';

type RGB = readonly [number, number, number];
const SIDE: RGB = [172, 92, 62],
  /** a hard pan's clay, and the face of a low ledge of the plain */
  PAN: RGB = [214, 146, 104],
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
  INK: RGB = [74, 32, 26];
/** What the strokes of the open floor add to its colour and take from it. */
const FLOOR_HIGH: RGB = [0.06, 0.08, 0.08],
  FLOOR_LOW: RGB = [0.07, 0.1, 0.11];
/** Tiles toward the camera at which something is looked for that stands before a point, and how far its shade reaches. */
const STEP = 0.068,
  STEPS = Array.from({ length: 17 }, (_, n) => 0.08 + n * STEP),
  SHADE_PX = 15;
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
const FINE = [40, 28] as const;
/** World px between two points of the surface from which it is a wall and no slope. */
const LEAP = 5;
/** Points along the side of a block that a line of sight passes in one leap. */
const BLOCK = 4;
/** Points a tile of the slow noises. */
const COARSE = 8;

export class MesaRock {
  /** whether the chunk has steps of the mesa: then its ground is read from `z` */
  steps = false;
  /**
   * The surface over the chunk and what may stand before it, `this.fine` points a tile, worked out where
   * it is first asked for (below 0: not yet): a cliff is searched many times over for each pixel.
   */
  private heights = new Float32Array(0);
  /**
   * Slow noises over the chunk, `COARSE` points a tile, worked out where first asked for: how much
   * sand lies on a top, where the floor is cracked, and how the plain steps down.
   */
  private readonly slow = [new Float32Array(0), new Float32Array(0), new Float32Array(0)];
  private side = 0;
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
    for (let n = 0; n < 2; n++) {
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
    this.ceiling = Math.min(this.relief.top, (top + 1) * this.relief.style.step);
    const reach = Math.ceil(this.ceiling / 32);
    this.cols = (w + reach + 4) * this.fine;
    this.rows = (h + reach + 4) * this.fine;
    if (this.heights.length < this.cols * this.rows) {
      this.heights = new Float32Array(this.cols * this.rows);
    }
    this.heights.fill(-1, 0, this.cols * this.rows);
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
      n > 1
        ? surfaceNoise(x * 0.17 + 3.3, y * 0.17 - 8.1, 4131) * 0.86 +
          surfaceNoise(x * 1.1, y * 1.1, 4133) * 0.14
        : n
          ? surfaceNoise(x * 0.45, y * 0.45, 4121)
          : surfaceNoise(x * 0.55 + 5.1, y * 0.55 - 2.7, 4111) * 0.6 +
            surfaceNoise(x * 1.7, y * 1.7, 4113) * 0.28);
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
    // a wall is a leap between two points: where it lies is read exactly, as its rim is drawn there
    if (Math.max(A, B, C, D) - Math.min(A, B, C, D) > LEAP)
      return reliefHeight(this.map, this.relief, x, y);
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
      const shade = LEVEL * this.behind(x, y, z);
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
      steep = Math.hypot(gx, gy),
      l = Math.hypot(steep, TILE_SIDE_PX),
      sun = (-gx * SUN[0] - gy * SUN[1] + TILE_SIDE_PX * SUN[2]) / l,
      // the way the whole wall looks, whatever its buttresses do: from the tiles alone
      rx = (b - a) * (1 - v) + (d0 - c0) * v,
      ry = (c0 - a) * (1 - u) + (d0 - b) * u,
      broadSide = (ry - rx) / Math.max(0.2, Math.hypot(rx, ry)),
      ownSide = (gy - gx) / Math.max(1, steep),
      ramp = ((a * (1 - u) + b * u) * (1 - v) + (c0 * (1 - u) + d0 * u) * v) * style.step,
      foot = ramp - z,
      low = Math.min(a, b, c0, d0),
      bends = bendsOf(relief, map.w, map.h),
      worn = wornShare(relief, q, map.w, u, v, wx, wy),
      tall = bends.tall(q, u, v),
      sharp = Math.max(tall, (1 - worn) ** 2),
      // before the foot of the lowest wall it is ground, however steep a stone on it is
      ground =
        insideOf(low + 1, a, b, c0, d0, u, v, wx, wy, worn, bends, q) +
          FORM.layers[0] * (1 - sharp) <
        (-FORM.slope / 2 - 0.02 * (1 - worn)) * (1 - sharp) - 0.2 * FORM.slope * sharp,
      m = relief.mesa!,
      // between two lands a bank is earth more than rock, and never dark
      mixed = !(m[q] && m[q + 1] && m[q + map.w] && m[q + map.w + 1]),
      wall = ground
        ? 0
        : unit((steep / TILE_SIDE_PX - 0.7) / 0.6) *
          (mixed ? 0.25 : 1) *
          // a low step worn down is a bank of earth, dark by its slope alone
          (1 - 0.85 * Math.min(1, 2 * worn) * (1 - tall));
    this.walls[p] = wall;
    let shade = levelLight(sun);
    if (ground) {
      const lies = unit((foot - 0.8 - 0.7 * skirtFrom(wx, wy)) / 8);
      this.pale(x, y, z, color, red * high * (1 - lies));
      for (let c = 0; c < 3; c++) color[c] += (DUST[c] - color[c]) * lies * 0.5;
      shade = 1;
      const near = unit((foot - 0.5) / 14);
      // the wall's own shade on its foot, deeper where the wall looks away from the sun
      shade *= 1 - near * (0.3 + 0.16 * Math.max(0, broadSide));
    } else if (wall < 1) {
      this.pale(x, y, z, color, red * high);
      // a soft lighter lip, worn round: widest where the sun meets it
      const level = Math.max(1, Math.round(z / style.step)),
        far =
          insideOf(level, a, b, c0, d0, u, v, wx, wy, worn, bends, q) +
          FORM.layers[5] * (1 - sharp),
        lip = 1 - unit((far - 0.02) / 0.17);
      for (let c = 0; c < 3; c++)
        color[c] += (LIP[c] - color[c]) * 0.55 * lip * high * (1 - 0.6 * worn);
      shade *= 1 - 0.1 * unit(foot / 8);
    }
    if (wall > 0) {
      const second = z > 3 * style.step,
        sx = second ? wx + ASIDE : wx,
        sy = second ? wy - ASIDE : wy,
        // the lobed walls have no clefts but the painted ones
        cleft = MESA_LOOK === 'A' ? 0 : cliffSheet(sx, sy, CLIFF.Cleft),
        tone = cliffSheet(sx, sy, CLIFF.Tone);
      this.strata(z, wx, wy, tone);
      // a crack runs down a face here and there
      const split =
        crackAt(wx * 0.9 + 3.1, wy * 0.9 + 6.7) *
        unit((surfaceNoise(wx * 1.7, wy * 1.7, 4125) - 0.44) / 0.12);
      const side = 0.55 * broadSide + 0.45 * ownSide,
        up = unit((z - low * style.step) / 24);
      let face = 0.84 - 0.28 * side;
      // the bare side of a tall wall is no brighter than the painted ones beside it
      face = Math.min(face, 1.12 - 0.26 * tall);
      face *= 0.8 + 0.26 * up;
      face *= (1 - 0.7 * cleft * Math.min(1, 0.4 + 0.6 * cleft)) * (1 - 0.28 * split);
      // behind the painted buttresses it is the dark of a cleft
      face *=
        1 -
        0.38 *
          tall *
          unit((ry + rx < 0 ? -(rx + ry) / Math.max(0.2, Math.hypot(rx, ry)) : 0) / 0.6);
      // bare rock beside the painted: a tone darker than its ground, and no black gap
      if (MESA_LOOK === 'A') {
        face = 0.9 - 0.1 * side;
        for (let c = 0; c < 3; c++) bed[c] += (SIDE[c] - bed[c]) * 0.6;
      }
      for (let c = 0; c < 3; c++) color[c] += (bed[c] - color[c]) * wall;
      shade += (face - shade) * wall;
    }
    shade *= this.behind(x, y, z);
    if (mixed) shade = Math.max(shade, 0.84);
    const warm = warmth(shade);
    for (let c = 0; c < 3; c++)
      color[c] *= warm > 0 ? 1 + (LIT[c] - 1) * warm : 1 - (SHADED[c] - 1) * warm;
    return shade;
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
   * The soft shade on ground that a higher rim hides the foot of: that nearer the camera something
   * stands up just below this point on the picture. 1 where nothing does.
   */
  private behind(x: number, y: number, z: number) {
    const { w, h } = this.map,
      t = this.relief.tiles!,
      own = z / this.relief.style.step + 0.5,
      i = Math.round(x),
      j = Math.round(y);
    if (i < 0 || j < 0 || i + 1 >= w || j + 1 >= h) return 1;
    const q = j * w + i;
    // a tall rim throws a shadow of its own (land/mesaWalls.ts)
    if (bendsOf(this.relief, w, h).tall(q, 0.5, 0.5) > 0.5) return 1;
    if (t[q] <= own && t[q + 1] <= own && t[q + w] <= own && t[q + w + 1] <= own) return 1;
    const over = (a: number) => {
      const up = this.height(x + a, y + a) - z;
      return up < 6 ? 0 : (up - 32 * a + SHADE_PX) / SHADE_PX / 1.15;
    };
    let most = 0,
      at = 0;
    for (const a of STEPS) {
      const n = over(a);
      if (n > most) {
        most = n;
        at = a;
      }
    }
    if (!most) return 1;
    // the edge itself lies between two steps: closer and closer to it, or the shade shows them
    for (let d = STEP / 2; d > 0.004; d /= 2)
      for (const a of [at - d, at + d]) {
        const n = over(a);
        if (n > most) {
          most = n;
          at = a;
        }
      }
    return 1 - 0.32 * unit(most);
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
      lit = 1 + Math.max(-0.3, Math.min(0.18, l)) * 0.55,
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
      // the wind sweeps the rim bare and lays its sand against the wall behind
      bare = 1 - unit((deep - 0.62) / 0.16),
      // little of it at a low step
      blown =
        unit((at(bends.of(level + 1)) + slow * 0.2 - 0.1) / 0.14) *
        (0.3 + 0.7 * bends.tall(k, u, v)),
      streak = unit((slow * 1.7 - 0.02) / 0.3) * (1 - bare);
    for (let c = 0; c < 3; c++)
      color[c] +=
        ((TOP[c] +
          (PLATE[c] - TOP[c]) * (0.85 * bare * (1 - blown) + 0.12) +
          (BLOWN[c] - TOP[c]) * (0.8 * blown + 0.4 * streak * (1 - blown))) *
          lit -
          color[c]) *
        0.9 *
        share *
        (1 - keep * (1 - 0.6 * bare));
    if (blown > 0.6) return;
    // long cracks in the bare rock run along the rim, one behind the other, and give out
    const bent = deep + (surfaceNoise(wx * 1.3, wy * 1.3, 4137) - 0.5) * 0.14;
    if (bent < 0.56 || bent > 0.84) return;
    const p = bends.of(level),
      gx = (p[k + 1] - p[k]) * (1 - v) + (p[k + w + 1] - p[k + w]) * v,
      gy = (p[k + w] - p[k]) * (1 - u) + (p[k + w + 1] - p[k + 1]) * u,
      g = Math.hypot(gx, gy);
    // where the land hardly falls to any side there is no rim to run along
    if (g < 0.1) return;
    const row = bent < 0.7 ? 0.62 : 0.78,
      runs =
        unit((surfaceNoise(wx * 0.7 + row * 40, wy * 0.7, 4139) - 0.5) / 0.1) *
        unit((g - 0.1) / 0.06),
      // tiles from the crack: it is a hair and no trench
      off = (bent - row) / g;
    if (runs <= 0 || Math.abs(off) > 0.06) return;
    const cut = 0.62 * (1 - unit((Math.abs(off) - 0.008) / 0.016)),
      lip = off > 0 ? 0.3 * (1 - unit((off - 0.03) / 0.02)) * (1 - cut) : 0;
    for (let c = 0; c < 3; c++) {
      color[c] += (DARK[c] - color[c]) * cut * runs * share;
      color[c] += (LIP[c] - color[c]) * lip * runs * share;
    }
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

  /** The cracks of the open floor at map point (x, y), more in a hollow (`form` below 0). */
  floor(x: number, y: number, color: number[], share: number, form: number) {
    const { mesa } = this.relief,
      i = Math.round(y) * this.map.w + Math.round(x);
    if (!mesa || !mesa[i] || share <= 0) return;
    const wx = x + this.map.originX,
      wy = y + this.map.originY,
      a = share * redShare(this.relief, this.map.w, this.map.h, x, y),
      [low, high] = this.strokes(wx, wy);
    for (let c = 0; c < 3; c++) color[c] *= 1 + a * (FLOOR_HIGH[c] * high - FLOOR_LOW[c] * low);
    // the cracks keep to hard pans: a skin of clay in the hollows, a little paler and smooth
    const pan =
      unit((this.slowly(1, wx, wy) - 0.7 - 0.2 * Math.max(-0.5, form)) / 0.05) * a * (1 - high);
    if (pan > 0) {
      for (let c = 0; c < 3; c++) color[c] += (PAN[c] - color[c]) * 0.5 * pan;
      this.crackle(wx, wy, color, pan, 0.6);
    }
    // here and there the plain steps down by a hand's breadth of rock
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
    // a line runs on until the skin is whole again; it grows faint there and does not break up
    const line = unit((crackAt(wx, wy) - 0.4) / 0.4),
      k = 1 - 0.34 * line * much;
    for (let c = 0; c < 3; c++) color[c] *= k;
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
          lay(p, INK, edge * (scale > 1 ? 1 : 0.75) * (MESA_LOOK === 'A' ? 0.22 : 1));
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
