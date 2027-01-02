import type { Buttress } from './mesaWalls';
import { surfaceNoise } from '../terrainMaterials';

/** Points a tile of the field, and how far from a rim it is known, tiles. */
const FINE = 6,
  FAR = 2.1,
  /** and tiles between two of its points that are asked */
  STEP = 0.09;

interface Plane {
  /** tiles to the nearest rim of the level: above 0 on the rock, below on the lower ground */
  d: Float32Array;
  /** how far the wall there faces the eye, 1 to -1 */
  f: Float32Array;
  /** how much of a rim it is: less where the red country ends and where a step is worn down */
  s: Float32Array;
}

/**
 * How far every point of a chunk lies from the rims about it, level by level, and which way the wall at
 * the nearest looks. It is read from the rims' own line, so a shade laid by it follows their outline.
 */
export class RimField {
  private readonly planes: (Plane | null)[] = [];
  private x0 = 0;
  private y0 = 0;
  private cols = 0;
  private rows = 0;
  /** which way the wall looks at the point `at` last gave */
  face = 0;
  /** and how much of a rim is there */
  strong = 0;
  /** the highest level with a rim here */
  most = 0;

  clear() {
    this.planes.length = this.most = 0;
  }
  fill(
    rims: readonly Buttress[],
    area: { x: number; y: number; w: number; h: number },
    step: number,
  ) {
    this.clear();
    this.x0 = area.x - 1;
    this.y0 = area.y - 1;
    this.cols = (area.w + 2) * FINE + 1;
    this.rows = (area.h + 2) * FINE + 1;
    const { cols, rows } = this;
    for (const { points } of rims) {
      const level = Math.round(points[0].hi / step),
        plane = (this.planes[level] ??= {
          d: new Float32Array(cols * rows).fill(FAR * 2),
          f: new Float32Array(cols * rows),
          s: new Float32Array(cols * rows),
        }),
        { d, f, s } = plane;
      this.most = Math.max(this.most, level);
      let last = -1;
      for (const p of points) {
        if (last >= 0 && p.s - last < STEP) continue;
        last = p.s;
        const a = (p.x - this.x0) * FINE,
          b = (p.y - this.y0) * FINE,
          i0 = Math.max(0, Math.ceil(a - FAR * FINE)),
          i1 = Math.min(cols - 1, Math.floor(a + FAR * FINE)),
          j0 = Math.max(0, Math.ceil(b - FAR * FINE)),
          j1 = Math.min(rows - 1, Math.floor(b + FAR * FINE));
        for (let j = j0; j <= j1; j++)
          for (let i = i0; i <= i1; i++) {
            const dx = (i - a) / FINE,
              dy = (j - b) / FINE,
              far = Math.sqrt(dx * dx + dy * dy),
              o = j * cols + i,
              was = Math.abs(d[o]);
            if (far >= was) continue;
            const out = dx * p.nx + dy * p.ny;
            // right beside the line what counts is how far off it is, not the next point of it
            d[o] = far < 0.15 ? -out || 1e-4 : out > 0 ? -far : far;
            f[o] = (p.nx + p.ny) * 0.707;
            s[o] = p.strong;
          }
      }
    }
    for (const plane of this.planes) if (plane) this.soften(plane);
  }
  /** At a corner the nearest wall changes at one line: which way it looks must not, or its shade ends in one. */
  private soften({ d, f }: Plane) {
    const { cols } = this,
      was = new Float32Array(f.length);
    for (let pass = 0; pass < 4; pass++) {
      const [from, to, by] = pass % 2 ? [was, f, cols] : [f, was, 1];
      for (let o = 0; o < f.length; o++) {
        let sum = 0,
          of = 0;
        for (let n = -2; n <= 2; n++) {
          const k = o + n * by;
          if (k < 0 || k >= f.length || Math.abs(d[k]) > FAR) continue;
          sum += from[k];
          of++;
        }
        to[o] = of ? sum / of : 0;
      }
    }
  }
  /**
   * The light left to ground of level `own` at map point (x, y) by the walls over it that fall away from
   * the eye: their shade lies wide and soft behind them.
   */
  behind(own: number, x: number, y: number) {
    let light = 1;
    for (let n = own + 1; n <= this.most; n++) {
      const d = -this.at(n, x, y);
      if (d <= -0.2 || d > FAR) continue;
      // the wall hides the first of the ground behind it, the more the higher it is: there it is darkest,
      // and it fades from where the ground comes into sight
      const hidden = Math.min(0.9, 0.27 * (n - own)),
        left = 1 - Math.max(0, d - hidden) / 1.15;
      if (left <= 0) continue;
      const away = unit((0.3 - this.face) / 0.65) * this.strong;
      light *= 1 - 0.44 * away * left * left * (1.6 - 0.6 * left);
    }
    if (light > 0.98 || own <= 0) return light;
    // the rim of a narrow step stands out into the light again, or it would be darker than the floor below
    const d = this.at(own, x, y);
    if (d > 0.7) return light;
    const rim = (1 - unit((d - 0.08) / 0.55)) * unit((0.3 - this.face) / 0.5) * this.strong;
    return light + (1 - light) * 0.8 * rim;
  }
  /** How far the nearest wall over ground of level `own` looks at the eye, 0 to 1; 1 where none is near. */
  before(own: number, x: number, y: number) {
    let least = FAR,
      front = 1;
    for (let n = own + 1; n <= this.most; n++) {
      const d = Math.abs(this.at(n, x, y));
      if (d >= least) continue;
      least = d;
      front = unit((this.face - 0.02) / 0.4);
    }
    return front;
  }
  /** Tiles from map point (x, y) to the rim of `level`, on the rock above 0; beyond `FAR` where none is near. */
  at(level: number, x: number, y: number) {
    const plane = this.planes[level];
    if (!plane) return FAR * 2;
    const a = (x - this.x0) * FINE,
      b = (y - this.y0) * FINE,
      i = Math.floor(a),
      j = Math.floor(b);
    if (i < 0 || j < 0 || i >= this.cols - 1 || j >= this.rows - 1) return FAR * 2;
    const u = a - i,
      v = b - j,
      o = j * this.cols + i,
      q = o + this.cols,
      { d, f, s } = plane;
    if (d[o] > FAR || d[o + 1] > FAR || d[q] > FAR || d[q + 1] > FAR) return FAR * 2;
    this.face = (f[o] * (1 - u) + f[o + 1] * u) * (1 - v) + (f[q] * (1 - u) + f[q + 1] * u) * v;
    this.strong = (s[o] * (1 - u) + s[o + 1] * u) * (1 - v) + (s[q] * (1 - u) + s[q + 1] * u) * v;
    return (d[o] * (1 - u) + d[o + 1] * u) * (1 - v) + (d[q] * (1 - u) + d[q + 1] * u) * v;
  }
}

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/**
 * How far in from the rim the bedrock comes through the sand of a top at world point (wx, wy), tiles: in
 * lobes, with long stretches where there is none (0 or less) and the sand itself is the edge.
 */
export function bareTo(wx: number, wy: number) {
  const broad = surfaceNoise(wx * 0.62 + 11, wy * 0.62, 5621),
    lobes = surfaceNoise(wx * 2.3, wy * 2.3 + 5, 5623) - 0.5,
    fine = surfaceNoise(wx * 7, wy * 7, 5625) - 0.5;
  return 0.5 * unit((broad - 0.4) / 0.28) * (1 + 1.5 * lobes) + 0.34 * lobes + 0.09 * fine - 0.05;
}
