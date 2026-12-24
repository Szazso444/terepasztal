/**
 * The colour and the light of the red country's rock (its form is mesaCliff.ts): level bands of
 * rust, orange, cream and brown that keep one height all round a form, clefts, the skirt of
 * fallen stone, the pale flat tops, and the drawn edge of every rim. The painter asks for it on
 * raised ground of the mesa only; no other land's rock is touched.
 */
import { surfaceNoise } from './terrainMaterials';
import { cliffSheet } from './mesaCliff';
import { reliefHeight, TILE_SIDE_PX, type TerrainRelief } from './terrainRelief';
import type { LandscapeMap } from './landscapeModel';

type RGB = readonly [number, number, number];
const BROWN: RGB = [122, 58, 40],
  RUST: RGB = [168, 74, 44],
  RED: RGB = [190, 90, 54],
  ORANGE: RGB = [212, 118, 70],
  AMBER: RGB = [222, 146, 92],
  CREAM: RGB = [236, 196, 150];
/** The layers of the rock from the ground up, in world px, and over again above them. */
const LAYERS: readonly (readonly [number, RGB])[] = [
  [5, RUST],
  [4, BROWN],
  [5, RED],
  [3, CREAM],
  [2, ORANGE],
  [5, RUST],
  [5, ORANGE],
  [4, RED],
  [2, BROWN],
  [4, ORANGE],
  [5, CREAM],
  [2, AMBER],
  [5, RED],
  [3, RUST],
  [4, ORANGE],
  [2, CREAM],
  [5, RED],
  [3, BROWN],
  [6, ORANGE],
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
  TOP: RGB = [230, 166, 114],
  INK: RGB = [74, 32, 26];
/** Toward the sun: from the left, a little behind the viewer's shoulder, and high. */
const SUN = (() => {
  const v = [-0.42, 0.5, 0.76],
    l = Math.hypot(...v);
  return v.map((n) => n / l);
})();
/** How the light warms and the shade cools a colour, per channel. */
const LIT: RGB = [1.06, 1.0, 0.9],
  SHADED: RGB = [1.0, 0.86, 0.86];

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Whether map point (x, y) lies on or beside a step of the mesa. */
export function onMesaStep(relief: TerrainRelief, w: number, h: number, x: number, y: number) {
  const { mesa, tiles } = relief,
    i = Math.floor(x),
    j = Math.floor(y);
  if (!mesa || !tiles || i < 0 || j < 0 || i + 1 >= w || j + 1 >= h) return false;
  const k = j * w + i;
  return !!(mesa[k] || mesa[k + 1] || mesa[k + w] || mesa[k + w + 1]);
}

export class MesaRock {
  /** how much of the point last painted is wall */
  wall = 0;
  /** per pixel of the chunk: how far down the picture's depth it lies (0: not the mesa's), and its wall */
  private depth = new Float32Array(0);
  private walls = new Float32Array(0);
  private any = false;
  constructor(
    private readonly map: LandscapeMap,
    private readonly relief: TerrainRelief,
  ) {}

  begin(size: number) {
    if (!this.relief.mesa) return;
    if (this.depth.length < size) {
      this.depth = new Float32Array(size);
      this.walls = new Float32Array(size);
    } else {
      this.depth.fill(0, 0, size);
      this.walls.fill(0, 0, size);
    }
    this.any = false;
  }

  /**
   * Turns `color`, the ground at map point (x, y) of height `z`, into the rock there and returns
   * the light it stands in. `p` is its pixel in the chunk.
   */
  paint(p: number, x: number, y: number, z: number, color: number[]) {
    const { map, relief } = this,
      wx = x + map.originX,
      wy = y + map.originY,
      d = 0.022,
      gx = (reliefHeight(map, relief, x + d, y) - reliefHeight(map, relief, x - d, y)) / (2 * d),
      gy = (reliefHeight(map, relief, x, y + d) - reliefHeight(map, relief, x, y - d)) / (2 * d),
      steep = Math.hypot(gx, gy) / TILE_SIDE_PX,
      wall = unit((steep - 0.75) / 0.7),
      // how much the ground falls short of an even ramp: the foot of a wall; above it: its rim
      foot = this.foot(x, y, z),
      l = Math.hypot(gx, gy, TILE_SIDE_PX),
      sun = (-gx * SUN[0] - gy * SUN[1] + TILE_SIDE_PX * SUN[2]) / l;
    this.wall = wall;
    this.any = true;
    this.depth[p] = x + y + 8;
    this.walls[p] = wall;
    // level ground high up is pale; the skirt is loose red stone
    const top = 0.55 * unit((z - 4) / 8) * (1 - unit(foot / 3)),
      loose = unit(foot / 4) * (1 - wall);
    for (let c = 0; c < 3; c++) color[c] += (TOP[c] - color[c]) * top;
    const cleft = cliffSheet(wx, wy, 1),
      tone = cliffSheet(wx, wy, 2),
      fine = surfaceNoise(wx * 21, wy * 21, 4101) - 0.5,
      broad = surfaceNoise(wx * 0.6, wy * 0.6, 4103) - 0.5;
    if (wall > 0 || loose > 0) {
      const at = (z + broad * 3 + (tone - 0.5) * 1.6 + fine * 0.8) * ROWS,
        n = strata.length,
        band = strata[((Math.floor(at) % n) + n) % n],
        k = 1 + (tone - 0.5) * 0.12 + fine * 0.12;
      for (let c = 0; c < 3; c++) {
        color[c] += (RUBBLE[c] * (1 + fine * 0.2) - color[c]) * loose * 0.75;
        color[c] += (band[c] * k - color[c]) * Math.max(wall, loose * 0.25);
      }
    }
    // the light, and the dark of a cleft and of the wall's foot
    const level = 0.44 + 0.76 * Math.max(0, sun),
      // a wall's light goes by the way it faces: the left is lit, the right in a warm shade
      side = (gy - gx) / Math.max(1, Math.hypot(gx, gy)),
      face = 0.86 - 0.2 * side + 0.05 * Math.max(0, -side);
    let shade = level + (face - level) * wall;
    shade *= 1 - 0.42 * cleft * cleft * wall;
    shade *= 1 - 0.16 * unit(foot / 9);
    const warm = Math.max(-1, Math.min(1, (shade - 0.95) / 0.35));
    for (let c = 0; c < 3; c++)
      color[c] *= warm > 0 ? 1 + (LIT[c] - 1) * warm : 1 - (SHADED[c] - 1) * warm;
    return shade;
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
        for (let n = 1; n <= thick; n++) {
          const over = depth[p - n * width];
          if (over && here - over > 0.28) edge = Math.max(edge, n === 1 ? 0.8 : 0.5);
        }
        const l = depth[p - 1],
          r = depth[p + 1];
        if ((l && here - l > 0.28) || (r && here - r > 0.28)) edge = Math.max(edge, 0.7);
        if (edge) lay(p, INK, edge * (scale > 1 ? 1 : 0.7));
        else if (walls[p] < 0.4 && p + 2 * width < depth.length) {
          // the lit lip of a top over its own wall
          if (walls[p + width] > 0.6 || (scale > 1 && walls[p + 2 * width] > 0.6))
            for (let c = 0; c < 3; c++) pixels[p * 4 + c] *= 1.09;
        }
      }
  }
}
