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
const SILT: RGB = [220, 178, 138],
  GRAVEL: RGB = [172, 128, 100],
  STONE: RGB = [212, 192, 170],
  BANK: RGB = [148, 68, 42],
  BANK_LOW: RGB = [104, 46, 34],
  LIP: RGB = [236, 172, 120];

/** Lattice points a tile. */
const NODES = 8;
/** Tiles round a point over which the wash's line of tiles is smoothed into a bed. */
const SOFT = 1.9;
/** World px the far bank stands above the bed at most. */
const HIGH = 9;
/** How far the banks follow the joints of the rock. */
const CHIP = 0.3;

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
          (sum / all - 0.39) * 2.1 +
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
      bed = this.at(x, y);
    // no chip reaches this far
    if (share <= 0 || bed < -0.16 - CHIP * 0.5) return;
    // the banks are chipped as the rock is
    const here = bed + cliffSheet(wx, wy, 0) * CHIP;
    if (here < -0.16) return;
    // it thins out in streaks where it ends
    const stays = this.at(x, y, this.stays);
    if (stays < 1)
      share *= unit((stays * 1.6 - surfaceNoise(wx * 1.4 + wy, wy * 3.1 - wx, 4213)) / 0.3);
    if (share <= 0) return;
    // how high the banks stand here: slumped to nothing in one place, a man high in the next
    const stands = unit((surfaceNoise(wx * 0.8, wy * 0.8, 4217) - 0.22) / 0.34);
    if (here < 0) {
      // the dry edge: the near bank is seen from behind, a worn crest in the light with its back in shade
      const out = 1 + here / 0.16,
        d = this.at(x + 0.12, y + 0.12) - this.at(x - 0.12, y - 0.12),
        near = d < 0 ? 1 : 0.5,
        crest = unit(out * 2.6 - 1.6),
        back = unit(out * 2) * (1 - crest);
      for (let c = 0; c < 3; c++) {
        color[c] *= 1 - 0.2 * back * near * stands * share;
        color[c] += (LIP[c] - color[c]) * crest * (0.2 + 0.4 * near * stands) * share;
      }
      return;
    }
    // the bank behind: how many world px up the picture its edge is
    const tall = HIGH * stands;
    let up = tall + 1;
    for (let n = 1; n <= tall; n += 1) {
      const d = n / 32,
        a = this.at(x - d, y - d) + cliffSheet(wx - d, wy - d, 0) * CHIP;
      if (a < 0) {
        up = n;
        break;
      }
    }
    if (up <= tall) {
      // its cut face: red earth over a paler bed, darker where it looks from the sun, crumbled below
      const t = up / tall,
        side = this.at(x + 0.12, y - 0.12) - this.at(x - 0.12, y + 0.12),
        cleft = cliffSheet(wx - up / 32, wy - up / 32, 1),
        k =
          (1 - 0.3 * cleft) *
          (t > 0.34 && t < 0.56 ? 1.2 : 1) *
          (1 - 0.2 * Math.max(-1, Math.min(1, -side * 3)));
      for (let c = 0; c < 3; c++)
        color[c] += ((BANK[c] + (BANK_LOW[c] - BANK[c]) * t * t) * k - color[c]) * share;
      return;
    }
    const deep = unit(here / 0.4),
      // the braids of the last flood: ribbons of pale sand that part and meet between gravel bars
      a = this.along(wx, wy),
      ribbon = Math.abs(surfaceNoise(wx * 0.9 + a, wy * 0.9 - a, 4207) - 0.5),
      second = Math.abs(surfaceNoise(wx * 1.6 - a + 7, wy * 1.6 + a, 4208) - 0.5),
      silt = Math.max(1 - unit((ribbon - 0.06) / 0.13), 0.55 * (1 - unit((second - 0.02) / 0.09))),
      grit = surfaceNoise(wx * 26, wy * 26, 4209) - 0.5,
      // sand lies a little lower than the bars: their edge toward the light is lit, the other in shade
      rim = unit((ribbon - 0.08) / 0.08) * (1 - unit((ribbon - 0.18) / 0.08)),
      damp = 1 - 0.09 * (1 - unit((ribbon - 0.02) / 0.05)) * deep,
      g = (1 + grit * (0.24 - 0.16 * silt)) * (1 + 0.05 * rim) * damp,
      // the foot of either bank lies in its shade
      far = up > tall ? 1 - 0.26 * (1 - unit(this.beyond(x, y, tall) / 3.5)) * stands : 1;
    for (let c = 0; c < 3; c++) part[c] = (GRAVEL[c] + (SILT[c] - GRAVEL[c]) * silt) * g;
    // cobbles on the bars, thick along the banks, and a few boulders the water could not move on
    cobble(wx, wy, 11, 4225, 0.35 + 0.65 * silt);
    cobble(wx + 3.7, wy + 1.9, 5.5, 4221, 0.45 + 0.55 * silt);
    if (deep > 0.35) cobble(wx + 1.3, wy + 5.1, 2.3, 4229, 0.62 + 0.3 * silt);
    const edge = 1 - 0.34 * unit(1 - here / 0.1);
    for (let c = 0; c < 3; c++) color[c] += (part[c] * edge * far - color[c]) * share;
  }
  /** World px from map point (x, y) to the foot of the bank behind it, up to 4. */
  private beyond(x: number, y: number, tall: number) {
    for (let n = 1; n < 4; n++) {
      const d = (tall + n) / 32;
      if (this.at(x - d, y - d) < 0) return n;
    }
    return 4;
  }
  /** Bends the braids, so that they swing with the bed and lie on no lattice. */
  private along(wx: number, wy: number) {
    return (surfaceNoise(wx * 0.5, wy * 0.5, 4219) - 0.5) * 1.6;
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
  if (roll > 0.52 - 0.44 * silt) return;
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
