/**
 * The pools of shade under trees and bushes, painted into the ground itself. As pictures over it they
 * filled half the screen once more, every frame, for something that never moves: the painter lays
 * them down once, with the chunk they lie on, and the ground's own blades and leaves go on through
 * them. under.ts says where they lie, undergrowth.ts hands them over.
 */

import { surfaceNoise } from '../terrainMaterials';

/** Numbers of one pool in a list: its middle in world px, half its width and height, its colour (three shares of the light left), and how much of it covers. */
export const POOL_SIZE = 8;
/** How far (tiles) from its tree a pool may reach: a chunk asks for those of its neighbours this near. */
export const POOL_REACH = 3;

/**
 * A pool whose height is below 0 is no oval but what the light draws of a tree: a trunk's stroke from
 * its foot, which is here in the pool's own measure (-1 to 1 across and down), and the crown's leaves.
 */
export const CAST_FOOT = [-0.92, -0.5] as const;
/** How much of a cast shade covers (u, v) of its measure, at world px (x, y): 0 outside, 1 well inside. */
function castAt(u: number, v: number, x: number, y: number) {
  const crown = 1 - Math.hypot((u + 0.02) / 0.7, (v - 0.12) / 0.64);
  // the trunk's stroke runs into the crown's middle and ends there
  const t = Math.min(1, Math.max(0, (u - CAST_FOOT[0]) / (-0.02 - CAST_FOOT[0]))),
    off = Math.abs(v - (CAST_FOOT[1] + (0.12 - CAST_FOOT[1]) * t)),
    trunk = u < CAST_FOOT[0] - 0.06 ? -1 : 0.6 - off * 1.3 - Math.max(0, u + 0.02) * 3;
  if (crown < -0.45 && trunk <= 0) return 0;
  // leaves along the crown's rim, in clusters and single; the noise is turned out of the picture's own
  // lines, along which its cells would show as steps
  const a = x * 0.83 + y * 1.1,
    b = y * 1.55 - x * 0.62,
    leaves =
      (surfaceNoise(a / 6.1, b / 5.3, 2917) - 0.5) * 0.9 +
      (surfaceNoise(b / 2.9 + 3.1, a / 2.7, 2919) - 0.5) * 0.8 +
      (surfaceNoise((a + b) / 1.7, (a - b) / 1.5, 2923) - 0.5) * 0.5,
    rim = unit((1 - Math.max(Math.abs(u), Math.abs(v))) * 5);
  return unit(
    Math.max(trunk * 2, (crown + 0.08 + leaves * 0.6 * (1 - Math.max(0, crown) * 0.6)) * 2.1 * rim),
  );
}

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export class ShadePainter {
  /** any pool on the chunk */
  any = false;
  /** per pixel how much shade covers it */
  private cover = new Float32Array(0);
  /** what the shade leaves of red, green and blue where all of it on the chunk is of one colour */
  private readonly left: [number, number, number] = [1, 1, 1];
  /**
   * where it is not, as at the edge of a wood: per pixel the three of every pool there times its
   * weight, and the weights. The stronger pool gives the colour, and one fades into the next.
   */
  private mix = new Float32Array(0);
  private mixed = false;
  private width = 0;

  /** Lays `pools` out over a picture `width` x `height` with (left, top) at its corner. */
  begin(
    pools: ArrayLike<number> | undefined,
    {
      left,
      top,
      width,
      height,
      scale,
    }: Record<'left' | 'top' | 'width' | 'height' | 'scale', number>,
  ) {
    this.any = false;
    if (!pools?.length) return;
    const size = width * height;
    this.width = width;
    if (this.cover.length < size) this.cover = new Float32Array(size);
    else this.cover.fill(0, 0, size);
    for (let c = 0; c < 3; c++) this.left[c] = pools[4 + c];
    const order: number[] = [];
    this.mixed = false;
    for (let q = 0; q + POOL_SIZE <= pools.length; q += POOL_SIZE) {
      order.push(q);
      for (let c = 4; c < 7; c++) if (pools[q + c] !== pools[c]) this.mixed = true;
    }
    if (this.mixed) {
      if (this.mix.length < size * 4) this.mix = new Float32Array(size * 4);
      else this.mix.fill(0, 0, size * 4);
      // whichever came first: the picture is the same
      order.sort((a, b) => {
        for (let c = 0; c < POOL_SIZE; c++)
          if (pools[a + c] !== pools[b + c]) return pools[a + c] - pools[b + c];
        return 0;
      });
    }
    const { mix, mixed } = this;
    for (const q of order) {
      const cx = (pools[q] - left) * scale,
        cy = (pools[q + 1] - top) * scale,
        lobed = pools[q + 2] < 0,
        rx = Math.abs(pools[q + 2]) * scale,
        cast = pools[q + 3] < 0,
        ry = Math.abs(pools[q + 3]) * scale,
        most = pools[q + 7],
        // a pool whose width is below 0 is no round blot: three lobes, turned its own way
        turn = (pools[q] * 0.37 + pools[q + 1] * 0.61) % 6.283,
        cos = 0.24 * Math.cos(turn),
        sin = 0.24 * Math.sin(turn),
        x0 = Math.max(0, Math.ceil(cx - rx)),
        x1 = Math.min(width - 1, Math.floor(cx + rx)),
        y1 = Math.min(height - 1, Math.floor(cy + ry));
      for (let y = Math.max(0, Math.ceil(cy - ry)); y <= y1; y++) {
        const v = (y - cy) / ry;
        for (let x = x0; x <= x1; x++) {
          const u = (x - cx) / rx,
            round = u * u + v * v,
            d = cast
              ? 1 - castAt(u, v, left + (x + 0.5) / scale, top + (y + 0.5) / scale)
              : lobed
                ? round *
                  (1.24 +
                    (cos * (u * u * u - 3 * u * v * v) + sin * (3 * u * u * v - v * v * v)) /
                      (round * Math.sqrt(round) + 1e-6))
                : round;
          if (d >= 1) continue;
          this.any = true;
          const k = y * width + x,
            // two pools over each other are little darker than one
            a = most * Math.min(1, (1 - d) * 1.9);
          this.cover[k] = Math.max(this.cover[k], a) + 0.18 * Math.min(this.cover[k], a);
          if (!mixed) continue;
          const w = a * a;
          for (let c = 0; c < 3; c++) mix[k * 4 + c] += w * pools[q + 4 + c];
          mix[k * 4 + 3] += w;
        }
      }
    }
  }

  /** How much shade covers pixel (x, y) of the picture. */
  at(x: number, y: number) {
    return x < 0 || x >= this.width || y < 0 ? 0 : (this.cover[y * this.width + x] ?? 0);
  }

  /** Lays the shade at pixel `p` over `color`; `fray` (-0.5 to 0.5) breaks its rim as the ground's edges do. */
  lay(p: number, color: number[], share: number, fray: number) {
    const a = this.cover[p];
    if (!(a > 0)) return;
    const t = share * a * unit(a * 2.6 + fray * 0.9 - 0.12);
    if (!this.mixed) for (let c = 0; c < 3; c++) color[c] *= 1 + (this.left[c] - 1) * t;
    else
      for (let c = 0; c < 3; c++)
        color[c] *= 1 + (this.mix[p * 4 + c] / this.mix[p * 4 + 3] - 1) * t;
  }
}
