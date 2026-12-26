/**
 * The colour and the light of the red country's rock (its form is mesaCliff.ts): level bands of
 * rust, orange, cream and brown that keep one height all round a form, clefts, the skirt of
 * fallen stone, the pale flat tops, and the drawn edge of every rim. The painter asks for it on
 * raised ground of the mesa only; no other land's rock is touched.
 */
import { surfaceNoise } from './terrainMaterials';
import { cliffSheet, skirtFrom } from './mesaCliff';
import { reliefHeight, TILE_SIDE_PX, type TerrainRelief } from './terrainRelief';
import type { LandscapeMap } from './landscapeModel';

type RGB = readonly [number, number, number];
const BROWN: RGB = [126, 60, 42],
  RUST: RGB = [164, 74, 46],
  RED: RGB = [188, 92, 56],
  ORANGE: RGB = [208, 116, 70],
  AMBER: RGB = [220, 142, 92],
  CREAM: RGB = [230, 184, 138];
/** The layers of the rock from the ground up, in world px, and over again above them. */
const LAYERS: readonly (readonly [number, RGB])[] = [
  [6, RUST],
  [3, BROWN],
  [4, RED],
  [2, AMBER],
  [3, CREAM],
  [5, RED],
  [2, BROWN],
  [5, ORANGE],
  [3, RED],
  [4, RUST],
  [2, CREAM],
  [2, AMBER],
  [6, RED],
  [2, BROWN],
  [4, ORANGE],
  [4, RUST],
  [4, CREAM],
  [3, ORANGE],
  [5, RED],
  [3, RUST],
  [5, ORANGE],
];
/** The light of the sand a top's stone is measured against, and how the shelves on it differ in colour. */
const SAND_LUMA = 146,
  SHELVES: readonly RGB[] = [
    [1, 1, 1],
    [1.05, 1.07, 1.08],
    [0.95, 0.88, 0.84],
    [1.02, 1.03, 1.02],
    [0.98, 0.93, 0.91],
  ];
/** Where a point looks for the edge of its top, tiles; the further ones for the line inside the lip. */
const LINE: RGB = [0.17, 0.23, 0.26],
  AROUND: readonly (readonly [number, number, boolean])[] = [
    [0.075, 0, false],
    [-0.095, 0, false],
    [0, 0.075, false],
    [0, -0.095, false],
    [-0.07, -0.07, false],
    [0.11, 0, true],
    [-0.135, 0, true],
    [0, 0.11, true],
    [0, -0.135, true],
    [-0.1, -0.1, true],
  ];
/** Rows of the strata to a world px. */
const ROWS = 4;
const strata = (() => {
  const out: RGB[] = [];
  for (const [px, tone] of LAYERS) for (let k = 0; k < px * ROWS; k++) out.push(tone);
  return out;
})();
/** What lies loose at the foot, the flat top, and the drawn line. */
const RUBBLE: RGB = [186, 98, 62],
  TOP: RGB = [238, 166, 113],
  LIP: RGB = [246, 190, 138],
  INK: RGB = [74, 32, 26];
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
const LIT: RGB = [1.06, 1.0, 0.9],
  SHADED: RGB = [0.98, 0.86, 0.9];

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

/** Heights a tile along either axis that a chunk with the mesa's cliffs is read from. */
const FINE = 40;

export class MesaRock {
  /** whether the chunk has raised ground: then its ground is read from `z` */
  steps = false;
  /** whether no rail bed and no glacier's bank lifts any ground a look from the chunk can meet */
  private plain = false;
  /** whether any of it is the mesa's */
  red = false;
  /**
   * The surface over the chunk and what may stand before it, `fine` points a tile, worked out where
   * it is first asked for (below 0: not yet): a cliff is searched many times over for each pixel.
   */
  private heights = new Float32Array(0);
  /** the shelves of bare stone on the tops, by the same points (below 0: not yet worked out) */
  private shelves = new Float32Array(0);
  /** points a tile the surface is read at */
  private fine = FINE;
  /** world px between two looks down a ray: the mesa's ledges are thin */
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
    this.steps = this.red = false;
    const { mesa, soft, tiles } = this.relief,
      { w: mw, h: mh } = this.map;
    if (!(mesa || soft) || !tiles) return;
    // a point is seen past ground up to the tallest rock's height nearer the camera
    const far = Math.ceil(this.relief.top / 32) + 1;
    const { rails, lift } = this.relief;
    let top = 0,
      red = false,
      even = true;
    for (let j = Math.max(0, y - 2); j < Math.min(mh, y + h + far); j++)
      for (let i = Math.max(0, x - 2); i < Math.min(mw, x + w + far); i++) {
        const t = tiles[j * mw + i];
        if (even && (lift?.[j * mw + i] || rails?.has(j * mw + i))) even = false;
        top = Math.max(top, t);
        if (t && mesa?.[j * mw + i]) red = true;

        // the banks of all other land are read from here too, once a point and not once a look
        if (t && soft) this.steps = true;
      }
    this.plain = even;
    this.steps ||= red;
    this.red = red;
    if (!this.steps) return;
    // no finer than the picture's own pixels, but for the mesa's thin layers
    this.stride = red ? 0.8 : 2;

    this.fine = red ? FINE : scale > 1 ? 24 : 16;
    this.ceiling = Math.min(this.relief.top, (top + 1) * this.relief.style.step);
    const reach = Math.ceil(this.ceiling / 32);
    this.hx = x - 2;
    this.hy = y - 2;
    this.cols = (w + reach + 4) * this.fine;
    this.rows = (h + reach + 4) * this.fine;
    if (this.heights.length < this.cols * this.rows) {
      this.heights = new Float32Array(this.cols * this.rows);
      this.shelves = new Float32Array(this.cols * this.rows);
    }
    this.sx = x - reach - 2;
    this.sy = y - reach - 2;
    this.sw = w + reach + 4;
    const cells = this.sw * (h + reach + 4);
    if (this.starts.length !== cells) this.starts = new Float32Array(cells);
    this.starts.fill(-1);
    this.shelves.fill(-1, 0, this.cols * this.rows);
    this.heights.fill(-1, 0, this.cols * this.rows);
    if (this.depth.length < size) {
      this.depth = new Float32Array(size);
      this.walls = new Float32Array(size);
    } else {
      this.depth.fill(0, 0, size);
      this.walls.fill(0, 0, size);
    }
    this.any = false;
  }

  private node(i: number, j: number) {
    const k = j * this.cols + i,
      z = this.heights[k];
    if (z >= 0) return z;
    this.heights[k] = reliefHeight(
      this.map,
      this.relief,
      (this.hx * this.fine + i) / this.fine,
      (this.hy * this.fine + j) / this.fine,
    );
    // as it is kept, so that the first look and the next ones agree
    return this.heights[k];
  }
  /** whether the ground was level about the point last asked of `height` */
  private even = false;
  /** The surface at map point (x, y), in world px. */
  height(x: number, y: number) {
    // the points are the map's own, so two chunks read the same between the same ones
    const a = x * this.fine,
      b = y * this.fine,
      m = Math.floor(a),
      n = Math.floor(b),
      i = m - this.hx * this.fine,
      j = n - this.hy * this.fine;
    if (i < 0 || j < 0 || i + 1 >= this.cols || j + 1 >= this.rows)
      return reliefHeight(this.map, this.relief, x, y);
    const u = a - m,
      v = b - n,
      p = this.node(i, j),
      q = this.node(i + 1, j),
      r = this.node(i, j + 1),
      t = this.node(i + 1, j + 1);
    // level ground is level to the last digit
    this.even = p === q && q === r && r === t;
    if (this.even) return p;
    return (p * (1 - u) + q * u) * (1 - v) + (r * (1 - u) + t * u) * v;
  }
  /** per cell between tile centres: the highest ground a look at a point of it can meet; below 0 not yet asked */
  private starts = new Float32Array(0);
  private start(i: number, j: number) {
    const { map, relief } = this,
      { w, h } = map,
      at = (j - this.sy) * this.sw + i - this.sx;
    if (i < this.sx || j < this.sy || i - this.sx >= this.sw || at >= this.starts.length)
      return this.ceiling;
    if (this.starts[at] >= 0) return this.starts[at];
    const tiles = relief.tiles!,
      { step } = relief.style;
    let most = 0;
    // toward the camera only what is high enough to stand before the point
    for (let n = 0; n * 32 <= this.ceiling + 32; n++)
      for (let q = 0; q < 9; q++) {
        const dx = q % 3,
          dy = (q - dx) / 3,
          x = i + n + dx,
          y = j + n + dy;
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const k = y * w + x,
          z = Math.max(tiles[k], relief.uneven?.[k] ?? 0) * step;
        if (z > most && z > 32 * (n + Math.max(dx, dy) - 2)) most = z;
      }
    return (this.starts[at] = Math.min(this.ceiling, most));
  }
  private sx = 0;
  private sy = 0;
  private sw = 0;

  /** How high the surface is that the camera sees over ground point (bx, by) (`surfaceAlongRay`). */
  seen(bx: number, by: number) {
    const { map, relief } = this,
      { tiles, style } = relief,
      { w, h } = map;
    const { plain } = this;
    // from a height every chunk's look comes down by the same steps
    let z = Math.ceil((plain ? this.start(Math.floor(bx), Math.floor(by)) : this.ceiling) / 4) * 4;
    // how far under the look the ground was at its last step
    let last = -9;
    while (z > 0) {
      const x = bx + z / 32,
        y = by + z / 32,
        i = Math.floor(x),
        j = Math.floor(y);
      // it has gone by the chunk: whatever it meets from here on is another chunk's
      if (x < this.hx + 1 || y < this.hy + 1) return z;
      if (plain && i >= 0 && j >= 0 && i + 1 < w && j + 1 < h) {
        const k = j * w + i,
          a = tiles![k],
          b = tiles![k + 1],
          c = tiles![k + w],
          d = tiles![k + w + 1],
          uneven = relief.uneven?.[k] ?? 0,
          cap = Math.max(a, b, c, d, uneven) * style.step,
          // the ray leaves the cell this far down
          out = z - 32 * Math.min(x - i, y - j) - 0.01;
        if (a === b && b === c && c === d && !uneven) {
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
      // the nearest point tells whether the wall is near enough to be looked at closely
      const col = Math.round((x - this.hx) * this.fine),
        row = Math.round((y - this.hy) * this.fine);
      if (
        col < 0 ||
        row < 0 ||
        col >= this.cols ||
        row >= this.rows ||
        this.node(col, row) > z - 3
      ) {
        const gap = this.height(x, y) - z;
        if (gap > 0) break;
        // it has gone by a crest of sand, which may stand up between the two steps
        if (last > -2.4 && gap - last < 0.9 * this.stride && this.exact(x, y)) {
          const crest = this.crestBetween(bx, by, z, z + this.stride);
          if (crest) {
            z = crest;
            break;
          }
        }
        last = gap;
      }
      z -= this.stride;
    }
    if (z <= 0) {
      // sand runs out to nothing, and its foot lies under the last step of the look
      const k = Math.round(by) * w + Math.round(bx);
      if (!relief.sandy?.[k] || !(this.height(bx, by) > 0)) return 0;
      z = 0;
    }
    let lo = z,
      hi = z + this.stride;
    for (let n = this.stride > 1 ? -1 : 0; n < 4; n++) {
      const m = (lo + hi) / 2;
      if (this.height(bx + m / 32, by + m / 32) > m) lo = m;
      else hi = m;
    }
    const at = (lo + hi) / 2;
    if (this.red) return at;
    // on a level top that is the top itself
    const top = this.height(bx + at / 32, by + at / 32);

    if (!this.even && Math.abs(at / style.step - Math.round(at / style.step)) * style.step < 1.3)
      if (this.exact(bx + at / 32, by + at / 32)) return this.closely(bx, by, at);
    return Math.abs(top - at) < 0.05 ? top : at;
  }

  /** Whether (x, y) is sand beside a step: near its crest the ground is read itself, and not between points. */
  private exact(x: number, y: number) {
    const { sandy, uneven, tiles } = this.relief,
      w = this.map.w,
      k = Math.floor(y) * w + Math.floor(x);
    if (!sandy || x < 0 || y < 0 || x >= w - 1 || !sandy[Math.round(y) * w + Math.round(x)])
      return false;
    const a = tiles![k];
    return !!uneven?.[k] || a !== tiles![k + 1] || a !== tiles![k + w] || a !== tiles![k + w + 1];
  }
  private readonly gap = (bx: number, by: number, z: number) =>
    reliefHeight(this.map, this.relief, bx + z / 32, by + z / 32) - z;
  /** Where between `lo` and `hi` a crest comes up to the look at (bx, by); 0 where it stays below. */
  private crestBetween(bx: number, by: number, lo: number, hi: number) {
    for (let n = 0; n < 4; n++) {
      const a = lo + (hi - lo) * 0.4,
        b = lo + (hi - lo) * 0.6,
        p = this.gap(bx, by, a),
        q = this.gap(bx, by, b);
      if (q > 0) return b;
      if (p > 0) return a;
      if (p < q) lo = a;
      else hi = b;
    }
    return 0;
  }
  /** The surface under the look at (bx, by), which is `near` or a little off it. */
  private closely(bx: number, by: number, near: number) {
    // two looks and the line through them
    const p = this.gap(bx, by, near),
      next = Math.max(0, near + Math.max(-0.7, Math.min(0.7, p * 0.75))),
      q = p ? this.gap(bx, by, next) : 0,
      at =
        q && Math.abs(q - p) > 1e-3
          ? Math.max(near - 0.9, Math.min(near + 0.9, next + (q * (next - near)) / (p - q)))
          : next,
      top = Math.round(at / this.relief.style.step) * this.relief.style.step;
    return Math.abs(top - at) < 0.06 ? top : at;
  }

  /**
   * Turns `color`, the ground at map point (x, y) of height `z`, into the rock there and returns
   * the light it stands in. `p` is its pixel in the chunk, `red` how much of the ground is red sand.
   */
  paint(p: number, x: number, y: number, z: number, color: number[], red: number) {
    this.any = true;
    this.depth[p] = x + y + 8;
    if (this.level(x, y)) {
      this.walls[p] = 0;
      this.pale(x + this.map.originX, y + this.map.originY, color, red * unit((z - 4) / 8));
      for (let c = 0; c < 3; c++) color[c] *= 1 + (LIT[c] - 1) * WARM_LEVEL;
      return LEVEL;
    }
    const { map } = this,
      wx = x + map.originX,
      wy = y + map.originY,
      d = 0.022,
      gx = (this.height(x + d, y) - this.height(x - d, y)) / (2 * d),
      gy = (this.height(x, y + d) - this.height(x, y - d)) / (2 * d),
      steep = Math.hypot(gx, gy) / TILE_SIDE_PX,
      wall = unit((steep - 0.75) / 0.7),
      // how much the ground falls short of an even ramp: the foot of a wall; above it: its rim
      foot = this.foot(x, y, z),
      l = Math.hypot(gx, gy, TILE_SIDE_PX),
      sun = (-gx * SUN[0] - gy * SUN[1] + TILE_SIDE_PX * SUN[2]) / l;
    this.walls[p] = wall;
    // level ground high up is pale; the skirt is loose red stone
    const loose = foot > 0 ? unit((foot - 0.6 * skirtFrom(wx, wy)) / 3) * (1 - wall) : 0,
      top = unit((z - 4) / 8) * (1 - loose);
    if (top > 0 && wall < 1) {
      this.pale(wx, wy, color, red * top);
      this.rim(x, y, z, color, top * (1 - wall));
    }
    const cleft = cliffSheet(wx, wy, 1),
      tone = cliffSheet(wx, wy, 2),
      fine = surfaceNoise(wx * 21, wy * 21, 4101) - 0.5,
      broad = surfaceNoise(wx * 0.6, wy * 0.6, 4103) - 0.5;
    let cap = 0,
      low = 0;
    if (wall > 0 || loose > 0) {
      const at = (z + broad * 2.5 + (tone - 0.5) * 2.4 + fine * 0.7) * ROWS,
        n = strata.length,
        band = strata[((Math.floor(at) % n) + n) % n],
        k = 1 + (tone - 0.5) * 0.2 + fine * 0.14,
        // rust that rain has carried down over the pale layers, in streaks
        stain =
          0.6 * unit((surfaceNoise((wx - wy) * 9, (wx + wy) * 1.3, 4107) - 0.5) / 0.22) +
          0.12 * tone,
        pale = band === CREAM || band === AMBER ? stain : 0;
      cap = unit((3.4 - this.under(x, y, z)) / 1.2) * wall;
      low = unit(foot / 14) * wall;
      for (let c = 0; c < 3; c++) {
        color[c] += (RUBBLE[c] * (1 + fine * 0.2) - color[c]) * loose * 0.75;
        const own = band[c] + (ORANGE[c] - band[c]) * pale,
          // the hard layer every wall ends in
          top = own + (AMBER[c] - own) * 0.6 * cap;
        color[c] += (top * k - color[c]) * Math.max(wall, loose * 0.25);
      }
    }
    // the light, and the dark of a cleft and of the wall's foot
    const level = levelLight(sun),
      // a wall's light goes by the way it faces: the left is lit, the right in a warm shade
      side = (gy - gx) / Math.max(1, Math.hypot(gx, gy)),
      face = 0.88 - 0.26 * side + 0.02 * Math.max(0, -side);
    let shade = level + (face - level) * wall;
    shade *= 1 - 0.5 * cleft * cleft * wall;
    shade *= (1 - 0.2 * loose * unit(foot / 9)) * (1 - 0.12 * low);
    const warm = warmth(shade);
    for (let c = 0; c < 3; c++)
      color[c] *= warm > 0 ? 1 + (LIT[c] - 1) * warm : 1 - (SHADED[c] - 1) * warm;
    return shade;
  }

  /**
   * The flat top of a form, as much as `share` says: bare pale stone in thin shelves over each
   * other, cracked here and there, with the sand's own light and dark between.
   */
  private pale(wx: number, wy: number, color: number[], share: number) {
    if (share <= 0) return;
    // the pale stone with about half of the sand's light and dark in it
    const l = (0.3 * color[0] + 0.59 * color[1] + 0.11 * color[2]) / SAND_LUMA,
      lit = 1 + Math.max(-0.4, Math.min(0.25, l - 1)) * 0.5;
    for (let c = 0; c < 3; c++) color[c] += (TOP[c] * lit - color[c]) * 0.8 * share;
    const here = this.shelf(wx, wy),
      // a step toward the light: where the shelf there is lower this one's edge is lit
      n = Math.floor(here),
      m = Math.floor(this.shelf(wx - 0.045, wy + 0.02)),
      bare = SHELVES[((n % SHELVES.length) + SHELVES.length) % SHELVES.length],
      crack = unit((cliffSheet(wx * 0.52 + 7.7, wy * 0.52 + 2.2, 1) - 0.975) / 0.02);
    let k = 0;
    if (n !== m || crack > 0) {
      // an edge is sharp in one place and blown over in the next
      const worn = surfaceNoise(wx * 2.1, wy * 2.1, 4115);
      if (n !== m) k = (n > m ? 0.12 : -0.3) * unit((worn - 0.3) / 0.3);
      k -= 0.26 * crack * unit((worn - 0.5) / 0.14);
    }
    for (let c = 0; c < 3; c++) color[c] *= (1 + (bare[c] - 1) * share) * (1 + k * share);
  }
  /** How high the bare stone lies at world point (wx, wy), in shelves. */
  private shelf(wx: number, wy: number) {
    const a = (wx - this.map.originX - this.hx) * this.fine,
      b = (wy - this.map.originY - this.hy) * this.fine,
      i = Math.max(0, Math.min(this.cols - 2, Math.floor(a))),
      j = Math.max(0, Math.min(this.rows - 2, Math.floor(b))),
      u = a - i,
      v = b - j;
    return (
      (this.shelfNode(i, j) * (1 - u) + this.shelfNode(i + 1, j) * u) * (1 - v) +
      (this.shelfNode(i, j + 1) * (1 - u) + this.shelfNode(i + 1, j + 1) * u) * v
    );
  }
  private shelfNode(i: number, j: number) {
    const k = j * this.cols + i,
      known = this.shelves[k];
    if (known >= 0) return known;
    const x = this.hx + this.map.originX + i / this.fine,
      y = this.hy + this.map.originY + j / this.fine;
    return (this.shelves[k] = Math.max(
      0,
      5.2 *
        (surfaceNoise(x * 0.42 + 5.1, y * 0.42 - 2.7, 4111) * 0.72 +
          surfaceNoise(x * 1.25, y * 1.25, 4113) * 0.28 +
          cliffSheet(x * 0.7 + 1.3, y * 0.7 + 4.9, 0) * 0.16),
    ));
  }
  /** The hard lip that runs round a top, in front and behind: a pale band with a line inside it. */
  private rim(x: number, y: number, z: number, color: number[], share: number) {
    let lip = 0,
      line = 0;
    for (const [dx, dy, far] of AROUND) {
      if (z - this.height(x + dx, y + dy) < 4) continue;
      if (far) line = Math.max(line, dx + dy < 0 ? 1 : 0.35);
      else lip = 1;
    }
    const a = lip ? 0.55 * share : 0;
    for (let c = 0; c < 3; c++) {
      color[c] += (LIP[c] - color[c]) * a;
      if (!lip) color[c] *= 1 - LINE[c] * line * share;
    }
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
  /** World px from height `z` at map point (x, y) up to the level its wall climbs to. */
  private under(x: number, y: number, z: number) {
    const { tiles, style } = this.relief,
      w = this.map.w,
      k = Math.floor(y) * w + Math.floor(x),
      t = tiles!;
    return Math.max(t[k], t[k + 1], t[k + w], t[k + w + 1]) * style.step - z;
  }
  private foot(x: number, y: number, z: number) {
    const { tiles, style } = this.relief,
      w = this.map.w,
      i = Math.floor(x),
      j = Math.floor(y),
      u = x - i,
      v = y - j,
      k = j * w + i,
      t = tiles!;
    return (
      ((t[k] * (1 - u) + t[k + 1] * u) * (1 - v) + (t[k + w] * (1 - u) + t[k + w + 1] * u) * v) *
        style.step -
      z
    );
  }

  /** Draws the rims and the outline of the rock over the chunk's finished pixels. */
  outline(pixels: Uint8ClampedArray, width: number, height: number, scale: number) {
    if (!this.any) return;
    const { depth, walls } = this,
      lay = (p: number, tone: RGB, a: number) => {
        for (let c = 0; c < 3; c++) pixels[p * 4 + c] += (tone[c] - pixels[p * 4 + c]) * a;
      },
      thick = scale > 1 ? 2 : 1;
    for (let y = thick; y < height; y++)
      for (let x = 1; x < width - 1; x++) {
        const p = y * width + x,
          here = depth[p];
        if (!here) continue;
        // something far behind shows just above this pixel, or beside it
        let edge = 0;
        const jump = (over: number, a: number) => {
          // the line is as strong as the fall behind it is deep
          if (over && here - over > 0.28)
            edge = Math.max(edge, a * Math.min(1, 0.4 + 0.4 * (here - over)));
        };
        for (let n = 1; n <= thick; n++) jump(depth[p - n * width], n === 1 ? 0.85 : 0.5);
        jump(depth[p - 1], 0.7);
        jump(depth[p + 1], 0.7);
        if (edge) lay(p, INK, edge * (scale > 1 ? 1 : 0.75));
        else if (y + 3 < height && walls[p] < 0.5) {
          // a top's lit lip, and the thin line where its wall begins
          if (walls[p + width] >= 0.5 && walls[p + 2 * width] >= 0.5) lay(p, INK, 0.38);
          else if (walls[p + 2 * width] >= 0.5 && (scale < 2 || walls[p + 3 * width] >= 0.5))
            lay(p, LIP, 0.5);
          else if (scale > 1 && walls[p + 3 * width] >= 0.5) lay(p, LIP, 0.3);
        }
      }
  }
}
