/**
 * The dry washes of the red country as they are painted: a bed of pale gravel and flood sand
 * between low banks cut into the red ground. Where one runs is the world's (`washAt`); its banks
 * wander here, over a tile at most, and only on level ground. Picture only: a wash is no water and
 * no level, and what may be built on it is what may be built on the sand beside it.
 */
import { hash2 } from '../engine/rng';
import { mesaSeed, washAt } from '../world/mesa';
import { Biome, Terrain, climateAtIndex } from '../world/tiles';
import type { LandscapeMap } from './landscapeModel';
import { cliffSheet } from './mesaCliff';
import { surfaceNoise } from './terrainMaterials';

type RGB = readonly [number, number, number];
const SILT: RGB = [204, 170, 138],
  GRAVEL: RGB = [168, 134, 110],
  STONE: RGB = [212, 192, 170],
  BANK: RGB = [148, 68, 42],
  BANK_LOW: RGB = [104, 46, 34],
  LIP: RGB = [236, 172, 120];

/** Lattice points a tile. */
const NODES = 8;
/** Tiles round a point over which the wash's line of tiles is smoothed into a bed. */
const SOFT = 1.9;
/** World px the far bank stands above the bed at most. */
const HIGH = 7;

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export class MesaWash {
  /** whether a wash comes into the chunk */
  any = false;
  private readonly seed: number;
  private x0 = 0;
  private y0 = 0;
  private cols = 0;
  private rows = 0;
  /** per lattice point how far inside the bed it lies, about in tiles: below 0 on dry ground */
  private field = new Float32Array(0);
  /** how much of it is there: a wash runs out into the sand where the red country ends */
  private stays = new Float32Array(0);

  constructor(
    private readonly map: LandscapeMap,
    private readonly levels: Uint8Array | undefined,
  ) {
    this.seed = mesaSeed(map.seed);
  }

  /** Whether the bed runs through tile (x, y): on the mesa's level ground, and on into its rivers. */
  private holds(x: number, y: number) {
    const { map } = this;
    if (x < 0 || y < 0 || x >= map.w || y >= map.h) return false;
    const i = y * map.w + x;
    return (
      climateAtIndex(map, i) === Biome.Mesa &&
      (map.terrain[i] === Terrain.Sand || map.terrain[i] === Terrain.Water) &&
      !this.levels?.[i]
    );
  }

  /** Lays out the washes of map rectangle (x, y, w, h). */
  begin(x: number, y: number, w: number, h: number) {
    const pad = 1,
      far = Math.ceil(SOFT),
      tx = x - pad - far - 1,
      ty = y - pad - far - 1,
      tw = w + 2 * (pad + far + 1),
      th = h + 2 * (pad + far + 1),
      bed = new Uint8Array(tw * th);
    this.any = false;
    for (let j = 0; j < th; j++)
      for (let i = 0; i < tw; i++)
        if (washAt(tx + i + this.map.originX, ty + j + this.map.originY, this.seed)) {
          bed[j * tw + i] = this.holds(tx + i, ty + j) ? 2 : 1;
          if (bed[j * tw + i] > 1) this.any = true;
        }
    if (!this.any) return;
    this.x0 = x - pad;
    this.y0 = y - pad;
    this.cols = (w + 2 * pad) * NODES + 1;
    this.rows = (h + 2 * pad) * NODES + 1;
    this.field = new Float32Array(this.cols * this.rows);
    this.stays = new Float32Array(this.cols * this.rows);
    const { originX: ox, originY: oy } = this.map;
    for (let j = 0; j < this.rows; j++)
      for (let i = 0; i < this.cols; i++) {
        const px = this.x0 + i / NODES,
          py = this.y0 + j / NODES,
          cx = Math.round(px),
          cy = Math.round(py);
        let sum = 0,
          held = 0,
          all = 0;
        for (let q = -far; q <= far; q++)
          for (let p = -far; p <= far; p++) {
            const d = Math.hypot(cx + p - px, cy + q - py) / SOFT;
            if (d >= 1) continue;
            const k = (1 - d * d) ** 2,
              a = cx + p - tx,
              b = cy + q - ty;
            all += k;
            if (a >= 0 && b >= 0 && a < tw && b < th && bed[b * tw + a]) {
              sum += k;
              if (bed[b * tw + a] > 1) held += k;
            }
          }
        this.stays[j * this.cols + i] = sum ? unit((held / sum - 0.6) / 0.4) : 0;
        const wx = px + ox,
          wy = py + oy;
        this.field[j * this.cols + i] =
          (sum / all - 0.3) * 2.1 +
          (surfaceNoise(wx * 0.9, wy * 0.9, 4201) - 0.5) * 0.34 +
          (surfaceNoise(wx * 2.7, wy * 2.7, 4203) - 0.5) * 0.17;
      }
  }

  /** How far inside the bed map point (x, y) lies, about in tiles. */
  at(x: number, y: number, f = this.field) {
    const a = Math.max(0, Math.min(this.cols - 1.001, (x - this.x0) * NODES)),
      b = Math.max(0, Math.min(this.rows - 1.001, (y - this.y0) * NODES)),
      i = Math.floor(a),
      j = Math.floor(b),
      u = a - i,
      v = b - j,
      k = j * this.cols + i;
    return (
      (f[k] * (1 - u) + f[k + 1] * u) * (1 - v) +
      (f[k + this.cols] * (1 - u) + f[k + this.cols + 1] * u) * v
    );
  }

  /** Paints the wash over `color` at map point (x, y), as much as `share` says. */
  paint(x: number, y: number, color: number[], share: number) {
    const wx = x + this.map.originX,
      wy = y + this.map.originY,
      // the banks are chipped as the rock is
      chip = cliffSheet(wx, wy, 0) * 0.22,
      here = this.at(x, y) + chip;
    if (here < -0.16 || share <= 0) return;
    // it thins out in streaks where it ends
    const stays = this.at(x, y, this.stays);
    if (stays < 1)
      share *= unit((stays * 1.6 - surfaceNoise(wx * 1.4 + wy, wy * 3.1 - wx, 4213)) / 0.3);
    if (share <= 0) return;
    if (here < 0) {
      // the dry edge: a worn lip, lit where the ground falls toward the light
      const d = this.at(x + 0.12, y - 0.04) - this.at(x - 0.12, y + 0.04),
        lip = unit(1 + here / 0.07) * share;
      for (let c = 0; c < 3; c++)
        color[c] += (LIP[c] - color[c]) * lip * (d < 0 ? 0.5 : 0.28);
      return;
    }
    // the bank behind: how many world px up the picture its edge is
    const tall = HIGH * (0.55 + 0.7 * cliffSheet(wx * 0.31, wy * 0.31, 2));
    let up = tall + 1;
    for (let n = 1; n <= tall; n += 1) {
      const d = n / 32,
        a = this.at(x - d, y - d) + cliffSheet(wx - d, wy - d, 0) * 0.22;
      if (a < 0) {
        up = n;
        break;
      }
    }
    if (up <= tall) {
      // its cut face: dark at the foot, a band of paler earth in it
      const t = up / tall,
        cleft = cliffSheet(wx - up / 32, wy - up / 32, 1),
        k = (1 - 0.3 * cleft) * (t > 0.3 && t < 0.5 ? 1.22 : 1);
      for (let c = 0; c < 3; c++)
        color[c] += ((BANK[c] + (BANK_LOW[c] - BANK[c]) * t * t) * k - color[c]) * share;
      return;
    }
    const deep = unit(here / 0.4),
      // flood sand in long tongues down the middle, gravel along the banks
      flow = surfaceNoise(wx * 1.1 + wy * 0.4, wy * 2.6, 4207) - 0.5,
      silt = unit((deep - 0.45 + flow * 1.3) / 0.35),
      grit = surfaceNoise(wx * 26, wy * 26, 4209) - 0.5,
      shade = 1 - 0.2 * unit(1 - (up - tall) / 3) * (up > tall && here < 0.12 ? 1 : 0);
    const g = 1 + grit * (0.24 - 0.14 * silt);
    for (let c = 0; c < 3; c++) part[c] = (GRAVEL[c] + (SILT[c] - GRAVEL[c]) * silt) * g;
    // where the last flood ran: thin dark threads that part and meet
    const thread = Math.abs(surfaceNoise(wx * 1.7 + wy * 0.5, wy * 1.7 - wx * 0.5, 4215) - 0.5),
      rill = (1 - unit(thread / 0.035)) * unit((deep - 0.3) / 0.4) * 0.16;
    for (let c = 0; c < 3; c++) part[c] *= 1 - rill;
    // cobbles, thick on the gravel, a few on the sand
    cobble(wx, wy, 5.5, 4221, silt);
    cobble(wx + 3.7, wy + 1.9, 11, 4225, silt * 0.8);
    const edge = 1 - 0.28 * unit(1 - here / 0.07);
    for (let c = 0; c < 3; c++) color[c] += (part[c] * edge * shade - color[c]) * share;
  }
}
const part = [0, 0, 0];

/** Lays round stones over `part`, one place for one in each of `n` x `n` cells a tile. */
function cobble(wx: number, wy: number, n: number, seed: number, silt: number) {
  const a = wx * n,
    b = wy * n,
    i = Math.floor(a),
    j = Math.floor(b),
    roll = hash2(i, j, seed);
  if (roll > 0.62 - 0.52 * silt) return;
  // on the picture's own axes, so that a stone is as wide as it is there and half as high
  const size = 0.24 + 0.24 * hash2(i, j, seed + 1),
    p = a - i - 0.5 - (0.5 - size) * (hash2(i, j, seed + 2) * 2 - 1),
    q = b - j - 0.5 - (0.5 - size) * (hash2(i, j, seed + 3) * 2 - 1),
    x = (p - q) / size,
    y = (p + q) / size,
    d = x * x * 0.42 + (y + 0.25) * (y + 0.25) * 0.75;
  if (d < 1) {
    const lit = 0.9 - 0.16 * x - 0.24 * y,
      tone = 0.86 + 0.24 * hash2(i, j, seed + 4),
      k = Math.max(0.56, Math.min(1.12, lit)) * tone,
      pink = hash2(i, j, seed + 5) < 0.3 ? 1 : 0;
    part[0] = STONE[0] * k;
    part[1] = STONE[1] * k * (1 - 0.14 * pink);
    part[2] = STONE[2] * k * (1 - 0.22 * pink);
  } else if (d < 1.9 && x + y > 0) for (let c = 0; c < 3; c++) part[c] *= 0.76;
}
